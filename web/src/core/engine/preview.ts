/** 引擎方法：預覽修改（照套用的流程寫入、畫出改到的範圍，再整個還原） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { type EditPreview, type EditRequest, EngineError, PreviewDone, type Rect } from "./types";

/** 預覽用：只畫頁面的一塊範圍（頁面座標），白底 RGBA */
export function renderRegion(this: PdfEditorEngine, page: mupdf.PDFPage, r: Rect, scale: number): EditPreview {
  // 太大時降低解析度（例如往下推要畫下半頁）
  const k = Math.min(1, Math.sqrt(12_000_000 / Math.max(1, (r[2] - r[0]) * (r[3] - r[1]) * scale * scale)));
  const s = scale * k;
  const x0 = Math.floor(r[0] * s), y0 = Math.floor(r[1] * s), x1 = Math.max(x0 + 1, Math.ceil(r[2] * s)), y1 = Math.max(y0 + 1, Math.ceil(r[3] * s));
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x0, y0, x1, y1], true);
  try {
    pix.clear(255);
    const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(s, s), pix);
    try { page.run(dev, mupdf.Matrix.identity); dev.close(); } finally { dev.destroy(); }
    return { rect: [x0 / s, y0 / s, x1 / s, y1 / s], width: x1 - x0, height: y1 - y0, data: new Uint8ClampedArray(pix.getPixels()), widths: [] };
  } finally { pix.destroy(); }
}

/**
 * 預覽修改的實際結果（原字型、往右推、往下推都和套用一樣）：照套用的流程寫入、畫出改到的範圍，再整個還原。
 * 回傳那塊範圍的圖（頁面座標＋像素）與每一行實際寫出的寬度（pt）；放不下等情況照常丟錯。
 */
export function previewEdit(this: PdfEditorEngine, i: number, id: number, req: EditRequest, opts: { line?: boolean; block?: boolean }, scale: number): EditPreview {
  this.previewing = { scale };
  try {
    if (opts.block) this.applyBlockEdit(i, id, req);
    else if (opts.line) this.applyLineEdit(i, id, req);
    else this.applyEdit(i, id, req);
    throw new EngineError("no-span", "預覽沒有產生結果");
  } catch (err) {
    if (err instanceof PreviewDone && this.previewing.out) return this.previewing.out;
    throw err;
  } finally {
    this.previewing = null;
  }
}
