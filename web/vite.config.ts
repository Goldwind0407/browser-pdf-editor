import { defineConfig } from "vitest/config";
// @ts-expect-error 純 JS 模組，沒有型別宣告
import { pageFiles } from "./scripts/gen-pages.mjs";

export default defineConfig({
  // mupdf 內含 WASM 與 top-level await、onnxruntime-web 用 import.meta.url 找 .wasm：不要讓 Vite 預先打包它們
  optimizeDeps: { exclude: ["mupdf", "onnxruntime-web"] },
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
  },
});
