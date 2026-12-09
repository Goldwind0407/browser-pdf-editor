import type { Request } from "@playwright/test";

/** Google AdSense 會連到的網域（scripts/ads.config.mjs 設定後才有；e2e/test.ts 會把它們全部擋掉） */
export const AD_HOSTS = /^https:\/\/([\w-]+\.)*(googlesyndication\.com|doubleclick\.net|googleadservices\.com|adtrafficquality\.google|fundingchoicesmessages\.google\.com)\//;

/**
 * 「檔案沒有上傳」的檢查要放行的請求：
 * - Cloudflare Web Analytics（正式網站由 Cloudflare 自動插入，隱私權政策有說明）：
 *   載入 static.cloudflareinsights.com 的統計程式，並把頁面載入資訊 POST 到同網站的 /cdn-cgi/rum。
 * - Google AdSense 的廣告請求。
 * POST 的內容要很小（只有網址、載入時間等），放不下任何 PDF。
 */
export function isAnalytics(r: Request, site: string): boolean {
  const u = r.url();
  const small = () => (r.postDataBuffer()?.length ?? 0) < 20_000;
  if (r.method() === "GET" && u.startsWith("https://static.cloudflareinsights.com/")) return true;
  if (r.method() === "POST" && u.startsWith(`${site}/cdn-cgi/rum`)) return small();
  if (AD_HOSTS.test(u)) return r.method() === "GET" || small();
  return false;
}
