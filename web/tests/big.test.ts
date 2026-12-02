// 大檔實測（預設略過）：BIG=1 npx vitest run tests/big.test.ts
// 先執行 python tests/make_big200.py 產生 1000 頁、約 200 MB 的 big200.pdf
import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";

const FILE = path.join(__dirname, "fixtures", "big200.pdf");

it.skipIf(!process.env.BIG || !fs.existsSync(FILE))("1000 頁、約 200 MB：開檔、改字、復原、下載的時間與記憶體", () => {
  const mb = (n: number) => Math.round(n / 1048576);
  const rss = () => mb(process.memoryUsage().rss);
  const lines: string[] = [];
  const time = <T>(label: string, fn: () => T): T => {
    const t0 = performance.now();
    const r = fn();
    lines.push(`${label}: ${Math.round(performance.now() - t0)} ms, 記憶體 ${rss()} MB`);
    return r;
  };
  const bytes = new Uint8Array(fs.readFileSync(FILE));
  lines.push(`檔案 ${mb(bytes.length)} MB，開始前記憶體 ${rss()} MB`);
  const e = new PdfEditorEngine();
  const info = time("開檔", () => e.open(bytes));
  expect(info.pageCount).toBe(1000);
  time("第 500 頁取得文字區塊", () => e.getSpans(499));
  time("第 500 頁渲染（2 倍）", () => e.renderRGBA(499, 2));
  for (const p of [0, 250, 499, 750, 999]) {
    time(`第 ${p + 1} 頁改字`, () => e.applyEdit(p, e.getSpans(p).find(s => s.text.includes("Page"))!.id, { text: `Page ${p + 1} total: 2,100 USD` }));
  }
  time("復原 5 次（journal）", () => { for (let k = 0; k < 5; k++) e.undo(); });
  time("重做 5 次（journal）", () => { for (let k = 0; k < 5; k++) e.redo(); });
  const out = time("下載（存檔＋字型子集化）", () => e.save());
  lines.push(`輸出 ${mb(out.length)} MB`);
  time("存檔後復原 1 次（重開原檔＋重放 4 個修改）", () => e.undo());
  expect(e.getSpans(999).find(s => s.text.includes("Page"))!.text).toBe("Page 1000 total: 1,200 USD");
  fs.writeFileSync(path.join(__dirname, "..", "test-results", "big-benchmark.txt"), lines.join("\n"));
  console.log(lines.join("\n"));
}, 600_000);
