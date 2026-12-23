import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { imagesToPdf, openPdf } from "../src/core/ops";
import { addPageNumbers, compress, encryption, protect, unlock, viewFrame, watermark } from "../src/core/process";

const FIX = path.join(__dirname, "fixtures");
const read = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));

/** 照片般的圖（漸層＋雜訊），PNG 很大、JPEG 小很多 */
function photo(w: number, h: number, alpha = false) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], alpha);
  const px = pix.getPixels(), n = alpha ? 4 : 3;
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * n;
    px[o] = (x / w) * 255 * 0.8 + rnd() * 50; px[o + 1] = (y / h) * 200 + rnd() * 50; px[o + 2] = 120 + rnd() * 60;
    if (alpha) px[o + 3] = x < w / 2 ? 255 : 128;
  }
  const out = pix.asPNG().slice();
  pix.destroy();
  return out;
}
const textOf = (doc: mupdf.Document, i: number) => doc.loadPage(i).toStructuredText("").asText();
/** 頁面看起來的樣子（72 dpi），回傳某點顏色 */
function colorAt(doc: mupdf.Document, page: number, fx: number, fy: number) {
  const pix = doc.loadPage(page).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const w = pix.getWidth(), h = pix.getHeight(), px = pix.getPixels();
  const o = (Math.floor(fy * h) * w + Math.floor(fx * w)) * 3;
  const c = [px[o], px[o + 1], px[o + 2]];
  pix.destroy();
  return c;
}
type Line = { text: string; bbox: { x: number; y: number; w: number; h: number } };
const linesOf = (doc: mupdf.Document, i: number): Line[] =>
  JSON.parse(doc.loadPage(i).toStructuredText("").asJSON()).blocks.flatMap((b: { lines?: Line[] }) => b.lines ?? []);
const blackPng = (w: number, h: number) => {
  const p = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  p.clear(0);
  const out = p.asPNG().slice(); p.destroy();
  return out;
};

