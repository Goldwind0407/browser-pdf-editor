/**
 * PDF 轉 Excel：把頁面上的文字依位置排成列與欄。
 *
 * - 有框線的表格（tables.ts 偵測得到）：照框線分格，一格一個儲存格（合併儲存格只填左上角）。
 * - 沒有框線、只靠對齊排版的報表（會計軟體印出的日記帳、分類帳大多是這種）：
 *   同一高度的字排成一列；再看所有列在水平方向的「空白通道」（每一列在那個 x 範圍都沒有字），通道就是欄的分界。
 * - 金額（1,234、(1,234)、-1,234.50、NT$100）轉成真正的數字，Excel 裡可以加總；有前導零的編號（0001）保留文字。
 * - 全部放在同一個工作表時，每頁重複的頁首、表頭（同樣位置、同樣內容）只保留第一次，頁碼列拿掉。
 *
 * 掃描檔沒有文字，要先用「OCR」工具辨識。
 */
import * as mupdf from "mupdf";
import { openPdf } from "./ops";
import { buildXlsx, type XlsxCell, type XlsxNumber, type XlsxSheet } from "./xlsx";
import { cellAt, findTables, type FoundTable } from "./tables";

interface Ch { c: string; x0: number; x1: number; y0: number; y1: number; size: number }
/** chars：這段的字（跨過欄界時照字的位置拆開用；單元測試直接給片段時可以沒有） */
interface Seg { text: string; x0: number; x1: number; y0: number; y1: number; chars?: Ch[] }
/** 一列（還沒分欄的文字片段，或已經分好格的表格列） */
type Item =
  | { kind: "free"; y0: number; y1: number; segs: Seg[] }
  | { kind: "table"; y0: number; y1: number; cells: XlsxCell[] };

const isCJK = (ch: string) => /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/.test(ch);
/** 兩段文字接起來：中日韓文字之間不加空白 */
const join = (a: string, b: string) => (!a ? b : isCJK(a[a.length - 1]) && isCJK(b[0]) ? a + b : `${a} ${b}`);

/** 金額、數量 → 數字；不像數字（或是 0001 這種編號）回傳 null */
export function parseNumber(raw: string): XlsxNumber | null {
  let s = raw.trim().replace(/\s+/g, "");
  if (!s || s.length > 30) return null;
  let neg = false;
  if (/^\(.+\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  else if (s.endsWith("-")) { neg = !neg; s = s.slice(0, -1); }
  s = s.replace(/^(NT\$|US\$|\$|＄|¥|￥|€|£)/i, "");
  if (!neg && s.startsWith("-")) { neg = true; s = s.slice(1); }
  // 歐洲寫法（西、葡、德、法）：點是千分位、逗號是小數點。「1.234,50」「1.234.567」「12,50」照歐洲寫法讀；
  // 「1.234」「1,234」兩種寫法都說得通，照原本的美式讀
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s) || /^\d{1,3}(\.\d{3}){2,}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "\u0000").replace(",", ".").replace(/\u0000/g, ",");
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s)) return null;
  const [int, frac = ""] = s.split(".");
  const digits = int.replace(/,/g, "");
  // 0001、00123 這種是編號，不是數字
  if (!int.includes(",") && digits.length > 1 && digits[0] === "0") return null;
  // 超過 15 位有效數字 Excel 存不準（帳號、條碼之類），留文字
  if (digits.replace(/^0+/, "").length + frac.length > 15) return null;
  const n = Number(digits + (frac ? "." + frac : ""));
  if (!Number.isFinite(n)) return null;
  const fmt: XlsxNumber["fmt"] = frac.length === 2 ? "dec" : !frac && int.includes(",") ? "int" : "plain";
  return { n: neg ? -n : n, fmt };
}

/** 頁面上所有橫書的字（頁面座標） */
function readChars(page: mupdf.Page): Ch[] {
  const st = page.toStructuredText("preserve-whitespace");
  const out: Ch[] = [];
  let horizontal = true;
  try {
    st.walk({
      beginLine(_b, _w, dir) { horizontal = Math.abs(dir[1]) < 0.2 && dir[0] > 0; },
      onChar(ch, _o, _f, size, q) {
        if (!horizontal) return;
        // 相容表意字（ToUnicode 常把「量」對應成 U+F97E 這類長得一樣的字）換成一般的字，Excel 裡才搜尋得到
        const c = /^[⺀-⿟豈-﫿]$/.test(ch) && [...ch.normalize("NFKC")].length === 1 ? ch.normalize("NFKC") : ch;
        out.push({ c, x0: Math.min(q[0], q[4]), x1: Math.max(q[2], q[6]), y0: Math.min(q[1], q[3]), y1: Math.max(q[5], q[7]), size });
      },
    });
  } finally { st.destroy(); }
  return out;
}

