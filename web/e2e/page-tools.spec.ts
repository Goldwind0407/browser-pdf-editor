import { test, expect, type Page, type Request } from "./test";
import { isAnalytics } from "./analytics";
/** 測試目標網站（本機預覽或 BASE_URL 指定的正式網站）：只允許對它發出 GET 請求 */
const SITE = process.env.BASE_URL ?? "http://localhost:4173";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { unzipSync } from "fflate";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
// 用記憶體裡的檔案（WebKit 在 Windows 直接給路徑偶爾會讀不到）
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });
const open = (bytes: Uint8Array | Buffer) => mupdf.Document.openDocument(bytes, "application/pdf") as mupdf.PDFDocument;
const pageText = (doc: mupdf.Document, i: number) => doc.loadPage(i).toStructuredText().asText().trim();
const rot = (doc: mupdf.PDFDocument, i: number) => { const r = (doc.loadPage(i) as mupdf.PDFPage).getObject().getInheritable("Rotate"); return r.isNull() ? 0 : r.asNumber(); };

async function download(page: Page, out: string) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(out, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

/** 全程不能把檔案送出去：只允許同站的 GET（頁面、程式、字型） */
function watchUploads(page: Page) {
  const bad: string[] = [];
  page.on("request", (r: Request) => { if (!isAnalytics(r, SITE) && (r.method() !== "GET" || !r.url().startsWith(SITE))) bad.push(`${r.method()} ${r.url()}`); });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  return () => { expect(bad).toEqual([]); expect(errors).toEqual([]); };
}

test("合併：兩個檔、拖曳調整順序、下載", async ({ page }, info) => {
  const check = watchUploads(page);
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), pdf("outline.pdf")]);
  await expect(page.locator(".file-card")).toHaveCount(2);
  await expect(page.locator("#run")).toBeEnabled();
  // 拖曳：把第二個檔移到最前面
  await page.locator(".file-card").nth(1).dragTo(page.locator(".file-card").nth(0), { targetPosition: { x: 5, y: 60 } });
  await expect(page.locator(".file-card .file-name").first()).toHaveText("outline.pdf");
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible();
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("outline_merged.pdf");
  const doc = open(out.bytes);
  expect(doc.countPages()).toBe(4);
  expect(pageText(doc, 3)).toContain("報價單");
  expect(doc.loadOutline()?.length ?? 0).toBeGreaterThan(0); // 第一個檔的書籤保留
  check();
});

