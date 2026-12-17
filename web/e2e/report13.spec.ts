// 2026-12-17 Duet／Muse 第五輪報告的第二階段：全部取代一次復原、搜尋結果跟著更新、縮圖跟著捲動、
// 有密碼的檔不先問「要放棄修改嗎」、清空文字＝刪除
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const FIX = path.join(ROOT, "tests/fixtures");
const fontBytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", f)));

function textPdf(lines: string[], size = 16): Buffer {
  const f = new mupdf.Font("F", fontBytes("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = lines.map((l, i) => `BT /F1 ${size} Tf 56.8 ${760 - i * 40} Td <${hex(l)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}
const file = (lines: string[]) => ({ name: "doc.pdf", mimeType: "application/pdf", buffer: textPdf(lines) });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

test("全部取代保留大小寫；按一次上一步全部還原，搜尋結果跟著更新；不分重音也找得到", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file(["Budget one", "BUDGET two", "Orçamento three"]));
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.fill("#findInput", "budget");
  await expect(page.locator("#findCount")).toHaveText(/\/ 2$/);
  await page.fill("#replaceInput", "cost");
  await page.click("#replaceAll");
  await expect(page.locator("#status")).toContainText("已取代 2 處", { timeout: 60_000 });
  await expect(page.locator(".span-item", { hasText: "Cost one" })).toHaveCount(1);
  await expect(page.locator(".span-item", { hasText: "COST two" })).toHaveCount(1);
  await expect(page.locator("#findCount")).toHaveText("找不到");
  // 一次上一步：兩處都還原（以前只還原最後一處）；搜尋列的結果跟著更新（以前還是「找不到」）
  await page.click("#undo");
  await expect(page.locator(".span-item", { hasText: "Budget one" })).toHaveCount(1);
  await expect(page.locator(".span-item", { hasText: "BUDGET two" })).toHaveCount(1);
  await expect(page.locator("#findCount")).toHaveText(/\/ 2$/);
  await page.fill("#findInput", "orcamento");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
});

test("跳到後面的頁：頁面縮圖清單跟著捲到那一頁", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "pages"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "multipage.pdf"));
  await expect(page.locator(".thumb-item")).toHaveCount(20);
  await page.locator("#page").selectOption("17");
  await expect(page.locator(".thumb-item.current")).toHaveAttribute("data-page", "17");
  await expect(page.locator('.thumb-item[data-page="17"]')).toBeInViewport();
});

test("改過還沒下載時開有密碼的檔：不先問要不要放棄修改，直接說要先解除密碼，原本的檔留著", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file(["今天天氣晴朗。"]));
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await page.locator("#eText").fill("明天會下雨。");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "明天會下雨" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("#status")).toContainText("已套用"); // 套用整個做完（WebKit 清單比狀態訊息早更新）
  let asked = "";
  page.on("dialog", d => { asked = d.message(); void d.dismiss(); });
  await page.setInputFiles("#file", path.join(FIX, "encrypted.pdf"));
  await expect(page.locator("#status")).toContainText("密碼");
  await expect(page.locator("#goUnlock")).toBeVisible();
  expect(asked).toBe("");
  await expect(page.locator(".span-item", { hasText: "明天會下雨" })).toHaveCount(1);
});

test("清空文字：先說套用會刪除，套用後那一行不見了", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file(["Delete this line.", "Keep this line."]));
  await page.locator(".span-item", { hasText: "Delete this" }).click();
  await page.locator("#eText").fill("");
  await expect(page.locator("#planNote")).toContainText("刪除");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "Delete this" })).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".span-item", { hasText: "Keep this" })).toHaveCount(1);
});
