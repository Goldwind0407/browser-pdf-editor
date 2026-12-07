// 下載 OCR 語言資料（Tesseract，Apache-2.0）並壓縮成 .traineddata.gz
//   node scripts/fetch_ocr_lang.mjs        → tessdata_fast（快速、檔案小）→ public/ocr/lang/
//   node scripts/fetch_ocr_lang.mjs best   → tessdata_best（精準、檔案大）→ public/ocr/lang-best/
// 只需在新增語言時執行一次；檔案已放進版本控制，建置時不必連網。
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
const LANGS = ["eng", "chi_tra", "chi_sim", "jpn", "kor", "spa", "por", "deu", "fra"];
const BEST = process.argv[2] === "best";
const OUT = path.resolve(BEST ? "public/ocr/lang-best" : "public/ocr/lang");
fs.mkdirSync(OUT, { recursive: true });
for (const l of LANGS) {
  const url = `https://github.com/tesseract-ocr/${BEST ? "tessdata_best" : "tessdata_fast"}/raw/main/${l}.traineddata`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${l}: HTTP ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(path.join(OUT, `${l}.traineddata.gz`), gz);
  console.log(`${l}: ${(raw.length / 1048576).toFixed(1)} MB → ${(gz.length / 1048576).toFixed(1)} MB`);
}
