// 下載精準模式 OCR 的模型（PaddleOCR PP-OCRv6 small，Apache-2.0；ONNX 版由 RapidOCR 轉換）並壓縮成 .onnx.gz
//   node scripts/fetch_paddle_models.mjs            → 從 ModelScope 下載，核對 SHA-256 → public/ocr/paddle/
//   node scripts/fetch_paddle_models.mjs <資料夾>    → 改用本機已下載的同名檔（一樣核對 SHA-256）
// 只需在更換模型時執行一次；檔案已放進版本控制，建置時不必連網。
// 每個檔都要小於 Cloudflare 的單檔上限 25 MiB。
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import crypto from "node:crypto";

const BASE = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6";
const MODELS = [
  { name: "PP-OCRv6_det_small.onnx", url: `${BASE}/det/PP-OCRv6_det_small.onnx`, sha256: "090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f" },
  { name: "PP-OCRv6_rec_small.onnx", url: `${BASE}/rec/PP-OCRv6_rec_small.onnx`, sha256: "6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884" },
];
const OUT = path.resolve("public/ocr/paddle");
const LOCAL = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
for (const m of MODELS) {
  let raw;
  if (LOCAL) raw = fs.readFileSync(path.join(LOCAL, m.name));
  else {
    const res = await fetch(m.url);
    if (!res.ok) throw new Error(`${m.name}: HTTP ${res.status}`);
    raw = Buffer.from(await res.arrayBuffer());
  }
  const hash = crypto.createHash("sha256").update(raw).digest("hex");
  if (hash !== m.sha256) throw new Error(`${m.name}: SHA-256 不符（${hash}）`);
  const gz = zlib.gzipSync(raw, { level: 9 });
  if (gz.length > 25 * 1048576) throw new Error(`${m.name}: 壓縮後仍超過 25 MiB`);
  fs.writeFileSync(path.join(OUT, `${m.name}.gz`), gz);
  console.log(`${m.name}: ${(raw.length / 1048576).toFixed(1)} MB → ${(gz.length / 1048576).toFixed(1)} MB`);
}
