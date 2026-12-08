// 瀏覽器記憶體量測（只在 chromium、MEM=1、而且 big200.pdf 存在時執行）：
//   python tests/make_big200.py；MEM=1 npx playwright test e2e/memory.spec.ts --project=chromium
// 量的是分頁的 renderer 行程（主執行緒＋Web Worker＋WASM 都在裡面）的私有記憶體，每 300 ms 取樣一次，記下峰值。
// 結果寫到 test-results/memory.txt。Windows 用 PowerShell 讀行程記憶體，其他系統用 ps。
import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";
import { execFile } from "node:child_process";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const BIG = path.join(FIX, "big200.pdf");
const MID = path.join(FIX, "big.pdf");
const OUT = path.join(FIX, "..", "..", "test-results", "memory.txt");

/** 行程的私有記憶體（MB） */
function privateMB(pids: number[]): Promise<number> {
  return new Promise((resolve) => {
    const done = (err: unknown, out: string) => resolve(err ? 0 : Math.round(out.split(/\s+/).filter(Boolean).reduce((a, b) => a + Number(b), 0) / 1048576));
    if (process.platform === "win32")
      execFile("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${pids.join(",")} -ErrorAction SilentlyContinue).PrivateMemorySize64`], (e, o) => done(e, o));
    else execFile("ps", ["-o", "rss=", "-p", pids.join(",")], (e, o) => done(e, o.split(/\s+/).filter(Boolean).map(k => String(Number(k) * 1024)).join(" ")));
  });
}

/** renderer 行程（chromium 的分頁與它的 worker） */
async function rendererPids(page: Page): Promise<number[]> {
  const cdp = await page.context().browser()!.newBrowserCDPSession();
  const info = await cdp.send("SystemInfo.getProcessInfo") as { processInfo: { type: string; id: number }[] };
  await cdp.detach();
  return info.processInfo.filter(p => p.type === "renderer").map(p => p.id);
}

/** 量一段操作期間的峰值：開始前、峰值、結束後 */
async function measure(page: Page, label: string, log: string[], fn: () => Promise<void>) {
  const pids = await rendererPids(page);
  const before = await privateMB(pids);
  let peak = before, stop = false;
  const sampler = (async () => { while (!stop) { peak = Math.max(peak, await privateMB(await rendererPids(page))); await new Promise(r => setTimeout(r, 300)); } })();
  const t0 = Date.now();
  await fn();
  const ms = Date.now() - t0;
  stop = true; await sampler;
  const after = await privateMB(await rendererPids(page));
  peak = Math.max(peak, after);
  log.push(`${label}：開始前 ${before} MB，峰值 ${peak} MB，結束後 ${after} MB（${ms} ms）`);
}

test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } }); });

test("記憶體量測：編輯器、整理頁面（縮圖）、壓縮，10 MB 與 194 MB 的檔案", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium" || !process.env.MEM || !fs.existsSync(BIG), "MEM=1 且有 big200.pdf 時才在 chromium 量");
  test.setTimeout(900_000);
  const log: string[] = [`Chromium ${page.context().browser()!.version()}，${process.platform}`];

  for (const [file, pages] of [[MID, 20], [BIG, 1000]] as const) {
    const name = `${path.basename(file)}（${Math.round(fs.statSync(file).size / 1048576)} MB，${pages} 頁）`;
    await page.goto("/zh-tw/edit-pdf/");
    await page.waitForLoadState("networkidle");
    await measure(page, `${name} 編輯器：開檔＋顯示第 1 頁`, log, async () => {
      await page.setInputFiles("#file", file);
      await expect(page.locator("#status")).toContainText(`${pages} 頁`, { timeout: 120_000 });
      await expect(page.locator(".span-item").first()).toBeVisible({ timeout: 60_000 });
    });
    await measure(page, `${name} 編輯器：改字＋下載`, log, async () => {
      await page.locator(".span-item").first().click();
      // 刪掉最後一個字（一定放得下）
      const before = await page.inputValue("#eText");
      await page.fill("#eText", before.trimEnd().slice(0, -1) || "1");
      await page.click("#apply");
      await expect(page.locator("#status")).toContainText("已套用", { timeout: 60_000 });
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 300_000 }), page.click("#download")]);
      await dl.saveAs(info.outputPath("edit-out.pdf"));
    });

    await page.goto("/zh-tw/organize-pdf/");
    await measure(page, `${name} 整理頁面：載入＋畫完前 ${Math.min(pages, 60)} 張縮圖`, log, async () => {
      await page.setInputFiles("#file", file);
      await expect(page.locator(".page-card")).toHaveCount(pages, { timeout: 120_000 });
      // 一路捲下去，讓看得到的縮圖都畫出來
      for (let k = 0; k < Math.min(pages, 60); k += 12) {
        await page.locator(`.page-card[data-page="${k}"]`).scrollIntoViewIfNeeded();
        await expect(page.locator(`.page-card[data-page="${k}"] canvas[data-loaded="1"]`)).toHaveCount(1, { timeout: 60_000 });
      }
    });

    await page.goto("/zh-tw/compress-pdf/");
    await measure(page, `${name} 壓縮（一般）`, log, async () => {
      await page.setInputFiles("#file", file);
      await page.click("#run");
      await expect(page.locator(".result-sub")).toBeVisible({ timeout: 600_000 });
    });
  }
  fs.writeFileSync(OUT, log.join("\n"));
  console.log(log.join("\n"));
});
