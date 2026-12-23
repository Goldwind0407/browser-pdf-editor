import { defineConfig } from "vitest/config";
import { pageFiles } from "./scripts/gen-pages.mjs";
import { siteHeaders } from "./scripts/site-headers.mjs";

export default defineConfig({
  // mupdf 內含 WASM 與 top-level await、onnxruntime-web 用 import.meta.url 找 .wasm：不要讓 Vite 預先打包它們
  optimizeDeps: { exclude: ["mupdf", "onnxruntime-web"] },
  worker: { format: "es" },
  // 本機預覽（e2e 用）套用正式站的標頭：安全政策擋到什麼，測試就會失敗
  preview: { headers: siteHeaders() as Record<string, string> },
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
