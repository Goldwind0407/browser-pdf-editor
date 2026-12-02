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
import * as mupdf from "mupdf";

export type Rect = [number, number, number, number];
export type RGB = [number, number, number];

export type EngineErrorCode = "not-pdf" | "encrypted" | "no-pages" | "no-span" | "overflow" | "no-font" | "no-doc";
export class EngineError extends Error {
  code: EngineErrorCode;
  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.code = code;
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
  size: number;
  color: RGB;
  origin: [number, number];
  /** 文字前進方向（頁面座標，單位向量） */
  dir: [number, number];
  bold: boolean;
  italic: boolean;
}

export interface EditRequest {
  text: string;
  size?: number;
  color?: RGB;
  /** 背景色；省略則自動偵測 */
  bg?: RGB;
  /** 塗掉舊字的範圍；省略則用區塊外框 */
  bbox?: Rect;
}

export type FontSource = "original" | "registered-exact" | "standard" | "fallback";
export interface EditPlan {
  source: FontSource | null;
  exact: boolean;
  /** 原內嵌字型缺的字（source 不是 original 時才有） */
  missing: string[];
  /** 找不到任何可用字型時，需要呼叫端提供的字型名稱 */
  needFontFor?: string;
}

const MAX_UNDO = 30;
const BG_SCALE = 2;

import { normalizeFontName, fontKey, FALLBACK_ALIASES } from "./fontname";
export { normalizeFontName, fontKey, FALLBACK_ALIASES };

const stripSubset = (name: string) =>
  name.length > 7 && name[6] === "+" && /^[A-Z]{6}$/.test(name.slice(0, 6)) ? name.slice(7) : name;

const isCJK = (ch: string) => /[぀-ヿ㐀-䶿一-鿿가-힣＀-￯　-〿]/.test(ch);
const isLatin1 = (text: string) => [...text].every(ch => { const c = ch.codePointAt(0)!; return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff); });

function toRGB(c: number[]): RGB {
  if (c.length >= 4) { const [C, M, Y, K] = c; return [(1 - C) * (1 - K), (1 - M) * (1 - K), (1 - Y) * (1 - K)]; }
  if (c.length === 3) return [c[0], c[1], c[2]];
  if (c.length === 1) return [c[0], c[0], c[0]];
  return [0, 0, 0];
}

/** 解析 ToUnicode CMap：文字 → 字碼 hex（大寫） */
export function parseToUnicode(txt: string): Map<string, string> {
  const map = new Map<string, string>();
  const uni = (h: string) => {
    const units = h.match(/.{4}/g)?.map(x => parseInt(x, 16)) ?? [];
    return String.fromCharCode(...units);
  };
  const put = (text: string, code: string) => { if ([...text].length === 1 && !map.has(text)) map.set(text, code.toUpperCase()); };
  for (const [, body] of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) put(uni(dst), src);
  for (const [, body] of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, a, b, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16), d = parseInt(dst, 16);
      for (let k = 0; k <= hi - lo && k < 65536; k++) put(String.fromCodePoint(d + k), (lo + k).toString(16).padStart(a.length, "0"));
    }
    for (const [, a, b, list] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]*)\]/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16);
      const dsts = [...list.matchAll(/<([0-9a-fA-F]+)>/g)].map(m => m[1]);
      for (let k = 0; k <= hi - lo && k < dsts.length; k++) put(uni(dsts[k]), (lo + k).toString(16).padStart(a.length, "0"));
    }
  }
  return map;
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

/** 頁面上一個 PDF 字型物件的資訊 */
interface PdfFontInfo {
  ref: mupdf.PDFObject;
  baseFont: string;
  embedded: boolean;
  type0: boolean;
  toUnicode: Map<string, string>;
  gidOf: (code: string) => number;
}

interface RegisteredFont { font: mupdf.Font; exactFor: string | null }

