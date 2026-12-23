import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

/** 一列表格：四格各自定位（中間有大空隙），整行編輯時會被合成一行 */
function tableDoc() {
  const doc = new mupdf.PDFDocument();
  // 相鄰格用不同字型：一定是不同的文字區塊（同真實表格），但間距小，整行編輯會合成一行
  const res = doc.newDictionary(); const fonts = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin"));
  fonts.put("F2", doc.addSimpleFont(new mupdf.Font("Times-Roman"), "Latin"));
  res.put("Font", fonts);
  const cells: [number, string, string][] = [[100, "1500", "F1"], [128, "1200", "F2"], [154, "300", "F1"], [176, "02:00", "F2"]];
  const ops = cells.map(([x, t, f]) => `BT /${f} 9 Tf ${x} 700 Td (${t}) Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
  return doc.saveToBuffer("").asUint8Array().slice();
}
/** 每個字的 x 位置（依字） */
function positions(b: Uint8Array) {
  const st = mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText("");
  const out: [string, number][] = [];
  st.walk({ onChar(c, o) { if (c.trim()) out.push([c, Math.round(o[0] * 10) / 10]); } });
  // 改過的格子寫在頁面內容最後面，讀出順序會變：依位置排序
  return out.sort((a, b) => a[1] - b[1]);
}

describe("整行編輯表格列：只改到一格時，其他格留在原位置", () => {
  it("改最後一格的一個數字：其他三格位置完全不變", () => {
    const e = new PdfEditorEngine();
    const src = tableDoc();
    e.open(src);
    const line = e.getLines(0).find(l => l.text.includes("1500"))!;
    expect(line.spanIds.length).toBeGreaterThan(1);
    const before = positions(src);
    e.applyLineEdit(0, line.id, { text: line.text.replace("02:00", "02:01") });
    const after = positions(e.save());
    const firstThree = (p: [string, number][]) => p.slice(0, 11); // 1500 1200 300 的字
    expect(firstThree(after)).toEqual(firstThree(before));
    expect(after.map(p => p[0]).join("")).toBe("15001200300 02:01".replace(" ", ""));
    // 改的那格從原本的位置開始
    expect(after[11][1]).toBeCloseTo(before[11][1], 0);
  });

  it("改中間一格：前後各格都不動", () => {
    const e = new PdfEditorEngine();
    const src = tableDoc();
    e.open(src);
    const line = e.getLines(0).find(l => l.text.includes("1500"))!;
    e.applyLineEdit(0, line.id, { text: line.text.replace("1200", "1288") });
    const before = positions(src), after = positions(e.save());
    expect(after.length).toBe(before.length);
    after.forEach((p, k) => expect(p[1]).toBeCloseTo(before[k][1], 0));
    expect(after.map(p => p[0]).join("")).toContain("1288");
  });

  it("跨格修改（刪掉兩格之間的空白）仍可整行重寫", () => {
    const e = new PdfEditorEngine();
    e.open(tableDoc());
    const line = e.getLines(0).find(l => l.text.includes("1500"))!;
    const plan = e.applyLineEdit(0, line.id, { text: "1500-1200 300 02:00" });
    expect(plan.exact).toBe(true);
    expect(mupdf.Document.openDocument(e.save(), "application/pdf").loadPage(0).toStructuredText("").asText()).toContain("1500-1200");
  });
});
