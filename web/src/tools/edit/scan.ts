/** 編輯器：掃描頁（辨識圖片裡的字、改掃描頁的字） */
import { EngineCallError } from "../../core/client";
import type { Rect, ScanEditRequest, ScanLook, Span } from "../../core/engine";
import { type FontKind, fontKindOf, weightFromName } from "../../core/fontname";
import type { TextLine } from "../../core/ocr";
import { type PaddleClient, type PaddleModel, PADDLE_MB, paddleModelFor, startPaddle } from "../../core/paddle-client";
import type { Turn } from "../../core/paddle-ocr";
import { type HanRegion, hanRegionOf } from "../../core/script-hint";
import { mostlyNoise, type OcrBlocks, type OcrImage, tessLines, tidyOcrText } from "../../core/tess-lines";
import { grayImage, recognizeTurned, TESS_LOW } from "../../core/tess-orient";
import { HAN_FALLBACK } from "../../i18n/ui";
import { mode } from "./annot";
import { loadPage } from "./file";
import { ensureFallbackFont, fallbackDone, fallbackSpec, type FallbackWant, localFontApi, type LocalFontData } from "./fonts";
import { closeInline, offerFit, panelInUse, select, styleInline } from "./inline";
import { planSeq, updatePlan } from "./panel";
import { doPageOp } from "./side";
import { engine, S } from "./state";
import { $, errText, FONT_BASE, fromHex, h, locale, paren, round1, showPushToggleFor, status, t, withBusy } from "./ui";

// ---------------- 掃描頁：辨識出來的每一行 ----------------
/** OCR 辨識出的一行（或已 OCR 檔案文字層的一行）：text 是辨識結果，current 是目前頁面上的內容（改過就是新字） */
interface ScanLine {
  bbox: Rect; text: string; current: string;
  /** 量過的樣子（含擦字補丁）：第一次選到這一行時量，之後重改同一行都用它（原圖已經被蓋掉了） */
  look?: ScanLook;
  /** 這一行改過的物件編號（再改就換掉它） */
  oid?: number;
  /** look 是在這一行還沒改過時量的（量的是原圖）：再改時可以換掉上一次的物件；否則只能疊上去 */
  lookBase?: boolean;
  /** 規劃後的字級、起點、風格（給編輯框對齊） */
  size?: number; origin?: [number, number]; kind?: FontKind; bold?: boolean;
  /** 編輯框用的字型（和寫進 PDF 的備援字型同一個檔，載入成網頁字型） */
  css?: string;
}
type ScanSpan = Span & { scan: ScanLine };
export const isScan = (s: Span | null | undefined): s is ScanSpan => !!s && "scan" in s;
const SCAN_ID = 100000;
/** 每一頁辨識出的行；ops 是辨識當時的頁面管理次數（之後旋轉、搬移過就作廢重來） */
/** lang：辨識時選的語言（只有漢字的行用它決定字形地區） */
/** low：辨識得不好（可能選錯語言），右側留著語言選單和「重新辨識」；mixed：混合頁（只留圖片裡的行） */
export const scanPages = new Map<number, { ops: number; lines: ScanLine[]; lang?: string; low?: boolean; mixed?: boolean }>();
/** 辨識時自動轉正過的頁（這份檔案）：使用者復原後不要再自動辨識、又轉回去 */
export const autoTurned = new Set<number>();

/** 圖片至少佔頁面這個比例才提供辨識圖片裡的字（小圖示、商標不算） */
const MIXED_MIN_AREA = 0.2;

// ---------------- 掃描頁 ----------------
export const overlapRatio = (a: Rect, b: Rect) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), hh = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || hh <= 0) return 0;
  return (w * hh) / Math.max(1e-6, Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])));
};
/**
 * 掃描頁（沒有看得見的文字：只有 OCR 的隱形文字層，或掃描改字寫上的字）改用辨識出的行，一行一個可以點的框。
 * 還沒辨識 → scanPending（右側顯示「辨識這一頁的文字」）。
 */
