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
import { overlaps, rgb255, toRGB, unitBox } from "./engine/geom";
import { SCAN_BODY_MIN, SCAN_BODY_SAMPLE, SCAN_BOLD_LATIN, SCAN_BOLD_REL, scanWeight } from "./engine/scan-style";
import { COMPLEX_SCRIPT, LIST_START, NO_END, NO_START, ZERO_WIDTH, isCJK, letterCount, mergePlans, needsShaping, scriptError, showOp, spaceEm, stripSubset, unsupportedPlan } from "./engine/text";
import { DESCENT, type EditPlan, type EditPreview, type EditRequest, EngineError, type FontSource, type GlyphLib, type GlyphSrc, LINE_HEIGHT, type LogEntry, type NewObject, type PageOp, type PdfFontInfo, type RGB, type Rect, type RegisteredFont, type Run, type ScanEditRequest, type ScanGlyph, type ScanLook, type ScanPlan, type ScanPos, type ShapeKind, type Span, type StyledRun, type SubsetCandidate, type TextBlock, type TextLine } from "./engine/types";
import { type FontKind, normalizeFontName } from "./fontname";
import { isOutOfMemory, noCopy } from "./mupdf-patch";
import { type LinesLayer, addLinesLayer } from "./ocr";
import { fillMissingPages } from "./pdf-fix";
import { eraseLine, guessKind, matchInkDetail, pasteGlyph } from "./scan";
import type { HanRegion } from "./script-hint";
import * as M_background from "./engine/background";
import * as M_fonts from "./engine/fonts";
import * as M_pdf_fonts from "./engine/pdf-fonts";
import * as M_preview from "./engine/preview";
import * as M_push from "./engine/push";
import * as M_render from "./engine/render";
import * as M_runs from "./engine/runs";
import * as M_spacing from "./engine/spacing";
import * as M_spans from "./engine/spans";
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
  verticalRuns(spans: Span[]): Span[][] {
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
  sameLine(a: Span, b: Span): boolean {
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
  styleNewText(line: TextLine, text: string, page?: number): number[] {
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
  resolveLineGroup(i: number, lineId: number, text: string, override: { size?: number; color?: RGB }) {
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
  applyVerticalEdit(i: number, lineId: number, req: EditRequest): EditPlan {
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
  singleSpanEdit(i: number, lineId: number, req: EditRequest): { spanId: number; text: string; bbox: Rect; origin?: [number, number] } | null {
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

  /** 這一頁的線條、色塊、圖片外框（判斷段落裡有沒有分數線、根號、底線、行內圖片） */
  artBoxes(i: number): { box: Rect; fill?: RGB }[] {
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
  continuesPara(i: number, g: TextLine[], l: TextLine): boolean {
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
  lineFull(i: number, prev: TextLine, next: TextLine, right: number): boolean {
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
  splitFull(i: number, g: TextLine[]): TextLine[][] {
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
  reflowable(i: number, g: TextLine[]): boolean {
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
  makeBlock(g: TextLine[], id: number): TextBlock {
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
  layoutBlock(i: number, b: TextBlock, text: string, o: { size?: number; color?: RGB; right?: number; rewriteAll?: boolean }) {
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
type EngineMethods = typeof M_background & typeof M_fonts & typeof M_pdf_fonts & typeof M_preview & typeof M_push & typeof M_render & typeof M_runs & typeof M_spacing & typeof M_spans & typeof M_write;
export interface PdfEditorEngine extends EngineMethods {}
for (const mod of [M_background, M_fonts, M_pdf_fonts, M_preview, M_push, M_render, M_runs, M_spacing, M_spans, M_write])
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
