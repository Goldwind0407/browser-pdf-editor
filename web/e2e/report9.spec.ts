// 2026-12-14 複查報告（Claude Duet〈QA round3〉、Muse〈複查與深入測試〉）第四組：OCR
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");

/** 掃描檔：ocr.pdf 第 1 頁（發票）的畫面轉 deg 度後當成一張圖（倒著掃描的頁） */
function turnedScan(deg: number) {
  const src = mupdf.Document.openDocument(fs.readFileSync(path.join(FIX, "ocr.pdf")), "application/pdf");
  const pix = src.loadPage(0).toPixmap(mupdf.Matrix.concat(mupdf.Matrix.scale(200 / 72, 200 / 72), mupdf.Matrix.rotate(deg)), mupdf.ColorSpace.DeviceRGB, false);
  const w = (pix.getWidth() * 72) / 200, h = (pix.getHeight() * 72) / 200;
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), xo = doc.newDictionary();
  xo.put("Im0", doc.addImage(new mupdf.Image(pix)));
  res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, w, h], 0, res, `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`));
  return { name: "upside-down.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array().slice()) };
}

test("OCR 工具：倒著的掃描頁自動轉正再辨識，完成時說明；存出的頁面是正的、文字搜尋得到（B7）", async ({ page }, info) => {
  test.setTimeout(150_000);
  await page.goto("/zh-tw/ocr-pdf/");
  await page.setInputFiles("#file", turnedScan(180));
  // 快速模式（Tesseract）
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 140_000 });
  await expect(page.locator(".result-sub")).toContainText("第 1 頁原本是倒著或橫躺的，已自動轉正");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(info.outputDir, "out.pdf");
  await dl.saveAs(file);
  const doc = mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf") as mupdf.PDFDocument;
  const pg = doc.loadPage(0) as mupdf.PDFPage;
  expect(Number(pg.getObject().getInheritable("Rotate"))).toBe(180);
  expect(pg.toStructuredText("").asText().replace(/\s+/g, "")).toContain("Invoicenumber2024-117");
  // 轉正後「Invoice」在畫面左上方
  const q = pg.search("Invoice", "")[0][0];
  expect(Math.min(q[0], q[2], q[4], q[6])).toBeLessThan(150);
  expect(Math.min(q[1], q[3], q[5], q[7])).toBeLessThan(200);
});

test("編輯器：倒著的掃描頁辨識時自動轉正，一行一行可以點；按復原轉回去後不會自己又轉正（B7）", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", turnedScan(180));
  await page.locator("#scanAskNo").click({ timeout: 10_000 }).catch(() => {});
  await page.click("#scanRun");
  await expect(page.locator("#status")).toContainText("已自動轉正", { timeout: 140_000 });
  await expect(page.locator(".span-item", { hasText: "Invoice number 2024-117" })).toHaveCount(1);
  // 復原：頁面轉回倒著，不會再自動辨識、又轉正
  await page.click("#undo");
  await page.waitForTimeout(1500);
  await expect(page.locator("#scanRun")).toBeVisible();
  await expect(page.locator("#status")).not.toContainText("已自動轉正");
});
