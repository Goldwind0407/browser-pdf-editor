// 找不到網頁（404）：每種語言一頁，可以回首頁或直接開常用工具；換語言到那個語言的首頁
import { test, expect } from "./test";

for (const [url, home, title] of [["/404.html", "/", "Page not found"], ["/zh-tw/404.html", "/zh-tw/", "找不到這個網頁"], ["/fr/404.html", "/fr/", "Page introuvable"]]) {
  test(`${url}：說明、回首頁、常用工具`, async ({ page }) => {
    await page.goto(url);
    await expect(page.locator("h1")).toHaveText(title);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await expect(page.locator(".tool-card")).toHaveCount(6);
    expect(await page.locator('.tool-card[data-slug="edit-pdf"]').getAttribute("href")).toBe(`${home}edit-pdf/`);
    // 連結都指到真的存在的頁面，不會再連到 404
    const hrefs = await page.locator("main a, .footer-langs a").evaluateAll(as => as.map(a => (a as HTMLAnchorElement).getAttribute("href")!));
    expect(hrefs).toContain(home);
    expect(hrefs.filter(h => /404/.test(h))).toEqual([]);
    await page.locator("main .btn.primary").click();
    await expect(page).toHaveURL(new RegExp(`${home}$`));
  });
}

test("正式站：打錯的網址回 404 狀態碼和那個語言的說明頁", async ({ page, baseURL }) => {
  test.skip(!/^https:/.test(baseURL ?? "") && !process.env.WRANGLER, "本機預覽不會用 404.html 回應");
  for (const [url, title] of [["/no-such-page/", "Page not found"], ["/zh-tw/edit-pdf/no-such-page", "找不到這個網頁"], ["/ko/nope", "페이지를 찾을 수 없습니다"]]) {
    const r = await page.goto(url);
    expect(r!.status(), url).toBe(404);
    await expect(page.locator("h1")).toHaveText(title);
  }
});
