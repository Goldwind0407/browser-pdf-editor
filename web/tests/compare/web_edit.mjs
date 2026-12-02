// 驗收第 10 項（網頁版這一半）：對 basic.pdf 做 3 個修改，輸出 web.pdf
// 執行（在 web/ 底下）：npx vite-node tests/compare/web_edit.mjs
import fs from "node:fs";
import { PdfEditorEngine } from "../../src/core/engine.ts";

const e = new PdfEditorEngine();
e.open(new Uint8Array(fs.readFileSync("tests/fixtures/basic.pdf")));
e.setFallbackFont(new Uint8Array(fs.readFileSync("public/fonts/NotoSansTC-Regular.ttf")));
const find = (t) => e.getSpans(0).find(s => s.text.includes(t));
// 模擬 Chrome/Edge 已讀取本機微軟正黑體（Python 版也是直接用系統字型）
e.registerExactFont(find("交貨").baseFont, new Uint8Array(fs.readFileSync("C:/Windows/Fonts/msjh.ttc")));
for (const [from, to] of [["報價單", "報價單 編號 A321"], ["交貨", "交貨日期：十二月八日"], ["Total", "Total: 2,100 USD"]]) {
  const plan = e.applyEdit(0, find(from).id, { text: to });
  console.log(`${to} → ${plan.source}${plan.exact ? "（完全一致）" : ""}`);
}
fs.writeFileSync("tests/compare/web.pdf", e.save());
console.log("written tests/compare/web.pdf");
