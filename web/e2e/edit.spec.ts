import { test, expect, type Request } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const textOf = (file: string) =>
  mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf").loadPage(0).toStructuredText("preserve-whitespace").asText();

test("開檔 → 改字（原字型 + 缺字備援）→ 下載，全程沒有上傳", async ({ page }, info) => {
  const requests: Request[] = [];
  page.on("request", r => requests.push(r));
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));

  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator(".span-item")).toHaveCount(6);

  // 1. 原字型有的字
  await page.locator(".span-item", { hasText: "報價單" }).click();
  await page.fill("#eText", "報價單 編號 A321");
  await expect(page.locator("#planNote")).toContainText("完全一致");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "A321" })).toHaveCount(1);

  // 2. 原字型缺「八」→ 下載備援字型並提示不一致
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await expect(page.locator("#eBg")).not.toHaveValue("#ffffff");
  const bg = (await page.locator("#eBg").inputValue()).slice(1).match(/../g)!.map(x => parseInt(x, 16));
  [217, 235, 255].forEach((v, k) => expect(Math.abs(bg[k] - v)).toBeLessThanOrEqual(2));
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("思源黑體", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);

  // 3. 太長 → 錯誤訊息
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 1,200,000,000,000,000,000 USD");
  await page.click("#apply");
  await expect(page.locator("#editError")).toContainText("超過範圍");

  // 4. 復原 / 重做
  await page.click("#undo");
  await expect(page.locator(".span-item", { hasText: "十二月五日" })).toHaveCount(1);
  await page.click("#redo");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);

  // 5. 下載並驗證內容
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(download.suggestedFilename()).toBe("basic_edited.pdf");
  const out = info.outputPath("out.pdf");
  await download.saveAs(out);
  const t = textOf(out);
  expect(t).toContain("A321");
  expect(t).toContain("十二月八日");
  expect(t).not.toContain("A123");
  expect(fs.statSync(out).size).toBeLessThan(300_000);

  await page.screenshot({ path: info.outputPath("editor.png"), fullPage: true });

  // 隱私：沒有任何送出資料的請求，也沒有連到其他網站
  const leaks = requests.filter(r => r.method() !== "GET" || !r.url().startsWith("http://localhost:4173"));
  expect(leaks.map(r => `${r.method()} ${r.url()}`)).toEqual([]);
  expect(errors).toEqual([]);
});

test("缺字時可改用本機同名字型補字，結果完全一致", async ({ page }) => {
  test.skip(!fs.existsSync("C:/Windows/Fonts/msjh.ttc"), "需要 Windows 的微軟正黑體");
  // 模擬 Local Font Access API：回傳本機的微軟正黑體（真實瀏覽器會先跳出授權詢問）
  await page.route("**/__local_font__/msjh.ttc", r => r.fulfill({ body: fs.readFileSync("C:/Windows/Fonts/msjh.ttc") }));
  await page.addInitScript(() => {
    (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts = async () => [
      { postscriptName: "MicrosoftJhengHeiRegular", fullName: "Microsoft JhengHei", family: "Microsoft JhengHei", style: "Regular",
        blob: async () => (await fetch("/__local_font__/msjh.ttc")).blob() },
    ];
  });
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  const btn = page.getByRole("button", { name: /用我電腦上的/ });
  await expect(btn).toBeVisible({ timeout: 30_000 });
  await btn.click();
  await expect(page.locator("#planNote")).toContainText("同名字型，完全一致", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);
});

test("原文是網站有提供的開源字型（Roboto）→ 自動下載同一套補字，完全一致（方法 4）", async ({ page }) => {
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "roboto.pdf"));
  await page.locator(".span-item", { hasText: "Invoice" }).click();
  await page.fill("#eText", "Invoice 2099");
  await expect(page.locator("#planNote")).toContainText("網站提供的同一套開源字型", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "2099" })).toHaveCount(1);
});

test("缺的字在同份 PDF 其他頁 → 沿用原字型（方法 2）", async ({ page }) => {
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "multisubset.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("取自本文件其他頁");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);
});

test("自選字型檔：同名 → 完全一致；不同名 → 標示不一致（方法 3）", async ({ page }) => {
  test.skip(!fs.existsSync("C:/Windows/Fonts/kaiu.ttf") || !fs.existsSync("C:/Windows/Fonts/msjh.ttc"), "需要 Windows 字型");
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  // 等字型提示穩定（輸入後 0.25 秒會重新產生提示區），再選字型檔
  await expect(page.locator("#planNote")).toContainText("思源黑體", { timeout: 30_000 });
  await expect(page.locator("input[data-font-file]")).toHaveCount(1);
  // 用記憶體中的檔案內容：Playwright 的 Windows 版 WebKit 直接讀系統字型資料夾的檔案偶爾會失敗（實際 Safari 不受影響）
  const asFile = (p: string) => ({ name: path.basename(p), mimeType: "font/ttf", buffer: fs.readFileSync(p) });
  await page.setInputFiles("input[data-font-file]", asFile("C:/Windows/Fonts/kaiu.ttf"));
  await expect(page.locator("#planNote")).toContainText("你選的字型檔", { timeout: 30_000 });
  await page.setInputFiles("input[data-font-file]", asFile("C:/Windows/Fonts/msjh.ttc"));
  await expect(page.locator("#planNote")).toContainText("完全一致", { timeout: 30_000 });
});

