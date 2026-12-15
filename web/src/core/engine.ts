/**
 * PDF 文字編輯核心引擎（與 UI 無關，可在 Web Worker 或 Node 測試中執行）。
 *
 * 流程：open → getSpans → planEdit（決定用哪個字型）→ applyEdit → save
 * 字型決策順序：
 *   1. PDF 原本內嵌的字型（ToUnicode 有對應、且字形真的有筆畫）→ 完全一致
 *   2. 呼叫端註冊的「同名字型」（使用者本機字型或網站提供的同名開源字型）→ 完全一致
 *   3. 原字型就是 PDF 標準字型（Helvetica/Times/Courier）且文字是 Latin-1 → 完全一致
 *   4. 呼叫端註冊的備援字型（思源黑體）→ 不一致，exact=false，UI 必須提示
 */
import { fillMissingPages } from "./pdf-fix";
import * as mupdf from "mupdf";
import { addImage } from "./pdf-image";
import { isOutOfMemory, noCopy } from "./mupdf-patch";

export type Rect = [number, number, number, number];
export type RGB = [number, number, number];
/** 加到頁面上的新物件（頁面座標：左上原點、y 向下） */
export type NewObject =
  /** font：沿用文件裡的字型（PDF 字型名稱，見 docFonts）；省略＝Helvetica／備援字型 */
  | { kind: "text"; x: number; y: number; text: string; size: number; color: RGB; bold?: boolean; lineHeight?: number; font?: string }
  | { kind: "image"; rect: Rect; bytes: Uint8Array }
  | { kind: "ink"; paths: [number, number][][]; color: RGB; width: number; opacity?: number; multiply?: boolean }
  | { kind: "rect"; rect: Rect; color: RGB; opacity?: number; multiply?: boolean }
  /** 形狀：a、b 是拖拉的起點與終點（方框、橢圓取兩點圍成的範圍；箭頭的尖端在 b） */
  | { kind: "shape"; shape: ShapeKind; a: [number, number]; b: [number, number]; color: RGB; width: number }
  | { kind: "redact"; rects: Rect[] }
  /**
   * 掃描頁改字：patch 是擦掉原字的補丁（PNG，畫在 rect），mask 是哪些像素要蓋（灰階 PNG；只蓋原字），再用相近字型寫上 text。
   * 位置、字級、字距在套用時算好存起來（重放結果一樣）。line 是 OCR 的行外框（介面用來對回同一行）。
   */
  | { kind: "scan"; rect: Rect; patch: Uint8Array; mask: Uint8Array; line: Rect; text: string; x: number; baseline: number; size: number; color: RGB;
      font: { name: string; kind: FontKind; bold: boolean }; tc?: number; tz?: number; lineHeight: number;
      /** 每個字的原點 x（只有一行時；有的話照這個排，不用 Tc）：沒改到的字留在原位 */
      xs?: number[];
      /** 哪些字已經用原圖字形畫在補丁上（文字只寫看不見的一層，給搜尋、複製） */
      drawn?: boolean[] };

type LogEntry =
  | { kind: "edit"; line: boolean; para?: true; page: number; id: number; req: EditRequest; orig?: { text: string; bbox: Rect } }
  | { kind: "add"; obj: NewObject; page: number; oid: number }
  | { kind: "change"; page: number; oid: number; obj: NewObject | null }
  | { kind: "page"; op: PageOp };

/** 編輯器裡的頁面管理（旋轉、刪除、插入空白頁、搬移），和改字一樣記在修改清單裡，可以上一步／下一步 */
export type ShapeKind = "line" | "arrow" | "rect" | "ellipse";
export type PageOp =
  | { type: "rotate"; page: number; deg: number }
  | { type: "delete"; page: number }
  | { type: "insert"; at: number }
  | { type: "move"; from: number; to: number };

export type EngineErrorCode = "not-pdf" | "bad-image" | "encrypted" | "no-pages" | "no-span" | "overflow" | "overflow-height" | "push-overflow" | "push-unsupported" | "no-font" | "no-doc" | "unsupported-script" | "out-of-memory";
export class EngineError extends Error {
  code: EngineErrorCode;
  /** 給介面組多語系訊息用的數值（例如 overflow 的寬度、no-font 的缺字） */
  detail: Record<string, string | number>;
  constructor(code: EngineErrorCode, message: string, detail: Record<string, string | number> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

export interface Span {
  id: number;
  text: string;
  bbox: Rect;
  /** stext 回報的字型名稱（可能被截斷） */
  fontName: string;
  /** PDF 字型物件的完整 BaseFont（去掉子集前綴），找不到則同 fontName */
  baseFont: string;
  /**
   * 嵌入字型檔內部記錄的真實名稱（例如 BaseFont 只是「CIDFont+F2」這種代號時，這裡會是「Microsoft JhengHei」）。
   * 比對本機字型與開源字型時優先用它。
   */
  realName?: string;
  size: number;
  color: RGB;
  origin: [number, number];
  /**
   * 這段字底下有一層「陰影」：同樣的字、同字型字級，往旁邊偏一點、顏色不同，先畫在下面（Canva 的陰影效果）。
   * 陰影那一段不列成獨立的區塊（點到的會是陰影、背景也會取錯）；改這段時陰影照同樣的偏移與顏色一起重寫
   */
  shadow?: { dx: number; dy: number; color: RGB };
  /** 第一個非空白字的位置（區塊開頭可能是 MuPDF 用來表示間距的空白） */
  inkOrigin?: [number, number];
  /** 文字前進方向（頁面座標，單位向量） */
  dir: [number, number];
  bold: boolean;
  italic: boolean;
  /**
   * 斜體是把正體字斜著畫的（LibreOffice 等對沒有斜體的字型這樣做）：傾斜的比例（字框頂邊往前凸出的長度 ÷ 字框高）。
   * 字框比字的實際前進範圍寬，判斷和下一段是否相連時要扣掉；改字時照樣斜著寫
   */
  slant?: number;
  /**
   * 符號字型畫的符號（根號、分數線、圈號、選項框…）：字型標成 Symbolic，PDF 裡的文字卻是 a、l、1 這種普通字元，
   * 畫面上看到的不是這個字。改成別的字會變成別的符號或缺字，介面據此提醒使用者。
   */
  symbol?: true;
  /** 原字型的風格（黑體／明體／楷書／圓體）與粗細，給挑替代字型用 */
  kind?: FontKind;
  weight?: number;
}

/** 整行：同一行裡相鄰的區塊合併（欄位與 Span 相同，位置取第一段、字型樣式取字最多的那段） */
export interface TextLine extends Span {
  /** 組成這一行的區塊 id（依順序） */
  spanIds: number[];
  /** 每個字來自哪個區塊（兩段之間補的空白算前一段） */
  chars: { ch: string; span: number; sep?: true }[];
  /**
   * 直書的一行：字一個個由上往下疊（LibreOffice、Word 匯出的直書，每個字各自定位、字本身是正的）。
   * step＝相鄰兩字的基線間距；cx＝這一行的中線 x
   */
  vertical?: { step: number; cx: number };
}

/**
 * 段落（自動重排的單位）：連續幾行、同一欄、行距一致、前一行是排滿才換行的。
 * 只有一行（或不能重排）時 para 省略，就是一般的整行。id 是 getBlocks 的編號；origin 是第一行的起點。
 */
export interface TextBlock extends TextLine {
  /** 組成的行（getLines 的 id） */
  lineIds: number[];
  para?: {
    /** 第一行起點 x、第二行起的左邊界、右邊界、行距（基線間距） */
    first: number; left: number; right: number; lineHeight: number;
    /** 左右對齊（排滿的行右緣切齊） */
    justified: boolean;
    /** 每一行在 text 裡從第幾個字開始（以字元計，不是 UTF-16） */
    starts: number[];
    /** 每一行原本的右緣（介面用來校正編輯框的字距，讓瀏覽器的斷行接近實際結果） */
    rights: number[];
    /** 這一行行尾原本有斷字的連字號（合併成一段時拿掉了） */
    hyph: boolean[];
  };
}

export interface EditRequest {
  text: string;
  size?: number;
  color?: RGB;
  /** 背景色；省略則自動偵測 */
  bg?: RGB;
  /** 塗掉舊字的範圍；省略則用區塊外框 */
  bbox?: Rect;
  /** 內部用：從這個位置開始寫（省略＝區塊原本的起點） */
  origin?: [number, number];
  /** 多行時的行距（pt）；省略為字級 × 1.2 */
  lineHeight?: number;
  /** 多行時把下方內容往下推（像文書處理器），而不是覆蓋 */
  pushDown?: boolean;
  /** 移動：文字寫到原位置 + offset（頁面座標，pt）；原位置照常刪掉、補底色。移動時不往下推 */
  offset?: [number, number];
  /** 單行文字變寬時，同一行緊接在後面的東西（後面的字、上下標、行內的線條與圖片）一起往右移；預設開。false＝照舊（只用範圍內的空間） */
  pushRight?: boolean;
}

/** 多行文字預設行距倍數 */
export const LINE_HEIGHT = 1.2;
/** 基線以下要留給字母下緣的空間（字級倍數） */
const DESCENT = 0.25;

export type FontSource = "original" | "registered" | "standard" | "fallback";
export interface EditPlan {
  source: FontSource | null;
  exact: boolean;
  /** 需要複雜排版的文字（阿拉伯文、印度系文字、泰文…）：目前不支援修改 */
  unsupported?: "script";
  /** 原字型：有些字取自同一份文件其他頁的同名子集 */
  fromOtherSubset?: boolean;
  /** source 為 fallback 時用的備援字型名稱 */
  fallbackName?: string;
  /** 改的是符號（根號等）區塊：新打的字改用這一頁附近一般文字的字型（這裡是它的名稱） */
  nearby?: string;
  /** 替代字型沒有夠粗的字重，用仿粗體（描邊）補粗細 */
  fauxBold?: true;
  /** 只有原字型缺的那幾個字用備援字型，其他字仍是原字型 */
  mixed?: true;
  /** 結果最不一致的那一段原本用的字型（整行編輯時可能不是第一段） */
  font?: { baseFont: string; realName?: string; kind?: FontKind; weight?: number };
  /** 原內嵌字型缺的字（source 不是 original 時才有） */
  missing: string[];
  /** 找不到任何可用字型時，需要呼叫端提供的字型名稱 */
  needFontFor?: string;
}

/** 掃描頁一行字的樣子（scanLook）：擦字補丁、紙色、字色、墨跡範圍、風格 */
export interface ScanLook {
  /** 補丁範圍（頁面座標） */
  rect: Rect;
  /** 補丁（PNG）：整塊都是顏色（原字換成紙色，其他照原圖），縮小顯示時邊緣混色才不會有一圈暗線 */
  patch: Uint8Array;
  /** 補丁要蓋的像素（灰階 PNG，255 = 原字） */
  mask: Uint8Array;
  /** OCR 的行外框 */
  line: Rect;
  paper: RGB;
  ink: RGB;
  /** 原字的墨跡範圍（頁面座標）；量不到時是 OCR 外框 */
  inkBox: Rect;
  kind: "sans" | "serif";
  /** 豎筆畫、橫筆畫的粗細（pt）：判斷粗體用（要先知道字級，見 planScan） */
  stroke: { v: number; h: number };
  /** 同一頁一般內文的筆畫粗細（豎筆畫 ÷ 墨跡高的中位數）；其他行太少時沒有 */
  body?: number;
  /** 有墨跡的欄連成的段（頁面 x 座標，[左, 右]）：對出每個原字的位置 */
  segs?: [number, number][];
  /** 這一塊的原圖（PNG，和補丁同範圍）：改字時沒改到的字、借用的字形從這裡取 */
  src?: Uint8Array;
}
/**
 * 用原圖字形畫的一個字：來源是哪一行（line）、那個字在頁面上的範圍（x0–x1、y0–y1），
 * 貼到新位置要平移多少（dx、dy，pt）
 */
export interface ScanGlyph { line: Rect; x0: number; x1: number; y0: number; y1: number; dx: number; dy: number }
/** scanPositions 的結果：新字每個字的原點、原字的原點與墨跡、新字裡沒改到的字對到第幾個原字 */
interface ScanPos { xs: number[]; P: number[]; ink: ([number, number] | undefined)[]; keep: (number | null)[]; O: string[]; N: string[];
  /** 原字和旁邊的字黏在一起（墨跡是切開來的）：留在原位可以，拿去別處畫會帶到旁邊的字 */
  merged: boolean[] }
/** 一行能借用的字形：每個字的墨跡左右緣；dy＝那一行基線到這一行基線 */
interface GlyphLib { line: Rect; y0: number; y1: number; dy: number; chars: Map<string, [number, number]> }
const rgb255 = (c: RGB): [number, number, number] => [c[0] * 255, c[1] * 255, c[2] * 255];
/** 一行原圖（RGB）：x0、y0＝左上角的頁面座標，sx、sy＝橫、直每 pt 幾個像素 */
interface GlyphSrc {
  rgb: Uint8Array; w: number; h: number; x0: number; y0: number; sx: number; sy: number; paperL: number; inkL: number;
  /** 紙色（RGB，0–255）：保留原色貼字時用 */
  paper: [number, number, number];
  inkBox: Rect; segs: [number, number][]; kind: "sans" | "serif"; strokeV: number;
}
export interface ScanEditRequest {
  look: ScanLook;
  /** 原本的字（OCR 結果），用來量字級、字距 */
  orig: string;
  text: string;
  kind?: FontKind;
  bold?: boolean;
  /** 使用者改過的字級、顏色；省略＝依原字 */
  size?: number;
  color?: RGB;
  lineHeight?: number;
  /** 漢字用哪個地區的字形（繁中／簡中／日文／韓文）：介面依這一行的字和辨識語言決定；省略＝看字本身 */
  region?: HanRegion;
  /** 同一頁其他還沒改過的行（辨識出的文字與外框）：新字在那裡出現過就借用原圖的字形 */
  sources?: { line: Rect; text: string }[];
  /** 使用者指定的字型（已用 addFallbackFont 載入的名稱，例如電腦上的字型）：改到的字都用它寫 */
  font?: string;
}
export interface ScanPlan extends EditPlan { size: number; x: number; baseline: number; tc?: number; tz?: number; fontName?: string; bold: boolean; kind: FontKind; /** 依原字筆畫估的字重（300／400／500／700） */ weight?: number;
  /** 新字每個字的原點 x：沒改到的字留在原位（原稿詞和詞之間空得比較開），改到的字照字型排；對不出原字位置時沒有 */
  xs?: number[];
  /** 新字每個字用原圖的哪個字形畫（null＝原圖裡沒有，用字型寫）；沒有這一欄＝整行用字型寫 */
  glyphs?: (ScanGlyph | null)[];
  /** 有 glyphs 時：原圖裡找不到、要用字型寫的字（不重複）；空字串＝全部都用原圖的字形 */
  fontChars?: string }

const BG_SCALE = 2;

import { eraseLine, guessKind, matchInkDetail, pasteGlyph } from "./scan";
import { addLinesLayer, type LinesLayer } from "./ocr";
import { fontRegion, hanRegionOf, type HanRegion } from "./script-hint";
import { normalizeRadicalCMap } from "./tounicode";
export { normalizeRadicalCMap };
import { normalizeFontName, fontKey, FALLBACK_ALIASES, readFontNames, matchFontFace, fontKindOf, weightFromName, weightFromStemV, type FontKind } from "./fontname";
export { normalizeFontName, fontKey, FALLBACK_ALIASES };

const stripSubset = (name: string) =>
  name.length > 7 && name[6] === "+" && /^[A-Z]{6}$/.test(name.slice(0, 6)) ? name.slice(7) : name;

const isCJK = (ch: string) => /[぀-ヿ㐀-䶿一-鿿가-힣＀-￯　-〿]/.test(ch);
/** 不放行首的標點（中日韓：前一個字一起帶到下一行） */
const NO_START = /^[，。、；：！？）」』》〉】〕…‧·,.;:!?)\]}%]$/;
/** 不放行尾的開括號 */
const NO_END = /^[（「『《〈【〔(\[{]$/;
/** 項目符號、編號開頭的行：是新的一項，不和上一行合成一段 */
const LIST_START = /^\s*(?:[•●○◦▪■□◆◇◎※・►▶✓✔☐☑]|[-–—*+]\s|\(?\d{1,3}[.)、．](?!\d)|\(?[a-zA-Z][.)]\s|[①-⑳⑴-⒇]|[一二三四五六七八九十]+[、．.]|[（(][一二三四五六七八九十\d]{1,3}[）)]|第[一二三四五六七八九十\d]+[條章節項款])/;
/** 兩個範圍有重疊 */
const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
/** 掃描字的粗體門檻：豎筆畫粗細 ÷ 字級（微軟正黑體一般 0.055、粗體 0.08；Arial 0.09、Arial Bold 0.15） */
const SCAN_BOLD_LATIN = 0.12;
/** 同一頁至少幾行才用「比同頁內文粗多少」判斷粗體；最多取樣幾行；比內文粗幾倍算粗體 */
const SCAN_BODY_MIN = 4, SCAN_BODY_SAMPLE = 16, SCAN_BOLD_REL = 1.2;
/**
 * 中日韓字的豎筆畫粗細 ÷ 字級 → 字重（思源黑體／宋體各字重畫成 300 dpi 圖片實測，2026-12-10）。
 * 明體豎筆畫本來就比較粗（橫細豎粗），要分開對照。
 */
const SCAN_WEIGHT: Record<"sans" | "serif", [number, number][]> = {
  serif: [[0.054, 300], [0.065, 400], [0.079, 500], [0.110, 700]],
  sans: [[0.050, 300], [0.078, 400], [0.096, 500], [0.122, 700]],
};
/** 依對照表內插出字重（超出範圍就用兩端） */
function scanWeight(ratio: number, kind: FontKind): number {
  const t = SCAN_WEIGHT[kind === "sans" || kind === "rounded" ? "sans" : "serif"];
  if (ratio <= t[0][0]) return t[0][1];
  for (let k = 1; k < t.length; k++) {
    const [r0, w0] = t[k - 1], [r1, w1] = t[k];
    if (ratio <= r1) return w0 + ((ratio - r0) / (r1 - r0)) * (w1 - w0);
  }
  return t[t.length - 1][1];
}
/** 圖片（單位正方形經 ctm 轉換）的外框 */
function unitBox(ctm: mupdf.Matrix): Rect {
  const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
  return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
}
const isLatin1 = (text: string) => [...text].every(ch => { const c = ch.codePointAt(0)!; return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff); });

function toRGB(c: number[]): RGB {
  if (c.length >= 4) { const [C, M, Y, K] = c; return [(1 - C) * (1 - K), (1 - M) * (1 - K), (1 - Y) * (1 - K)]; }
  if (c.length === 3) return [c[0], c[1], c[2]];
  if (c.length === 1) return [c[0], c[0], c[0]];
  return [0, 0, 0];
}

/** WinAnsi（cp1252）編碼表：文字 → 字碼 hex（大寫） */
let winAnsiCache: Map<string, string> | null = null;
function winAnsiMap(): Map<string, string> {
  if (winAnsiCache) return new Map(winAnsiCache);
  const m = new Map<string, string>();
  const dec = new TextDecoder("windows-1252");
  for (let b = 0x20; b <= 0xff; b++) {
    if (b === 0x7f || b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d) continue;
    const ch = dec.decode(new Uint8Array([b]));
    if (!m.has(ch)) m.set(ch, b.toString(16).toUpperCase().padStart(2, "0"));
  }
  winAnsiCache = m;
  return new Map(m);
}

/** 解析 ToUnicode CMap：文字 → 字碼 hex（大寫） */
/** 拉丁連字：抽出來的文字 → Unicode 連字字元（長的在前，比對時先試） */
export const LIGATURES: Record<string, string> = { ffi: "\uFB03", ffl: "\uFB04", ff: "\uFB00", fi: "\uFB01", fl: "\uFB02" };
/**
 * 原字型缺單獨的字（例如子集裡只有 ff 連字、沒有 f）時，把這幾個字換成連字字元；
 * 寫出去的是連字字形，ToUnicode 仍對應回原本的字，抽出來的文字不變。有單獨的字就不換。
 */
export function useLigatures(chars: string[], has: (ch: string) => boolean): string[] {
  if (!chars.includes("f")) return chars;
  const out: string[] = [];
  for (let k = 0; k < chars.length;) {
    let hit = "";
    if (chars[k] === "f") for (const seq of Object.keys(LIGATURES)) {
      const part = chars.slice(k, k + seq.length);
      if (part.join("") !== seq || part.every(has) || !has(LIGATURES[seq])) continue;
      hit = seq; break;
    }
    if (hit) { out.push(LIGATURES[hit]); k += hit.length; } else out.push(chars[k++]);
  }
  return out;
}
export function parseToUnicode(txt: string): Map<string, string> {
  const map = new Map<string, string>();
  const uni = (h: string) => {
    const units = h.match(/.{4}/g)?.map(x => parseInt(x, 16)) ?? [];
    return String.fromCharCode(...units);
  };
  const put = (text: string, code: string) => { if ([...text].length === 1 && !map.has(text)) map.set(text, code.toUpperCase()); };
  for (const [, body] of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) put(uni(dst), src);
  for (const [, raw] of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    // 陣列形式 <lo> <hi> [<u1> <u2> …]（Word 常用）先處理，再從內容移除：
    // 否則陣列裡連續三個 <…> 會被誤認成「連續範圍」，產生上萬筆錯誤對應
    const arrayRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]*)\]/g;
    for (const [, a, b, list] of raw.matchAll(arrayRe)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16);
      const dsts = [...list.matchAll(/<([0-9a-fA-F]+)>/g)].map(m => m[1]);
      for (let k = 0; k <= hi - lo && k < dsts.length; k++) put(uni(dsts[k]), (lo + k).toString(16).padStart(a.length, "0"));
    }
    const body = raw.replace(arrayRe, " ");
    for (const [, a, b, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16), d = parseInt(dst, 16);
      for (let k = 0; k <= hi - lo && k < 65536; k++) put(String.fromCodePoint(d + k), (lo + k).toString(16).padStart(a.length, "0"));
    }
  }
  // 連字（Word 匯出的英文常用）：ToUnicode 把一個字形對應成「ff」「fi」…，子集裡可能根本沒有單獨的 f。
  // 用對應的 Unicode 連字字元（ﬀ ﬁ ﬂ ﬃ ﬄ）當索引，寫字時才找得到（見 useLigatures）
  const ligOf = new Map(Object.entries(LIGATURES));
  for (const [, body] of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) { const lig = ligOf.get(uni(dst)); if (lig) put(lig, src); }
  // Word 匯出的日文／中文 PDF 常把 人 力 自 這類字對應成康熙部首（⼈ U+2F08）或相容表意字；
  // 抽出來的文字是一般的字，所以也用一般的字當索引，否則會誤判原字型缺字
  for (const [text, code] of [...map]) {
    if (!/[⺀-⿟豈-﫿]/.test(text)) continue;
    const plain = text.normalize("NFKC");
    if (plain !== text && [...plain].length === 1) put(plain, code);
  }
  // Word 的項目符號（Symbol 字型）對應到私用區 U+F0B7：文字清單和編輯框顯示成「•」，打「•」也找得到原本的字形
  for (const [text, code] of [...map]) if (text === PUA_BULLET && !map.has("•")) put("•", code);
  return map;
}

/** Symbol 字型的項目符號對應到私用區 U+F0B7，畫面上顯示成方框，使用者會當成亂碼刪掉 */
const PUA_BULLET = String.fromCharCode(0xf0b7);
/** 抽出來的字給使用者看的樣子：私用區的項目符號 → • */
function shownChar(c: string): string {
  return c === PUA_BULLET ? "•" : c;
}

/** 字形是否真的有筆畫：畫到小畫布上看有沒有墨跡（子集字型常保留空字形位置） */
function glyphHasInk(font: mupdf.Font, gid: number): boolean {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 64, 64], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [56, 0, 0, -56, 4, 52], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  return pix.getPixels().some(v => v < 250);
}

/**
 * 仿粗體的描邊寬度（佔字級的比例）：原字型比替代字型粗 150 以上才加（W5 對一般粗細差不多，不加）。
 * 粗 300（例如 W7 對 Regular）約 3%，最多 4.5%。
 */
export function fauxBoldFor(want: number | undefined, have: number | undefined): number {
  const diff = (want ?? 400) - (have ?? 400);
  if (diff < 150) return 0;
  return Math.min(0.045, (diff / 300) * 0.03);
}

/** 字形筆畫的左右範圍（以 em 計，原點是字的起點）；沒有筆畫回傳 null */
const inkXCache = new WeakMap<mupdf.Font, Map<number, [number, number] | null>>();
function glyphInkX(font: mupdf.Font, gid: number): [number, number] | null {
  let m = inkXCache.get(font);
  if (!m) { m = new Map(); inkXCache.set(font, m); }
  if (m.has(gid)) return m.get(gid)!;
  const W = 260, S = 100, X0 = 30;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, W, 140], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [S, 0, 0, -S, X0, 110], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  const px = pix.getPixels(), w = pix.getWidth(), h = pix.getHeight();
  let l = -1, r = -1;
  for (let x = 0; x < w; x++) {
    let ink = false;
    for (let y = 0; y < h; y++) if (px[y * w + x] < 160) { ink = true; break; }
    if (ink) { if (l < 0) l = x; r = x + 1; }
  }
  const out: [number, number] | null = l < 0 ? null : [(l - X0) / S, (r - X0) / S];
  m.set(gid, out);
  return out;
}
/** 拉丁文字旁邊的引號、撇號（中日韓字型裡是全形，一個字寬）：要收緊成筆畫的寬度 */
const TIGHT_QUOTE = /^[‘’“”′″]$/;
const LATIN_NEAR = /[A-Za-z0-9À-ɏ]/;

/** 字形筆畫的實際高度（像素，字級 100、畫布 140）：比較原字型與替代字型的字面大小用 */
function glyphInkHeight(font: mupdf.Font, gid: number): number {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 140, 140], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [100, 0, 0, -100, 10, 110], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  const px = pix.getPixels(), w = pix.getWidth(), h = pix.getHeight();
  let top = -1, bottom = -1;
  for (let y = 0; y < h; y++) {
    let ink = false;
    for (let x = 0; x < w; x++) if (px[y * w + x] < 128) { ink = true; break; }
    if (ink) { if (top < 0) top = y; bottom = y; }
  }
  pix.destroy();
  return top < 0 ? 0 : bottom - top + 1;
}

/** 頁面上一個 PDF 字型物件的資訊 */
interface PdfFontInfo {
  ref: mupdf.PDFObject;
  baseFont: string;
  /** 嵌入字型檔內部的真實名稱 */
  realName?: string;
  embedded: boolean;
  type0: boolean;
  /** Type3 字型：字形畫在 PDF 裡，沒有字型檔可以檢查筆畫 */
  type3?: boolean;
  toUnicode: Map<string, string>;
  gidOf: (code: string) => number;
  /** 簡單字型：PDF 裡記錄的每個字碼寬度（1/1000 em） */
  widths?: Map<number, number>;
  /** ToUnicode 來自 PDF 本身（不是由 WinAnsi 編碼表推出來的） */
  tuFromPdf?: boolean;
  /** FontDescriptor 的 Flags 標成符號字型（Symbolic 且不是 Nonsymbolic） */
  symbolic?: boolean;
  /** 簡單字型的字型檔是 Type1 或 CFF（FontFile／FontFile3）：字形靠名稱對應、沒有自己的 cmap，MuPDF 依 Unicode 找到的字形編號不一定是 PDF 畫的那一個 */
  noCmap?: boolean;
  /** 字型檔是 Type1（FontFile）：有字形名稱，依 Unicode 查得到字形就有、查不到就是子集裡沒有這個字 */
  type1File?: boolean;
  /** Type1：字型說明列出的字形名稱（CharSet）與 /Differences 的字碼 → 字形名稱。兩個都有時，以這個判斷子集裡有沒有某個字 */
  type1Names?: { charSet: Set<string>; byCode: Map<number, string> };
  /** 風格（黑體／明體／楷書／圓體）與粗細（100–900）；看不出來時為 null／undefined */
  kind?: FontKind | null;
  weight?: number;
}
/**
 * 需要複雜排版（字形依前後文變形、重排或疊加）的文字：希伯來文、阿拉伯文、敘利亞文、印度系文字、
 * 泰文、寮文、藏文、緬甸文、高棉文、阿拉伯文表現形式。沒有排版引擎時改字會畫錯，所以明確拒絕。
 */
const COMPLEX_SCRIPT = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u0f00-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const unsupportedPlan = (): EditPlan => ({ source: null, exact: false, missing: [], unsupported: "script" });
const scriptError = () => new EngineError("unsupported-script", "這種文字需要複雜排版，目前不支援修改");
/** 新文字有複雜排版文字、而且和原文不同時才拒絕（原樣不改沒有風險） */
const needsShaping = (text: string, original: string) => COMPLEX_SCRIPT.test(text) && text !== original;

/** 不佔寬度的格式字元（零寬空白、零寬連接符、BOM；軟連字號常畫成行尾的連字號，不算）：原字型通常沒有，直接略過不算缺字 */
const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/;

interface RegisteredFont { font: mupdf.Font; exactFor: string | null; exact: boolean }

/** 一段用同一個字型寫的文字（一句話可能由好幾段組成） */
interface Run {
  makeRef: () => mupdf.PDFObject; hex: string; width: number;
  /** 替代字型的字面大小和原字型不同時，字級乘上這個比例讓字高對齊（寬度已照比例算進 width） */
  scale?: number;
  /**
   * 仿粗體：替代字型沒有夠粗的字重（例如全字庫正楷體、粉圓只有一種粗細，原稿卻是粗楷、粗圓）時，
   * 寫字同時描邊加粗（同 Word 對沒有粗體的字型按粗體）。值是描邊寬度佔字級的比例。
   */
  bolden?: number;
  /** 有空白間距時用 TJ 陣列輸出（例如 "<0012> -250 <0034>"）；沒有就用 <hex> Tj */
  tj?: string;
  /** 這一段從哪裡開始（頁面 x；掃描改字每個字有指定位置時用） */
  x?: number;
  /** 看不見的文字（3 Tr）：字已經用原圖字形畫在補丁上，文字只給搜尋、複製 */
  hidden?: boolean;
}
/** 一段文字的顯示指令 */
const showOp = (r: Run) => (r.tj ? `[${r.tj}] TJ` : `<${r.hex}> Tj`);
/**
 * 一段文字由好幾段（各自的字型邏輯）組成時，合成一個給介面看的結果：以最不一致的那段為主；
 * 一樣一致時以字最多的那段為主（weights：每段的字母、數字數），否則一行「• 內文」會拿項目符號的 Symbol 字型當整行的字型，
 * 頁面上的即時編輯框用 Symbol 顯示英文就變成希臘字母
 */
const letterCount = (t: string) => t.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
function mergePlans(plans: EditPlan[], weights?: number[]): EditPlan {
  if (!plans.length) return { source: "original", exact: true, missing: [] };
  const rank = (p: EditPlan) => (p.source === null ? 4 : p.source === "fallback" ? 3 : p.source === "registered" ? (p.exact ? 1 : 2) : 0);
  const w = (k: number) => weights?.[k] ?? 0;
  const worst = plans[plans.reduce((a, b, k) => (rank(b) > rank(plans[a]) || (rank(b) === rank(plans[a]) && w(k) > w(a)) ? k : a), 0)];
  return {
    ...worst,
    exact: plans.every(p => p.exact),
    missing: [...new Set(plans.filter(p => p.source !== "original" && p.source !== "standard").flatMap(p => p.missing))],
    fromOtherSubset: plans.some(p => p.fromOtherSubset) || undefined,
    nearby: plans.find(p => p.nearby)?.nearby,
    fallbackName: plans.find(p => p.fallbackName)?.fallbackName,
    mixed: allMixed(plans),
  };
}
/** 用到備援字型的每一段都只有缺的字換掉（其他字仍是原字型） */
function allMixed(plans: EditPlan[]): true | undefined {
  const fb = plans.filter(p => p.source === "fallback");
  return fb.length && fb.every(p => p.mixed) ? true : undefined;
}
/** 子集字型沒有空白字形時（Word、「Microsoft Print to PDF」很常見），空白改用位移表示 */
const GAP = Symbol("gap");
/** 估計空白寬度（em）：中日韓字型的空白通常是半形寬 0.5em，其他字型約 0.25em */
/**
 * 每個位置（字的原點）的字是第幾次 fillText 畫的（-1＝沒找到）：用來分辨兩層疊在一起的字哪一層在上面。
 * 頁面照一般方式跑一次，只記文字（不畫）
 */
function textDrawOrder(page: mupdf.Page, points: [number, number][]): number[] {
  const out = points.map(() => -1);
  let n = 0;
  const dev = new mupdf.Device({
    fillText(text: mupdf.Text, ctm: mupdf.Matrix) {
      const call = n++;
      text.walk({
        showGlyph(_f: mupdf.Font, trm: mupdf.Matrix) {
          const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4], y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
          points.forEach((p, k) => { if (out[k] < 0 && Math.abs(p[0] - x) < 0.5 && Math.abs(p[1] - y) < 0.5) out[k] = call; });
        },
      });
    },
  } as unknown as ConstructorParameters<typeof mupdf.Device>[0]);
  try { page.run(dev, mupdf.Matrix.identity); } finally { dev.close(); dev.destroy?.(); }
  return out;
}

/** 有真正的英文單字（3 個字母以上、至少 3 種不同字母）：用來分辨「被標成 Symbolic 的一般文字字型」與真正的符號字型 */
/** 寫過中日韓文字的字型是一般文字字型（符號字型的 ToUnicode 不會對到漢字、假名、韓文） */
const cjk = (t: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t);
/** 數字（兩位以上，可帶小數點、千分位、%、貨幣符號、日期分隔）：被標成 Symbolic 的字型寫數字，是一般文字字型 */
const numeric = (t: string) => /\d\D*\d/.test(t) && /^[\d\s.,%$€£¥+\-−()\/:]+$/.test(t.trim());
const wordy = (t: string) => (t.match(/[A-Za-z]{3,}/g) ?? []).some(w => new Set(w.toLowerCase()).size >= 3);

function spaceEm(fontName: string): number {
  return /sun|song|ming|hei|kai|gothic|mincho|yahei|jhenghei|batang|gulim|dotum|malgun|meiryo|yu |cjk|han/i.test(fontName) ? 0.5 : 0.25;
}
/** 帶樣式的一段（整行編輯時每段可有不同字級、顏色）；pre：寫這段之前多空的距離（pt，段落左右對齊的字間距） */
interface StyledRun extends Run { size: number; color: RGB; pre?: number; /** 斜著寫（原字是斜著畫的仿斜體）：傾斜比例 */ slant?: number }
/** 往下推時要搬的一條路徑（線條、框線、色塊） */
interface MovedPath {
  fill: boolean; ops: string; ctm: mupdf.Matrix; evenOdd: boolean; color: number[];
  width: number; cap: number; join: number; miter: number; dashes: number[]; phase: number;
  /** 往下推時這條路徑的位移（省略＝整體位移） */
  dy?: number;
}
/** 預覽修改的結果：一塊範圍的圖（rect 是頁面座標）＋每一行實際寫出的寬度（pt） */
export interface EditPreview { rect: Rect; width: number; height: number; data: Uint8ClampedArray; widths: number[] }
/** 預覽寫完、畫好圖之後，用這個中斷並還原整個操作 */
class PreviewDone {}
/** 同一行往右推：要搬的東西（全部右移 dx）＋每個東西原本的範圍（塗除用） */
interface MovedRight {
  dx: number; boxes: Rect[];
  texts: { origin: [number, number]; runs: StyledRun[] }[];
  paths: MovedPath[];
  images: { image: mupdf.Image; ctm: mupdf.Matrix }[];
}
/**
 * 讀串流內容，讀完立刻釋放 WASM 緩衝區。不釋放的話要等 JS 垃圾回收，
 * 而 WASM 用量不會觸發垃圾回收：每次修改都重讀字型檔，記憶體一直漲（大檔反覆修改幾百次會用光）。
 */
function streamBytes(o: mupdf.PDFObject): Uint8Array {
  const b = o.readStream();
  try { return b.asUint8Array().slice(); } finally { b.destroy(); }
}
function streamText(o: mupdf.PDFObject): string {
  const b = o.readStream();
  try { return b.asString(); } finally { b.destroy(); }
}
/** 往下推時要搬的一個東西：範圍＋設定它的位移 */
interface Mover { box: Rect; set: (dy: number) => void; item: object; fixed?: boolean }

/**
 * 決定下方每個東西往下推多少（預設都推 pushBy）：
 * - 頁尾（頁碼等：最後一條橫帶、在頁面下方 12% 內、不高、上方有一大段空白）固定不動。
 * - 會超出頁面（或壓到頁尾）時，用段落之間多出來的空白吸收：把東西依上下位置合成一條條橫帶，
 *   帶與帶的「正常間距」取中位數，比它大的空隙可以縮到正常間距；從最下面的空隙開始吸收（離修改處最近的排版不變）。
 * 回傳吸收後仍超出的量（0＝放得下）。
 */
export function settleBelow(movers: Mover[], pushBy: number, pageBottom: number): { left: number; footTop?: number } {
  for (const m of movers) m.set(pushBy);
  if (!movers.length) return { left: 0 };
  const order = movers.map((_, k) => k).sort((a, b) => movers[a].box[1] - movers[b].box[1]);
  let bands: { top: number; bottom: number; members: number[] }[] = [];
  for (const k of order) {
    const b = movers[k].box, last = bands.at(-1);
    if (last && b[1] < last.bottom - 0.5) { last.bottom = Math.max(last.bottom, b[3]); last.members.push(k); }
    else bands.push({ top: b[1], bottom: b[3], members: [k] });
  }
  const median = (v: number[]) => { const w = [...v].sort((a, b) => a - b); return w.length ? w[Math.floor((w.length - 1) / 2)] : 0; };
  let limit = pageBottom, footTop: number | undefined;
  if (bands.length >= 2) {
    const foot = bands[bands.length - 1], above = bands[bands.length - 2];
    const normal = median(bands.slice(1).map((b, k) => b.top - bands[k].bottom));
    const gap = foot.top - above.bottom;
    if (foot.top > pageBottom - (pageBottom * 0.12) && foot.bottom - foot.top < 24 && gap >= Math.max(2 * normal, 12)) {
      for (const k of foot.members) { movers[k].set(0); movers[k].fixed = true; }
      footTop = foot.top;
      limit = foot.top - Math.max(normal, 6);
      bands = bands.slice(0, -1);
    }
  }
  const over = Math.max(...bands.map(b => b.bottom)) + pushBy - limit;
  if (over <= 0.5) return { left: 0, footTop };
  if (bands.length < 2) return { left: over, footTop };
  const gaps = bands.slice(1).map((b, k) => b.top - bands[k].bottom);
  const normal = median(gaps);
  const take = gaps.map(() => 0);
  let need = over, sum = 0;
  for (let k = gaps.length - 1; k >= 0 && need > 0; k--) {
    const room = Math.max(0, gaps[k] - Math.max(normal, 0) - 0.5);
    take[k] = Math.min(room, need, pushBy - sum); // 位移不會變成往上
    need -= take[k]; sum += take[k];
  }
  // 第 j 條帶的位移 = 整體位移 − 上方各空隙吸收的總和
  let absorbed = 0;
  bands.forEach((band, j) => {
    if (j > 0) absorbed += take[j - 1];
    for (const k of band.members) movers[k].set(pushBy - absorbed);
  });
  return { left: need > 0.5 ? need : 0, footTop };
}

