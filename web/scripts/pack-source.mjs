// AGPL-3.0 第 13 條：透過網路提供服務時，必須讓使用者取得對應的完整原始碼。
// 建置後把目前 commit 的原始碼打包成 dist/source.zip，網站頁尾直接提供下載。
// 只包含已 commit 的內容；有未 commit 的修改時發出警告（部署前應先 commit）。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const out = path.resolve("dist/source.zip");
const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim();
if (dirty) console.warn("⚠ 有未 commit 的修改，source.zip 只包含最新 commit 的內容。部署前請先 commit。");
const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
// 字型檔（SIL OFL）另外放在網站 /fonts/ 下載，且可用 scripts/build_fonts.py 重新產生；
// 不放進 source.zip，避免超過靜態主機單檔 25 MB 的限制。OCR 語言資料同理（scripts/fetch_ocr_lang.mjs 可重新下載）。
execFileSync("git", ["archive", "--format=zip", `--prefix=samefontpdf-${sha}/`, "-o", out, "HEAD", "--", ".", ":(exclude)web/public/fonts/*.ttf", ":(exclude)web/public/ocr/lang/*.gz"], { cwd: root });
console.log(`source.zip（commit ${sha}）：${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