/** 依高度把字分成一行一行（同一條基線上的字，不管隔多遠都算同一行） */
function groupLines(chars: Ch[]): Ch[][] {
  const lines: { yc: number; h: number; chars: Ch[] }[] = [];
  for (const ch of [...chars].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1))) {
    const yc = (ch.y0 + ch.y1) / 2, h = ch.y1 - ch.y0;
    const cur = lines[lines.length - 1];
    if (cur && yc - cur.yc <= 0.45 * Math.max(cur.h, h)) { cur.chars.push(ch); cur.h = Math.max(cur.h, h); }
    else lines.push({ yc, h, chars: [ch] });
  }
  return lines.map(l => l.chars.sort((a, b) => a.x0 - b.x0));
}

/** 一行字 → 文字（字距大的地方補空白；中日韓文字之間不留空白，連續空白合成一個） */
function lineText(chars: Ch[]): string {
  let s = "", prev: Ch | null = null;
  for (const ch of chars) {
    if (/\s/.test(ch.c)) continue;
    if (prev && ch.x0 - prev.x1 > 0.2 * Math.min(prev.size, ch.size)) s += " ";
    s += ch.c;
    prev = ch;
  }
  return s.replace(/\s+/g, " ").replace(/(\S) (?=\S)/g, (m, a: string, off: number, all: string) => (isCJK(a) && isCJK(all[off + 2]) ? a : m)).trim();
}

/** 一行字依大間距切成片段（間距超過 0.8 個字寬＝不同欄） */
function segments(line: Ch[]): Seg[] {
  const segs: Seg[] = [];
  let cur: Ch[] = [];
  const flush = () => {
    if (!cur.length) return;
    const text = lineText(cur);
    if (text) segs.push({ text, x0: Math.min(...cur.map(c => c.x0)), x1: Math.max(...cur.map(c => c.x1)), y0: Math.min(...cur.map(c => c.y0)), y1: Math.max(...cur.map(c => c.y1)), chars: cur });
    cur = [];
  };
  let last: Ch | null = null;
  for (const ch of line) {
    if (/\s/.test(ch.c)) continue;
    if (last && ch.x0 - last.x1 > 0.8 * Math.max(last.size, ch.size, 4)) flush();
    cur.push(ch);
    last = ch;
  }
  flush();
  return segs;
}

/** 儲存格的值：像數字就轉數字 */
const value = (text: string): XlsxCell => (text ? parseNumber(text) ?? text : null);

/** 表格裡的字依格子收集，每格的多行用換行接起來 */
function tableRows(t: FoundTable, chars: Ch[]): Item[] {
  const byCell = new Map<number, Ch[]>();
  for (const ch of chars) {
    const id = cellAt(t, (ch.x0 + ch.x1) / 2, (ch.y0 + ch.y1) / 2);
    if (id < 0) continue;
    const list = byCell.get(id) ?? [];
    list.push(ch);
    byCell.set(id, list);
  }
  const cols = t.xs.length - 1;
  const rows: Item[] = [];
  for (let r = 0; r < t.ys.length - 1; r++) {
    const cells: XlsxCell[] = Array(cols).fill(null);
    t.cells.forEach((cell, id) => {
      if (cell.r !== r) return;
      const text = groupLines(byCell.get(id) ?? []).map(lineText).filter(Boolean).join("\n");
      cells[cell.c] = text.includes("\n") ? text : value(text);
    });
    // 空白列（表單上留著填寫的空格）不輸出
    if (cells.some(c => c !== null)) rows.push({ kind: "table", y0: t.ys[r], y1: t.ys[r + 1], cells });
  }
  return rows;
}

