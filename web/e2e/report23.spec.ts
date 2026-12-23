// 12/24：部署切換的那幾秒，新網頁要的程式檔可能是 404，而且被瀏覽器記住：頁面要自己重抓、恢復正常。
// 用自己的小伺服器提供 dist，第一次要某個檔案時回 404（標頭和以前正式站一樣：快取一年）。
import { test, expect, type Browser } from "./test";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { siteHeaders } from "../scripts/site-headers.mjs";

const DIST = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../dist");
const YEAR = "public, max-age=31536000, immutable";
const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".json": "application/json", ".webp": "image/webp", ".png": "image/png" };
test.skip(/^https/.test(process.env.BASE_URL ?? ""), "只測本機建置出來的檔案");

/** fails(檔名, 第幾次要)：回傳 true 就是 404 */
async function serve(fails: (name: string, n: number) => boolean) {
  const asked = new Map<string, number>(), pages: string[] = [];
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url!, "http://x").pathname);
    const file = path.join(DIST, url.endsWith("/") ? url + "index.html" : url);
    const asset = url.startsWith("/assets/") ? path.basename(url) : "";
    if (asset) asked.set(asset, (asked.get(asset) ?? 0) + 1);
    if (url.endsWith("/")) pages.push(url);
    if (!fs.existsSync(file) || (asset && fails(asset, asked.get(asset)!))) { res.writeHead(404, { "Cache-Control": YEAR, "Content-Type": "text/html" }); res.end("not found"); return; }
    res.writeHead(200, { ...siteHeaders(), "Cache-Control": asset ? YEAR : "public, max-age=0, must-revalidate", "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, pages, close: () => { server.closeAllConnections(); server.close(); } };
}
/** 自己開 context：測試共用的那個有攔截請求，瀏覽器會停用快取 */
const fresh = (browser: Browser) => browser.newContext({ serviceWorkers: "block" });
const asset = (start: RegExp) => { const f = fs.readdirSync(path.join(DIST, "assets")).find(n => start.test(n)); if (!f) throw new Error(`找不到 ${start}`); return f; };

for (const [name, which] of [["入口程式", /^main-.*\.js$/], ["樣式", /\.css$/], ["語言檔", /^zh-TW-.*\.js$/], ["編輯器的程式", /^edit-.*\.js$/]] as const) {
  test(`${name}第一次是 404（而且被瀏覽器記住）：頁面自己恢復`, async ({ browser }) => {
    const bad = asset(which), s = await serve((f, n) => f === bad && n === 1), ctx = await fresh(browser);
    try {
      const page = await ctx.newPage();
      await page.goto(`${s.base}/zh-tw/edit-pdf/`);
      // 重新整理過，而且工具和樣式都在（沒有樣式的話 body 是瀏覽器預設的 8px 邊界）
      await expect.poll(() => s.pages.length, { timeout: 20_000 }).toBe(2);
      await expect(page.locator("html[data-ready]")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.locator("#app")).toContainText("PDF");
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).margin)).toBe("0px");
    } finally { await ctx.close(); s.close(); }
  });
}

test("檔案一直是 404：重新整理三次就停，不會停不下來", async ({ browser }) => {
  const bad = asset(/^main-.*\.js$/), s = await serve(f => f === bad), ctx = await fresh(browser);
  try {
    const page = await ctx.newPage();
    await page.goto(`${s.base}/zh-tw/edit-pdf/`);
    await expect.poll(() => s.pages.length, { timeout: 30_000 }).toBe(4);
    await page.waitForTimeout(6000);
    expect(s.pages.length).toBe(4);
  } finally { await ctx.close(); s.close(); }
});

test("工具載入完成後檔案才失敗：不重新整理，不會弄丟使用者的檔案", async ({ browser }) => {
  const s = await serve(() => false), ctx = await fresh(browser);
  try {
    const page = await ctx.newPage();
    await page.goto(`${s.base}/zh-tw/edit-pdf/`);
    await expect(page.locator("html[data-ready]")).toHaveCount(1, { timeout: 20_000 });
    await page.evaluate(() => { const l = document.createElement("script"); l.src = "/assets/gone.js"; document.head.append(l); window.dispatchEvent(new Event("vite:preloadError")); });
    await page.waitForTimeout(2000);
    expect(s.pages.length).toBe(1);
  } finally { await ctx.close(); s.close(); }
});
