// 2026-12-13 兩份外部測試報告（第三階段）的回歸測試：被標成 Symbolic 的字型寫的純數字不是符號
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";

const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", f)));
type Inner = { loadSpans(i: number): { spans: { id: number; text: string; symbol?: true }[] } };

/** 一頁字，字型的 FontDescriptor 標成 Symbolic（Flags 4），像部分 Word／LibreOffice 匯出的表格 */
function symbolicPage(items: [number, number, string][]): Uint8Array {
  const f = new mupdf.Font("F", font("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const desc = ref.get("DescendantFonts").get(0).get("FontDescriptor");
  desc.put("Flags", 4);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = items.map(([x, y, s]) => `BT /F1 12 Tf ${x} ${841.9 - y} Td <${hex(s)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

describe("被標成 Symbolic 的字型寫數字：不是符號字型（M2）", () => {
  it("同一頁有中文：數字格不標成符號，改數字用原字型", () => {
    const e = new PdfEditorEngine();
    e.open(symbolicPage([[60, 100, "比例"], [200, 100, "81.0%"], [300, 100, "624"]]));
    const spans = (e as unknown as Inner).loadSpans(0).spans;
    expect(spans.filter(s => s.symbol)).toEqual([]);
    const pct = spans.find(s => s.text === "81.0%")!;
    expect(e.planEdit(0, pct.id, "80.1%")).toMatchObject({ exact: true, source: "original", missing: [] });
  });

  it("整頁只有數字：兩位以上的數字也不標成符號", () => {
    const e = new PdfEditorEngine();
    e.open(symbolicPage([[200, 100, "81.0%"], [300, 100, "1,248"], [400, 100, "2026/12/13"]]));
    expect((e as unknown as Inner).loadSpans(0).spans.filter(s => s.symbol)).toEqual([]);
  });

  it("單一個字母（符號字型畫的根號、選項框常這樣）仍然標成符號", () => {
    const e = new PdfEditorEngine();
    e.open(symbolicPage([[200, 100, "a"]]));
    expect((e as unknown as Inner).loadSpans(0).spans.filter(s => s.symbol).map(s => s.text)).toEqual(["a"]);
  });
});
