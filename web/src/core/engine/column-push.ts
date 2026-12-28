/**
 * 兩欄排版往下推的範圍：改左欄只推左欄，右欄留在原位。
 * 以前切線以下整頁一起推：左欄加長一行，右欄從同一個高度斷開，標題和內文之間多出一段空白
 * （第十三輪，兩欄的段落能自動重排之後才會常遇到）。
 * 往下遇到橫跨兩欄的東西（整頁寬的表格、圖、下一節的內文）時，從那裡開始照舊整頁一起推。都是純函式。
 */
import type { Column } from "./column-layout";
import type { Rect } from "./types";

/** 只推左右在 left～right 之間的東西；limit 以下（橫跨兩欄的東西開始）整頁都推 */
export interface PushScope { left: number; right: number; limit: number }

/**
 * 修改的字（左右範圍 xs、下緣 cutY）在並排的某一欄裡時，回傳這一欄的範圍；單欄、或新字超出這一欄時回傳 null（整頁推）。
 * boxes：切線以下所有東西的範圍（用來找橫跨兩欄的）
 */
export function pushScope(cols: Column[], xs: readonly [number, number], cutY: number, boxes: readonly Rect[]): PushScope | null {
  const c = cols.find(q => xs[0] >= q.left - Math.max(2, 0.2 * q.size) && xs[1] <= q.right + 1.5 * q.size && cutY >= q.top - 4 * q.size && cutY <= q.bottom + 4 * q.size);
  if (!c) return null;
  // 欄和欄之間的空白各讓一點（標點可以突出到欄外），中間的分隔線不屬於任何一欄
  const gutterL = Math.max(...cols.filter(q => q.right <= c.left + 0.5 * c.size).map(q => q.right)), gutterR = Math.min(...cols.filter(q => q.left >= c.right - 0.5 * c.size).map(q => q.left));
  const left = Number.isFinite(gutterL) ? c.left - 0.4 * (c.left - gutterL) : -Infinity;
  const right = Number.isFinite(gutterR) ? c.right + 0.4 * (gutterR - c.right) : Infinity;
  if ((left === -Infinity && right === Infinity) || xs[0] < left || xs[1] > right) return null;
  const limit = Math.min(Infinity, ...boxes.filter(b => !(b[0] >= left && b[2] <= right) && !(b[2] <= left || b[0] >= right)).map(b => b[1]));
  return { left, right, limit };
}

/** 在別的欄、而且在橫跨兩欄的東西上面：留在原位 */
export const staysPut = (s: PushScope | null, b: Rect): boolean => !!s && (b[2] <= s.left || b[0] >= s.right) && b[1] < s.limit - 0.5;

/** 要塗除的範圍（cutY～bottom）：只推一欄時是這一欄，加上 limit 以下的整頁 */
export function pushedArea(s: PushScope | null, cutY: number, bottom: number, page: Rect): Rect[] {
  const full = (top: number): Rect => [page[0] - 1, top, page[2] + 1, bottom];
  if (!s) return [full(cutY)];
  return [[Math.max(s.left, page[0] - 1), cutY, Math.min(s.right, page[2] + 1), bottom], ...(s.limit < bottom ? [full(s.limit)] : [])];
}