/** 矩陣相乘：先 a 再 b */
function concat(a: mupdf.Matrix, b: mupdf.Matrix): mupdf.Matrix {
  return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
}

/** 文件裡某個字型子集：PDF 字型物件＋MuPDF 載入的字型 */
interface SubsetCandidate { info: PdfFontInfo; font: mupdf.Font }

/** Type1 字型：CharSet（字形名稱清單）與 /Encoding /Differences（字碼 → 字形名稱）；缺任何一個就回傳 undefined */
function type1NamesOf(fd: mupdf.PDFObject, font: mupdf.PDFObject): { charSet: Set<string>; byCode: Map<number, string> } | undefined {
  const cs = fd.get("CharSet");
  if (!cs.isString()) return undefined;
  const charSet = new Set(cs.asString().split("/").map(n => n.trim()).filter(Boolean));
  const diff = font.get("Encoding").get("Differences");
  if (!charSet.size || !diff.isArray()) return undefined;
  const byCode = new Map<number, string>();
  let code = 0;
  for (let k = 0; k < diff.length; k++) {
    const v = diff.get(k);
    if (v.isNumber()) code = v.asNumber();
    else if (v.isName()) byCode.set(code++, v.asName());
  }
  return byCode.size ? { charSet, byCode } : undefined;
}

/** 字框的「右」邊（字框依序是左上、右上、左下、右下）在左邊的前面：翻到起點之後，寬度不變 */
function flipBackwardQuad(q: mupdf.Quad, dir: [number, number]): mupdf.Quad {
  const along = (x: number, y: number) => x * dir[0] + y * dir[1];
  const d = along(q[0], q[1]) - along(q[2], q[3]);
  if (!(d > 0.01)) return q;
  const [ux, uy] = [dir[0] * d, dir[1] * d];
  return [q[0], q[1], q[0] + ux, q[1] + uy, q[4], q[5], q[4] + ux, q[5] + uy];
}

export class PdfEditorEngine {
  private doc: mupdf.PDFDocument | null = null;
  private bgCache = new Map<number, { w: number; h: number; stride: number; n: number; px: Uint8Array }>();
  /** boxes：每個字的軸對齊字框；quads：每個字的四角形（左上、右上、左下、右下，斜著排的字刪除範圍用） */
  private spanCache = new Map<number, { spans: Span[]; fonts: mupdf.Font[]; boxes: Rect[][]; quads: mupdf.Quad[][] }>();
  private fonts: RegisteredFont[] = [];
  /** 已註冊同名字型的 PDF 字型名稱（normalize 後） */
  hasExactFontFor(pdfFontName: string) { return this.fonts.some(f => f.exactFor === normalizeFontName(stripSubset(pdfFontName))); }
  private inkCache = new WeakMap<mupdf.Font, Map<number, boolean>>();
  dirty = false;

  // ---------------- 開檔 ----------------
  open(bytes: Uint8Array): { pageCount: number; hasText: boolean; cmaps: string[] } {
    let buf: mupdf.Buffer | null = null;
    let d: mupdf.Document | null = null;
    let pdf: mupdf.PDFDocument | null, pageCount: number;
    try {
      try {
        buf = new mupdf.Buffer(noCopy(bytes));
        d = mupdf.Document.openDocument(buf, "application/pdf");
      } catch (e) {
        if (isOutOfMemory(e)) throw new EngineError("out-of-memory", "記憶體不夠，開不了這個檔案");
        throw new EngineError("not-pdf", "無法開啟，這不是有效的 PDF 檔");
      }
      pdf = d.asPDF();
      if (!pdf) throw new EngineError("not-pdf", "這不是 PDF 檔");
      if (pdf.needsPassword()) throw new EngineError("encrypted", "這份 PDF 有密碼保護，無法編輯");
      pageCount = pdf.countPages();
      if (pageCount === 0) throw new EngineError("no-pages", "這份 PDF 沒有任何頁面");
      fillMissingPages(pdf);
    } catch (e) {
      d?.destroy();
      buf?.destroy();
      throw e;
    }
    this.doc?.destroy();
    this.original?.destroy();
    this.doc = pdf;
    pdf.enableJournal();
    this.original = buf;
    this.log = []; this.pos = 0; this.journalValid = true; this.freeExtraFonts();
    this.invalidate();
    // 整頁內文筆畫粗細量的是原圖：改字後不必重量（invalidate 不清），換檔才清
    this.scanBodyCache.clear(); this.glyphSrcCache.clear();
    this.dirty = false;
    let hasText = false;
    for (let i = 0; i < Math.min(pageCount, 5) && !hasText; i++) hasText = this.getSpans(i).length > 0;
    return { pageCount, hasText, cmaps: this.neededOrderings() };
  }

  // ---------------- 沒有 ToUnicode 的中日韓 CID 字型 ----------------
  /**
   * Adobe 標準字集順序（CNS1 繁中、GB1 簡中、Japan1、Korea1）的「字 → CID」表。
   * 排版軟體輸出的講義、書籍常用 Identity-H 編碼的 CID 字型、卻沒有 ToUnicode；閱讀器靠這個標準順序顯示文字，
   * 我們也用同一張表找出每個字的字碼，才能沿用原字型（再用字形墨跡檢查確認子集裡真的有這個字）。
   */
  private orderingMaps = new Map<string, Map<string, string>>();
  static readonly ORDERINGS = ["Adobe-CNS1", "Adobe-GB1", "Adobe-Japan1", "Adobe-Korea1"];

  /** 字型的 Registry-Ordering（例如 Adobe-CNS1）；需要用標準順序對應時才回傳 */
  private orderingOf(obj: mupdf.PDFObject): string | null {
    const enc = obj.get("Encoding");
    if (!enc.isName() || !/^Identity-[HV]$/.test(enc.asName())) return null;
    const desc = obj.get("DescendantFonts");
    if (!desc.isArray()) return null;
    const si = desc.get(0).resolve().get("CIDSystemInfo");
    if (si.isNull()) return null;
    const info = si.resolve();
    const name = `${info.get("Registry").asString?.() ?? ""}-${info.get("Ordering").asString?.() ?? ""}`;
    return PdfEditorEngine.ORDERINGS.includes(name) ? name : null;
  }

  /** 這份文件需要哪些標準字集表（有 CID 字型沒有 ToUnicode 時） */
  neededOrderings(): string[] {
    const doc = this.requireDoc();
    const need = new Set<string>();
    const seen = new Set<number>();
    for (let i = 0; i < doc.countPages(); i++) {
      const res = doc.findPage(i).getInheritable("Resources");
      if (res.isNull()) continue;
      const fonts = res.get("Font");
      if (fonts.isNull()) continue;
      fonts.forEach((ref) => {
        if (ref.isIndirect()) { if (seen.has(ref.asIndirect())) return; seen.add(ref.asIndirect()); }
        const o = ref.resolve();
        if (o.get("Subtype").asName?.() !== "Type0" || !o.get("ToUnicode").isNull()) return;
        const ord = this.orderingOf(o);
        if (ord && !this.orderingMaps.has(ord)) need.add(ord);
      });
    }
    return [...need];
  }

  /** 載入標準字集表（格式：[unicode 起點, 終點, CID 起點, …]，見 scripts/build_cmaps.mjs） */
  addOrderingMap(name: string, flat: number[]) {
    const m = new Map<string, string>();
    for (let k = 0; k + 2 < flat.length; k += 3) {
      for (let u = flat[k], cid = flat[k + 2]; u <= flat[k + 1]; u++, cid++) {
        if (cid > 0xffff) continue;
        const ch = String.fromCodePoint(u);
        if (!m.has(ch)) m.set(ch, cid.toString(16).padStart(4, "0"));
      }
    }
    this.orderingMaps.set(name, m);
    // 字型資訊已經快取過（開檔時就讀了）：清掉重讀
    this.pageFontsCache.clear();
    this.invalidate();
  }

  private requireDoc(): mupdf.PDFDocument {
    if (!this.doc) throw new EngineError("no-doc", "尚未開啟檔案");
    return this.doc;
  }
  private invalidate() { this.pageFontsCache.clear(); this.bgCache.clear(); this.spanCache.clear(); this.familyCache.clear(); this.fontNameCache.clear(); this.lineCache.clear(); this.blockCache.clear(); this.artCache.clear(); }

  get pageCount() { return this.requireDoc().countPages(); }

  pageSize(i: number): { width: number; height: number } {
    const b = this.requireDoc().loadPage(i).getBounds();
    return { width: b[2] - b[0], height: b[3] - b[1] };
  }