describe("壓縮", () => {
  it("大圖重新存成 JPEG，檔案明顯變小、頁面還在", () => {
    const src = imagesToPdf([{ bytes: photo(1800, 1200), name: "a.png" }, { bytes: photo(600, 400, true), name: "b.png" }], { pageSize: "fit", orientation: "auto", margin: 0 });
    const r = compress(src, "medium");
    expect(r.before).toBe(src.length);
    expect(r.after).toBeLessThan(r.before * 0.5);
    expect(r.images).toBe(2);
    const doc = openPdf(r.bytes);
    expect(doc.countPages()).toBe(2);
    const im = (doc.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("XObject").get("Im0");
    expect(im.get("Filter").asName()).toBe("DCTDecode");
    expect(im.get("Width").asNumber()).toBe(1600);
    // 有透明度的圖：SMask 保留
    const im2 = (doc.loadPage(1) as mupdf.PDFPage).getObject().get("Resources").get("XObject").get("Im0");
    expect(im2.get("SMask").isNull()).toBe(false);
    // 頁面尺寸不變
    const b = doc.loadPage(0).getBounds(), sb = openPdf(src).loadPage(0).getBounds();
    expect(Math.round(b[2] - b[0])).toBe(Math.round(sb[2] - sb[0]));
  });

  it("沒東西可壓 → 不會比原檔大", () => {
    const src = read("basic.pdf");
    const r = compress(src, "high");
    expect(r.after).toBeLessThanOrEqual(src.length);
    expect(textOf(openPdf(r.bytes), 0)).toContain("報價單");
  });
});

describe("壓縮：字型只留用到的字", () => {
  /** 內嵌整套思源黑體（約 7 MB）、只用到幾個字的 PDF */
  function fullFontPdf() {
    const doc = new mupdf.PDFDocument();
    const f = new mupdf.Font("TC", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"))));
    const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F", doc.addFont(f)); res.put("Font", fonts);
    const hex = [..."整套字型只用到幾個字"].map(c => f.encodeCharacter(c.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    doc.insertPage(-1, doc.addPage([0, 0, 300, 200], 0, res, `BT /F 18 Tf 10 150 Td <${hex}> Tj ET`));
    return doc.saveToBuffer("").asUint8Array().slice();
  }
  it("純文字 PDF 也會明顯變小，文字不變", () => {
    const src = fullFontPdf();
    expect(src.length).toBeGreaterThan(5_000_000);
    const r = compress(src, "low");
    expect(r.fonts).toBe(true);
    expect(r.after).toBeLessThan(200_000);
    expect(openPdf(r.bytes).loadPage(0).toStructuredText("").asText()).toContain("整套字型只用到幾個字");
  });
  it("有表單欄位時不動字型（之後在欄位打新字還用得到）", () => {
    const r = compress(read("form.pdf"), "low");
    expect(r.fonts).toBe(false);
  });
});

describe("浮水印", () => {
  it("置中、半透明、旋轉頁面也正", () => {
    const png = blackPng(100, 20);
    for (const f of ["multipage.pdf", "rotated.pdf"]) {
      const doc = openPdf(watermark(read(f), { image: png, widthRatio: 0.5, opacity: 0.5, angle: 0, position: "center" }));
      const mid = colorAt(doc, 0, 0.5, 0.5);
      expect(mid[0]).toBeGreaterThan(100); expect(mid[0]).toBeLessThan(160); // 黑色 50% → 灰
      // 浮水印是橫的：中心左邊（寬 50% 內）有，中心上方 20% 處沒有
      expect(colorAt(doc, 0, 0.3, 0.5)[0]).toBeLessThan(160);
      expect(colorAt(doc, 0, 0.5, 0.3)[0]).toBeGreaterThan(200);
      if (f === "multipage.pdf") expect(textOf(doc, 0)).toContain("Page 1 heading");
    }
  });

  it("只加在指定頁、平鋪", () => {
    const doc = openPdf(watermark(read("multipage.pdf"), { image: blackPng(40, 10), width: 100, opacity: 1, angle: 45, position: "tile", pages: [1] }));
    const xobjs = (i: number) => { const ks: string[] = []; (doc.loadPage(i) as mupdf.PDFPage).getObject().getInheritable("Resources").get("XObject").forEach((_v: unknown, k: string | number) => ks.push(String(k))); return ks; };
    expect(xobjs(0).some(k => k.startsWith("Wm"))).toBe(false);
    expect(xobjs(1).some(k => k.startsWith("Wm"))).toBe(true);
    expect(textOf(doc, 1)).toContain("Page 2 heading");
  });
});

describe("浮水印位置", () => {
  it("九宮格、自訂位置（旋轉頁面以看到的方向為準）", () => {
    const png = blackPng(60, 20);
    for (const f of ["multipage.pdf", "rotated.pdf"]) {
      // 左上角：寬 60pt 的黑塊，離邊 6%
      let doc = openPdf(watermark(read(f), { image: png, width: 60, opacity: 1, angle: 0, position: "top-left" }));
      const b = doc.loadPage(0).getBounds(), W = b[2] - b[0], H = b[3] - b[1], m = Math.min(W, H) * 0.06;
      expect(colorAt(doc, 0, (m + 30) / W, (m + 10) / H)[0], f).toBeLessThan(60);
      expect(colorAt(doc, 0, 0.5, 0.5)[0], f).toBeGreaterThan(200);
      // 自訂：x 80%、y 25%（由上往下）
      doc = openPdf(watermark(read(f), { image: png, width: 60, opacity: 1, angle: 0, position: "custom", x: 0.8, y: 0.25 }));
      expect(colorAt(doc, 0, 0.8, 0.25)[0], f).toBeLessThan(60);
      expect(colorAt(doc, 0, 0.2, 0.75)[0], f).toBeGreaterThan(200);
    }
  });

  it("平鋪的間距：間距大，放的數量少", () => {
    const count = (gap: number) => {
      const doc = openPdf(watermark(read("multipage.pdf"), { image: blackPng(40, 10), width: 80, opacity: 0.5, angle: 30, position: "tile", gapX: gap, gapY: gap, pages: [0] }));
      const buf = (doc.loadPage(0) as mupdf.PDFPage).getObject().get("Contents");
      const last = buf.isArray() ? buf.get(buf.length - 1) : buf;
      return (last.readStream().asString().match(/ Do Q/g) ?? []).length;
    };
    expect(count(2)).toBeLessThan(count(0.2));
    expect(count(2)).toBeGreaterThan(0);
  });
});

describe("頁碼", () => {
  it("格式、起始號碼、指定頁、位置", () => {
    const doc = openPdf(addPageNumbers(read("multipage.pdf"), { format: "Page {n} of {total}", position: "bottom-right", size: 10, margin: 30, start: 1, pages: [1, 2, 3] }));
    expect(textOf(doc, 0)).not.toContain("Page 1 of");
    expect(textOf(doc, 1)).toContain("Page 1 of 3");
    expect(textOf(doc, 3)).toContain("Page 3 of 3");
    const line = linesOf(doc, 1).find(l => l.text.includes("of 3"))!;
    const b = doc.loadPage(1).getBounds();
    expect(line.bbox.x).toBeGreaterThan((b[2] - b[0]) / 2);
    expect(line.bbox.y).toBeGreaterThan((b[3] - b[1]) * 0.8);
  });

  it("旋轉 90 度的頁面：頁碼在畫面上是橫的、在下方", () => {
    const rot = openPdf(addPageNumbers(read("rotated.pdf"), { format: "- {n} -", position: "bottom-center", size: 12, margin: 20, start: 5 }));
    expect(textOf(rot, 0)).toContain("- 5 -");
    const l = linesOf(rot, 0).find(x => x.text.includes("5"))!;
    expect(l.bbox.w).toBeGreaterThan(l.bbox.h);
    const pb = rot.loadPage(0).getBounds();
    expect(l.bbox.y).toBeGreaterThan((pb[3] - pb[1]) * 0.8);
  });

  it("格式沒有 {n} → 錯誤", () => {
    expect(() => addPageNumbers(read("basic.pdf"), { format: "x", position: "bottom-center", size: 10, margin: 20, start: 1 })).toThrow(expect.objectContaining({ code: "bad-input" }));
  });
});

describe("加密與解除", () => {
  it("AES-256：要密碼才能開、限制複製；解除後不用密碼", () => {
    const pw = "pa ss!密";
    const locked = protect(read("basic.pdf"), { userPassword: pw, allowCopy: false });
    expect(encryption(locked)).toEqual({ encrypted: true, needsPassword: true });
    const d = mupdf.Document.openDocument(locked, "application/pdf");
    expect(d.authenticatePassword("wrong")).toBe(0);
    expect(d.authenticatePassword(pw)).not.toBe(0);
    expect(d.hasPermission("copy")).toBe(false);
    expect(d.hasPermission("print")).toBe(true);
    expect(() => unlock(locked, "wrong")).toThrow(expect.objectContaining({ code: "bad-password" }));
    const open = unlock(locked, pw);
    expect(encryption(open)).toEqual({ encrypted: false, needsPassword: false });
    expect(textOf(openPdf(open), 0)).toContain("報價單");
  });

  it("沒有限制時擁有者密碼＝開啟密碼；密碼不能有逗號", () => {
    const locked = protect(read("basic.pdf"), { userPassword: "abc" });
    const d = mupdf.Document.openDocument(locked, "application/pdf");
    expect(d.authenticatePassword("abc")).toBe(6); // 同時是使用者與擁有者
    expect(() => protect(read("basic.pdf"), { userPassword: "a,b" })).toThrow(expect.objectContaining({ code: "bad-input" }));
  });

  it("用其他工具加密的檔、沒加密的檔", () => {
    expect(encryption(read("encrypted.pdf"))).toEqual({ encrypted: true, needsPassword: true });
    expect(openPdf(unlock(read("encrypted.pdf"), "5678")).countPages()).toBe(1); // 擁有者密碼也行
    expect(() => unlock(read("basic.pdf"), "")).toThrow(expect.objectContaining({ code: "not-encrypted" }));
  });
});

it("viewFrame：旋轉 90 度的頁面寬高對調", () => {
  const doc = openPdf(read("rotated.pdf"));
  const f = viewFrame(doc.loadPage(0) as mupdf.PDFPage);
  const b = doc.loadPage(0).getBounds();
  expect(Math.round(f.width)).toBe(Math.round(b[2] - b[0]));
  expect(Math.round(f.height)).toBe(Math.round(b[3] - b[1]));
});

describe("壓縮：掃描檔不能變白（12/14 Duet B1）", () => {
  /** 近乎全白、已經是低品質 JPEG 的掃描頁：重新壓縮不會更小，原圖要原樣保留 */
  function scanPdf() {
    const w = 1240, h = 1754;
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
    pix.clear(250);
    const px = pix.getPixels();
    // 幾行「字」：深色細橫條
    for (let line = 0; line < 20; line++) for (let y = 200 + line * 60; y < 214 + line * 60; y++) for (let x = 150; x < 1050; x++) if ((x >> 3) % 3) { const o = (y * w + x) * 3; px[o] = px[o + 1] = px[o + 2] = 20; }
    const jpg = pix.asJPEG(30).slice(); pix.destroy();
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), xo = doc.newDictionary();
    xo.put("Im0", doc.addImage(new mupdf.Image(jpg)));
    res.put("XObject", xo);
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, "q 595 0 0 842 0 0 cm /Im0 Do Q"));
    return doc.saveToBuffer("").asUint8Array().slice();
  }
  const darkPixels = (bytes: Uint8Array) => {
    const pm = openPdf(bytes).loadPage(0).toPixmap(mupdf.Matrix.scale(0.5, 0.5), mupdf.ColorSpace.DeviceGray, false);
    let n = 0; for (const v of pm.getPixels()) if (v < 128) n++;
    return n;
  };
  it.each(["low", "medium", "high"] as const)("%s：頁面內容還在", level => {
    const src = scanPdf();
    const before = darkPixels(src);
    expect(before).toBeGreaterThan(1000);
    const r = compress(src, level);
    expect(darkPixels(r.bytes)).toBeGreaterThan(before * 0.8);
    expect(r.after).toBeGreaterThan(src.length * 0.3);
  });
});
