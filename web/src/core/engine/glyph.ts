/** 字形量測（有沒有筆畫、筆畫範圍）、Type1 字形名稱、讀串流 */
import * as mupdf from "mupdf";

/** 字形是否真的有筆畫：畫到小畫布上看有沒有墨跡（子集字型常保留空字形位置） */
export function glyphHasInk(font: mupdf.Font, gid: number): boolean {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 64, 64], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [56, 0, 0, -56, 4, 52], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  return pix.getPixels().some(v => v < 250);
}

/**
 * 仿粗體的描邊寬度（佔字級的比例）：原字型比替代字型粗 150 以上才加（W5 對一般粗細差不多，不加）。
 * 粗 300（例如 W7 對 Regular）約 3%，最多 4.5%。
 */
export function fauxBoldFor(want: number | undefined, have: number | undefined): number {
  const diff = (want ?? 400) - (have ?? 400);
  if (diff < 150) return 0;
  return Math.min(0.045, (diff / 300) * 0.03);
}

/** 字形筆畫的左右範圍（以 em 計，原點是字的起點）；沒有筆畫回傳 null */
export const inkXCache = new WeakMap<mupdf.Font, Map<number, [number, number] | null>>();
export function glyphInkX(font: mupdf.Font, gid: number): [number, number] | null {
  let m = inkXCache.get(font);
  if (!m) { m = new Map(); inkXCache.set(font, m); }
  if (m.has(gid)) return m.get(gid)!;
  const W = 260, S = 100, X0 = 30;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, W, 140], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [S, 0, 0, -S, X0, 110], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  const px = pix.getPixels(), w = pix.getWidth(), h = pix.getHeight();
  let l = -1, r = -1;
  for (let x = 0; x < w; x++) {
    let ink = false;
    for (let y = 0; y < h; y++) if (px[y * w + x] < 160) { ink = true; break; }
    if (ink) { if (l < 0) l = x; r = x + 1; }
  }
  const out: [number, number] | null = l < 0 ? null : [(l - X0) / S, (r - X0) / S];
  m.set(gid, out);
  return out;
}

/** 字形筆畫的實際高度（像素，字級 100、畫布 140）：比較原字型與替代字型的字面大小用 */
export function glyphInkHeight(font: mupdf.Font, gid: number): number {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 140, 140], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [100, 0, 0, -100, 10, 110], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  const px = pix.getPixels(), w = pix.getWidth(), h = pix.getHeight();
  let top = -1, bottom = -1;
  for (let y = 0; y < h; y++) {
    let ink = false;
    for (let x = 0; x < w; x++) if (px[y * w + x] < 128) { ink = true; break; }
    if (ink) { if (top < 0) top = y; bottom = y; }
  }
  pix.destroy();
  return top < 0 ? 0 : bottom - top + 1;
}

/**
 * 讀串流內容，讀完立刻釋放 WASM 緩衝區。不釋放的話要等 JS 垃圾回收，
 * 而 WASM 用量不會觸發垃圾回收：每次修改都重讀字型檔，記憶體一直漲（大檔反覆修改幾百次會用光）。
 */
export function streamBytes(o: mupdf.PDFObject): Uint8Array {
  const b = o.readStream();
  try { return b.asUint8Array().slice(); } finally { b.destroy(); }
}
export function streamText(o: mupdf.PDFObject): string {
  const b = o.readStream();
  try { return b.asString(); } finally { b.destroy(); }
}

/** Type1 字型：CharSet（字形名稱清單）與 /Encoding /Differences（字碼 → 字形名稱）；缺任何一個就回傳 undefined */
export function type1NamesOf(fd: mupdf.PDFObject, font: mupdf.PDFObject): { charSet: Set<string>; byCode: Map<number, string> } | undefined {
  const cs = fd.get("CharSet");
  if (!cs.isString()) return undefined;
  const charSet = new Set(cs.asString().split("/").map(n => n.trim()).filter(Boolean));
  const diff = font.get("Encoding").get("Differences");
  if (!charSet.size || !diff.isArray()) return undefined;
  const byCode = new Map<number, string>();
  let code = 0;
  for (let k = 0; k < diff.length; k++) {
    const v = diff.get(k);
    if (v.isNumber()) code = v.asNumber();
    else if (v.isName()) byCode.set(code++, v.asName());
  }
  return byCode.size ? { charSet, byCode } : undefined;
}
