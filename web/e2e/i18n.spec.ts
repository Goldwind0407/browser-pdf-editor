import { test, expect, type Request } from "./test";
import { isAnalytics } from "./analytics";
/** 測試目標網站（本機預覽或 BASE_URL 指定的正式網站）：只允許對它發出 GET 請求 */
const SITE = process.env.BASE_URL ?? "http://localhost:4173";
import path from "node:path";

// 編輯器左側預設是「頁面」縮圖；這裡的測試會點文字清單，所以先記成「文字區塊」分頁
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } }); });

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");

// [首頁網址, html lang, 首頁標題, 編輯器標題]
const PAGES: [string, string, RegExp, RegExp][] = [
  ["/", "en", /in your browser/, /Edit PDF/],
  ["/zh-tw/", "zh-Hant-TW", /瀏覽器/, /編輯 PDF/],
  ["/zh-cn/", "zh-Hans-CN", /浏览器/, /编辑 PDF/],
  ["/ja/", "ja", /ブラウザ/, /PDF 編集/],
  ["/ko/", "ko", /브라우저/, /PDF 편집/],
  ["/es/", "es", /navegador/, /Editar PDF/],
  ["/pt-br/", "pt-BR", /navegador/, /Editar PDF/],
  ["/de/", "de", /Browser/, /PDF bearbeiten/],
  ["/fr/", "fr", /navigateur/, /Modifier un PDF/],
];

for (const [url, lang, homeH1, editH1] of PAGES) {
  test(`${url} 是 ${lang} 版本：首頁工具卡片、編輯器頁、頁尾都正確`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(url);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("h1")).toHaveText(homeH1);
    await page.locator(".tool-card").first().click();
    await expect(page).toHaveURL(new RegExp(`${url}edit-pdf/$`));
    await expect(page.locator("h1")).toHaveText(editH1);
    await expect(page.locator(".content details")).toHaveCount(7);
    await expect(page.locator(".langs a")).toHaveCount(8); // 其他 8 種語言
    await page.waitForLoadState("networkidle"); // 等引擎載完，跳頁時才不會中斷下載
    expect(errors).toEqual([]);
    // 隱私權與條款頁也存在、而且是同一種語言
    await page.locator("footer nav[aria-label=links] a").first().click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("h1")).toBeVisible();
  });
}

test("說明頁（改字不換字型）：9 種語言都能從首頁與編輯器頁連過去，比較圖載得出來，按鈕通往編輯器", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  for (const [url, lang] of PAGES) {
    await page.goto(url);
    await page.locator(".feature-edit .guide-link a").click();
    await expect(page).toHaveURL(new RegExp(`${url}edit-pdf-text-same-font/$`));
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("main h2")).toHaveCount(6);
    const img = page.locator(".guide-figure img");
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), url).toBe(true);
    await expect(page.locator(".langs a")).toHaveCount(8);
    await page.locator(".guide-cta a").click();
    await expect(page).toHaveURL(new RegExp(`${url}edit-pdf/$`));
    await expect(page.locator(".content .guide-link a")).toHaveAttribute("href", `${url}edit-pdf-text-same-font/`);
    await page.waitForLoadState("networkidle"); // 等引擎載完，跳頁時才不會中斷下載
  }
  expect(errors).toEqual([]);
});

test("英文版完整流程：繁中文件缺字時用繁中備援字型（跟文件，不跟介面語言），全程沒有上傳", async ({ page }) => {
  const requests: Request[] = [];
  page.on("request", r => requests.push(r));
  await page.goto("/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#status")).toContainText("Opened basic.pdf");
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("Noto Sans TC", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);
  // 錯誤訊息也是英文
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 1,200,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000 USD");
  await page.click("#apply");
  await expect(page.locator("#editError")).toContainText(/too long/);
  const leaks = requests.filter(r => !isAnalytics(r, SITE) && (r.method() !== "GET" || !r.url().startsWith(SITE)));
  expect(leaks.map(r => `${r.method()} ${r.url()}`)).toEqual([]);
});

test("日文版：假名缺字時用日文備援字型", async ({ page }) => {
  await page.goto("/ja/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "納品日：十二月八日です");
  await expect(page.locator("#planNote")).toContainText("Noto Sans JP", { timeout: 30_000 });
});

test.describe("瀏覽器語言是日文", () => {
  test.use({ locale: "ja-JP" });
  test("英文首頁顯示「切換到日本語」建議，按下後記住選擇", async ({ page }) => {
    await page.goto("/");
    const bar = page.locator("#langSuggest");
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("日本語");
    await bar.locator("a").click();
    await expect(page).toHaveURL(/\/ja\/$/);
    await page.goto("/");
    await expect(page.locator("#langSuggest")).toBeHidden(); // 已記住選擇，不再提示
  });
  test("已經在日文頁面就不提示", async ({ page }) => {
    await page.goto("/ja/");
    await expect(page.locator("#langSuggest")).toBeHidden();
  });
});

test("工具頁的「更多工具」只列和這個工具有關的四個，和結果畫面「接著處理」的一樣", async ({ page }) => {
  for (const p of ["/merge-pdf/", "/pt-br/add-page-numbers/", "/zh-tw/edit-pdf/"]) {
    await page.goto(p);
    const shown = await page.locator(".related .tool-card").evaluateAll(els => els.map(e => e.getAttribute("href")));
    const next = await page.locator("#next-tools").evaluate(t => [...(t as HTMLTemplateElement).content.querySelectorAll(".tool-card")].map(e => e.getAttribute("href")));
    expect(shown, p).toHaveLength(4);
    expect(shown, p).toEqual(next);
  }
});

test("手機寬度：9 種語言的頁首都不超出畫面，站名放不下時整個收起來", async ({ page }) => {
  for (const [url] of PAGES) {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`${url}merge-pdf/`);
    for (const w of [320, 360, 361, 390, 414, 430, 720]) {
      await page.setViewportSize({ width: w, height: 800 });
      const r = await page.evaluate(() => {
        const box = (s: string) => document.querySelector(`.site-header ${s}`)!.getBoundingClientRect();
        const brand = box(".brand"), name = box(".brand span");
        return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, menuRight: box(".lang-menu").right,
          shown: name.top < brand.bottom - 1, whole: name.right <= brand.right + 1 };
      });
      expect(r.over, `${url} ${w}px`).toBeLessThanOrEqual(0);
      expect(r.menuRight, `${url} ${w}px 語言選單`).toBeLessThanOrEqual(w);
      if (r.shown) expect(r.whole, `${url} ${w}px 站名沒有被切一半`).toBe(true);
      // 放得下的語言照舊顯示站名
      if (w >= 390 && ["/", "/zh-tw/", "/zh-cn/", "/ko/"].includes(url)) expect(r.shown, `${url} ${w}px`).toBe(true);
    }
  }
});
