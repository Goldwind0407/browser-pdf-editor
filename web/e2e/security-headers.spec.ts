// 安全標頭（public/_headers，程式碼審查 12/18；12/24 起 CSP 直接生效）：本機預覽套用同一份標頭（vite.config.ts），
// 主要流程（編輯器改字、OCR 兩種引擎、合併、壓縮）都要照常完成、沒有違規；主題那一段內嵌程式的雜湊值要和標頭裡的一致。
// 其他 e2e 也都在這個政策下跑（e2e/test.ts 會檢查有沒有違規）。
import { test, expect, type Page } from "./test";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { siteHeaders } from "../scripts/site-headers.mjs";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const FIX = path.join(ROOT, "tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });
const H = siteHeaders();

/** 收集這一頁的違規（事件比主控台訊息完整） */
async function watch(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", e => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
}
const violations = (page: Page) => page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? ["沒有開始收集"]);

test.describe("故意觸發", () => {
  test.use({ triggersCsp: true });
  test("安全政策真的會擋：頁面裡塞進來的程式不會執行", async ({ page }) => {
    await watch(page);
    const resp = await page.goto("/zh-tw/edit-pdf/");
    expect(resp!.headers()["content-security-policy"]).toBe(H["Content-Security-Policy"]);
    await page.evaluate(() => { const s = document.createElement("script"); s.textContent = "window.__injected = 1"; document.head.append(s); });
    expect(await page.evaluate(() => (window as unknown as { __injected?: number }).__injected)).toBeUndefined();
    // 違規事件是非同步送出的（WebKit 會晚一點）
    await expect.poll(async () => (await violations(page)).join()).toContain("script-src");
  });
});

test("標頭檔：安全標頭都有，主題那一段內嵌程式的雜湊值和 CSP 裡的一致", async ({ page }) => {
  expect(H["X-Frame-Options"]).toBe("SAMEORIGIN");
  expect(H["Content-Security-Policy"]).toContain("frame-ancestors 'self'");
  expect(H["Permissions-Policy"]).toContain("local-fonts=(self)");
  expect(H["Permissions-Policy"]).toContain("camera=()");
  expect(H["Strict-Transport-Security"]).toMatch(/max-age=\d{7,}/);
  for (const url of ["/", "/zh-tw/edit-pdf/", "/fr/merge-pdf/"]) {
    await page.goto(url);
    const inline = await page.evaluate(() => [...document.querySelectorAll("script:not([src]):not([type])")].map(s => s.textContent ?? ""));
    expect(inline.length, url).toBeGreaterThan(0);
    for (const s of inline) {
      const hash = `'sha256-${crypto.createHash("sha256").update(s).digest("base64")}'`;
      expect(H["Content-Security-Policy"], url).toContain(hash);
    }
  }
});

test("CSP 生效時：編輯器開檔改字、下載都正常，沒有違規", async ({ page }) => {
  await watch(page);
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator(".span-item")).toHaveCount(6);
  await page.locator(".span-item", { hasText: "報價單" }).click();
  await page.fill("#eText", "報價單 編號 A321");
  await expect(page.locator("#planNote")).toContainText("完全一致");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "A321" })).toHaveCount(1);
  // 原字型缺的字：要下載備援字型
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨期限：八天");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "八天" })).toHaveCount(1, { timeout: 30_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(dl.suggestedFilename()).toMatch(/\.pdf$/);
  expect(await violations(page)).toEqual([]);
});

test("CSP 生效時：合併、壓縮正常，沒有違規", async ({ page }) => {
  await watch(page);
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), pdf("multipage.pdf")]);
  await page.click("#run");
  await expect(page.locator(".result:not(.warn)")).toBeVisible({ timeout: 30_000 });
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible({ timeout: 60_000 });
  expect(await violations(page)).toEqual([]);
});

test("CSP 生效時：OCR（快速＝Tesseract、精準＝PaddleOCR）都能辨識，沒有違規", async ({ page }) => {
  test.setTimeout(300_000);
  await watch(page);
  for (const quality of ["fast", "best"]) {
    await page.goto("/zh-tw/ocr-pdf/");
    await page.setInputFiles("#file", pdf("ocr.pdf"));
    await page.check(`input[name="ocrQuality"][value="${quality}"]`);
    await page.click("#run");
    await expect(page.locator(".result-sub"), quality).toContainText("已辨識 2 頁", { timeout: 240_000 });
  }
  expect(await violations(page)).toEqual([]);
});

test("正式站：引擎、程式、字型有壓縮傳送（_headers 不能有 no-transform）", async ({ request, baseURL }) => {
  test.skip(!/^https:/.test(baseURL ?? ""), "只有正式站（Cloudflare）會壓縮");
  const html = await (await request.get("/edit-pdf/")).text();
  const main = /\/assets\/main-[\w-]+\.js/.exec(html)![0];
  for (const url of [main, "/fonts/NotoSerif-Regular.ttf"]) {
    const r = await request.get(url, { headers: { "Accept-Encoding": "gzip, br" } });
    expect(r.headers()["content-encoding"], url).toMatch(/gzip|br/);
  }
});
