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
execFileSync("git", ["archive", "--format=zip", `--prefix=pdf-editor-web-${sha}/`, "-o", out, "HEAD"], { cwd: root });
console.log(`source.zip（commit ${sha}）：${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