export async function scanAware(raw: Span[]): Promise<Span[]> {
  S.scanPending = false; S.scanMixed = false;
  const st = await engine.state();
  let entry = scanPages.get(S.pageIndex);
  if (entry && entry.ops !== st.pageOps) { scanPages.delete(S.pageIndex); entry = undefined; }
  const edits = await engine.scanEdits(S.pageIndex);
  const layer = raw.filter(sp => /GlyphLess/i.test(sp.baseFont));
  const visible = raw.filter(sp => !/GlyphLess/i.test(sp.baseFont) && !edits.some(e => overlapRatio(sp.bbox, e.line) > 0.5));
  if (visible.length) {
    // 有看得見的文字：照常編輯（改過的圖片裡的字除外，它們是下面的辨識行）
    const own = raw.filter(sp => !/GlyphLess/i.test(sp.baseFont) && !edits.some(e => overlapRatio(sp.bbox, e.line) > 0.5));
    if (!entry && !edits.length && !layer.length) {
      // 頁上有大張圖片：提供辨識圖片裡的字
      const imgs = await engine.imageBoxes(S.pageIndex);
      const area = imgs.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
      if (area >= S.pageW * S.pageH * MIXED_MIN_AREA) { S.scanPending = true; S.scanMixed = true; }
      return own;
    }
    if (!entry && layer.length) {
      // 看不見的文字層（之前存檔時加的圖片裡的字）：直接當成辨識過的行；和看得見的字重疊的不算（那些本來就能改）
      const lines = (await engine.getLines(S.pageIndex)).filter(l => /GlyphLess/i.test(l.baseFont) && l.text.trim()
        && !own.some(sp => overlapRatio(l.bbox, sp.bbox) > 0.3));
      entry = { ops: st.pageOps, lines: lines.map(l => ({ bbox: l.bbox, text: l.text.trim(), current: l.text.trim() })) };
    }
    entry ??= { ops: st.pageOps, lines: [] };
    scanPages.set(S.pageIndex, entry);
    return [...own, ...reconcileScan(entry, edits)];
  }
  if (!entry && (layer.length || edits.length)) {
    // 已經 OCR 過的檔案：直接用看不見的文字層，一行一個（不合成段落）
    const lines = layer.length ? (await engine.getLines(S.pageIndex)).filter(l => /GlyphLess/i.test(l.baseFont) && l.text.trim()) : [];
    entry = { ops: st.pageOps, lines: lines.map(l => ({ bbox: l.bbox, text: l.text.trim(), current: l.text.trim() })) };
    scanPages.set(S.pageIndex, entry);
  }
  if (!entry) {
    // 沒有文字、也沒有大張圖片（例如插入的空白頁）：不是掃描頁，不必辨識
    const imgs = await engine.imageBoxes(S.pageIndex);
    const area = imgs.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
    if (area >= S.pageW * S.pageH * MIXED_MIN_AREA) S.scanPending = true;
    return [];
  }
  return reconcileScan(entry, edits);
}
/** 對回改過的行（上一步、下一步之後也對得上）；對不到的（頁面管理後重建的）當成新的一行 */
function reconcileScan(entry: { lines: ScanLine[] }, edits: { oid: number; line: Rect; text: string }[]): ScanSpan[] {
  for (const e of edits) if (!entry.lines.some(l => overlapRatio(l.bbox, e.line) > 0.5)) entry.lines.push({ bbox: e.line, text: e.text, current: e.text });
  for (const l of entry.lines) {
    const e = edits.find(x => overlapRatio(l.bbox, x.line) > 0.5);
    l.oid = e?.oid; l.current = e ? e.text : l.text;
  }
  return entry.lines.map((l, k) => scanSpan(l, k));
}
function scanSpan(l: ScanLine, k: number): ScanSpan {
  const hh = Math.max(1, l.bbox[3] - l.bbox[1]);
  return {
    id: SCAN_ID + k, text: l.current, bbox: l.bbox, fontName: "", baseFont: "", size: l.size ?? hh * 0.95, color: l.look?.ink ?? [0, 0, 0],
    origin: l.origin ?? [l.bbox[0], l.bbox[3] - hh * 0.12], dir: [1, 0], bold: !!l.bold, italic: false, kind: l.kind, scan: l,
  };
}
export function updateScanBox() {
  // 辨識過但認不好：提示說「改選辨識語言再試一次」，選單和按鈕就要還在（之前辨識完整塊收起來，照提示做不到）
  const redo = !S.scanPending && !!scanPages.get(S.pageIndex)?.low;
  const show = (S.scanPending || redo) && mode === "edit" && !S.selected;
  $("#scanBox").hidden = !show;
  $("#scanPrompt").textContent = redo ? t.scanRedoPrompt : S.scanMixed ? t.scanMixedPrompt : t.scanPrompt;
  $("#scanRun").textContent = redo ? t.scanRedo : S.scanMixed ? t.scanMixedRun : t.scanRun;
  if (show && !S.scanMixed && !redo) $("#editHint").hidden = true;
}
// ----- 開檔後問一次：圖片裡的字要不要也能改（掃描檔、Canva 匯出的檔案）-----

