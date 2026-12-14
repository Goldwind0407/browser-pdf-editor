import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";

const TC = new mupdf.Font("NotoSansTC", fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf")));
import { compare, diff, markup } from "../src/core/compare";

/** 每頁一段（每行一個字串）的 PDF；中文用內建 CJK 字型 */
function makeDoc(pages: string[][]) {
  const doc = new mupdf.PDFDocument();
  const helv = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const cjk = doc.addFont(TC);
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", helv); fonts.put("F2", cjk); res.put("Font", fonts);
  for (const lines of pages) {
    const ops = lines.map((l, i) => {
      const y = 780 - i * 24;
      if (/[^\x00-\x7f]/.test(l)) {
        const hex = [...l].map(ch => TC.encodeCharacter(ch).toString(16).padStart(4, "0")).join("");
        return `BT /F2 14 Tf 72 ${y} Td <${hex}> Tj ET`;
      }
      return `BT /F1 14 Tf 72 ${y} Td (${l}) Tj ET`;
    }).join("\n");
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
  }
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

describe("diff", () => {
  it("基本：插入、刪除、相同", () => {
    const ops = diff([..."ABCABBA"], [..."CBABAC"], (x, y) => x === y);
    // 編輯距離 5（Myers 論文的例子）
    expect(ops.filter(o => o !== "=").length).toBe(5);
    expect(diff([1, 2, 3], [1, 2, 3], (x, y) => x === y)).toEqual(["=", "=", "="]);
    expect(diff([], [1], (x, y) => x === y)).toEqual(["+"]);
  });
});

describe("比較 PDF", () => {
  it("相同的檔案：沒有差異", () => {
    const a = makeDoc([["The quick brown fox", "jumps over the lazy dog"]]);
    const r = compare(a, a);
    expect(r.identical).toBe(true);
    expect(r.changes).toEqual([]);
  });

  it("改一個字、加一行、刪一行", () => {
    const a = makeDoc([["Price: 100 dollars", "Delivery in 5 days", "Thank you"]]);
    const b = makeDoc([["Price: 120 dollars", "Thank you", "Signed by Bob"]]);
    const r = compare(a, b);
    const summary = r.changes.map(c => `${c.type}:${c.a}→${c.b}`);
    expect(summary).toContain("changed:100→120");
    expect(summary.some(s => s.startsWith("removed:Delivery in 5 days"))).toBe(true);
    expect(summary).toContain("added:→Signed by Bob");
    // 標記位置：新版的 120 在第 1 頁、有字的位置
    const c = r.changes.find(x => x.b === "120")!;
    expect(c.bMarks[0].page).toBe(0);
    expect(c.bMarks[0].quads.length).toBe(3);
  });

  it("中文逐字比對；內容移到下一頁也找得到", () => {
    const a = makeDoc([["合約金額新台幣十萬元", "付款期限三十天"], ["第二頁"]]);
    const b = makeDoc([["合約金額新台幣十二萬元"], ["付款期限三十天", "第二頁"]]);
    const r = compare(a, b);
    expect(r.changes.length).toBe(1);
    expect(r.changes[0]).toMatchObject({ type: "added", b: "二" });
  });

  it("加上標記的副本：螢光筆註解在對的頁面", () => {
    const a = makeDoc([["one"], ["two three"]]);
    const b = makeDoc([["one"], ["two four"]]);
    const r = compare(a, b);
    const out = markup(b, r.changes.flatMap(c => c.bMarks), [0.2, 0.8, 0.3]);
    const d = mupdf.Document.openDocument(out, "application/pdf").asPDF()!;
    expect((d.loadPage(0) as mupdf.PDFPage).getAnnotations().length).toBe(0);
    const an = (d.loadPage(1) as mupdf.PDFPage).getAnnotations();
    expect(an.length).toBe(1);
    expect(an[0].getType()).toBe("Highlight");
  });
});

describe("同一個位置換了字（B7）", () => {
  /** 一頁三個詞；order 決定在內容裡畫的順序（讀出來的順序跟著變） */
  function slide(value: string, valueFirst: boolean) {
    const doc = new mupdf.PDFDocument();
    const helv = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
    const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", helv); res.put("Font", fonts);
    const v = `BT /F1 28 Tf 100 500 Td (${value}) Tj ET`;
    const rest = ["BT /F1 14 Tf 300 700 Td (Revenue growth) Tj ET", "BT /F1 14 Tf 300 200 Td (Source: annual report) Tj ET"];
    const ops = valueFirst ? [v, ...rest] : [...rest, v];
    doc.insertPage(-1, doc.addPage([0, 0, 842, 595], 0, res, ops.join("\n")));
    return doc.saveToBuffer("compress=yes").asUint8Array().slice();
  }
  it("讀出來的順序不同：仍算「修改」，不是新增 1、刪除 1", () => {
    const r = compare(slide("+128%", false), slide("+131%", true));
    expect(r.changes.map(c => [c.type, c.a, c.b])).toEqual([["changed", "+128%", "+131%"]]);
  });
});
