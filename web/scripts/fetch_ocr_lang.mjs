// 下載 OCR 語言資料（Tesseract tessdata_fast，Apache-2.0）並壓縮成 public/ocr/lang/<語言>.traineddata.gz
// 只需在新增語言時執行一次；檔案已放進版本控制，建置時不必連網。
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
const LANGS = ["eng", "chi_tra", "chi_sim", "jpn", "kor", "spa", "por", "deu", "fra"];
const OUT = path.resolve("public/ocr/lang");
fs.mkdirSync(OUT, { recursive: true });
for (const l of LANGS) {
  const url = `https://github.com/tesseract-ocr/tessdata_fast/raw/main/${l}.traineddata`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${l}: HTTP ${res.status}`);
  const raw = Buffer.from(await res.arrayBuffer());
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(path.join(OUT, `${l}.traineddata.gz`), gz);
  console.log(`${l}: ${(raw.length / 1048576).toFixed(1)} MB → ${(gz.length / 1048576).toFixed(1)} MB`);
}
