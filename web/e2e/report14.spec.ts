// 2026-12-17 Duet／Muse 第五輪報告的第三階段：壓縮幾乎沒變小、OCR 取消按鈕、編輯區捲軸、搜尋框寬度、沒寫格式的日期欄
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");

/** 壓縮後只小 3% 左右的檔：雜點圖（壓不小）＋一小段沒壓縮的文字 */
function slightlyCompressible(): Buffer {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", font);
  const w = 160, pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, w], false);
  const px = pix.getPixels(); let s = 7;
  for (let k = 0; k < px.length; k++) { s = (s * 1103515245 + 12345) & 0x7fffffff; px[k] = s >> 16 & 255; }
  const xo = doc.newDictionary(); xo.put("Im0", doc.addImage(new mupdf.Image(pix))); res.put("XObject", xo);
  const text = Array.from({ length: 10 }, (_, k) => `BT /F0 8 Tf 20 ${780 - k * 2} Td (Line ${k} lorem ipsum) Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, `q 400 0 0 400 100 200 cm /Im0 Do Q\n${text}`));
  return Buffer.from(doc.saveToBuffer("compress-images=yes").asUint8Array());
}

/** 一個文字欄位叫「date」、沒寫格式的表單 */
function dateForm(): Buffer {
  const doc = new mupdf.PDFDocument();
  const helv = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  const page = doc.addPage([0, 0, 612, 792], 0, doc.newDictionary(), "");
  doc.insertPage(-1, page);
  const pg = doc.findPage(0);
  const arr = (a: number[]) => { const r = doc.newArray(); for (const v of a) r.push(v); return r; };
  const d = doc.newDictionary();
  d.put("Type", doc.newName("Annot")); d.put("Subtype", doc.newName("Widget")); d.put("P", pg);
  d.put("FT", doc.newName("Tx")); d.put("T", doc.newString("date")); d.put("Rect", arr([100, 600, 300, 624]));
  d.put("DA", doc.newString("/Helv 12 Tf 0 g"));
  const r = doc.addObject(d);
  const annots = doc.newArray(); annots.push(r); pg.put("Annots", annots);
  const fields = doc.newArray(); fields.push(r);
  const form = doc.newDictionary(); form.put("Fields", fields); form.put("DA", doc.newString("/Helv 12 Tf 0 g"));
  const dr = doc.newDictionary(), drf = doc.newDictionary(); drf.put("Helv", helv); dr.put("Font", drf); form.put("DR", dr);
  doc.getTrailer().get("Root").put("AcroForm", doc.addObject(form));
  return Buffer.from(doc.saveToBuffer("").asUint8Array());
}

test("壓縮只小了不到 5%：照樣給檔案、說小了多少，但用橘色「幾乎沒有變小」（不打綠勾）", async ({ page }) => {
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", { name: "noise.pdf", mimeType: "application/pdf", buffer: slightlyCompressible() });
  await page.click("#run");
  await expect(page.locator(".result.warn h2")).toHaveText("檔案幾乎沒有變小", { timeout: 20_000 });
  await expect(page.locator(".result-sub")).toContainText("縮小到");
  await expect(page.locator("#downloadResult")).toBeVisible();
});

test("OCR 執行中：「取消」在「執行」下面、不蓋住轉向選單", async ({ page }) => {
  await page.setViewportSize({ width: 1322, height: 911 });
  await page.goto("/fr/ocr-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "scan.pdf"));
  await page.click("#run");
  const cancel = page.locator("#ocrCancel");
  await expect(cancel).toBeVisible();
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const c = await box("#ocrCancel"), r = await box("#ocrRotate");
  expect(c.y >= r.y + r.height || c.y + c.height <= r.y).toBe(true);
  // 側欄捲到底：取消按鈕在自己的位置（不是浮在別的選項上）
  expect(await page.locator(".tool-side").evaluate(e => Math.abs(e.scrollHeight - e.clientHeight - e.scrollTop) < 2)).toBe(true);
  await cancel.click();
  await expect(page.locator("#status")).toContainText(/annulée|Annul/i, { timeout: 30_000 });
});

test("編輯區先留好直向捲軸的位置（「100%」的頁面不會多出橫向捲軸）；法文搜尋框放得下提示字", async ({ page }) => {
  await page.goto("/fr/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  expect(await page.locator("#canvasWrap").evaluate(e => getComputedStyle(e).scrollbarGutter)).toContain("stable");
  await page.keyboard.press("Control+f");
  const fit = await page.locator("#findInput").evaluate((e: HTMLInputElement) => {
    const cs = getComputedStyle(e);
    const c = document.createElement("canvas").getContext("2d")!;
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - c.measureText(e.placeholder).width;
  });
  expect(fit).toBeGreaterThan(20);
});

test("沒寫格式的日期欄：填了不可能的日期（2026-13-40）標紅說明，但不擋（只是從名稱猜的）", async ({ page }) => {
  await page.goto("/zh-tw/fill-pdf-form/");
  await page.setInputFiles("#file", { name: "date.pdf", mimeType: "application/pdf", buffer: dateForm() });
  const d = page.locator('input[data-name="date"]');
  await d.fill("2026-13-40");
  await d.press("Tab");
  await expect(d).toHaveClass(/invalid/);
  await expect(page.locator(".form-error")).toHaveText("「date」不是有效的日期，請照 YYYY-MM-DD 的格式填。");
  await d.fill("2026-12-14");
  await expect(d).not.toHaveClass(/invalid/);
  await expect(page.locator(".form-error")).toBeHidden();
  await d.fill("2026/13/45");
  await page.click("#run");
  await expect(page.locator("#downloadResult")).toBeVisible({ timeout: 20_000 });
});
