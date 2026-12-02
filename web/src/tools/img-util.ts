// 圖片小工具（不依賴 PDF 引擎，編輯器與轉換工具共用）。

/** PDF 引擎能直接讀的格式（JPEG 直接放入不重新壓縮） */
export function nativeFormat(b: Uint8Array): boolean {
  const s = (o: number, ...v: number[]) => v.every((x, k) => b[o + k] === x);
  return s(0, 0xff, 0xd8) || s(0, 0x89, 0x50, 0x4e, 0x47) || s(0, 0x47, 0x49, 0x46) || s(0, 0x42, 0x4d) || s(0, 0x49, 0x49, 0x2a, 0) || s(0, 0x4d, 0x4d, 0, 0x2a);
}

/** 其他格式（WebP、HEIC、AVIF…）交給瀏覽器解碼，轉成 PNG */
export async function toPng(file: Blob): Promise<Uint8Array> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width; canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  bmp.close();
  return canvasPng(canvas);
}

export async function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("encode");
  return new Uint8Array(await blob.arrayBuffer());
}

/** 讀圖片檔：能直接用的原樣回傳，其他轉 PNG；同時回傳寬高 */
export async function readImage(file: Blob): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
  if (!nativeFormat(bytes)) bytes = await toPng(file);
  const bmp = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  const out = { bytes, width: bmp.width, height: bmp.height };
  bmp.close();
  return out;
}

/** 把畫布上有筆畫的部分裁出來（簽名用），回傳透明背景 PNG；沒有筆畫回傳 null */
export async function trimCanvas(canvas: HTMLCanvasElement, pad = 6): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext("2d")!.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { bytes: await canvasPng(out), width: out.width, height: out.height };
}