/**
 * 第一次要下載多少 MB；已經載入過就不提。
 * Tesseract（PaddleOCR 不認得的語言組合）的語言資料（MB，壓縮後，public/ocr/lang-best）；核心（.wasm.js 4.5 MB）傳輸時會再壓縮，實際約 3 MB
 */
const TESS_LANG_MB: Record<string, number> = { chi_sim: 11.4, chi_tra: 11.4, deu: 7.3, eng: 12.2, fra: 3.2, jpn: 12.4, kor: 11, por: 6.6, spa: 11.4 };
function scanAskMb(): number | null {
  const codes = $<HTMLSelectElement>("#scanLang").value.split("+");
  // PaddleOCR：偵測模型 8 MB＋辨識模型（多語 18、韓文 8）＋onnxruntime 的 wasm（壓縮傳輸約 4 MB），和 OCR 工具頁一致
  const model = paddleModelFor(codes);
  if (model) return paddles.has(model) ? null : PADDLE_MB[model];
  if (ocrWorker) return null;
  return Math.max(1, Math.round(3 + codes.reduce((n, l) => n + (TESS_LANG_MB[l] ?? 10), 0)));
}
export function showScanAsk() {
  if (document.getElementById("scanAsk")) return;
  const bar = h("div", { id: "scanAsk", class: "lang-suggest scan-ask", role: "alertdialog" });
  const yes = h("button", { type: "button", class: "btn small primary", id: "scanAskYes" }, t.scanAskYes);
  const no = h("button", { type: "button", class: "btn small", id: "scanAskNo" }, t.scanAskNo);
  yes.addEventListener("click", () => {
    bar.remove(); S.scanAsked = true; S.scanAuto = S.scanAutoMixed = true;
    if (S.scanPending && mode === "edit") void recognizePage();
  });
  no.addEventListener("click", () => { bar.remove(); S.scanAsked = true; });
  bar.append(h("span", {}, t.scanAsk(scanAskMb())), yes, no);
  document.body.append(bar);
}
export const hideScanAsk = () => document.getElementById("scanAsk")?.remove();
/** 量這一行的樣子（擦字補丁、紙色、字色、風格）；第一次選到時量 */
export async function ensureLook(s: ScanSpan) {
  const l = s.scan;
  if (l.look) return;
  const others = S.spans.filter(x => x !== s).map(x => x.bbox);
  try {
    l.look = await engine.scanLook(S.pageIndex, l.bbox, others);
    l.lookBase = l.oid === undefined;
  } catch (err) { status(errText(err), "error"); }
}
/** tesseract 的結果 → 每一行（頁面座標）；同一行裡空很大的地方拆開、韓文拆開的詞接回去（core/tess-lines.ts） */
function ocrLines(data: OcrBlocks, scale: number, gray?: OcrImage): ScanLine[] {
  const out: ScanLine[] = [];
  for (const l of tessLines(data, gray)) {
    const bb: Rect = [l.box[0] / scale, l.box[1] / scale, l.box[2] / scale, l.box[3] / scale];
    if (bb[3] - bb[1] < 3 || bb[2] - bb[0] < 2) continue;
    out.push({ bbox: bb, text: l.text, current: l.text });
  }
  return out;
}
export let scanRunning = false;
type OcrWorker = { setParameters(p: Record<string, string>): Promise<unknown>; recognize(img: Blob, o: object, out: object): Promise<{ data: OcrBlocks & { text: string; confidence: number } }>; terminate(): Promise<unknown> };
let ocrWorker: { langs: string; job: Promise<OcrWorker> } | null = null;
/**
 * 辨識引擎（同一種語言重複用；語言資料由本站提供，不連外部）。只有韓文混中文或日文走這裡（其他都用 PaddleOCR），
 * 用精準模型（tessdata_best）：快速模型對照片、收據只認得出數字（實測韓文收據 6 行 vs 29 行）。
 * 精準模型是浮點數模型，要用一般完整版核心（精簡版、SIMD 版缺 DotProductSSE 會中止）
 */
