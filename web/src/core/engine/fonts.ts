/** 引擎方法：註冊同名字型與備援字型、挑備援字型、字面大小對齊、標準字型 */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { FALLBACK_ALIASES, type FontKind, fontKey, matchFontFace, normalizeFontName, readFontNames } from "../fontname";
import { type HanRegion, fontRegion, hanRegionOf } from "../script-hint";
import { glyphInkHeight } from "./glyph";
import { stripSubset } from "./text";
import { EngineError, type SubsetCandidate } from "./types";

// ---------------- 字型註冊 ----------------
/**
 * 為某個 PDF 字型註冊一套完整字型（本機字型、使用者選的字型檔、網站提供的同名開源字型）。
 * bytes 可以是字型集合（.ttc），會挑出名稱最接近的那一套。
 * trustName：呼叫端已確認是同一套字型（例如本機字型清單的名稱比對過）。
 * 否則只有字型檔內部名稱與 PDF 字型名稱相符時才算「完全一致」。
 */
export function registerFont(this: PdfEditorEngine, pdfFontName: string, bytes: Uint8Array, opts: { trustName?: boolean; matchName?: string } = {}): { name: string; exact: boolean } {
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
export function registerExactFont(this: PdfEditorEngine, pdfFontName: string, bytes: Uint8Array): string {
  return this.registerFont(pdfFontName, bytes, { trustName: true }).name;
}

/**
 * 註冊備援字型（思源黑體）。aliases：與這套字型「完全相同」的 PDF 字型名稱，
 * 原文就是用這些字型時，補字算完全一致。
 */
export function setFallbackFont(this: PdfEditorEngine, bytes: Uint8Array, aliases: string[] = FALLBACK_ALIASES) {
  this.addFallbackFont("Noto Sans TC", bytes, aliases, { region: "TC" });
}

/**
 * 加入一套備援字型（可多套：思源黑體 TC / SC / JP / KR、Noto Sans 拉丁字型…）。
 * 能寫出全部文字的備援字型裡，挑風格（黑體／明體／楷書／圓體）與粗細最接近原字型的；
 * 都一樣接近時依加入順序。aliases 同 setFallbackFont。meta 標出這套備援字型的風格、粗細與漢字地區（TC／SC／JP／KR）。
 * manual：使用者自己選的字型（例如電腦上的字型）：只在指定它的地方用（ScanEditRequest.font），不會被自動挑去補別的字。
 * face：字型集合（.ttc）裡要用哪一套（名稱；例如 mingliu.ttc 裡的 PMingLiU）
 */
export function addFallbackFont(this: PdfEditorEngine, name: string, bytes: Uint8Array, aliases: string[] = [], meta: { kind?: FontKind; weight?: number; region?: HanRegion; manual?: boolean; face?: string } = {}) {
  if (this.fallbacks.some(f => f.name === name)) return;
  const index = meta.face ? (matchFontFace(meta.face, readFontNames(bytes))?.index ?? 0) : 0;
  let font: mupdf.Font;
  // name 是查找用的代號（使用者選的字型加了前綴，免得和內建備援字型同名）；寫進 PDF 的字型名稱用字型本身的名稱
  try { font = new mupdf.Font(meta.face ?? name, bytes, index); }
  catch { throw new EngineError("no-font", "無法讀取這個字型檔"); }
  this.fallbacks.push({ name, font, aliases: new Set([name, ...aliases].map(fontKey)), kind: meta.kind, weight: meta.weight, region: meta.region, manual: meta.manual });
}

/**
 * 依原字型挑備援字型：漢字地區不同扣分最重（繁中文件用簡中字型補字，字形會不一樣；打了假名就是日文），
 * 其次是風格不同，再來是粗細差距
 */
export function pickFallback(this: PdfEditorEngine, text: string, want: { kind?: FontKind; weight?: number; region?: HanRegion | null }) {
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
export function hanRegionFor(this: PdfEditorEngine, text: string, page?: number, fonts?: string[]): HanRegion | null {
  if (/[ᄀ-ᇿ㄰-㆏가-힣]/.test(text)) return "KR";
  if (/[぀-ヿㇰ-ㇿ]/.test(text)) return "JP";
  if (!/[㐀-鿿豈-﫿　-〿＀-￯]/.test(text)) return null;
  // 原字型的名稱看得出地區（例如 Noto Serif CJK TC）：以這一行為準，不看整頁
  // （同一頁有日文、韓文時，整頁會被當成日文，中文行就找不到中文字型）
  let own = fonts && fontRegion(fonts);
  const onPage = page !== undefined && page >= 0 && page < this.pageCount;
  // 但同一頁標成同一區的字型也拿來寫假名、韓文：名稱只是字型版本（日文、韓文文件用了 Noto Serif CJK SC），不代表語言
  if (own && onPage && this.loadSpans(page).spans.some(s => /[぀-ヿㇰ-ㇿᄀ-ᇿ㄰-㆏가-힣]/.test(s.text) && fontRegion([s.baseFont, s.realName ?? ""]) === own)) own = null;
  if (own) return own;
  if (onPage) {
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
export function sizeMatch(this: PdfEditorEngine, i: number, spanId: number, fb: mupdf.Font): number {
  const { spans, fonts } = this.loadSpans(i);
  const s = spans[spanId];
  const own = this.matchPdfFont(this.pageFonts(i), s.fontName);
  if (!own || !own.embedded) return 1;
  const key = `${own.ref.isIndirect() ? own.ref.asIndirect() : s.fontName}|${fb.getName()}`;
  const hit = this.sizeMatchCache.get(key);
  if (hit !== undefined) return hit;
  const cand: SubsetCandidate = { info: own, font: this.fontFileOf(this.pageFonts(i), own, s.fontName, fonts[spanId]) };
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

export function standardFontFor(this: PdfEditorEngine, baseFont: string, bold: boolean, italic: boolean): string | null {
  const n = baseFont.toLowerCase();
  if (/times/.test(n)) return bold && italic ? "Times-BoldItalic" : bold ? "Times-Bold" : italic ? "Times-Italic" : "Times-Roman";
  if (/courier/.test(n)) return bold && italic ? "Courier-BoldOblique" : bold ? "Courier-Bold" : italic ? "Courier-Oblique" : "Courier";
  if (/helvetica|arial/.test(n)) return bold && italic ? "Helvetica-BoldOblique" : bold ? "Helvetica-Bold" : italic ? "Helvetica-Oblique" : "Helvetica";
  return null;
}
