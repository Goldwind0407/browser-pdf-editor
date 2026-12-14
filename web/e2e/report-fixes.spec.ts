// 2026-12 外部測試報告修正：編輯器的空白頁、換檔後的工具、下載按鈕的檔案種類、修不好時可以換檔
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });

test("編輯器：插入的空白頁不當成掃描頁（不問要不要辨識），做完頁面管理不留「套用中…」", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1600 });
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "pages"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  const cell = page.locator('.thumb-cell[data-cell="1"]');
  await cell.hover();
  await cell.getByRole("button", { name: /插入空白頁/ }).click();
  await expect(page.locator("#page")).toHaveValue("2");
  await page.waitForTimeout(800);
  await expect(page.locator("#scanBox")).toBeHidden();
  await expect(page.locator("#scanAsk")).toHaveCount(0);
  // 空白頁沒有虛線框可以點：提示改說用「加文字」
  await expect(page.locator("#editHint")).toContainText("加文字");
  await expect(page.locator("#status")).not.toContainText("套用中");
});

test("編輯器：換一份檔案後回到「改文字」，不沿用上一份的塗黑", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await page.click('#modebar [data-mode="redact"]');
  await expect(page.locator('#modebar [data-mode="redact"]')).toHaveAttribute("aria-pressed", "true");
  await page.setInputFiles("#file2", pdf("roboto.pdf"));
  await expect(page.locator('#modebar [data-mode="edit"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('#modebar [data-mode="redact"]')).toHaveAttribute("aria-pressed", "false");
});

test("轉檔結果的下載按鈕寫出檔案種類（Word 不寫「下載 PDF」）", async ({ page }) => {
  await page.goto("/zh-tw/pdf-to-word/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.click("#run");
  await expect(page.locator("#downloadResult")).toHaveText("下載 Word");
});

test("修復：選了圖片當下就說不是 PDF；修不好時可以重新選檔，不必重新整理頁面", async ({ page }) => {
  await page.goto("/zh-tw/repair-pdf/");
  await page.setInputFiles("#file", { name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]) });
  await expect(page.locator("#status.error")).toContainText("不是有效的 PDF");
  await expect(page.locator("#run")).toHaveCount(0);
  await page.setInputFiles("#file", { name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello, not really a pdf") });
  await page.click("#run");
  await expect(page.locator("#repairError")).toBeVisible(); // 錯誤固定顯示在面板上
  await page.click("#startOver");
  await expect(page.locator("#file")).toBeAttached();
});

test("頁碼範圍超出頁數：說超出頁數，不說看不懂", async ({ page }) => {
  await page.goto("/zh-tw/split-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.fill("#ranges", "99-100");
  await page.click("#run");
  await expect(page.locator("#rangesError")).toContainText("超出頁數");
});

test("壓縮：顯示進度、可以取消（不產生檔案），取消後可以再壓一次", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", pdf("big.pdf"));
  await expect(page.locator("#run")).toHaveText("壓縮 PDF");
  await page.click("#run");
  await expect(page.locator("#compressCancel")).toBeVisible();
  await expect(page.locator("#status")).toContainText(/壓縮中… \d+%/, { timeout: 60_000 });
  await page.click("#compressCancel");
  await expect(page.locator("#status")).toContainText("已取消壓縮", { timeout: 30_000 });
  await expect(page.locator("#compressCancel")).toBeHidden();
  await expect(page.locator(".result")).toHaveCount(0);
  await expect(page.locator("#run")).toBeEnabled();
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible({ timeout: 150_000 });
  await expect(page.locator(".result-sub")).toContainText(/縮小到|已經壓縮得很好/);
});