  /** 渲染成 RGBA（給 canvas 用） */
  /**
   * 畫面用的倍率上限：頁面大到離譜（損壞或刻意做的 MediaBox）時 MuPDF 會直接失敗（Overly large image），
   * 瀏覽器畫布也放不下（iOS Safari 上限約 1600 萬像素）。畫面的 CSS 大小另外設定，所以只是畫得比較粗，位置不受影響。
   */
  private capScale(page: mupdf.Page, scale: number): number {
    const [x0, y0, x1, y1] = page.getBounds();
    const w = Math.max(1, x1 - x0) * scale, h = Math.max(1, y1 - y0) * scale;
    const k = Math.min(1, 16384 / w, 16384 / h, Math.sqrt(16_000_000 / (w * h)));
    return scale * k;
  }
  renderRGBA(i: number, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
    const page = this.requireDoc().loadPage(i);
    const s = this.capScale(page, scale);
    const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, true);
    try {
      const data = new Uint8ClampedArray(pix.getPixels());
      // MuPDF 的 RGBA 是預乘透明度的，瀏覽器的 ImageData 不是：半透明的邊（例如改字補的白底邊緣）會變成灰線。還原成一般的 RGBA
      for (let k = 0; k < data.length; k += 4) {
        const a = data[k + 3];
        if (a === 255 || a === 0) continue;
        const m = 255 / a;
        data[k] *= m; data[k + 1] *= m; data[k + 2] *= m;
      }
      return { width: pix.getWidth(), height: pix.getHeight(), data };
    } finally { pix.destroy(); } // 立刻釋放 WASM 記憶體，不等垃圾回收
  }
  /**
   * 頁面上的圖片範圍（頁面座標，裁到頁面內；太小的圖示、裝飾不算）：
   * 有文字又有大張圖片的頁（例如 Canva 匯出、表格做成圖片的講義），介面提供「辨識圖片裡的文字」
   */
  imageBoxes(i: number): Rect[] {
    const page = this.requireDoc().loadPage(i);
    const pb = page.getBounds();
    const area = Math.max(1, (pb[2] - pb[0]) * (pb[3] - pb[1]));
    const out: Rect[] = [];
    const add = (ctm: mupdf.Matrix) => {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
      const b: Rect = [Math.max(pb[0], Math.min(...pts.map(p => p[0]))), Math.max(pb[1], Math.min(...pts.map(p => p[1]))),
        Math.min(pb[2], Math.max(...pts.map(p => p[0]))), Math.min(pb[3], Math.max(...pts.map(p => p[1])))];
      if (b[2] > b[0] && b[3] > b[1] && (b[2] - b[0]) * (b[3] - b[1]) >= area * 0.01) out.push(b);
    };
    const dev = new mupdf.Device({ fillImage(_im, ctm) { add(ctm); } });
    try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
    return out;
  }
  /** 整頁 RGB（白底、每個像素 3 個位元組、沒有列間補齊）：給辨識文字用 */
  renderRGB(i: number, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
    const page = this.requireDoc().loadPage(i);
    const s = this.capScale(page, scale);
    const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false);
    try {
      const w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride(), src = pix.getPixels();
      const data = new Uint8ClampedArray(w * h * 3);
      for (let y = 0; y < h; y++) data.set(src.subarray(y * stride, y * stride + w * 3), y * w * 3);
      return { width: w, height: h, data };
    } finally { pix.destroy(); }
  }
  renderPNG(i: number, scale: number): Uint8Array {
    const page = this.requireDoc().loadPage(i);
    const s = this.capScale(page, scale);
    const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false);
    try { return Uint8Array.from(pix.asPNG()); } finally { pix.destroy(); }
  }

  // ---------------- 文字區塊 ----------------
  getSpans(i: number): Span[] {
    return this.loadSpans(i).spans;
  }

  private loadSpans(i: number) {
    const cached = this.spanCache.get(i);
    if (cached) return cached;
    const page = this.requireDoc().loadPage(i);
    const spans: Span[] = [];
    const fonts: mupdf.Font[] = [];
    let cur: (Span & { lastRight: number; lastLo: number; lastWide: boolean; keys: string[]; boxes: Rect[]; quads: mupdf.Quad[] }) | null = null;
    // 每個字的位置（找符號字型的精確範圍用）
    const charKey = (c: string, o: mupdf.Point) => `${c}@${o[0].toFixed(2)},${o[1].toFixed(2)}`;
    let lineDir: [number, number] = [1, 0];
    // 用完立刻釋放（等垃圾回收太慢：WASM 記憶體用量不會觸發 JS 的垃圾回收，反覆修改會把記憶體用光）
    const st = page.toStructuredText("preserve-whitespace");
    try { st.walk({
      beginLine(_bbox, _wmode, direction) {
        cur = null;
        const len = Math.hypot(direction[0], direction[1]) || 1;
        lineDir = [direction[0] / len, direction[1] / len];
      },
      onChar(c0, origin, font, size, quad0, color) {
        const c = shownChar(c0);
        // 字寬是負的（LibreOffice 匯出直書：/Widths 寫 -1000）：MuPDF 的字框往回畫，但字形其實畫在起點之後。
        // 字框翻到起點之後，刪字、補底色、排版才對得到字實際的位置
        const quad = flipBackwardQuad(quad0, lineDir);
        const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
        const box: Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const rgb = toRGB([...color]);
        const name = font.getName();
        // 沿文字方向量間距（旋轉頁面上，畫面的 x 不一定是文字前進方向）
        const along = (p: number[]) => p[0] * lineDir[0] + p[1] * lineDir[1];
        const lo = Math.min(along([quad[0], quad[1]]), along([quad[6], quad[7]]));
        const hi = Math.max(along([quad[2], quad[3]]), along([quad[4], quad[5]]));
        const gap = cur ? lo - cur.lastRight : 0;
        const across = (p: number[]) => -p[0] * lineDir[1] + p[1] * lineDir[0];
        // 斜著畫的字：字框頂邊比底邊往前凸出多少（÷ 字框高）（字框依序是左上、右上、左下、右下）
        const leanH = across([quad[4], quad[5]]) - across([quad[0], quad[1]]);
        const lean = leanH > 0 ? (along([quad[0], quad[1]]) - along([quad[4], quad[5]])) / leanH : 0;
        const tol = Math.max(3, size * 0.6);
        // 中文字型的全形引號（佔 1 個字寬、筆畫只在一側）寫在拉丁字之間時會收緊（fullFontRun）：
        // ’ 後面的字從 ’ 的字框裡面開始、‘ 本身從前一個字的字框裡面開始，都不算另一段
        const wideQuote = TIGHT_QUOTE.test(c) && hi - lo > size * 0.7;
        const back = cur?.lastWide ? cur.lastRight - cur.lastLo - size * 0.15
          : wideQuote ? hi - lo - size * 0.15 : Math.max(1, size * 0.25);
        // 同一套字型的不同子集（前綴 ABCDEF+ 不同）視為同一字型，否則從其他頁借字後同一句會被拆成好幾段
        const same = cur && stripSubset(cur.fontName) === stripSubset(name) && Math.abs(cur.size - size) < 0.05 &&
          cur.color.every((v, k) => Math.abs(v - rgb[k]) < 0.01) &&
          Math.abs(across(cur.origin) - across(origin)) < 2 &&
          // 往回縮：字距微調（Va、AV、To…）會讓下一個字略往左，最多約 0.2 個字寬（11 pt 的 Va 是 −1.3 pt），不能當成另一段
          gap >= -back && gap <= tol;
        if (cur && same) {
          if (!cur.inkOrigin && c.trim()) cur.inkOrigin = [origin[0], origin[1]];
          cur.text += c;
          cur.keys.push(charKey(c, origin));
          cur.boxes.push(box);
          cur.quads.push([...quad] as mupdf.Quad);
          cur.bbox = [Math.min(cur.bbox[0], box[0]), Math.min(cur.bbox[1], box[1]), Math.max(cur.bbox[2], box[2]), Math.max(cur.bbox[3], box[3])];
          cur.lastRight = hi;
          cur.lastLo = lo; cur.lastWide = wideQuote;
          if (lean > 0.05) cur.slant = Math.max(cur.slant ?? 0, lean);
        } else {
          cur = {
            id: spans.length, text: c, bbox: box, fontName: name, baseFont: name, size, color: rgb,
            origin: [origin[0], origin[1]], dir: [...lineDir], bold: font.isBold(), italic: font.isItalic(), lastRight: hi,
            lastLo: lo, lastWide: wideQuote,
            inkOrigin: c.trim() ? [origin[0], origin[1]] : undefined, keys: [charKey(c, origin)], boxes: [box], quads: [[...quad] as mupdf.Quad],
            ...(lean > 0.05 ? { slant: lean } : {}),
          };
          spans.push(cur);
          fonts.push(font);
        }
      },
    }); } finally { st.destroy(); }
    // 去掉純空白區塊，補上完整 BaseFont 名稱
    const pdfFonts = this.pageFonts(i);
    const out: Span[] = [];
    const outFonts: mupdf.Font[] = [];
    const keysOf: string[][] = [];
    const boxesOf: Rect[][] = [];
    const quadsOf: mupdf.Quad[][] = [];
    // 有些產生器（字型名 CIDFont+F1、F2…）把每個字型都標成 Symbolic，連內文的 Times New Roman 也是：
    // 這一頁用這個字型寫出真正的英文單字（3 個字母以上、至少 3 種不同字母）就是一般文字字型，不當符號。
    // 真正的符號字型（根號、分數線）在 PDF 裡只會是 a、l、llll 這種
    const textFonts = new Set(spans.filter(s => wordy(s.text) || numeric(s.text) || cjk(s.text)).map(s => s.fontName));
    // 陰影：同一段字（同字、同字型字級、偏移在字級 15% 以內、顏色不同）畫了兩次，先畫的是陰影、後畫的蓋在上面。
    // stext 的順序不一定是繪製順序，所以找到這種配對時再實際跑一次頁面，看哪一段先畫
    const shadowOf = new Map<number, { dx: number; dy: number; color: RGB }>();
    const isShadow = new Set<number>();
    const pairs: [number, number][] = [];
    spans.forEach((a, k) => {
      if (!a.text.trim()) return;
      for (let j = k + 1; j < spans.length && j <= k + 4; j++) {
        const b = spans[j];
        if (b.text !== a.text || b.fontName !== a.fontName || Math.abs(b.size - a.size) > 0.01) continue;
        const dx = a.origin[0] - b.origin[0], dy = a.origin[1] - b.origin[1];
        if ((dx === 0 && dy === 0) || Math.abs(dx) > a.size * 0.15 || Math.abs(dy) > a.size * 0.15) continue;
        if (a.color.every((v, c) => Math.abs(v - b.color[c]) < 0.02)) continue;
        pairs.push([k, j]);
      }
    });
    if (pairs.length) {
      const order = textDrawOrder(page, pairs.flat().map(k => spans[k].origin));
      pairs.forEach(([k, j], n) => {
        const ok = order[2 * n], oj = order[2 * n + 1];
        if (ok < 0 || oj < 0 || ok === oj || isShadow.has(k) || isShadow.has(j) || shadowOf.has(k) || shadowOf.has(j)) return;
        const [under, top] = ok < oj ? [k, j] : [j, k];
        const u = spans[under], t = spans[top];
        shadowOf.set(top, { dx: u.origin[0] - t.origin[0], dy: u.origin[1] - t.origin[1], color: u.color });
        isShadow.add(under);
      });
    }
    spans.forEach((s, k) => {
      if (!s.text.trim() || isShadow.has(k)) return;
      const { lastRight: _drop, lastLo: _lo, lastWide: _w, keys: _keys, boxes: _boxes, quads: _quads, ...clean } = s as Span & { lastRight: number; lastLo: number; lastWide: boolean; keys: string[]; boxes: Rect[]; quads: mupdf.Quad[] };
      const info = this.matchPdfFont(pdfFonts, s.fontName);
      // MuPDF 讀 Type3 等簡單字型時，ToUnicode 對到 BMP 以外的字（📖 U+1F4D6）只留下低 16 位元（U+F4D6，私用區、顯示成方框）：
      // 字型的 ToUnicode 裡有低位相同的 BMP 以外的字，就換回那個字
      if (info && /[-]/.test(clean.text)) {
        const wide = new Map<number, string>();
        for (const ch of info.toUnicode.keys()) { const cp = ch.codePointAt(0)!; if (cp > 0xffff) wide.set(cp & 0xffff, ch); }
        if (wide.size) clean.text = [...clean.text].map(ch => wide.get(ch.charCodeAt(0)) ?? ch).join("");
      }
      clean.baseFont = info ? info.baseFont : s.fontName;
      if (info?.realName && fontKey(info.realName) !== fontKey(info.baseFont)) clean.realName = info.realName;
      // 純數字（81.0%、$1,234、2026/12/13）不當符號：符號字型畫的是單一的 a、l、1，不會寫出兩位以上的數字
      if (info?.symbolic && /^[\x20-\x7e]+$/.test(s.text) && !textFonts.has(s.fontName) && !numeric(s.text)) clean.symbol = true;
      if (info?.kind) clean.kind = info.kind;
      // 粗細：字型資訊看不出來時，stext 回報粗體就當 700
      clean.weight = info?.weight ?? (s.bold ? 700 : 400);
      const sh = shadowOf.get(k);
      if (sh) clean.shadow = sh;
      clean.id = out.length;
      out.push(clean);
      outFonts.push(fonts[k]);
      keysOf.push((s as Span & { keys: string[] }).keys);
      boxesOf.push((s as Span & { boxes: Rect[] }).boxes);
      quadsOf.push((s as Span & { quads: mupdf.Quad[] }).quads);
    });
    // 符號字型的字框是依字型設定算的，常比畫出來的符號高很多（12 pt 的根號框高 31 pt，會蓋到上一行的分子）：
    // 改用實際筆畫的範圍，框才對得上、改字時也不會把旁邊的字一起刪掉
    if (out.some(s => s.symbol)) {
      const tight = new Map<string, Rect>();
      const st2 = page.toStructuredText("preserve-whitespace,accurate-bboxes");
      try {
        st2.walk({
          onChar(c, origin, _f, _s, quad) {
            const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
            tight.set(charKey(shownChar(c), origin), [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
          },
        });
      } finally { st2.destroy(); }
      out.forEach((s, k) => {
        if (!s.symbol) return;
        const boxes = keysOf[k].map(key => tight.get(key)).filter((b): b is Rect => !!b && b[2] > b[0] && b[3] > b[1]);
        if (boxes.length) s.bbox = [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
      });
    }
    // 依閱讀順序排列（由上而下、同一行由左而右）；改過的字寫在內容串流尾端，不排序會跑到清單最後
    const order = out.map((_, k) => k).sort((a, b) => {
      const A = out[a].bbox, B = out[b].bbox;
      const sameLine = Math.min(A[3], B[3]) - Math.max(A[1], B[1]) > 0.5 * Math.min(A[3] - A[1], B[3] - B[1]);
      return sameLine ? A[0] - B[0] : A[1] - B[1];
    });
    const sorted = order.map((k, id) => ({ ...out[k], id }));
    const result = { spans: sorted, fonts: order.map(k => outFonts[k]), boxes: order.map(k => boxesOf[k]), quads: order.map(k => quadsOf[k]) };
    this.spanCache.set(i, result);
    return result;
  }

  // ---------------- 頁面字型資源 ----------------
  private pageFontsCache = new Map<number, PdfFontInfo[]>();
  private pageFonts(i: number): PdfFontInfo[] {
    const hit = this.pageFontsCache.get(i);
    if (hit) return hit;
    const list = this.readPageFonts(i);
    this.pageFontsCache.set(i, list);
    return list;
  }
  private readPageFonts(i: number): PdfFontInfo[] {
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const res = page.getObject().getInheritable("Resources");
    const list: PdfFontInfo[] = [];
    if (res.isNull()) return list;
    // 頁面本身的字型，加上表單 XObject 裡的字型（Canva 等軟體把整頁內容包在一個表單裡，字型都在表單的資源）
    const fontDicts: mupdf.PDFObject[] = [];
    const seenRes = new Set<number>();
    const collect = (r: mupdf.PDFObject, depth: number) => {
      if (r.isNull() || depth > 4) return;
      const f = r.get("Font");
      if (!f.isNull()) fontDicts.push(f);
      const xo = r.get("XObject");
      if (xo.isNull()) return;
      xo.forEach((ref) => {
        try {
          if (ref.isIndirect()) { if (seenRes.has(ref.asIndirect())) return; seenRes.add(ref.asIndirect()); }
          const x = ref; // 不用 resolve()：XObject 是串流，理由同 safeRef
          if (x.get("Subtype").isName() && x.get("Subtype").asName() === "Form") collect(x.get("Resources"), depth + 1);
        } catch { /* 損壞的物件：略過 */ }
      });
    };
    collect(res, 0);
    if (!fontDicts.length) return list;
    const seenFont = new Set<number>();
    // 損壞的檔案：字型參照指到不存在的物件時 MuPDF 會丟錯，略過那一個字型就好（頁面其他內容照常）
    const readFont = (ref: mupdf.PDFObject) => {
      const obj = ref.resolve();
      const subtype = obj.get("Subtype");
      // Type3 字型（字形直接畫在 PDF 裡，Canva 匯出的中文常是這種）：沒有 BaseFont，MuPDF 叫它「Type3 (物件編號 0 R)」；
      // 字形就在檔案裡，原有的字可以照原字碼重寫
      const type3 = subtype.isName() && subtype.asName() === "Type3";
      const base = obj.get("BaseFont");
      if (base.isNull() && !(type3 && ref.isIndirect())) return;
      const type0 = !subtype.isNull() && subtype.asName() === "Type0";
      const descendant = type0 ? obj.get("DescendantFonts").get(0).resolve() : obj;
      const fd = descendant.get("FontDescriptor");
      const embedded = type3 || (!fd.isNull() && ["FontFile", "FontFile2", "FontFile3"].some(k => !fd.resolve().get(k).isNull()));
      const realName = embedded ? this.embeddedFontName(fd.resolve()) : undefined;
      const noCmap = !type0 && !type3 && !fd.isNull() && (!fd.resolve().get("FontFile").isNull() || !fd.resolve().get("FontFile3").isNull());
      const type1File = !type0 && !type3 && !fd.isNull() && !fd.resolve().get("FontFile").isNull();
      const type1Names = type1File ? type1NamesOf(fd.resolve(), obj) : undefined;
      const flags = fd.isNull() ? 0 : (fd.resolve().get("Flags").isNumber() ? fd.resolve().get("Flags").asNumber() : 0);
      const symbolic = (flags & 4) !== 0 && (flags & 32) === 0;
      // 風格與粗細：原字型不能用時，挑風格、粗細最接近的替代字型
      const fdNum = (k: string) => { if (fd.isNull()) return undefined; const v = fd.resolve().get(k); return v.isNumber() ? v.asNumber() : undefined; };
      const baseName = type3 && base.isNull() ? `Type3 (${ref.asIndirect()} 0 R)` : stripSubset(base.asName());
      const kind = fontKindOf([realName, baseName], (flags & 2) !== 0);
      const fw = fdNum("FontWeight");
      // 名稱裡的粗細（W5、Medium…）最可靠：很多排版軟體的 FontWeight 一律寫 400
      const weight = weightFromName(baseName) ?? weightFromName(realName) ?? (fw && fw >= 100 && fw <= 900 ? fw : null) ?? weightFromStemV(fdNum("StemV")) ?? undefined;
      const tu = obj.get("ToUnicode");
      let toUnicode = tu.isNull() || !tu.isStream() ? new Map<string, string>() : parseToUnicode(streamText(tu));
      // 簡單字型（非 Type0）的字碼只有 1 個位元組；有些 ToUnicode 寫成 4 位數（<0020>），照抄會多寫一個 00 字碼
      // （畫面上多一個看不見的字、之後抽出來是「�」，再推一次就判成字型不能重寫）
      if (!type0 && [...toUnicode.values()].some(c => c.length !== 2)) {
        const fixed = new Map<string, string>();
        for (const [ch, code] of toUnicode) {
          const v = parseInt(code, 16);
          if (v <= 0xff) fixed.set(ch, v.toString(16).toUpperCase().padStart(2, "0"));
        }
        toUnicode = fixed;
      }
      const tuFromPdf = toUnicode.size > 0;
      // 中日韓 CID 字型沒有 ToUnicode：用 Adobe 標準順序（字碼＝CID）
      if (type0 && !toUnicode.size) {
        const ord = this.orderingOf(obj);
        const m = ord ? this.orderingMaps.get(ord) : undefined;
        if (m) toUnicode = m;
      }
      // 簡單字型的 /FirstChar ＋ /Widths：Type1（CFF）子集沒有 cmap，靠這個算寬度與判斷字形存在
      let widths: Map<number, number> | undefined;
      if (!type0) {
        const fc = obj.get("FirstChar"), ws = obj.get("Widths");
        if (!fc.isNull() && !ws.isNull()) {
          const arr = ws.resolve();
          widths = new Map();
          // Type3 的寬度單位是字形空間，依 FontMatrix 換成 1/1000 em（Canva 常用 1/512）
          const fm = type3 ? obj.get("FontMatrix") : null;
          const unit = fm && fm.isArray() && fm.get(0).isNumber() && fm.get(0).asNumber() !== 0 ? Math.abs(fm.get(0).asNumber()) * 1000 : 1;
          for (let k = 0; k < arr.length; k++) widths.set(fc.asNumber() + k, arr.get(k).asNumber() * unit);
        }
      }
      // 簡單字型沒有 ToUnicode、但用 WinAnsi 編碼（Word 匯出的英數字常見）：直接由編碼表對應
      if (!type0 && !toUnicode.size) {
        const enc = obj.get("Encoding");
        const encName = enc.isName() ? enc.asName() : enc.isNull() ? "" : enc.resolve().get("BaseEncoding").isName() ? enc.resolve().get("BaseEncoding").asName() : "";
        // 有 Differences（自訂字碼）時對應表不可靠，不用
        const hasDiff = !enc.isNull() && !enc.isName() && !enc.resolve().get("Differences").isNull();
        if (encName === "WinAnsiEncoding" && !hasDiff) toUnicode = winAnsiMap();
      }
      // 簡單字型只寫得出 FirstChar～LastChar 範圍內、寬度不是 0 的字碼。Word 常另外放一套只有空白的子集
      // （FirstChar＝LastChar＝32），照編碼表當成全都寫得出來的話，其他字寬度都是 0、疊成一團（也沒有字形）
      if (!type0 && widths) {
        const ok = new Map<string, string>();
        // 直書（LibreOffice）的字寬是負的（-1000）：一樣算寫得出來
        for (const [ch, code] of toUnicode) if (Math.abs(widths.get(parseInt(code, 16)) ?? 0) > 0) ok.set(ch, code);
        toUnicode = ok;
      }
      const c2g = type0 ? descendant.get("CIDToGIDMap") : null;
      // 要複製一份：asUint8Array() 只是 WASM 記憶體上的檢視，緩衝區被回收後內容會變（瀏覽器裡會讀到錯的字形編號）
      const c2gBytes = c2g && c2g.isStream() ? streamBytes(c2g) : null;
      list.push({
        ref, baseFont: baseName, realName, embedded, type0, type3: type3 || undefined, toUnicode, widths, tuFromPdf, symbolic, noCmap: noCmap || undefined, type1File: type1File || undefined, type1Names, kind, weight,
        gidOf: (code) => {
          const cid = parseInt(code, 16);
          // 超出 CIDToGIDMap 範圍的 CID 沒有字形（回傳 0＝.notdef）
          if (c2gBytes) return cid * 2 + 1 < c2gBytes.length ? (c2gBytes[cid * 2] << 8) | c2gBytes[cid * 2 + 1] : 0;
          return cid;
        },
      });
    };
    for (const fontDict of fontDicts) {
      fontDict.forEach((ref) => {
        if (ref.isIndirect()) { if (seenFont.has(ref.asIndirect())) return; seenFont.add(ref.asIndirect()); }
        try { readFont(ref); } catch { /* 略過損壞的字型 */ }
      });
    }
    return list;
  }

  /** 讀嵌入字型檔（TrueType / OpenType）的 name 表，取得真實字型名稱；結果依字型檔物件編號快取 */
  private fontNameCache = new Map<number, string>();
  private embeddedFontName(fd: mupdf.PDFObject): string | undefined {
    for (const k of ["FontFile2", "FontFile3", "FontFile"]) {
      const ff = fd.get(k);
      if (ff.isNull()) continue;
      const id = ff.isIndirect() ? ff.asIndirect() : -1;
      if (id >= 0 && this.fontNameCache.has(id)) return this.fontNameCache.get(id) || undefined;
      let name = "";
      try {
        // readStream 要在間接參照上呼叫；resolve() 之後只剩字典，讀不到串流
        const face = readFontNames(streamBytes(ff))[0];
        name = stripSubset(face?.full || face?.postscript || face?.family || "");
      } catch { /* 非 sfnt 格式（例如純 CFF、Type1）：沒有 name 表 */ }
      if (id >= 0) this.fontNameCache.set(id, name);
      return name || undefined;
    }
    return undefined;
  }

  private matchPdfFont(list: PdfFontInfo[], stextName: string): PdfFontInfo | null {
    const target = normalizeFontName(stextName);
    return list.find(f => normalizeFontName(f.baseFont) === target)
      ?? list.find(f => normalizeFontName(f.baseFont).startsWith(target))
      ?? null;
  }

  // ---------------- 字型註冊 ----------------
  /**
   * 為某個 PDF 字型註冊一套完整字型（本機字型、使用者選的字型檔、網站提供的同名開源字型）。
   * bytes 可以是字型集合（.ttc），會挑出名稱最接近的那一套。
   * trustName：呼叫端已確認是同一套字型（例如本機字型清單的名稱比對過）。
   * 否則只有字型檔內部名稱與 PDF 字型名稱相符時才算「完全一致」。
   */
  registerFont(pdfFontName: string, bytes: Uint8Array, opts: { trustName?: boolean; matchName?: string } = {}): { name: string; exact: boolean } {
    // 讀字型檔內部名稱，挑出同名的那一套（.ttc 集合有好幾套）。
    // matchName：PDF 字型的真實名稱（BaseFont 只是 CIDFont+F2 這類代號時用它比對）
    const faces = readFontNames(bytes);
    const face = matchFontFace(opts.matchName ?? pdfFontName, faces) ?? (opts.matchName ? matchFontFace(pdfFontName, faces) : null);
    const index = face?.index ?? 0;
    let font: mupdf.Font;
    try { font = new mupdf.Font(pdfFontName, bytes, index); }
    catch { throw new EngineError("no-font", "無法讀取這個字型檔"); }
    const exact = !!face || !!opts.trustName;
    const key = normalizeFontName(stripSubset(pdfFontName));
    this.fonts = this.fonts.filter(f => f.exactFor !== key); // 同一個 PDF 字型只保留最新註冊的
    this.fonts.push({ font, exactFor: key, exact });
    const names = face ?? faces[index];
    return { name: names?.full || names?.family || pdfFontName, exact };
  }
  /** 相容舊介面：呼叫端已確認同名 */
  registerExactFont(pdfFontName: string, bytes: Uint8Array): string {
    return this.registerFont(pdfFontName, bytes, { trustName: true }).name;
  }
  /**
   * 註冊備援字型（思源黑體）。aliases：與這套字型「完全相同」的 PDF 字型名稱，
   * 原文就是用這些字型時，補字算完全一致。
   */
  setFallbackFont(bytes: Uint8Array, aliases: string[] = FALLBACK_ALIASES) {
    this.addFallbackFont("Noto Sans TC", bytes, aliases, { region: "TC" });
  }
  /**
   * 加入一套備援字型（可多套：思源黑體 TC / SC / JP / KR、Noto Sans 拉丁字型…）。
   * 能寫出全部文字的備援字型裡，挑風格（黑體／明體／楷書／圓體）與粗細最接近原字型的；
   * 都一樣接近時依加入順序。aliases 同 setFallbackFont。meta 標出這套備援字型的風格、粗細與漢字地區（TC／SC／JP／KR）。
   * manual：使用者自己選的字型（例如電腦上的字型）：只在指定它的地方用（ScanEditRequest.font），不會被自動挑去補別的字。
   * face：字型集合（.ttc）裡要用哪一套（名稱；例如 mingliu.ttc 裡的 PMingLiU）
   */
  addFallbackFont(name: string, bytes: Uint8Array, aliases: string[] = [], meta: { kind?: FontKind; weight?: number; region?: HanRegion; manual?: boolean; face?: string } = {}) {
    if (this.fallbacks.some(f => f.name === name)) return;
    const index = meta.face ? (matchFontFace(meta.face, readFontNames(bytes))?.index ?? 0) : 0;
    let font: mupdf.Font;
    // name 是查找用的代號（使用者選的字型加了前綴，免得和內建備援字型同名）；寫進 PDF 的字型名稱用字型本身的名稱
    try { font = new mupdf.Font(meta.face ?? name, bytes, index); }
    catch { throw new EngineError("no-font", "無法讀取這個字型檔"); }
    this.fallbacks.push({ name, font, aliases: new Set([name, ...aliases].map(fontKey)), kind: meta.kind, weight: meta.weight, region: meta.region, manual: meta.manual });
  }
  private fallbacks: { name: string; font: mupdf.Font; aliases: Set<string>; kind?: FontKind; weight?: number; region?: HanRegion; manual?: boolean }[] = [];
  /** 可以自動挑的備援字型（使用者自己選的字型除外） */
  private get autoFallbacks() { return this.fallbacks.filter(f => !f.manual); }

  /**
   * 依原字型挑備援字型：漢字地區不同扣分最重（繁中文件用簡中字型補字，字形會不一樣；打了假名就是日文），
   * 其次是風格不同，再來是粗細差距
   */
  private pickFallback(text: string, want: { kind?: FontKind; weight?: number; region?: HanRegion | null }) {
    const covering = this.autoFallbacks.filter(f => this.fontCovers(f.font, text.replace(/\s/g, "")));
    if (covering.length <= 1) return covering[0];
    const kind = want.kind ?? "sans";
    const weight = want.weight ?? 400;
    const score = (f: (typeof covering)[number]) =>
      (want.region && f.region && f.region !== want.region ? 100 : 0) + (f.kind && f.kind !== kind ? 10 : 0) + Math.abs((f.weight ?? 400) - weight) / 100;
    return covering.reduce((best, f) => (score(f) < score(best) ? f : best));
  }

  /**
   * 這段文字要哪一區的漢字寫法（和編輯頁挑備援字型下載的規則相同）：有韓文字母 → 韓文、有假名 → 日文、
   * 有漢字 → 看這一頁（文件）的寫法，看不出來再看這段文字本身；都看不出來就不指定（依加入順序）
   */
  private hanRegionFor(text: string, page?: number, fonts?: string[]): HanRegion | null {
    if (/[ᄀ-ᇿ㄰-㆏가-힣]/.test(text)) return "KR";
    if (/[぀-ヿㇰ-ㇿ]/.test(text)) return "JP";
    if (!/[㐀-鿿豈-﫿　-〿＀-￯]/.test(text)) return null;
    // 原字型的名稱看得出地區（例如 Noto Serif CJK TC）：以這一行為準，不看整頁
    // （同一頁有日文、韓文時，整頁會被當成日文，中文行就找不到中文字型）
    const own = fonts && fontRegion(fonts);
    if (own) return own;
    if (page !== undefined && page >= 0 && page < this.pageCount) {
      const { spans } = this.loadSpans(page);
      const r = hanRegionOf(spans.map(s => s.text), spans.flatMap(s => [s.baseFont, s.realName ?? ""]));
      if (r) return r;
    }
    return hanRegionOf([text], []);
  }

  /**
   * 替代字型和原字型的字面大小不同（例如思源黑體比華康黑體看起來大一點）：
   * 拿原字型與替代字型都有的字比較筆畫的實際高度，回傳字級要乘上的比例（0.9–1.1，差不到 2% 就不調）。
   */
  private sizeMatch(i: number, spanId: number, fb: mupdf.Font): number {
    const { spans, fonts } = this.loadSpans(i);
    const s = spans[spanId];
    const own = this.matchPdfFont(this.pageFonts(i), s.fontName);
    if (!own || !own.embedded) return 1;
    const key = `${own.ref.isIndirect() ? own.ref.asIndirect() : s.fontName}|${fb.getName()}`;
    const hit = this.sizeMatchCache.get(key);
    if (hit !== undefined) return hit;
    const cand: SubsetCandidate = { info: own, font: fonts[spanId] };
    // 取這一段原文裡的中日韓字或英文字母（標點、數字高度差異大，不適合比）
    const sample = [...new Set([...s.text].filter(c => /[\p{Script=Han}\p{L}]/u.test(c) && !/\s/.test(c)))].slice(0, 8);
    const ratios: number[] = [];
    for (const ch of sample) {
      const code = own.toUnicode.get(ch);
      if (code === undefined) continue;
      const g0 = own.type0 ? this.gidFor(cand, code, ch) : this.simpleGid(cand, code, ch);
      const g1 = fb.encodeCharacter(ch.codePointAt(0)!);
      if (!g0 || !g1) continue;
      const h0 = glyphInkHeight(cand.font, g0), h1 = glyphInkHeight(fb, g1);
      if (h0 > 4 && h1 > 4) ratios.push(h0 / h1);
    }
    let k = 1;
    if (ratios.length) {
      ratios.sort((a, b) => a - b);
      const median = ratios[Math.floor(ratios.length / 2)];
      k = Math.abs(median - 1) < 0.02 ? 1 : Math.min(1.1, Math.max(0.9, median));
    }
    this.sizeMatchCache.set(key, k);
    return k;
  }
  private sizeMatchCache = new Map<string, number>();
  /** 完整字型寫過的字形 → 字（用來產生正確的 ToUnicode） */
  private glyphNotes = new Map<mupdf.Font, Map<number, string>>();
  /** 這次修改用到、需要更新 ToUnicode 的字型物件 */
  private dirtyFonts = new Map<number, mupdf.Font>();

  /** 把記下的「字形 → 字」寫成字型的 ToUnicode（在同一個 journal 操作裡呼叫） */
  private fixToUnicode() {
    const doc = this.requireDoc();
    for (const [num, font] of this.dirtyFonts) {
      const notes = this.glyphNotes.get(font);
      if (!notes?.size) continue;
      const hex16 = (ch: string) => [...ch].map(c => {
        const cp = c.codePointAt(0)!;
        if (cp < 0x10000) return cp.toString(16).padStart(4, "0");
        const v = cp - 0x10000;
        return ((0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16));
      }).join("").toUpperCase();
      const entries = [...notes].sort((a, b) => a[0] - b[0]);
      const chunks: string[] = [];
      for (let k = 0; k < entries.length; k += 100) {
        const part = entries.slice(k, k + 100);
        chunks.push(`${part.length} beginbfchar\n${part.map(([g, ch]) => `<${g.toString(16).padStart(4, "0").toUpperCase()}> <${hex16(ch)}>`).join("\n")}\nendbfchar`);
      }
      const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
      const fontObj = doc.newIndirect(num).resolve();
      if (!fontObj || fontObj.isNull() || fontObj.get("Subtype").asName?.() !== "Type0") continue;
      fontObj.put("ToUnicode", doc.addStream(cmap, {}));
    }
    this.dirtyFonts.clear();
  }

  /**
   * 加字型／圖片到文件。MuPDF 會依內容快取加過的資源；「上一步」把物件撤掉後，快取仍回傳舊的物件編號
   * （指向已不存在的物件，寫進去的字或圖會看不到、之後的操作也會出錯）。
   * 遇到這種情況就在暫存文件建立，再搬進這份文件，得到一個真的存在的新物件。
   */
  private safeRef(make: (d: mupdf.PDFDocument) => mupdf.PDFObject): mupdf.PDFObject {
    const doc = this.requireDoc();
    // 不用 r.resolve()：對圖片串流 resolve() 之後用 garbage=3 以上存檔，MuPDF 會丟掉圖的資料（isStream／isDictionary 會自己找到物件）
    const alive = (r: mupdf.PDFObject) => { try { return r.isStream() || r.isDictionary(); } catch { return false; } };
    const ref = make(doc);
    if (alive(ref)) return ref;
    const tmp = new mupdf.PDFDocument();
    try { return doc.graftObject(make(tmp)); } finally { tmp.destroy(); }
  }
  /** 加入圖片（有透明遮罩時把遮罩改成 DeviceGray：MuPDF 會沿用 ICC 灰階色彩空間，
   *  規格要求 SMask 用 DeviceGray，Poppler 等閱讀器遇到別的會整張圖不畫，底下的舊字就露出來） */
  private imageRef(image: mupdf.Image): mupdf.PDFObject {
    return this.safeRef(d => addImage(d, image));
  }
  get hasFallbackFont() { return this.autoFallbacks.length > 0; }
  get fallbackNames() { return this.autoFallbacks.map(f => f.name); }

  private hasInk(font: mupdf.Font, gid: number): boolean {
    // 字形 0 是 .notdef（缺字時顯示的方框），有些字型畫得出來，但代表「沒有這個字」
    if (!(gid > 0)) return false;
    let m = this.inkCache.get(font);
    if (!m) { m = new Map(); this.inkCache.set(font, m); }
    if (!m.has(gid)) m.set(gid, glyphHasInk(font, gid));
    return m.get(gid)!;
  }
  /** 一般字型（非子集）是否涵蓋所有字 */
  private fontCovers(font: mupdf.Font, text: string): boolean {
    return [...text].every(ch => {
      if (ch === " " || ZERO_WIDTH.test(ch)) return true;
      const gid = font.encodeCharacter(ch);
      return gid > 0 && (/\s/.test(ch) || this.hasInk(font, gid));
    });
  }
  /**
   * 字碼 → 字形編號。CID 字型用 CIDToGIDMap；簡單字型（TrueType/Type1）的字形編號由字型自己的 cmap 決定，
   * 不等於字碼：依序試 Unicode、符號字型的 0xF000+字碼，都沒有才退回字碼本身。
   */
  private gidFor(c: SubsetCandidate, code: string, ch: string): number {
    if (c.info.type0) return c.info.gidOf(code);
    const n = parseInt(code, 16);
    return c.font.encodeCharacter(ch) || c.font.encodeCharacter(0xf000 + n) || n;
  }
  /** 簡單字型找不到字形編號（例如 Type1／CFF 子集沒有 cmap）時回傳 null */
  private simpleGid(c: SubsetCandidate, code: string, ch: string): number | null {
    const n = parseInt(code, 16);
    return c.font.encodeCharacter(ch) || c.font.encodeCharacter(0xf000 + n) || null;
  }
  /** 一個字的寬度：簡單字型優先用 PDF 記錄的寬度（與原檔排版一致），否則用字型本身的寬度 */
  private charWidth(c: SubsetCandidate, code: string, ch: string, size: number): number {
    if (!c.info.type0) {
      const w = c.info.widths?.get(parseInt(code, 16));
      // 負的字寬（LibreOffice 直書）：字形還是往前畫，寬度取絕對值
      if (w !== undefined) return (Math.abs(w) / 1000) * size;
    }
    return c.font.advanceGlyph(this.gidFor(c, code, ch)) * size;
  }

  /** 這個子集字型能不能寫出這個字（ToUnicode 有對應、且字形真的有筆畫） */
  private subsetHas(c: SubsetCandidate, ch: string): boolean {
    const code = c.info.toUnicode.get(ch);
    if (code === undefined) return false;
    if (/\s/.test(ch)) return true;
    if (c.info.type0) return this.hasInk(c.font, this.gidFor(c, code, ch));
    // Type3：ToUnicode 來自 PDF、而且有寬度就表示有這個字形
    if (c.info.type3) return !!c.info.tuFromPdf && (c.info.widths?.get(parseInt(code, 16)) ?? 0) > 0;
    // 簡單字型：找得到字形就檢查筆畫；找不到（CFF 子集）時，ToUnicode 來自 PDF 且 /Widths 有寬度就表示子集裡有這個字
    const fromPdf = !!c.info.tuFromPdf && Math.abs(c.info.widths?.get(parseInt(code, 16)) ?? 0) > 0;
    const gid = this.simpleGid(c, code, ch);
    if (gid !== null && this.hasInk(c.font, gid)) return true;
    // Type1（LaTeX 的 CMR、CMTI…）：/Widths 和 ToUnicode 列出整個字碼範圍，子集卻只留用到的字形。
    // 依字形名稱查不到、或查到但沒筆畫，就是真的沒有（不能照 /Widths 當成有，會寫出空白）
    // 引擎拿到的字型用的是字型內建的編碼（字碼 → 字形），不一定是 Unicode：重音「´」的 Unicode 查不到、字碼 0x13 才查得到
    if (c.info.type1File) {
      // 字型內建的編碼常常是 StandardEncoding（沒有 é），PDF 靠 /Differences 指到 eacute：
      // 以 PDF 的字碼 → 字形名稱、再看 CharSet 有沒有這個名稱為準（LaTeX 的 Times：é É ô）
      const name = c.info.type1Names?.byCode.get(parseInt(code, 16));
      if (name) return c.info.type1Names!.charSet.has(name);
      const byCode = c.font.encodeCharacter(parseInt(code, 16));
      return byCode > 0 && this.hasInk(c.font, byCode);
    }
    // Type1／CFF 字型檔沒有 cmap：MuPDF 依 Unicode 找到的編號不一定是 PDF 畫的字形（LibreOffice 匯出的思源黑體：
    // 「d」→ 100，剛好是空字形）。這時以 ToUnicode 與 /Widths 為準
    if (gid !== null && !c.info.noCmap) return false;
    return fromPdf;
  }

  /**
   * 整份文件裡與 baseFont 同一套（同家族、同樣式）的所有內嵌子集。
   * 有些 PDF 每頁各存一份子集：第 1 頁缺的字，第 3 頁可能有。
   */
  private familyCache = new Map<string, SubsetCandidate[]>();
  private familySubsets(baseFont: string): SubsetCandidate[] {
    const key = fontKey(baseFont);
    const hit = this.familyCache.get(key);
    if (hit) return hit;
    const list: SubsetCandidate[] = [];
    const seen = new Set<number>();
    for (let p = 0; p < this.pageCount; p++) {
      const { spans, fonts } = this.loadSpans(p);
      const pf = this.pageFonts(p);
      const names = new Set<string>();
      spans.forEach((s, k) => {
        if (names.has(s.fontName)) return;
        names.add(s.fontName);
        const info = this.matchPdfFont(pf, s.fontName);
        if (!info || !info.embedded || fontKey(info.baseFont) !== key) return;
        const id = info.ref.isIndirect() ? info.ref.asIndirect() : -1 - list.length;
        if (seen.has(id)) return;
        seen.add(id);
        list.push({ info, font: fonts[k] });
      });
      // 同名的字型可能不只一個（Word 會把同一字型拆成中文用的 CID 字型＋英數字用的 WinAnsi 字型，名稱完全相同），
      // 上面只看得到第一個；資源裡其他同家族的嵌入字型直接讀字型檔加進來
      for (const info of pf) {
        if (!info.embedded || fontKey(info.baseFont) !== key || !info.ref.isIndirect() || seen.has(info.ref.asIndirect())) continue;
        const font = this.loadEmbeddedFont(info);
        if (!font) continue;
        seen.add(info.ref.asIndirect());
        list.push({ info, font });
      }
    }
    this.familyCache.set(key, list);
    return list;
  }

  /** 直接讀 PDF 字型的內嵌字型檔（給 stext 沒有提供 Font 物件的同名字型用） */
  private loadEmbeddedFont(info: PdfFontInfo): mupdf.Font | null {
    const id = info.ref.isIndirect() ? info.ref.asIndirect() : -1;
    if (this.extraFonts.has(id)) return this.extraFonts.get(id)!;
    try {
      const obj = info.ref.resolve();
      const desc = info.type0 ? obj.get("DescendantFonts").get(0).resolve() : obj;
      const fd = desc.get("FontDescriptor").resolve();
      for (const k of ["FontFile2", "FontFile3", "FontFile"]) {
        const ff = fd.get(k);
        if (ff.isNull()) continue;
        // 注意：readStream 要在間接參照上呼叫
        const bytes = streamBytes(ff);
        const font = new mupdf.Font(info.baseFont, bytes);
        this.extraFonts.set(id, font);
        return font;
      }
    } catch { /* 讀不到就略過 */ }
    this.extraFonts.set(id, null);
    return null;
  }
  /** 換檔時釋放上一份文件讀進來的字型（WASM 記憶體不會自己回收） */
  private freeExtraFonts() {
    for (const f of this.extraFonts.values()) f?.destroy();
    this.extraFonts.clear();
  }
  /** 釋放這個引擎佔用的全部 WASM 記憶體（文件、備援字型、額外字型） */
  destroy() {
    this.freeExtraFonts();
    for (const f of this.fallbacks) f.font.destroy();
    this.fallbacks = [];
    this.glyphNotes.clear();
    this.doc?.destroy();
    this.doc = null;
    this.invalidate();
  }
  /** 依字型物件編號快取（每次修改後 familyCache 會清掉，字型檔不必重讀） */
  private extraFonts = new Map<number, mupdf.Font | null>();

  /**
   * 用原字型（含同一份文件其他頁的同名子集）組出整段文字。
   * 每個字取第一個有這個字的子集；全部字都找得到才成功。
   */
  private originalRuns(i: number, spanId: number, text: string, size: number): { runs: Run[]; missing: string[]; usedOther: boolean; nearby?: string; fallback?: { name: string; missing: string[]; mixed?: true; fauxBold?: true } } {
    const { spans, fonts } = this.loadSpans(i);
    const s = spans[spanId];
    const own = this.matchPdfFont(this.pageFonts(i), s.fontName);
    const cands: SubsetCandidate[] = [];
    if (own && own.embedded) cands.push({ info: own, font: fonts[spanId] });
    const chars = useLigatures([...text], ch => cands.some(c => this.subsetHas(c, ch)));
    // 符號字型（根號、分數線…，PDF 裡記成 a、l 這種字母）：原本就有的字照原樣留著（還是那個符號），
    // 新打的字不能用符號字型寫（會變成別的符號或缺字），改用這一頁附近一般文字的字型（例如講義裡的 Times New Roman 斜體）
    let isNew: boolean[] | null = null;
    let donors: SubsetCandidate[] = [];
    if (s.symbol) {
      const o = [...s.text];
      let p = 0;
      isNew = chars.map(ch => { if (p < o.length && ch === o[p]) { p++; return false; } return true; });
      if (isNew.some(Boolean)) donors = this.nearbyFonts(i, spanId);
    }
    // 空白：子集裡有就照用；沒有就當成位移（不算缺字，才不會整行被換成備援字型）
    const pick = (cs: SubsetCandidate[]): (SubsetCandidate | typeof GAP | null)[] =>
      chars.map((ch, k) => (ZERO_WIDTH.test(ch) ? GAP : (isNew?.[k] ? donors : cs).find(c => this.subsetHas(c, ch)) ?? (/\s/.test(ch) ? GAP : null)));
    let chosen = pick(cands);
    let missing = [...new Set(chars.filter((_, k) => !chosen[k]))];
    let usedOther = false;
    if (missing.length && own && own.embedded) {
      const ownId = own.ref.isIndirect() ? own.ref.asIndirect() : null;
      const others = this.familySubsets(own.baseFont).filter(c => !(c.info.ref.isIndirect() && c.info.ref.asIndirect() === ownId));
      if (others.length) {
        chosen = pick([...cands, ...others]);
        missing = [...new Set(chars.filter((_, k) => !chosen[k]))];
        usedOther = missing.length === 0 && chosen.some(c => c && c !== GAP && c !== cands[0]);
      }
    }
    // 符號區塊：附近的字型也沒有的新字，只有這些字用備援字型（符號本身仍用原字型，不會整段被換掉）
    let fb: { name: string; font: mupdf.Font } | undefined;
    if (missing.length && isNew && chars.every((_, k) => chosen[k] || isNew![k])) {
      fb = this.pickFallback(missing.join(""), { kind: s.kind, weight: s.weight, region: this.hanRegionFor(text, i, [s.baseFont, s.realName ?? ""]) });
    }
    // 一般文字：原字型子集只缺幾個字（例如改數字時子集裡沒有「5」）→ 只有缺的字用備援字型（風格、粗細、字高對齊原字型），
    // 其他字照原字型寫，不會因為一個字整段換掉。缺的字比原字型有的還多時，整段換成同一套比較一致（交給後面的步驟）
    let mixed: { k: number; bolden: number } | null = null;
    if (missing.length && !isNew && own && own.embedded) {
      const solid = chosen.filter(c => c && c !== GAP).length;
      const need = chosen.filter(c => !c).length;
      const f = solid && need <= solid ? this.pickFallback(missing.join(""), { kind: s.kind, weight: s.weight, region: this.hanRegionFor(text, i, [s.baseFont, s.realName ?? ""]) }) : undefined;
      // 備援字型就是原字型那一套（例如原文是思源黑體）：整段用它才完全一致，不混
      const same = f && !s.bold && !s.italic && (f.aliases.has(fontKey(s.baseFont)) || (!!s.realName && f.aliases.has(fontKey(s.realName))));
      if (f && !same) { fb = f; mixed = { k: this.sizeMatch(i, spanId, f.font), bolden: fauxBoldFor(s.weight, f.weight) }; }
    }
    if (missing.length && !fb) return { runs: [], missing: missing.length ? missing : chars, usedOther: false };
    // 連續使用同一個子集的字合成一段；空白位移放進 TJ 陣列
    type Cur = { c: SubsetCandidate; hex: string; parts: (string | number)[]; width: number; gaps: boolean };
    const runs: Run[] = [];
    let cur: Cur | null = null;
    let fbText = "";
    const flushFb = (at: number) => {
      if (!fbText) return;
      const k = mixed?.k ?? 1;
      const n = [...fbText].length;
      const r = this.fullFontRun(fb!.font, fbText, size * k, { before: chars[at - n - 1], after: chars[at] });
      if (k !== 1) r.scale = k;
      if (mixed?.bolden) r.bolden = mixed.bolden;
      runs.push(r);
      fbText = "";
    };
    const gapW = size * spaceEm(s.realName ?? s.baseFont);
    let pendingGap = 0;
    chars.forEach((ch, k) => {
      const c = chosen[k];
      if (!c) { if (cur) { runs.push(toRun(cur)); cur = null; } fbText += ch; return; }
      flushFb(k);
      if (c === GAP) {
        if (ZERO_WIDTH.test(ch)) return;
        if (cur) { cur.parts.push(-Math.round(gapW / size * 1000)); cur.width += gapW; cur.gaps = true; }
        else pendingGap += gapW;
        return;
      }
      const code = c.info.toUnicode.get(ch)!;
      const w = this.charWidth(c, code, ch, size);
      if (cur && cur.c === c) {
        cur.hex += code; cur.width += w;
        const last = cur.parts[cur.parts.length - 1];
        if (typeof last === "string") cur.parts[cur.parts.length - 1] = last + code; else cur.parts.push(code);
      } else {
        if (cur) runs.push(toRun(cur));
        cur = { c, hex: code, parts: [code], width: w, gaps: false };
        if (pendingGap) { cur.parts.unshift(-Math.round(pendingGap / size * 1000)); cur.width += pendingGap; cur.gaps = true; pendingGap = 0; }
      }
    });
    if (cur) runs.push(toRun(cur));
    flushFb(chars.length);
    const nearby = isNew ? chosen.find((c, k) => isNew![k] && c && c !== GAP) as SubsetCandidate | undefined : undefined;
    return { runs, missing: [], usedOther, nearby: nearby?.info.baseFont, fallback: fb ? { name: fb.name, missing, ...(mixed ? { mixed: true as const } : {}), ...(mixed?.bolden ? { fauxBold: true as const } : {}) } : undefined };
    function toRun(r: Cur): Run {
      return { makeRef: () => r.c.info.ref, hex: r.hex, width: r.width,
        ...(r.gaps ? { tj: r.parts.map(x => (typeof x === "number" ? String(x) : `<${x}>`)).join(" ") } : {}) };
    }
  }

  /**
   * 這一頁一般文字（不是符號字型）用到的內嵌字型，依離 spanId 的距離由近到遠。
   * 給符號區塊寫新字用：講義裡根號旁邊的 a、b 用 Times New Roman 斜體，新打的 b 也用它，看起來才一致。
   */
  private nearbyFonts(i: number, spanId: number): SubsetCandidate[] {
    const { spans, fonts } = this.loadSpans(i);
    const pf = this.pageFonts(i);
    const s = spans[spanId];
    const mid = (b: Rect) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const [x, y] = mid(s.bbox);
    const best = new Map<string, { c: SubsetCandidate; d: number }>();
    // 標成 Symbolic 但這一頁寫過真正單字的字型，也是一般文字字型
    const textFonts = new Set(spans.filter(o => wordy(o.text) || numeric(o.text) || cjk(o.text)).map(o => o.fontName));
    spans.forEach((o, k) => {
      if (o.symbol || k === spanId) return;
      const info = this.matchPdfFont(pf, o.fontName);
      if (!info || !info.embedded || (info.symbolic && !textFonts.has(o.fontName))) return;
      const [ox, oy] = mid(o.bbox);
      const d = Math.hypot(ox - x, oy - y);
      const prev = best.get(o.fontName);
      if (!prev || d < prev.d) best.set(o.fontName, { c: { info, font: fonts[k] }, d });
    });
    return [...best.values()].sort((a, b) => a.d - b.d).map(v => v.c);
  }

  /**
   * 用一套完整字型（Type0 / Identity-H）寫整段。
   * ctx：這段前後的字（只寫一行裡的幾個字時，判斷引號是不是在拉丁文字旁邊用）
   */
  private fullFontRun(font: mupdf.Font, text: string, size: number, ctx: { before?: string; after?: string } = {}): Run {
    const chars = [...text].filter(ch => !ZERO_WIDTH.test(ch));
    const gids = chars.map(ch => font.encodeCharacter(ch));
    // 中日韓字型的引號、撇號是全形（例如 l’hôtel 用思源黑體寫，’ 後面像多了一個空格）：
    // 夾在拉丁文字旁邊時，左右收到筆畫外留 0.06 em（同一套字型，只調位置）
    const adj = chars.map((ch, k) => {
      if (!TIGHT_QUOTE.test(ch) || gids[k] <= 0) return null;
      const prev = k > 0 ? chars[k - 1] : ctx.before ?? "", next = k + 1 < chars.length ? chars[k + 1] : ctx.after ?? "";
      if (!LATIN_NEAR.test(prev) && !LATIN_NEAR.test(next)) return null;
      const adv = font.advanceGlyph(gids[k]);
      if (adv < 0.7) return null;
      const ink = glyphInkX(font, gids[k]);
      if (!ink) return null;
      const sb = 0.06;
      const pre = Math.max(0, ink[0] - sb), post = Math.max(0, adv - ink[1] - sb);
      return pre + post > 0.05 ? { pre, post } : null;
    });
    // 記下每個字形是為了哪個字寫的：MuPDF 自動產生的 ToUnicode 可能把 利 對應成相容表意字 U+F9DD，複製／搜尋會錯
    let notes = this.glyphNotes.get(font);
    if (!notes) { notes = new Map(); this.glyphNotes.set(font, notes); }
    gids.forEach((g, k) => { if (g > 0) notes!.set(g, chars[k]); });
    return {
      makeRef: () => {
        const ref = this.safeRef(d => d.addFont(font));
        if (ref.isIndirect()) this.dirtyFonts.set(ref.asIndirect(), font);
        return ref;
      },
      hex: gids.map(g => g.toString(16).padStart(4, "0")).join(""),
      width: gids.reduce((w, g, k) => w + (font.advanceGlyph(g) - (adj[k] ? adj[k]!.pre + adj[k]!.post : 0)) * size, 0),
      ...(adj.some(Boolean) ? { tj: gids.map((g, k) => {
        const a = adj[k], code = `<${g.toString(16).padStart(4, "0")}>`;
        return a ? `${a.pre ? Math.round(a.pre * 1000) + " " : ""}${code}${a.post ? " " + Math.round(a.post * 1000) : ""}` : code;
      }).join(" ") } : {}),
    };
  }
  private standardFontFor(baseFont: string, bold: boolean, italic: boolean): string | null {
    const n = baseFont.toLowerCase();
    if (/times/.test(n)) return bold && italic ? "Times-BoldItalic" : bold ? "Times-Bold" : italic ? "Times-Italic" : "Times-Roman";
    if (/courier/.test(n)) return bold && italic ? "Courier-BoldOblique" : bold ? "Courier-Bold" : italic ? "Courier-Oblique" : "Courier";
    if (/helvetica|arial/.test(n)) return bold && italic ? "Helvetica-BoldOblique" : bold ? "Helvetica-Bold" : italic ? "Helvetica-Oblique" : "Helvetica";
    return null;
  }

  // ---------------- 規劃與套用修改 ----------------
  planEdit(i: number, spanId: number, text: string): EditPlan {
    if (needsShaping(text, this.loadSpans(i).spans[spanId]?.text ?? "")) return unsupportedPlan();
    return this.resolve(i, spanId, text, 1).plan;
  }

  /** 多行：每一行各自決定字型，合併成一個計畫（最不一致的那一行決定整體結果） */
  private resolve(i: number, spanId: number, text: string, size: number): { plan: EditPlan; lines: Run[][] } {
    const results = text.split(/\r?\n/).map(line => line.length
      ? this.resolveLine(i, spanId, line, size)
      : { plan: { source: "original" as FontSource, exact: true, missing: [] as string[] }, runs: [] as Run[] });
    const rank = (p: EditPlan) => (p.source === null ? 4 : p.source === "fallback" ? 3 : p.source === "registered" ? (p.exact ? 1 : 2) : 0);
    const worst = results.reduce((a, b) => (rank(b.plan) > rank(a.plan) ? b : a)).plan;
    const plan: EditPlan = {
      ...worst,
      exact: results.every(r => r.plan.exact),
      missing: [...new Set(results.filter(r => r.plan.source !== "original" && r.plan.source !== "standard").flatMap(r => r.plan.missing))],
      fromOtherSubset: results.some(r => r.plan.fromOtherSubset) || undefined,
      nearby: results.find(r => r.plan.nearby)?.plan.nearby,
      fallbackName: results.find(r => r.plan.fallbackName)?.plan.fallbackName,
      mixed: allMixed(results.map(r => r.plan)),
    };
    return { plan, lines: results.map(r => r.runs) };
  }

  /** 決定一行文字的字型來源並組出要寫入的各段；plan.font 記錄這段屬於哪個原字型（介面提示要提供哪個字型用） */
  private resolveLine(i: number, spanId: number, text: string, size: number): { plan: EditPlan; runs: Run[] } {
    const r = this.resolveLineInner(i, spanId, text, size);
    const s = this.loadSpans(i).spans[spanId];
    return { plan: { ...r.plan, font: { baseFont: s.baseFont, realName: s.realName, kind: s.kind, weight: s.weight } }, runs: r.runs };
  }
  private resolveLineInner(i: number, spanId: number, text: string, size: number): { plan: EditPlan; runs: Run[] } {
    const { spans } = this.loadSpans(i);
    const s = spans[spanId];
    if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
    const info = this.matchPdfFont(this.pageFonts(i), s.fontName);

    // 1. 原字型（含同一份文件其他頁的同名子集）
    const orig = this.originalRuns(i, spanId, text, size);
    const missing = orig.fallback?.missing ?? orig.missing;
    // 符號區塊：符號本身仍是原字型，只有新打、附近字型也沒有的字用備援字型
    if (orig.fallback && !orig.fallback.mixed) return { plan: { source: "fallback", exact: false, missing: orig.fallback.missing, fallbackName: orig.fallback.name, nearby: orig.nearby, mixed: true }, runs: orig.runs };
    if (orig.runs.length && !orig.fallback) return { plan: { source: "original", exact: true, missing: [], fromOtherSubset: orig.usedOther, nearby: orig.nearby }, runs: orig.runs };

    // 2. 註冊的完整字型（本機字型 / 使用者選的字型檔 / 網站提供的同名開源字型）
    const key = normalizeFontName(s.baseFont);
    const reg = this.fonts.find(f => f.exactFor === key && this.fontCovers(f.font, text));
    if (reg) return { plan: { source: "registered", exact: reg.exact, missing }, runs: [this.fullFontRun(reg.font, text, size)] };

    // 只有缺的字用備援字型、其他字是原字型（沒有同名的完整字型可以整段用時）
    if (orig.fallback) return { plan: { source: "fallback", exact: false, missing, fallbackName: orig.fallback.name, mixed: true, fauxBold: orig.fallback.fauxBold, fromOtherSubset: orig.usedOther || undefined }, runs: orig.runs };

    // 3. 原字型是 PDF 標準字型、且文字是 Latin-1
    const std = info && !info.embedded ? this.standardFontFor(s.baseFont, s.bold, s.italic) : null;
    if (std && isLatin1(text)) {
      const font = new mupdf.Font(std);
      return {
        plan: { source: "standard", exact: true, missing },
        runs: [{
          makeRef: () => this.safeRef(d => d.addSimpleFont(font, "Latin")),
          hex: [...text].map(ch => ch.codePointAt(0)!.toString(16).padStart(2, "0")).join(""),
          width: [...text].reduce((w, ch) => w + font.advanceGlyph(font.encodeCharacter(ch)) * size, 0),
        }],
      };
    }

    // 4. 備援字型（思源黑體）；原文本來就是思源黑體 Regular → 同一套字，完全一致
    // 有多套能用時，挑風格（黑體／明體／楷書／圓體）與粗細最接近原字型的
    const fb = this.pickFallback(text, { kind: s.kind, weight: s.weight, region: this.hanRegionFor(text, i, [s.baseFont, s.realName ?? ""]) });
    if (fb) {
      const same = !s.bold && !s.italic && (fb.aliases.has(fontKey(s.baseFont)) || (!!s.realName && fb.aliases.has(fontKey(s.realName))));
      // 不是同一套字型時，字級依實際字高微調，讓新字和旁邊的舊字一樣大
      const k = same ? 1 : this.sizeMatch(i, spanId, fb.font);
      const run: Run = this.fullFontRun(fb.font, text, size * k);
      if (k !== 1) run.scale = k;
      // 替代字型最粗的字重仍比原字型細很多（粗楷、粗圓）：仿粗體補上粗細差距
      const bolden = same ? 0 : fauxBoldFor(s.weight, fb.weight);
      if (bolden) run.bolden = bolden;
      return { plan: { source: same ? "registered" : "fallback", exact: same, missing, fallbackName: fb.name, fauxBold: bolden ? true : undefined }, runs: [run] };
    }
    return { plan: { source: null, exact: false, missing, needFontFor: s.baseFont }, runs: [] };
  }

  /** 偵測區塊底色：外擴 pad pt 渲染，取出現最多次的顏色 */
  detectBackground(i: number, bbox: Rect, pad = 2): RGB {
    return this.backgroundStats(i, bbox, pad).color;
  }

  /**
   * 底色，以及背景是不是一整片同樣的顏色：spread＝框外那一圈（不算字）亮度的 10%～90% 範圍，
   * 漸層、照片會比較大（純色背景是 0）
   */
  private backgroundStats(i: number, bbox: Rect, pad = 2): { color: RGB; spread: number } {
    let c = this.bgCache.get(i);
    if (!c) {
      const pix = this.requireDoc().loadPage(i).toPixmap(mupdf.Matrix.scale(BG_SCALE, BG_SCALE), mupdf.ColorSpace.DeviceRGB, false);
      // getPixels() 是 WASM 記憶體視圖，記憶體擴充後會失效 → 複製
      c = { w: pix.getWidth(), h: pix.getHeight(), stride: pix.getStride(), n: pix.getNumberOfComponents(), px: Uint8Array.from(pix.getPixels()) };
      pix.destroy();
      this.bgCache.set(i, c);
    }
    const x0 = Math.max(0, Math.floor((bbox[0] - pad) * BG_SCALE)), y0 = Math.max(0, Math.floor((bbox[1] - pad) * BG_SCALE));
    const x1 = Math.min(c.w, Math.ceil((bbox[2] + pad) * BG_SCALE)), y1 = Math.min(c.h, Math.ceil((bbox[3] + pad) * BG_SCALE));
    // 範圍內的字（含陰影）的顏色不算底色：漸層背景每個像素都略有不同，原本「出現最多次的顏色」會變成白字本身（Canva 深藍漸層上的白字）。
    // 相近的顏色歸成一組（每色 16 階），取最多的那一組裡最常出現的顏色；框外那一圈多半是背景，權重加大
    const ink = this.loadSpans(i).spans.filter(o => o.bbox[0] < bbox[2] && o.bbox[2] > bbox[0] && o.bbox[1] < bbox[3] && o.bbox[3] > bbox[1])
      .flatMap(o => o.shadow ? [o.color, o.shadow.color] : [o.color]).map(v => v.map(x => x * 255));
    const isInk = (r: number, g: number, b: number) => ink.some(v => Math.abs(v[0] - r) < 40 && Math.abs(v[1] - g) < 40 && Math.abs(v[2] - b) < 40);
    const ix0 = bbox[0] * BG_SCALE, iy0 = bbox[1] * BG_SCALE, ix1 = bbox[2] * BG_SCALE, iy1 = bbox[3] * BG_SCALE;
    const buckets = new Map<number, number>();
    const exact = new Map<number, number>(), exactBg = new Map<number, number>();
    const ring: number[] = [];
    const quant = (key: number) => (((key >> 20) & 15) << 8) | (((key >> 12) & 15) << 4) | ((key >> 4) & 15);
    const step = Math.max(1, Math.floor(((x1 - x0) * (y1 - y0)) / 4000));
    let k = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (k++ % step) continue;
      const p = y * c.stride + x * c.n, r = c.px[p], g = c.px[p + 1], b = c.px[p + 2];
      const key = (r << 16) | (g << 8) | b;
      exact.set(key, (exact.get(key) ?? 0) + 1);
      if (isInk(r, g, b)) continue;
      const inside = x >= ix0 && x < ix1 && y >= iy0 && y < iy1;
      const w = inside ? 1 : 4;
      if (!inside) ring.push(0.299 * r + 0.587 * g + 0.114 * b);
      const q = quant(key);
      buckets.set(q, (buckets.get(q) ?? 0) + w);
      exactBg.set(key, (exactBg.get(key) ?? 0) + w);
    }
    const rgb = (key: number): RGB => [(key >> 16) / 255, ((key >> 8) & 255) / 255, (key & 255) / 255];
    if (buckets.size) {
      let bq = 0, bn = -1;
      for (const [q, n] of buckets) if (n > bn) { bq = q; bn = n; }
      let best = 0, bestN = -1;
      for (const [key, n] of exactBg) if (quant(key) === bq && n > bestN) { best = key; bestN = n; }
      ring.sort((a, b) => a - b);
      const spread = ring.length >= 10 ? ring[Math.floor(ring.length * 0.9)] - ring[Math.floor(ring.length * 0.1)] : 0;
      return { color: rgb(best), spread };
    }
    // 整塊都是字的顏色（例如白底白字）：退回出現最多次的顏色
    if (exact.size === 0) return { color: [1, 1, 1], spread: 0 };
    let best = 0xffffff, bestN = -1;
    for (const [key, n] of exact) if (n > bestN) { best = key; bestN = n; }
    return { color: rgb(best), spread: 0 };
  }

  /**
   * 原字的字距：水平的一段、至少 3 個字，每兩個字之間多出來的空隙都差不多（±0.5 pt）而且明顯（> 0.05 個字級）
   * → 回傳那個空隙（pt），沒有就 0。Word、LibreOffice「字元間距加寬」的標題（每個字後面多 12 pt）
   */
  private letterSpacing(i: number, ids: number[]): number {
    const { spans, boxes } = this.loadSpans(i);
    const own = ids.map(id => spans[id]).filter(Boolean);
    if (!own.length || own.some(s => Math.abs(s.dir[1]) > 0.01 || s.dir[0] < 0)) return 0;
    const bs = ids.flatMap(id => (boxes[id] ?? []).filter(b => b[2] > b[0])).sort((a, b) => a[0] - b[0]);
    if (bs.length < 3) return 0;
    const gaps = bs.slice(1).map((b, k) => b[0] - bs[k][2]);
    const sorted = [...gaps].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
    const size = Math.max(...own.map(s => s.size));
    if (med <= Math.max(0.5, size * 0.05) || gaps.some(g => Math.abs(g - med) > 0.5)) return 0;
    return med;
  }
  /**
   * 這一行是置中排的嗎：上下有別的行和它中心相同（±1.5 pt）、起點不同（論文的作者、單位一組組置中），
   * 而且沒有別的行和它起點相同（段落的行左邊對齊、起點相同）。
   * 回傳中心與新字可以排到的左右界：頁面正文的左右邊，且不碰到同一條基線上的別段字
   */
  private centerOf(i: number, bbox: Rect, ids: number[]): { mid: number; min: number; max: number } | undefined {
    const { spans } = this.loadSpans(i);
    const own = new Set(ids);
    const base = spans[ids[0]]?.origin[1];
    if (base === undefined) return undefined;
    const body = spans.filter(s => s.text.trim() && Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0);
    const others = body.filter(s => !own.has(s.id) && Math.abs(s.origin[1] - base) > 1);
    const cx = (bbox[0] + bbox[2]) / 2;
    if (others.some(s => Math.abs(s.bbox[0] - bbox[0]) < 1)) return undefined;
    if (!others.some(s => Math.abs((s.bbox[0] + s.bbox[2]) / 2 - cx) < 1.5 && Math.abs(s.bbox[0] - bbox[0]) > 2 && Math.abs(s.origin[1] - base) < 60)) return undefined;
    let min = Math.min(...body.map(s => s.bbox[0])), max = Math.max(...body.map(s => s.bbox[2]));
    for (const s of body) {
      if (own.has(s.id) || Math.abs(s.origin[1] - base) > 1) continue;
      if (s.bbox[2] <= bbox[0] + 0.5) min = Math.max(min, s.bbox[2] + 2);
      else if (s.bbox[0] >= bbox[2] - 0.5) max = Math.min(max, s.bbox[0] - 2);
    }
    return { mid: cx, min, max };
  }
  /** 改字時沿用原字距：字級改了就照比例 */
  private letterFor(i: number, ids: number[], text: string, ratio: number): { tc: number; counts: number[] } | undefined {
    const tc = this.letterSpacing(i, ids) * ratio;
    return tc > 0 ? { tc, counts: text.split(/\r?\n/).map(l => [...l].length) } : undefined;
  }

  /** 套用修改（單一區塊）。回傳實際用的字型來源；放不下時丟 overflow，不寫入 */
  applyEdit(i: number, spanId: number, req: EditRequest): EditPlan {
    const { spans } = this.loadSpans(i);
    const s = spans[spanId];
    if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
    if (needsShaping(req.text, s.text)) throw scriptError();
    const size = req.size ?? s.size;
    const color = req.color ?? s.color;
    const { plan, lines } = this.resolve(i, spanId, req.text, size);
    this.requireFonts(plan);
    const styled = lines.map(runs => runs.map(r => ({ ...r, size: size * (r.scale ?? 1), color })));
    const origS = { text: s.text, bbox: [...s.bbox] as Rect };
    const letter = this.letterFor(i, [s.id], req.text, size / s.size);
    const center = req.origin || req.bbox && Math.abs(req.bbox[0] - s.bbox[0]) > 0.5 ? undefined : this.centerOf(i, s.bbox, [s.id]);
    this.writeLines(i, { origin: req.origin ?? s.origin, dir: s.dir, bbox: req.bbox ?? s.bbox, orig: s.bbox, bg: req.bg, lineHeight: req.lineHeight ?? size * LINE_HEIGHT, maxSize: size, push: req.pushDown && !req.offset, shift: req.offset, pushRight: req.pushRight !== false, shadow: s.shadow, own: [s.id], letter, center }, styled);
    this.record(false, i, spanId, req, origS);
    return plan;
  }

  private requireFonts(plan: EditPlan) {
    if (!plan.source) throw new EngineError("no-font", `需要字型「${plan.needFontFor}」或備援字型才能寫入這些字：${plan.missing.join("")}`, { font: plan.needFontFor ?? "", missing: plan.missing.join("") });
  }

  /**
   * 共用的寫入：檢查寬高 → redaction 刪除舊字 → 補底色 → 每行一個文字矩陣，每段各自的字型、字級、顏色。
   * 放不下時丟 overflow / overflow-height，不會改動文件。
   */
  /**
   * 範圍上下緣碰到別行的字（基線在 [firstBase, lastBase] 之外、左右有重疊）時往內縮到那行字的邊緣，
   * 但不越過要改的行的基線（自己的字一定要刪得到）。只處理橫排；on=false 時原樣回傳。
   */
  /**
   * 斜著排的字要刪、要補底色的範圍。
   * 刪字：MuPDF 只要字的整個字型字框（含上伸、下伸，Noto 上緣到 1.07 個字級）碰到範圍就刪，
   * 上一段 40 pt 的大字往下伸 12 pt 就會碰到。所以每個字只給一條貼著基線、跟著文字轉的窄帶
   * （基線上 0.3 個字級內）：自己的字框一定涵蓋它，上下別段的字框碰不到。
   * 底色：沿文字方向包住舊字和新字的四邊形（用字實際的範圍）
   */
  private tiltedArea(i: number, own: Set<number>, origin: [number, number], dir: [number, number], minOff: number, width: number, nLines: number, lineHeight: number, shadow?: { dx: number; dy: number }) {
    const { spans, quads: all } = this.loadSpans(i);
    const down: [number, number] = [-dir[1], dir[0]];
    const along = (p: [number, number]) => (p[0] - origin[0]) * dir[0] + (p[1] - origin[1]) * dir[1];
    const across = (p: [number, number]) => (p[0] - origin[0]) * down[0] + (p[1] - origin[1]) * down[1];
    const at = (a: number, c: number): [number, number] => [origin[0] + dir[0] * a + down[0] * c, origin[1] + dir[1] * a + down[1] * c];
    // 陰影（同樣的字偏一點畫在下面）不是獨立的一段：照偏移一起刪、一起蓋
    const shifts = shadow ? [[0, 0], [shadow.dx, shadow.dy]] : [[0, 0]];
    const quads: mupdf.Quad[] = [];
    let a0 = minOff, a1 = width, c0 = 0, c1 = (nLines - 1) * lineHeight;
    for (const id of own) {
      const sp = spans[id];
      if (!sp) continue;
      const base = across(sp.origin);
      for (const q of all[id] ?? []) {
        const pts: [number, number][] = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]];
        const lo = Math.min(...pts.map(along)) - 0.3, hi = Math.max(...pts.map(along)) + 0.3;
        const top = Math.max(Math.min(...pts.map(across)), base - sp.size * 0.8), bot = Math.min(Math.max(...pts.map(across)), base + sp.size * 0.25);
        a0 = Math.min(a0, lo); a1 = Math.max(a1, hi); c0 = Math.min(c0, top); c1 = Math.max(c1, bot);
        const bandTop = base - sp.size * 0.3, bandBot = base;
        for (const [sx, sy] of shifts) {
          const [p0, p1, p2, p3] = [at(lo, bandTop), at(hi, bandTop), at(lo, bandBot), at(hi, bandBot)].map(p => [p[0] + sx, p[1] + sy]);
          quads.push([p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]]);
        }
      }
    }
    if (!quads.length) return null;
    // 底色不能蓋到別段的字（Canva 的「HOT」貼在「-50%」正下方）：上下兩邊收到別段字框外，
    // 但不收過自己的基線（下緣）和字的上半（上緣）
    const ownSpans = [...own].map(id => spans[id]).filter(Boolean);
    const baseMin = Math.min(...ownSpans.map(sp => across(sp.origin))), baseMax = Math.max(...ownSpans.map(sp => across(sp.origin)));
    const sizeMax = Math.max(...ownSpans.map(sp => sp.size));
    const floor = baseMax + (nLines - 1) * lineHeight + sizeMax * 0.02, ceil = baseMin - sizeMax * 0.6;
    spans.forEach((sp, id) => {
      if (own.has(id) || !sp.text.trim()) return;
      for (const q of all[id] ?? []) {
        const pts: [number, number][] = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]];
        const lo = Math.min(...pts.map(along)), hi = Math.max(...pts.map(along));
        if (hi <= a0 || lo >= a1) continue;
        const top = Math.min(...pts.map(across)), bot = Math.max(...pts.map(across));
        if (top >= floor && top < c1) c1 = Math.max(floor, top - 0.3);
        else if (bot <= ceil && bot > c0) c0 = Math.min(ceil, bot + 0.3);
      }
    });
    // 陰影偏移的部分也要蓋到：沿文字方向、垂直方向各自撐大
    if (shadow) {
      const da = shadow.dx * dir[0] + shadow.dy * dir[1], dc = shadow.dx * down[0] + shadow.dy * down[1];
      a0 = Math.min(a0, a0 + da); a1 = Math.max(a1, a1 + da); c0 = Math.min(c0, c0 + dc); c1 = Math.max(c1, c1 + dc);
    }
    const hull: [number, number][] = [at(a0, c0), at(a1, c0), at(a1, c1), at(a0, c1)];
    return { quads, hull };
  }
  private clearOfNeighbours(i: number, r: Rect, orig: Rect, firstBase: number, lastBase: number, on: boolean, own?: Set<number>): Rect {
    if (!on) return r;
    const out: Rect = [...r] as Rect;
    const across = (s: Span) => !!s.text.trim() && s.bbox[2] > out[0] + 0.5 && s.bbox[0] < out[2] - 0.5;
    const spans = this.loadSpans(i).spans.filter(across);
    // 這次要改的字（包括改短後不要的舊行）：一定要刪得到。知道是哪幾格（own）就照它；
    // 不知道時用「基線在原本範圍內」猜——但疊在一起的設計（Canva 的「HOT」貼紙壓在「-50%」上）別人的基線也會落在範圍內
    const isOwn = (s: Span) => own ? own.has(s.id) : s.origin[1] >= orig[1] && s.origin[1] <= orig[3];
    for (const s of spans) if (isOwn(s)) { firstBase = Math.min(firstBase, s.origin[1]); lastBase = Math.max(lastBase, s.origin[1]); }
    // 左右兩邊直放、斜放的字（論文左邊直排的 arXiv 編號）字框伸進範圍：那一側收回到它的字框外，
    // 但不收過自己的字（自己的字框只要還碰到範圍就會被刪）
    const { spans: all, boxes } = this.loadSpans(i);
    const ownBoxes = all.filter(isOwn).flatMap(s => boxes[s.id] ?? []).filter(b => b[2] > b[0]);
    if (ownBoxes.length) {
      // 收到自己第一個字的右緣、最後一個字的左緣為止：範圍只要還碰到那個字的字框就刪得到
      const firstR = Math.min(...ownBoxes.map(b => b[2])) - 0.3, lastL = Math.max(...ownBoxes.map(b => b[0])) + 0.3;
      const ownL = Math.min(...ownBoxes.map(b => b[0])), ownR = Math.max(...ownBoxes.map(b => b[2]));
      for (const s of all) {
        if (isOwn(s) || !s.text.trim() || (Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0)) continue;
        if (Math.min(s.bbox[3], out[3]) - Math.max(s.bbox[1], out[1]) <= 0) continue;
        const cx = (s.bbox[0] + s.bbox[2]) / 2;
        if (cx < ownL && s.bbox[2] > out[0] && s.bbox[2] + 0.1 < firstR) out[0] = s.bbox[2] + 0.1;
        else if (cx > ownR && s.bbox[0] < out[2] && s.bbox[0] - 0.1 > lastL) out[2] = s.bbox[0] - 0.1;
      }
    }
    for (const s of spans) {
      if (isOwn(s)) continue;
      const base = s.origin[1];
      if ((own || base > orig[3]) && base > lastBase + 0.5 && s.bbox[1] < out[3]) out[3] = Math.max(s.bbox[1] - 0.1, lastBase + 0.5);
      else if ((own || base < orig[1]) && base < firstBase - 0.5 && s.bbox[3] > out[1]) out[1] = Math.min(s.bbox[3] + 0.1, firstBase - 0.5);
    }
    return out;
  }
  private writeLines(i: number, g: {
    origin: [number, number]; dir: [number, number]; bbox: Rect; orig: Rect; bg?: RGB; lineHeight: number; maxSize: number; push?: boolean; shift?: [number, number];
    /** 段落重排：每一行起點相對 origin 沿文字方向的位移（首行縮排）、每一行的字距（Tc，左右對齊用） */
    xs?: number[]; tc?: number[];
    /** 每一行基線相對 origin 往下的距離（省略＝lineHeight × 行號）：直書保留原本的字距（數字前後多留的空） */
    ys?: number[];
    /** 比原本多出幾行（決定要不要往下推、推多少）；省略 = 行數 − 1（原本是一行） */
    added?: number;
    /** 寬度已經排好（段落重排）：稍微超出就壓縮，不丟 overflow */
    fit?: boolean;
    /** 單行變寬時，同一行緊接在後面的東西一起往右移 */
    pushRight?: boolean;
    /** 原字有陰影（Span.shadow）：同樣的字照偏移與顏色先寫一層在下面；刪字與底色範圍涵蓋陰影 */
    shadow?: { dx: number; dy: number; color: RGB };
    /** 這次要改的是哪幾格（span id）：其他格的字就算疊在範圍裡也不刪（clearOfNeighbours） */
    own?: number[];
    /** 原字有固定的字距（標題拉開字距）：每個字後面多 tc pt；counts＝每一行幾個字（算寬度用：最後一個字後面的不算） */
    letter?: { tc: number; counts: number[] };
    /** 置中的一行：mid＝中心 x，min／max＝新字可以排到的左右界（頁面正文的左右邊） */
    center?: { mid: number; min: number; max: number };
  }, lines: StyledRun[][]) {
    const doc = this.requireDoc();
    const { dir, lineHeight } = g;
    let origin = g.origin;
    const shiftRect = (r: Rect, d: { dx: number; dy: number }): Rect => [Math.min(r[0], r[0] + d.dx), Math.min(r[1], r[1] + d.dy), Math.max(r[2], r[2] + d.dx), Math.max(r[3], r[3] + d.dy)];
    if (g.shadow) g = { ...g, orig: shiftRect(g.orig, g.shadow) };
    let bbox = g.bbox;
    const SQUEEZE = 1.06;
    // 同一行往右推：新字比原本的位置寬（壓縮 6% 也放不下），而且後面緊接著別的東西 → 那些東西右移，範圍延伸到新字的右端
    let right: MovedRight | null = null;
    const horizontal = Math.abs(dir[0] - 1) < 0.01 && Math.abs(dir[1]) < 0.01;
    // 置中的一行（論文標題下的作者、單位）：新字照原本的中心排，變長變短都還是置中，不往右延伸
    let centered = false;
    if (g.center && lines.length === 1 && !g.shift && !g.fit && horizontal) {
      const w = lines[0].reduce((s, r) => s + r.width + (r.pre ?? 0), 0) + (g.letter ? g.letter.tc * Math.max(0, g.letter.counts[0] - 1) : 0);
      const x0 = g.center.mid - w / 2;
      if (x0 >= g.center.min - 0.5 && x0 + w <= g.center.max + 0.5) {
        origin = [x0, origin[1]];
        bbox = [Math.min(bbox[0], x0), bbox[1], Math.max(bbox[2], x0 + w + 0.5), bbox[3]];
        centered = true;
      } else {
        // 置中放不下：不改成往右延伸（整行偏到右邊、超出正文的右邊界），照置中能用的寬度說放不下，
        // 縮小字級的建議照這個寬度算，一次就放得下
        const avail = 2 * Math.min(g.center.mid - g.center.min, g.center.max - g.center.mid);
        throw new EngineError("overflow", `新文字寬 ${w.toFixed(1)} pt，置中只能排 ${avail.toFixed(1)} pt`, { width: Math.round(w * 10) / 10, available: Math.floor(avail * 10) / 10 });
      }
    }
    if (g.pushRight && !centered && lines.length === 1 && !g.shift && !g.fit && horizontal) {
      const w = lines[0].reduce((s, r) => s + r.width + (r.pre ?? 0), 0) + (g.xs?.[0] ?? 0) + (g.letter ? g.letter.tc * Math.max(0, g.letter.counts[0] - 1) : 0);
      if (w > (g.orig[2] - origin[0]) * SQUEEZE + 0.5) {
        right = this.captureRight(i, g.orig, origin[0] + w - g.orig[2], g.maxSize, w, origin[0]);
        if (right) bbox = [bbox[0], bbox[1], Math.max(g.orig[2], origin[0] + w + 0.5), bbox[3]];
      }
    }
    const bgStats = this.backgroundStats(i, bbox);
    const bg = g.bg ?? bgStats.color;
    // 底色不均勻（漸層、照片）而且用的就是偵測到的底色：不補實心底色（舊字已經刪掉，原本的背景會露出來；
    // 補一塊實心色在漸層上看得出方塊）。使用者自己選了別的底色就照畫
    // （介面傳來的底色是用字框取樣的，這裡用整個範圍取樣，會差一點點：落在背景的變化範圍內就算偵測到的底色）
    const tol = Math.max(16, bgStats.spread * 1.5) / 255;
    const fillBg = !(bgStats.spread > 6 && bg.every((v, k) => Math.abs(v - bgStats.color[k]) <= tol));
    // 在頁面座標量範圍：沿文字方向（寬）與往下方向（高）；往下 = 文字方向轉 90°
    const corners: [number, number][] = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]];
    const down: [number, number] = [-dir[1], dir[0]];
    const proj = (p: [number, number], v: [number, number]) => p[0] * v[0] + p[1] * v[1];
    const available = Math.max(...corners.map(c => proj(c, dir))) - proj(origin, dir);
    const off = (k: number) => g.xs?.[k] ?? 0;
    const lineWidths = lines.map((runs, k) => runs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) + (g.letter ? g.letter.tc * Math.max(0, (g.letter.counts[k] ?? 0) - 1) : 0));
    // 每一行的右端（相對 origin）：首行縮排的行可用寬度比較少
    const width = Math.max(...lineWidths.map((w, k) => w + off(k)));
    // 原檔常把字距壓得比字型寬度略窄（Word、「列印成 PDF」），照字型寬度算會多出 1–4%：
    // 超出 6% 以內就把該行水平壓縮放進範圍（肉眼看不出來），超過才算放不下
    const hscale = lineWidths.map((w, k) => { const av = available - off(k); return w > av + 0.5 ? Math.max(0, av) / w : 1; });
    const worst = lineWidths.reduce((b, w, k) => (w - (available - off(k)) * SQUEEZE > b.over ? { over: w - (available - off(k)) * SQUEEZE, k } : b), { over: 0.5, k: -1 });
    if (worst.k >= 0 && !g.fit) {
      const w = lineWidths[worst.k], av = available - off(worst.k);
      throw new EngineError("overflow", `新文字寬 ${w.toFixed(1)} pt，超過範圍 ${av.toFixed(1)} pt。請加大範圍或縮小字級`,
        { width: Math.round(w * 10) / 10, available: Math.round(av * 10) / 10 });
    }
    // 往下推：新的行放不進下方的空位時，才把下方內容整片往下移（只推不夠的那一段）；
    // 下方有空位（例如段落之間的空行）就直接寫進去，下方內容不動
    const added = g.added ?? lines.length - 1;
    const minOff = Math.min(0, ...lines.map((_, k) => off(k)));
    let pushBy = 0;
    if (g.push && added > 0) {
      const xs: [number, number] = [Math.min(origin[0] + minOff, g.orig[0], bbox[0]), Math.max(origin[0] + width, g.orig[2], bbox[2])];
      pushBy = this.pushAmount(i, g.orig[3], xs, origin, lines.length, lineHeight, g.maxSize, dir, added);
      if (pushBy === 0) {
        // 不推：範圍往下延伸到新的最後一行（那裡是空的），底色與刪字範圍跟著涵蓋
        const lastBottom = origin[1] + (lines.length - 1) * lineHeight + g.maxSize * DESCENT;
        bbox = [bbox[0], bbox[1], bbox[2], Math.max(bbox[3], Math.ceil(lastBottom * 10) / 10)];
        corners.splice(0, 4, [bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]);
      }
    }
    // 新的最後一行不能超出頁面：下方沒有東西可推時範圍會直接往下延伸，超出頁面底部的字等於不見了
    if (added > 0) {
      const pb = this.requireDoc().loadPage(i).getBounds();
      const pageCorners: [number, number][] = [[pb[0], pb[1]], [pb[2], pb[1]], [pb[0], pb[3]], [pb[2], pb[3]]];
      const last = proj(origin, down) + (lines.length - 1) * lineHeight + g.maxSize * DESCENT;
      const edge = Math.max(...pageCorners.map(c => proj(c, down)));
      if (last > edge + 0.5) throw new EngineError("push-overflow", `新的行會超出頁面底部 ${(last - edge).toFixed(1)} pt`, { extra: Math.ceil((last - edge) * 10) / 10 });
    }
    // 不往下推時，最後一行的下緣也要在範圍內，否則新行會蓋到範圍外、而那裡的舊內容不會被清掉
    if (added > 0 && !pushBy) {
      const need = proj(origin, down) + (lines.length - 1) * lineHeight + g.maxSize * DESCENT;
      const have = Math.max(...corners.map(c => proj(c, down)));
      if (need > have + 0.5) {
        throw new EngineError("overflow-height", `多行文字需要把範圍往下再加大 ${(need - have).toFixed(1)} pt`,
          { extra: Math.ceil((need - have) * 10) / 10, bottom: Math.ceil(need * 10) / 10 });
      }
    }
    // 先記錄下方要搬的內容（任何做不到的情況在動文件之前就丟錯）
    // 新文字左右佔的範圍：跨在切線上、但和這個範圍左右不重疊的圖片與文字（例如旁邊一欄的圖）留在原位
    const cols: [number, number] = [Math.min(origin[0] + minOff, g.orig[0]), Math.max(origin[0] + width, g.orig[2])];
    const moved = pushBy > 0 ? this.captureBelow(i, g.orig[3], pushBy, dir, cols) : null;
    // 底色會蓋住範圍內的線條（底線、表格框線、儲存格底色）：先記下來，補完底色再畫回去
    const keep = this.captureArtIn(i, bbox, right?.boxes);

    // 一次修改 = 一個 journal 操作：上一步只記錄變動的物件，不再複製整份文件
    doc.beginOperation("edit");
    try {
    const page = doc.loadPage(i) as mupdf.PDFPage;
    const pageBox = page.getBounds();
    if (moved) {
      // 下方整片：刪掉文字、完全在範圍內的線條與圖片（之後原樣往下畫回去）
      const area = page.createAnnotation("Redact");
      area.setRect([pageBox[0] - 1, moved.cutY, pageBox[2] + 1, moved.bottomY ?? pageBox[3] + 1]);
      this.protectTextStrokeWidths(page);
      page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_REMOVE, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    }
    if (right?.boxes.length) {
      // 同一行後面要右移的東西：各自塗除（之後右移畫回去）
      for (const b of right.boxes) page.createAnnotation("Redact").setRect([b[0] - 0.2, b[1] - 0.2, b[2] + 0.2, b[3] + 0.2]);
      this.protectTextStrokeWidths(page);
      page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_REMOVE, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    }
    // 1. redaction：真正刪除範圍內的舊文字（不動圖片與線條）
    const annot = page.createAnnotation("Redact");
    const ownSet = g.own ? new Set(g.own) : undefined;
    // 斜著排的字（Canva 貼紙轉 12°）：軸對齊的外框比字本身大很多，四個角會壓到旁邊的字（「-50%」的框蓋到「HOT」的 H）。
    // 知道是哪幾格時，改用每個字自己的字框刪、底色畫成跟著文字轉的四邊形
    const tilted = !horizontal && !moved && ownSet ? this.tiltedArea(i, ownSet, origin, dir, minOff, width, lines.length, lineHeight, g.shadow) : null;
    // 刪除範圍 = 使用者調整的範圍 ∪ 原始偵測範圍：就算使用者把框縮小，原文字也一定清乾淨（沿用 Python 版做法）
    // 範圍上下碰到別行的字（PowerPoint 匯出的行框常上下重疊幾 pt）時往內縮，否則 MuPDF 會連那一行一起刪掉
    const lastBase = origin[1] + (lines.length - 1) * lineHeight;
    const erase = this.clearOfNeighbours(i, [Math.min(bbox[0], g.orig[0]), Math.min(bbox[1], g.orig[1]), Math.max(bbox[2], g.orig[2]), Math.max(bbox[3], g.orig[3])], g.orig, origin[1], lastBase, horizontal && !moved, ownSet);
    annot.setRect(erase);
    if (tilted) annot.setQuadPoints(tilted.quads);
    this.protectTextStrokeWidths(page);
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);

    // 2. 字型、圖片掛回資源（redaction 可能把沒人用的原字型清掉）
    const pageObj = page.getObject();
    let res = pageObj.get("Resources");
    if (res.isNull()) { res = doc.newDictionary(); pageObj.put("Resources", res); }
    const dictOf = (name: string) => { let d = res.get(name); if (d.isNull()) { d = doc.newDictionary(); res.put(name, d); } return d; };
    const fontDict = dictOf("Font");
    let n = 0;
    const addFont = (r: Run) => {
      let key = `EdF${n}`;
      while (!fontDict.get(key).isNull()) key = `EdF${++n}`;
      fontDict.put(key, r.makeRef());
      return key;
    };
    const keys = lines.map(runs => runs.map(addFont));

    // 3. 內容串流：舊內容包在 q/Q，接著補底色、寫字（座標換回 PDF 空間）
    const inv = mupdf.Matrix.invert(page.getTransform());
    const tp = (p: [number, number]): [number, number] => [p[0] * inv[0] + p[1] * inv[2] + inv[4], p[0] * inv[1] + p[1] * inv[3] + inv[5]];
    const painted = this.clearOfNeighbours(i, bbox, g.orig, origin[1], lastBase, horizontal && !moved, ownSet);
    const paint = g.shadow ? shiftRect(painted, g.shadow) : painted;
    const [ax, ay] = tp([paint[0], paint[3]]), [bx, by] = tp([paint[2], paint[1]]);
    // 文字方向換到 PDF 座標（只取線性部分），組成文字矩陣
    let dx = dir[0] * inv[0] + dir[1] * inv[2], dy = dir[0] * inv[1] + dir[1] * inv[3];
    const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    const f = (v: number) => v.toFixed(3);
    // sk：斜著寫的比例（字的上方往前進方向偏），加在文字矩陣「往上」那一欄
    const tm = (o: [number, number], sk = 0) => { const [ox, oy] = tp(o); return `${f(dx)} ${f(dy)} ${f(-dy + sk * dx)} ${f(dx + sk * dy)} ${f(ox)} ${f(oy)} Tm `; };
    // 每一行一個文字矩陣：第 k 行的基線 = 原基線往下 k 個行距；每段先設顏色與字型字級
    const lineOps = (extra: [number, number], color?: RGB) => lines.map((runs, k) => {
      if (!runs.length) return "";
      const sx = (g.shift?.[0] ?? 0) + extra[0], sy = (g.shift?.[1] ?? 0) + extra[1];
      const tc = g.tc?.[k] ?? g.letter?.tc ?? 0;
      const dk = g.ys?.[k] ?? lineHeight * k;
      const start: [number, number] = [origin[0] + down[0] * dk + dir[0] * off(k) + sx, origin[1] + down[1] * dk + dir[1] * off(k) + sy];
      const show = (r: StyledRun, j: number) => {
        const c = (color ?? r.color).map(f).join(" ");
        // 段落左右對齊：這段前面多空一點（TJ 的數字是千分之一字級，負的往右）
        const pre = r.pre ? `[${f(-r.pre / r.size * 1000)}] TJ ` : "";
        // 仿粗體：填色＋同色描邊（2 Tr），寫完換回一般填色（0 Tr）
        if (r.bolden) return `${c} rg ${c} RG ${f(r.size * r.bolden)} w 2 Tr /${keys[k][j]} ${f(r.size)} Tf ${pre}${showOp(r)} 0 Tr`;
        return `${c} rg /${keys[k][j]} ${f(r.size)} Tf ${pre}${showOp(r)}`;
      };
      // 斜著畫的字（仿斜體）照樣斜著寫：整行同一個斜度就一個文字矩陣；斜度不同時每段各設一次，
      // 位置照前面各段的寬度往前推（有字距 Tc 時推不準，就不斜）
      const sk = runs[0].slant ?? 0;
      const perRun = !tc && runs.some(r => (r.slant ?? 0) !== sk);
      let adv = 0;
      return tm(start, perRun || tc ? 0 : sk) + `${f(hscale[k] * 100)} Tz ` + (tc ? `${f(tc)} Tc ` : "") +
        runs.map((r, j) => {
          const at = perRun ? tm([start[0] + dir[0] * adv, start[1] + dir[1] * adv], r.slant ?? 0) : "";
          adv += (r.width + (r.pre ?? 0)) * hscale[k];
          return at + show(r, j);
        }).join(" ") + (tc ? " 0 Tc" : "");
    });
    // 陰影先寫（在下面），再寫字
    const textOps = [...(g.shadow ? lineOps([g.shadow.dx, g.shadow.dy], g.shadow.color) : []), ...lineOps([0, 0])];
    let artOps = "";
    // 搬動的文字：用原字型寫回新位置
    const movedText = (m: { origin: [number, number]; runs: StyledRun[] }, dx: number, dy: number) => {
      const mk = m.runs.map(addFont);
      textOps.push(tm([m.origin[0] + dx, m.origin[1] + dy], m.runs[0]?.slant ?? 0) + "100 Tz " + m.runs.map((r, j) => `${r.color.map(f).join(" ")} rg /${mk[j]} ${f(r.size)} Tf ${showOp(r)}`).join(" "));
    };
    // 搬動的線條與圖片：原本的座標轉換 × 平移 × 換回 PDF 座標
    const toPdf = (ctm: mupdf.Matrix, dx: number, dy: number) => concat(concat(ctm, [1, 0, 0, 1, dx, dy]), inv).map(f).join(" ");
    const col = (c: number[], stroke: boolean) => {
      const op = c.length === 1 ? "g" : c.length === 4 ? "k" : "rg";
      const v = c.length === 1 || c.length === 4 ? c : toRGB(c);
      return `${v.map(f).join(" ")} ${stroke ? op.toUpperCase() : op}`;
    };
    const movedPath = (p: MovedPath, dx: number, dy: number) => {
      if (p.fill) artOps += `q ${toPdf(p.ctm, dx, dy)} cm ${col(p.color, false)} ${p.ops}${p.evenOdd ? "f*" : "f"} Q\n`;
      else artOps += `q ${toPdf(p.ctm, dx, dy)} cm ${col(p.color, true)} ${f(p.width)} w ${p.cap} J ${p.join} j ${f(p.miter)} M [${p.dashes.map(f).join(" ")}] ${f(p.phase)} d ${p.ops}S Q\n`;
    };
    let imN = 0;
    const movedImage = (image: mupdf.Image, ctm: mupdf.Matrix, dx: number, dy: number) => {
      const xobj = dictOf("XObject");
      let key = `EdIm${imN}`;
      while (!xobj.get(key).isNull()) key = `EdIm${++imN}`;
      xobj.put(key, this.imageRef(image));
      // MuPDF 回報的圖片矩陣以第一列像素在 y=0；PDF 的 Do 則在 y=1，要先上下翻轉，否則圖會倒過來、位置差一個圖高
      artOps += `q ${toPdf(concat([1, 0, 0, -1, 0, 1], ctm), dx, dy)} cm /${key} Do Q\n`;
    };
    if (moved) {
      for (const m of moved.texts) movedText(m, 0, m.dy);
      for (const p of moved.paths) movedPath(p, 0, p.dy ?? pushBy);
      for (const im of moved.images) movedImage(im.image, im.ctm, 0, im.dy);
    }
    if (right) {
      for (const m of right.texts) movedText(m, right.dx, 0);
      for (const p of right.paths) movedPath(p, right.dx, 0);
      for (const im of right.images) movedImage(im.image, im.ctm, right.dx, 0);
    }
    // 範圍內原有的線條：只畫在底色範圍內（裁切），不影響其他地方
    let keepOps = "";
    if (keep.length) {
      const toPdf0 = (ctm: mupdf.Matrix) => concat(ctm, inv).map(f).join(" ");
      const col0 = (c: number[], stroke: boolean) => {
        const op = c.length === 1 ? "g" : c.length === 4 ? "k" : "rg";
        const v = c.length === 1 || c.length === 4 ? c : toRGB(c);
        return `${v.map(f).join(" ")} ${stroke ? op.toUpperCase() : op}`;
      };
      // 斜排的字：裁切範圍和底色一樣用跟著文字轉的四邊形。用軸對齊的外框的話，重畫的背景（Canva 的紅色圓）
      // 會蓋到外框角落裡別段的字（「HOT」的 H）
      const clip = tilted
        ? `${tilted.hull.map((c, k) => { const [x, y] = tp(c); return `${f(x)} ${f(y)} ${k ? "l" : "m"}`; }).join(" ")} h W n\n`
        : `${f(Math.min(ax, bx))} ${f(Math.min(ay, by))} ${f(Math.abs(bx - ax))} ${f(Math.abs(by - ay))} re W n\n`;
      keepOps = `q ${clip}` +
        keep.map(p => p.fill
          ? `q ${toPdf0(p.ctm)} cm ${col0(p.color, false)} ${p.ops}${p.evenOdd ? "f*" : "f"} Q`
          : `q ${toPdf0(p.ctm)} cm ${col0(p.color, true)} ${f(p.width)} w ${p.cap} J ${p.join} j ${f(p.miter)} M [${p.dashes.map(f).join(" ")}] ${f(p.phase)} d ${p.ops}S Q`).join("\n") +
        "\nQ\n";
    }
    const ops =
      (!fillBg ? "Q\n"
        : tilted ? `Q\nq ${bg.map(f).join(" ")} rg ${tilted.hull.map((c, k) => { const [x, y] = tp(c); return `${f(x)} ${f(y)} ${k ? "l" : "m"}`; }).join(" ")} h f Q\n`
        : `Q\nq ${bg.map(f).join(" ")} rg ${f(Math.min(ax, bx))} ${f(Math.min(ay, by))} ${f(Math.abs(bx - ax))} ${f(Math.abs(by - ay))} re f Q\n`) +
      keepOps + artOps + `BT\n${textOps.filter(Boolean).join("\n")}\nET\n`;
    const old = pageObj.get("Contents");
    const arr = doc.newArray();
    arr.push(doc.addStream("q\n", {}));
    if (old.isArray()) old.forEach(v => arr.push(v)); else if (!old.isNull()) arr.push(old);
    arr.push(doc.addStream(ops, {}));
    pageObj.put("Contents", arr);
    this.fixToUnicode();
    // 用到的字型若把字對應成康熙部首，順便改成一般的字（複製、搜尋才正確）
    for (const k of new Set(keys.flat())) {
      const fo = fontDict.get(k).resolve();
      const tu = fo.get("ToUnicode");
      if (!tu.isStream()) continue;
      const fixed = normalizeRadicalCMap(streamText(tu));
      if (fixed) fo.put("ToUnicode", doc.addStream(fixed, {}));
    }
    if (this.previewing) {
      // 預覽：畫出改動的範圍（含往右、往下推的東西），然後整個操作丟掉，文件不變
      const pad = g.maxSize * 0.35 + 1;
      const textEnd = horizontal ? origin[0] + Math.max(...lineWidths.map((w, k) => w * hscale[k] + off(k))) : -Infinity;
      const textBottom = horizontal ? origin[1] + (lines.length - 1) * lineHeight + g.maxSize * DESCENT : -Infinity;
      let r: Rect = [Math.min(bbox[0], g.orig[0]), Math.min(bbox[1], g.orig[1]), Math.max(bbox[2], g.orig[2], textEnd), Math.max(bbox[3], g.orig[3], textBottom)];
      if (right) for (const b of right.boxes) r = [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[2] + right.dx), Math.max(r[3], b[3])];
      if (moved) r = [pageBox[0], r[1], pageBox[2], pageBox[3]];
      r = [Math.max(pageBox[0], r[0] - pad), Math.max(pageBox[1], r[1] - pad), Math.min(pageBox[2], r[2] + pad), Math.min(pageBox[3], r[3] + pad)];
      this.previewing.out = { ...this.renderRegion(page, r, this.previewing.scale), widths: lineWidths.map((w, k) => w * hscale[k]) };
      throw new PreviewDone();
    }
    doc.endOperation();
    } catch (err) {
      doc.abandonOperation();
      this.dirtyFonts.clear();
      // 預覽：文件已還原成原樣，快取都還是對的，不必清
      if (!(err instanceof PreviewDone)) this.invalidate();
      throw err;
    }

    this.invalidate();
    this.dirty = true;
  }

  /** 預覽用：只畫頁面的一塊範圍（頁面座標），白底 RGBA */
  private renderRegion(page: mupdf.PDFPage, r: Rect, scale: number): EditPreview {
    // 太大時降低解析度（例如往下推要畫下半頁）
    const k = Math.min(1, Math.sqrt(12_000_000 / Math.max(1, (r[2] - r[0]) * (r[3] - r[1]) * scale * scale)));
    const s = scale * k;
    const x0 = Math.floor(r[0] * s), y0 = Math.floor(r[1] * s), x1 = Math.max(x0 + 1, Math.ceil(r[2] * s)), y1 = Math.max(y0 + 1, Math.ceil(r[3] * s));
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x0, y0, x1, y1], true);
    try {
      pix.clear(255);
      const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(s, s), pix);
      try { page.run(dev, mupdf.Matrix.identity); dev.close(); } finally { dev.destroy(); }
      return { rect: [x0 / s, y0 / s, x1 / s, y1 / s], width: x1 - x0, height: y1 - y0, data: new Uint8ClampedArray(pix.getPixels()), widths: [] };
    } finally { pix.destroy(); }
  }

  private previewing: { scale: number; out?: EditPreview } | null = null;
  /**
   * 預覽修改的實際結果（原字型、往右推、往下推都和套用一樣）：照套用的流程寫入、畫出改到的範圍，再整個還原。
   * 回傳那塊範圍的圖（頁面座標＋像素）與每一行實際寫出的寬度（pt）；放不下等情況照常丟錯。
   */
  previewEdit(i: number, id: number, req: EditRequest, opts: { line?: boolean; block?: boolean }, scale: number): EditPreview {
    this.previewing = { scale };
    try {
      if (opts.block) this.applyBlockEdit(i, id, req);
      else if (opts.line) this.applyLineEdit(i, id, req);
      else this.applyEdit(i, id, req);
      throw new EngineError("no-span", "預覽沒有產生結果");
    } catch (err) {
      if (err instanceof PreviewDone && this.previewing.out) return this.previewing.out;
      throw err;
    } finally {
      this.previewing = null;
    }
  }

  /**
   * 記錄 cutY 以下要往下搬的內容：文字（用原字型重寫）、線條（路徑）、圖片。
   * 做不到時丟錯、不動文件：內容會被推出頁面底部（push-overflow）、
   * 有圖片或文字跨在切線上、或有字型無法原樣重寫（push-unsupported）。
   */
  /**
   * MuPDF 的 redaction 會重寫整頁內容，但會漏掉「文字區塊（BT…ET）裡設定的線寬」（例：Word 用 2 Tr＋0.34 w 做的外框字），
   * 結果外框變成預設 1pt、字看起來變粗。redaction 之前先把 BT 裡的「數字 w」改成等效的 ExtGState（/LW），MuPDF 會保留。
   */
  private protectTextStrokeWidths(page: mupdf.PDFPage) {
    const doc = this.requireDoc();
    const po = page.getObject();
    const c = po.get("Contents");
    const refs = c.isArray() ? Array.from({ length: c.length }, (_, k) => c.get(k)) : c.isNull() ? [] : [c];
    let gsDict: mupdf.PDFObject | null = null;
    const names = new Map<string, string>();
    const nameFor = (width: string) => {
      let n = names.get(width);
      if (n) return n;
      if (!gsDict) {
        let res = po.getInheritable("Resources");
        if (res.isNull()) { res = doc.newDictionary(); po.put("Resources", res); }
        let d = res.get("ExtGState");
        if (d.isNull()) { d = doc.newDictionary(); res.put("ExtGState", d); }
        gsDict = d;
      }
      let k = 0;
      while (!gsDict.get(`EdLW${k}`).isNull()) k++;
      n = `EdLW${k}`;
      const g = doc.newDictionary();
      g.put("Type", doc.newName("ExtGState"));
      g.put("LW", Number(width));
      gsDict.put(n, doc.addObject(g));
      names.set(width, n);
      return n;
    };
    for (const ref of refs) {
      if (!ref.isStream()) continue;
      const bytes = streamBytes(ref);
      let src = "";
      for (let i = 0; i < bytes.length; i += 8192) src += String.fromCharCode(...bytes.subarray(i, i + 8192));
      // 沒有外框類的文字繪製模式（1、2、5、6）就不必處理；有內嵌圖片（BI…EI 二進位）時不冒險改寫
      if (!/(^|\s)[1256]\s+Tr(?=\s|$)/.test(src) || /(^|\s)BI(?=\s)/.test(src)) continue;
      const edits: [number, number, string][] = [];
      let inBT = false, i = 0;
      let prev: { tok: string; start: number } | null = null;
      const delim = (ch: string) => /[\s()<>\[\]{}\/%]/.test(ch);
      while (i < src.length) {
        const ch = src[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (ch === "%") { while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++; continue; }
        if (ch === "(") { // 字串（可巢狀、可跳脫）
          let depth = 0;
          for (; i < src.length; i++) {
            if (src[i] === "\\") { i++; continue; }
            if (src[i] === "(") depth++;
            else if (src[i] === ")" && --depth === 0) { i++; break; }
          }
          prev = null; continue;
        }
        if (ch === "<" && src[i + 1] !== "<") { const e = src.indexOf(">", i); i = e < 0 ? src.length : e + 1; prev = null; continue; }
        if (ch === "<" || ch === ">") { i += 2; prev = null; continue; }
        if (ch === "[" || ch === "]" || ch === "{" || ch === "}") { i++; prev = null; continue; }
        const start = i;
        i++;
        while (i < src.length && !delim(src[i])) i++;
        const tok = src.slice(start, i);
        if (tok === "BT") inBT = true;
        else if (tok === "ET") inBT = false;
        else if (tok === "w" && inBT && prev && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(prev.tok)) edits.push([prev.start, i, `/${nameFor(prev.tok)} gs`]);
        prev = { tok, start };
      }
      if (!edits.length) continue;
      let out = "", last = 0;
      for (const [a, b, rep] of edits) { out += src.slice(last, a) + rep; last = b; }
      out += src.slice(last);
      const buf = new Uint8Array(out.length);
      for (let k = 0; k < out.length; k++) buf[k] = out.charCodeAt(k);
      ref.writeStream(buf);
    }
  }

  /** 範圍內（有交集）的向量線條與色塊：底線、表格框線、儲存格底色等 */
  private captureArtIn(i: number, r: Rect, skip: Rect[] = []): MovedPath[] {
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const f = (v: number) => v.toFixed(3);
    // skip：要搬走的線條（同一行往右推），不在原位畫回去
    const same = (a: Rect, b: Rect) => a.every((v, k) => Math.abs(v - b[k]) < 0.01);
    const hit = (b: Rect) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1] && !skip.some(s => same(s, b));
    const paths: MovedPath[] = [];
    const walk = (path: mupdf.Path) => {
      let s = "";
      path.walk({
        moveTo: (x, y) => { s += `${f(x)} ${f(y)} m `; },
        lineTo: (x, y) => { s += `${f(x)} ${f(y)} l `; },
        curveTo: (a, b, c, d, e, g) => { s += `${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(e)} ${f(g)} c `; },
        closePath: () => { s += "h "; },
      });
      return s;
    };
    const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    // 半透明群組（Canva 把底色區塊整組設透明度，裡面的路徑本身是不透明的）、混合模式、遮罩裡的路徑：
    // 照原色不透明畫回去會變深，不畫（底色已經用偵測到的顏色補上）；它底下（先畫的）圖形也不畫回去，否則會蓋掉半透明的顏色
    const groups: boolean[] = [];
    // 裁切堆疊：true＝遮罩（beginMask 開始，對應的 popClip 結束）
    const clips: boolean[] = [];
    let masks = 0;
    const plain = () => masks === 0 && groups.every(Boolean);
    const dev = new mupdf.Device({
      beginGroup(_area, _cs, _isolated, _knockout, blendmode, alpha) { groups.push(alpha >= 0.99 && (!blendmode || blendmode === "Normal")); },
      endGroup() { groups.pop(); },
      beginMask() { clips.push(true); masks++; },
      popClip() { if (clips.pop()) masks--; },
      clipPath() { clips.push(false); }, clipStrokePath() { clips.push(false); }, clipText() { clips.push(false); },
      clipStrokeText() { clips.push(false); }, clipImageMask() { clips.push(false); },
      fillPath(path, evenOdd, ctm, _cs, color, alpha) {
        const b = path.getBounds(hairline, ctm);
        if (!hit(b)) return;
        if (alpha < 0.99 || !plain()) { if (alpha > 0.01) paths.length = 0; return; }
        paths.push({ fill: true, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd, color: [...color], width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0 });
      },
      strokePath(path, stroke, ctm, _cs, color, alpha) {
        if (!hit(path.getBounds(stroke, ctm))) return;
        if (alpha < 0.99 || !plain()) return;
        paths.push({
          fill: false, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd: false, color: [...color],
          width: stroke.getLineWidth(), cap: stroke.getLineCap(), join: stroke.getLineJoin(), miter: stroke.getMiterLimit(),
          dashes: stroke.getDashes() ?? [], phase: stroke.getDashPhase(),
        });
      },
    });
    try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
    return paths;
  }

  /**
   * 新增的行要不要把下方內容往下推：只看左右和新文字重疊的東西。
   * 下方的文字：基線要離新的最後一行至少一個行距（容許 10%）；線條、圖片：上緣要在新最後一行的字母下緣以下。
   * 有東西擋到 → 推「多出來的行數 × 行距」（和原本一樣，下方的間距不變）；都沒擋到 → 0，直接寫進空位。橫排以外的文字一律推。
   */
  private pushAmount(i: number, cutY: number, xs: [number, number], origin: [number, number], n: number, lh: number, maxSize: number, dir: [number, number], added = n - 1): number {
    const full = added * lh;
    if (Math.abs(dir[0] - 1) > 0.01 || Math.abs(dir[1]) > 0.01) return full;
    const last = origin[1] + (n - 1) * lh;
    const inX = (b: Rect) => b[0] < xs[1] - 0.5 && b[2] > xs[0] + 0.5;
    const below = (b: Rect) => b[1] >= cutY - 0.5;
    // 跨在切線上、又和新文字左右重疊的東西（例如同一欄的圖）：新的行一定會壓到它
    const crosses = (b: Rect) => b[1] < cutY - 0.5 && b[3] > cutY + 0.5;
    let need = 0;
    for (const s of this.loadSpans(i).spans) {
      if (s.text.trim() && crosses(s.bbox) && inX(s.bbox)) { need = Infinity; continue; }
      if (!s.text.trim() || !below(s.bbox) || !inX(s.bbox)) continue;
      need = Math.max(need, last + lh * 0.9 - s.origin[1]);
    }
    const artTop = last + maxSize * DESCENT + 1;
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    // 線條跨在切線上沒關係（範圍內的線條補完底色後會畫回去）；圖片跨在切線上就會被新的行蓋到
    const consider = (b: Rect, image = false) => {
      if (!inX(b)) return;
      if (below(b)) need = Math.max(need, artTop - b[1]);
      else if (image && crosses(b)) need = Infinity;
    };
    const imageBox = (ctm: mupdf.Matrix): Rect => {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
      return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
    };
    const dev = new mupdf.Device({
      fillPath(path, _e, ctm) { consider(path.getBounds(hairline, ctm)); },
      strokePath(path, stroke, ctm) { consider(path.getBounds(stroke, ctm)); },
      fillImage(_im, ctm) { consider(imageBox(ctm), true); },
      fillImageMask(_im, ctm) { consider(imageBox(ctm), true); },
    });
    try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
    return need > 0.5 ? full : 0;
  }
  /** 介面預覽：這次修改（多行、勾選往下推）會把下方內容往下推多少 pt；0 = 下方有空位，不用推 */
  pushPreview(i: number, id: number, text: string, opts: { line?: boolean; block?: boolean; size?: number; bbox?: Rect } = {}): number {
    if (opts.block) {
      const b = this.getBlocks(i)[id];
      if (!b) return 0;
      if (!b.para) return this.pushPreview(i, b.lineIds[0], text, { size: opts.size, bbox: opts.bbox, line: true });
      const L = this.layoutBlock(i, b, text.replace(/\r/g, ""), { size: opts.size, right: opts.bbox?.[2] });
      if (L.added <= 0) return 0;
      const ends = L.lines.map((rs, k) => rs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) + L.xs[k]);
      const xs: [number, number] = [Math.min(L.origin[0] + Math.min(0, ...L.xs), L.region[0]), Math.max(L.origin[0] + Math.max(...ends), L.region[2], L.right)];
      return this.pushAmount(i, L.region[3], xs, L.origin, L.lines.length, L.lh, L.maxSize, b.dir, L.added);
    }
    const n = text.split(/\r?\n/).length;
    if (n < 2) return 0;
    let origin: [number, number], orig: Rect, dir: [number, number], widths: number[], maxSize: number;
    if (opts.line) {
      const { line, visual } = this.resolveLineGroup(i, id, text, { size: opts.size });
      origin = line.origin; orig = line.bbox; dir = line.dir;
      widths = visual.map(rs => rs.reduce((w, r) => w + r.width, 0));
      maxSize = Math.max(...visual.flat().map(r => r.size), line.size);
    } else {
      const s = this.loadSpans(i).spans[id];
      if (!s) return 0;
      const size = opts.size ?? s.size;
      origin = s.origin; orig = s.bbox; dir = s.dir; maxSize = size;
      widths = this.resolve(i, id, text, size).lines.map(rs => rs.reduce((w, r) => w + r.width, 0));
    }
    const b = opts.bbox ?? orig;
    const xs: [number, number] = [Math.min(origin[0], orig[0], b[0]), Math.max(origin[0] + Math.max(...widths), orig[2], b[2])];
    return this.pushAmount(i, orig[3], xs, origin, n, maxSize * LINE_HEIGHT, maxSize, dir);
  }

  private captureBelow(i: number, cutY: number, pushBy: number, dir: [number, number], cols: [number, number] = [-Infinity, Infinity]) {
    if (Math.abs(dir[0] - 1) > 0.01 || Math.abs(dir[1]) > 0.01) throw new EngineError("push-unsupported", "只支援橫排文字往下推", { reason: "direction" });
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const pageBox = page.getBounds();
    const below = (b: Rect) => b[1] >= cutY - 0.5;
    const crosses = (b: Rect) => b[1] < cutY - 0.5 && b[3] > cutY + 0.5;
    // 跨在切線上的東西和新文字左右重疊 → 新的行會壓到它，不能推；不重疊 → 原位保留（整片塗除後原樣畫回去）
    const inCols = (b: Rect) => b[0] < cols[1] - 0.5 && b[2] > cols[0] + 0.5;
    const stayBoxes: Rect[] = [];
    const movedBoxes: Rect[] = [];
    const f = (v: number) => v.toFixed(3);
    let bottom = -Infinity;
    let problem = "";
    const paths: MovedPath[] = [];
    const images: { image: mupdf.Image; ctm: mupdf.Matrix; dy: number }[] = [];
    /** 每個要往下搬的東西：範圍與設定位移（空白吸收時，下面的東西位移比較小） */
    const movers: Mover[] = [];
    const walk = (path: mupdf.Path) => {
      let s = "";
      path.walk({
        moveTo: (x, y) => { s += `${f(x)} ${f(y)} m `; },
        lineTo: (x, y) => { s += `${f(x)} ${f(y)} l `; },
        curveTo: (a, b, c, d, e, g) => { s += `${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(e)} ${f(g)} c `; },
        closePath: () => { s += "h "; },
      });
      return s;
    };
    const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    const imageBox = (ctm: mupdf.Matrix): Rect => {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
      return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
    };
    const dev = new mupdf.Device({
      fillPath(path, evenOdd, ctm, _cs, color) {
        const b = path.getBounds(hairline, ctm);
        if (!below(b)) return;
        bottom = Math.max(bottom, b[3]);
        movedBoxes.push(b);
        const p: MovedPath = { fill: true, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd, color: [...color], width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0 };
        paths.push(p); movers.push({ box: b, set: dy => { p.dy = dy; }, item: p });
      },
      strokePath(path, stroke, ctm, _cs, color) {
        const b = path.getBounds(stroke, ctm);
        if (!below(b)) return;
        bottom = Math.max(bottom, b[3]);
        movedBoxes.push(b);
        const p: MovedPath = {
          fill: false, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd: false, color: [...color],
          width: stroke.getLineWidth(), cap: stroke.getLineCap(), join: stroke.getLineJoin(), miter: stroke.getMiterLimit(),
          dashes: stroke.getDashes() ?? [], phase: stroke.getDashPhase(),
        };
        paths.push(p); movers.push({ box: b, set: dy => { p.dy = dy; }, item: p });
      },
      fillImage(image, ctm) {
        const b = imageBox(ctm);
        if (below(b)) {
          bottom = Math.max(bottom, b[3]); movedBoxes.push(b);
          const im = { image, ctm: [...ctm] as mupdf.Matrix, dy: pushBy };
          images.push(im); movers.push({ box: b, set: dy => { im.dy = dy; }, item: im });
        }
        else if (crosses(b)) {
          if (inCols(b)) problem ||= "image";
          else { stayBoxes.push(b); images.push({ image, ctm: [...ctm] as mupdf.Matrix, dy: 0 }); }
        }
      },
      fillImageMask(_image, ctm) {
        const b = imageBox(ctm);
        if (below(b) || crosses(b)) problem ||= "image";
      },
    });
    page.runPageContents(dev, mupdf.Matrix.identity);
    dev.close();

    const texts: { origin: [number, number]; runs: StyledRun[]; dy: number }[] = [];
    const rewrite = (s: Span, dy: number) => {
      const r = this.resolveLine(i, s.id, s.text, s.size);
      if (!(r.plan.source === "standard" || (r.plan.source === "original" && !r.plan.missing.length))) { problem ||= "font"; return null; }
      const t = { origin: s.origin, runs: r.runs.map(run => ({ ...run, size: s.size, color: s.color, slant: s.slant })), dy };
      texts.push(t);
      return t;
    };
    for (const s of this.loadSpans(i).spans) {
      if (below(s.bbox)) {
        const t = rewrite(s, pushBy);
        if (t) movers.push({ box: s.bbox, set: dy => { t.dy = dy; }, item: t });
        movedBoxes.push(s.bbox);
        bottom = Math.max(bottom, s.bbox[3]);
      } else if (crosses(s.bbox)) {
        if (inCols(s.bbox)) problem ||= "text";
        else { stayBoxes.push(s.bbox); rewrite(s, 0); }
      }
    }
    // 要往下搬的東西疊在留在原位的東西上（例如圖上的文字）：搬了會分開，不推
    const overlap = (a: Rect, b: Rect) => a[0] < b[2] - 0.5 && a[2] > b[0] + 0.5 && a[1] < b[3] - 0.5 && a[3] > b[1] + 0.5;
    if (stayBoxes.some(sb => movedBoxes.some(mb => overlap(sb, mb)))) problem ||= "image";
    if (problem) throw new EngineError("push-unsupported", `無法往下推（${problem}）`, { reason: problem });
    // 頁尾固定；超出頁面時用段落間的空白吸收
    const { left, footTop } = settleBelow(movers, pushBy, pageBox[3]);
    if (left > 0.5) {
      throw new EngineError("push-overflow", `往下推會超出頁面底部 ${left.toFixed(1)} pt`, { extra: Math.ceil(left * 10) / 10 });
    }
    // 頁尾不動：不刪也不重寫（重寫可能換成同字的另一個字碼，寬度略有不同）
    if (footTop !== undefined) {
      const fixed = new Set(movers.filter(m => m.fixed).map(m => m.item));
      return { cutY, bottomY: footTop - 0.5, paths: paths.filter(p => !fixed.has(p)), images: images.filter(im => !fixed.has(im)), texts: texts.filter(t => !fixed.has(t)) };
    }
    return { cutY, bottomY: undefined as number | undefined, paths, images, texts };
  }

  /**
   * 同一行往右推：原範圍右邊、和這一行上下重疊、而且一個接一個靠得很近（間距 ≤ max(4, 1.2 字級)）的東西
   * ——後面的字（用原字型重寫）、上下標、行內的線條與圖片——全部右移 dx。
   * 後面沒有緊接的東西（例如表格下一欄離得遠）→ null，照舊處理。
   * 推了會碰到更右邊的東西、超出頁面、後面的字無法原樣重寫、或搬的東西和其他東西疊在一起 → 丟 overflow，不動文件。
   */
  private captureRight(i: number, orig: Rect, dx: number, size: number, width: number, x0: number): MovedRight | null {
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const pageBox = page.getBounds();
    const top = orig[1], bot = orig[3], h = bot - top;
    const gapMax = Math.max(4, size * 1.2);
    // 在右邊、而且和這一行上下重疊
    const near = (b: Rect) => b[0] >= orig[2] - 0.5 && Math.min(b[3], bot) - Math.max(b[1], top) > 0.2;
    // 能跟著移的：上下沒有超出這一行太多（上下標可以，跨好幾行的圖、表格直線不行）
    const inLine = (b: Rect) => b[1] >= top - 0.6 * size && b[3] <= bot + 0.6 * size;
    type Item = { box: Rect; ok: boolean; path?: MovedPath; image?: { image: mupdf.Image; ctm: mupdf.Matrix }; span?: Span };
    const items: Item[] = [];
    const otherImages: Rect[] = [];
    const f = (v: number) => v.toFixed(3);
    const walk = (path: mupdf.Path) => {
      let s = "";
      path.walk({
        moveTo: (x, y) => { s += `${f(x)} ${f(y)} m `; },
        lineTo: (x, y) => { s += `${f(x)} ${f(y)} l `; },
        curveTo: (a, b, c, d, e, g) => { s += `${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(e)} ${f(g)} c `; },
        closePath: () => { s += "h "; },
      });
      return s;
    };
    const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    // 細長的直線（表格框線、分隔線）擋住，不跟著移
    const rule = (b: Rect) => b[2] - b[0] < 1.5 && b[3] - b[1] > 0.8 * h;
    const imageBox = (ctm: mupdf.Matrix): Rect => {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
      return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
    };
    const dev = new mupdf.Device({
      fillPath(path, evenOdd, ctm, _cs, color, alpha) {
        const b = path.getBounds(hairline, ctm);
        if (!near(b)) return;
        items.push({ box: b, ok: alpha >= 0.99 && inLine(b) && !rule(b), path: { fill: true, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd, color: [...color], width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0 } });
      },
      strokePath(path, stroke, ctm, _cs, color, alpha) {
        const b = path.getBounds(stroke, ctm);
        if (!near(b)) return;
        items.push({
          box: b, ok: alpha >= 0.99 && inLine(b) && !rule(b), path: {
            fill: false, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd: false, color: [...color],
            width: stroke.getLineWidth(), cap: stroke.getLineCap(), join: stroke.getLineJoin(), miter: stroke.getMiterLimit(),
            dashes: stroke.getDashes() ?? [], phase: stroke.getDashPhase(),
          },
        });
      },
      fillImage(image, ctm) {
        const b = imageBox(ctm);
        if (near(b)) items.push({ box: b, ok: inLine(b), image: { image, ctm: [...ctm] as mupdf.Matrix } });
        else otherImages.push(b);
      },
      fillImageMask(_image, ctm) {
        const b = imageBox(ctm);
        if (near(b)) items.push({ box: b, ok: false });
        else otherImages.push(b);
      },
    });
    try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
    const spans = this.loadSpans(i).spans;
    // 斜放、旋轉的字（Canva 沿圓弧排的字母）不是同一行接在後面的字：擋住，不跟著往右推
    // 字也算從這一行裡面開始、延伸到右緣之外的（LaTeX 的「Universit´e」：重音符號是獨立的字、疊在後面那段的 e 上，
    // 後面那段的開頭落在這一行的範圍裡）——沒算進來的話會以為右邊是空的，新字直接寫過去把它刪掉。
    // 這一行自己的字都在範圍內（範圍就是它們的聯集），不會被當成後面的字
    const nearText = (b: Rect) => near(b) || (b[2] > orig[2] + 0.5 && b[0] > orig[0] + 0.5 && Math.min(b[3], bot) - Math.max(b[1], top) > 0.2);
    for (const s of spans) if (nearText(s.bbox)) items.push({ box: s.bbox, ok: inLine(s.bbox) && Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0, span: s });
    items.sort((a, b) => a.box[0] - b.box[0]);

    // 從原範圍右緣開始，一個接一個靠得很近的就是要一起移的；遇到大空隙或不能移的東西就停
    const chain: Item[] = [];
    const texts: MovedRight["texts"] = [];
    let reach = orig[2], stop = Infinity;
    for (const it of items) {
      if (it.box[0] - reach > gapMax) { stop = it.box[0]; break; }
      if (it.ok && it.span) {
        const s = it.span;
        const r = this.resolveLine(i, s.id, s.text, s.size);
        if (r.plan.source === "standard" || (r.plan.source === "original" && !r.plan.missing.length)) texts.push({ origin: s.origin, runs: r.runs.map(run => ({ ...run, size: s.size, color: s.color, slant: s.slant })) });
        else it.ok = false;
      }
      if (!it.ok) { stop = it.box[0]; break; }
      chain.push(it);
      reach = Math.max(reach, it.box[2]);
    }
    // 移完不能碰到更右邊的東西（留原本的間距，最多 1/4 字級）、不能超出頁面
    const limitAt = (x: number) => Math.min(pageBox[2] - 1, x - Math.min(Math.max(0, x - reach), 0.25 * size));
    const fail = (limit: number) => {
      const available = Math.max(0, orig[2] + (limit - reach) - x0);
      return new EngineError("overflow", `新文字寬 ${width.toFixed(1)} pt，後面的內容往右推只能再空出 ${available.toFixed(1)} pt`,
        { width: Math.round(width * 10) / 10, available: Math.round(available * 10) / 10, blocked: 1 });
    };
    if (!chain.length) {
      // 後面沒有能一起移的東西：新字會蓋到右邊的字或圖（改字時會被刪掉）→ 放不下；只會碰到線條、色塊（不會被刪），或根本碰不到 → 照舊
      const solid = items.find(it => !it.path);
      // 右邊什麼都沒有時，右邊至少留整頁左邊距的一半（18–36 pt），不貼著頁面邊緣；原本就超過的不受限。
      // 左邊距看整頁最左邊的字（不是這一行：右邊那一欄的金額離左邊很遠）
      const leftMost = Math.min(x0, ...spans.map(s => s.bbox[0]));
      const margin = Math.min(36, Math.max(18, (leftMost - pageBox[0]) / 2));
      const limit = Math.min(limitAt(solid ? solid.box[0] : Infinity), Math.max(reach, pageBox[2] - margin));
      if (reach + dx > limit + 0.01) throw fail(limit);
      // 右邊是空的：範圍直接延伸到新字的右端（沒有東西要搬）。
      // 不延伸的話，接著會拿原本的範圍再檢查一次而放不下，和上面「最多能讓出多少」的說法不一致
      return { dx, boxes: [], texts: [], paths: [], images: [] };
    }
    const limit = limitAt(stop);
    if (reach + dx > limit + 0.01) throw fail(limit);
    // 要搬的東西和其他東西疊在一起（例如圖上的字）：塗除時會連帶刪掉，不推
    const boxes = chain.map(it => it.box);
    const hitAny = (b: Rect) => boxes.some(c => Math.min(b[2], c[2] + 0.2) - Math.max(b[0], c[0] - 0.2) > 0.3 && Math.min(b[3], c[3] + 0.2) - Math.max(b[1], c[1] - 0.2) > 0.3);
    const moving = new Set(chain.map(it => it.span?.id));
    if (spans.some(s => !moving.has(s.id) && s.bbox[2] > orig[2] + 0.5 && hitAny(s.bbox)) || otherImages.some(hitAny)) throw fail(reach);
    return {
      dx, boxes, texts,
      paths: chain.flatMap(it => (it.path ? [it.path] : [])),
      images: chain.flatMap(it => (it.image ? [it.image] : [])),
    };
  }

  // ---------------- 整行編輯 ----------------
  /**
   * 把同一行、彼此很近的區塊合成一行（例如「保密 CONFIDENTIAL」中英文用不同字型被拆開）。
   * 回傳的 TextLine 與 Span 欄位相同，介面可以共用；樣式欄位取第一段。
   */
  getLines(i: number): TextLine[] {
    const cached = this.lineCache.get(i);
    if (cached) return cached;
    const { spans } = this.loadSpans(i);
    // 直書的字先挑出來（各自一欄、由上往下疊），其餘照順序併成橫排的行：同一高度、隔壁欄的字不會被併成一行
    const runs = this.verticalRuns(spans);
    const runOf = new Map<number, Span[]>();
    for (const g of runs) for (const s of g) runOf.set(s.id, g);
    const groups: { members: Span[]; vertical?: true }[] = [];
    for (const s of spans) {
      const run = runOf.get(s.id);
      if (run) {
        if (run[0] === s || !groups.some(g => g.members === run)) {
          if (!groups.some(g => g.members === run)) groups.push({ members: run, vertical: true });
        }
        continue;
      }
      const g = groups.at(-1);
      const last = g && !g.vertical ? g.members.at(-1) : undefined;
      if (g && last && this.sameLine(last, s)) g.members.push(s);
      else groups.push({ members: [s] });
    }
    const out = groups.map(({ members, vertical }, id): TextLine => {
      if (vertical) {
        const first = members[0];
        const steps = members.slice(1).map((x, k) => x.origin[1] - members[k].origin[1]).sort((p, q) => p - q);
        const bbox: Rect = [Math.min(...members.map(x => x.bbox[0])), Math.min(...members.map(x => x.bbox[1])), Math.max(...members.map(x => x.bbox[2])), Math.max(...members.map(x => x.bbox[3]))];
        const chars = members.flatMap(m => [...m.text].filter(ch => ch.trim()).map(ch => ({ ch, span: m.id })));
        return {
          ...first, id, text: chars.map(c => c.ch).join(""), bbox, chars, spanIds: members.map(m => m.id),
          vertical: { step: steps[steps.length >> 1], cx: (bbox[0] + bbox[2]) / 2 }, symbol: undefined,
        };
      }
      const first = members[0];
      const chars: { ch: string; span: number; sep?: true }[] = [];
      members.forEach((m, k) => {
        if (k > 0) {
          // 兩段之間有明顯空隙（0.2 字寬以上；Canva 用約 0.24 字寬的空隙代替空白）、但都沒有空白字元 → 補一個空白，讓使用者看得出是分開的字
          const prev = members[k - 1];
          const along = (p: [number, number]) => p[0] * first.dir[0] + p[1] * first.dir[1];
          const prevEnd = Math.max(along([prev.bbox[0], prev.bbox[1]]), along([prev.bbox[2], prev.bbox[1]]), along([prev.bbox[0], prev.bbox[3]]), along([prev.bbox[2], prev.bbox[3]]));
          const gap = along(m.origin) - prevEnd;
          // 字級不同時用小的那個算（44 pt 特價後面接 20 pt 原價，中間 6 pt 是明顯的空格）
          if (gap > 0.2 * Math.min(prev.size, m.size) && !/\s$/.test(prev.text) && !/^\s/.test(m.text)) chars.push({ ch: " ", span: prev.id, sep: true });
        }
        for (const ch of m.text) chars.push({ ch, span: m.id });
      });
      const bbox: Rect = [
        Math.min(...members.map(m => m.bbox[0])), Math.min(...members.map(m => m.bbox[1])),
        Math.max(...members.map(m => m.bbox[2])), Math.max(...members.map(m => m.bbox[3])),
      ];
      // 字型、粗細等樣式取字最多的那段：「• 內文」這種行，第一段是項目符號（Symbol 字型），介面用它顯示編輯框英文會變希臘字母
      const main = members.reduce((b, m) => (letterCount(m.text) > letterCount(b.text) ? m : b), first);
      const look = { fontName: main.fontName, baseFont: main.baseFont, realName: main.realName, bold: main.bold, italic: main.italic, kind: main.kind, weight: main.weight, color: main.color };
      return { ...first, ...look, id, text: chars.map(c => c.ch).join(""), bbox, spanIds: members.map(m => m.id), chars, symbol: members.every(m => m.symbol) ? true : undefined };
    });
    this.lineCache.set(i, out);
    return out;
  }

  /**
   * 直書：每個字（或直書裡橫排的兩位數字「12」）各自是一行、由上往下疊在同一條中線上（MuPDF 依位置排序，
   * 同一直行的字在清單裡不相鄰，所以照位置分組）。寬不超過 1.6 個字級、中線差不到 0.3 個字級、字級相同、
   * 基線一格一格往下（0.85–1.3 個字級，間距一致）、大多是中日韓文字 → 合成一行直書（至少 3 個字）
   */
  private verticalRuns(spans: Span[]): Span[][] {
    // 一格：一個字，或直書裡橫排的數字（「12」「204」，最多 3 位）
    const cell = (l: Span) => Math.abs(l.dir[0] - 1) < 0.01 && Math.abs(l.dir[1]) < 0.01 && !!l.text.trim() &&
      ([...l.text.trim()].length <= 2 || /^[0-9A-Za-z]{3}$/.test(l.text.trim())) && l.bbox[2] - l.bbox[0] <= l.size * 1.6;
    const cx = (l: Span) => (l.bbox[0] + l.bbox[2]) / 2;
    // 欄的中線用目前成員的平均（有注音假名的字，本字會往旁邊讓一點）
    const cols: { mid: number; size: number; n: number; members: Span[] }[] = [];
    for (const l of spans) {
      if (!cell(l)) continue;
      const c = cols.find(g => Math.abs(g.size - l.size) <= 0.1 * l.size && Math.abs(g.mid - cx(l)) < 0.3 * l.size);
      if (c) { c.mid = (c.mid * c.n + cx(l)) / (c.n + 1); c.n++; c.members.push(l); }
      else cols.push({ mid: cx(l), size: l.size, n: 1, members: [l] });
    }
    const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
    const runs: Span[][] = [];
    for (const { members: c } of cols) {
      c.sort((a, b) => a.origin[1] - b.origin[1]);
      let g: Span[] = [];
      const flush = () => {
        // 直書是中日韓文字：表格裡一格一個數字、上下排得很密的欄不算
        const text = [...g.map(l => l.text.trim()).join("")];
        if (g.length >= 3 && text.filter(ch => CJK.test(ch)).length >= 0.6 * text.length) runs.push(g);
        g = [];
      };
      for (const l of c) {
        const prev = g.at(-1);
        if (prev) {
          const d = l.origin[1] - prev.origin[1], d0 = g.length >= 2 ? g[1].origin[1] - g[0].origin[1] : d;
          // 直書裡的數字（「12」「6」），前後多留約 0.2 字級的空
          const latin = !CJK.test(l.text.trim()) || !CJK.test(prev.text.trim());
          if (!(d > 0.85 * l.size && d < 1.3 * l.size && Math.abs(d - d0) <= Math.max(0.6, 0.08 * d0, latin ? 0.25 * l.size : 0))) flush();
        }
        g.push(l);
      }
      flush();
    }
    return runs;
  }
  private lineCache = new Map<number, TextLine[]>();

  /**
   * 一個區塊（或整行，line = true）裡第 start 個字起、len 個字在頁面上的範圍（以字為單位，不是 UTF-16）：
   * 搜尋結果的反白用。照每個字實際的位置算，全形、半形混排或字距拉開時也對得上
   */
  textRanges(i: number, queries: { id: number; start: number; len: number }[], line: boolean): (Rect | null)[] {
    const { boxes } = this.loadSpans(i);
    const lines = line ? this.getLines(i) : null;
    return queries.map(({ id, start, len }) => {
      let list: (Rect | null)[];
      if (lines) {
        const l = lines.find(x => x.id === id);
        if (!l) return null;
        const seen = new Map<number, number>();
        list = l.chars.map(c => {
          if (c.sep) return null;
          const n = seen.get(c.span) ?? 0;
          seen.set(c.span, n + 1);
          return boxes[c.span]?.[n] ?? null;
        });
      } else list = boxes[id] ?? [];
      const got = list.slice(start, start + len).filter((b): b is Rect => !!b);
      if (!got.length) return null;
      return [Math.min(...got.map(b => b[0])), Math.min(...got.map(b => b[1])), Math.max(...got.map(b => b[2])), Math.max(...got.map(b => b[3]))];
    });
  }

  /** 兩個區塊是否在同一行而且靠得夠近（表格裡分開的欄位不算） */
  private sameLine(a: Span, b: Span): boolean {
    if (Math.abs(a.dir[0] - b.dir[0]) > 0.01 || Math.abs(a.dir[1] - b.dir[1]) > 0.01) return false;
    const across = (p: [number, number]) => -p[0] * a.dir[1] + p[1] * a.dir[0];
    const along = (p: [number, number]) => p[0] * a.dir[0] + p[1] * a.dir[1];
    const size = Math.max(a.size, b.size);
    if (Math.abs(across(a.origin) - across(b.origin)) > 0.35 * size) return false;
    // 斜著畫的字，字框頂邊凸出到下一段的起點之後：扣掉凸出的部分，量到字的底邊（「斜體 Italic」不會被拆成兩行）
    const aEnd = Math.max(along([a.bbox[0], a.bbox[1]]), along([a.bbox[2], a.bbox[3]]), along([a.bbox[2], a.bbox[1]]), along([a.bbox[0], a.bbox[3]])) -
      (a.slant ?? 0) * Math.abs(across([a.bbox[0], a.bbox[3]]) - across([a.bbox[0], a.bbox[1]]));
    const gap = along(b.origin) - aEnd;
    return gap >= -1 && gap <= Math.max(4, size * 1.2);
  }

  /** 修改後每個字沿用哪個原區塊的樣式：沒改到的字沿用原樣式，新插入的字沿用前一個字（開頭則用後一個字） */
  private styleNewText(line: TextLine, text: string, page?: number): number[] {
    const a = line.chars.map(c => c.ch), b = [...text];
    const n = a.length, m = b.length;
    // 最長共同子序列（行內文字通常很短，O(n×m) 足夠）
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--)
      L[x][y] = a[x] === b[y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
    const style = new Array<number>(m).fill(-1);
    for (let x = 0, y = 0; x < n && y < m;) {
      if (a[x] === b[y]) { style[y] = line.chars[x].span; x++; y++; }
      else if (L[x + 1][y] >= L[x][y + 1]) x++;
      else y++;
    }
    // 新插入的字：優先沿用「同一種文字（中日韓 / 其他）」的鄰近區塊樣式，
    // 例如在中文後面打「!」要用這一行裡英文字型的區塊，否則中文子集字型通常沒有半形標點
    const cjk = (ch: string) => /[ᄀ-ᇿ⺀-鿿가-힣豈-﫿＀-￯]/.test(ch);
    // 一個區塊可能同時有中日韓字與英數字（「粗體 Bold text」）：兩種都算
    const scriptOf = new Map<number, Set<boolean>>();
    for (const c of line.chars) if (!/\s/.test(c.ch)) { let set = scriptOf.get(c.span); if (!set) scriptOf.set(c.span, set = new Set()); set.add(cjk(c.ch)); }
    const sameScript = (span: number, ch: string) => !scriptOf.has(span) || /\s/.test(ch) || scriptOf.get(span)!.has(cjk(ch));
    // 原字型（含同家族其他子集）寫得出這個字的區塊優先：
    // 例如項目符號（Symbol 字型）旁邊改字母、中文字型區塊旁邊改數字，不應該被分到寫不出來的字型
    const memo = new Map<string, boolean>();
    const can = (span: number, ch: string) => {
      if (page === undefined || /\s/.test(ch)) return false;
      const key = `${span}|${ch}`;
      let v = memo.get(key);
      if (v === undefined) {
        try { v = this.originalRuns(page, span, ch, 1).missing.length === 0; } catch { v = false; }
        memo.set(key, v);
      }
      return v;
    };
    for (let y = 0; y < m; y++) {
      if (style[y] >= 0) continue;
      const prev = [...style.slice(0, y)].reverse().find(v => v >= 0);
      const next = style.slice(y + 1).find(v => v >= 0);
      const nearby = [prev, next].filter((v): v is number => v !== undefined);
      // 同一行其他區塊要樣式相同（粗細、斜體、斜著畫）才借用：粗體「Bold」後面加的 r 不能借旁邊斜體區塊的字型
      const { spans } = this.loadSpans(page ?? 0);
      const look = (v: number) => { const x = spans[v]; return x ? `${x.bold}|${x.italic}|${!!x.slant}|${x.weight}` : ""; };
      const want = nearby.length ? look(nearby[0]) : null;
      const alike = line.spanIds.filter(v => want === null || page === undefined || look(v) === want);
      const order = [...new Set([...nearby, ...alike])];
      style[y] = order.find(v => can(v, b[y]))
        ?? nearby.find(v => sameScript(v, b[y]))
        ?? alike.find(v => scriptOf.has(v) && sameScript(v, b[y]))
        ?? line.spanIds.find(v => scriptOf.has(v) && sameScript(v, b[y]))
        ?? nearby[0] ?? line.spanIds[0];
    }
    return style;
  }

  /** 整行：依每個字沿用的樣式分段，各段用該區塊的字型邏輯決定字型 */
  private resolveLineGroup(i: number, lineId: number, text: string, override: { size?: number; color?: RGB }) {
    const line = this.getLines(i)[lineId];
    if (!line) throw new EngineError("no-span", "找不到這一行");
    const { spans } = this.loadSpans(i);
    const style = this.styleNewText(line, text, i);
    const chars = [...text];
    const visual: StyledRun[][] = [[]];
    const plans: EditPlan[] = [];
    const weights: number[] = [];
    let k = 0;
    while (k < chars.length) {
      if (chars[k] === "\n" || chars[k] === "\r") { if (chars[k] === "\n") visual.push([]); k++; continue; }
      let e = k;
      while (e < chars.length && style[e] === style[k] && chars[e] !== "\n" && chars[e] !== "\r") e++;
      const s = spans[style[k]];
      const size = override.size ?? s.size, color = override.color ?? s.color;
      const seg = chars.slice(k, e).join("");
      const r = this.resolveLine(i, s.id, seg, size);
      plans.push(r.plan);
      weights.push(letterCount(seg));
      visual.at(-1)!.push(...r.runs.map(run => ({ ...run, size: size * (run.scale ?? 1), color, slant: s.slant })));
      k = e;
    }
    return { line, plan: mergePlans(plans, weights), visual };
  }

  /**
   * 依寬度自動換行：回傳插入換行後的文字。量字用套用時同一套字型與字級，和實際寫入的寬度一致。
   * 中日韓文字任何字之間都能斷（行首不放「，。」等標點，前一個字一起帶下去）；其他文字在空白處斷，單字比整行還長才從中間斷。
   * line = true：整行編輯（id 是行的編號）；size 省略＝原字級。
   */
  wrapText(i: number, id: number, text: string, width: number, opts: { size?: number; line?: boolean; block?: boolean } = {}): string {
    if (opts.block) {
      // 整段編輯：段落由引擎自己重排（不先插換行）；只有一行的照整行換行
      const b = this.getBlocks(i)[id];
      if (!b) throw new EngineError("no-span", "找不到這一段");
      return b.para ? text : this.wrapText(i, b.lineIds[0], text, width, { size: opts.size, line: true });
    }
    if (opts.line && this.getLines(i)[id]?.vertical) return text; // 直書：一個字一格往下排，不換行
    const measure = (t: string): number => {
      if (!t) return 0;
      if (opts.line) return this.resolveLineGroup(i, id, t, { size: opts.size }).visual[0].reduce((w, r) => w + r.width, 0);
      const s = this.loadSpans(i).spans[id];
      if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
      return this.resolveLine(i, id, t, opts.size ?? s.size).runs.reduce((w, r) => w + r.width, 0);
    };
    const fits = (cs: string[]) => measure(cs.join("")) <= width + 0.5;
    const cjk = (ch: string | undefined) => !!ch && /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/.test(ch);
    const space = (ch: string | undefined) => !!ch && /\s/.test(ch);
    const out: string[] = [];
    for (const para of text.split(/\r?\n/)) {
      let rest = [...para];
      if (!rest.length || fits(rest)) { out.push(para); continue; }
      while (rest.length) {
        if (fits(rest)) { out.push(rest.join("")); break; }
        // 放得下的最多字數（至少一個字）
        let lo = 1, hi = rest.length - 1, n = 1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits(rest.slice(0, mid))) { n = mid; lo = mid + 1; } else hi = mid - 1; }
        let cut = n;
        // 拉丁文字：退到這個單字前面的空白
        if (!space(rest[n]) && !cjk(rest[n]) && !cjk(rest[n - 1])) {
          let k = n;
          while (k > 0 && !space(rest[k - 1]) && !cjk(rest[k - 1])) k--;
          if (k > 0) cut = k;
        }
        while (cut > 1 && cut < rest.length && NO_START.test(rest[cut])) cut--;
        out.push(rest.slice(0, cut).join("").replace(/\s+$/, ""));
        rest = rest.slice(cut);
        while (space(rest[0])) rest.shift();
      }
    }
    return out.join("\n");
  }

  /**
   * 直書的一行：新字一個個由上往下疊在原本的中線上（每個字當成一「行」交給 writeLines，行距＝字距、各自置中）。
   * 往下排到下一段字或頁面正文底邊為止；放不下丟 overflow（介面會建議縮小字級：字距跟著字級縮）
   */
  private applyVerticalEdit(i: number, lineId: number, req: EditRequest): EditPlan {
    const line = this.getLines(i)[lineId];
    const v = line.vertical!;
    const { spans } = this.loadSpans(i);
    const cells = line.spanIds.map(id => spans[id]);
    const nw = [...req.text.replace(/\s/g, "")];
    const old = line.chars.map(c => c.ch);
    const size = req.size ?? line.size;
    const ratio = size / line.size, step = v.step * ratio;
    // 只重寫改到的字起到這一行結尾：前面沒改的字留在原位；後面沒改的字照原本的格子（「12」兩個數字一格、數字前後多留的空）往上或往下移
    let p = 0, q = 0;
    if (req.size === undefined && req.color === undefined) {
      while (p < old.length && p < nw.length && old[p] === nw[p]) p++;
      while (q < old.length - p && q < nw.length - p && old[old.length - 1 - q] === nw[nw.length - 1 - q]) q++;
    }
    // 對齊到格子的邊界（不拆開「12」這種一格兩個字）
    const cellStart: number[] = [];
    { let k = 0; for (const c of cells) { cellStart.push(k); k += [...c.text].filter(ch => ch.trim()).length; } }
    let firstCell = cells.length;
    for (let k = 0; k < cells.length; k++) if (cellStart[k + 1] === undefined ? p < old.length : p < cellStart[k + 1]) { firstCell = k; break; }
    p = firstCell < cells.length ? cellStart[firstCell] : old.length;
    let tailCell = cells.length;
    for (let k = cells.length - 1; k >= firstCell; k--) { if (cellStart[k] >= old.length - q) tailCell = k; else break; }
    q = tailCell < cells.length ? old.length - cellStart[tailCell] : 0;
    if (p + q > old.length) q = old.length - p;
    const mid = nw.slice(p, nw.length - q);
    let tail = cells.slice(tailCell);
    // 換掉的字數和格子數一樣（後面的字不用移）：後面的字不動
    if (ratio === 1 && tail.length && mid.length === tailCell - firstCell && cells.slice(firstCell, tailCell).every(c => [...c.text].filter(ch => ch.trim()).length === 1)) {
      const at = firstCell < cells.length ? cells[firstCell].origin[1] : 0;
      if (Math.abs((tail[0].origin[1] - at) - mid.length * v.step) < 0.3) tail = [];
    }
    const rewrite = cells.slice(firstCell, tail.length ? cells.length : tailCell);
    if (!mid.length && !tail.length && !rewrite.length) return { source: "original", exact: true, missing: [] };
    // 每一格的文字與基線（相對第一個重寫的格子）
    const firstBase = firstCell < cells.length
      ? cells[firstCell].origin[1]
      : cells[cells.length - 1].origin[1] + v.step;
    const scale = (y: number) => firstBase + (y - firstBase) * ratio;
    const texts: string[] = mid.slice();
    const ys: number[] = mid.map((_, k) => k * step);
    const tailStart = mid.length * step;
    for (const c of tail) {
      texts.push([...c.text].filter(ch => ch.trim()).join(""));
      ys.push(tailStart + (scale(c.origin[1]) - scale(tail[0].origin[1])));
    }
    const top = firstCell < cells.length ? Math.min(...rewrite.map(c => c.bbox[1])) : cells[cells.length - 1].bbox[3];
    const origRect: Rect = rewrite.length
      ? [Math.min(...rewrite.map(c => c.bbox[0])), top, Math.max(...rewrite.map(c => c.bbox[2])), Math.max(...rewrite.map(c => c.bbox[3]))]
      : [line.bbox[0], top, line.bbox[2], top];
    const ref = cells[Math.min(firstCell, cells.length - 1)];
    const base0 = firstCell < cells.length ? top + (ref.origin[1] - ref.bbox[1]) * ratio : firstBase;
    if (!texts.length) {
      // 刪到行尾：只擦掉
      this.writeLines(i, { origin: [v.cx, base0], dir: line.dir, bbox: origRect, orig: origRect, bg: req.bg, lineHeight: step, maxSize: size, push: false, pushRight: false, own: rewrite.map(c => c.id), added: 0 }, []);
      this.record(true, i, lineId, req, { text: line.text, bbox: [...line.bbox] as Rect });
      return { source: "original", exact: true, missing: [] };
    }
    const { plan, visual } = this.resolveLineGroup(i, lineId, texts.join("\n"), { size: req.size, color: req.color });
    this.requireFonts(plan);
    // 往下可以排到哪裡：同一欄下方別段字的上緣，或頁面正文的底邊（至少到原本的底）
    const own = new Set(line.spanIds);
    const body = spans.filter(sp => sp.text.trim());
    let limit = Math.max(line.bbox[3], ...body.map(sp => sp.bbox[3]));
    for (const sp of body) {
      if (own.has(sp.id) || sp.bbox[1] < top - 0.5) continue;
      // 擋在下面：和這一行左右重疊超過這一行寬度的 4 成（旁邊一欄稍微凸過來的字不算；
      // 注音假名往下加長，碰到旁邊本文的字就算）
      const w = line.bbox[2] - line.bbox[0];
      const over = Math.min(sp.bbox[2], line.bbox[2]) - Math.max(sp.bbox[0], line.bbox[0]);
      if (over > w * 0.4) limit = Math.min(limit, sp.bbox[1] - 0.5);
    }
    const descent = (line.bbox[3] - cells[cells.length - 1].origin[1]) * ratio;
    const bottom = base0 + ys[ys.length - 1] + descent;
    const lineTop = line.bbox[1];
    if (bottom > limit + 0.5) {
      // 整行的長度（從這一行的頂端算），縮小字級的建議照這個比例
      const need = bottom - lineTop, avail = limit - lineTop;
      throw new EngineError("overflow", `新文字長 ${need.toFixed(1)} pt，超過這一行能用的 ${avail.toFixed(1)} pt`, { width: Math.round(need * 10) / 10, available: Math.round(avail * 10) / 10 });
    }
    const widths = visual.map(runs => runs.reduce((w, r) => w + r.width, 0));
    const half = Math.max((origRect[2] - origRect[0]) / 2, ...widths.map(w => w / 2));
    const bbox: Rect = [v.cx - half, top, v.cx + half + 0.5, Math.max(origRect[3], bottom)];
    const origL = { text: line.text, bbox: [...line.bbox] as Rect };
    const n = visual.length;
    this.writeLines(i, {
      origin: [v.cx, base0], dir: line.dir, bbox, orig: origRect, bg: req.bg, lineHeight: n > 1 ? ys[n - 1] / (n - 1) : step, ys, maxSize: size,
      push: false, pushRight: false, own: rewrite.length ? rewrite.map(c => c.id) : line.spanIds, xs: widths.map(w => -w / 2), added: 0,
    }, visual);
    this.record(true, i, lineId, req, origL);
    return plan;
  }

  planLineEdit(i: number, lineId: number, text: string): EditPlan {
    const single = this.singleSpanEdit(i, lineId, { text });
    if (single) { const p = this.planEdit(i, single.spanId, single.text); if (p.exact) return p; }
    if (needsShaping(text, this.getLines(i)[lineId]?.text ?? "")) return unsupportedPlan();
    return this.resolveLineGroup(i, lineId, text, {}).plan;
  }

  /** 套用整行修改：req.size / req.color 有給才統一覆蓋，否則每段保留原本的字級與顏色 */
  /**
   * 整行編輯時，如果只改到其中一個區塊（例如表格裡的一格），就只重寫那個區塊：其他區塊留在原位置。
   * 否則整行重寫會把各格之間的空隙壓成一個空白，後面的格子全部往左移、欄位對不齊。
   * 改到兩個以上區塊、改字級／顏色、換行時回傳 null（照整行處理）。
   */
  private singleSpanEdit(i: number, lineId: number, req: EditRequest): { spanId: number; text: string; bbox: Rect; origin?: [number, number] } | null {
    if (req.size !== undefined || req.color !== undefined || req.offset || req.text.includes(String.fromCharCode(10))) return null;
    const line = this.getLines(i)[lineId];
    if (!line || line.spanIds.length < 2) return null;
    const old = line.chars, nw = [...req.text];
    if (old.map(c => c.ch).join("") === req.text) return null;
    // 直書：只有字數不變（換掉某一格的字）才能只重寫那一格；字數變了整行往下重排
    if (line.vertical && nw.length !== old.length) return null;
    let p = 0;
    while (p < old.length && p < nw.length && old[p].ch === nw[p]) p++;
    let so = old.length, sn = nw.length;
    while (so > p && sn > p && old[so - 1].ch === nw[sn - 1]) { so--; sn--; }
    // 改動範圍屬於哪個區塊；純插入時跟前一個字（在行首就跟後一個字）
    const changed = old.slice(p, so);
    if (changed.some(c => c.sep)) return null;
    let owner: number;
    if (changed.length) {
      owner = changed[0].span;
      if (changed.some(c => c.span !== owner)) return null;
    } else {
      const before = old[p - 1], after = old[p];
      const pick = before && !before.sep ? before : after && !after.sep ? after : null;
      if (!pick) return null;
      owner = pick.span;
    }
    const idx = old.map((c, k) => (c.span === owner && !c.sep ? k : -1)).filter(k => k >= 0);
    const ms = idx[0], me = idx[idx.length - 1] + 1;
    if (p < ms || so > me) return null;
    const text = nw.slice(ms, me + (sn - so)).join("");
    if (!text.trim()) return null;
    const { spans } = this.loadSpans(i);
    const span = spans[owner];
    if (!span) return null;
    // 可用寬度：到下一個區塊開始前（最後一個區塊就到整行範圍的右邊）
    const order = line.spanIds;
    const nextId = order[order.indexOf(owner) + 1];
    // 後一段緊接著（同一串文字，例如 Canva 每個中文字各是一段）、而且字數變了：只重寫這一段會在中間留洞或擠到後面，改成整行重寫
    const next = nextId !== undefined ? spans[nextId] : undefined;
    if (next && [...text].length !== [...span.text].length && next.bbox[0] - span.bbox[2] < 0.3 * Math.max(span.size, next.size)) return null;
    const right = nextId !== undefined && spans[nextId] ? spans[nextId].bbox[0] - 0.5 : Math.max(span.bbox[2], req.bbox?.[2] ?? line.bbox[2]);
    const bbox: Rect = [span.bbox[0], span.bbox[1], Math.max(span.bbox[2], right), span.bbox[3]];
    // 旁邊的區塊和這個範圍重疊（斜著畫的字，字框頂邊凸出到隔壁）：只塗這一段會把隔壁的字一起刪掉，改成整行重寫
    const prevId = order[order.indexOf(owner) - 1];
    const prev = prevId !== undefined ? spans[prevId] : undefined;
    if ((prev && prev.bbox[2] > bbox[0] + 0.5) || (next && next.bbox[0] < bbox[2] - 0.5)) return null;
    // 區塊開頭的空白是 MuPDF 用來表示間距的（寬度跟真的空白不同）：不重寫它，從第一個字原本的位置開始
    const lead = /^\s+/.exec(span.text)?.[0] ?? "";
    if (lead && span.inkOrigin && text.startsWith(lead) && text.slice(lead.length).trim())
      return { spanId: owner, text: text.slice(lead.length), bbox, origin: span.inkOrigin };
    return { spanId: owner, text, bbox };
  }

  applyLineEdit(i: number, lineId: number, req: EditRequest): EditPlan {
    // 只改到一格、而且那一格的原字型寫得出來 → 只重寫那一格（其他格不動）
    const single = this.singleSpanEdit(i, lineId, req);
    if (single && this.planEdit(i, single.spanId, single.text).exact) return this.applyEdit(i, single.spanId, { ...req, text: single.text, bbox: single.bbox, origin: single.origin });
    if (needsShaping(req.text, this.getLines(i)[lineId]?.text ?? "")) throw scriptError();
    if (this.getLines(i)[lineId]?.vertical) return this.applyVerticalEdit(i, lineId, req);
    // 字距拉開的標題（「早 鳥 票」）：字之間的空白是看間距補上的，不是真的空白字元。照原字距寫的時候拿掉，
    // 不然空白也算一格、再加一次字距，字距變兩倍
    const ln = this.getLines(i)[lineId];
    if (ln && ln.chars.some(c => c.sep) && !ln.chars.some(c => !c.sep && /\s/.test(c.ch)) && this.letterSpacing(i, ln.spanIds) > 0)
      req = { ...req, text: req.text.replace(/(\S) (?=\S)/g, "$1") };
    const { line, plan, visual } = this.resolveLineGroup(i, lineId, req.text, { size: req.size, color: req.color });
    this.requireFonts(plan);
    const maxSize = Math.max(...visual.flat().map(r => r.size), line.size);
    const origL = { text: line.text, bbox: [...line.bbox] as Rect };
    // 整行都是同一種陰影（Canva 標題）：陰影一起重寫
    const lineSpans = line.spanIds.map(id => this.loadSpans(i).spans[id]);
    const sh = lineSpans[0]?.shadow;
    const shadow = sh && lineSpans.every(o => o.shadow && o.shadow.dx === sh.dx && o.shadow.dy === sh.dy) ? sh : undefined;
    const letter = this.letterFor(i, line.spanIds, req.text, req.size ? req.size / line.size : 1);
    const center = req.bbox && Math.abs(req.bbox[0] - line.bbox[0]) > 0.5 ? undefined : this.centerOf(i, line.bbox, line.spanIds);
    this.writeLines(i, { origin: line.origin, dir: line.dir, bbox: req.bbox ?? line.bbox, orig: line.bbox, bg: req.bg, lineHeight: req.lineHeight ?? maxSize * LINE_HEIGHT, maxSize, push: req.pushDown && !req.offset, shift: req.offset, pushRight: req.pushRight !== false, shadow, own: line.spanIds, letter, center }, visual);
    this.record(true, i, lineId, req, origL);
    return plan;
  }

  // ---------------- 段落：自動重排 ----------------
  // 在段落中間加字、刪字，後面的行跟著重新排（像文書處理器）。只重寫改到的那一行起、到斷行和原本對齊為止；
  // 沒改到的行不動。有公式、上下標、底線、行內圖片的段落不當成段落（照整行處理），避免排壞。

  private blockCache = new Map<number, TextBlock[]>();
  private artCache = new Map<number, { box: Rect; fill?: RGB }[]>();

  /** 這一頁的線條、色塊、圖片外框（判斷段落裡有沒有分數線、根號、底線、行內圖片） */
  private artBoxes(i: number): { box: Rect; fill?: RGB }[] {
    const cached = this.artCache.get(i);
    if (cached) return cached;
    const out: { box: Rect; fill?: RGB }[] = [];
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    const dev = new mupdf.Device({
      fillPath(path, _e, ctm, _cs, color) { out.push({ box: path.getBounds(hairline, ctm) as Rect, fill: toRGB([...color]) }); },
      strokePath(path, stroke, ctm) { out.push({ box: path.getBounds(stroke, ctm) as Rect }); },
      fillImage(_im, ctm) { out.push({ box: unitBox(ctm) }); },
      fillImageMask(_im, ctm) { out.push({ box: unitBox(ctm) }); },
    });
    try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
    this.artCache.set(i, out);
    return out;
  }

  /** 這一頁的文字，依段落分組（給「整段編輯」）：能重排的段落有 para，其他是一行一個 */
  getBlocks(i: number): TextBlock[] {
    const cached = this.blockCache.get(i);
    if (cached) return cached;
    const groups: TextLine[][] = [];
    for (const l of this.getLines(i)) {
      const g = groups.at(-1);
      if (g && this.continuesPara(i, g, l)) g.push(l); else groups.push([l]);
    }
    const final: TextLine[][] = [];
    for (const g of groups) {
      for (const part of this.splitFull(i, g)) {
        if (part.length > 1 && !this.reflowable(i, part)) part.forEach(l => final.push([l]));
        else final.push(part);
      }
    }
    const blocks = final.map((g, id) => this.makeBlock(g, id));
    this.blockCache.set(i, blocks);
    return blocks;
  }

  /** l 是不是 g 這一段的下一行：同一欄、字級與行距一致、不是項目符號開頭、前一行排滿才換行 */
  private continuesPara(i: number, g: TextLine[], l: TextLine): boolean {
    const prev = g[g.length - 1];
    const horiz = (x: TextLine) => Math.abs(x.dir[0] - 1) < 0.01 && Math.abs(x.dir[1]) < 0.01;
    if (!horiz(prev) || !horiz(l) || prev.vertical || l.vertical || !l.text.trim() || !prev.text.trim()) return false;
    const size = Math.max(prev.size, l.size);
    if (Math.abs(prev.size - l.size) > 0.12 * size) return false;
    const d = l.origin[1] - prev.origin[1];
    // 行距上限 2.5 倍字級：LibreOffice 用思源黑體排的段落（字型本身行高 1.45 em）單行間距就有 2.17 倍
    if (d < 0.9 * size || d > 2.5 * size) return false;
    // 行距超過 2 倍字級時要更有把握：前一行要夠寬（佔頁寬一半以上）。行距很大的短行清單（每行一樣短，
    // 彼此看起來都「排滿」）不是段落
    if (d > 2 * size && prev.bbox[2] - prev.bbox[0] < 0.5 * this.pageSize(i).width) return false;
    if (g.length >= 2) {
      const d0 = g[1].origin[1] - g[0].origin[1];
      if (Math.abs(d - d0) > Math.max(0.6, 0.08 * d0)) return false;
      if (Math.abs(l.origin[0] - g[1].origin[0]) > Math.max(1.5, 0.15 * size)) return false;
    } else if (Math.abs(l.origin[0] - prev.origin[0]) > 4 * size) return false;
    if (LIST_START.test(l.text)) return false;
    return this.lineFull(i, prev, l, Math.max(...g.map(x => x.bbox[2]), l.bbox[2]));
  }
  /** prev 是排滿才換行的：next 的第一個字（英文是第一個詞）放不進 prev 右邊剩下的空間 */
  private lineFull(i: number, prev: TextLine, next: TextLine, right: number): boolean {
    const t = next.text.trimStart();
    const first = [...t][0] ?? "";
    const last = [...prev.text.trimEnd()].at(-1) ?? "";
    let need: number;
    if (isCJK(first)) need = next.size;
    else {
      const word = /^\S+/.exec(t)?.[0] ?? "";
      // 用實際字型量這個詞的寬度；量不到才用這一行的平均字寬估
      const at = next.chars.findIndex(c => !/\s/.test(c.ch));
      let w: number | null = null;
      if (at >= 0) {
        try { const r = this.resolveLine(i, next.chars[at].span, word, next.size); if (r.runs.length) w = r.runs.reduce((a, x) => a + x.width, 0); } catch { /* 用估計 */ }
      }
      w ??= 0.8 * [...word].length * (next.bbox[2] - next.origin[0]) / Math.max(1, [...next.text].length);
      need = w + (isCJK(last) ? 0 : 0.25 * next.size);
    }
    return prev.bbox[2] + need > right - 0.5;
  }
  /**
   * 分好的段落再檢查一次：中間有沒排滿的行就從那裡切開。
   * 右邊界看「這一欄」：附近（上下幾行內）同一個左緣開始的行最右到哪裡。只看段落自己的話，
   * 兩行的組合（例如「電話…」「傳真…」、標題下面一行）第一行一定最寬，會被誤認成排滿的段落。
   */
  private splitFull(i: number, g: TextLine[]): TextLine[][] {
    if (g.length < 2) return [g];
    const left = g[1].origin[0], size = g[0].size;
    const top = g[0].origin[1], bottom = g[g.length - 1].origin[1], win = 6 * Math.max(size * 1.2, g[1].origin[1] - g[0].origin[1]);
    let right = Math.max(...g.map(x => x.bbox[2]));
    let others = 0;
    for (const l of this.getLines(i)) {
      if (g.includes(l) || !l.text.trim()) continue;
      if (Math.abs(l.origin[0] - left) > Math.max(2, 0.2 * size) || l.origin[1] < top - win || l.origin[1] > bottom + win) continue;
      if (Math.abs(l.dir[0] - 1) > 0.01 || Math.abs(l.dir[1]) > 0.01) continue;
      right = Math.max(right, l.bbox[2]);
      others++;
    }
    // 只有兩行、這一欄又沒有別的行可以確認右邊界：看不出是不是排滿換行，不當成段落
    if (g.length === 2 && !others) return [[g[0]], [g[1]]];
    for (let k = 0; k < g.length - 1; k++) {
      if (!this.lineFull(i, g[k], g[k + 1], right)) return [g.slice(0, k + 1), ...this.splitFull(i, g.slice(k + 1))];
    }
    return [g];
  }
  /** 能不能安全重排：沒有符號字型、上下標、複雜文字，段落範圍裡沒有線條或圖片（底色、外框除外） */
  private reflowable(i: number, g: TextLine[]): boolean {
    const { spans } = this.loadSpans(i);
    for (const l of g) {
      if (COMPLEX_SCRIPT.test(l.text)) return false;
      for (const id of l.spanIds) {
        const s = spans[id];
        if (!s.text.trim()) continue;
        if (s.symbol) return false;
        if (Math.abs(s.origin[1] - l.origin[1]) > 0.12 * l.size || s.size < 0.8 * l.size || s.size > 1.25 * l.size) return false;
      }
    }
    const box: Rect = [Math.min(...g.map(l => l.bbox[0])), Math.min(...g.map(l => l.bbox[1])), Math.max(...g.map(l => l.bbox[2])), Math.max(...g.map(l => l.bbox[3]))];
    const inner: Rect = [box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1];
    let bg: RGB | null = null;
    for (const a of this.artBoxes(i)) {
      const b = a.box;
      if (!(b[0] < inner[2] && b[2] > inner[0] && b[1] < inner[3] && b[3] > inner[1])) continue;
      // 整片墊在段落後面的底色、外框
      if (b[0] <= box[0] + 1 && b[2] >= box[2] - 1 && b[1] <= box[1] + 1 && b[3] >= box[3] - 1) continue;
      // 和底色同色的色塊（例如之前修改補的底色）看不出來
      if (a.fill) {
        bg ??= this.detectBackground(i, box);
        const c = bg;
        if (a.fill.every((v, k) => Math.abs(v - c[k]) < 0.04)) continue;
      }
      return false;
    }
    return true;
  }
  private makeBlock(g: TextLine[], id: number): TextBlock {
    const first = g[0];
    if (g.length === 1) return { ...first, id, lineIds: [first.id] };
    const chars: TextLine["chars"] = [];
    const starts: number[] = [], hyph: boolean[] = [];
    g.forEach((l, k) => {
      if (k > 0) {
        const prev = chars[chars.length - 1];
        const nextCh = [...l.text][0] ?? "";
        // 行尾斷字的連字號（exam- / ple）：合併成一段時拿掉，重排後再看要不要
        if (prev.ch === "-" && /\p{L}/u.test(chars[chars.length - 2]?.ch ?? "") && /\p{Ll}/u.test(nextCh)) { chars.pop(); hyph[k - 1] = true; }
        else if (!/\s/.test(prev.ch) && !isCJK(prev.ch) && !isCJK(nextCh)) chars.push({ ch: " ", span: prev.span, sep: true });
      }
      hyph[k] = false;
      starts.push(chars.length);
      for (const c of l.chars) chars.push(c);
    });
    const right = Math.max(...g.map(l => l.bbox[2]));
    const gaps = g.slice(1).map((l, k) => l.origin[1] - g[k].origin[1]).sort((a, b) => a - b);
    const tol = Math.max(1, 0.15 * first.size);
    const flush = g.slice(0, -1).every(l => Math.abs(l.bbox[2] - right) <= tol);
    const cjk = chars.filter(c => isCJK(c.ch)).length, latin = chars.filter(c => /[A-Za-z]/.test(c.ch)).length;
    // 只有兩行的英文段落看不出是不是左右對齊（第一行本來就最寬）：當作靠左
    const justified = flush && (g.length > 2 || cjk >= latin);
    const bbox: Rect = [Math.min(...g.map(l => l.bbox[0])), Math.min(...g.map(l => l.bbox[1])), right, Math.max(...g.map(l => l.bbox[3]))];
    return {
      ...first, id, text: chars.map(c => c.ch).join(""), bbox, chars, spanIds: g.flatMap(l => l.spanIds), symbol: undefined, lineIds: g.map(l => l.id),
      para: { first: first.origin[0], left: g[1].origin[0], right, lineHeight: gaps[gaps.length >> 1], justified, starts, rights: g.map(l => l.bbox[2]), hyph },
    };
  }

  /**
   * 段落重排：把新文字排成一行一行。改到的那一行之前不動；從那一行起依段落寬度重新斷行，
   * 斷行和原本某一行的開頭對齊、而且之後的文字都沒改時就停（後面的行原樣保留，行數變了才照原斷行往下移）。
   * 寬度或字級改了就整段重排。rewriteAll（整段移動）：每一行都重寫，沒改到的照原本斷行。
   */
  private layoutBlock(i: number, b: TextBlock, text: string, o: { size?: number; color?: RGB; right?: number; rewriteAll?: boolean }) {
    const para = b.para!;
    const { spans } = this.loadSpans(i);
    const allLines = this.getLines(i);
    const A = b.chars.map(c => c.ch), B = [...text];
    const n = b.lineIds.length;
    let P = 0;
    while (P < A.length && P < B.length && A[P] === B[P]) P++;
    let S = 0;
    while (S < A.length - P && S < B.length - P && A[A.length - 1 - S] === B[B.length - 1 - S]) S++;
    const delta = B.length - A.length;
    const right = o.right ?? para.right;
    const k0 = o.size ? o.size / b.size : 1;
    const lh = para.lineHeight * k0;
    const reflowAll = Math.abs(right - para.right) > 0.5 || Math.abs(k0 - 1) > 0.001;
    let p0 = 0;
    if (!reflowAll) for (let j = 0; j < n; j++) if (para.starts[j] <= P) p0 = j;
    const style = this.styleNewText(b, text, i);
    const sizeOf = (st: number) => o.size ?? spans[st].size;
    const sp = (ch: string | undefined) => !!ch && /\s/.test(ch) && ch !== "　" && ch !== "\n";

    // 量寬度：同一種樣式的一小段用實際寫入的字型量（空白：子集沒有空白字形時用位移的寬度）
    const memo = new Map<string, number>();
    const pieceW = (st: number, str: string, sz: number): number => {
      const key = `${st}|${sz}|${str}`;
      let w = memo.get(key);
      if (w !== undefined) return w;
      const s = spans[st];
      if ([...str].every(ch => sp(ch))) {
        const r0 = this.originalRuns(i, st, str, sz);
        w = r0.runs.length ? r0.runs.reduce((a, r) => a + r.width, 0)
          : (r0.missing.length ? 0.25 : spaceEm(s.realName ?? s.baseFont)) * sz * [...str].length;
      } else {
        const r = this.resolveLine(i, st, str, sz);
        w = r.runs.length ? r.runs.reduce((a, x) => a + x.width, 0) : sz * [...str].reduce((a, ch) => a + (isCJK(ch) ? 1 : 0.5), 0);
      }
      memo.set(key, w);
      return w;
    };
    const rangeW = (a: number, e: number) => {
      let w = 0;
      for (let k = a; k < e;) { let j = k; while (j < e && style[j] === style[k]) j++; w += pieceW(style[k], B.slice(k, j).join(""), sizeOf(style[k])); k = j; }
      return w;
    };
    // 校正：原檔常把字距壓得比字型寬度窄一點。用原本排滿的行算出比例，新的行也照這個比例放（寫入時壓縮回去）
    let ratio = 1;
    b.lineIds.slice(0, -1).forEach((lid, j) => {
      const l = allLines[lid];
      let e = para.starts[j + 1];
      while (e > para.starts[j] && /\s/.test(A[e - 1])) e--;
      let w = 0;
      for (let k = para.starts[j]; k < e;) {
        let q = k; while (q < e && b.chars[q].span === b.chars[k].span) q++;
        w += pieceW(b.chars[k].span, A.slice(k, q).join(""), spans[b.chars[k].span].size);
        k = q;
      }
      const actual = l.bbox[2] - l.origin[0];
      if (actual > 1) ratio = Math.max(ratio, w / actual);
    });
    ratio = Math.min(ratio, 1.06);

    // 切成不能再分的單位：中日韓一個字一個；英文一個詞；空白；換行
    type Tok = { a: number; e: number; kind: "cjk" | "word" | "space" | "nl"; w: number };
    const c0 = reflowAll ? 0 : para.starts[p0];
    const toks: Tok[] = [];
    for (let k = c0; k < B.length;) {
      const ch = B[k];
      if (ch === "\n") { toks.push({ a: k, e: k + 1, kind: "nl", w: 0 }); k++; continue; }
      let e = k + 1;
      let kind: Tok["kind"];
      if (sp(ch)) { while (e < B.length && sp(B[e])) e++; kind = "space"; }
      else if (isCJK(ch)) kind = "cjk";
      else { while (e < B.length && !sp(B[e]) && B[e] !== "\n" && !isCJK(B[e])) e++; kind = "word"; }
      toks.push({ a: k, e, kind, w: rangeW(k, e) });
      k = e;
    }

    type Out = { a: number; e: number; x: number; hard: boolean; orig?: number };
    const out: Out[] = [];
    const xOf = (k: number) => (k === 0 ? para.first : para.left);
    const verbatim = (j: number, d: number, k: number): Out => ({ a: para.starts[j] + d, e: (j + 1 < n ? para.starts[j + 1] : A.length) + d, x: xOf(k), hard: j === n - 1, orig: j });
    let k = 0;
    if (o.rewriteAll) for (; k < p0; k++) out.push(verbatim(k, 0, k));
    else k = p0;
    // 之後的文字都沒改、而且這裡剛好是原本某一行的開頭
    const syncAt = (c: number) => {
      if (reflowAll || c < B.length - S) return -1;
      const j = para.starts.indexOf(c - delta);
      return j > 0 ? j : -1;
    };
    let ti = 0, soft = false, keepFrom = -1;
    while (ti < toks.length) {
      if (soft) while (ti < toks.length && toks[ti].kind === "space") ti++;
      if (ti >= toks.length) break;
      if (k > p0) {
        const j = syncAt(toks[ti].a);
        if (j > 0) {
          if (j === k && !o.rewriteAll) keepFrom = j;
          else for (let jj = j; jj < n; jj++, k++) out.push(verbatim(jj, delta, k));
          break;
        }
      }
      const x = xOf(k), cap = (right - x) * ratio;
      let w = 0, end = ti, hard = false;
      while (end < toks.length) {
        const tk = toks[end];
        if (tk.kind === "nl") { hard = true; break; }
        if (tk.kind === "space" || w + tk.w <= cap + 0.01) { w += tk.w; end++; continue; }
        break;
      }
      if (!hard && end === ti) {
        // 一個詞就比整行寬：從中間斷（至少放一個字）
        const tk = toks[ti];
        if (tk.e - tk.a <= 1) end = ti + 1;
        else {
          let m = tk.a + 1;
          while (m < tk.e - 1 && rangeW(tk.a, m + 1) <= cap + 0.01) m++;
          toks.splice(ti, 1, { a: tk.a, e: m, kind: tk.kind, w: rangeW(tk.a, m) }, { a: m, e: tk.e, kind: tk.kind, w: rangeW(m, tk.e) });
          continue;
        }
      }
      if (!hard && end < toks.length) {
        // 標點不放行首：前一個字一起帶到下一行；開括號不放行尾
        const nx = toks[end];
        if (nx.kind !== "space" && NO_START.test(B[nx.a]) && end - ti > 1 && toks[end - 1].kind !== "space") end--;
        let ln = end - 1;
        while (ln > ti && toks[ln].kind === "space") ln--;
        if (ln > ti && NO_END.test(B[toks[ln].e - 1])) end = ln;
      }
      const a = end > ti ? toks[ti].a : toks[ti].a, e = end > ti ? toks[end - 1].e : toks[ti].a;
      out.push({ a, e, x, hard });
      ti = hard ? end + 1 : end;
      soft = !hard;
      k++;
    }
    if (!out.length) out.push({ a: c0, e: c0, x: xOf(k), hard: true });

    // 組出每一行要寫的各段；左右對齊的段落，排滿的行用字距（中文）或詞距（英文）撐到右邊界
    const plans: EditPlan[] = [];
    const weights: number[] = [];
    let maxSize = 0;
    const lines: StyledRun[][] = [], tc: number[] = [];
    out.forEach((l, m) => {
      let e = l.e;
      while (e > l.a && sp(B[e - 1])) e--;
      const isLast = l.hard || (m === out.length - 1 && keepFrom < 0);
      const lc = B.slice(l.a, e);
      const latinLine = lc.some(ch => sp(ch)) && lc.filter(ch => /[A-Za-z]/.test(ch)).length > lc.filter(ch => isCJK(ch)).length;
      const wordSplit = para.justified && !isLast && latinLine;
      const pieces: { st: number; str: string; gap: boolean }[] = [];
      for (let q = l.a; q < e;) {
        let j = q + 1;
        while (j < e && style[j] === style[q] && !(wordSplit && sp(B[j - 1]) && !sp(B[j]))) j++;
        pieces.push({ st: style[q], str: B.slice(q, j).join(""), gap: wordSplit && q > l.a && sp(B[q - 1]) });
        q = j;
      }
      if (l.orig !== undefined && para.hyph[l.orig] && e > l.a) pieces.push({ st: style[e - 1], str: "-", gap: false });
      const runs: StyledRun[] = [];
      for (const p of pieces) {
        const sz = sizeOf(p.st), color = o.color ?? spans[p.st].color;
        const r = this.resolveLine(i, p.st, p.str, sz);
        plans.push(r.plan);
        weights.push(letterCount(p.str));
        r.runs.forEach((run, q) => runs.push({ ...run, size: sz * (run.scale ?? 1), color, slant: spans[p.st].slant, ...(q === 0 && p.gap ? { pre: 0 } : {}) }));
        maxSize = Math.max(maxSize, sz);
      }
      let t = 0;
      if (para.justified && !isLast && runs.length) {
        const target = right - l.x;
        const extra = target - runs.reduce((s, r) => s + r.width, 0);
        if (extra > 0.2 && extra < target * 0.3) {
          const slots = runs.filter(r => r.pre !== undefined);
          if (wordSplit && slots.length) slots.forEach(r => (r.pre = extra / slots.length));
          else {
            const glyphs = lc.filter(ch => !ZERO_WIDTH.test(ch)).length + (pieces.at(-1)?.str === "-" ? 1 : 0);
            if (glyphs > 1) t = extra / (glyphs - 1);
          }
        }
      }
      for (const r of runs) if (r.pre === 0) delete r.pre;
      lines.push(runs);
      tc.push(t);
    });

    const fw = o.rewriteAll ? 0 : p0;
    const lastOrig = keepFrom >= 0 ? keepFrom - 1 : n - 1;
    const region = b.lineIds.slice(fw, lastOrig + 1).map(id => allLines[id]);
    const box: Rect = [Math.min(...region.map(l => l.bbox[0])), Math.min(...region.map(l => l.bbox[1])), Math.max(...region.map(l => l.bbox[2])), Math.max(...region.map(l => l.bbox[3]))];
    const origin: [number, number] = [out[0].x, allLines[b.lineIds[fw]].origin[1]];
    return {
      plan: mergePlans(plans, weights), lines, tc, origin, region: box, right, lh, maxSize: maxSize || b.size,
      xs: out.map(l => l.x - origin[0]),
      added: out.length - region.length,
    };
  }

  planBlockEdit(i: number, blockId: number, text: string): EditPlan {
    const b = this.getBlocks(i)[blockId];
    if (!b) throw new EngineError("no-span", "找不到這一段");
    if (!b.para) return this.planLineEdit(i, b.lineIds[0], text);
    if (needsShaping(text, b.text)) return unsupportedPlan();
    return this.layoutBlock(i, b, text.replace(/\r/g, ""), {}).plan;
  }

  /** 套用整段修改：段落自動重排（只有一行的照整行處理）。req.bbox 的右緣 = 段落寬度（拉過拉桿就整段重排） */
  applyBlockEdit(i: number, blockId: number, req: EditRequest): EditPlan {
    const b = this.getBlocks(i)[blockId];
    if (!b) throw new EngineError("no-span", "找不到這一段");
    if (!b.para) return this.applyLineEdit(i, b.lineIds[0], req);
    if (needsShaping(req.text, b.text)) throw scriptError();
    const L = this.layoutBlock(i, b, req.text.replace(/\r/g, ""), { size: req.size, color: req.color, right: req.bbox?.[2], rewriteAll: !!req.offset });
    this.requireFonts(L.plan);
    const para = b.para;
    const bbox: Rect = [Math.min(L.region[0], para.left, para.first), L.region[1], Math.max(L.region[2], L.right), L.region[3]];
    const origB = { text: b.text, bbox: [...b.bbox] as Rect };
    let push = !!req.pushDown && !req.offset;
    if (!push && !req.offset && L.added > 0) {
      // 沒勾往下推：下方有空位就直接寫進去；會蓋到下方內容才擋下來
      const ends = L.lines.map((rs, k) => rs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) + L.xs[k]);
      const xs: [number, number] = [Math.min(L.origin[0] + Math.min(0, ...L.xs), L.region[0]), Math.max(L.origin[0] + Math.max(...ends), L.region[2], L.right)];
      if (this.pushAmount(i, L.region[3], xs, L.origin, L.lines.length, L.lh, L.maxSize, b.dir, L.added) > 0) {
        const bottom = L.origin[1] + (L.lines.length - 1) * L.lh + L.maxSize * DESCENT;
        throw new EngineError("overflow-height", `段落多了 ${L.added} 行，會蓋到下方內容`, { extra: Math.ceil((bottom - L.region[3]) * 10) / 10, bottom: Math.ceil(bottom * 10) / 10 });
      }
      push = true;
    }
    this.writeLines(i, {
      origin: L.origin, dir: b.dir, bbox, orig: L.region, bg: req.bg, lineHeight: L.lh, maxSize: L.maxSize,
      push, shift: req.offset, xs: L.xs, tc: L.tc, added: L.added, fit: true,
      own: b.lineIds.flatMap(id => this.getLines(i)[id]?.spanIds ?? []),
    }, L.lines);
    this.record(true, i, blockId, req, origB, true);
    return L.plan;
  }

  // ---------------- 加入新物件（文字方塊、圖片、簽名、畫筆、螢光筆、白底遮蓋、塗黑） ----------------
  // 全部直接寫進頁面內容（不是註解），任何閱讀器看起來都一樣。座標用頁面座標（左上原點、y 向下，與 getSpans 相同）。

  /** 文字方塊要用的字型：全部是 Latin-1 → 內建 Helvetica；否則找能寫出全部字的備援字型 */
  /**
   * 文件裡用到的字型（給「加文字」選）：依使用的字數排序，最常用的在前面。
   * 只掃前 40 頁（大檔不必全部讀）；符號字型（根號等）不列。sample 是這套字型在文件裡的一小段文字。
   */
  docFonts(): { name: string; label: string; kind?: FontKind; weight?: number; bold: boolean; italic: boolean; sample: string; chars: number; pages: number[] }[] {
    const doc = this.requireDoc();
    const map = new Map<string, { name: string; label: string; kind?: FontKind; weight?: number; bold: boolean; italic: boolean; sample: string; chars: number; pages: number[] }>();
    const n = Math.min(doc.countPages(), 40);
    for (let p = 0; p < n; p++) {
      for (const s of this.loadSpans(p).spans) {
        const t = s.text.trim();
        if (!t || s.symbol) continue;
        let f = map.get(s.baseFont);
        if (!f) {
          const label = (s.realName ?? s.baseFont).replace(/^[A-Z]{6}\+/, "");
          f = { name: s.baseFont, label, kind: s.kind, weight: s.weight, bold: s.bold, italic: s.italic, sample: "", chars: 0, pages: [] };
          map.set(s.baseFont, f);
        }
        f.chars += [...t].length;
        if (!f.pages.includes(p)) f.pages.push(p);
        if ([...f.sample].length < 12) f.sample = [...(f.sample ? `${f.sample} ${t}` : t)].slice(0, 12).join("");
      }
    }
    return [...map.values()].sort((a, b) => b.chars - a.chars);
  }
  /** 找一段用這套字型的文字（優先 page 這一頁），用它的字型邏輯寫新字 */
  private fontSpan(name: string, page = 0): { page: number; id: number } | null {
    const doc = this.requireDoc();
    const order = [page, ...Array.from({ length: doc.countPages() }, (_, k) => k).filter(k => k !== page)];
    for (const p of order) {
      if (p < 0 || p >= doc.countPages()) continue;
      const s = this.loadSpans(p).spans.find(x => x.baseFont === name && x.text.trim() && !x.symbol);
      if (s) return { page: p, id: s.id };
    }
    return null;
  }

  private textBoxRuns(text: string, size: number, bold: boolean, fontName?: string, page = 0): { lines: Run[][]; font: string; plan?: EditPlan } {
    const lines = text.split("\n");
    // 沿用文件裡的字型：原字型（含同家族其他子集）寫得出的字照用，缺的字依原字型風格挑替代字型（同改字）
    const src = fontName ? this.fontSpan(fontName, page) : null;
    if (src) {
      const results = lines.map(l => (l ? this.resolveLine(src.page, src.id, l, size) : { plan: { source: "original" as FontSource, exact: true, missing: [] as string[] }, runs: [] as Run[] }));
      const bad = results.find(r => !r.plan.source);
      if (bad) throw new EngineError("no-font", `需要字型才能寫入這些字：${bad.plan.missing.join("")}`, { font: fontName!, missing: [...new Set(results.flatMap(r => (r.plan.source ? [] : r.plan.missing)))].join("") });
      const worst = results.find(r => !r.plan.exact)?.plan ?? results[0].plan;
      const plan: EditPlan = { ...worst, exact: results.every(r => r.plan.exact), missing: [...new Set(results.filter(r => r.plan.source === "fallback" || (r.plan.source === "registered" && !r.plan.exact)).flatMap(r => r.plan.missing))] };
      return { lines: results.map(r => r.runs), font: fontName!, plan };
    }
    if (/^[\x20-\x7e\xa0-\xff\n]*$/.test(text)) {
      const name = bold ? "Helvetica-Bold" : "Helvetica";
      const font = new mupdf.Font(name);
      let ref: mupdf.PDFObject | null = null;
      const runs = lines.map(l => [{
        makeRef: () => (ref ??= this.safeRef(d => d.addSimpleFont(font, "Latin"))),
        hex: [...l].map(ch => ch.charCodeAt(0).toString(16).padStart(2, "0")).join(""),
        width: [...l].reduce((w, ch) => w + font.advanceGlyph(font.encodeCharacter(ch)) * size, 0),
      }]);
      return { lines: runs, font: name };
    }
    const chars = text.replace(/\s/g, "");
    const fb = this.pickFallback(chars, { weight: bold ? 700 : 400, region: this.hanRegionFor(text, page) });
    if (!fb) {
      const missing = [...new Set([...chars].filter(ch => !this.autoFallbacks.some(f => this.fontCovers(f.font, ch))))];
      throw new EngineError("no-font", `需要備援字型才能寫入這些字：${missing.join("")}`, { font: "", missing: missing.join("") });
    }
    // 同一次加入裡同一套字型只嵌入一次
    let ref: mupdf.PDFObject | null = null;
    return {
      lines: lines.map(l => { const r = this.fullFontRun(fb.font, l, size); return [{ ...r, makeRef: () => (ref ??= r.makeRef()) }]; }),
      font: fb.name,
    };
  }

  /**
   * 檢查文字方塊需要的字型（給介面先下載備援字型）。font：文件裡的字型名稱。
   * 回傳 exact = 全部用原字型寫得出來；substitute = 缺的字改用的替代字型名稱與缺哪些字。
   */
  planTextBox(text: string, bold = false, font?: string, page = 0): { font?: string; missing?: string; unsupported?: "script"; exact?: boolean; substitute?: { name: string; missing: string } } {
    if (COMPLEX_SCRIPT.test(text)) return { unsupported: "script" };
    try {
      const r = this.textBoxRuns(text, 12, bold, font, page);
      if (!r.plan) return { font: r.font };
      return { font: r.font, exact: r.plan.exact, ...(r.plan.exact ? {} : { substitute: { name: r.plan.fallbackName ?? "", missing: r.plan.missing.join("") } }) };
    } catch (e) { if (e instanceof EngineError && e.code === "no-font") return { missing: String(e.detail.missing) }; throw e; }
  }

  /** 文字方塊的寬高（給介面畫外框） */
  measureTextBox(text: string, size: number, bold = false, lineHeight = 1.25, font?: string, page = 0): { width: number; height: number } {
    const { lines } = this.textBoxRuns(text, size, bold, font, page);
    return { width: Math.max(0, ...lines.map(l => l.reduce((w, r) => w + r.width, 0))), height: size * lineHeight * (lines.length - 1) + size * 1.15 };
  }

  addObject(i: number, obj: NewObject): number {
    const doc = this.requireDoc();
    if (i < 0 || i >= doc.countPages()) throw new EngineError("no-span", "頁碼超出範圍");
    // 會失敗的準備工作（字型、圖片）先做，失敗就不動文件
    let image: mupdf.Image | null = null;
    let textRuns: Run[][] = [];
    if (obj.kind === "text") {
      if (!obj.text.trim()) throw new EngineError("no-span", "沒有文字");
      if (COMPLEX_SCRIPT.test(obj.text)) throw scriptError();
      textRuns = this.textBoxRuns(obj.text, obj.size, !!obj.bold, obj.font, i).lines;
    }
    if (obj.kind === "image") {
      try { image = new mupdf.Image(obj.bytes); } catch { throw new EngineError("bad-image", "無法讀取這張圖片"); }
    }
    let scanRuns: Run[][] = [];
    if (obj.kind === "scan") {
      if (COMPLEX_SCRIPT.test(obj.text)) throw scriptError();
      scanRuns = this.scanRuns(obj);
      try {
        // 補丁＋遮罩合成一張帶 SMask 的圖：只蓋原字的像素
        const m = new mupdf.Image(obj.mask), pix = new mupdf.Image(obj.patch).toPixmap();
        try { image = new mupdf.Image(pix, m); } finally { pix.destroy(); m.destroy(); }
      } catch { throw new EngineError("bad-image", "無法讀取擦字補丁"); }
    }
    doc.beginOperation(obj.kind);
    try {
      const page = doc.loadPage(i) as mupdf.PDFPage;
      // 已經 OCR 過的掃描頁：這一行看不見的文字層（GlyphLessFont）一起拿掉，改成新寫的字（搜尋、複製才會是新的內容）
      if (obj.kind === "scan" && this.loadSpans(i).spans.some(sp => /GlyphLess/i.test(sp.baseFont) && overlaps(sp.bbox, obj.line))) {
        page.createAnnotation("Redact").setRect(obj.line);
        page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
      }
      if (obj.kind === "redact") {
        // 真正刪除底下的文字、圖片像素與線條，再畫黑框。
        // 線條：碰到黑框就整條刪掉（不只完全在框內的）。否則穿出框外的線（例如手寫板簽名的筆畫）會整條留在檔案裡，
        // 被蓋住的那段移開黑框就看得到。代價是穿過黑框的表格框線也會整條消失（2026-12-04 使用者選擇安全優先）。
        for (const r of obj.rects) page.createAnnotation("Redact").setRect(r);
        this.protectTextStrokeWidths(page);
        page.applyRedactions(true, mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_TOUCHED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
      } else {
        const inv = mupdf.Matrix.invert(page.getTransform());
        const f = (v: number) => (+v.toFixed(3)).toString();
        const cm = inv.map(f).join(" ");
        const pageObj = page.getObject();
        let res = pageObj.get("Resources");
        if (res.isNull()) { res = doc.newDictionary(); pageObj.put("Resources", res); }
        const dictOf = (name: string) => { let d = res.get(name); if (d.isNull()) { d = doc.newDictionary(); res.put(name, d); } return d; };
        const put = (cat: string, prefix: string, ref: mupdf.PDFObject) => {
          const d = dictOf(cat);
          let k = 0;
          while (!d.get(`${prefix}${k}`).isNull()) k++;
          d.put(`${prefix}${k}`, ref);
          return `${prefix}${k}`;
        };
        const gs = (opacity: number, multiply: boolean) => {
          const g = doc.newDictionary();
          g.put("Type", doc.newName("ExtGState"));
          g.put("ca", opacity); g.put("CA", opacity);
          if (multiply) g.put("BM", doc.newName("Multiply"));
          return put("ExtGState", "EdGs", doc.addObject(g));
        };
        const col = (c: RGB) => c.map(f).join(" ");
        const alpha = (o?: { opacity?: number; multiply?: boolean }) => o?.opacity !== undefined && o.opacity < 1 ? `/${gs(o.opacity, !!o.multiply)} gs ` : "";
        let ops = "";
        // 外層一次 cm（頁面座標 → PDF 座標），裡面都用頁面座標畫；y 向下，所以文字與圖片要上下翻
        if (obj.kind === "rect") {
          const [x0, y0, x1, y1] = obj.rect;
          ops = `q ${cm} cm ${alpha(obj)}${col(obj.color)} rg ${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)} re f Q`;
        } else if (obj.kind === "shape") {
          ops = `q ${cm} cm ${col(obj.color)} RG ${col(obj.color)} rg ${f(obj.width)} w 1 j
${shapeOps(obj, f)} Q`;
        } else if (obj.kind === "ink") {
          const paths = obj.paths.filter(p => p.length).map(p => {
            const pts = p.length === 1 ? [p[0], [p[0][0] + 0.01, p[0][1]] as [number, number]] : p;
            return `${f(pts[0][0])} ${f(pts[0][1])} m ` + pts.slice(1).map(q => `${f(q[0])} ${f(q[1])} l`).join(" ");
          }).join("\n");
          ops = `q ${cm} cm ${alpha(obj)}${col(obj.color)} RG ${f(obj.width)} w 1 J 1 j\n${paths} S Q`;
        } else if (obj.kind === "image") {
          const [x0, y0, x1, y1] = obj.rect;
          const key = put("XObject", "EdImg", this.imageRef(image!));
          ops = `q ${cm} cm ${f(x1 - x0)} 0 0 ${f(-(y1 - y0))} ${f(x0)} ${f(y1)} cm /${key} Do Q`;
        } else if (obj.kind === "scan") {
          const [x0, y0, x1, y1] = obj.rect;
          const key = put("XObject", "EdImg", this.imageRef(image!));
          // 每個字有指定位置（xs）時 TJ 已經排好，不再加字距
          const spacing = (obj.tc && !obj.xs ? `${f(obj.tc)} Tc ` : "") + (obj.tz && obj.tz !== 1 ? `${f(obj.tz * 100)} Tz ` : "");
          const body = scanRuns.map((runs, k) => {
            const y = obj.baseline + obj.lineHeight * k;
            const parts = runs.filter(r => r.hex || r.tj).map(r => {
              const fk = put("Font", "EdTx", r.makeRef());
              // 段落自己的起點（每個字有指定位置時，一段一段寫）；已經用原圖字形畫好的字寫成看不見的文字
              const at = r.x !== undefined ? `1 0 0 -1 ${f(r.x)} ${f(y)} Tm ` : "";
              return at + (r.hidden
                ? `3 Tr /${fk} ${f(obj.size)} Tf ${showOp(r)} 0 Tr`
                : r.bolden
                  ? `${col(obj.color)} RG ${f(obj.size * r.bolden)} w 2 Tr /${fk} ${f(obj.size)} Tf ${showOp(r)} 0 Tr`
                  : `/${fk} ${f(obj.size)} Tf ${showOp(r)}`);
            });
            return parts.length ? `1 0 0 -1 ${f(obj.x)} ${f(y)} Tm ${parts.join(" ")}` : "";
          }).filter(Boolean).join("\n");
          ops = `q ${cm} cm ${f(x1 - x0)} 0 0 ${f(-(y1 - y0))} ${f(x0)} ${f(y1)} cm /${key} Do Q` +
            (body ? `\nq ${cm} cm ${col(obj.color)} rg BT ${spacing}\n${body}\nET Q` : "");
        } else if (obj.kind === "text") {
          const lh = obj.size * (obj.lineHeight ?? 1.25);
          // 每一行可能有好幾段（文件字型寫得出的字＋缺字改用的替代字型），各段自己的字型與字級比例
          const body = textRuns.map((runs, k) => {
            const parts = runs.filter(r => r.hex || r.tj).map(r => {
              const key = put("Font", "EdTx", r.makeRef());
              const sz = obj.size * (r.scale ?? 1);
              return r.bolden
                ? `${col(obj.color)} RG ${f(sz * r.bolden)} w 2 Tr /${key} ${f(sz)} Tf ${showOp(r)} 0 Tr`
                : `/${key} ${f(sz)} Tf ${showOp(r)}`;
            });
            return parts.length ? `1 0 0 -1 ${f(obj.x)} ${f(obj.y + obj.size * 0.88 + lh * k)} Tm ${parts.join(" ")}` : "";
          }).filter(Boolean).join("\n");
          ops = `q ${cm} cm ${col(obj.color)} rg BT\n${body}\nET Q`;
        }
        const old = pageObj.get("Contents");
        const arr = doc.newArray();
        arr.push(doc.addStream("q\n", {}));
        if (old.isArray()) old.forEach(v => arr.push(v)); else if (!old.isNull()) arr.push(old);
        arr.push(doc.addStream(`\nQ\n${ops}\n`, {}));
        pageObj.put("Contents", arr);
      }
      this.fixToUnicode();
      doc.endOperation();
    } catch (err) {
      doc.abandonOperation();
      // 失敗時清掉這次記下的字型，否則之後每一次操作都會重複出錯
      this.dirtyFonts.clear();
      this.invalidate();
      throw err;
    } finally { image?.destroy(); }
    this.invalidate();
    this.dirty = true;
    return this.recordObject(i, obj);
  }

  // ---------------- 掃描頁改字 ----------------
  /**
   * 這一行底下那張圖的像素格：sx、sy＝橫、直每 pt 幾個像素（掃描圖兩個方向常差一點點，
   * 例如 A4 300 dpi 是 2480×3508 像素放在 595.28×841.89 pt 上），ox、oy＝像素邊界的小數位移。
   * 擦字補丁用同一組像素格：沒改的地方和原圖像素一模一樣（沒對齊會重新取樣，整行看起來比原圖糊、偏一點）。
   * 一頁有好幾張圖（Canva 講義的每張表各是一張圖，解析度各不相同）：用蓋住這一行中心、最上層的那張；
   * 都沒蓋到就用最大的那張。
   */
  private scanGrid(i: number, line?: Rect): { sx: number; sy: number; ox: number; oy: number } {
    type Placed = { w: number; h: number; m: mupdf.Matrix };
    let area = 0, pick: Placed | null = null, under: Placed | null = null;
    const cx = line ? (line[0] + line[2]) / 2 : NaN, cy = line ? (line[1] + line[3]) / 2 : NaN;
    const page = this.requireDoc().loadPage(i);
    const dev = new mupdf.Device({
      fillImage(im, ctm) {
        const a = Math.hypot(ctm[0], ctm[1]), d = Math.hypot(ctm[2], ctm[3]);
        if (!(a > 0 && d > 0)) return;
        const g = { w: im.getWidth(), h: im.getHeight(), m: [...ctm] as mupdf.Matrix };
        if (a * d > area) { area = a * d; pick = g; }
        // 圖的範圍（單位正方形經 ctm 的外框）；後畫的在上層
        const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]];
        const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
        if (cx >= Math.min(...xs) && cx <= Math.max(...xs) && cy >= Math.min(...ys) && cy <= Math.max(...ys)) under = g;
      },
    });
    try { page.run(dev, mupdf.Matrix.identity); } finally { dev.close(); }
    const g = (under ?? pick) as Placed | null;
    const clamp = (v: number) => Math.min(6, Math.max(2, v));
    if (!g) return { sx: 300 / 72, sy: 300 / 72, ox: 0, oy: 0 };
    const m = g.m;
    const sx = g.w / Math.hypot(m[0], m[1]), sy = g.h / Math.hypot(m[2], m[3]);
    // 圖沒有旋轉、解析度在上下限之內才照圖的像素格；否則兩個方向用同一個解析度
    if (Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6 || clamp(sx) !== sx || clamp(sy) !== sy) {
      const S = clamp(Math.min(sx, sy));
      return { sx: S, sy: S, ox: 0, oy: 0 };
    }
    const frac = (v: number) => { const f = v - Math.floor(v); return f > 0.999 ? 0 : f; };
    return { sx, sy, ox: frac(m[4] * sx), oy: frac(m[5] * sy) };
  }

  /**
   * 量掃描頁上一行字的樣子，並做出擦字補丁。line：OCR 的行外框；avoid：其他行的外框（補丁不伸進去）。
   * 只換掉字的像素（底線、表格框線、紙張紋理留著），補丁其他地方透明。
   */
  scanLook(i: number, line: Rect, avoid: Rect[] = []): ScanLook {
    const look = this.scanMeasure(i, line, avoid, true);
    // 這一行加上其他行＝整頁的行（選哪一行都一樣，量過一次就記住）
    const all = avoid.some(a => a.every((v, k) => v === line[k])) ? avoid : [...avoid, line];
    const body = all.length > SCAN_BODY_MIN ? this.scanBody(i, all) : null;
    return body ? { ...look, body } : look;
  }

  /**
   * 這一頁一般內文的筆畫粗細（豎筆畫 ÷ 墨跡高的中位數）：判斷粗體看「比同頁其他行粗多少」，
   * 不看絕對值（截圖、掃描的邊緣模糊，同樣是一般字，量出來的筆畫比向量字粗，固定門檻會把整頁判成粗體）。
   * lines：這一頁所有行的外框；最多取樣 SCAN_BODY_SAMPLE 行。
   */
  private scanBodyCache = new Map<string, number | null>();
  private scanBody(i: number, lines: Rect[]): number | null {
    lines = [...lines].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const key = `${i}|${lines.length}|${lines.map(r => r.map(v => v.toFixed(1)).join(",")).join(";")}`;
    if (this.scanBodyCache.has(key)) return this.scanBodyCache.get(key)!;
    const step = Math.max(1, lines.length / SCAN_BODY_SAMPLE);
    const ratios: number[] = [];
    for (let k = 0; k < lines.length && ratios.length < SCAN_BODY_SAMPLE; k += step) {
      try {
        const m = this.scanMeasure(i, lines[Math.floor(k)], lines, false);
        const inkH = m.inkBox[3] - m.inkBox[1];
        if (m.stroke.v > 0 && inkH > 1) ratios.push(m.stroke.v / inkH);
      } catch { /* 量不到的行略過 */ }
    }
    ratios.sort((a, b) => a - b);
    const v = ratios.length >= SCAN_BODY_MIN ? ratios[Math.floor(ratios.length / 2)] : null;
    this.scanBodyCache.set(key, v);
    return v;
  }

  /** 量一行字（png＝false 時只量、不做補丁圖，給量整頁內文粗細用） */
  private scanMeasure(i: number, line: Rect, avoid: Rect[], png: boolean): ScanLook {
    const { rgb, w, h, x0, y0, sx, sy, e } = this.scanCapture(i, line, avoid);
    const toPng = (cs: mupdf.ColorSpace, data: Uint8Array, n: number) => {
      if (!png) return new Uint8Array(0);
      const out = new mupdf.Pixmap(cs, [0, 0, w, h], false);
      try {
        const px = out.getPixels(), stride = out.getStride();
        for (let y = 0; y < h; y++) px.set(data.subarray(y * w * n, (y + 1) * w * n), y * stride);
        return out.asPNG().slice();
      } finally { out.destroy(); }
    };
    const patch = toPng(mupdf.ColorSpace.DeviceRGB, e.patch, 3);
    const mask = toPng(mupdf.ColorSpace.DeviceGray, e.mask.map(v => (v ? 255 : 0)), 1);
    const inkBox: Rect = e.inkBox
      ? [(e.inkBox[0] + x0) / sx, (e.inkBox[1] + y0) / sy, (e.inkBox[2] + x0) / sx, (e.inkBox[3] + y0) / sy]
      : [...line] as Rect;
    return {
      rect: [x0 / sx, y0 / sy, (x0 + w) / sx, (y0 + h) / sy], patch, mask, line: [...line] as Rect,
      paper: e.paper, ink: e.ink, inkBox, kind: guessKind(e), stroke: { v: e.vStroke / sx, h: e.hStroke / sy },
      segs: e.segs.map(([a, b]) => [(a + x0) / sx, (b + x0) / sx] as [number, number]),
      ...(png ? { src: toPng(mupdf.ColorSpace.DeviceRGB, rgb, 3) } : {}),
    };
  }
  /** 一行字附近的原圖（RGB）和擦字的結果 */
  private scanCapture(i: number, line: Rect, avoid: Rect[]) {
    const page = this.requireDoc().loadPage(i);
    const pb = page.getBounds();
    const { sx, sy, ox, oy } = this.scanGrid(i, line);
    const bh = Math.max(2, line[3] - line[1]);
    let top = line[1] - bh * 0.45, bottom = line[3] + bh * 0.45;
    const left = Math.max(pb[0], line[0] - bh * 0.8), right = Math.min(pb[2], line[2] + bh * 0.8);
    for (const a of avoid) {
      if (a[0] >= right || a[2] <= left || (a[1] === line[1] && a[3] === line[3] && a[0] === line[0])) continue;
      if (a[3] <= line[1] + bh * 0.25) top = Math.max(top, (a[3] + line[1]) / 2);
      else if (a[1] >= line[3] - bh * 0.25) bottom = Math.min(bottom, (a[1] + line[3]) / 2);
    }
    top = Math.max(pb[1], top); bottom = Math.min(pb[3], bottom);
    // 在「橫 sx、直 sy 倍，再退 (ox, oy)」的座標裡畫：圖的像素邊界落在整數上，補丁的每個像素就是原圖的一個像素
    const bb: Rect = [Math.floor(left * sx - ox), Math.floor(top * sy - oy), Math.ceil(right * sx - ox), Math.ceil(bottom * sy - oy)];
    const w = bb[2] - bb[0], h = bb[3] - bb[1];
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, bb, false);
    let rgb: Uint8Array;
    try {
      pix.clear(255);
      const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
      try { page.run(dev, [sx, 0, 0, sy, -ox, -oy]); } finally { dev.close(); }
      const stride = pix.getStride(), src = pix.getPixels();
      rgb = new Uint8Array(w * h * 3);
      for (let y = 0; y < h; y++) rgb.set(src.subarray(y * stride, y * stride + w * 3), y * w * 3);
    } finally { pix.destroy(); }
    const box: Rect = [Math.round(line[0] * sx - ox) - bb[0], Math.round(line[1] * sy - oy) - bb[1], Math.round(line[2] * sx - ox) - bb[0], Math.round(line[3] * sy - oy) - bb[1]];
    const e = eraseLine(rgb, w, h, box);
    // 像素 (x, y) → 頁面座標 ((x + x0) ÷ sx, (y + y0) ÷ sy)
    const x0 = bb[0] + ox, y0 = bb[1] + oy;
    return { rgb, w, h, x0, y0, sx, sy, e };
  }

  private baseFonts = new Map<string, mupdf.Font>();
  /** 掃描頁新字用的字型：全是英數字 → 內建的 Helvetica／Times（不必下載）；其他 → 依風格挑備援字型 */
  private scanFont(text: string, kind: FontKind, bold: boolean, name?: string, weight?: number, region?: HanRegion): { font: mupdf.Font; name: string; simple: boolean; weight: number; kind: FontKind } | null {
    const simple = (n: string) => {
      let font = this.baseFonts.get(n);
      if (!font) { font = new mupdf.Font(n); this.baseFonts.set(n, font); }
      return { font, name: n, simple: true, weight: /Bold/.test(n) ? 700 : 400, kind: (/Times/.test(n) ? "serif" : "sans") as FontKind };
    };
    if (name && /^(Helvetica|Times)/.test(name)) return simple(name);
    if (name) { const fb = this.fallbacks.find(f => f.name === name); if (fb) return { font: fb.font, name: fb.name, simple: false, weight: fb.weight ?? 400, kind: fb.kind ?? "sans" }; }
    if (/^[\x20-\x7e\n]*$/.test(text)) {
      const serif = kind === "serif" || kind === "kai";
      return simple(serif ? (bold ? "Times-Bold" : "Times-Roman") : (bold ? "Helvetica-Bold" : "Helvetica"));
    }
    // 有假名、韓文的行一定用日文、韓文字形；只有漢字的行照呼叫端指定的地區
    const own = this.hanRegionFor(text);
    const fb = this.pickFallback(text, { kind, weight: weight ?? (bold ? 700 : 400), region: own === "JP" || own === "KR" ? own : (region ?? own) });
    return fb ? { font: fb.font, name: fb.name, simple: false, weight: fb.weight ?? 400, kind: fb.kind ?? "sans" } : null;
  }
  private glyphBoxCache = new Map<mupdf.Font, Map<number, Rect | null>>();
  /** 字形的墨跡範圍（em，y 向上：[左, 下, 右, 上]） */
  private glyphBox(font: mupdf.Font, gid: number): Rect | null {
    let m = this.glyphBoxCache.get(font);
    if (!m) { m = new Map(); this.glyphBoxCache.set(font, m); }
    if (m.has(gid)) return m.get(gid)!;
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 170, 170], false);
    let r: Rect | null = null;
    try {
      pix.clear(255);
      const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
      const t = new mupdf.Text();
      t.showGlyph(font, [100, 0, 0, -100, 25, 130], gid, 0);
      dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
      dev.close();
      const px = pix.getPixels();
      let x0 = 999, y0 = 999, x1 = -1, y1 = -1;
      for (let y = 0; y < 170; y++) for (let x = 0; x < 170; x++) if (px[y * 170 + x] < 128) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 >= 0) r = [(x0 - 25) / 100, (130 - y1 - 1) / 100, (x1 + 1 - 25) / 100, (130 - y0) / 100];
    } finally { pix.destroy(); }
    m.set(gid, r);
    return r;
  }

  /** 掃描頁改字的規劃：用哪個字型、字級、位置、字距（依原字的墨跡範圍和原本的字反推）；粗體也在知道字級後判斷 */
  planScan(i: number, req: ScanEditRequest): ScanPlan {
    const look = req.look;
    const kind = req.kind ?? look.kind;
    const ink = look.inkBox;
    const inkH = Math.max(1, ink[3] - ink[1]), inkW = Math.max(1, ink[2] - ink[0]);
    const orig = [...req.orig.trim()];
    const visible = orig.filter(ch => !/\s/.test(ch));
    const cjk = visible.filter(ch => isCJK(ch)).length >= visible.length / 2;
    const rough = { size: inkH / 0.86, x: ink[0], baseline: ink[3] };
    if (COMPLEX_SCRIPT.test(req.text)) return { source: null, exact: false, unsupported: "script", missing: [], ...rough, bold: !!req.bold, kind };
    // 使用者指定了字型（例如電腦上的字型）就用它；否則依風格、粗細、地區挑備援字型
    const pick = (bold: boolean, weight?: number) => this.scanFont(req.text.trim() ? req.text : req.text + req.orig, kind, bold, req.font, weight, req.region);
    const measure = (f: NonNullable<ReturnType<typeof pick>>) => {
      const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
      const box = (ch?: string) => (ch && gid(ch) > 0 ? this.glyphBox(f.font, gid(ch)) : null);
      // 原本那些字在這套字型裡的墨跡上下緣 → 字級 = 原字墨跡高 ÷ 字形墨跡高
      let gt = -Infinity, gb = Infinity;
      for (const ch of visible) { const b = box(ch); if (b) { gt = Math.max(gt, b[3]); gb = Math.min(gb, b[1]); } }
      const fit = gt > gb;
      const auto = Math.min(inkH * 1.8, Math.max(inkH * 0.6, fit ? inkH / (gt - gb) : inkH / 0.86));
      const first = box(visible[0]), lastCh = visible.at(-1), last = box(lastCh);
      const x = ink[0] - (first ? first[0] : 0) * auto;
      const baseline = fit ? ink[3] + gb * auto : ink[3] - inkH * 0.1;
      // 字距：照原字的寬度。中日韓字（常見字距拉開、左右對齊）用字距 Tc；英文用水平比例 Tz（原字型比替代字型窄或寬）
      let tcEm: number | undefined, tz: number | undefined;
      if (orig.length > 1 && fit) {
        const adv = orig.reduce((w, ch) => { const g = gid(ch); return w + (g > 0 ? f.font.advanceGlyph(g) : 0.5); }, 0);
        const lastAdv = lastCh && gid(lastCh) > 0 ? f.font.advanceGlyph(gid(lastCh)) : 0;
        const natural = (adv - (first ? first[0] : 0) - (last ? lastAdv - last[2] : 0)) * auto;
        if (cjk) {
          const v = (inkW - natural) / (orig.length - 1) / auto;
          if (Math.abs(v) > 0.02) tcEm = Math.min(0.8, Math.max(-0.1, v));
        } else if (natural > 0) {
          const v = inkW / natural;
          if (Math.abs(v - 1) > 0.02) tz = Math.min(1.2, Math.max(0.8, v));
        }
      }
      return { auto, x, baseline, tcEm, tz };
    };
    let bold = !!req.bold;
    let f = pick(bold);
    let m = f ? measure(f) : null;
    let weight = bold ? 700 : 400;
    // 還沒有字型時（介面還沒下載）用粗估的字級先判斷，介面才知道該下載哪一個字重
    if (req.bold === undefined && (m || !f)) {
      const ratio = look.stroke.v / (m ? m.auto : rough.size);
      if (cjk) {
        // 中日韓字：豎筆畫 ÷ 字級對照字重。量到的絕對值會隨來源偏移（200 dpi JPEG 掃描偏細、放大的截圖偏粗），
        // 所以粗體主要看「比同頁內文粗多少」，同頁行數太少才用絕對值。
        // 不是粗體的行：一般或中等字重（截圖裡偏粗的明體用中等最像；量起來偏細不降成細體，掃描本來就會量細）
        const est = scanWeight(ratio, kind);
        bold = look.body ? look.stroke.v / inkH / look.body > SCAN_BOLD_REL && est > 420 : est >= 600;
        weight = bold ? 700 : est >= 450 ? 500 : 400;
      } else {
        // 英數字：豎筆畫粗細 ÷ 字級
        bold = ratio > SCAN_BOLD_LATIN;
        weight = bold ? 700 : 400;
      }
      if (f && (bold || weight !== 400)) { f = pick(bold, weight); m = f ? measure(f) : null; }
    }
    const missing = f ? [...new Set([...req.text.replace(/\s/g, "")].filter(ch => !f!.simple && f!.font.encodeCharacter(ch.codePointAt(0)!) <= 0))] : [...new Set(req.text.replace(/\s/g, ""))];
    if (!f || !m || missing.length) return { source: null, exact: false, missing, needFontFor: "", ...rough, bold, kind, weight, font: { baseFont: "", kind, weight } };
    const size = req.size ?? m.auto;
    // 使用者改了字級：原字的位置就對不上了，照平均字距排
    const pos = req.size === undefined ? this.scanPositions(f, look, orig.join(""), req.text, size, m.tz ?? 1, (m.tcEm ?? 0) * size) : undefined;
    const xs = pos?.xs;
    // 風格「依原字」時，能用原圖字形的字就用原圖的；使用者自己選了風格、字型：整行照他選的寫（不混兩種樣子）
    const asIs = req.kind === undefined && req.bold === undefined && !req.font;
    const glyphs = pos && asIs ? this.scanGlyphs(i, req, f, size, m.baseline, pos) : undefined;
    return {
      source: "fallback", exact: false, fallbackName: f.name, fontName: f.name, missing: [],
      ...(bold && f.weight < 600 ? { fauxBold: true as const } : {}),
      font: { baseFont: "", kind: f.kind, weight: f.weight },
      size, x: xs ? xs[0] : m.x, baseline: m.baseline, bold, kind, weight,
      ...(m.tcEm !== undefined ? { tc: m.tcEm * size } : {}), ...(m.tz !== undefined ? { tz: m.tz } : {}),
      ...(xs ? { xs } : {}),
      ...(pos && glyphs?.some(Boolean) ? { glyphs, fontChars: [...new Set(pos.N.filter((ch, k) => !/\s/.test(ch) && !glyphs[k]))].join("") } : {}),
    };
  }

  /**
   * 一行新字每個字的原點 x。原稿字和字之間的空隙不一定一樣（日文講義詞和詞之間空得比較開），整行用同一個字距會跑掉，所以：
   * 沒改到的字（和原字相同的開頭、結尾）留在原位；改到的字從被換掉的第一個字的位置照字型字寬排（字數一樣、字寬相近時一個對一個放）；
   * 後面沒改到的字整段平移（新字比較長或短時）。
   * 對不出原字位置（字黏在一起、OCR 的字數和墨跡對不起來）時回傳 undefined：照整行平均字距排。
   * th：水平比例（Tz）；tcFit：整行平均字距（原字太少、量不出一般字距時用）。
   */
  private scanPositions(f: { font: mupdf.Font; simple: boolean }, look: ScanLook, orig: string, text: string, size: number, th: number, tcFit: number): ScanPos | undefined {
    if (!look.segs?.length || text.includes("\n")) return undefined;
    const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
    const adv = (ch: string) => { const g = gid(ch); return g > 0 ? f.font.advanceGlyph(g) : isCJK(ch) ? 1 : 0.5; };
    const box = (ch: string) => { const g = gid(ch); return g > 0 ? this.glyphBox(f.font, g) : null; };
    const O = [...orig].filter(ch => !ZERO_WIDTH.test(ch)), N = [...text].filter(ch => !ZERO_WIDTH.test(ch));
    if (!O.length || !N.length) return undefined;
    const vis = O.flatMap((ch, k) => (/\s/.test(ch) ? [] : [k]));
    const want = vis.map(k => { const b = box(O[k]); return (b ? b[2] - b[0] : isCJK(O[k]) ? 0.9 : 0.5) * size; });
    const match = matchInkDetail(look.segs, want, size);
    if (!match) return undefined;
    const ink = match.ink;
    // 原字的原點 = 墨跡中心 − 字形墨跡中心
    const P: number[] = new Array(O.length).fill(NaN);
    vis.forEach((k, v) => { const b = box(O[k]); P[k] = (ink[v][0] + ink[v][1]) / 2 - (b ? (b[0] + b[2]) / 2 : adv(O[k]) / 2) * size; });
    // 一般字距：相鄰兩字原點的距離扣掉字寬，取偏小的中位數（詞和詞之間空得開的不算）
    const gaps: number[] = [];
    for (let k = 0; k + 1 < O.length; k++) if (!isNaN(P[k]) && !isNaN(P[k + 1])) gaps.push(P[k + 1] - P[k] - adv(O[k]) * size * th);
    gaps.sort((a, b) => a - b);
    const tc = gaps.length >= 2 ? gaps[Math.floor((gaps.length - 1) / 2)] : tcFit;
    const step = (ch: string) => adv(ch) * size * th + tc;
    // 原字裡的空白（沒有墨跡）：接在前一個字後面
    for (let k = 1; k < O.length; k++) if (isNaN(P[k])) P[k] = P[k - 1] + step(O[k - 1]);
    let p = 0;
    while (p < O.length && p < N.length && O[p] === N[p]) p++;
    let s = 0;
    while (s < O.length - p && s < N.length - p && O[O.length - 1 - s] === N[N.length - 1 - s]) s++;
    const oMid = O.slice(p, O.length - s), nMid = N.slice(p, N.length - s);
    const X = P.slice(0, p);
    const start = oMid.length ? P[p] : p > 0 ? P[p - 1] + step(O[p - 1]) : P[0];
    const oEnd = oMid.length ? P[p + oMid.length - 1] + step(oMid.at(-1)!) : start;
    const same = oMid.length === nMid.length && nMid.every((ch, k) => Math.abs(adv(ch) - adv(oMid[k])) < 0.1);
    let cur = start;
    for (const [k, ch] of nMid.entries()) { const x = same ? P[p + k] : cur; X.push(x); cur = x + step(ch); }
    let delta = same ? 0 : cur - oEnd;
    // 整段刪掉（前後都有字）：刪掉的詞前後各有一個空隙，只留一個（比較寬的那個）；刪掉開頭：後面的字從原本的起點開始
    if (!nMid.length && oMid.length && s > 0) {
      const next = P[O.length - s];
      if (p === 0) delta = P[0] - next;
      else {
        const prefEnd = P[p - 1] + step(O[p - 1]);
        delta = prefEnd + Math.max(0, P[p] - prefEnd, next - oEnd) - next;
      }
    }
    for (let k = O.length - s; k < O.length; k++) X.push(P[k] + delta);
    if (!X.every(Number.isFinite) || X.length !== N.length) return undefined;
    // 每個原字的墨跡左右緣；新字裡沒改到的字（開頭、結尾相同的部分）對到第幾個原字
    const inkOf: ([number, number] | undefined)[] = new Array(O.length).fill(undefined);
    const merged: boolean[] = new Array(O.length).fill(false);
    vis.forEach((k, v) => { inkOf[k] = ink[v]; merged[k] = match.merged[v]; });
    const keep = N.map((_, k) => (k < p ? k : k >= N.length - s ? O.length - (N.length - k) : null));
    return { xs: X, P, ink: inkOf, keep, O, N, merged };
  }

  /**
   * 新字每個字畫成什麼：能用原圖的字形就用原圖的（看起來和原本完全一樣），null＝原圖裡沒有，用字型寫。
   * 沒改到的字用它自己原本的樣子（後面的字整段平移時跟著移）；改到的字先找這一行、再找同一頁其他行（sources）裡同一個字，
   * 那一行的字級、風格、粗細要和這一行差不多才用（標題的粗體大字不拿來補內文）。
   */
  private scanGlyphs(i: number, req: ScanEditRequest, f: { font: mupdf.Font; simple: boolean }, size: number, baseline: number, pos: ScanPos): (ScanGlyph | null)[] {
    const look = req.look;
    const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
    const box = (ch: string) => { const g = gid(ch); return g > 0 ? this.glyphBox(f.font, g) : null; };
    const center = (ch: string) => { const b = box(ch); const g = gid(ch); return b ? (b[0] + b[2]) / 2 : (g > 0 ? f.font.advanceGlyph(g) : 1) / 2; };
    const libs: GlyphLib[] = [];
    const own = new Map<string, [number, number]>();
    pos.O.forEach((ch, j) => { const ink = pos.ink[j]; if (ink && !pos.merged[j] && !own.has(ch)) own.set(ch, ink); });
    libs.push({ line: look.line, y0: look.inkBox[1], y1: look.inkBox[3], dy: 0, chars: own });
    const need = new Set(pos.N.filter((ch, k) => pos.keep[k] === null && !/\s/.test(ch) && !own.has(ch)));
    if (need.size && req.sources?.length) {
      const avoid = [look.line, ...req.sources.map(s => s.line)];
      const hits = (s: { text: string }) => new Set([...s.text].filter(ch => need.has(ch))).size;
      const cands = req.sources.filter(s => hits(s) > 0).sort((a, b) => hits(b) - hits(a)).slice(0, 8);
      for (const s of cands) {
        if (!need.size) break;
        if (![...s.text].some(ch => need.has(ch))) continue;
        const lib = this.glyphLib(i, s, avoid, f, size, baseline, look);
        if (!lib) continue;
        libs.push(lib);
        for (const ch of lib.chars.keys()) need.delete(ch);
      }
    }
    // 貼上去的位置要在補丁範圍內（補丁外面畫不出來）
    const [rx0, ry0, rx1, ry1] = look.rect;
    const fits = (g: ScanGlyph) => g.x0 + g.dx >= rx0 && g.x1 + g.dx <= rx1 && g.y0 + g.dy >= ry0 && g.y1 + g.dy <= ry1;
    return pos.N.map((ch, k) => {
      if (/\s/.test(ch)) return null;
      const j = pos.keep[k];
      if (j !== null && pos.ink[j]) {
        const [a, b] = pos.ink[j]!;
        const g = { line: look.line, x0: a, x1: b, y0: look.inkBox[1], y1: look.inkBox[3], dx: pos.xs[k] - pos.P[j], dy: 0 };
        return fits(g) ? g : null;
      }
      for (const lib of libs) {
        const ink = lib.chars.get(ch);
        if (!ink) continue;
        const g = { line: lib.line, x0: ink[0], x1: ink[1], y0: lib.y0, y1: lib.y1, dx: pos.xs[k] + center(ch) * size - (ink[0] + ink[1]) / 2, dy: lib.dy };
        return fits(g) ? g : null;
      }
      return null;
    });
  }

  /** 同一頁另一行的原圖（量過記住；改字前的原樣） */
  private glyphSrcCache = new Map<string, GlyphSrc | null>();
  private glyphSrc(i: number, line: Rect, avoid: Rect[]): GlyphSrc | null {
    const key = `${i}|${this.pageOpCount}|${line.map(v => v.toFixed(2)).join(",")}`;
    if (this.glyphSrcCache.has(key)) return this.glyphSrcCache.get(key)!;
    let out: GlyphSrc | null = null;
    try {
      const c = this.scanCapture(i, line, avoid);
      if (c.e.inkBox) {
        const { sx, sy, x0, y0 } = c;
        const L = (rgb: number[]) => 255 * (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]);
        out = {
          rgb: c.rgb, w: c.w, h: c.h, x0: x0 / sx, y0: y0 / sy, sx, sy, paperL: L(c.e.paper), inkL: L(c.e.ink), paper: rgb255(c.e.paper),
          inkBox: [(c.e.inkBox[0] + x0) / sx, (c.e.inkBox[1] + y0) / sy, (c.e.inkBox[2] + x0) / sx, (c.e.inkBox[3] + y0) / sy],
          segs: c.e.segs.map(([a, b]) => [(a + x0) / sx, (b + x0) / sx] as [number, number]),
          kind: guessKind(c.e), strokeV: c.e.vStroke / sx,
        };
      }
    } catch { out = null; }
    this.glyphSrcCache.set(key, out);
    return out;
  }
  /** 另一行能借用的字形：字級、風格、粗細和這一行差不多才算；每個字的墨跡範圍 */
  private glyphLib(i: number, s: { line: Rect; text: string }, avoid: Rect[], f: { font: mupdf.Font; simple: boolean }, size: number, baseline: number, look: ScanLook): GlyphLib | null {
    const src = this.glyphSrc(i, s.line, avoid);
    if (!src) return null;
    const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
    const box = (ch: string) => { const g = gid(ch); return g > 0 ? this.glyphBox(f.font, g) : null; };
    const vis = [...s.text.trim()].filter(ch => !/\s/.test(ch) && !ZERO_WIDTH.test(ch));
    let gt = -Infinity, gb = Infinity;
    for (const ch of vis) { const b = box(ch); if (b) { gt = Math.max(gt, b[3]); gb = Math.min(gb, b[1]); } }
    if (!(gt > gb)) return null;
    const inkH = src.inkBox[3] - src.inkBox[1];
    const auto = inkH / (gt - gb);
    if (Math.abs(auto / size - 1) > 0.08) return null;
    if (src.kind !== look.kind) return null;
    const want = look.stroke.v / size, got = src.strokeV / auto;
    if (want > 0 && Math.abs(got / want - 1) > 0.25) return null;
    const match = matchInkDetail(src.segs, vis.map(ch => { const b = box(ch); return (b ? b[2] - b[0] : isCJK(ch) ? 0.9 : 0.5) * auto; }), auto);
    if (!match) return null;
    const chars = new Map<string, [number, number]>();
    vis.forEach((ch, v) => { if (!match.merged[v] && !chars.has(ch)) chars.set(ch, match.ink[v]); });
    return { line: s.line, y0: src.inkBox[1], y1: src.inkBox[3], dy: baseline - (src.inkBox[3] + gb * auto), chars };
  }

  /** 把用原圖字形畫的字貼到補丁上（補丁、遮罩都換成新的 PNG） */
  /** color：使用者改的字色；省略＝保留原圖字的顏色（照原像素貼） */
  private composeScan(i: number, look: ScanLook, glyphs: (ScanGlyph | null)[], color?: RGB): { patch: Uint8Array; mask: Uint8Array } {
    const decode = (png: Uint8Array, n: 1 | 3) => {
      const pix = new mupdf.Image(png).toPixmap();
      try {
        const w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride(), src = pix.getPixels();
        const comps = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
        const data = new Uint8Array(w * h * n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) data[(y * w + x) * n + c] = src[y * stride + x * comps + c];
        return { data, w, h };
      } finally { pix.destroy(); }
    };
    const P = decode(look.patch, 3), M = decode(look.mask, 1), O = decode(look.src!, 3);
    const w = P.w, h = P.h;
    const sx = w / (look.rect[2] - look.rect[0]), sy = h / (look.rect[3] - look.rect[1]);
    const mask = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) mask[k] = M.data[k] > 127 ? 1 : 0;
    const L = (rgb: number[]) => 255 * (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]);
    const ink = color ? rgb255(color) : null;
    const same = (a: Rect, b: Rect) => a.every((v, k) => Math.abs(v - b[k]) < 1e-6);
    for (const g of glyphs) {
      if (!g) continue;
      const src = same(g.line, look.line)
        ? { rgb: O.data, w: O.w, h: O.h, x0: look.rect[0], y0: look.rect[1], sx, sy, paperL: L(look.paper), inkL: L(look.ink), paper: rgb255(look.paper) }
        : this.glyphSrc(i, g.line, []);
      if (!src) continue;
      // 來源字的範圍（多留 1 像素的淡邊）；來源像素 → 補丁像素：平移 (dx, dy)
      const r: [number, number, number, number] = [Math.floor((g.x0 - src.x0) * src.sx) - 1, Math.floor((g.y0 - src.y0) * src.sy) - 1,
        Math.ceil((g.x1 - src.x0) * src.sx) + 1, Math.ceil((g.y1 - src.y0) * src.sy) + 1];
      const dx = Math.round((src.x0 + g.dx - look.rect[0]) * sx), dy = Math.round((src.y0 + g.dy - look.rect[1]) * sy);
      pasteGlyph(P.data, mask, w, h, src.rgb, src.w, src.h, r, dx, dy, src.paperL, src.inkL, ink, src.paper);
    }
    const toPng = (cs: mupdf.ColorSpace, data: Uint8Array, n: number) => {
      const out = new mupdf.Pixmap(cs, [0, 0, w, h], false);
      try {
        const px = out.getPixels(), stride = out.getStride();
        for (let y = 0; y < h; y++) px.set(data.subarray(y * w * n, (y + 1) * w * n), y * stride);
        return out.asPNG().slice();
      } finally { out.destroy(); }
    };
    return { patch: toPng(mupdf.ColorSpace.DeviceRGB, P.data, 3), mask: toPng(mupdf.ColorSpace.DeviceGray, mask.map(v => (v ? 255 : 0)), 1) };
  }

  /** 掃描頁改字：擦掉原字、寫上新字。replace：同一行之前改過的物件編號（換成新的內容，不疊上去） */
  applyScan(i: number, req: ScanEditRequest, replace?: number): { plan: ScanPlan; oid: number } {
    const plan = this.planScan(i, req);
    if (plan.unsupported) throw scriptError();
    if (!plan.source) throw new EngineError("no-font", `需要備援字型才能寫入這些字：${plan.missing.join("")}`, { font: "", missing: plan.missing.join("") });
    const bold = plan.bold;
    // 用原圖字形的字：貼到補丁上；文字只寫看不見的一層（搜尋、複製用）
    let patch = req.look.patch, mask = req.look.mask, drawn: boolean[] | undefined;
    if (plan.glyphs && plan.xs && req.look.src?.length) {
      ({ patch, mask } = this.composeScan(i, req.look, plan.glyphs, req.color));
      const N = [...req.text].filter(ch => !ZERO_WIDTH.test(ch));
      // 空白跟著前一個字（同一段，少切幾段）
      drawn = N.map((_, k) => !!plan.glyphs![k]);
      for (let k = 0; k < N.length; k++) if (/\s/.test(N[k])) drawn[k] = k > 0 ? drawn[k - 1] : N.some((c, j) => !/\s/.test(c) && drawn![j]);
    }
    const obj: NewObject = {
      kind: "scan", rect: req.look.rect, patch, mask, line: req.look.line, text: req.text,
      x: plan.x, baseline: plan.baseline, size: plan.size, color: req.color ?? req.look.ink,
      font: { name: plan.fontName!, kind: req.kind ?? req.look.kind, bold },
      ...(plan.tc !== undefined ? { tc: plan.tc } : {}), ...(plan.tz !== undefined ? { tz: plan.tz } : {}),
      lineHeight: req.lineHeight ?? plan.size * 1.25,
      ...(plan.xs ? { xs: plan.xs } : {}), ...(drawn ? { drawn } : {}),
    };
    if (replace !== undefined) {
      const { entry } = this.currentObject(replace);
      this.pushChange(entry.page, replace, obj);
      return { plan, oid: replace };
    }
    return { plan, oid: this.addObject(i, obj) };
  }
  /** 這一頁掃描改字的物件（目前的內容），介面用 line 對回 OCR 的那一行 */
  scanEdits(page: number): { oid: number; line: Rect; text: string; size: number; color: RGB }[] {
    const changed = this.effectiveObjects(this.pos);
    const out: { oid: number; line: Rect; text: string; size: number; color: RGB }[] = [];
    for (const [k, e] of this.log.slice(0, this.pos).entries()) {
      if (e.kind !== "add" || this.mapPage(e.page, k + 1, this.pos) !== page) continue;
      const o = changed.has(e.oid) ? changed.get(e.oid)! : e.obj;
      if (o?.kind === "scan") out.push({ oid: e.oid, line: o.line, text: o.text, size: o.size, color: o.color });
    }
    return out;
  }
  /** 掃描改字物件的文字（每行一組 Run） */
  private scanRuns(o: Extract<NewObject, { kind: "scan" }>): Run[][] {
    if (!o.text.trim()) return [];
    const f = this.scanFont(o.text, o.font.kind, o.font.bold, o.font.name);
    if (!f) throw new EngineError("no-font", "需要備援字型", { font: "", missing: o.text });
    const bolden = o.font.bold && f.weight < 600 ? 0.03 : undefined;
    let ref: mupdf.PDFObject | null = null;
    // 每個字放在指定的位置（xs）：TJ 的數字是「下一個字往回退多少」（千分之一字級，乘上水平比例）
    const k1000 = 1000 / (o.size * (o.tz && o.tz !== 1 ? o.tz : 1));
    const tjOf = (codes: string[], advs: number[], xs: number[], base = o.x) => {
      const parts: string[] = [];
      const lead = -(xs[0] - base) * k1000;
      if (Math.abs(lead) > 0.5) parts.push(lead.toFixed(1));
      codes.forEach((c, k) => {
        parts.push(`<${c}>`);
        if (k + 1 < codes.length) { const adj = advs[k] * 1000 - (xs[k + 1] - xs[k]) * k1000; if (Math.abs(adj) > 0.5) parts.push(adj.toFixed(1)); }
      });
      return parts.join(" ");
    };
    const lines = o.text.split("\n");
    const placed = (n: number) => (lines.length === 1 && o.xs?.length === n ? o.xs : undefined);
    /**
     * 用原圖字形畫好的字（drawn）只寫看不見的文字（3 Tr），其他字照常寫：連續同一種的字合成一段，
     * 每段從自己第一個字的位置開始（文字順序不變，複製、搜尋出來的字不會重複）
     */
    const split = (hex: string[], advs: number[], xs: number[], makeRef: () => mupdf.PDFObject): Run[] => {
      const drawn = o.drawn?.length === hex.length ? o.drawn : null;
      if (!drawn) return [{ makeRef, hex: hex.join(""), width: advs.reduce((w, a) => w + a * o.size, 0), bolden, tj: tjOf(hex, advs, xs) }];
      const out: Run[] = [];
      for (let a = 0; a < hex.length;) {
        let b = a + 1;
        while (b < hex.length && drawn[b] === drawn[a]) b++;
        const h = hex.slice(a, b), ad = advs.slice(a, b), x = xs.slice(a, b);
        out.push({ makeRef, hex: h.join(""), width: ad.reduce((w, v) => w + v * o.size, 0), tj: tjOf(h, ad, x, x[0]), x: x[0],
          ...(drawn[a] ? { hidden: true } : { bolden }) });
        a = b;
      }
      return out;
    };
    return lines.map(l => {
      if (!l) return [];
      if (f.simple) {
        const codes = [...l].map(ch => ch.charCodeAt(0));
        const advs = codes.map(c => f.font.advanceGlyph(f.font.encodeCharacter(c)));
        const hex = codes.map(c => c.toString(16).padStart(2, "0"));
        const xs = placed(codes.length);
        const makeRef = () => (ref ??= this.safeRef(d => d.addSimpleFont(f.font, "Latin")));
        if (xs) return split(hex, advs, xs, makeRef);
        return [{ makeRef, hex: hex.join(""), width: advs.reduce((w, a) => w + a * o.size, 0), bolden }];
      }
      const r = this.fullFontRun(f.font, l, o.size);
      const hex = r.hex.match(/.{4}/g) ?? [];
      const xs = placed(hex.length);
      const makeRef = () => (ref ??= r.makeRef());
      if (xs) return split(hex, hex.map(h => f.font.advanceGlyph(parseInt(h, 16))), xs, makeRef);
      return [{ ...r, makeRef, bolden }];
    });
  }

  // ---------------- 復原 / 重做 ----------------
  // 平常用 mupdf journal（只記錄變動的物件）。但「存檔」會改寫文件內部物件，之後 journal 會還原錯版本，
  // 所以另外保留「原始檔一份 ＋ 修改指令清單」：存過檔後要復原／重做，就重開原始檔、重放前 n 個修改。
  // 原始檔放在 WASM 裡、文件直接讀這一份（不另外留 JS 的副本；重開時也不必再複製一次）
  private original: mupdf.Buffer | null = null;
  private log: LogEntry[] = [];
  private oidSeq = 0;
  private pos = 0;
  private journalValid = true;
  private replaying = false;

  /** 每次修改成功後記下指令（重放時不記） */
  private record(line: boolean, page: number, id: number, req: EditRequest, orig?: { text: string; bbox: Rect }, para = false) {
    if (this.replaying) return;
    this.log = this.log.slice(0, this.pos);
    this.log.push({ kind: "edit", line, ...(para ? { para: true as const } : {}), page, id, req: structuredClone(req), orig });
    this.pos = this.log.length;
  }
  private recordObject(page: number, obj: NewObject): number {
    if (this.replaying) return -1;
    this.log = this.log.slice(0, this.pos);
    const oid = ++this.oidSeq;
    this.log.push({ kind: "add", obj: structuredClone(obj), page, oid });
    this.pos = this.log.length;
    return oid;
  }
  /** 前 n 筆修改之後，每個加入物件目前的樣子（被移動、縮放過的用最新的；刪除的是 null） */
  private effectiveObjects(n: number) {
    const changed = new Map<number, NewObject | null>();
    for (const e of this.log.slice(0, n)) if (e.kind === "change") changed.set(e.oid, e.obj);
    return changed;
  }
  /** 重放文字修改時找回「同一行」：加入的文字方塊被移動後，行的編號可能改變 */
  private replayTarget(op: Extract<LogEntry, { kind: "edit" }>): number {
    if (!op.orig) return op.id;
    const list = op.para ? this.getBlocks(op.page) : op.line ? this.getLines(op.page) : this.loadSpans(op.page).spans;
    const near = (a: Rect, b: Rect) => Math.abs(a[0] - b[0]) < 0.6 && Math.abs(a[1] - b[1]) < 0.6;
    const hit = list.find(l => l.text === op.orig!.text && near(l.bbox, op.orig!.bbox));
    return hit ? hit.id : op.id;
  }

  // ---------------- 加入的物件：列出、移動／縮放、刪除 ----------------
  /** 這一頁加入的物件（目前的位置），給介面畫可選取的框 */
  listObjects(page: number): { oid: number; kind: NewObject["kind"]; rect: Rect; multiply?: boolean }[] {
    const changed = this.effectiveObjects(this.pos);
    const out: { oid: number; kind: NewObject["kind"]; rect: Rect; multiply?: boolean }[] = [];
    for (const [k, e] of this.log.slice(0, this.pos).entries()) {
      if (e.kind !== "add" || this.mapPage(e.page, k + 1, this.pos) !== page) continue;
      const o = changed.has(e.oid) ? changed.get(e.oid)! : e.obj;
      if (!o || o.kind === "scan") continue; // 掃描頁改的字不能拖動（拖走會露出底下的原字），從那一行重新編輯
      const rect = this.objectRect(o, page);
      if (rect) out.push({ oid: e.oid, kind: o.kind, rect, multiply: "multiply" in o ? !!o.multiply : undefined });
    }
    return out;
  }
  private objectRect(o: NewObject, page = 0): Rect | null {
    if (o.kind === "image" || o.kind === "rect" || o.kind === "scan") return [...o.rect] as Rect;
    if (o.kind === "redact") {
      if (!o.rects.length) return null;
      return [Math.min(...o.rects.map(r => r[0])), Math.min(...o.rects.map(r => r[1])), Math.max(...o.rects.map(r => r[2])), Math.max(...o.rects.map(r => r[3]))];
    }
    if (o.kind === "shape") {
      const w = o.width / 2 + (o.shape === "arrow" ? arrowHead(o.width) * 0.5 : 0);
      return [Math.min(o.a[0], o.b[0]) - w, Math.min(o.a[1], o.b[1]) - w, Math.max(o.a[0], o.b[0]) + w, Math.max(o.a[1], o.b[1]) + w];
    }
    if (o.kind === "ink") {
      const pts = o.paths.flat();
      if (!pts.length) return null;
      const w = o.width / 2;
      return [Math.min(...pts.map(p => p[0])) - w, Math.min(...pts.map(p => p[1])) - w, Math.max(...pts.map(p => p[0])) + w, Math.max(...pts.map(p => p[1])) + w];
    }
    let size = { width: o.text.length * o.size * 0.6, height: o.size * 1.2 };
    try { size = this.measureTextBox(o.text, o.size, !!o.bold, o.lineHeight ?? 1.25, o.font, page); } catch { /* 字型還沒載入：估計 */ }
    return [o.x, o.y, o.x + size.width, o.y + size.height];
  }
  /** 把物件移到／縮放成新的範圍（畫面座標，同 listObjects） */
  private reshape(o: NewObject, from: Rect, to: Rect): NewObject {
    const sx = (to[2] - to[0]) / Math.max(0.01, from[2] - from[0]), sy = (to[3] - to[1]) / Math.max(0.01, from[3] - from[1]);
    const map = (p: [number, number]): [number, number] => [to[0] + (p[0] - from[0]) * sx, to[1] + (p[1] - from[1]) * sy];
    if (o.kind === "scan") return o;
    if (o.kind === "image" || o.kind === "rect") return { ...o, rect: to };
    if (o.kind === "redact") return { ...o, rects: o.rects.map(r => [...map([r[0], r[1]]), ...map([r[2], r[3]])] as Rect) };
    if (o.kind === "ink") return { ...o, paths: o.paths.map(p => p.map(map)) };
    if (o.kind === "shape") return { ...o, a: map(o.a), b: map(o.b) };
    // 文字：縮放＝字級等比例改變
    return { ...o, x: to[0], y: to[1], size: Math.max(4, Math.min(200, o.size * sy)) };
  }
  private currentObject(oid: number): { entry: Extract<LogEntry, { kind: "add" }>; obj: NewObject } {
    const entry = this.log.slice(0, this.pos).find((e): e is Extract<LogEntry, { kind: "add" }> => e.kind === "add" && e.oid === oid);
    const changed = this.effectiveObjects(this.pos);
    const obj = entry ? (changed.has(oid) ? changed.get(oid) : entry.obj) : null;
    if (!entry || !obj) throw new EngineError("no-span", "找不到這個物件");
    return { entry, obj };
  }
  // ---------------- 頁面管理 ----------------
  /** 旋轉、刪除、插入空白頁、搬移：記進修改清單後重開原始檔重放（頁碼會變，journal 不適用） */
  pageOp(op: PageOp) {
    const n = this.pageCount;
    if (op.type === "delete" && n <= 1) throw new EngineError("no-pages", "至少要保留一頁");
    const ok = (i: number, max: number) => Number.isInteger(i) && i >= 0 && i < max;
    if ((op.type === "rotate" || op.type === "delete") && !ok(op.page, n)) throw new EngineError("no-pages", "頁碼超出範圍");
    if (op.type === "insert" && !ok(op.at, n + 1)) throw new EngineError("no-pages", "頁碼超出範圍");
    if (op.type === "move" && (!ok(op.from, n) || !ok(op.to, n))) throw new EngineError("no-pages", "頁碼超出範圍");
    this.log = this.log.slice(0, this.pos);
    this.log.push({ kind: "page", op: structuredClone(op) });
    this.rebuild(this.log.length);
    this.dirty = true;
  }
  private applyPageOp(op: PageOp) {
    const doc = this.requireDoc();
    const n = doc.countPages();
    // journal 開著時，每個改動都要包在一個 operation 裡
    doc.beginOperation("page");
    try {
    if (op.type === "rotate") {
      const page = doc.loadPage(op.page) as mupdf.PDFPage;
      const cur = page.getObject().getInheritable("Rotate");
      const r = cur.isNumber() ? cur.asNumber() : 0;
      page.getObject().put("Rotate", (((r + op.deg) % 360) + 360) % 360);
    } else if (op.type === "delete") {
      doc.deletePage(op.page);
    } else if (op.type === "insert") {
      // 空白頁的大小同旁邊那一頁（前一頁；插在最前面時用第一頁）
      const ref = doc.loadPage(Math.max(0, Math.min(n - 1, op.at - 1))) as mupdf.PDFPage;
      const box = ref.getObject().getInheritable("MediaBox");
      const r: [number, number, number, number] = box.isArray() ? [0, 1, 2, 3].map(k => box.get(k).asNumber()) as [number, number, number, number] : [0, 0, 595, 842];
      doc.insertPage(op.at, doc.addPage(r, 0, doc.newDictionary(), ""));
    } else {
      const order = Array.from({ length: n }, (_, i) => i);
      const [m] = order.splice(op.from, 1);
      order.splice(op.to, 0, m);
      doc.rearrangePages(order);
    }
    doc.endOperation();
    } catch (err) { doc.abandonOperation(); throw err; }
    this.invalidate();
  }
  /** 修改清單第 from 筆之後的頁面管理，對某一頁的頁碼造成的變化（被刪除回傳 -1） */
  private mapPage(page: number, from: number, to: number): number {
    let p = page;
    for (const e of this.log.slice(from, to)) {
      if (e.kind !== "page" || p < 0) continue;
      const op = e.op;
      if (op.type === "delete") p = p === op.page ? -1 : p > op.page ? p - 1 : p;
      else if (op.type === "insert") p = p >= op.at ? p + 1 : p;
      else if (op.type === "move") {
        if (p === op.from) p = op.to;
        else if (op.from < op.to && p > op.from && p <= op.to) p--;
        else if (op.from > op.to && p >= op.to && p < op.from) p++;
      }
    }
    return p;
  }

  /** 移動／縮放：重開原始檔、照修改清單重放（物件用新的位置），所以「上一步」也能還原 */
  moveObject(oid: number, rect: Rect) {
    const { entry, obj } = this.currentObject(oid);
    const from = this.objectRect(obj, entry.page)!;
    this.pushChange(entry.page, oid, this.reshape(obj, from, rect));
  }
  deleteObject(oid: number) {
    const { entry } = this.currentObject(oid);
    this.pushChange(entry.page, oid, null);
  }
  private pushChange(page: number, oid: number, obj: NewObject | null) {
    this.log = this.log.slice(0, this.pos);
    this.log.push({ kind: "change", page, oid, obj: obj && structuredClone(obj) });
    this.rebuild(this.log.length);
    this.dirty = true;
  }
  /** 重開原始檔、重放前 n 個修改（之後 journal 又可以用） */
  private rebuild(n: number) {
    this.doc?.destroy();
    this.doc = mupdf.Document.openDocument(this.original!, "application/pdf").asPDF()!;
    // 和 open() 一樣補上缺的頁：重開原檔時漏掉的話，存檔會把缺頁寫成 null（cycle in page tree）
    fillMissingPages(this.doc);
    this.doc.enableJournal();
    this.invalidate();
    this.replaying = true;
    try {
      const changed = this.effectiveObjects(n);
      for (const op of this.log.slice(0, n)) {
        if (op.kind === "change") continue;
        if (op.kind === "page") { this.applyPageOp(op.op); continue; }
        if (op.kind === "add") {
          const o = changed.has(op.oid) ? changed.get(op.oid) : op.obj;
          if (o) this.addObject(op.page, o);
        } else if (op.para) this.applyBlockEdit(op.page, this.replayTarget(op), op.req);
        else if (op.line) this.applyLineEdit(op.page, this.replayTarget(op), op.req);
        else this.applyEdit(op.page, this.replayTarget(op), op.req);
      }
    } finally {
      this.replaying = false;
    }
    this.pos = n;
    // journal 只有在「每筆修改都對應一個 journal 操作」時才可靠（有移動／刪除物件就不是）
    this.journalValid = !this.log.slice(0, n).some(e => e.kind === "change" || e.kind === "page" || (e.kind === "add" && this.effectiveObjects(n).get(e.oid) === null));
  }
  /** 目前生效的頁面管理次數（旋轉、刪除、插入、搬移）：介面用來判斷之前辨識的文字位置還能不能用 */
  get pageOpCount() { return this.log.slice(0, this.pos).filter(e => e.kind === "page").length; }
  get canUndo() { return this.pos > 0; }
  /** 目前的修改清單裡有移動／刪除物件時，journal 和清單對不上，一律重放 */
  get canRedo() { return this.pos < this.log.length; }
  undo() {
    if (!this.canUndo) return;
    if (this.journalValid && this.requireDoc().canUndo()) { this.requireDoc().undo(); this.pos--; }
    else this.rebuild(this.pos - 1);
    this.invalidate();
    this.dirty = true;
  }
  redo() {
    if (!this.canRedo) return;
    if (this.journalValid && this.requireDoc().canRedo()) { this.requireDoc().redo(); this.pos++; }
    else this.rebuild(this.pos + 1);
    this.invalidate();
    this.dirty = true;
  }

  // ---------------- 存檔 ----------------
  /** 輸出最終 PDF：在另外開的副本上做字型子集化與清理 */
  /**
   * layers：在存出來的檔案加上看不見的文字層（這次辨識過、沒改的行），整份都能搜尋、複製；
   * 只加在存出來的副本上，編輯中的文件不變
   */
  save(layers: { page: number; lines: LinesLayer }[] = []): Uint8Array {
    // 存目前的文件會改寫它的內部物件（journal 之後不可靠），重活在副本上做。
    // 大檔時記憶體很吃緊：副本直接讀 WASM 裡的緩衝區、不另外複製，用完立刻釋放。
    const doc = this.requireDoc();
    this.journalValid = false;
    // 損壞的檔案裡可能有沒被引用、內容又壞掉的物件（例如字典的鍵不是名稱），照原樣寫出會失敗；
    // 改用 garbage=1 先丟掉沒用到的物件（反正最後輸出也會清掉），使用者改好的內容才存得下來
    let raw: mupdf.Buffer;
    try { raw = doc.saveToBuffer(""); } catch { raw = doc.saveToBuffer("garbage=1"); }
    let copy: mupdf.PDFDocument | null = null;
    let outBuf: mupdf.Buffer | null = null;
    try {
      copy = mupdf.Document.openDocument(raw, "application/pdf").asPDF()!;
      for (const l of layers) if (l.page >= 0 && l.page < copy.countPages()) addLinesLayer(copy, l.page, l.lines);
      copy.subsetFonts();
      outBuf = copy.saveToBuffer("garbage=4,compress=yes");
      const out = outBuf.asUint8Array().slice(); // 從 WASM 記憶體複製出來（之後要傳給主執行緒）
      this.dirty = false;
      return out;
    } finally {
      outBuf?.destroy();
      copy?.destroy();
      raw.destroy();
    }
  }
}

