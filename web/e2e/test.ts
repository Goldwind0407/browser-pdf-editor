// 所有 e2e 都從這裡匯入 test：對正式網站測試時擋掉 Cloudflare Web Analytics 的統計程式，
// 自動化測試的造訪才不會算進網站的瀏覽統計。其他東西照 @playwright/test 原樣匯出。
import { test as base } from "@playwright/test";
export * from "@playwright/test";

export const test = base.extend<{ noAnalytics: void }>({
  noAnalytics: [async ({ context }, use) => {
    await context.route("https://static.cloudflareinsights.com/**", r => r.abort());
    await use();
  }, { auto: true }],
});
