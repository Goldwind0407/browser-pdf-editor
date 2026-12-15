// 2026-12 第二輪外部測試報告的修正
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });

test("簡中文件用了繁中字型名稱：打原檔沒有的字，照樣用替代字型寫得出來", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", pdf("sc-tcfont.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await page.locator(".span-item", { hasText: "公园" }).click();
  await page.fill("#eText", "我们周末去海边散步");
  await expect(page.locator("#planNote")).not.toHaveClass(/error/, { timeout: 30_000 });
  await expect(page.locator("#planNote")).toContainText("思源黑体", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "海边" })).toHaveCount(1);
});

test("整段自動重排開著：文字太長，按「縮小到 X pt 放得下」之後真的能套用，字級不會跳回去", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#paraMode")).toBeChecked();
  await page.locator(".span-item", { hasText: "交貨" }).click();
  const size0 = parseFloat(await page.locator("#eSize").inputValue());
  await page.fill("#eText", "交貨日期：十二月一日前由倉庫管理員專人親自簽收並回傳簽收單，逾期未送達者依合約規定計算違約金");
  await page.click("#apply");
  const fit = page.locator("#editError .fit-size");
  await expect(fit).toBeVisible({ timeout: 15_000 });
  await fit.click();
  const size1 = parseFloat(await page.locator("#eSize").inputValue());
  expect(size1).toBeLessThan(size0);
  await page.waitForTimeout(600);
  expect(parseFloat(await page.locator("#eSize").inputValue())).toBe(size1);
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "親自簽收" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("#editError")).toBeEmpty();
});

test("編輯器打不開損壞的 PDF：提示改用「修復 PDF」", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n1 0 obj garbage\n%%EOF") });
  await expect(page.locator("#status.error")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#tryRepair")).toHaveAttribute("href", "/zh-tw/repair-pdf/");
  await expect(page.locator("#tryRepair")).toHaveText("試試「修復 PDF」");
  // 提示列本身不接受點擊（浮動提示），連結要點得到
  await page.locator("#tryRepair").click();
  await expect(page).toHaveURL(/\/zh-tw\/repair-pdf\/$/);
});

test("換語言：編輯中的檔案和還沒下載的修改一起帶過去", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 999 USD");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "999" })).toHaveCount(1);
  await page.locator("details.lang-menu summary").click();
  await page.locator('.langs a[hreflang="de"]').click();
  await page.waitForURL(/\/de\/edit-pdf\/$/);
  await expect(page.locator("#editor")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".span-item", { hasText: "Total: 999 USD" })).toHaveCount(1);
  // 修改還沒下載：離開前照樣提醒（檔案開好之後才記回「有修改」：WebKit 比較慢，等一下）
  await expect.poll(() => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })).toBe(true);
});

test("換語言：沒開檔案時照常換頁", async ({ page }) => {
  await page.goto("/edit-pdf/");
  await page.locator("details.lang-menu summary").click();
  await page.locator('.langs a[hreflang="ja"]').click();
  await page.waitForURL(/\/ja\/edit-pdf\/$/);
  await expect(page.locator("#drop")).toBeVisible();
});
