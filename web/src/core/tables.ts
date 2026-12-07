/**
 * 從頁面上畫的框線找出表格（PDF 轉 Word 用）。
 *
 * 做法：收集頁面上的水平線與垂直線（描邊的線段、矩形邊框，以及當成線用的細長填色矩形），
 * 把互相接觸的線連成一組；有至少兩條橫線與兩條直線的一組就是一個表格。
 * 列的分界＝橫線的 y、欄的分界＝直線的 x；兩格之間少了分隔線就是合併儲存格。
 * 沒有框線的表格（只靠對齊排版）偵測不到，會照一般段落輸出。
 */
import * as mupdf from "mupdf";

interface Seg { p: number; a: number; b: number } // 水平線：p=y、a..b=x；垂直線：p=x、a..b=y
export interface TableCell { r: number; c: number; rowSpan: number; colSpan: number }
export interface FoundTable {
  /** 欄分界 x（由左到右）、列分界 y（由上到下） */
  xs: number[]; ys: number[];
  /** 每個合併後的儲存格（左上角的位置與跨幾列、幾欄） */
  cells: TableCell[];
  bbox: [number, number, number, number];
}

const TOL = 1.6; // 線的位置容許誤差（pt）

/** 收集頁面上的水平、垂直線段（頁面座標） */
function collectSegments(page: mupdf.Page): { H: Seg[]; V: Seg[] } {
  const H: Seg[] = [], V: Seg[] = [];
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    if (dy < 1.2 && dx > 4) H.push({ p: (y0 + y1) / 2, a: Math.min(x0, x1), b: Math.max(x0, x1) });
    else if (dx < 1.2 && dy > 4) V.push({ p: (x0 + x1) / 2, a: Math.min(y0, y1), b: Math.max(y0, y1) });
  };
  const tp = (m: mupdf.Matrix, x: number, y: number): [number, number] => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
  const walkSegments = (path: mupdf.Path, ctm: mupdf.Matrix) => {
    let start: [number, number] | null = null, cur: [number, number] | null = null;
    path.walk({
      moveTo(x, y) { start = cur = tp(ctm, x, y); },
      lineTo(x, y) { const p = tp(ctm, x, y); if (cur) add(cur[0], cur[1], p[0], p[1]); cur = p; },
      curveTo(_a, _b, _c, _d, x, y) { cur = tp(ctm, x, y); },
      closePath() { if (cur && start) add(cur[0], cur[1], start[0], start[1]); cur = start; },
    });
  };
  const dev = new mupdf.Device({
    strokePath(path, _s, ctm) { walkSegments(path, ctm); },
    fillPath(path, _e, ctm) {
      // 很多產生器用細長的填色矩形畫框線
      const pts: [number, number][] = [];
      path.walk({ moveTo: (x, y) => pts.push(tp(ctm, x, y)), lineTo: (x, y) => pts.push(tp(ctm, x, y)) });
      if (pts.length < 3 || pts.length > 6) return;
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (y1 - y0 < 2.5 && x1 - x0 > 4) H.push({ p: (y0 + y1) / 2, a: x0, b: x1 });
      else if (x1 - x0 < 2.5 && y1 - y0 > 4) V.push({ p: (x0 + x1) / 2, a: y0, b: y1 });
    },
  });
  try { page.run(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  return { H, V };
}

/** 排序後把相近的值合成一個 */
function uniq(values: number[]): number[] {
  const out: number[] = [];
  for (const v of [...values].sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > TOL * 1.5) out.push(v);
  return out;
}

/** 某個位置上，有沒有一條線蓋住 a..b 這一段的中間大部分 */
function covered(segs: Seg[], p: number, a: number, b: number): boolean {
  const len = b - a;
  let sum = 0;
  for (const s of segs) if (Math.abs(s.p - p) <= TOL) sum += Math.max(0, Math.min(b, s.b) - Math.max(a, s.a));
  return sum >= len * 0.6;
}

export function findTables(page: mupdf.Page): FoundTable[] {
  const { H, V } = collectSegments(page);
  if (H.length < 2 || V.length < 2) return [];
  // 互相接觸的線連成一組（聯集－查找）
  const all = [...H.map(s => ({ s, h: true })), ...V.map(s => ({ s, h: false }))];
  const parent = all.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < H.length; i++) for (let j = 0; j < V.length; j++) {
    const h = H[i], v = V[j];
    if (v.p >= h.a - TOL && v.p <= h.b + TOL && h.p >= v.a - TOL && h.p <= v.b + TOL) parent[find(i)] = find(H.length + j);
  }
  const groups = new Map<number, { H: Seg[]; V: Seg[] }>();
  all.forEach((it, i) => {
    const g = groups.get(find(i)) ?? { H: [], V: [] };
    (it.h ? g.H : g.V).push(it.s);
    groups.set(find(i), g);
  });
  const tables: FoundTable[] = [];
  for (const g of groups.values()) {
    if (g.H.length < 2 || g.V.length < 2) continue;
    const ys = uniq(g.H.map(s => s.p)), xs = uniq(g.V.map(s => s.p));
    if (ys.length < 2 || xs.length < 2) continue;
    const rows = ys.length - 1, cols = xs.length - 1;
    if (rows * cols < 2) continue;
    // 太扁、太窄的格子不像表格（例如只是一個方框或底線）
    if (Math.min(...ys.slice(1).map((y, k) => y - ys[k])) < 5 || Math.min(...xs.slice(1).map((x, k) => x - xs[k])) < 5) continue;
    // 每格往右、往下有沒有分隔線 → 合併儲存格
    const owner: number[][] = Array.from({ length: rows }, () => Array(cols).fill(-1));
    const cells: TableCell[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (owner[r][c] >= 0) continue;
      let colSpan = 1;
      while (c + colSpan < cols && !covered(g.V, xs[c + colSpan], ys[r], ys[r + 1])) colSpan++;
      let rowSpan = 1;
      while (r + rowSpan < rows && !covered(g.H, ys[r + rowSpan], xs[c], xs[c + colSpan])) rowSpan++;
      const id = cells.length;
      cells.push({ r, c, rowSpan, colSpan });
      for (let y = r; y < r + rowSpan; y++) for (let x = c; x < c + colSpan; x++) if (owner[y][x] < 0) owner[y][x] = id;
    }
    // 整個表格只有一格（只是一個外框）→ 不算表格
    if (cells.length < 2) continue;
    tables.push({ xs, ys, cells, bbox: [xs[0], ys[0], xs[xs.length - 1], ys[ys.length - 1]] });
  }
  return tables.sort((a, b) => a.bbox[1] - b.bbox[1]);
}

/** 點 (x, y) 落在表格的哪一格（合併後的儲存格編號）；不在表格內回傳 -1 */
export function cellAt(t: FoundTable, x: number, y: number): number {
  if (x < t.bbox[0] || x > t.bbox[2] || y < t.bbox[1] || y > t.bbox[3]) return -1;
  let c = t.xs.findIndex((v, k) => k > 0 && x <= v) - 1;
  let r = t.ys.findIndex((v, k) => k > 0 && y <= v) - 1;
  c = Math.max(0, c); r = Math.max(0, r);
  return t.cells.findIndex(cell => r >= cell.r && r < cell.r + cell.rowSpan && c >= cell.c && c < cell.c + cell.colSpan);
}
