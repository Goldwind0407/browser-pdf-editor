import { test, expect, type Page } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { unzipSync } from "fflate";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");

function makeImage(w: number, h: number, format: "jpg" | "png") {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  pix.clear(255);
  const px = pix.getPixels();
  for (let y = 0; y < h / 4; y++) for (let x = 0; x < w / 4; x++) { const o = (y * w + x) * 3; px[o] = 230; px[o + 1] = 0; px[o + 2] = 0; }
  const out = Buffer.from(format === "png" ? pix.asPNG() : pix.asJPEG(95));
  pix.destroy();
  return out;
}
function withOrientation(jpg: Buffer, o: number) {
  const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return Buffer.from([0xff, 0xd8, 0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body, ...jpg.subarray(2)]);
}
async function download(page: Page, out: string) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(out, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

test("圖片轉 PDF：JPG（含手機方向）＋PNG＋瀏覽器解碼的格式、A4", async ({ page, browserName }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/zh-tw/jpg-to-pdf/");
  // 瀏覽器自己產生一張 WebP（不支援 WebP 編碼的瀏覽器會給 PNG，一樣能測流程）
  const webp = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 60; c.height = 30;
    const g = c.getContext("2d")!; g.fillStyle = "#00f"; g.fillRect(0, 0, 60, 30);
    const b = await new Promise<Blob>(r => c.toBlob(b => r(b!), "image/webp"));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await page.setInputFiles("#file", [
    { name: "photo.jpg", mimeType: "image/jpeg", buffer: withOrientation(makeImage(200, 100, "jpg"), 6) },
    { name: "shot.png", mimeType: "image/png", buffer: makeImage(80, 40, "png") },
    { name: "pic.webp", mimeType: "image/webp", buffer: Buffer.from(webp) },
  ]);
  await expect(page.locator(".file-card")).toHaveCount(3);
  await expect(page.locator("#orient")).toBeDisabled();
  // 不是圖片的檔 → 錯誤，不加入
  await page.setInputFiles(".tool-work #file", [{ name: "notes.txt", mimeType: "image/png", buffer: Buffer.from("hello") }]);
  await expect(page.locator("#status")).toContainText("無法當成圖片讀取");
  await expect(page.locator(".file-card")).toHaveCount(3);

  await page.click("#run");
  const multi = await download(page, info.outputDir);
  expect(multi.name).toBe("photo_+2.pdf"); // 多張圖：第一張的檔名加張數，不再一律叫 images.pdf
  let doc = mupdf.Document.openDocument(multi.bytes, "application/pdf");
  expect(doc.countPages()).toBe(3);
  const b0 = doc.loadPage(0).getBounds();
  expect(b0[3] - b0[1]).toBeGreaterThan(b0[2] - b0[0]); // 依 EXIF 轉成直的
  const b1 = doc.loadPage(1).getBounds();
  expect(Math.round(b1[2] - b1[0])).toBe(60); // 80 px @ 96 dpi

  await page.getByRole("button", { name: "重新開始" }).click();
  await page.setInputFiles("#file", [{ name: "shot.png", mimeType: "image/png", buffer: makeImage(80, 40, "png") }]);
  await page.selectOption("#pageSize", "a4");
  await expect(page.locator("#orient")).toBeEnabled();
  await page.selectOption("#orient", "portrait");
  await page.selectOption("#margin", "40");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("shot.pdf");
  doc = mupdf.Document.openDocument(out.bytes, "application/pdf");
  const b = doc.loadPage(0).getBounds();
  expect([Math.round(b[2] - b[0]), Math.round(b[3] - b[1])]).toEqual([595, 842]);
  expect(errors).toEqual([]);
  void browserName;
});

test("PDF 轉 JPG／PNG：全部頁面 ZIP、指定頁面單檔", async ({ page }, info) => {
  await page.goto("/zh-tw/pdf-to-jpg/");
  await page.setInputFiles("#file", { name: "multipage.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "multipage.pdf")) });
  await expect(page.locator(".page-card")).toHaveCount(20);
  await page.selectOption("#dpi", "96");
  await page.click("#run");
  await expect(page.locator(".result-files li")).toHaveCount(20);
  const zip = await download(page, info.outputDir);
  expect(zip.name).toBe("multipage_images.zip");
  const files = unzipSync(zip.bytes);
  expect(Object.keys(files)[0]).toBe("multipage_p01.jpg");
  expect([...files["multipage_p20.jpg"].slice(0, 2)]).toEqual([0xff, 0xd8]);

  await page.getByRole("button", { name: "重新開始" }).click();
  await page.setInputFiles("#file", { name: "multipage.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "multipage.pdf")) });
  await page.locator("label.choice", { hasText: "PNG" }).click();
  await page.fill("#pages", "3");
  await page.click("#run");
  const one = await download(page, info.outputDir);
  expect(one.name).toBe("multipage_p03.png");
  expect([...one.bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
});

test("PDF 轉 Word：下載 .docx，內容有原文；掃描檔顯示提示", async ({ page }, info) => {
  await page.goto("/zh-tw/pdf-to-word/");
  await page.setInputFiles("#file", { name: "basic.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "basic.pdf")) });
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("轉成 Word 文件");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("basic.docx");
  const files = unzipSync(out.bytes);
  expect(new TextDecoder().decode(files["word/document.xml"])).toContain("報價單");

  await page.getByRole("button", { name: "重新開始" }).click();
  await page.setInputFiles("#file", { name: "scanned.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "scanned.pdf")) });
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("掃描檔");
});

test("PDF 轉 Excel：下載 .xlsx，數字可加總；可選每頁一個工作表；掃描檔提示先 OCR", async ({ page }, info) => {
  await page.goto("/zh-tw/pdf-to-excel/");
  await page.setInputFiles("#file", { name: "ledger.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "ledger.pdf")) });
  await expect(page.locator("#excelNote")).toContainText("日記帳");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已把 3 頁轉成 Excel");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("ledger.xlsx");
  const files = unzipSync(out.bytes);
  const sheet = new TextDecoder().decode(files["xl/worksheets/sheet1.xml"]);
  expect(sheet).toContain("業主投資");
  expect(sheet).toContain("<v>500000</v>");
  expect(new TextDecoder().decode(files["xl/workbook.xml"])).toContain('name="ledger"');

  await page.getByRole("button", { name: "重新開始" }).click();
  await page.setInputFiles("#file", { name: "ledger.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "ledger.pdf")) });
  await page.getByLabel("每頁一個工作表").check();
  await page.click("#run");
  const per = unzipSync((await download(page, info.outputDir)).bytes);
  expect(Object.keys(per).filter(f => f.startsWith("xl/worksheets/"))).toHaveLength(3);
  expect(new TextDecoder().decode(per["xl/workbook.xml"])).toContain('name="第 2 頁"');

  await page.getByRole("button", { name: "重新開始" }).click();
  await page.setInputFiles("#file", { name: "scanned.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "scanned.pdf")) });
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("OCR");
});
