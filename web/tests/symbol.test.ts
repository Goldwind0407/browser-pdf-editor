import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

// tests/make_symbol.py：根號用「符號字型」HLLineKin 畫（Symbolic，PDF 裡記成字母 a），旁邊的 a、b 用 Noto Serif 斜體
const SRC = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures/symbol.pdf")));
type Inner = { loadSpans(i: number): { spans: { id: number; text: string; symbol?: true; baseFont: string; bbox: number[] }[] } };
const fontsNear = (b: Uint8Array) => {
  const out: string[] = [];
  mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText("").walk({
    onChar(c, o, f) { if (o[1] > 125 && o[1] < 160 && c.trim()) out.push(`${c}:${f.getName().replace(/^[A-Z]{6}\+/, "")}@${Math.round(o[0])}`); },
  });
  return out.sort((a, b) => Number(a.split("@")[1]) - Number(b.split("@")[1]));
};

describe("符號字型（根號、分數線…）", () => {
  it("標成符號；新打的字用附近一般文字的字型，符號本身保留原字型", () => {
    const e = new PdfEditorEngine();
    e.open(SRC);
    const spans = (e as unknown as Inner).loadSpans(0).spans;
    const root = spans.find(s => s.baseFont === "HLLineKin")!;
    expect(root.symbol).toBe(true);
    expect(spans.filter(s => s.symbol)).toHaveLength(1); // 一般斜體字不算符號
    const plan = e.planEdit(0, root.id, "ab");
    expect(plan).toMatchObject({ exact: true, source: "original", missing: [] });
    expect(plan.nearby).toMatch(/Noto ?Serif/);
    e.applyEdit(0, root.id, { text: "ab", bbox: [root.bbox[0], root.bbox[1], root.bbox[2] + 20, root.bbox[3]] });
    const after = fontsNear(e.save());
    expect(after[0]).toMatch(/^a:HLLineKin@100$/); // 根號原樣
    expect(after.some(x => /^b:.*Serif.*Italic/.test(x))).toBe(true); // 新的 b 用旁邊的斜體字型
  });

  it("符號的框用實際筆畫範圍：改符號時，正上方的字不會被一起刪掉", () => {
    const e = new PdfEditorEngine();
    e.open(SRC);
    const root = (e as unknown as Inner).loadSpans(0).spans.find(s => s.symbol)!;
    expect(root.bbox[1]).toBeGreaterThan(124); // 字型設定的框會到 116 左右，蓋到上方的 q
    e.applyEdit(0, root.id, { text: "ab", bbox: [root.bbox[0], root.bbox[1], root.bbox[2] + 20, root.bbox[3]] });
    const text = mupdf.Document.openDocument(e.save(), "application/pdf").loadPage(0).toStructuredText("").asText();
    expect(text).toContain("q");
  });

  it("沒改字時不會被判成缺字；一般的字照舊不受影響", () => {
    const e = new PdfEditorEngine();
    e.open(SRC);
    const lines = e.getLines(0);
    const sym = (e as unknown as Inner).loadSpans(0).spans.find(s => s.symbol)!;
    const root = lines.find(l => l.spanIds.includes(sym.id))!;
    expect(e.planLineEdit(0, root.id, root.text).exact).toBe(true);
    const xyz = lines.find(l => l.text.includes("xyz"))!;
    expect(xyz.symbol).toBeUndefined();
    const p = e.planLineEdit(0, xyz.id, "xyz ba");
    expect(p.exact).toBe(true);
    expect(p.nearby).toBeUndefined();
  });

  it("附近的字型也沒有的新字：只有那些字用備援字型，符號仍是原字型", () => {
    const e = new PdfEditorEngine();
    e.open(SRC);
    e.addFallbackFont("Noto Sans TC", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"))), []);
    const root = (e as unknown as Inner).loadSpans(0).spans.find(s => s.symbol)!;
    const plan = e.planEdit(0, root.id, "a中");
    expect(plan.source).toBe("fallback");
    expect(plan.missing).toEqual(["中"]);
    expect(plan.mixed).toBe(true); // 介面提示「只有這幾個字改用…」
    e.applyEdit(0, root.id, { text: "a中", bbox: [root.bbox[0], root.bbox[1], root.bbox[2] + 30, root.bbox[3]] });
    const after = fontsNear(e.save());
    expect(after[0]).toMatch(/^a:HLLineKin/);
    expect(after.some(x => /^中:/.test(x))).toBe(true);
  });
});
