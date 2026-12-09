/**
 * 浮水印的擺放位置：預覽（瀏覽器畫布）與實際輸出（process.ts）共用同一套計算，預覽看到的就是存出來的樣子。
 * 不引用任何其他模組（介面直接載入，不會把 PDF 引擎打包進來）。
 */

/** 九宮格位置、整頁重複（平鋪）、自訂（拖曳到的位置） */
export type WmPosition = "top-left" | "top" | "top-right" | "left" | "center" | "right" | "bottom-left" | "bottom" | "bottom-right" | "tile" | "custom";

export interface WmPlacement {
  position: WmPosition;
  /** 自訂位置：浮水印中心佔頁寬、頁高的比例（0–1，左上為原點） */
  x?: number; y?: number;
  /** 平鋪：相鄰兩個浮水印之間的空隙，佔浮水印（旋轉後外框）寬、高的比例 */
  gapX?: number; gapY?: number;
  /** 平鋪：每隔一列往右錯開半格 */
  stagger?: boolean;
}

/** 一頁最多放幾個（字很小、間距 0 時避免產生超大的檔案） */
export const WM_MAX_STAMPS = 1500;

/** 旋轉後的外框大小 */
export function rotatedBox(w: number, h: number, angleDeg: number) {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { bw: w * c + h * s, bh: w * s + h * c };
}

/**
 * 每個浮水印的中心點（頁面座標：左上為原點、y 向下；單位同 W、H）。
 * w、h：浮水印（旋轉前）的寬高；angleDeg：逆時針角度。
 */
export function wmCenters(W: number, H: number, w: number, h: number, angleDeg: number, p: WmPlacement): [number, number][] {
  const { bw, bh } = rotatedBox(w, h, angleDeg);
  if (p.position === "custom") return [[(p.x ?? 0.5) * W, (p.y ?? 0.5) * H]];
  if (p.position === "tile") {
    // 以頁面中心為準排成格子，頁面中間一定有一個完整的浮水印
    const stepX = Math.max(bw * (1 + Math.max(0, p.gapX ?? 0.5)), 1);
    const stepY = Math.max(bh * (1 + Math.max(0, p.gapY ?? 0.5)), 1);
    const R = Math.ceil((H / 2 + bh) / stepY) + 1, C = Math.ceil((W / 2 + bw) / stepX) + 1;
    const out: [number, number][] = [];
    for (let r = -R; r <= R; r++) {
      const y = H / 2 + r * stepY;
      if (Math.abs(y - H / 2) > H / 2 + bh / 2) continue;
      const shift = p.stagger && Math.abs(r) % 2 === 1 ? stepX / 2 : 0;
      for (let c = -C; c <= C; c++) {
        const x = W / 2 + c * stepX + shift;
        if (Math.abs(x - W / 2) > W / 2 + bw / 2) continue;
        out.push([x, y]);
        if (out.length >= WM_MAX_STAMPS) return out;
      }
    }
    return out;
  }
  // 九宮格：離頁邊留 6% 的邊距，用旋轉後的外框計算，斜放也不會超出頁面
  const m = Math.min(W, H) * 0.06;
  const pos = p.position;
  const col = pos.endsWith("left") ? 0 : pos.endsWith("right") ? 2 : 1;
  const row = pos.startsWith("top") ? 0 : pos.startsWith("bottom") ? 2 : 1;
  const cx = col === 0 ? m + bw / 2 : col === 2 ? W - m - bw / 2 : W / 2;
  const cy = row === 0 ? m + bh / 2 : row === 2 ? H - m - bh / 2 : H / 2;
  return [[cx, cy]];
}
