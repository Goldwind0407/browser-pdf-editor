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
import { overlaps, rgb255 } from "./engine/geom";
import { SCAN_BODY_MIN, SCAN_BODY_SAMPLE, SCAN_BOLD_LATIN, SCAN_BOLD_REL, scanWeight } from "./engine/scan-style";
import { COMPLEX_SCRIPT, ZERO_WIDTH, isCJK, scriptError, showOp, stripSubset } from "./engine/text";
import { type EditPlan, type EditPreview, type EditRequest, EngineError, type FontSource, type GlyphLib, type GlyphSrc, type LogEntry, type NewObject, type PageOp, type PdfFontInfo, type RGB, type Rect, type RegisteredFont, type Run, type ScanEditRequest, type ScanGlyph, type ScanLook, type ScanPlan, type ScanPos, type ShapeKind, type Span, type SubsetCandidate, type TextBlock, type TextLine } from "./engine/types";
import { type FontKind, normalizeFontName } from "./fontname";
import { isOutOfMemory, noCopy } from "./mupdf-patch";
import { type LinesLayer, addLinesLayer } from "./ocr";
import { fillMissingPages } from "./pdf-fix";
import { eraseLine, guessKind, matchInkDetail, pasteGlyph } from "./scan";
import type { HanRegion } from "./script-hint";
import * as M_background from "./engine/background";
import * as M_blocks from "./engine/blocks";
import * as M_fonts from "./engine/fonts";
import * as M_lines from "./engine/lines";
import * as M_pdf_fonts from "./engine/pdf-fonts";
import * as M_preview from "./engine/preview";
import * as M_push from "./engine/push";
import * as M_render from "./engine/render";
import * as M_runs from "./engine/runs";
import * as M_spacing from "./engine/spacing";
import * as M_spans from "./engine/spans";
import * as M_vertical from "./engine/vertical";
import * as M_write from "./engine/write";
export { fauxBoldFor } from "./engine/glyph";
export { settleBelow } from "./engine/settle";
export { LIGATURES, useLigatures, parseToUnicode, isCJK } from "./engine/text";
export { EngineError, LINE_HEIGHT } from "./engine/types";
export type { Rect, RGB, NewObject, ShapeKind, PageOp, EngineErrorCode, Span, TextLine, TextBlock, EditRequest, FontSource, EditPlan, ScanLook, ScanGlyph, ScanEditRequest, ScanPlan, EditPreview } from "./engine/types";
export { normalizeRadicalCMap } from "./tounicode";
export { normalizeFontName, fontKey, FALLBACK_ALIASES } from "./fontname";

