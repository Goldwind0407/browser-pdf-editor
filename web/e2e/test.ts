// 所有 e2e 都從這裡匯入 test：對正式網站測試時擋掉 Cloudflare Web Analytics 的統計程式，
// 自動化測試的造訪才不會算進網站的瀏覽統計；Google AdSense 的廣告也擋掉，
// 測試產生的曝光和點擊會被 Google 當成無效流量，可能讓帳號被停權。
// 每個測試結束時檢查有沒有被內容安全政策（CSP）擋掉的東西：本機預覽和正式站的標頭相同（vite.config.ts）。
// 其他東西照 @playwright/test 原樣匯出。
import { expect, test as base } from "@playwright/test";
import { AD_HOSTS } from "./analytics";
export * from "@playwright/test";

export const test = base.extend<{ noAnalytics: void; noCspViolations: void; triggersCsp: boolean }>({
  noAnalytics: [async ({ context }, use) => {
    await context.route("https://static.cloudflareinsights.com/**", r => r.abort());
    await context.route(AD_HOSTS, r => r.abort());
    await use();
  }, { auto: true }],
  /** 故意觸發違規的測試設成 true（test.use({ triggersCsp: true })） */
  triggersCsp: [false, { option: true }],
  noCspViolations: [async ({ context, triggersCsp }, use) => {
    const seen: string[] = [];
    context.on("console", m => { if (/Content[- ]Security[- ]Policy/i.test(m.text())) seen.push(m.text()); });
    await use();
    if (!triggersCsp) expect(seen, "被內容安全政策擋掉").toEqual([]);
  }, { auto: true }],
});
