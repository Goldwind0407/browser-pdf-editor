// 12/22 第十一輪報告（Duet）：側邊改了字級還沒套用——再點同一行不會重設、按 Esc 全部放棄；掃描檔的詢問框不被狀態提示蓋住
import * as mupdf from "mupdf";
import { test, expect } from "./test";

const line = () => {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin")); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, "BT /F1 12 Tf 60 740 Td (Quarterly revenue grew steadily) Tj ET BT /F1 12 Tf 60 700 Td (Price per unit) Tj ET"));
  return { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) };
};

test("側邊改字級還沒套用：下載時按取消、再點同一行，字級還在；按 Esc 才放棄，頁面上不留放大的預覽", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", line());
  const box = page.locator('.box[title*="Quarterly"]');
  await box.click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.fill("#eSize", "16");
  await page.fill("#eBg", "#fff2cc");
  page.once("dialog", d => d.dismiss());
  await page.click("#download");
  await expect(page.locator(".inline-edit")).toHaveCount(0);
  await expect(page.locator("#eSize")).toHaveValue("16");
  // 再點同一行：編輯框打開，側邊的修改還在
  await box.click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeVisible();
  await expect(page.locator("#eSize")).toHaveValue("16");
  await expect(page.locator("#eBg")).toHaveValue("#fff2cc");
  // Esc：全部放棄
  await ed.press("Escape");
  await expect(ed).toHaveCount(0);
  await expect(page.locator("#eSize")).toHaveValue("12");
  await expect(page.locator("#eBg")).toHaveValue("#ffffff");
  await page.waitForTimeout(800); // 字型檢查與預覽的延遲都過了
  await expect(page.locator("#pageBox canvas.preview, #pageBox .true-preview")).toHaveCount(0);
  // 沒有剩下的修改：下載不再問
  let asked = false;
  page.once("dialog", d => { asked = true; void d.accept(); });
  await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(asked).toBe(false);
});

test("側邊改字級、又點同一行後按 Ctrl+Enter：套用側邊的字級", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", line());
  const box = page.locator('.box[title*="Quarterly"]');
  await box.click();
  await page.fill("#eSize", "16");
  page.once("dialog", d => d.dismiss());
  await page.click("#download");
  await expect(page.locator(".inline-edit")).toHaveCount(0);
  await box.click();
  await page.locator(".inline-edit").press("Control+Enter");
  await expect(page.locator("#status")).toContainText("已套用");
  await box.click();
  await expect(page.locator("#eSize")).toHaveValue("16");
});

test("掃描檔：右下角的詢問框不和狀態提示、換頁列重疊", async ({ page }) => {
  const img = (() => {
    const pm = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 600, 800], false); pm.clear(235);
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), x = doc.newDictionary();
    x.put("Im", doc.addImage(new mupdf.Image(pm))); res.put("XObject", x);
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, "q 595 0 0 842 0 0 cm /Im Do Q"));
    return { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) };
  })();
  for (const [w, h] of [[1440, 813], [1100, 760], [1280, 720]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/ko/edit-pdf/");
    await page.setInputFiles("#file", img);
    const ask = page.locator("#scanAsk"), st = page.locator("#status.show");
    await expect(ask).toBeVisible({ timeout: 20_000 });
    await expect(st).toBeVisible();
    await page.waitForTimeout(400); // 提示的進場動畫
    const a = (await ask.boundingBox())!;
    for (const o of [st, page.locator("#langSuggest")]) {
      if (!await o.count()) continue;
      const s = (await o.boundingBox())!;
      expect(a.x < s.x + s.width && a.x + a.width > s.x && a.y < s.y + s.height && a.y + a.height > s.y, `${w}px`).toBe(false);
    }
  }
});
