/**
 * 並排的內文欄（兩欄、三欄的論文、雜誌）。行依高度由上而下排列，左欄、右欄的行會一行隔一行交錯：
 * 只和「上一行」比的話，同一欄的行永遠接不起來，整頁沒有任何一段能自動重排（第十三輪，Muse、Duet 的兩欄檔都是）。
 * 先認出並排的欄，段落只在同一欄裡找上一行。都是純函式。
 *
 * 表格也有並排的欄，但不能把各列併成一段：所以每一欄都要有好幾行「像內文一樣寬」的行（表格的欄位多半是短字、數字）。
 */
import { sameColumnSize } from "./column-edge";

/** 判斷用的一行：起點、右緣、基線、字級 */
export interface ColumnLine { x: number; right: number; base: number; size: number }
/** 一欄：左右邊界、第一行與最後一行（寬的行）的基線、字級（往上下多看幾行用）、行的起點（左緣，加上段落首行縮排的位置） */
export interface Column { left: number; right: number; top: number; bottom: number; size: number; starts: number[] }

/** 像內文的行：至少 14 個字級寬（中文 14 個字、英文約 28 個字母） */
const WIDE = 14;
/** 一欄至少要有幾行這種行 */
const MIN_LINES = 3;
const near = (a: number, b: number, size: number) => Math.abs(a - b) <= Math.max(2, 0.2 * size);

/** 找出並排的欄；沒有並排的就回傳空陣列（一般單欄文件完全不受影響） */
export function sideBySideColumns(lines: ColumnLine[]): Column[] {
  const wide = lines.filter(l => l.right - l.x >= WIDE * l.size);
  // 同一個左緣、字級一樣的行是一組
  const groups: ColumnLine[][] = [];
  for (const l of [...wide].sort((a, b) => a.x - b.x)) {
    const g = groups.find(q => near(q[0].x, l.x, l.size) && sameColumnSize(q[0].size, l.size));
    if (g) g.push(l); else groups.push([l]);
  }
  const lefts = groups.filter(g => g.length >= MIN_LINES).map(g => g[0].x);
  const cols: Column[] = [];
  for (const g of groups) {
    // 橫跨到隔壁欄的行（跨欄的標題、摘要，或兩欄靠太近被併成一行的）不算這一欄的
    const own = g.filter(l => !lefts.some(x => x > l.x + WIDE * l.size && l.right > x + l.size));
    if (own.length < MIN_LINES) continue;
    const bases = own.map(l => l.base);
    cols.push({ left: g[0].x, right: Math.max(...own.map(l => l.right)), top: Math.min(...bases), bottom: Math.max(...bases), size: g[0].size, starts: [g[0].x] });
  }
  // 並排：左右不重疊、上下重疊的高度裡兩邊都有好幾行
  const rows = (c: Column, top: number, bottom: number) => wide.filter(l => near(l.x, c.left, l.size) && l.right <= c.right + 0.1 && l.base >= top - 1 && l.base <= bottom + 1).length;
  const beside = (a: Column, b: Column) => {
    const [l, r] = a.left < b.left ? [a, b] : [b, a];
    const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom);
    return l.right <= r.left + 0.5 * r.size && bottom > top && rows(a, top, bottom) >= MIN_LINES && rows(b, top, bottom) >= MIN_LINES;
  };
  return mergeNested(cols.filter(c => cols.some(o => o !== c && beside(c, o))));
}

/**
 * 同一欄裡字級不同的部分（圖說 8 pt、內文 9 pt）、縮排的首行，上面會各自成一組：左右範圍一樣或在裡面的併成同一欄。
 * 不併的話，圖說下面那一段的第一行算圖說那一欄、第二行起算內文那一欄，段落從第一行後面斷開
 */
function mergeNested(cols: Column[]): Column[] {
  const out: Column[] = [];
  for (const c of [...cols].sort((a, b) => (b.right - b.left) - (a.right - a.left))) {
    const o = out.find(q => c.left >= q.left - Math.max(2, 0.2 * c.size) && c.right <= q.right + 1.5 * q.size);
    if (!o) { out.push({ ...c, starts: [...c.starts] }); continue; }
    o.top = Math.min(o.top, c.top); o.bottom = Math.max(o.bottom, c.bottom); o.right = Math.max(o.right, c.right);
    o.size = Math.max(o.size, c.size); o.starts.push(...c.starts);
  }
  return out.sort((a, b) => a.left - b.left);
}

/** 這一行屬於哪一欄（欄的編號）：在欄的左右範圍內（標點可以突出一點）、上下多看幾行（標題、段落的最後一行）；不屬於任何一欄回傳 −1 */
export function columnOf(cols: Column[], l: ColumnLine): number {
  return cols.findIndex(c => l.x >= c.left - Math.max(2, 0.2 * l.size) && l.x < c.right && l.right <= c.right + 1.5 * c.size &&
    l.base >= c.top - 4 * c.size && l.base <= c.bottom + 4 * c.size);
}

/**
 * 兩欄靠得很近（行尾標點突出到欄外）時，左右兩欄同一個高度的字會被併成一行：
 * parts 是這一行裡每一段的起點 x，回傳要從第幾段切開（剛好從右邊那一欄的左緣開始、而且這一行是從左邊的欄開始的）；不用切回傳 −1
 */
export function columnBreak(cols: Column[], parts: number[], base: number, size: number): number {
  return parts.findIndex((x, k) => k > 0 && cols.some(c => c.starts.some(s => near(x, s, size)) && base >= c.top - 4 * c.size && base <= c.bottom + 4 * c.size && parts[0] < c.left - WIDE * size));
}
