/** 幾何、顏色、矩陣與文字繪製順序 */
import * as mupdf from "mupdf";
import type { RGB, Rect } from "./types";

export const rgb255 = (c: RGB): [number, number, number] => [c[0] * 255, c[1] * 255, c[2] * 255];

export const BG_SCALE = 2;

/** 兩個範圍有重疊 */
export const overlaps = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** 圖片（單位正方形經 ctm 轉換）的外框 */
export function unitBox(ctm: mupdf.Matrix): Rect {
  const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
  return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
}

export function toRGB(c: number[]): RGB {
  if (c.length >= 4) { const [C, M, Y, K] = c; return [(1 - C) * (1 - K), (1 - M) * (1 - K), (1 - Y) * (1 - K)]; }
  if (c.length === 3) return [c[0], c[1], c[2]];
  if (c.length === 1) return [c[0], c[0], c[0]];
  return [0, 0, 0];
}

/**
 * 每個位置（字的原點）的字是第幾次 fillText 畫的（-1＝沒找到）：用來分辨兩層疊在一起的字哪一層在上面。
 * 頁面照一般方式跑一次，只記文字（不畫）
 */
export function textDrawOrder(page: mupdf.Page, points: [number, number][]): number[] {
  const out = points.map(() => -1);
  let n = 0;
  const dev = new mupdf.Device({
    fillText(text: mupdf.Text, ctm: mupdf.Matrix) {
      const call = n++;
      text.walk({
        showGlyph(_f: mupdf.Font, trm: mupdf.Matrix) {
          const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4], y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
          points.forEach((p, k) => { if (out[k] < 0 && Math.abs(p[0] - x) < 0.5 && Math.abs(p[1] - y) < 0.5) out[k] = call; });
        },
      });
    },
  } as unknown as ConstructorParameters<typeof mupdf.Device>[0]);
  try { page.run(dev, mupdf.Matrix.identity); } finally { dev.close(); dev.destroy?.(); }
  return out;
}

/** 矩陣相乘：先 a 再 b */
export function concat(a: mupdf.Matrix, b: mupdf.Matrix): mupdf.Matrix {
  return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
}

/** 字框的「右」邊（字框依序是左上、右上、左下、右下）在左邊的前面：翻到起點之後，寬度不變 */
export function flipBackwardQuad(q: mupdf.Quad, dir: [number, number]): mupdf.Quad {
  const along = (x: number, y: number) => x * dir[0] + y * dir[1];
  const d = along(q[0], q[1]) - along(q[2], q[3]);
  if (!(d > 0.01)) return q;
  const [ux, uy] = [dir[0] * d, dir[1] * d];
  return [q[0], q[1], q[0] + ux, q[1] + uy, q[4], q[5], q[4] + ux, q[5] + uy];
}