export class PdfEditorEngine {
  doc: mupdf.PDFDocument | null = null;
  bgCache = new Map<number, { w: number; h: number; stride: number; n: number; px: Uint8Array }>();
  /** boxes：每個字的軸對齊字框；quads：每個字的四角形（左上、右上、左下、右下，斜著排的字刪除範圍用） */
  spanCache = new Map<number, { spans: Span[]; fonts: mupdf.Font[]; boxes: Rect[][]; quads: mupdf.Quad[][] }>();
  fonts: RegisteredFont[] = [];
  inkCache = new WeakMap<mupdf.Font, Map<number, boolean>>();
  dirty = false;
  /**
   * Adobe 標準字集順序（CNS1 繁中、GB1 簡中、Japan1、Korea1）的「字 → CID」表。
   * 排版軟體輸出的講義、書籍常用 Identity-H 編碼的 CID 字型、卻沒有 ToUnicode；閱讀器靠這個標準順序顯示文字，
   * 我們也用同一張表找出每個字的字碼，才能沿用原字型（再用字形墨跡檢查確認子集裡真的有這個字）。
   */
  orderingMaps = new Map<string, Map<string, string>>();
  static readonly ORDERINGS = ["Adobe-CNS1", "Adobe-GB1", "Adobe-Japan1", "Adobe-Korea1"];
  get pageCount() { return this.requireDoc().countPages(); }
  pageFontsCache = new Map<number, PdfFontInfo[]>();
  fontNameCache = new Map<number, string>();
  fallbacks: { name: string; font: mupdf.Font; aliases: Set<string>; kind?: FontKind; weight?: number; region?: HanRegion; manual?: boolean }[] = [];
  /** 可以自動挑的備援字型（使用者自己選的字型除外） */
  get autoFallbacks() { return this.fallbacks.filter(f => !f.manual); }
  sizeMatchCache = new Map<string, number>();
  /** 完整字型寫過的字形 → 字（用來產生正確的 ToUnicode） */
  glyphNotes = new Map<mupdf.Font, Map<number, string>>();
  /** 這次修改用到、需要更新 ToUnicode 的字型物件 */
  dirtyFonts = new Map<number, mupdf.Font>();
  get hasFallbackFont() { return this.autoFallbacks.length > 0; }
  get fallbackNames() { return this.autoFallbacks.map(f => f.name); }
  familyCache = new Map<string, SubsetCandidate[]>();
  /** 依字型物件編號快取（每次修改後 familyCache 會清掉，字型檔不必重讀） */
  extraFonts = new Map<number, mupdf.Font | null>();
  previewing: { scale: number; out?: EditPreview } | null = null;
  lineCache = new Map<number, TextLine[]>();
  blockCache = new Map<number, TextBlock[]>();
  artCache = new Map<number, { box: Rect; fill?: RGB }[]>();
  scanBodyCache = new Map<string, number | null>();
  baseFonts = new Map<string, mupdf.Font>();
  glyphBoxCache = new Map<mupdf.Font, Map<number, Rect | null>>();
  /** 同一頁另一行的原圖（量過記住；改字前的原樣） */
  glyphSrcCache = new Map<string, GlyphSrc | null>();
  original: mupdf.Buffer | null = null;
  log: LogEntry[] = [];
  oidSeq = 0;
  pos = 0;
  journalValid = true;
  replaying = false;
  /** 目前生效的頁面管理次數（旋轉、刪除、插入、搬移）：介面用來判斷之前辨識的文字位置還能不能用 */
  get pageOpCount() { return this.log.slice(0, this.pos).filter(e => e.kind === "page").length; }
  get canUndo() { return this.pos > 0; }
  /** 目前的修改清單裡有移動／刪除物件時，journal 和清單對不上，一律重放 */
  get canRedo() { return this.pos < this.log.length; }

  /** 已註冊同名字型的 PDF 字型名稱（normalize 後） */
  hasExactFontFor(pdfFontName: string) { return this.fonts.some(f => f.exactFor === normalizeFontName(stripSubset(pdfFontName))); }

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

  requireDoc(): mupdf.PDFDocument {
    if (!this.doc) throw new EngineError("no-doc", "尚未開啟檔案");
    return this.doc;
  }
  invalidate() { this.pageFontsCache.clear(); this.bgCache.clear(); this.spanCache.clear(); this.familyCache.clear(); this.fontNameCache.clear(); this.lineCache.clear(); this.blockCache.clear(); this.artCache.clear(); }

