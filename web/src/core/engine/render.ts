/** 引擎方法：畫頁面（RGBA／RGB／PNG）與圖片外框 */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import type { Rect } from "./types";

/** 渲染成 RGBA（給 canvas 用） */
/**
 * 畫面用的倍率上限：頁面大到離譜（損壞或刻意做的 MediaBox）時 MuPDF 會直接失敗（Overly large image），
 * 瀏覽器畫布也放不下（iOS Safari 上限約 1600 萬像素）。畫面的 CSS 大小另外設定，所以只是畫得比較粗，位置不受影響。
 */
export function capScale(this: PdfEditorEngine, page: mupdf.Page, scale: number): number {
  const [x0, y0, x1, y1] = page.getBounds();
  const w = Math.max(1, x1 - x0) * scale, h = Math.max(1, y1 - y0) * scale;
  const k = Math.min(1, 16384 / w, 16384 / h, Math.sqrt(16_000_000 / (w * h)));
  return scale * k;
}

export function renderRGBA(this: PdfEditorEngine, i: number, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
  const page = this.requireDoc().loadPage(i);
  const s = this.capScale(page, scale);
  const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, true);
  try {
    const data = new Uint8ClampedArray(pix.getPixels());
    // MuPDF 的 RGBA 是預乘透明度的，瀏覽器的 ImageData 不是：半透明的邊（例如改字補的白底邊緣）會變成灰線。還原成一般的 RGBA
    for (let k = 0; k < data.length; k += 4) {
      const a = data[k + 3];
      if (a === 255 || a === 0) continue;
      const m = 255 / a;
      data[k] *= m; data[k + 1] *= m; data[k + 2] *= m;
    }
    return { width: pix.getWidth(), height: pix.getHeight(), data };
  } finally { pix.destroy(); } // 立刻釋放 WASM 記憶體，不等垃圾回收
}

/**
 * 頁面上的圖片範圍（頁面座標，裁到頁面內；太小的圖示、裝飾不算）：
 * 有文字又有大張圖片的頁（例如 Canva 匯出、表格做成圖片的講義），介面提供「辨識圖片裡的文字」
 */
export function imageBoxes(this: PdfEditorEngine, i: number): Rect[] {
  const page = this.requireDoc().loadPage(i);
  const pb = page.getBounds();
  const area = Math.max(1, (pb[2] - pb[0]) * (pb[3] - pb[1]));
  const out: Rect[] = [];
  const add = (ctm: mupdf.Matrix) => {
    const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
    const b: Rect = [Math.max(pb[0], Math.min(...pts.map(p => p[0]))), Math.max(pb[1], Math.min(...pts.map(p => p[1]))),
      Math.min(pb[2], Math.max(...pts.map(p => p[0]))), Math.min(pb[3], Math.max(...pts.map(p => p[1])))];
    if (b[2] > b[0] && b[3] > b[1] && (b[2] - b[0]) * (b[3] - b[1]) >= area * 0.01) out.push(b);
  };
  const dev = new mupdf.Device({ fillImage(_im, ctm) { add(ctm); } });
  try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  return out;
}

/** 整頁 RGB（白底、每個像素 3 個位元組、沒有列間補齊）：給辨識文字用 */
export function renderRGB(this: PdfEditorEngine, i: number, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
  const page = this.requireDoc().loadPage(i);
  const s = this.capScale(page, scale);
  const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false);
  try {
    const w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride(), src = pix.getPixels();
    const data = new Uint8ClampedArray(w * h * 3);
    for (let y = 0; y < h; y++) data.set(src.subarray(y * stride, y * stride + w * 3), y * w * 3);
    return { width: w, height: h, data };
  } finally { pix.destroy(); }
}

export function renderPNG(this: PdfEditorEngine, i: number, scale: number): Uint8Array {
  const page = this.requireDoc().loadPage(i);
  const s = this.capScale(page, scale);
  const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false);
  try { return Uint8Array.from(pix.asPNG()); } finally { pix.destroy(); }
}
