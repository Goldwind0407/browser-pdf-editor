// 2026-12-15 Duet／Muse 再複查報告的第三階段：文案與版面
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });
const save = (doc: mupdf.PDFDocument, opts = "compress=yes") => Buffer.from(doc.saveToBuffer(opts).asUint8Array());

/** 3 頁的檔，第 2、3 頁的頁面物件被抹掉、第 1 頁的內容也指到不見的物件（像被截斷的檔） */
function truncated(): Buffer {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", font);
  const nums: number[] = [];
  for (let p = 0; p < 3; p++) {
    const page = doc.addPage([0, 0, 612, 792], 0, res, `BT /F0 20 Tf 72 700 Td (Page ${p + 1}) Tj ET`);
    doc.insertPage(-1, page);
    nums.push(page.asIndirect());
  }
  const contents = doc.findPage(0).get("Contents").asIndirect();
  let src = new TextDecoder("latin1").decode(save(doc, ""));
  for (const n of [contents, ...nums.slice(1)]) {
    const at = src.indexOf(`\n${n} 0 obj`);
    const end = src.indexOf("endobj", at) + "endobj".length;
    src = src.slice(0, at + 1) + " ".repeat(end - at - 1) + src.slice(end);
  }
  return Buffer.from(Uint8Array.from(src, ch => ch.charCodeAt(0)));
}

test("修復：內容已經不在檔案裡的頁，不說「救回」、不打綠勾，說明哪幾頁只能留白", async ({ page }) => {
  await page.goto("/zh-tw/repair-pdf/");
  await page.setInputFiles("#file", { name: "cut.pdf", mimeType: "application/pdf", buffer: truncated() });
  await page.click("#run");
  await expect(page.locator(".result.warn h2")).toHaveText("檔案修好了，但有些內容救不回來", { timeout: 20_000 });
  await expect(page.locator(".result-sub")).toContainText("第 1, 2, 3 頁的內容已經不在檔案裡");
  await expect(page.locator(".result-sub")).not.toContainText("救回");
});

test("壓縮 0 頁的檔：說檔案沒有頁面（不是「至少要保留一頁」）", async ({ page }) => {
  const doc = new mupdf.PDFDocument();
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", { name: "empty.pdf", mimeType: "application/pdf", buffer: save(doc) });
  await expect(page.locator("#status")).toContainText("「empty.pdf」沒有任何頁面");
  await expect(page.locator("#status")).not.toContainText("至少要保留一頁");
});

test("壓縮沒有變小：不說「縮小到」、不打綠勾", async ({ page }) => {
  // 已經壓縮過、只有一行字的檔：再壓也不會變小
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
  const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", font);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, "BT /F0 20 Tf 72 700 Td (Hello) Tj ET"));
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", { name: "small.pdf", mimeType: "application/pdf", buffer: save(doc, "garbage=4,compress=yes,clean=yes") });
  await page.click("#run");
  await expect(page.locator(".result.warn h2")).toHaveText("檔案沒有變小", { timeout: 20_000 });
  await expect(page.locator(".result-sub")).not.toContainText("縮小到");
});

test("編輯器開空白頁的檔：不叫人按右邊不存在的「辨識」", async ({ page }) => {
  const doc = new mupdf.PDFDocument();
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, doc.newDictionary(), ""));
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "blank.pdf", mimeType: "application/pdf", buffer: save(doc) });
  await expect(page.locator("#status")).toContainText("找不到可以修改的文字");
  await expect(page.locator("#status")).not.toContainText("辨識");
  await expect(page.locator("#scanBox")).toBeHidden();
});

test("編輯器開有密碼的檔：錯誤提示有 ×，可以關掉；「前往解除密碼」在 × 前面", async ({ page }) => {
  const doc = mupdf.Document.openDocument(fs.readFileSync(path.join(FIX, "basic.pdf")), "application/pdf").asPDF()!;
  const locked = Buffer.from(doc.saveToBuffer("encrypt=aes-256,user-password=abc,owner-password=abc").asUint8Array());
  page.on("dialog", d => void d.dismiss());
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "locked.pdf", mimeType: "application/pdf", buffer: locked });
  const st = page.locator("#status");
  await expect(st.locator("#goUnlock")).toBeVisible();
  await expect(st.locator(".status-close")).toBeVisible();
  expect(await st.evaluate(el => el.lastElementChild?.classList.contains("status-close"))).toBe(true);
  await st.locator(".status-close").click();
  await expect(st).not.toHaveClass(/show/);
});

test("簽署：「放到右下角」按鈕在韓、葡、法文都不超出面板，說明另起一行", async ({ page }) => {
  for (const lang of ["ko", "pt-br", "fr", "zh-tw"]) {
    await page.goto(`/${lang}/sign-pdf/`);
    await page.setInputFiles("#file", pdf("basic.pdf"));
    await expect(page.locator("#sigPlace")).toBeVisible();
    const fits = await page.locator("#sigPlace").evaluate(b => {
      const p = b.closest(".panel, aside") as HTMLElement;
      const r = b.getBoundingClientRect(), pr = p.getBoundingClientRect();
      return b.scrollWidth <= b.clientWidth + 1 && r.right <= pr.right + 1 && p.scrollWidth <= p.clientWidth + 1;
    });
    expect(fits, lang).toBe(true);
    await expect(page.locator("#sigPlaceHint")).toBeVisible();
  }
});

test("簽名分頁用方向鍵切換", async ({ page }) => {
  await page.goto("/zh-tw/sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.locator("#sig-draw").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#sig-type")).toBeFocused();
  await expect(page.locator("#sig-type")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(page.locator("#sig-saved")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#sig-draw")).toBeFocused();
});

test("合併清單：第一個的「往前移」、最後一個的「往後移」停用；排序後跟著換", async ({ page }) => {
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), pdf("outline.pdf"), pdf("multipage.pdf")]);
  const cards = page.locator(".file-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0).locator(".pg-earlier")).toHaveAttribute("aria-disabled", "true");
  await expect(cards.nth(0).locator(".pg-later")).toHaveAttribute("aria-disabled", "false");
  await expect(cards.nth(2).locator(".pg-later")).toHaveAttribute("aria-disabled", "true");
  await cards.nth(0).locator(".pg-later").click();
  await expect(cards.nth(0).locator(".file-name")).toHaveText("outline.pdf");
  await expect(cards.nth(0).locator(".pg-earlier")).toHaveAttribute("aria-disabled", "true");
  await expect(cards.nth(1).locator(".pg-earlier")).toHaveAttribute("aria-disabled", "false");
});

test("壓縮前後顯示成一樣大（19 KB → 19 KB）時多帶一位小數", async ({ page }) => {
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 20_000 });
  const text = await page.locator(".result-sub").innerText();
  const m = text.match(/從 ([\d.]+) KB 縮小到 ([\d.]+) KB/);
  if (m) expect(m[1]).not.toBe(m[2]);
});
