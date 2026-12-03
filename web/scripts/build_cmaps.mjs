// 下載 Adobe 公開的 CJK 字碼表（cmap-resources，BSD-3-Clause），轉成精簡 JSON：public/cmaps/<Registry-Ordering>.json
// 用途：PDF 的中日韓 CID 字型沒有 ToUnicode 時（常見於排版軟體輸出的講義、書籍），用 Adobe 標準順序把「字 → CID」對應起來，
// 才能沿用原字型改字。格式：[unicode 起點, unicode 終點, CID 起點, ...]（扁平陣列，依 unicode 排序）。
// 只需在更新字碼表時執行；產生的檔案進版本控制，建置不必連網。
import fs from "node:fs";
import path from "node:path";
const SRC = {
  "Adobe-CNS1": "Adobe-CNS1-7/CMap/UniCNS-UTF16-H",
  "Adobe-GB1": "Adobe-GB1-6/CMap/UniGB-UTF16-H",
  "Adobe-Japan1": "Adobe-Japan1-7/CMap/UniJIS-UTF16-H",
  "Adobe-Korea1": "Adobe-Korea1-2/CMap/UniKS-UTF16-H",
};
const OUT = path.resolve("public/cmaps");
fs.mkdirSync(OUT, { recursive: true });
/** UTF-16BE 十六進位 → 字碼點（處理代理對） */
function cp(hex) {
  const u = [];
  for (let i = 0; i < hex.length; i += 4) u.push(parseInt(hex.slice(i, i + 4), 16));
  return u.length === 2 ? 0x10000 + ((u[0] - 0xd800) << 10) + (u[1] - 0xdc00) : u[0];
}
for (const [name, p] of Object.entries(SRC)) {
  const res = await fetch(`https://raw.githubusercontent.com/adobe-type-tools/cmap-resources/master/${p}`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const text = await res.text();
  const entries = [];
  for (const block of text.matchAll(/begincidrange([\s\S]*?)endcidrange/g))
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\d+)/g)) entries.push([cp(m[1]), cp(m[2]), +m[3]]);
  for (const block of text.matchAll(/begincidchar([\s\S]*?)endcidchar/g))
    for (const m of block[1].matchAll(/<([0-9a-fA-F]+)>\s*(\d+)/g)) { const c = cp(m[1]); entries.push([c, c, +m[2]]); }
  entries.sort((a, b) => a[0] - b[0]);
  // 合併可以連起來的單字項目（unicode 與 CID 都連續）
  const merged = [];
  for (const e of entries) {
    const last = merged[merged.length - 1];
    if (last && e[0] === last[1] + 1 && e[2] === last[2] + (last[1] - last[0]) + 1) last[1] = e[1];
    else merged.push([...e]);
  }
  const flat = merged.flat();
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(flat));
  const chars = merged.reduce((n, e) => n + e[1] - e[0] + 1, 0);
  console.log(`${name}: ${chars} 字、${merged.length} 段 → ${(JSON.stringify(flat).length / 1024).toFixed(0)} KB`);
}
fs.writeFileSync(path.join(OUT, "LICENSE.txt"), (await (await fetch("https://raw.githubusercontent.com/adobe-type-tools/cmap-resources/master/LICENSE.md")).text()));
