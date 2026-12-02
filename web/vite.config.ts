import { defineConfig } from "vitest/config";
// @ts-expect-error 純 JS 模組，沒有型別宣告
import { LOCALES } from "./scripts/i18n/content.mjs";

export default defineConfig({
  // mupdf 內含 WASM 與 top-level await，不要讓 Vite 預先打包它
  optimizeDeps: { exclude: ["mupdf"] },
  worker: { format: "es" },
  build: {
    target: "es2022",
    rollupOptions: {
      // 各語言頁面由 scripts/gen-pages.mjs 產生（/index.html、/zh-tw/index.html …）
      input: Object.fromEntries(
        LOCALES.flatMap(l => ["index", "privacy", "terms"].map(p => [`${l.dir || "root/"}${p}`.replace(/\//g, "_"), `${l.dir}${p}.html`])),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60000,
  },
});
