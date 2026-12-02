import { test, expect, type Request } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");

const PAGES: [string, string, RegExp][] = [
  ["/", "en", /Edit PDF Text/],
  ["/zh-tw/", "zh-Hant-TW", /PDF 文字修改/],
  ["/zh-cn/", "zh-Hans-CN", /PDF 文字修改/],
  ["/ja/", "ja", /PDF テキスト編集/],
  ["/ko/", "ko", /PDF 텍스트 편집/],
  ["/es/", "es", /Editar texto de PDF/],
  ["/pt-br/", "pt-BR", /Editar texto de PDF/],
  ["/de/", "de", /PDF-Text bearbeiten/],
  ["/fr/", "fr", /Modifier le texte/],
];

for (const [url, lang, h1] of PAGES) {
  test(`${url} 是 ${lang} 版本，標題、FAQ、頁尾都正確`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(url);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("h1")).toHaveText(h1);
    await expect(page.locator("details")).toHaveCount(7);
    await expect(page.locator(".langs a")).toHaveCount(8); // 其他 8 種語言
    await page.waitForLoadState("networkidle"); // 等引擎載完，跳頁時才不會中斷下載
    expect(errors).toEqual([]);
    // 隱私權與條款頁也存在、而且是同一種語言
    await page.locator("footer nav[aria-label=links] a").first().click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("h1")).toBeVisible();
  });
}

test("英文版完整流程：缺中文字時自動用簡中備援字型，全程沒有上傳", async ({ page }) => {
  const requests: Request[] = [];
  page.on("request", r => requests.push(r));
  await page.goto("/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#status")).toContainText("Opened basic.pdf");
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("Noto Sans SC", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);
  // 錯誤訊息也是英文
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 1,200,000,000,000,000,000 USD");
  await page.click("#apply");
  await expect(page.locator("#editError")).toContainText("Widen the area");
  const leaks = requests.filter(r => r.method() !== "GET" || !r.url().startsWith("http://localhost:4173"));
  expect(leaks.map(r => `${r.method()} ${r.url()}`)).toEqual([]);
});

test("日文版：假名缺字時用日文備援字型", async ({ page }) => {
  await page.goto("/ja/");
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
