import { defineConfig } from "@playwright/test";

// 瀏覽器裝在專案內（web/.pw-browsers），不放到使用者的 AppData
process.env.PLAYWRIGHT_BROWSERS_PATH ??= new URL("./.pw-browsers", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// 瀏覽器端到端測試：先 build，再用 vite preview 提供正式版靜態檔。
// 設定 BASE_URL（例如 https://samefontpdf.com）時改測已上線的網站，不啟動本機伺服器。
const BASE_URL = process.env.BASE_URL;
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  use: { baseURL: BASE_URL ?? "http://localhost:4173", acceptDownloads: true },
  webServer: BASE_URL ? undefined : {
    command: "npm run build && npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 180_000,
  },
  // 驗收第 8 項：Chrome（Chromium）、Edge（本機安裝版）、Firefox、Safari（WebKit 引擎）
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "edge", use: { browserName: "chromium", channel: "msedge" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