function getOcrWorker(langs: string): Promise<OcrWorker> {
  if (ocrWorker?.langs === langs) return ocrWorker.job;
  if (ocrWorker) { const old = ocrWorker.job; ocrWorker = null; old.then(w => w.terminate()).catch(() => {}); }
  const job = (async () => {
    const { createWorker, OEM } = await import("tesseract.js");
    return (await createWorker(langs.split("+"), OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js", corePath: "/ocr/core/tesseract-core.wasm.js", langPath: "/ocr/lang-best", gzip: true, cacheMethod: "none", workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => { if (m.status === "recognizing text") status(t.scanProgress(Math.round(m.progress * 100))); },
    })) as unknown as OcrWorker;
  })();
  ocrWorker = { langs, job };
  job.catch(() => { if (ocrWorker?.job === job) ocrWorker = null; });
  return job;
}
/**
 * PaddleOCR：中英日與歐洲語言用 PP-OCRv6 多語模型（實測比 tesseract 準很多，表格每一格各自一行）；
 * 韓文（可加英文）用 PP-OCRv5 韓文模型（實測韓文收據照片認對 99–100%，tesseract 約 60–80%）；
 * 韓文混中文或日文兩個模型都不認得全部的字，照舊用 tesseract。每個模型各一個背景執行緒
 */
