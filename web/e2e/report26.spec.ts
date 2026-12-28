// 打開檔案時畫面不亂跳（12/28 瀏覽統計：編輯器約一半的瀏覽 CLS 超過 0.25）。
// PDF 引擎晚 1.2 秒才到（慢的網路、第一次來的人）：版面要在選檔後馬上換好，不能等開好了才跳。
import { test, expect, type Page } from "./test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const fix = (f: string) => path.join(FIX, f);
type Shift = { v: number; src: string };

test.beforeEach(async ({ context }) => {
  await context.route(/mupdf[^/]*\.wasm/, async r => { await new Promise(ok => setTimeout(ok, 1200)); await r.continue(); });
});
/** 瀏覽器算進 CLS 的移動（使用者操作後 500 毫秒內的不算）；只有 Chromium 有這個 API，其他瀏覽器回傳空的 */
async function watch(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: { v: number; src: string }[] };
    w.__shifts = [];
    if (!PerformanceObserver.supportedEntryTypes.includes("layout-shift")) return;
    new PerformanceObserver(l => {
      for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node?: Element | null }[] }[])
        if (!e.hadRecentInput) w.__shifts.push({ v: e.value, src: e.sources.map(s => s.node?.id || s.node?.className || s.node?.nodeName).join(", ") });
    }).observe({ type: "layout-shift", buffered: true });
  });
}
async function expectStill(page: Page) {
  await page.waitForTimeout(700); // 縮圖、欄位、面板都放好
  const shifts = await page.evaluate(() => (window as unknown as { __shifts: Shift[] }).__shifts);
  expect(shifts.reduce((s, x) => s + x.v, 0), JSON.stringify(shifts.filter(x => x.v > 0.01))).toBeLessThan(0.1);
}
const ready = (page: Page) => page.waitForFunction(() => !document.querySelector("#app .app-loading"));

for (const [name, viewport] of [["電腦", { width: 1440, height: 900 }], ["手機", { width: 390, height: 780 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport });
    test("編輯器：開得慢就先切到開啟中的畫面，開好時不跳", async ({ page }) => {
      await watch(page);
      await page.goto("/zh-tw/edit-pdf/"); await ready(page);
      await page.locator("#file").setInputFiles(fix("para.pdf"));
      await expect(page.locator("#opening")).toBeVisible({ timeout: 1000 });
      await expect(page.locator(".tool-hero")).toBeHidden();
      await expect(page.locator("#editor")).toBeVisible({ timeout: 20_000 });
      await expect(page.locator("#opening")).toBeHidden();
      await expect(page.locator("#overlay .box").first()).toBeVisible();
      await expectStill(page);
    });
    for (const [slug, file] of [["compress-pdf", "para.pdf"], ["pdf-to-excel", "ledger.pdf"], ["fill-pdf-form", "form.pdf"], ["watermark-pdf", "para.pdf"], ["crop-pdf", "multipage.pdf"]])
      test(`${slug}：開好時不跳`, async ({ page }) => {
        await watch(page);
        await page.goto(`/ja/${slug}/`); await ready(page);
        await page.locator("#file").setInputFiles(fix(file));
        await expect(page.locator(".tool-work")).toBeVisible({ timeout: 20_000 });
        await expect(page.locator("canvas[data-loaded]").first()).toBeVisible({ timeout: 20_000 });
        await expectStill(page);
        expect(await page.evaluate(() => document.body.classList.contains("opening-file"))).toBe(false);
      });
  });
}

test("開不了的檔案：回到選檔的畫面，再選一份好的照常打開", async ({ page }, info) => {
  const bad = path.join(info.outputDir, "bad.pdf");
  fs.mkdirSync(info.outputDir, { recursive: true });
  fs.writeFileSync(bad, "不是 PDF" + os.EOL);
  await page.goto("/zh-tw/edit-pdf/"); await ready(page);
  await page.locator("#file").setInputFiles(bad);
  await expect(page.locator("#opening")).toBeVisible({ timeout: 1000 });
  await expect(page.locator("#status.error")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#opening")).toBeHidden();
  await expect(page.locator("#drop")).toBeVisible();
  await expect(page.locator(".tool-hero")).toBeVisible();
  await page.locator("#file").setInputFiles(fix("para.pdf"));
  await expect(page.locator("#editor")).toBeVisible({ timeout: 20_000 });
});

test("從首頁帶檔案過來：一進編輯器就是開啟中的畫面", async ({ page }) => {
  await page.goto("/zh-tw/");
  await page.locator("#homeFile").setInputFiles(fix("para.pdf"));
  await page.locator('#homeTools a[data-slug="edit-pdf"]').click();
  await expect(page.locator("#opening")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#editor")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#docName")).toHaveText("para.pdf");
});

test("重新開始：說明文章回到選檔區下面", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/zh-tw/compress-pdf/"); await ready(page);
  const top = () => page.locator("article.content").evaluate(e => Math.round(e.getBoundingClientRect().top + scrollY));
  const before = await top();
  await page.locator("#file").setInputFiles(fix("para.pdf"));
  await expect(page.locator(".tool-work")).toBeVisible({ timeout: 20_000 });
  expect(await top()).toBeGreaterThanOrEqual(880);
  await page.locator("#run").click();
  await expect(page.locator(".result")).toBeVisible({ timeout: 30_000 });
  await page.locator(".result .btn", { hasText: "重新開始" }).or(page.locator(".result-actions .btn").nth(1)).first().click();
  await expect(page.locator("#file")).toBeAttached();
  expect(await top()).toBe(before);
});
