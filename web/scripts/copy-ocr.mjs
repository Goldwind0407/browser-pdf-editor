// 把 OCR 引擎（tesseract.js 的 Worker 與 WASM 核心，Apache-2.0）複製到 public/ocr/，由本站提供，不從外部 CDN 載入。
// LSTM 精簡版（快速模式的 tessdata_fast；一般、SIMD、Relaxed SIMD 三種，瀏覽器自動挑）
// ＋一般完整版 tesseract-core.wasm.js（精準模式的 tessdata_best 是浮點數模型：精簡版與 SIMD 版都缺 DotProductSSE，會中止）。
// 語言資料（public/ocr/lang/*.gz）已放進版本控制，見 scripts/fetch_ocr_lang.mjs。
import fs from "node:fs";
import path from "node:path";
const OUT = path.resolve("public/ocr");
fs.mkdirSync(path.join(OUT, "core"), { recursive: true });
const copy = (from, to) => {
  const src = path.resolve(from), dst = path.join(OUT, to);
  if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) return;
  fs.copyFileSync(src, dst);
};
copy("node_modules/tesseract.js/dist/worker.min.js", "worker.min.js");
for (const v of ["-lstm", "-simd-lstm", "-relaxedsimd-lstm", ""]) copy(`node_modules/tesseract.js-core/tesseract-core${v}.wasm.js`, `core/tesseract-core${v}.wasm.js`);
