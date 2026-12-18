// 韓文 OCR 改用 PaddleOCR 韓文模型＋照片前處理：編輯器裡辨識韓文收據的手機照片（自己產生的圖：斜 5°、模糊、光線不均、拍到桌面）
import { test, expect } from "./test";
import * as mupdf from "mupdf";
import { photo, receipt } from "../tests/korean-receipt";

/** 收據照片放進 PDF（一頁就是一張圖，像手機掃描 App 存出的檔） */
function photoPdf() {
  const img = photo(receipt(), 5);
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, img.width, img.height], false);
  pix.getPixels().set(img.data);
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), xo = doc.newDictionary();
  xo.put("Im0", doc.addImage(new mupdf.Image(pix)));
  res.put("XObject", xo);
  const w = img.width * 72 / 300, h = img.height * 72 / 300;
  doc.insertPage(-1, doc.addPage([0, 0, w, h], 0, res, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
  return { name: "receipt-photo.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

test("編輯器：韓文收據照片用韓文模型辨識，每一行（品名和價格同一行、詞之間有空格）都認對；第一次下載約 20 MB", async ({ page }) => {
  test.setTimeout(180_000);
  const got: string[] = [];
  page.on("request", r => { if (/traineddata|onnx/.test(r.url())) got.push(new URL(r.url()).pathname); });
  await page.goto("/ko/edit-pdf/");
  await page.setInputFiles("#file", photoPdf());
  await expect(page.locator("#scanAsk")).toContainText(/20 ?MB/, { timeout: 20_000 });
  await page.click("#scanAskYes");
  for (const line of ["행복마트 강남점", "서울특별시 강남구 테헤란로 123", "사과 3개", "4,500", "합계", "10,900", "감사합니다"]) {
    await expect(page.locator(".span-item", { hasText: line }).first()).toBeVisible({ timeout: 150_000 });
  }
  expect(got).toContain("/ocr/paddle/korean_PP-OCRv5_mobile_rec.onnx.gz");
  expect(got.some(u => /traineddata/.test(u))).toBe(false);
  // 認得好：不提醒換語言
  await expect(page.locator("#scanRun")).toBeHidden();
});
