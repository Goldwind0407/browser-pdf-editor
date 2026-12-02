import { defineConfig } from "@playwright/test";

// 瀏覽器裝在專案內（web/.pw-browsers），不放到使用者的 AppData
process.env.PLAYWRIGHT_BROWSERS_PATH ??= new URL("./.pw-browsers", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// 瀏覽器端到端測試：先 build，再用 vite preview 提供正式版靜態檔
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  use: { baseURL: "http://localhost:4173", acceptDownloads: true },
  webServer: {
    command: "npm run build && npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