test("合併：只有一個檔不能執行，不是 PDF 顯示錯誤", async ({ page }) => {
  await page.goto("/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf")]);
  await expect(page.locator(".file-card")).toHaveCount(1);
  await expect(page.locator("#run")).toBeDisabled();
  await page.setInputFiles(".tool-work #file", [{ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") }]);
  await expect(page.locator("#status")).toContainText("isn’t a valid PDF");
  await expect(page.locator(".file-card")).toHaveCount(1);
});

test("分割：自訂範圍與每頁一檔（ZIP）", async ({ page }, info) => {
  const check = watchUploads(page);
  await page.goto("/zh-tw/split-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator(".page-card")).toHaveCount(20);
  await expect(page.locator('.page-card canvas[data-loaded="1"]').first()).toBeVisible();
  await page.fill("#ranges", "1-3, 20, 5-");
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible();
  await expect(page.locator(".result-files li")).toHaveCount(3);
  const zip = await download(page, info.outputDir);
  expect(zip.name).toBe("multipage.zip");
  const files = unzipSync(zip.bytes);
  expect(Object.keys(files)).toEqual(["multipage_p1-3.pdf", "multipage_p20.pdf", "multipage_p5-20.pdf"]);
  expect(open(files["multipage_p5-20.pdf"]).countPages()).toBe(16);

  // 範圍打錯 → 錯誤訊息
  await page.getByRole("button", { name: "重新開始" }).click();
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await page.fill("#ranges", "1-30");
  await page.click("#run");
  await expect(page.locator("#rangesError")).toContainText("「1-30」超出頁數（這份檔案共 20 頁）"); // 錯誤固定在欄位下方
  await page.fill("#ranges", "1-x");
  await page.click("#run");
  await expect(page.locator("#rangesError")).toContainText("頁面範圍看不懂");

  await page.locator("label.choice", { hasText: "每一頁" }).click();
  await expect(page.locator("#ranges")).toBeHidden();
  await page.click("#run");
  await expect(page.locator(".result-files li")).toHaveCount(20);
  const every = unzipSync((await download(page, info.outputDir)).bytes);
  expect(Object.keys(every)[0]).toBe("multipage_01.pdf");
  expect(open(every["multipage_07.pdf"]).countPages()).toBe(1);
  check();
});

test("整理：拖曳排序、旋轉、刪除", async ({ page }, info) => {
  const check = watchUploads(page);
  await page.goto("/zh-tw/organize-pdf/");
  await page.setInputFiles("#file", pdf("outline.pdf"));
  await expect(page.locator(".page-card")).toHaveCount(3);
  // 縮圖真的畫出來了（不是空白的預設 canvas）
  await expect(page.locator('.page-card canvas[data-loaded="1"]')).toHaveCount(3);
  const card = (n: number) => page.locator(`.page-card[data-page="${n}"]`);
  await card(2).dragTo(card(0), { targetPosition: { x: 5, y: 60 } });       // 3,1,2
  await card(0).hover();
  await card(0).getByRole("button", { name: "向右轉 1" }).click();           // 第 1 頁轉 90
  await card(1).hover();
  await card(1).getByRole("button", { name: "刪除 2" }).click();             // 刪第 2 頁
  await expect(page.locator("#pageInfo")).toContainText("3 頁中將刪除 1 頁");
  await page.click("#run");
  const doc = open((await download(page, info.outputDir)).bytes);
  expect(doc.countPages()).toBe(2);
  expect(pageText(doc, 0)).toContain("Chapter 3");
  expect(pageText(doc, 1)).toContain("Chapter 1");
  expect(rot(doc, 1)).toBe(90);
  expect(rot(doc, 0)).toBe(0);
  check();
});

test("旋轉：全部向左、已旋轉的頁面累加", async ({ page }, info) => {
  await page.goto("/zh-tw/rotate-pdf/");
  await page.setInputFiles("#file", pdf("rotated.pdf"));
  await expect(page.locator("#run")).toBeDisabled();
  await page.click("#rotAllL");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("rotated_rotated.pdf");
  expect(rot(open(out.bytes), 0)).toBe(0); // 原本 90，向左 90 → 0
});

test("刪除頁面：點選要刪的頁，全刪不能執行", async ({ page }, info) => {
  await page.goto("/ja/delete-pages/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator("#run")).toBeDisabled();
  await page.locator('.page-card[data-page="0"]').click();
  await page.locator('.page-card[data-page="19"]').focus();
  await page.keyboard.press(" ");
  await expect(page.locator('.page-card[data-page="19"]')).toHaveAttribute("aria-checked", "true");
  await page.click("#run");
  const doc = open((await download(page, info.outputDir)).bytes);
  expect(doc.countPages()).toBe(18);
  const first = pageText(doc, 0);
  expect(first).not.toBe(pageText(open(fs.readFileSync(path.join(FIX, "multipage.pdf"))), 0));
});

test("首頁與選單列出頁面工具", async ({ page }) => {
  await page.goto("/zh-tw/");
  for (const slug of ["merge-pdf", "split-pdf", "organize-pdf", "rotate-pdf", "delete-pages"])
    await expect(page.locator(`a.tool-card[href$="/${slug}/"]`)).toHaveCount(1);
});

test("結果畫面有「接著處理」的工具連結", async ({ page }, info) => {
  await page.goto("/zh-tw/rotate-pdf/");
  await page.setInputFiles("#file", pdf("rotated.pdf"));
  await page.click("#rotAllR");
  await page.click("#run");
  await expect(page.locator(".result .next-tools a.tool-card")).toHaveCount(4);
  await expect(page.locator(".result .next-tools a.tool-card").first()).toHaveAttribute("href", "/zh-tw/organize-pdf/");
  void info;
});

test("簽署 PDF 頁：開檔後直接進入簽名模式", async ({ page }) => {
  await page.goto("/zh-tw/sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator('#modebar [data-mode="sign"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#sigPad")).toBeVisible();
});
