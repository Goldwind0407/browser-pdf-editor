/** 引擎對外與內部共用的型別、錯誤與常數 */
import * as mupdf from "mupdf";
import type { FontKind } from "../fontname";
import type { HanRegion } from "../script-hint";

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

/** group：同一個動作拆成好幾筆（全部取代）時共用的編號，上一步／下一步一次處理整組 */
export type LogEntry = (
  | { kind: "edit"; line: boolean; para?: true; page: number; id: number; req: EditRequest; orig?: { text: string; bbox: Rect } }
  | { kind: "add"; obj: NewObject; page: number; oid: number }
  | { kind: "change"; page: number; oid: number; obj: NewObject | null }
  | { kind: "page"; op: PageOp }
) & { group?: number };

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
  /** 底色是使用者自己選的（不是自動偵測的）：一定照這個顏色補，不因為範圍裡顏色雜（旁邊有線條、彩色字）就當成原本的底色而略過 */
  bgChosen?: boolean;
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
export const DESCENT = 0.25;

export type FontSource = "original" | "registered" | "standard" | "fallback";
export interface EditPlan {
  source: FontSource | null;
  exact: boolean;
  /** 需要複雜排版的文字（阿拉伯文、印度系文字、泰文…）：目前不支援修改 */
  unsupported?: "script";
  /** 原字型：有些字取自同一份文件其他頁的同名子集 */
  fromOtherSubset?: boolean;
  /** fromOtherSubset 時：那一份是這次開檔後補字寫進去的（替代字型的名稱；使用者或字型目錄提供的是空字串） */
  added?: string;
  /** source 為 fallback 時用的備援字型名稱 */
  fallbackName?: string;
  /** 改的是符號（根號等）區塊：新打的字改用這一頁附近一般文字的字型（這裡是它的名稱） */
  nearby?: string;
  /** 替代字型沒有夠粗的字重，用仿粗體（描邊）補粗細 */
  fauxBold?: true;
  /** 只有原字型缺的那幾個字用備援字型，其他字仍是原字型 */
  mixed?: true;
  /** 整行大致是原字型、但有幾個字之前已經用替代字型寫過，這次照舊：哪幾個字、那個字型的名稱（見 kept-chars.ts） */
  kept?: { chars: string; name: string };
  /** 這段的字型是之前用網站的替代字型（思源黑體…）寫進去的：存檔重開後成了「原字型」（或又登記了同名的完整字型），介面仍要說是補的字 */
  ours?: true;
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
export interface ScanPos { xs: number[]; P: number[]; ink: ([number, number] | undefined)[]; keep: (number | null)[]; O: string[]; N: string[];
  /** 原字和旁邊的字黏在一起（墨跡是切開來的）：留在原位可以，拿去別處畫會帶到旁邊的字 */
  merged: boolean[] }
/** 一行能借用的字形：每個字的墨跡左右緣；dy＝那一行基線到這一行基線 */
export interface GlyphLib { line: Rect; y0: number; y1: number; dy: number; chars: Map<string, [number, number]> }

/** 一行原圖（RGB）：x0、y0＝左上角的頁面座標，sx、sy＝橫、直每 pt 幾個像素 */
export interface GlyphSrc {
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


/** 頁面上一個 PDF 字型物件的資訊 */
export interface PdfFontInfo {
  ref: mupdf.PDFObject;
  baseFont: string;
  /** 嵌入字型檔內部的真實名稱 */
  realName?: string;
  /** 嵌入字型檔的 PostScript 名稱：MuPDF 讀出的文字用這個名稱，可能和 baseFont 不同（見 matchPdfFont） */
  psName?: string;
  embedded: boolean;
  type0: boolean;
  /** Type3 字型：字形畫在 PDF 裡，沒有字型檔可以檢查筆畫 */
  type3?: boolean;
  toUnicode: Map<string, string>;
  /** 同一個字的其他字碼（只有不只一個字碼的字才有） */
  otherCodes?: Map<string, string[]>;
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

export interface RegisteredFont { font: mupdf.Font; exactFor: string | null; exact: boolean }

/** 一段用同一個字型寫的文字（一句話可能由好幾段組成） */
/** 字怎麼畫（一般填色的不記）：1 描邊、2 填色＋描邊、3 看不見；width：描邊的寬度（pt）（見 text-paint.ts） */
export interface TextPaint { mode: 1 | 2 | 3; width: number; color: RGB }
export interface Run {
  /** 搬動的文字：照原本的畫法寫 */
  paint?: TextPaint;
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
  /** 用同一套字型、同樣大小寫一個空白（字型沒有空白字就是 null）；段落換行處的空白用（korean-wrap.ts） */
  space?: () => Run | null;
}

/** 帶樣式的一段（整行編輯時每段可有不同字級、顏色）；pre：寫這段之前多空的距離（pt，段落左右對齊的字間距） */
export interface StyledRun extends Run { size: number; color: RGB; pre?: number; /** 斜著寫（原字是斜著畫的仿斜體）：傾斜比例 */ slant?: number }
/** 往下推時要搬的一條路徑（線條、框線、色塊） */
/** 圖形要一起寫回去的裁切（頁面座標）：rect＝矩形裁切的交集；shapes＝其他形狀（m／l／c／h 指令） */
export interface PathClip { rect?: Rect; shapes: { ops: string; evenOdd: boolean }[] }
export interface MovedPath {
  fill: boolean; ops: string; ctm: mupdf.Matrix; evenOdd: boolean; color: number[];
  width: number; cap: number; join: number; miter: number; dashes: number[]; phase: number;
  /** 往下推時這條路徑的位移（省略＝整體位移） */
  dy?: number;
  /** 看得到的範圍（頁面座標，已經扣掉裁切；擷取色塊時記下，用來判斷是不是整片的底） */
  box?: Rect;
  /** 畫的時候有裁切（見 clip-stack.ts）：畫回去、搬動時照樣裁切 */
  clip?: PathClip;
}
/** 要搬動的圖片。clip＝原本的裁切（Word、PowerPoint、Canva 裁切過的圖片），搬過去照樣裁切 */
export interface MovedImage { image: mupdf.Image; ctm: mupdf.Matrix; dy?: number; clip?: PathClip }
/** 預覽修改的結果：一塊範圍的圖（rect 是頁面座標）＋每一行實際寫出的寬度（pt） */
export interface EditPreview { rect: Rect; width: number; height: number; data: Uint8ClampedArray; widths: number[] }
/** 往下推的預覽：這次修改多了幾行、下方內容要往下移多少 pt（0 = 下方有空位，不用推） */
export interface PushPreview { added: number; by: number }
/** 預覽寫完、畫好圖之後，用這個中斷並還原整個操作 */
export class PreviewDone {}
/** 同一行往右推：要搬的東西（全部右移 dx）＋每個東西原本的範圍（塗除用） */
/** 搬動的一段文字。dir：斜放、旋轉的才有（見 movedDir） */
export interface MovedText { origin: [number, number]; runs: StyledRun[]; dir?: [number, number]; dy?: number }
export interface MovedRight {
  dx: number; boxes: Rect[];
  texts: MovedText[];
  paths: MovedPath[];
  images: MovedImage[];
}

/** 文件裡某個字型子集：PDF 字型物件＋MuPDF 載入的字型 */
export interface SubsetCandidate { info: PdfFontInfo; font: mupdf.Font }
