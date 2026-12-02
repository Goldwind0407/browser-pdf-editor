import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError, normalizeFontName, parseToUnicode } from "../src/core/engine";

const FIX = path.join(__dirname, "fixtures");
const load = (name: string) => new Uint8Array(fs.readFileSync(path.join(FIX, name)));
const FALLBACK = [
  path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"),
  path.join(__dirname, "../../spike/fonts/NotoSansTC.ttf"),
].find(p => fs.existsSync(p));

/** 輸出檔的全部文字 */
const textOf = (bytes: Uint8Array, page = 0) =>
  mupdf.Document.openDocument(bytes, "application/pdf").loadPage(page).toStructuredText("preserve-whitespace").asText();

function openBasic() {
  const e = new PdfEditorEngine();
  e.open(load("basic.pdf"));
  if (FALLBACK) e.setFallbackFont(new Uint8Array(fs.readFileSync(FALLBACK)));
  return e;
}
const find = (e: PdfEditorEngine, t: string, page = 0) => {
  const s = e.getSpans(page).find(x => x.text.includes(t));
  if (!s) throw new Error(`span not found: ${t}`);
  return s;
};

describe("工具函式", () => {
  it("normalizeFontName 去掉子集前綴與符號", () => {
    expect(normalizeFontName("ABCDEF+Microsoft JhengHei")).toBe("microsoftjhenghei");
    expect(normalizeFontName("Arial-BoldMT")).toBe("arialboldmt");
  });
  it("parseToUnicode 支援 bfchar / bfrange / 陣列 bfrange", () => {
    const m = parseToUnicode(`beginbfchar <0003> <0020> endbfchar
      beginbfrange <0010> <0012> <0041> endbfrange
      beginbfrange <0020> <0021> [<5831> <50F9>] endbfrange`);
    expect(m.get(" ")).toBe("0003");
    expect(m.get("C")).toBe("0012");
    expect(m.get("價")).toBe("0021");
  });
});