export class PdfEditorEngine {
  private doc: mupdf.PDFDocument | null = null;
  private undoStack: Uint8Array[] = [];
  private redoStack: Uint8Array[] = [];
  private bgCache = new Map<number, { w: number; h: number; stride: number; n: number; px: Uint8Array }>();
  private spanCache = new Map<number, { spans: Span[]; fonts: mupdf.Font[] }>();
  private fonts: RegisteredFont[] = [];
  /** 已註冊同名字型的 PDF 字型名稱（normalize 後） */
  hasExactFontFor(pdfFontName: string) { return this.fonts.some(f => f.exactFor === normalizeFontName(stripSubset(pdfFontName))); }
  private fallback: mupdf.Font | null = null;
  private inkCache = new WeakMap<mupdf.Font, Map<number, boolean>>();
  dirty = false;

  // ---------------- 開檔 ----------------
  open(bytes: Uint8Array): { pageCount: number; hasText: boolean } {
    let d: mupdf.Document;
    try { d = mupdf.Document.openDocument(bytes, "application/pdf"); }
    catch { throw new EngineError("not-pdf", "無法開啟，這不是有效的 PDF 檔"); }
    const pdf = d.asPDF();
    if (!pdf) throw new EngineError("not-pdf", "這不是 PDF 檔");
    if (pdf.needsPassword()) throw new EngineError("encrypted", "這份 PDF 有密碼保護，無法編輯");
    const pageCount = pdf.countPages();
    if (pageCount === 0) throw new EngineError("no-pages", "這份 PDF 沒有任何頁面");
    this.doc = pdf;
    this.undoStack = []; this.redoStack = [];
    this.invalidate();
    this.dirty = false;
    let hasText = false;
    for (let i = 0; i < Math.min(pageCount, 5) && !hasText; i++) hasText = this.getSpans(i).length > 0;
    return { pageCount, hasText };
  }

  private requireDoc(): mupdf.PDFDocument {
    if (!this.doc) throw new EngineError("no-doc", "尚未開啟檔案");
    return this.doc;
  }
  private invalidate() { this.bgCache.clear(); this.spanCache.clear(); }

  get pageCount() { return this.requireDoc().countPages(); }

  pageSize(i: number): { width: number; height: number } {
    const b = this.requireDoc().loadPage(i).getBounds();
    return { width: b[2] - b[0], height: b[3] - b[1] };
  }

