import { describe, it, expect, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { createWorker, OEM, type Worker } from "tesseract.js";
import { applyLayers, joinCjkSpaces, pageHasText } from "../src/core/ocr";
import { openPdf } from "../src/core/ops";

const OCR = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "ocr.pdf")));
const LANG = path.join(__dirname, "../public/ocr/lang");
const DPI = 200;
let worker: Worker | null = null;
afterAll(async () => { await worker?.terminate(); });

/** 和瀏覽器版相同的流程：畫成圖 → Tesseract 產生只有文字的 PDF */
async function layerFor(doc: mupdf.PDFDocument, page: number) {
  worker ??= await createWorker(["eng", "chi_tra"], OEM.LSTM_ONLY, { langPath: LANG, gzip: true, cacheMethod: "none" });
  await worker.setParameters({ user_defined_dpi: String(DPI) });
  const pix = doc.loadPage(page).toPixmap(mupdf.Matrix.scale(DPI / 72, DPI / 72), mupdf.ColorSpace.DeviceRGB, false, true);
  const png = Buffer.from(pix.asPNG());
  pix.destroy();
  const r = await worker.recognize(png, { pdfTitle: "", pdfTextOnly: true }, { pdf: true, text: true });
  return { pdf: new Uint8Array(r.data.pdf!), text: r.data.text };
}
const raw = (b: Uint8Array, i: number) => mupdf.Document.openDocument(b, "application/pdf").loadPage(i).toStructuredText("").asText();
const text = (b: Uint8Array, i: number) => raw(b, i).replace(/\s+/g, "");

describe("OCR", () => {
  it("中日韓字之間的空白拿掉（寬度比例跟著加大），英文單字之間保留", () => {
    const c = "100 Tz [ <53F00020> ] TJ 32 0 Td 90 Tz [ <53175E020020> ] TJ 41 0 Td 80 Tz [ <0041004200200043> ] TJ";
    expect(joinCjkSpaces(c)).toBe("200 Tz [ <53F0> ] TJ 32 0 Td 90 Tz [ <53175E020020> ] TJ 41 0 Td 80 Tz [ <0041004200200043> ] TJ");
  });

  it("掃描頁沒有文字；一般頁有", () => {
    expect(pageHasText(openPdf(OCR), 0)).toBe(false);
    expect(pageHasText(openPdf(new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "basic.pdf")))), 0)).toBe(true);
  });

  it("辨識後加上文字層：英文、中文都搜尋得到，位置對得上；原本的圖不變", async () => {
    const src = openPdf(OCR);
    const l0 = await layerFor(src, 0);
    const l1 = await layerFor(src, 1);
    expect(l0.text).toContain("Invoice");
    const out = applyLayers(OCR, [{ page: 0, pdf: l0.pdf }, { page: 1, pdf: l1.pdf }]);
    const d = mupdf.Document.openDocument(out, "application/pdf");
    for (const p of [0, 1]) {
      expect(text(out, p)).toContain("Invoicenumber2024-117");
      expect(text(out, p)).toContain("3,480");
      expect(raw(out, p)).toMatch(/台北市信義區/); // 中文字之間沒有多餘的空白，搜尋得到
    }
    // 第 1 頁：「Invoice」在左上方（原圖 x≈72、y≈100 pt 附近）
    const hit = d.loadPage(0).search("Invoice", "")[0][0];
    expect(Math.min(hit[0], hit[4])).toBeGreaterThan(55); expect(Math.min(hit[0], hit[4])).toBeLessThan(90);
    expect(Math.min(hit[1], hit[3])).toBeGreaterThan(80); expect(Math.min(hit[1], hit[3])).toBeLessThan(125);
    // 第 2 頁（/Rotate 90 轉正的掃描）：畫面上的位置和第 1 頁一樣在左上方、是橫的
    const q = d.loadPage(1).search("Invoice", "")[0][0];
    const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
    expect(Math.min(...xs)).toBeGreaterThan(55); expect(Math.min(...xs)).toBeLessThan(90);
    expect(Math.min(...ys)).toBeGreaterThan(80); expect(Math.min(...ys)).toBeLessThan(125);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(Math.max(...ys) - Math.min(...ys));
    // 畫面上看起來一樣：文字層看不見（渲染結果與原檔相同）
    const render = (bytes: Uint8Array) => { const pix = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false); return Buffer.from(pix.getPixels()); };
    expect(render(out).equals(render(OCR))).toBe(true);
  }, 120_000);
});