test("使用者回報的情境：在「實施目的：」下面加一行 → 範圍自動延伸、警告會蓋到下一行、字型顯示真實名稱", async ({ page }) => {
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "generic.pdf"));
  await page.locator(".span-item", { hasText: "實施目的" }).click();
  const y1Before = Number(await page.inputValue("#eY1"));
  await page.fill("#eText", "實施目的：\n你好呀");
  await page.locator("#pushDown").uncheck(); // 這個情境測「覆蓋」模式
  // 換行不是缺字；「你好呀」原字型沒有 → 提示提供原字型，名稱是真實名稱而不是 CIDFont+F2
  await expect(page.locator("#planNote")).toContainText("Microsoft JhengHei", { timeout: 30_000 });
  await expect(page.locator("#planNote")).not.toContainText("「\n」");
  expect(Number(await page.inputValue("#eY1"))).toBeGreaterThan(y1Before + 10);
  await expect(page.locator("#overlapNote")).toContainText("激勵雙向對話溝通");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "你好呀" })).toHaveCount(1);
  await expect(page.locator(".span-item", { hasText: "實施目的" })).toHaveCount(1);
});

test("整行編輯：中英混排的一行合在一起改，英文保留原樣式；可切回逐區塊", async ({ page }) => {
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "mixed.pdf"));
  await expect(page.locator("#lineMode")).toBeChecked();
  await expect(page.locator(".span-item")).toHaveText(["保密 CONFIDENTIAL", "被考評人姓名:李金峰", "開始日期"]);
  await page.locator(".span-item", { hasText: "CONFIDENTIAL" }).click();
  await page.fill("#eText", "密保 CONFIDENTIAL");
  await expect(page.locator("#planNote")).toContainText("完全一致");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "密保 CONFIDENTIAL" })).toHaveCount(1);
  // 切回逐區塊：同一行又拆回好幾塊，而且選擇會被記住
  await page.locator("#lineMode").uncheck();
  await expect(page.locator(".span-item")).toHaveCount(6);
  await page.reload();
  await expect(page.locator("#lineMode")).not.toBeChecked();
});

test("多行預設往下推：下一行保留並往下移，不會被刪", async ({ page }) => {
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "generic.pdf"));
  const nextLine = page.locator(".span-item", { hasText: "激勵雙向對話溝通" });
  await page.locator(".span-item", { hasText: "實施目的" }).click();
  const y1 = await page.inputValue("#eY1");
  await page.fill("#eText", "實施目的：\n實施目的");
  await expect(page.locator("#pushDown")).toBeChecked();
  await expect(page.locator("#overlapNote")).toContainText("往下移");
  expect(await page.inputValue("#eY1")).toBe(y1); // 範圍不延伸
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "實施目的" })).toHaveCount(2);
  await expect(nextLine).toHaveCount(1);
});

test("密碼保護與掃描檔顯示提示，不當機", async ({ page }) => {  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "encrypted.pdf"));
  await expect(page.locator("#status")).toContainText("密碼");
  await page.setInputFiles("#file", path.join(FIX, "scanned.pdf"));
  await expect(page.locator("#status")).toContainText("掃描檔");
});

test("頁尾連結：隱私權、條款、原始碼都能開啟", async ({ page, request }, info) => {
  await page.goto("/zh-tw/");
  await page.screenshot({ path: info.outputPath("home.png"), fullPage: true });
  await expect(page.locator("details")).toHaveCount(7);
  await page.click("footer >> text=隱私權政策");
  await expect(page.locator("h1")).toHaveText("隱私權政策");
  await page.goto("/zh-tw/");
  await page.click("footer >> text=使用條款");
  await expect(page.locator("h1")).toHaveText("使用條款");
  const zip = await request.get("/source.zip");
  expect(zip.status()).toBe(200);
  expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");
});

test("20 頁、約 10 MB 的檔案 5 秒內顯示第一頁（驗收第 7 項）", async ({ page }) => {
  const big = path.join(FIX, "big.pdf");
  test.skip(!fs.existsSync(big), "先執行 python tests/make_fixtures.py 產生 big.pdf");
  await page.goto("/zh-tw/");
  await page.waitForLoadState("networkidle");
  const t0 = Date.now();
  await page.setInputFiles("#file", big);
  await expect(page.locator(".span-item", { hasText: "Report page 1" })).toBeVisible({ timeout: 10_000 });
  const ms = Date.now() - t0;
  console.log(`big.pdf (${(fs.statSync(big).size / 1048576).toFixed(1)} MB) first page in ${ms} ms`);
  expect(ms).toBeLessThan(5000);
});

test("手機寬度沒有水平捲動", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-tw/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