export { isCJK };

/** 箭頭頭部的長度（隨線寬變大） */
function arrowHead(width: number): number { return Math.max(8, width * 4); }

/** 形狀的 PDF 繪圖指令（頁面座標，外層已經 cm 過）。直線、方框、橢圓用描邊；箭頭的頭是實心三角形 */
export function shapeOps(o: { shape: ShapeKind; a: [number, number]; b: [number, number]; width: number }, f: (v: number) => string): string {
  const [ax, ay] = o.a, [bx, by] = o.b;
  if (o.shape === "rect") {
    const x0 = Math.min(ax, bx), y0 = Math.min(ay, by);
    return `0 J ${f(x0)} ${f(y0)} ${f(Math.abs(bx - ax))} ${f(Math.abs(by - ay))} re S`;
  }
  if (o.shape === "ellipse") {
    const cx = (ax + bx) / 2, cy = (ay + by) / 2, rx = Math.abs(bx - ax) / 2, ry = Math.abs(by - ay) / 2, k = 0.5522847498;
    const p = (x: number, y: number) => `${f(x)} ${f(y)}`;
    return `${p(cx + rx, cy)} m ` +
      `${p(cx + rx, cy + ry * k)} ${p(cx + rx * k, cy + ry)} ${p(cx, cy + ry)} c ` +
      `${p(cx - rx * k, cy + ry)} ${p(cx - rx, cy + ry * k)} ${p(cx - rx, cy)} c ` +
      `${p(cx - rx, cy - ry * k)} ${p(cx - rx * k, cy - ry)} ${p(cx, cy - ry)} c ` +
      `${p(cx + rx * k, cy - ry)} ${p(cx + rx, cy - ry * k)} ${p(cx + rx, cy)} c h S`;
  }
  if (o.shape === "line") return `1 J ${f(ax)} ${f(ay)} m ${f(bx)} ${f(by)} l S`;
  // 箭頭：線畫到頭部的底，頭部是實心三角形（線的圓頭才不會從尖端凸出來）
  const len = Math.hypot(bx - ax, by - ay) || 0.01;
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const hl = Math.min(arrowHead(o.width), len), hw = hl * 0.45;
  const baseX = bx - ux * hl, baseY = by - uy * hl;
  const l = [baseX - uy * hw, baseY + ux * hw], r = [baseX + uy * hw, baseY - ux * hw];
  return `1 J ${f(ax)} ${f(ay)} m ${f(baseX + ux * 0.5)} ${f(baseY + uy * 0.5)} l S
${f(bx)} ${f(by)} m ${f(l[0])} ${f(l[1])} l ${f(r[0])} ${f(r[1])} l h f`;
}