/** 一頁 → 由上而下的列 */
function readPage(page: mupdf.Page): { items: Item[]; chars: number; tables: number; height: number } {
  const b = page.getBounds();
  const chars = readChars(page);
  const tables = chars.length ? findTables(page) : [];
  const inTable = (ch: Ch) => {
    const x = (ch.x0 + ch.x1) / 2, y = (ch.y0 + ch.y1) / 2;
    return tables.findIndex(t => x >= t.bbox[0] && x <= t.bbox[2] && y >= t.bbox[1] && y <= t.bbox[3]);
  };
  const free: Ch[] = [];
  const perTable: Ch[][] = tables.map(() => []);
  for (const ch of chars) { const k = inTable(ch); if (k < 0) free.push(ch); else perTable[k].push(ch); }
  const items: Item[] = [];
  for (const line of groupLines(free)) {
    const segs = segments(line);
    if (segs.length) items.push({ kind: "free", y0: Math.min(...segs.map(s => s.y0)), y1: Math.max(...segs.map(s => s.y1)), segs });
  }
  tables.forEach((t, k) => items.push(...tableRows(t, perTable[k])));
  items.sort((p, q) => p.y0 - q.y0);
  return { items, chars: chars.filter(c => !/\s/.test(c.c)).length, tables: tables.length, height: b[3] - b[1] };
}

/**
 * 欄的分界：看有兩段以上文字的列，水平方向上哪些範圍（幾乎）沒有任何字蓋到。
 * 只有一段文字的列（標題、頁碼）不參與，免得一個長標題把所有欄併在一起。
 */
export function columnBreaks(rows: Seg[][]): number[] {
  const multi = rows.filter(r => r.length >= 2);
  if (!multi.length) return [];
  const all = multi.flat();
  const lo = Math.floor(Math.min(...all.map(s => s.x0))), hi = Math.ceil(Math.max(...all.map(s => s.x1)));
  const cov = new Uint16Array(hi - lo + 1);
  for (const s of all) for (let x = Math.floor(s.x0) - lo; x <= Math.ceil(s.x1) - lo; x++) cov[x]++;
  // 少數幾列的字跨過欄界（例如太長的摘要）也還算空白通道
  const tol = Math.floor(multi.length * 0.02);
  // 另外用「投票」：這個位置在多少列裡剛好落在兩段字之間（gap）、多少列裡壓在字上（hit）。
  // 發票上方的公司名稱、「買受人…日期…」那幾列會擋住底下表格的欄界；只要落在空隙的列夠多（3 列以上）、
  // 壓到字的列不超過一半，也算欄界（壓到的那幾列在 placeRow 會在字的空隙拆開）
  const gap = new Uint16Array(hi - lo + 1), hit = new Uint16Array(hi - lo + 1);
  for (const r of multi) {
    const segs = [...r].sort((a, b) => a.x0 - b.x0);
    segs.forEach((s, k) => {
      for (let x = Math.ceil(s.x0) - lo; x <= Math.floor(s.x1) - lo; x++) hit[x]++;
      const next = segs[k + 1];
      if (next) for (let x = Math.ceil(s.x1) - lo + 1; x < Math.floor(next.x0) - lo; x++) gap[x]++;
    });
  }
  const open = (x: number) => cov[x] <= tol || (gap[x] >= 3 && hit[x] * 2 <= gap[x]);
  const breaks: number[] = [];
  let start = -1;
  for (let x = 0; x < cov.length; x++) {
    if (open(x)) { if (start < 0) start = x; continue; }
    if (start > 0 && x - start >= 2) breaks.push(lo + (start + x) / 2);
    start = -1;
  }
  return breaks;
}

