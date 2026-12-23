// 讀 public/_headers 裡「/*」那一段（每個回應都有的標頭）。
// 本機預覽（vite.config.ts）照樣套用，e2e 才會在和正式站一樣的安全政策下跑；gen-pages.mjs 用來檢查廣告來源。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HEADERS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "_headers");

/** 全部的規則：[{ path, headers }]（移除標頭的「! 名稱」略過） */
export function headerRules(text = fs.readFileSync(HEADERS_FILE, "utf8")) {
  const rules = [];
  for (const l of text.split(/\r?\n/)) {
    if (!l.trim() || l.trimStart().startsWith("#")) continue;
    if (/^\S/.test(l)) { rules.push({ path: l.trim(), headers: {} }); continue; }
    const m = /^\s+([\w-]+):\s*(.+)$/.exec(l);
    if (m) rules.at(-1).headers[m[1]] = m[2].trim();
  }
  return rules;
}
export const siteHeaders = () => headerRules().find(r => r.path === "/*").headers;