const paddles = new Map<PaddleModel, PaddleClient>();
/** PaddleOCR 的結果（像素座標）→ 每一行（頁面座標） */
function paddleLines(lines: TextLine[], scale: number): ScanLine[] {
  const out: ScanLine[] = [];
  for (const l of lines) {
    const text = tidyOcrText(l.text.trim());
    const bb: Rect = [l.box[0] / scale, l.box[1] / scale, l.box[2] / scale, l.box[3] / scale];
    if (!text || bb[3] - bb[1] < 3 || bb[2] - bb[0] < 2) continue;
    out.push({ bbox: bb, text, current: text });
  }
  return out;
}
/** 辨識目前這一頁的文字 */
export async function recognizePage() {
  if (scanRunning) return;
  scanRunning = true;
  hideScanAsk(); S.scanAsked = true;
  const page = S.pageIndex;
  const langs = $<HTMLSelectElement>("#scanLang").value;
  // 重新辨識混合頁時 S.scanMixed 已經是 false（這一頁有辨識結果了），從上次的結果記得
  const wasMixed = S.scanMixed || !!scanPages.get(page)?.mixed;
  try {
    let lines: ScanLine[] = [];
    // 頁面倒著或橫躺：辨識時轉過來了（lines 是轉正後的座標），之後把這一頁也轉正
    let turn: Turn = 0;
    let low = false;
    await withBusy(t.scanLoading, async () => {
      // 300 dpi（大頁面降低，長邊最多約 3500 像素，免得手機記憶體不夠）
      const dpi = Math.min(300, Math.floor(3500 / Math.max(S.pageW, S.pageH) * 72));
      const scale = dpi / 72;
      const codes = langs.split("+");
      const model = paddleModelFor(codes);
      if (model) {
        // 第一次下載後靠瀏覽器快取；載入失敗（斷線）就停掉，下次重來
        let paddle = paddles.get(model);
        if (!paddle) { paddle = startPaddle(model); paddles.set(model, paddle); }
        try { await paddle.init(); } catch (err) { paddle.stop(); paddles.delete(model); throw err; }
        const img = await engine.renderRGB(page, scale);
        status(t.scanProgress(0));
        // 選了繁體中文或日文、沒選簡體：只在簡體出現的字（题、东）改回繁體／日文寫法
        const traditional = codes.some(l => l === "chi_tra" || l === "jpn") && !codes.includes("chi_sim");
        const found = await paddle.recognize({ data: img.data, width: img.width, height: img.height, channels: 3 },
          p => status(t.scanProgress(Math.round(p * 100))), { traditional });
        turn = found.turn;
        low = found.quality < 0.8;
        lines = paddleLines(found.lines, scale);
        return;
      }
      const worker = await getOcrWorker(langs);
      const png = await engine.renderPNG(page, scale);
      // 版面分析兩種都試，取認到比較多（信心 × 字數）的：
      // 單欄模式（PSM 4）：自動版面分析常把表格格子、框起來的字當成圖片漏掉；並排的格子之後依間距拆開
      // 單一區塊（PSM 6，OCR 工具用的 tesseract.js 預設）：照片、收據這類版面單欄模式（和自動 PSM 3）只切得出幾行
      // （實測韓文收據 6 行 vs 28 行）
      const score = (d: { text: string; confidence: number }) => d.text.replace(/\s/g, "").length * d.confidence;
      const both = async (img: Uint8Array) => {
        const blob = new Blob([img as Uint8Array<ArrayBuffer>], { type: "image/png" });
        await worker.setParameters({ user_defined_dpi: String(dpi), tessedit_pageseg_mode: "4" });
        const a = await worker.recognize(blob, {}, { blocks: true, text: true });
        await worker.setParameters({ tessedit_pageseg_mode: "6" });
        const b = await worker.recognize(blob, {}, { blocks: true, text: true });
        return score(b.data) > score(a.data) ? b : a;
      };
      status(t.scanProgress(0));
      const found = await recognizeTurned(png, both);
      turn = found.turn;
      low = found.result.data.confidence < TESS_LOW && !!found.result.data.text.trim();
      // 韓文：照圖上真正的空白把拆開的詞接回去
      lines = ocrLines(found.result.data, scale, /[가-힯]/.test(found.result.data.text) ? await grayImage(found.png) : undefined);
    });
    if (turn) {
      // 轉正這一頁（可以復原），辨識結果的座標就是轉正後的方向
      autoTurned.add(page);
      await doPageOp({ type: "rotate", page, deg: turn }, S.pageIndex);
    }
    // 有文字的頁（混合頁）：只留圖片裡的行；和看得見的文字重疊的是原本就能改的字，不要重複
    const mixed = wasMixed && page === S.pageIndex;
    if (mixed) {
      const imgs = await engine.imageBoxes(page);
      const texts = S.spans.filter(s => !isScan(s)).map(s => s.bbox);
      const inside = (b: Rect, r: Rect) => { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; return cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3]; };
      lines = lines.filter(l => imgs.some(r => inside(l.bbox, r)) && !texts.some(b => overlapRatio(l.bbox, b) > 0.3));
    }
    // 平均信心還可以、但一大堆只有一兩個符號的行（照片背景被認成字）：一樣提醒不準
    if (!low && mostlyNoise(lines)) low = true;
    const st = await engine.state();
    scanPages.set(page, { ops: st.pageOps, lines, lang: langs, low: low || !lines.length, mixed: wasMixed });
    // 使用者要改圖片裡的字：這份檔案其他有圖片字的頁（掃描頁、混合頁）換過去時都自動辨識
    S.scanAuto = S.scanAutoMixed = true;
    if (page === S.pageIndex) await loadPage();
    const note = [lines.length ? t.scanDone(lines.length) : t.scanNone];
    if (turn && lines.length) note.unshift(t.scanTurned);
    // 認不好常常是選錯語言（介面是繁中、頁面是韓文）：提醒可以換辨識語言
    if (low && lines.length) note.push(t.scanLow, t.scanLowLang);
    status(note.join(/^(zh|ja)/.test(locale) ? "" : " "), !lines.length ? "error" : low ? "info" : "ok");
  } catch {
    status(t.scanFailed, "error");
  } finally { scanRunning = false; }
}
export const SCAN_CSS: Record<FontKind, string> = {
  sans: `"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", "Noto Sans CJK TC", Arial, sans-serif`,
  serif: `"Noto Serif TC", PMingLiU, MingLiU, "Songti TC", "Noto Serif CJK TC", "Times New Roman", serif`,
  kai: `"TW-Kai", DFKai-SB, BiauKai, "Kaiti TC", KaiTi, serif`,
  rounded: `"jf open huninn", "Noto Sans TC", sans-serif`,
};
const scanStyleName = (kind: FontKind, bold: boolean) => {
  const name = t.scanStyles[kind === "serif" || kind === "kai" ? kind : "sans"];
  return bold ? paren(name, t.scanBold) : name;
};
/** 辨識語言 → 漢字字形的地區 */
const LANG_HAN: Record<string, HanRegion> = { chi_tra: "TC", chi_sim: "SC", jpn: "JP", kor: "KR" };
/**
 * 掃描行的漢字用哪個地區的字形：有假名／韓文就是日文／韓文；只有漢字時看字本身（簡繁體特有的字），
 * 看不出來就照辨識時選的語言（日文講義裡的中文翻譯、中文文件裡的日文例句，同一頁兩種都有，不能整頁看）
 */
