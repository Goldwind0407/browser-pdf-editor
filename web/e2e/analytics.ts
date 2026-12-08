import type { Request } from "@playwright/test";

/**
 * Cloudflare Web Analytics（正式網站由 Cloudflare 自動插入，隱私權政策有說明）：
 * 載入 static.cloudflareinsights.com 的統計程式，並把頁面載入資訊 POST 到同網站的 /cdn-cgi/rum。
 * 「檔案沒有上傳」的檢查放行這兩種請求，但 POST 的內容要很小（只有網址、載入時間），放不下任何 PDF。
 */
export function isAnalytics(r: Request, site: string): boolean {
  const u = r.url();
  if (r.method() === "GET" && u.startsWith("https://static.cloudflareinsights.com/")) return true;
  if (r.method() === "POST" && u.startsWith(`${site}/cdn-cgi/rum`)) return (r.postDataBuffer()?.length ?? 0) < 20_000;
  return false;
}
