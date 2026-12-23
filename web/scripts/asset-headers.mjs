// 建置後（vite build 之後）改寫 dist/_headers：「/assets/* 快取一年」換成每個檔案各一條。
// 用萬用字元的話，找不到檔案的 404 也會帶「快取一年、不必確認」：部署切換的那幾秒，新網頁可能向還沒換版的機房要新檔案，
// 拿到的 404 會被瀏覽器記住，之後一直是壞掉的頁面（12/24 在正式站抓到過一次）。
// 逐檔列出之後，不存在的檔案只套用「/*」的「每次確認」。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { headerRules } from "./site-headers.mjs";

/** Cloudflare 的上限：超過的規則會被忽略 */
const MAX_RULES = 100;
const WILDCARD = /^\/assets\/\*\r?\n((?:[ \t]+\S.*(?:\r?\n|$))+)/m;

/** text：_headers 的內容；files：assets 資料夾裡的檔名 */
export function assetHeaders(text, files) {
  const m = WILDCARD.exec(text);
  if (!m) throw new Error("_headers 裡沒有 /assets/* 的規則");
  if (!files.length) throw new Error("assets 資料夾是空的");
  const body = m[1].replace(/\s*$/, "\n");
  const out = text.replace(WILDCARD, () => files.map(f => `/assets/${f}\n${body}`).join(""));
  const n = headerRules(out).length;
  if (n > MAX_RULES) throw new Error(`_headers 有 ${n} 條規則，超過 Cloudflare 的上限 ${MAX_RULES} 條`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.resolve("dist/_headers"), files = fs.readdirSync(path.resolve("dist/assets")).sort();
  fs.writeFileSync(file, assetHeaders(fs.readFileSync(file, "utf8"), files));
  console.log(`_headers：${files.length} 個 assets 檔案各自設定快取`);
}