  pageSize(i: number): { width: number; height: number } {
    const b = this.requireDoc().loadPage(i).getBounds();
    return { width: b[2] - b[0], height: b[3] - b[1] };
  }
  /** 換檔時釋放上一份文件讀進來的字型（WASM 記憶體不會自己回收） */
  freeExtraFonts() {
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
  fontSpan(name: string, page = 0): { page: number; id: number } | null {
    const doc = this.requireDoc();
    const order = [page, ...Array.from({ length: doc.countPages() }, (_, k) => k).filter(k => k !== page)];
    for (const p of order) {
      if (p < 0 || p >= doc.countPages()) continue;
      const s = this.loadSpans(p).spans.find(x => x.baseFont === name && x.text.trim() && !x.symbol);
      if (s) return { page: p, id: s.id };
    }
    return null;
  }

  textBoxRuns(text: string, size: number, bold: boolean, fontName?: string, page = 0): { lines: Run[][]; font: string; plan?: EditPlan } {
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
  scanGrid(i: number, line?: Rect): { sx: number; sy: number; ox: number; oy: number } {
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
  scanBody(i: number, lines: Rect[]): number | null {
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
  scanMeasure(i: number, line: Rect, avoid: Rect[], png: boolean): ScanLook {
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
  scanCapture(i: number, line: Rect, avoid: Rect[]) {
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

  /** 掃描頁新字用的字型：全是英數字 → 內建的 Helvetica／Times（不必下載）；其他 → 依風格挑備援字型 */
  scanFont(text: string, kind: FontKind, bold: boolean, name?: string, weight?: number, region?: HanRegion): { font: mupdf.Font; name: string; simple: boolean; weight: number; kind: FontKind } | null {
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
  /** 字形的墨跡範圍（em，y 向上：[左, 下, 右, 上]） */
  glyphBox(font: mupdf.Font, gid: number): Rect | null {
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
  scanPositions(f: { font: mupdf.Font; simple: boolean }, look: ScanLook, orig: string, text: string, size: number, th: number, tcFit: number): ScanPos | undefined {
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
  scanGlyphs(i: number, req: ScanEditRequest, f: { font: mupdf.Font; simple: boolean }, size: number, baseline: number, pos: ScanPos): (ScanGlyph | null)[] {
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

  glyphSrc(i: number, line: Rect, avoid: Rect[]): GlyphSrc | null {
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
  glyphLib(i: number, s: { line: Rect; text: string }, avoid: Rect[], f: { font: mupdf.Font; simple: boolean }, size: number, baseline: number, look: ScanLook): GlyphLib | null {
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
  composeScan(i: number, look: ScanLook, glyphs: (ScanGlyph | null)[], color?: RGB): { patch: Uint8Array; mask: Uint8Array } {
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
  scanRuns(o: Extract<NewObject, { kind: "scan" }>): Run[][] {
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

  /** 每次修改成功後記下指令（重放時不記） */
  record(line: boolean, page: number, id: number, req: EditRequest, orig?: { text: string; bbox: Rect }, para = false) {
    if (this.replaying) return;
    this.log = this.log.slice(0, this.pos);
    this.log.push({ kind: "edit", line, ...(para ? { para: true as const } : {}), page, id, req: structuredClone(req), orig });
    this.pos = this.log.length;
  }
  recordObject(page: number, obj: NewObject): number {
    if (this.replaying) return -1;
    this.log = this.log.slice(0, this.pos);
    const oid = ++this.oidSeq;
    this.log.push({ kind: "add", obj: structuredClone(obj), page, oid });
    this.pos = this.log.length;
    return oid;
  }
  /** 前 n 筆修改之後，每個加入物件目前的樣子（被移動、縮放過的用最新的；刪除的是 null） */
  effectiveObjects(n: number) {
    const changed = new Map<number, NewObject | null>();
    for (const e of this.log.slice(0, n)) if (e.kind === "change") changed.set(e.oid, e.obj);
    return changed;
  }
  /** 重放文字修改時找回「同一行」：加入的文字方塊被移動後，行的編號可能改變 */
  replayTarget(op: Extract<LogEntry, { kind: "edit" }>): number {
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
  objectRect(o: NewObject, page = 0): Rect | null {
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
  reshape(o: NewObject, from: Rect, to: Rect): NewObject {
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
  currentObject(oid: number): { entry: Extract<LogEntry, { kind: "add" }>; obj: NewObject } {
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
  applyPageOp(op: PageOp) {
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
  mapPage(page: number, from: number, to: number): number {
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
  pushChange(page: number, oid: number, obj: NewObject | null) {
    this.log = this.log.slice(0, this.pos);
    this.log.push({ kind: "change", page, oid, obj: obj && structuredClone(obj) });
    this.rebuild(this.log.length);
    this.dirty = true;
  }
  /** 重開原始檔、重放前 n 個修改（之後 journal 又可以用） */
  rebuild(n: number) {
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

// <engine-methods>
/** 方法分散在 engine/ 底下各模組（每個函式的 this 就是引擎），在這裡掛回 PdfEditorEngine；和寫在 class 裡一樣不可列舉 */
type EngineMethods = typeof M_background & typeof M_blocks & typeof M_fonts & typeof M_lines & typeof M_pdf_fonts & typeof M_preview & typeof M_push & typeof M_render & typeof M_runs & typeof M_spacing & typeof M_spans & typeof M_vertical & typeof M_write;
export interface PdfEditorEngine extends EngineMethods {}
for (const mod of [M_background, M_blocks, M_fonts, M_lines, M_pdf_fonts, M_preview, M_push, M_render, M_runs, M_spacing, M_spans, M_vertical, M_write])
  for (const [name, fn] of Object.entries(mod)) Object.defineProperty(PdfEditorEngine.prototype, name, { value: fn, writable: true, configurable: true });
// </engine-methods>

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
