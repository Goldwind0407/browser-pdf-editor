/** 形狀（直線、箭頭、方框、橢圓）的 PDF 繪圖指令 */
import type { ShapeKind } from "./types";

/** 箭頭頭部的長度（隨線寬變大） */
export function arrowHead(width: number): number { return Math.max(8, width * 4); }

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
