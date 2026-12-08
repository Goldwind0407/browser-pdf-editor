import { defineConfig } from "vitest/config";
// @ts-expect-error 純 JS 模組，沒有型別宣告
import { pageFiles } from "./scripts/gen-pages.mjs";

export default defineConfig({
  // mupdf 內含 WASM 與 top-level await，不要讓 Vite 預先打包它
  optimizeDeps: { exclude: ["mupdf"] },
  worker: { format: "es" },
  build: {
    target: "es2022",
    rollupOptions: {
      // 各語言的首頁、工具頁、隱私權、條款都由 scripts/gen-pages.mjs 產生
      input: Object.fromEntries((pageFiles() as string[]).map(f => [f.replace(/[\\/.]/g, "_"), f])),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60000,
    // vitest 5 的轉譯快取在測試檔剛改過時常讓整個檔案載入失敗（「failed to find the current suite」），關掉
    fsModuleCache: false,
  },
});
