import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { imagesToPdf, jpegOrientation, openPdf, renderImages } from "../src/core/ops";

const FIX = path.join(__dirname, "fixtures");

/** 產生 w×h 的測試圖：左上角紅色方塊，其餘白色 */
function makeImage(w: number, h: number, format: "jpg" | "png") {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  pix.clear(255);
  const px = pix.getPixels();
  for (let y = 0; y < h / 4; y++) for (let x = 0; x < w / 4; x++) { const o = (y * w + x) * 3; px[o] = 230; px[o + 1] = 0; px[o + 2] = 0; }
  const out = (format === "png" ? pix.asPNG() : pix.asJPEG(95)).slice();
  pix.destroy();
  return out;
}

/** 在 JPEG 開頭插入只含方向的 EXIF */
function withOrientation(jpg: Uint8Array, o: number, little = false) {
  const tiff = little
    ? [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0]
    : [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  return new Uint8Array([0xff, 0xd8, ...app1, ...jpg.slice(2)]);
}

/** 頁面某點的顏色（72 dpi） */
function colorAt(doc: mupdf.Document, page: number, fx: number, fy: number) {
  const p = doc.loadPage(page);
  const pix = p.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const w = pix.getWidth(), h = pix.getHeight();
  const x = Math.floor(fx * w), y = Math.floor(fy * h), px = pix.getPixels();
  const o = (y * w + x) * 3;
  const c = [px[o], px[o + 1], px[o + 2]];
  pix.destroy();
  return c;
}
const isRed = (c: number[]) => c[0] > 180 && c[1] < 80 && c[2] < 80;

describe("圖片轉 PDF", () => {
  it("讀 EXIF 方向（大端與小端）", () => {
    const jpg = makeImage(40, 20, "jpg");
    expect(jpegOrientation(jpg)).toBe(1);
    expect(jpegOrientation(withOrientation(jpg, 6))).toBe(6);
    expect(jpegOrientation(withOrientation(jpg, 8, true))).toBe(8);
    expect(jpegOrientation(makeImage(4, 4, "png"))).toBe(1);
  });

  it("頁面＝圖片大小、JPEG 不重新壓縮", () => {
    const jpg = makeImage(192, 96, "jpg");
    const doc = openPdf(imagesToPdf([{ bytes: jpg, name: "a.jpg" }, { bytes: makeImage(50, 100, "png"), name: "b.png" }], { pageSize: "fit", orientation: "auto", margin: 0 }));
    expect(doc.countPages()).toBe(2);
    const b = doc.loadPage(0).getBounds();
    expect(b[2] - b[0]).toBeCloseTo(144, 0); // 192 px @ 96 dpi = 2 吋
    expect(b[3] - b[1]).toBeCloseTo(72, 0);
    expect(isRed(colorAt(doc, 0, 0.05, 0.05))).toBe(true);
    expect(isRed(colorAt(doc, 0, 0.9, 0.9))).toBe(false);
    // JPEG 原檔直接放入（DCTDecode）
    const im = (doc.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("XObject").get("Im0");
    expect(im.get("Filter").asName()).toBe("DCTDecode");
    expect(im.readRawStream().asUint8Array().length).toBe(jpg.length);
  });

  it("EXIF 方向 6：轉正後變直式，紅角跑到右上", () => {
    const doc = openPdf(imagesToPdf([{ bytes: withOrientation(makeImage(200, 100, "jpg"), 6), name: "p.jpg", orientation: 6 }], { pageSize: "fit", orientation: "auto", margin: 0 }));
    const b = doc.loadPage(0).getBounds();
    expect(b[3] - b[1]).toBeGreaterThan(b[2] - b[0]);
    expect(isRed(colorAt(doc, 0, 0.92, 0.05))).toBe(true);
    expect(isRed(colorAt(doc, 0, 0.05, 0.05))).toBe(false);
  });

  it("A4、自動方向、邊界、置中", () => {
    const doc = openPdf(imagesToPdf([{ bytes: makeImage(400, 200, "png"), name: "w.png" }], { pageSize: "a4", orientation: "auto", margin: 36 }));
    const b = doc.loadPage(0).getBounds();
    expect(Math.round(b[2] - b[0])).toBe(842); // 橫圖 → 橫向 A4
    expect(Math.round(b[3] - b[1])).toBe(595);
    expect(colorAt(doc, 0, 0.02, 0.5)).toEqual([255, 255, 255]); // 邊界是白的
    const doc2 = openPdf(imagesToPdf([{ bytes: makeImage(400, 200, "png"), name: "w.png" }], { pageSize: "letter", orientation: "portrait", margin: 0 }));
    const b2 = doc2.loadPage(0).getBounds();
    expect([Math.round(b2[2] - b2[0]), Math.round(b2[3] - b2[1])]).toEqual([612, 792]);
  });

  it("不是圖片 → not-image", () => {
    expect(() => imagesToPdf([{ bytes: new Uint8Array([1, 2, 3, 4]), name: "x.jpg" }], { pageSize: "fit", orientation: "auto", margin: 0 })).toThrow(expect.objectContaining({ code: "not-image" }));
  });
});

describe("PDF 轉圖片", () => {
  it("JPG 與 PNG、解析度", () => {
    const doc = openPdf(fs.readFileSync(path.join(FIX, "multipage.pdf")));
    const jpgs = renderImages(doc, [0, 2], { format: "jpg", dpi: 144, quality: 85 });
    expect(jpgs.map(j => j.page)).toEqual([0, 2]);
    expect([...jpgs[0].bytes.slice(0, 2)]).toEqual([0xff, 0xd8]);
    const img = new mupdf.Image(jpgs[0].bytes);
    const b = doc.loadPage(0).getBounds();
    expect(img.getWidth()).toBe(Math.round((b[2] - b[0]) * 2));
    const [png] = renderImages(doc, [1], { format: "png", dpi: 72 });
    expect([...png.bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });
});