describe("開檔檢查", () => {
  it("不是 PDF → not-pdf", () => {
    expect(() => new PdfEditorEngine().open(new TextEncoder().encode("hello"))).toThrow(EngineError);
  });
  it("有密碼 → encrypted", () => {
    try { new PdfEditorEngine().open(load("encrypted.pdf")); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("encrypted"); }
  });
  it("掃描檔 → hasText=false", () => {
    expect(new PdfEditorEngine().open(load("scanned.pdf")).hasText).toBe(false);
  });
  it("20 頁檔案開檔與擷取第一頁 < 5 秒", () => {
    const t0 = performance.now();
    const e = new PdfEditorEngine();
    const r = e.open(load("multipage.pdf"));
    e.renderRGBA(0, 2);
    expect(r.pageCount).toBe(20);
    expect(e.getSpans(19).length).toBeGreaterThan(10);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe("文字區塊擷取", () => {
  it("取得內容、字型、字級、顏色、基線", () => {
    const e = openBasic();
    const total = find(e, "Total");
    expect(total.text).toBe("Total: 1,200 USD");
    expect(total.size).toBeCloseTo(14, 1);
    expect(total.color[0]).toBeCloseTo(0.8, 2);
    expect(total.origin[1]).toBeCloseTo(150, 0);
    expect(find(e, "報價單").baseFont).toMatch(/JhengHei/);
  });
  it("同一行但間距很大的兩欄拆成兩個區塊", () => {
    const e = openBasic();
    expect(find(e, "品名").text).toBe("品名");
    expect(find(e, "數量").text).toBe("數量");
  });
  it("粗體旗標", () => {
    expect(find(openBasic(), "Bold Title").bold).toBe(true);
  });
});

describe("字型決策", () => {
  it("原字型有的字 → original、完全一致", () => {
    const e = openBasic();
    const p = e.planEdit(0, find(e, "報價單").id, "報價單 編號 A321");
    expect(p).toMatchObject({ source: "original", exact: true });
  });
  it("原字型缺字、沒有同名字型 → fallback、不一致，且列出缺字", () => {
    const e = openBasic();
    const p = e.planEdit(0, find(e, "交貨").id, "交貨日期：十二月八日");
    expect(p.missing).toEqual(["八"]);
    if (FALLBACK) expect(p).toMatchObject({ source: "fallback", exact: false });
    else expect(p.source).toBeNull();
  });
  it("標準字型 Helvetica 的英文 → standard、完全一致", () => {
    const e = openBasic();
    expect(e.planEdit(0, find(e, "Total").id, "Total: 2,100 USD")).toMatchObject({ source: "standard", exact: true });
  });
  it("有註冊同名字型 → registered-exact、完全一致", () => {
    const local = "C:/Windows/Fonts/msjh.ttc";
    if (!fs.existsSync(local)) return;
    const e = openBasic();
    const s = find(e, "交貨");
    e.registerExactFont(s.baseFont, new Uint8Array(fs.readFileSync(local)));
    expect(e.planEdit(0, s.id, "交貨日期：十二月八日")).toMatchObject({ source: "registered-exact", exact: true });
  });
});

describe("套用修改與輸出", () => {
  it.skipIf(!FALLBACK)("三種字型來源一起改，舊字刪除、新字可搜尋、背景色正確", () => {
    const e = openBasic();
    const blue = find(e, "交貨");
    expect(e.detectBackground(0, blue.bbox).map(v => Math.round(v * 100))).toEqual([85, 92, 100]);
    e.applyEdit(0, find(e, "報價單").id, { text: "報價單 編號 A321" });
    e.applyEdit(0, find(e, "交貨").id, { text: "交貨日期：十二月八日" });
    e.applyEdit(0, find(e, "Total").id, { text: "Total: 2,100 USD" });
    const out = e.save();
    const t = textOf(out);
    expect(t).not.toMatch(/A123|十二月五日|1,200/);
    for (const s of ["A321", "十二月八日", "2,100", "品名", "數量"]) expect(t).toContain(s);
    expect(out.length).toBeLessThan(200_000); // 有做字型子集化
  });
  it("新文字位置與原文一致（基線偏差 ≤ 0.5pt）", () => {
    const e = openBasic();
    const before = find(e, "Total");
    e.applyEdit(0, before.id, { text: "Total: 9,999 USD" });
    const after = find(e, "9,999");
    expect(Math.abs(after.origin[0] - before.origin[0])).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.origin[1] - before.origin[1])).toBeLessThanOrEqual(0.5);
    expect(after.size).toBeCloseTo(before.size, 1);
  });
  it("文字太長 → overflow 且不寫入", () => {
    const e = openBasic();
    const s = find(e, "Total");
    expect(() => e.applyEdit(0, s.id, { text: "Total: 1,200,000,000,000,000 USD" })).toThrow(/超過範圍/);
    expect(e.canUndo).toBe(false);
    expect(textOf(e.save())).toContain("1,200");
  });
  it("加大範圍後就能寫入", () => {
    const e = openBasic();
    const s = find(e, "Total");
    const bbox: [number, number, number, number] = [s.bbox[0], s.bbox[1], s.bbox[2] + 200, s.bbox[3]];
    e.applyEdit(0, s.id, { text: "Total: 1,200,000,000 USD", bbox });
    expect(textOf(e.save())).toContain("1,200,000,000");
  });
  it("旋轉 90 度的頁面也寫在原位", () => {
    const e = new PdfEditorEngine();
    e.open(load("rotated.pdf"));
    const s = e.getSpans(0)[0];
    e.applyEdit(0, s.id, { text: "Rotated page tax" });
    const after = e.getSpans(0).find(x => x.text.includes("tax"))!;
    expect(after).toBeTruthy();
    expect(Math.abs(after.origin[0] - s.origin[0]) + Math.abs(after.origin[1] - s.origin[1])).toBeLessThan(1);
  });
  it("復原 / 重做", () => {
    const e = openBasic();
    e.applyEdit(0, find(e, "Total").id, { text: "Total: 2,100 USD" });
    expect(find(e, "Total").text).toContain("2,100");
    e.undo();
    expect(find(e, "Total").text).toContain("1,200");
    e.redo();
    expect(find(e, "Total").text).toContain("2,100");
  });
});

beforeAll(() => {
  if (!FALLBACK) console.warn("找不到思源黑體，略過需要備援字型的測試");
});