  /** 渲染成 RGBA（給 canvas 用） */
  renderRGBA(i: number, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
    const pix = this.requireDoc().loadPage(i).toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, true);
    return { width: pix.getWidth(), height: pix.getHeight(), data: new Uint8ClampedArray(pix.getPixels()) };
  }
  renderPNG(i: number, scale: number): Uint8Array {
    const pix = this.requireDoc().loadPage(i).toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false);
    return Uint8Array.from(pix.asPNG());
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
    let cur: (Span & { lastRight: number }) | null = null;
    let lineDir: [number, number] = [1, 0];
    page.toStructuredText("preserve-whitespace").walk({
      beginLine(_bbox, _wmode, direction) {
        cur = null;
        const len = Math.hypot(direction[0], direction[1]) || 1;
        lineDir = [direction[0] / len, direction[1] / len];
      },
      onChar(c, origin, font, size, quad, color) {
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
        const tol = Math.max(3, size * 0.6);
        const same = cur && cur.fontName === name && Math.abs(cur.size - size) < 0.05 &&
          cur.color.every((v, k) => Math.abs(v - rgb[k]) < 0.01) &&
          Math.abs(across(cur.origin) - across(origin)) < 2 &&
          gap >= -1 && gap <= tol;
        if (cur && same) {
          cur.text += c;
          cur.bbox = [Math.min(cur.bbox[0], box[0]), Math.min(cur.bbox[1], box[1]), Math.max(cur.bbox[2], box[2]), Math.max(cur.bbox[3], box[3])];
          cur.lastRight = hi;
        } else {
          cur = {
            id: spans.length, text: c, bbox: box, fontName: name, baseFont: name, size, color: rgb,
            origin: [origin[0], origin[1]], dir: [...lineDir], bold: font.isBold(), italic: font.isItalic(), lastRight: hi,
          };
          spans.push(cur);
          fonts.push(font);
        }
      },
    });
    // 去掉純空白區塊，補上完整 BaseFont 名稱
    const pdfFonts = this.pageFonts(i);
    const out: Span[] = [];
    const outFonts: mupdf.Font[] = [];
    spans.forEach((s, k) => {
      if (!s.text.trim()) return;
      const { lastRight: _drop, ...clean } = s as Span & { lastRight: number };
      const info = this.matchPdfFont(pdfFonts, s.fontName);
      clean.baseFont = info ? info.baseFont : s.fontName;
      clean.id = out.length;
      out.push(clean);
      outFonts.push(fonts[k]);
    });
    // 依閱讀順序排列（由上而下、同一行由左而右）；改過的字寫在內容串流尾端，不排序會跑到清單最後
    const order = out.map((_, k) => k).sort((a, b) => {
      const A = out[a].bbox, B = out[b].bbox;
      const sameLine = Math.min(A[3], B[3]) - Math.max(A[1], B[1]) > 0.5 * Math.min(A[3] - A[1], B[3] - B[1]);
      return sameLine ? A[0] - B[0] : A[1] - B[1];
    });
    const sorted = order.map((k, id) => ({ ...out[k], id }));
    const result = { spans: sorted, fonts: order.map(k => outFonts[k]) };
    this.spanCache.set(i, result);
    return result;
  }

  // ---------------- 頁面字型資源 ----------------
  private pageFonts(i: number): PdfFontInfo[] {
    const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
    const res = page.getObject().getInheritable("Resources");
    const list: PdfFontInfo[] = [];
    if (res.isNull()) return list;
    const fontDict = res.get("Font");
    if (fontDict.isNull()) return list;
    fontDict.forEach((ref) => {
      const obj = ref.resolve();
      const base = obj.get("BaseFont");
      if (base.isNull()) return;
      const subtype = obj.get("Subtype");
      const type0 = !subtype.isNull() && subtype.asName() === "Type0";
      const descendant = type0 ? obj.get("DescendantFonts").get(0).resolve() : obj;
      const fd = descendant.get("FontDescriptor");
      const embedded = !fd.isNull() && ["FontFile", "FontFile2", "FontFile3"].some(k => !fd.resolve().get(k).isNull());
      const tu = obj.get("ToUnicode");
      const toUnicode = tu.isNull() || !tu.isStream() ? new Map<string, string>() : parseToUnicode(tu.readStream().asString());
      const c2g = type0 ? descendant.get("CIDToGIDMap") : null;
      const c2gBytes = c2g && c2g.isStream() ? c2g.readStream().asUint8Array() : null;
      list.push({
        ref, baseFont: stripSubset(base.asName()), embedded, type0, toUnicode,
        gidOf: (code) => {
          const cid = parseInt(code, 16);
          return c2gBytes ? (c2gBytes[cid * 2] << 8) | c2gBytes[cid * 2 + 1] : cid;
        },
      });
    });
    return list;
  }

  private matchPdfFont(list: PdfFontInfo[], stextName: string): PdfFontInfo | null {
    const target = normalizeFontName(stextName);
    return list.find(f => normalizeFontName(f.baseFont) === target)
      ?? list.find(f => normalizeFontName(f.baseFont).startsWith(target))
      ?? null;
  }

  // ---------------- 字型註冊 ----------------
  /** 註冊一個「與某個 PDF 字型同名」的完整字型（本機字型或網站提供的同名開源字型） */
  /**
   * 註冊一個「與某個 PDF 字型同名」的完整字型（本機字型或網站提供的同名開源字型）。
   * bytes 可以是字型集合（.ttc），會挑出名稱最接近的那一套。回傳實際使用的字型名稱。
   */
  registerExactFont(pdfFontName: string, bytes: Uint8Array): string {
    const target = fontKey(pdfFontName);
    let chosen: mupdf.Font | null = null;
    for (let k = 0; k < 16; k++) {
      let f: mupdf.Font;
      try { f = new mupdf.Font(pdfFontName, bytes, k); } catch { break; }
      if (!chosen) chosen = f;
      if (fontKey(f.getName()) === target) { chosen = f; break; }
      if (k > 0 && f.getName() === chosen.getName()) break; // 不是集合檔：每個索引都回同一套
    }
    if (!chosen) throw new EngineError("no-font", "無法讀取這個字型檔");
    this.fonts.push({ font: chosen, exactFor: normalizeFontName(stripSubset(pdfFontName)) });
    return chosen.getName();
  }
  /**
   * 註冊備援字型（思源黑體）。aliases：與這套字型「完全相同」的 PDF 字型名稱，
   * 原文就是用這些字型時，補字算完全一致。
   */
  setFallbackFont(bytes: Uint8Array, aliases: string[] = FALLBACK_ALIASES) {
    this.fallback = new mupdf.Font("Fallback", bytes);
    this.fallbackAliases = new Set(aliases.map(fontKey));
  }
  private fallbackAliases = new Set<string>();
  get hasFallbackFont() { return this.fallback !== null; }

  private hasInk(font: mupdf.Font, gid: number): boolean {
    let m = this.inkCache.get(font);
    if (!m) { m = new Map(); this.inkCache.set(font, m); }
    if (!m.has(gid)) m.set(gid, glyphHasInk(font, gid));
    return m.get(gid)!;
  }
  /** 一般字型（非子集）是否涵蓋所有字 */
  private fontCovers(font: mupdf.Font, text: string): boolean {
    return [...text].every(ch => {
      if (ch === " ") return font.encodeCharacter(ch) > 0 || true;
      const gid = font.encodeCharacter(ch);
      return gid > 0 && (/\s/.test(ch) || this.hasInk(font, gid));
    });
  }
  /** 原內嵌字型缺哪些字 */
  private missingInOriginal(info: PdfFontInfo | null, font: mupdf.Font, text: string): string[] {
    if (!info || !info.embedded) return [...new Set([...text])];
    return [...new Set([...text])].filter(ch => {
      const code = info.toUnicode.get(ch);
      if (code === undefined) return true;
      return !/\s/.test(ch) && !this.hasInk(font, info.gidOf(code));
    });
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
    const { spans, fonts } = this.loadSpans(i);
    const s = spans[spanId];
    if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
    const info = this.matchPdfFont(this.pageFonts(i), s.fontName);
    const missing = this.missingInOriginal(info, fonts[spanId], text);
    if (missing.length === 0) return { source: "original", exact: true, missing };
    const key = normalizeFontName(s.baseFont);
    const reg = this.fonts.find(f => f.exactFor === key && this.fontCovers(f.font, text));
    if (reg) return { source: "registered-exact", exact: true, missing };
    if (info && !info.embedded && this.standardFontFor(s.baseFont, s.bold, s.italic) && isLatin1(text))
      return { source: "standard", exact: true, missing };
    if (this.fallback && this.fontCovers(this.fallback, text.replace(/\s/g, ""))) {
      // 原文本來就是思源黑體 Regular → 網站提供的就是同一套字，完全一致
      const same = !s.bold && !s.italic && this.fallbackAliases.has(fontKey(s.baseFont));
      return { source: same ? "registered-exact" : "fallback", exact: same, missing };
    }
    return { source: null, exact: false, missing, needFontFor: s.baseFont };
  }

  /** 偵測區塊底色：外擴 pad pt 渲染，取出現最多次的顏色 */
  detectBackground(i: number, bbox: Rect, pad = 2): RGB {
    let c = this.bgCache.get(i);
    if (!c) {
      const pix = this.requireDoc().loadPage(i).toPixmap(mupdf.Matrix.scale(BG_SCALE, BG_SCALE), mupdf.ColorSpace.DeviceRGB, false);
      // getPixels() 是 WASM 記憶體視圖，記憶體擴充後會失效 → 複製
      c = { w: pix.getWidth(), h: pix.getHeight(), stride: pix.getStride(), n: pix.getNumberOfComponents(), px: Uint8Array.from(pix.getPixels()) };
      this.bgCache.set(i, c);
    }
    const x0 = Math.max(0, Math.floor((bbox[0] - pad) * BG_SCALE)), y0 = Math.max(0, Math.floor((bbox[1] - pad) * BG_SCALE));
    const x1 = Math.min(c.w, Math.ceil((bbox[2] + pad) * BG_SCALE)), y1 = Math.min(c.h, Math.ceil((bbox[3] + pad) * BG_SCALE));
    const count = new Map<number, number>();
    const step = Math.max(1, Math.floor(((x1 - x0) * (y1 - y0)) / 4000));
    let k = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (k++ % step) continue;
      const p = y * c.stride + x * c.n, key = (c.px[p] << 16) | (c.px[p + 1] << 8) | c.px[p + 2];
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    if (count.size === 0) return [1, 1, 1];
    let best = 0xffffff, bestN = -1;
    for (const [key, n] of count) if (n > bestN) { best = key; bestN = n; }
    return [(best >> 16) / 255, ((best >> 8) & 255) / 255, (best & 255) / 255];
  }

  /** 套用修改。回傳實際用的字型來源；放不下時丟 overflow，不寫入 */
  applyEdit(i: number, spanId: number, req: EditRequest): EditPlan {
    const doc = this.requireDoc();
    const { spans, fonts } = this.loadSpans(i);
    const s = spans[spanId];
    if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
    const plan = this.planEdit(i, spanId, req.text);
    if (!plan.source) throw new EngineError("no-font", `需要字型「${plan.needFontFor}」或備援字型才能寫入這些字：${plan.missing.join("")}`);

    const size = req.size ?? s.size;
    const color = req.color ?? s.color;
    const bbox = req.bbox ?? s.bbox;
    const bg = req.bg ?? this.detectBackground(i, bbox);
    const pageNo = i;
    const info = this.matchPdfFont(this.pageFonts(pageNo), s.fontName);

    // 決定字型物件、字碼與寬度
    let fontRef: mupdf.PDFObject, encoded: string, width = 0;
    const text = req.text;
    if (plan.source === "original") {
      fontRef = info!.ref;
      const font = fonts[spanId];
      const codes = [...text].map(ch => info!.toUnicode.get(ch)!);
      encoded = "<" + codes.join("") + ">";
      width = codes.reduce((w, code) => w + font.advanceGlyph(info!.gidOf(code)) * size, 0);
    } else if (plan.source === "standard") {
      const font = new mupdf.Font(this.standardFontFor(s.baseFont, s.bold, s.italic)!);
      fontRef = doc.addSimpleFont(font, "Latin");
      encoded = "<" + [...text].map(ch => ch.codePointAt(0)!.toString(16).padStart(2, "0")).join("") + ">";
      width = [...text].reduce((w, ch) => w + font.advanceGlyph(font.encodeCharacter(ch)) * size, 0);
    } else {
      const font = plan.source === "registered-exact"
        ? this.fonts.find(f => f.exactFor === normalizeFontName(s.baseFont) && this.fontCovers(f.font, text))?.font ?? this.fallback!
        : this.fallback!;
      fontRef = doc.addFont(font);
      const gids = [...text].map(ch => font.encodeCharacter(ch));
      encoded = "<" + gids.map(g => g.toString(16).padStart(4, "0")).join("") + ">";
      width = gids.reduce((w, g) => w + font.advanceGlyph(g) * size, 0);
    }
    // 在頁面座標沿文字方向量可用寬度：範圍外框最遠的角 − 基線起點
    const corners: [number, number][] = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]];
    const proj = (p: [number, number]) => p[0] * s.dir[0] + p[1] * s.dir[1];
    const available = Math.max(...corners.map(proj)) - proj(s.origin);
    if (width > available + 0.5) {
      throw new EngineError("overflow", `新文字寬 ${width.toFixed(1)} pt，超過範圍 ${available.toFixed(1)} pt。請加大範圍或縮小字級`);
    }

    this.pushUndo();
    const page = doc.loadPage(pageNo) as mupdf.PDFPage;
    // 1. redaction：真正刪除範圍內的舊文字（不動圖片與線條）
    const annot = page.createAnnotation("Redact");
    // 刪除範圍 = 使用者調整的範圍 ∪ 原始偵測範圍：就算使用者把框縮小，原文字也一定清乾淨（沿用 Python 版做法）
    annot.setRect([Math.min(bbox[0], s.bbox[0]), Math.min(bbox[1], s.bbox[1]), Math.max(bbox[2], s.bbox[2]), Math.max(bbox[3], s.bbox[3])]);
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);

    // 2. 字型掛回資源（redaction 可能把沒人用的原字型清掉）
    const pageObj = page.getObject();
    let res = pageObj.get("Resources");
    if (res.isNull()) { res = doc.newDictionary(); pageObj.put("Resources", res); }
    let fontDict = res.get("Font");
    if (fontDict.isNull()) { fontDict = doc.newDictionary(); res.put("Font", fontDict); }
    let n = 0, key = "EdF0";
    while (!fontDict.get(key).isNull()) key = `EdF${++n}`;
    fontDict.put(key, fontRef);

    // 3. 內容串流：舊內容包在 q/Q，接著補底色、寫字（座標換回 PDF 空間）
    const inv = mupdf.Matrix.invert(page.getTransform());
    const tp = (p: [number, number]): [number, number] => [p[0] * inv[0] + p[1] * inv[2] + inv[4], p[0] * inv[1] + p[1] * inv[3] + inv[5]];
    const [ax, ay] = tp([bbox[0], bbox[3]]), [bx, by] = tp([bbox[2], bbox[1]]);
    const [ox, oy] = tp(s.origin);
    // 文字方向換到 PDF 座標（只取線性部分），組成文字矩陣
    let dx = s.dir[0] * inv[0] + s.dir[1] * inv[2], dy = s.dir[0] * inv[1] + s.dir[1] * inv[3];
    const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    const f = (v: number) => v.toFixed(3);
    const ops =
      `Q\nq ${bg.map(f).join(" ")} rg ${f(Math.min(ax, bx))} ${f(Math.min(ay, by))} ${f(Math.abs(bx - ax))} ${f(Math.abs(by - ay))} re f Q\n` +
      `BT /${key} ${f(size)} Tf ${color.map(f).join(" ")} rg ${f(dx)} ${f(dy)} ${f(-dy)} ${f(dx)} ${f(ox)} ${f(oy)} Tm ${encoded} Tj ET\n`;
    const old = pageObj.get("Contents");
    const arr = doc.newArray();
    arr.push(doc.addStream("q\n", {}));
    if (old.isArray()) old.forEach(v => arr.push(v)); else if (!old.isNull()) arr.push(old);
    arr.push(doc.addStream(ops, {}));
    pageObj.put("Contents", arr);

    this.invalidate();
    this.dirty = true;
    return plan;
  }

  // ---------------- 復原 / 重做 ----------------
  private snapshot(): Uint8Array {
    return Uint8Array.from(this.requireDoc().saveToBuffer("").asUint8Array());
  }
  private restore(bytes: Uint8Array) {
    this.doc = mupdf.Document.openDocument(bytes, "application/pdf").asPDF();
    this.invalidate();
  }
  private pushUndo() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop()!);
    this.dirty = true;
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop()!);
    this.dirty = true;
  }

  // ---------------- 存檔 ----------------
  /** 輸出最終 PDF：在副本上做字型子集化與清理，不影響目前編輯狀態 */
  save(): Uint8Array {
    const copy = mupdf.Document.openDocument(this.snapshot(), "application/pdf").asPDF()!;
    copy.subsetFonts();
    const out = Uint8Array.from(copy.saveToBuffer("garbage=4,compress=yes").asUint8Array());
    this.dirty = false;
    return out;
  }
}

export { isCJK };
