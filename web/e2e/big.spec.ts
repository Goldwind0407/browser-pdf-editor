// 大檔實測（只在 chromium、而且 big200.pdf 存在時執行）：python tests/make_big200.py
import { test, expect } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";

// 編輯器左側預設是「頁面」縮圖；這裡的測試會點文字清單，所以先記成「文字區塊」分頁
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } }); });

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const BIG = path.join(FIX, "big200.pdf");

test("瀏覽器裡開 194 MB、1000 頁：開檔、跳到最後一頁改字、下載", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || !fs.existsSync(BIG), "只在 chromium 跑大檔");
  test.setTimeout(240_000);
  const log: string[] = [];
  const t = () => Date.now();
  await page.goto("/zh-tw/edit-pdf/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".drop-note")).toContainText("200 MB");

  let t0 = t();
  await page.setInputFiles("#file", BIG);
  await expect(page.locator("#status")).toContainText("1000 頁", { timeout: 60_000 });
  log.push(`開檔＋顯示第 1 頁：${t() - t0} ms`);

  t0 = t();
  await page.selectOption("#page", "999");
  await expect(page.locator(".span-item", { hasText: "Page 1000" })).toBeVisible({ timeout: 30_000 });
  log.push(`跳到第 1000 頁：${t() - t0} ms`);

  t0 = t();
  await page.locator(".span-item", { hasText: "Page 1000" }).click();
  await page.fill("#eText", "Page 1000 total: 2,100 USD");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "2,100" })).toBeVisible({ timeout: 30_000 });
  log.push(`改字＋重新顯示：${t() - t0} ms`);

  t0 = t();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.click("#download")]);
  const out = info.outputPath("big-out.pdf");
  await dl.saveAs(out);
  log.push(`下載：${t() - t0} ms，輸出 ${Math.round(fs.statSync(out).size / 1048576)} MB`);
  fs.writeFileSync(path.join(path.dirname(FIX), "..", "test-results", "big-browser.txt"), log.join("\n"));
  console.log(log.join("\n"));
});
