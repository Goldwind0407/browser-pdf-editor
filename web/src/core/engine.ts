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
import { subsetAddedFonts } from "./engine/save-fonts";
import * as mupdf from "mupdf";
import { stripSubset } from "./engine/text";
import { type EditPreview, EngineError, type GlyphSrc, type LogEntry, type PdfFontInfo, type RGB, type Rect, type RegisteredFont, type Span, type SubsetCandidate, type TextBlock, type TextLine } from "./engine/types";
import { type FontKind, normalizeFontName } from "./fontname";
import { isOutOfMemory, noCopy } from "./mupdf-patch";
import { type LinesLayer, addLinesLayer } from "./ocr";
import { fillMissingPages } from "./pdf-fix";
import { forgetWords } from "./hyphen";
import type { HanRegion } from "./script-hint";
import * as M_background from "./engine/background";
import * as M_blocks from "./engine/blocks";
import * as M_fonts from "./engine/fonts";
import * as M_history from "./engine/history";
import * as M_lines from "./engine/lines";
import * as M_objects from "./engine/objects";
import * as M_pages from "./engine/pages";
import * as M_pdf_fonts from "./engine/pdf-fonts";
import * as M_preview from "./engine/preview";
import * as M_push from "./engine/push";
import * as M_render from "./engine/render";
import * as M_runs from "./engine/runs";
import * as M_scan_edit from "./engine/scan-edit";
import * as M_spacing from "./engine/spacing";
import * as M_spans from "./engine/spans";
import * as M_vertical from "./engine/vertical";
import * as M_write from "./engine/write";
export { shapeOps } from "./engine/shapes";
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
  spanCache = new Map<number, { spans: Span[]; fonts: mupdf.Font[]; boxes: Rect[][]; quads: mupdf.Quad[][]; origins: [number, number][][] }>();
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
  fontNameCache = new Map<number, { name: string; ps: string }>();
  fallbacks: { name: string; font: mupdf.Font; aliases: Set<string>; kind?: FontKind; weight?: number; region?: HanRegion; manual?: boolean }[] = [];
  /** 可以自動挑的備援字型（使用者自己選的字型除外） */
  get autoFallbacks() { return this.fallbacks.filter(f => !f.manual); }
  sizeMatchCache = new Map<string, number>();
  /** 完整字型寫過的字形 → 字（用來產生正確的 ToUnicode） */
  glyphNotes = new Map<mupdf.Font, Map<number, string>>();
  /** 這次修改用到、需要更新 ToUnicode 的字型物件 */
  dirtyFonts = new Map<number, mupdf.Font>();
  /** 這次開檔後寫進去的完整字型（物件編號 → 替代字型的名稱；不是替代字型就是空字串），字型說明用（見 fullFontRun） */
  addedFonts = new Map<number, string>();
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
  /** 進行中的群組（0＝沒有）：這段時間記下的修改共用一個編號，上一步一次復原整組 */
  group = 0;
  groupSeq = 0;
  /** 目前生效的頁面管理次數（旋轉、刪除、插入、搬移）：介面用來判斷之前辨識的文字位置還能不能用 */
  get pageOpCount() { return this.log.slice(0, this.pos).filter(e => e.kind === "page").length; }
  get canUndo() { return this.pos > 0; }
  /** 目前的修改清單裡有移動／刪除物件時，journal 和清單對不上，一律重放 */
  get canRedo() { return this.pos < this.log.length; }

  /** 原檔有幾個物件：改字時加的物件編號都在後面（存檔只縮小加進去的字型，見 save-fonts.ts） */
  private originalObjects = 0;
  /** 已註冊同名字型的 PDF 字型名稱（normalize 後） */
  hasExactFontFor(pdfFontName: string) { return this.fonts.some(f => f.exactFor === normalizeFontName(stripSubset(pdfFontName))); }

  // ---------------- 開檔 ----------------
  /**
   * 只檢查打不打得開（不是 PDF、有密碼、沒有頁面就丟同樣的錯誤），不換掉目前開著的檔案。
   * 介面在「捨棄未下載的修改？」之前先問這個：打不開的檔案不必先捨棄
   */
  check(bytes: Uint8Array) {
    const { buf, pdf } = this.openChecked(bytes);
    pdf.destroy();
    buf.destroy();
  }

  open(bytes: Uint8Array): { pageCount: number; hasText: boolean; cmaps: string[] } {
    const { buf, pdf, pageCount } = this.openChecked(bytes);
    this.doc?.destroy();
    this.original?.destroy();
    this.doc = pdf;
    this.originalObjects = pdf.countObjects();
    pdf.enableJournal();
    this.original = buf;
    this.log = []; this.pos = 0; this.group = 0; this.journalValid = true; this.freeExtraFonts();
    this.invalidate();
    // 整頁內文筆畫粗細量的是原圖：改字後不必重量（invalidate 不清），換檔才清
    this.scanBodyCache.clear(); this.glyphSrcCache.clear(); forgetWords(this); this.addedFonts.clear();
    this.dirty = false;
    let hasText = false;
    for (let i = 0; i < Math.min(pageCount, 5) && !hasText; i++) hasText = this.getSpans(i).length > 0;
    return { pageCount, hasText, cmaps: this.neededOrderings() };
  }

  /** 開檔並檢查（失敗時放掉已配置的記憶體再丟錯誤） */
  private openChecked(bytes: Uint8Array): { buf: mupdf.Buffer; pdf: mupdf.PDFDocument; pageCount: number } {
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
    return { buf, pdf, pageCount };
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
      subsetAddedFonts(copy, this.originalObjects);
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
type EngineMethods = typeof M_background & typeof M_blocks & typeof M_fonts & typeof M_history & typeof M_lines & typeof M_objects & typeof M_pages & typeof M_pdf_fonts & typeof M_preview & typeof M_push & typeof M_render & typeof M_runs & typeof M_scan_edit & typeof M_spacing & typeof M_spans & typeof M_vertical & typeof M_write;
export interface PdfEditorEngine extends EngineMethods {}
for (const mod of [M_background, M_blocks, M_fonts, M_history, M_lines, M_objects, M_pages, M_pdf_fonts, M_preview, M_push, M_render, M_runs, M_scan_edit, M_spacing, M_spans, M_vertical, M_write])
  for (const [name, fn] of Object.entries(mod)) Object.defineProperty(PdfEditorEngine.prototype, name, { value: fn, writable: true, configurable: true });
// </engine-methods>
