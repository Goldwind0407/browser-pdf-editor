import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { info, organize, merge, split, splitEvery, parseRanges, thumbnails, OpsError } from "../src/core/ops";

const FIX = path.join(__dirname, "fixtures");
const load = (n: string) => new Uint8Array(fs.readFileSync(path.join(FIX, n)));
/** 每一頁的第一行文字（用來確認頁面順序） */
const firstLines = (bytes: Uint8Array) => {
  const d = mupdf.Document.openDocument(bytes, "application/pdf");
  return Array.from({ length: d.countPages() }, (_, i) => d.loadPage(i).toStructuredText("").asText().trim().split("\n")[0]);
};
const rotations = (bytes: Uint8Array) => {
  const d = mupdf.Document.openDocument(bytes, "application/pdf").asPDF()!;
  return Array.from({ length: d.countPages() }, (_, i) => { const r = (d.loadPage(i) as mupdf.PDFPage).getObject().getInheritable("Rotate"); return r.isNull() ? 0 : r.asNumber(); });
};
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as OpsError).code; } return "no error"; };

describe("頁面工具", () => {
  it("info：頁數與尺寸", () => {
    const i = info(load("multipage.pdf"));
    expect(i.pages).toBe(20);
    expect(i.sizes[0]).toMatchObject({ width: 595, height: 842, rotate: 0 });
  });
  it("整理：重新排列、刪除、旋轉", () => {
    const out = organize(load("multipage.pdf"), [2, 0, 1], [90, 0, 180]);
    expect(firstLines(out)).toEqual(["Page 3 heading", "Page 1 heading", "Page 2 heading"]);
    expect(rotations(out)).toEqual([90, 0, 180]);
  });
  it("旋轉疊加原本的角度（已轉 90 的頁面再轉 90 = 180）", () => {
    const once = organize(load("multipage.pdf"), [0], [90]);
    expect(rotations(organize(once, [0], [90]))).toEqual([180]);
    expect(rotations(organize(once, [0], [-90]))).toEqual([0]);
  });
  it("整理：頁碼超出範圍、一頁都不留 → 錯誤", () => {
    expect(code(() => organize(load("multipage.pdf"), [0, 25]))).toBe("bad-range");
    expect(code(() => organize(load("multipage.pdf"), []))).toBe("no-pages");
  });
  it("合併：依順序接起來，頁數相加", () => {
    const out = merge([load("basic.pdf"), load("multipage.pdf"), load("noto.pdf")]);
    const lines = firstLines(out);
    expect(lines.length).toBe(1 + 20 + 1);
    expect(lines[0]).toContain("報價單");
    expect(lines[1]).toBe("Page 1 heading");
    expect(lines[21]).toContain("會議時間");
  });
  it("合併：少於兩個檔、有密碼的檔 → 錯誤", () => {
    expect(code(() => merge([load("basic.pdf")]))).toBe("need-files");
    expect(code(() => merge([load("basic.pdf"), load("encrypted.pdf")]))).toBe("encrypted");
  });
  it("範圍解析：1-3, 5, 8- 與倒序、全形逗號", () => {
    expect(parseRanges("1-3, 5, 8-", 10)).toEqual([[0, 1, 2], [4], [7, 8, 9]]);
    expect(parseRanges("3-1，6", 10)).toEqual([[2, 1, 0], [5]]);
    expect(parseRanges("-2", 10)).toEqual([[0, 1]]);
    expect(code(() => parseRanges("1-30", 10))).toBe("bad-range");
    expect(code(() => parseRanges("abc", 10))).toBe("bad-range");
    expect(code(() => parseRanges("  ", 10))).toBe("bad-range");
  });
  it("分割：依範圍輸出多個檔；每頁一檔", () => {
    const parts = split(load("multipage.pdf"), parseRanges("1-2, 20", 20));
    expect(parts.map(firstLines)).toEqual([["Page 1 heading", "Page 2 heading"], ["Page 20 heading"]]);
    const every = splitEvery(load("multipage.pdf"));
    expect(every.length).toBe(20);
    expect(firstLines(every[19])).toEqual(["Page 20 heading"]);
  });
  it("縮圖：寬度不超過指定值", () => {
    const th = thumbnails(load("multipage.pdf"), 120, [0, 19]);
    expect(th.map(t => t.page)).toEqual([0, 19]);
    expect(th[0].width).toBeLessThanOrEqual(120);
    expect(th[0].data.length).toBe(th[0].width * th[0].height * 4);
  });
  it("重新排列後書籤（目錄）仍在", () => {
    // 做一份有書籤的 PDF：用 mupdf 在第 3 頁加一個目錄項目不容易，改用 PyMuPDF 產生的 outline 檔（若存在）
    const f = path.join(FIX, "outline.pdf");
    if (!fs.existsSync(f)) return;
    const out = organize(load("outline.pdf"), [1, 0, 2]);
    const o = mupdf.Document.openDocument(out, "application/pdf").loadOutline();
    expect(o?.length).toBeGreaterThan(0);
  });
});