function scanRegion(text: string): HanRegion | undefined {
  if (/[ᄀ-ᇿ㄰-㆏가-힣]/.test(text)) return "KR";
  if (/[぀-ヿㇰ-ㇿ]/.test(text)) return "JP";
  if (!/[㐀-鿿豈-﫿]/.test(text)) return undefined;
  const lang = scanPages.get(S.pageIndex)?.lang?.split("+").map(l => LANG_HAN[l]).find(Boolean);
  return hanRegionOf([text], []) ?? lang ?? S.pageHan ?? HAN_FALLBACK[locale];
}
/** 使用者選的電腦上的字型：在 #scanStyle 裡的值是「font:全名」，載入引擎時的名稱加上前綴（不和內建備援字型同名） */
const LOCAL_STYLE = "font:", LOCAL_FONT = "local:";
const localScanFont = () => (S.scanStyle.startsWith(LOCAL_STYLE) ? S.scanStyle.slice(LOCAL_STYLE.length) : "");
function scanRequest(s: ScanSpan, text: string): ScanEditRequest | null {
  const l = s.scan;
  if (!l.look) return null;
  const local = localScanFont();
  const [kind, b] = local ? [] : S.scanStyle.split("-");
  const size = parseFloat($<HTMLInputElement>("#eSize").value);
  const color = fromHex($<HTMLInputElement>("#eColor").value);
  const region = scanRegion(text.trim() ? text : l.text);
  // 同一頁還沒改過的其他行：新打的字在那裡出現過，就照原圖上那個字的樣子畫
  const sources = (scanPages.get(S.pageIndex)?.lines ?? [])
    .filter(x => x !== l && x.oid === undefined && x.text.trim()).map(x => ({ line: x.bbox, text: x.text }));
  return {
    look: l.look, orig: l.text, text,
    ...(kind ? { kind: kind as FontKind, bold: b === "bold" } : {}),
    ...(local ? { font: LOCAL_FONT + local } : {}),
    ...(S.sizeTouched && size > 0 ? { size } : {}), ...(S.colorTouched && color ? { color } : {}),
    ...(region ? { region } : {}),
    ...(sources.length ? { sources } : {}),
  };
}
/** 編輯框也用寫進 PDF 的那個備援字型（同一個檔，瀏覽器已快取），打字時看到的字形才一樣 */
async function scanInlineFont(l: ScanLine, file: string) {
  const family = `scanfb-${file.replace(/\W/g, "")}`;
  if (l.css === family) return;
  try {
    if (!scanFaces.has(family)) {
      const job = new FontFace(family, `url(${FONT_BASE}${file})`).load().then(ff => { document.fonts.add(ff); });
      scanFaces.set(family, job);
      job.catch(() => scanFaces.delete(family));
    }
    await scanFaces.get(family);
    l.css = family;
    styleInline();
  } catch { /* 載不到就用系統字型 */ }
}
const scanFaces = new Map<string, Promise<void>>();
/** 掃描行的字型提示：用哪個相近字型、依原字判斷的風格；缺的備援字型先下載 */
export async function updateScanPlan(s: ScanSpan, text: string, seq: number) {
  const note = $("#planNote");
  const req = scanRequest(s, text);
  if (!req) return;
  let p = await engine.planScan(S.pageIndex, req);
  // 粗細要等有字型、知道字級才判斷得出來：下載後再規劃，最多兩輪
  const all = text + req.orig;
  // 字重（依原字筆畫估的）和地區一起決定下載哪個檔：例如日文明體中等 → Noto Serif JP Medium
  const wantOf = (): FallbackWant => ({ bold: p.bold, kind: p.kind, weight: p.weight, region: req.region });
  // 使用者選了電腦上的字型：就用它（缺字時下載備援字型也幫不上）
  for (let k = 0; k < 2 && !req.font && /[^\x00-\x7f]/.test(all); k++) {
    if (fallbackDone.has(fallbackSpec(all, wantOf()).file) && p.source) break;
    if (!(await ensureFallbackFont(all, wantOf()))) break;
    p = await engine.planScan(S.pageIndex, req);
  }
  if (seq !== planSeq || S.selected !== s) return;
  const l = s.scan;
  const local = localScanFont();
  if (local) { const css = localCss.get(local); if (css && l.css !== css) { l.css = css; styleInline(); } }
  else if (p.source && /[^\x00-\x7f]/.test(all)) void scanInlineFont(l, fallbackSpec(all, wantOf()).file);
  l.size = s.size = p.size; l.origin = s.origin = [p.x, p.baseline]; l.kind = s.kind = p.kind; l.bold = s.bold = p.bold;
  if (!S.sizeTouched) $<HTMLInputElement>("#eSize").value = String(round1(p.size));
  styleInline();
  note.dataset.key = "";
  if (p.unsupported) { note.className = "plan error"; note.textContent = "✕ " + t.errScript; }
  else if (!p.source) { note.className = "plan error"; note.textContent = "✕ " + t.errNoFont(p.missing.join("")); }
  else {
    // 不講技術名詞：能照原圖畫的字就說「和原本一樣」，只有原稿裡沒有的字才提一下用相近的字型
    note.className = "plan info";
    note.textContent = local ? t.scanNoteLocal(local)
      : p.glyphs ? (p.fontChars ? t.scanSimilar(p.fontChars) : t.scanSame)
      : t.scanNote(scanStyleName(p.kind, p.bold));
  }
}
export async function applyScanEdit(s: ScanSpan): Promise<boolean> {
  const errEl = $("#editError");
  errEl.textContent = "";
  const text = $<HTMLTextAreaElement>("#eText").value.replace(/\s+$/, "");
  try {
    await withBusy(t.applying, async () => {
      await ensureLook(s);
      await updatePlan();
      const req = scanRequest(s, text);
      if (!req) throw new Error(t.scanFailed);
      const l = s.scan;
      // 改過的行再改：換掉上一次的（補丁是原圖量的才行，否則疊上去）
      const r = await engine.applyScan(S.pageIndex, req, l.lookBase ? l.oid : undefined);
      l.oid = r.oid; l.current = text;
      const id = s.id;
      S.selected = null;
      await loadPage();
      closeInline();
      const again = S.spans.find(x => x.id === id);
      if (again) await select(again);
      status(t.scanApplied, "ok");
      S.findDirty = true;
    });
    return true;
  } catch (err) {
    errEl.textContent = err instanceof EngineCallError ? errText(err) : t.errApply(errText(err));
    showPushToggleFor(err);
    // 同一句話不要同時出現在側邊和頁面下方：在頁面上直接改、或側邊面板不在畫面上（手機）時才用下方提示
    if (!panelInUse()) { status(errEl.textContent, "error"); errEl.textContent = ""; } else { status(""); errEl.scrollIntoView({ block: "nearest" }); }
    offerFit(err);
    return false;
  }
}
/** 已載入的電腦字型（全名 → 編輯框用的網頁字型名稱） */
const localCss = new Map<string, string>();
/** 列出電腦上的字型（Chrome、Edge 電腦版）讓使用者挑一個來寫這一行；和這一行同風格的排前面 */
export async function pickScanLocalFont() {
  document.getElementById("scanLocalBox")?.remove();
  let fonts: LocalFontData[] = [];
  try { fonts = await localFontApi!(); } catch { /* 使用者不允許 */ }
  if (!fonts.length) { status(t.localDenied, "error"); return; }
  const byName = new Map<string, LocalFontData>();
  for (const f of fonts) if (!byName.has(f.fullName)) byName.set(f.fullName, f);
  const kind = isScan(S.selected) ? S.selected.scan.look?.kind : undefined;
  const sameKind = (n: string) => (kind && fontKindOf([n]) === kind ? 0 : 1);
  const names = [...byName.keys()].sort((a, b) => sameKind(a) - sameKind(b) || a.localeCompare(b));
  const select = h("select", { class: "field", id: "scanLocalFont" }) as HTMLSelectElement;
  for (const n of names) select.append(h("option", { value: n }, n));
  const use = h("button", { type: "button", class: "btn small primary", id: "scanLocalUse" }, t.otherLocalUse);
  const box = h("div", { class: "other-local", id: "scanLocalBox" });
  box.append(select, use);
  $("#scanStyleWrap").after(box);
  use.addEventListener("click", async () => {
    const f = byName.get(select.value);
    if (!f) return;
    try {
      await withBusy(t.readingLocal, async () => {
        if (localCss.has(f.fullName)) return;
        const bytes = new Uint8Array(await (await f.blob()).arrayBuffer());
        await engine.addFallbackFont(LOCAL_FONT + f.fullName, bytes, [],
          { kind: fontKindOf([f.fullName]) ?? "sans", weight: weightFromName(f.fullName) ?? 400, manual: true, face: f.fullName });
        // 編輯框也用這個字型顯示（載不到就用系統字型）
        const family = `scanlocal-${localCss.size}`;
        try { const ff = new FontFace(family, bytes); await ff.load(); document.fonts.add(ff); } catch { /* 略過 */ }
        localCss.set(f.fullName, family);
      });
    } catch (err) { status(t.localFailed(errText(err)), "error"); return; }
    // 選單裡加上這個字型：之後改別行可以直接選
    const sel = $<HTMLSelectElement>("#scanStyle");
    const value = LOCAL_STYLE + f.fullName;
    if (![...sel.options].some(o => o.value === value)) sel.insertBefore(h("option", { value }, f.fullName), sel.querySelector('option[value="local"]'));
    sel.value = value; S.scanStyle = value;
    box.remove();
    void updatePlan();
  });
}
