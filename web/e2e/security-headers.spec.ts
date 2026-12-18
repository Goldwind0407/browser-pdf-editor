// 安全標頭（public/_headers，程式碼審查 12/18）：完整的 CSP 先用 Report-Only 上線。這裡把它當成「真的會擋」套在每個回應上，
// 主要流程（編輯器改字、OCR 兩種引擎、合併、壓縮）都要照常完成、沒有違規；主題那一段內嵌程式的雜湊值要和標頭裡的一致。
import { test, expect, type Page } from "./test";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const FIX = path.join(ROOT, "tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });

/** _headers 裡「/*」那一段的標頭 */
function siteHeaders(): Record<string, string> {
  const lines = fs.readFileSync(path.join(ROOT, "public/_headers"), "utf8").split(/\r?\n/);
  const out: Record<string, string> = {};
  let on = false;
  for (const l of lines) {
    if (/^\S/.test(l) && !l.startsWith("#")) { on = l.trim() === "/*"; continue; }
    const m = on ? /^\s+([\w-]+):\s*(.+)$/.exec(l) : null;
    if (m) out[m[1]] = m[2];
  }
  return out;
}
const H = siteHeaders();
// Report-Only 的政策 + 直接生效的 frame-ancestors 等，合成一個「會擋」的政策（同名的指令只留一個）
const directives = new Map<string, string>();
for (const d of `${H["Content-Security-Policy-Report-Only"]}; ${H["Content-Security-Policy"]}`.split(";").map(s => s.trim()).filter(Boolean)) {
  const name = d.split(/\s+/)[0];
  if (!directives.has(name)) directives.set(name, d);
}
const ENFORCED = [...directives.values()].join("; ");

/** 本站的回應都加上會擋的 CSP（Worker 的腳本也加）；收集違規 */
async function enforce(page: Page): Promise<() => string[]> {
  const seen: string[] = [];
  page.on("console", m => { if (/Content[- ]Security[- ]Policy|Refused to/i.test(m.text())) seen.push(m.text()); });
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", e => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.route(/^http:\/\/localhost:\d+\//, async route => {
    const resp = await route.fetch();
    await route.fulfill({ response: resp, headers: { ...resp.headers(), "content-security-policy": ENFORCED } });
  });
  return () => seen;
}
const violations = async (page: Page, seen: () => string[]) =>
  [...seen(), ...(await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []))];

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
      expect(H["Content-Security-Policy-Report-Only"], url).toContain(hash);
    }
  }
});

test("CSP 生效時：編輯器開檔改字、下載都正常，沒有違規", async ({ page }) => {
  const seen = await enforce(page);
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
  expect(await violations(page, seen)).toEqual([]);
});

test("CSP 生效時：合併、壓縮正常，沒有違規", async ({ page }) => {
  const seen = await enforce(page);
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), pdf("multipage.pdf")]);
  await page.click("#run");
  await expect(page.locator(".result:not(.warn)")).toBeVisible({ timeout: 30_000 });
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible({ timeout: 60_000 });
  expect(await violations(page, seen)).toEqual([]);
});

test("CSP 生效時：OCR（快速＝Tesseract、精準＝PaddleOCR）都能辨識，沒有違規", async ({ page }) => {
  test.setTimeout(300_000);
  const seen = await enforce(page);
  for (const quality of ["fast", "best"]) {
    await page.goto("/zh-tw/ocr-pdf/");
    await page.setInputFiles("#file", pdf("ocr.pdf"));
    await page.check(`input[name="ocrQuality"][value="${quality}"]`);
    await page.click("#run");
    await expect(page.locator(".result-sub"), quality).toContainText("已辨識 2 頁", { timeout: 240_000 });
  }
  expect(await violations(page, seen)).toEqual([]);
});
