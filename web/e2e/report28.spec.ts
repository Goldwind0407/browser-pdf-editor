// 12/28 第十四輪報告（Duet、Muse）：簽署工具只改文字時下載不問簽名、打了新字馬上更新字型說明、補字前後說法一致、頁碼從 0 開始、放不下時的按鈕名稱
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, type Page } from "./test";

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/fonts");
/** 一頁文字，內嵌一套字型的子集；ps 是寫進 PDF 的字型名稱 */
const file = (ttf: string, rows: [string, number][], ps = "F") => {
  const doc = new mupdf.PDFDocument(), res = doc.newDictionary(), fonts = doc.newDictionary();
  const font = new mupdf.Font(ps, new Uint8Array(fs.readFileSync(path.join(FONTS, ttf))));
  fonts.put("F1", doc.addFont(font)); res.put("Font", fonts);
  const hex = (s: string) => [...s].map(ch => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, rows.map(([t, y]) => `BT /F1 14 Tf 60 ${y} Td <${hex(t)}> Tj ET`).join("\n")));
  doc.subsetFonts();
  return { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) };
};
const CONTRACT = file("Lato-Regular.ttf", [["Contract no. 1250", 760], ["Signed in Berlin", 700]]);

async function editText(page: Page) {
  // 檔案開好才切換：開啟中就按的話，開好後會回到簽名模式
  await expect(page.locator('.box[title*="1250"]')).toHaveCount(1);
  await page.click('#modebar [data-mode="edit"]');
  await page.locator('.box[title*="1250"]').click();
  await page.fill("#eText", "Contract no. 1520");
  await page.click("#apply");
  await expect(page.locator('.box[title*="1520"]')).toHaveCount(1);
}

test("簽署工具：只改了文字、沒有要簽名，下載時不問；簽名做好了卻沒放上去才問", async ({ page }) => {
  const asked: string[] = [];
  page.on("dialog", d => { asked.push(d.message()); void d.dismiss(); });
  await page.goto("/zh-tw/sign-pdf/");
  await page.setInputFiles("#file", CONTRACT);
  await expect(page.locator("#editor")).toBeVisible();
  await editText(page);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(dl.suggestedFilename()).toBe("a_edited.pdf");
  // 再下載一次（已經存過）也不問
  await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(asked).toEqual([]);
  // 打好了簽名，忘了放到頁面上
  await page.click('#modebar [data-mode="sign"]');
  await page.click("#sig-type");
  await page.fill("#sigName", "Alex Chen");
  await page.click("#download");
  await expect.poll(() => asked.join()).toContain("還沒有把簽名放到頁面上");
});

test("打了新的字：0.2 秒內說明就更新，不會還寫著「完全一致」", async ({ page }) => {
  await page.clock.install();
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", CONTRACT);
  await page.locator('.box[title*="1250"]').click();
  const note = page.locator("#planNote");
  await expect(note).toContainText("完全一致");
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  await page.locator("#eText").fill("Contract no. 1250 漢");
  await page.clock.runFor(200);
  await expect(note).not.toContainText("完全一致", { timeout: 2000 });
  await page.clock.resume();
  await expect(note).toHaveClass(/plan (ok|warn)/, { timeout: 30_000 });
  await expect(note).toContainText("漢");
});

test("網站補過的字：套用前、套用後在別行再打同一個字，說明一樣", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file("NotoSansTC-Regular.ttf", [["季度營運報告", 760], ["交貨日期", 700]], "NotoSansTC-Regular"));
  const note = page.locator("#planNote");
  await page.locator('.box[title="季度營運報告"]').click();
  await page.fill("#eText", "第三季度營運報告");
  await expect(note).toContainText("網站提供的同一套開源字型", { timeout: 30_000 });
  const before = await note.textContent();
  await page.click("#apply");
  await expect(page.locator('.box[title="第三季度營運報告"]')).toHaveCount(1);
  await page.locator('.box[title="交貨日期"]').click();
  await expect(page.locator("#eText")).toHaveValue("交貨日期");
  await page.fill("#eText", "第三交貨日期");
  await expect(note).toHaveClass(/plan ok/);
  await expect(note).toHaveText(before!);
});

test("頁碼的起始號碼可以是 0；空白還是從 1 開始", async ({ page }) => {
  for (const [start, want] of [["0", ["0", "1"]], ["", ["1", "2"]]] as const) {
    await page.goto("/zh-tw/add-page-numbers/");
    const doc = new mupdf.PDFDocument();
    for (let i = 0; i < 2; i++) doc.insertPage(-1, doc.addPage([0, 0, 300, 300], 0, doc.newDictionary(), ""));
    await page.setInputFiles("#file", { name: "two.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) });
    await page.fill("#pnStart", start);
    await page.click("#run");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
    const out = mupdf.Document.openDocument(fs.readFileSync((await dl.path())!), "application/pdf");
    expect([0, 1].map(i => out.loadPage(i).toStructuredText("").asText().trim())).toEqual([...want]);
  }
});
