// README 用的網站截圖（只在 chromium、SHOTS=1 時執行）：SHOTS=1 npx playwright test e2e/screenshots.spec.ts --project=chromium
// 輸出到 docs/screenshots/*.png。示範檔 docs/screenshots/demo.pdf 由 make_demo.py 產生（內容全是虛構的）。
import { test, expect, type Page } from "@playwright/test";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const FIX = path.join(ROOT, "web", "tests", "fixtures");
const DEMO = path.join(SHOTS, "demo.pdf");

test.skip(({ browserName }) => browserName !== "chromium" || !process.env.SHOTS, "SHOTS=1 才在 chromium 截圖");
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
test.beforeEach(async ({ page }) => {
  // 編輯器左側先顯示「文字區塊」清單
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

// 狀態提示（「已開啟」「已套用」）不會自己消失，截圖時藏起來
const hideStatus = (page: Page) => page.addStyleTag({ content: "#status{display:none!important}" });
const shot = async (page: Page, name: string) => { await hideStatus(page); await page.screenshot({ path: path.join(SHOTS, name) }); };

test("編輯器：點日期直接改，沿用原字型", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/edit-pdf/");
  await page.setInputFiles("#file", DEMO);
  const box = page.getByRole("button", { name: /^Edit .*January 17/ });
  await expect(box).toBeVisible({ timeout: 30_000 });
  await box.click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await ed.press("Control+a");
  await ed.pressSequentially("Saturday, January 24, 2027");
  await expect(page.locator("#planNote")).not.toBeEmpty({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await shot(page, "editor.png");
  // 套用後的樣子（新字和旁邊的原文同一套字型）
  await ed.press("Control+Enter");
  await expect(page.locator(".span-item", { hasText: "January 24" })).toHaveCount(1, { timeout: 30_000 });
  // 看到的是頁面本身（不是編輯中的預覽）；選取框留著標出改過的那一行
  await page.waitForTimeout(1500);
  await hideStatus(page);
  await page.locator("#canvasWrap").screenshot({ path: path.join(SHOTS, "editor-applied.png") });
});

test("掃描檔：辨識後直接改一行", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "scan.pdf"));
  await page.selectOption("#scanLang", "chi_tra+eng"); // 示範檔有中英文
  await page.click("#scanRun");
  await expect(page.locator("#scanBox")).toBeHidden({ timeout: 180_000 });
  await page.locator(".span-item", { hasText: "Invoice" }).click();
  await expect(page.locator("#planNote")).toContainText("Helvetica", { timeout: 30_000 });
  await page.fill("#eText", "Invoice number 2026-342");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1, { timeout: 30_000 });
  await page.locator(".span-item", { hasText: "2026-342" }).click();
  await page.waitForTimeout(800);
  await shot(page, "scan.png");
});

test("首頁：工具一覽", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await shot(page, "home.png");
});

test("整理頁面：縮圖拖曳排序", async ({ page }) => {
  await page.goto("/organize-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "multipage.pdf"));
  await expect(page.locator('.page-card canvas[data-loaded="1"]').first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, "organize.png");
});

test.describe("手機", () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  test("手機上編輯", async ({ page }) => {
    await page.goto("/edit-pdf/");
    await page.setInputFiles("#file", DEMO);
    await expect(page.getByRole("button", { name: /^Edit .*January 17/ })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await shot(page, "mobile.png");
  });
});