/** 已分好欄的片段 → 儲存格（同一格有兩段就接起來，例如字距拉開的「摘　　要」） */
function placeRow(segs: Seg[], breaks: number[]): XlsxCell[] {
  const texts: string[] = Array(breaks.length + 1).fill("");
  const colOf = (x: number) => breaks.filter(b => b < x + 0.5).length;
  for (const s of segs) {
    // 一段跨過欄界、而且欄界那裡字與字之間真的有空隙：照字的位置拆到兩欄（「雲端主機服務（年費） 1」→ 品名、數量）
    if (s.chars && breaks.some(b => b > s.x0 && b < s.x1)) {
      const parts: Ch[][] = [];
      let cur: Ch[] = [];
      for (const ch of s.chars) {
        const prev = cur[cur.length - 1];
        // 在字與字的空隙拆開，拆出來的下一段從另一欄開始才拆
        const cut = prev && ch.x0 - prev.x1 > 0.25 * Math.min(prev.size, ch.size) && colOf(ch.x0) !== colOf(Math.min(...cur.map(c => c.x0)));
        if (cut) { parts.push(cur); cur = []; }
        cur.push(ch);
      }
      parts.push(cur);
      if (parts.length > 1) {
        for (const part of parts) { const col = colOf(Math.min(...part.map(c => c.x0))); texts[col] = join(texts[col], lineText(part)); }
        continue;
      }
    }
    const col = colOf(s.x0);
    texts[col] = join(texts[col], s.text);
  }
  const cells = texts.map(value);
  while (cells.length && cells[cells.length - 1] === null) cells.pop();
  return cells;
}

const PAGE_NO = /^(第\s*\d+\s*[頁页](\s*[／/,，]?\s*共\s*\d+\s*[頁页])?|(page|p\.?)\s*\d+(\s*(of|\/)\s*\d+)?|\d+\s*\/\s*\d+|-\s*\d+\s*-|\d+)$/i;
const rowKey = (cells: XlsxCell[]) => cells.map(c => (c === null ? "" : typeof c === "string" ? c : String(c.n))).join("\t");

export interface ExcelOptions {
  /** single：全部頁面放同一個工作表；perPage：每頁一個工作表 */
  mode: "single" | "perPage";
  /** 每頁工作表的名稱，{n} 換成頁碼 */
  pageName?: string;
  sheetName?: string;
}
export interface ExcelResult { bytes: Uint8Array; pages: number; rows: number; chars: number; tables: number }

export function pdfToXlsx(bytes: Uint8Array, opt: ExcelOptions = { mode: "single" }): ExcelResult {
  const doc = openPdf(bytes);
  try {
    const pages = Array.from({ length: doc.countPages() }, (_, i) => {
      const page = doc.loadPage(i);
      try { return readPage(page); } finally { page.destroy(); }
    });
    const freeSegs = (p: ReturnType<typeof readPage>) => p.items.flatMap(it => (it.kind === "free" ? [it.segs] : []));
    const toRows = (p: ReturnType<typeof readPage>, breaks: number[]) =>
      p.items.map(it => ({ y: it.y0, single: it.kind === "free" && it.segs.length === 1, cells: it.kind === "free" ? placeRow(it.segs, breaks) : it.cells }));
    const sheets: XlsxSheet[] = [];
    let rowCount = 0;
    if (opt.mode === "perPage") {
      pages.forEach((p, i) => {
        const rows = toRows(p, columnBreaks(freeSegs(p))).map(r => r.cells);
        rowCount += rows.length;
        sheets.push({ name: (opt.pageName ?? "Page {n}").replace("{n}", String(i + 1)), rows });
      });
    } else {
      // 每頁版面相同（同一份報表）時，一起找欄界，各頁的欄才會對齊
      const breaks = columnBreaks(pages.flatMap(freeSegs));
      const rows: XlsxCell[][] = [];
      const firstPage: { y: number; key: string }[] = [];
      pages.forEach((p, i) => {
        for (const r of toRows(p, breaks)) {
          const key = rowKey(r.cells);
          const edge = r.y < p.height * 0.3 || r.y > p.height * 0.85;
          // 頁碼列（只有一段文字、在頁尾）不要
          if (pages.length > 1 && r.single && r.y > p.height * 0.85 && PAGE_NO.test(key.trim())) continue;
          if (i === 0) { if (edge) firstPage.push({ y: r.y, key }); }
          // 每頁重複的頁首、表頭、頁尾：同樣內容、同樣位置 → 只留第一頁的
          else if (edge && firstPage.some(f => f.key === key && Math.abs(f.y - r.y) <= 3)) continue;
          rows.push(r.cells);
        }
      });
      rowCount = rows.length;
      sheets.push({ name: opt.sheetName ?? "Sheet1", rows });
    }
    return {
      bytes: buildXlsx(sheets), pages: pages.length, rows: rowCount,
      chars: pages.reduce((n, p) => n + p.chars, 0), tables: pages.reduce((n, p) => n + p.tables, 0),
    };
  } finally { doc.destroy(); }
}
