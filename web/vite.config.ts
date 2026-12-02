import { defineConfig } from "vitest/config";

export default defineConfig({
  // mupdf 內含 WASM 與 top-level await，不要讓 Vite 預先打包它
  optimizeDeps: { exclude: ["mupdf"] },
  worker: { format: "es" },
  build: {
    target: "es2022",
    rollupOptions: {
      input: { main: "index.html", privacy: "privacy.html", terms: "terms.html" },
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 60000,
  },
});
