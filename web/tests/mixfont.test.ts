// 原字型子集只缺幾個字：只有缺的字用備援字型，其他字仍用原字型（不會因為一個字整段換掉）
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

const FONTS = path.join(__dirname, "../public/fonts");
const CNS1: number[] = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/cmaps/Adobe-CNS1.json"), "utf8"));
const cidOf = (ch: string) => {
  const u = ch.codePointAt(0)!;
  for (let k = 0; k < CNS1.length; k += 3) if (u >= CNS1[k] && u <= CNS1[k + 1]) return CNS1[k + 2] + (u - CNS1[k]);
  throw new Error("not in CNS1: " + ch);
};
const noto = () => new Uint8Array(fs.readFileSync(path.join(FONTS, "NotoSansTC-Regular.ttf")));

/** 中文 CID 子集（只有 SUBSET 這幾個字），名稱不是備援字型的別名 */
const SUBSET = "四、坐標與函數";
function cjkDoc() {
  // 原字型用粉圓（和備援字型思源黑體不同套）
  const font = new mupdf.Font("Huninn", fs.readFileSync(path.join(FONTS, "JfOpenHuninn-Regular.ttf")));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(font);
  const t0 = ref.resolve();
  t0.delete("ToUnicode");
  t0.put("BaseFont", doc.newName("ABCDEF+SomeHei"));
  const desc = t0.get("DescendantFonts").get(0).resolve();
  desc.put("BaseFont", doc.newName("ABCDEF+SomeHei"));
  const si = doc.newDictionary();
  si.put("Registry", doc.newString("Adobe")); si.put("Ordering", doc.newString("CNS1")); si.put("Supplement", 7);
  desc.put("CIDSystemInfo", si);
  desc.delete("W"); desc.put("DW", 1000);
  const cids = [...SUBSET].map(cidOf);
  const map = new Uint8Array((Math.max(...cids) + 1) * 2);
  [...SUBSET].forEach((ch, k) => { const g = font.encodeCharacter(ch); map[cids[k] * 2] = g >> 8; map[cids[k] * 2 + 1] = g & 255; });
  desc.put("CIDToGIDMap", doc.addStream(map, doc.newDictionary()));
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const hex = cids.map(c => c.toString(16).padStart(4, "0")).join("");
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, `BT /F1 12 Tf 72 700 Td <${hex}> Tj ET`));
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

/** 英文 WinAnsi 子集：數字只有 0、1（像真實文件裡只用到這幾個字的子集） */
function latinDoc() {
  const lato = new mupdf.Font("Lato", fs.readFileSync(path.join(FONTS, "Lato-Regular.ttf")));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addSimpleFont(lato, "Latin");
  const f = ref.resolve();
  f.put("BaseFont", doc.newName("ABCDEF+Lato-Regular"));
  const first = f.get("FirstChar").asNumber();
  const w = f.get("Widths");
  for (const ch of "23456789") w.put(ch.charCodeAt(0) - first, 0);
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, "BT /F1 12 Tf 72 700 Td (Total: 100) Tj ET"));
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

function openCjk(fallbackAliases: string[] = []) {
  const e = new PdfEditorEngine();
  e.open(cjkDoc());
  e.addOrderingMap("Adobe-CNS1", CNS1);
  e.addFallbackFont("Noto Sans TC", noto(), fallbackAliases, { kind: "sans", weight: 400 });
  return { e, span: e.getSpans(0).find(s => s.text.includes("坐標"))! };
}
/** 套用時的範圍往右放寬（介面也是這樣：新字可以寫到右邊的空白） */
const wide = (s: { bbox: number[] }) => [s.bbox[0], s.bbox[1], s.bbox[2] + 200, s.bbox[3]] as [number, number, number, number];
/** 頁面上實際用到的字型（BaseFont） */
const pageFonts = (bytes: Uint8Array) => {
  const d = mupdf.Document.openDocument(bytes, "application/pdf").asPDF()!;
  const out: string[] = [];
  (d.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("Font").forEach((v: mupdf.PDFObject) => out.push(v.resolve().get("BaseFont").asName()));
  return out.sort();
};

describe("只有缺的字用備援字型", () => {
  it("中文：多打一個子集沒有的字 → 只有那個字換，其他字仍是原字型", () => {
    const { e, span } = openCjk();
    const p = e.planEdit(0, span.id, "四、坐標與函數圖");
    expect(p).toMatchObject({ source: "fallback", exact: false, mixed: true, missing: ["圖"], fallbackName: "Noto Sans TC" });
    const w0 = span.bbox[2] - span.bbox[0];
    e.applyEdit(0, span.id, { text: "四、坐標與函數圖", bbox: wide(span) } as never);
    const after = e.getSpans(0).filter(s => s.text.trim());
    expect(after.map(s => s.text).join("")).toBe("四、坐標與函數圖");
    // 原本的字還是原字型、寬度不變；新字接在後面
    const orig = after.find(s => s.text === SUBSET)!;
    expect(orig.fontName).toContain("SomeHei");
    expect(Math.abs((orig.bbox[2] - orig.bbox[0]) - w0)).toBeLessThan(0.5);
    const added = after.find(s => s.text === "圖")!;
    expect(added.fontName).not.toContain("SomeHei");
    expect(added.bbox[0]).toBeGreaterThan(orig.bbox[2] - 0.5);
    const out = e.save();
    // 原字型原樣保留（以前存檔也會縮它，名稱跟著變成字型檔裡的「Huninn」），加上補字用的思源黑體
    expect(pageFonts(out).map(n => n.replace(/^[A-Z]{6}\+/, "")).sort()).toEqual(["Noto Sans TC", "SomeHei"]);
    expect(mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toStructuredText("").asText()).toContain("四、坐標與函數圖");
  });

  it("缺的字在中間：前後兩段原字型、中間一段備援字型", () => {
    const { e, span } = openCjk();
    const p = e.planEdit(0, span.id, "四、坐標圖與函數");
    expect(p.mixed).toBe(true);
    e.applyEdit(0, span.id, { text: "四、坐標圖與函數", bbox: wide(span) } as never);
    const after = e.getSpans(0).filter(s => s.text.trim());
    expect(after.map(s => s.text)).toEqual(["四、坐標", "圖", "與函數"]);
    expect(after[0].fontName).toBe(after[2].fontName);
    expect(after[1].fontName).not.toBe(after[0].fontName);
    // 基線一致
    expect(Math.abs(after[1].origin[1] - after[0].origin[1])).toBeLessThan(0.01);
  });

  it("缺的字比原字型有的還多 → 整段用同一套備援字型（比較一致）", () => {
    const { e, span } = openCjk();
    const p = e.planEdit(0, span.id, "四圖形變化");
    expect(p.source).toBe("fallback");
    expect(p.mixed).toBeUndefined();
    e.applyEdit(0, span.id, { text: "四圖形變化" } as never);
    const after = e.getSpans(0).filter(s => s.text.trim());
    expect(after).toHaveLength(1);
    expect(after[0].fontName).not.toContain("SomeHei");
  });

  it("備援字型就是原字型那一套 → 整段用它、完全一致，不混", () => {
    const { e, span } = openCjk(["SomeHei"]);
    const p = e.planEdit(0, span.id, "四、坐標與函數圖");
    expect(p.mixed).toBeUndefined();
    expect(p.exact).toBe(true);
  });

  it("沒有備援字型可用 → 仍回報缺字、需要字型（介面會去下載）", () => {
    const e = new PdfEditorEngine();
    e.open(cjkDoc());
    e.addOrderingMap("Adobe-CNS1", CNS1);
    const span = e.getSpans(0).find(s => s.text.includes("坐標"))!;
    const p = e.planEdit(0, span.id, "四、坐標與函數圖");
    expect(p.source).toBeNull();
    expect(p.missing).toEqual(["圖"]);
  });

  it("英文：子集只有 0、1，把 100 改成 150 → 只有 5 換，其他字是原字型", () => {
    const e = new PdfEditorEngine();
    e.open(latinDoc());
    e.addFallbackFont("Noto Sans TC", noto(), [], { kind: "sans", weight: 400 });
    const span = e.getSpans(0).find(s => s.text.includes("Total"))!;
    expect(e.planEdit(0, span.id, "Total: 110").exact).toBe(true);
    const p = e.planEdit(0, span.id, "Total: 150");
    expect(p).toMatchObject({ source: "fallback", mixed: true, missing: ["5"] });
    e.applyEdit(0, span.id, { text: "Total: 150" } as never);
    const after = e.getSpans(0).filter(s => s.text.trim());
    expect(after.map(s => s.text).join("")).toBe("Total: 150");
    expect(after.find(s => s.text.startsWith("Total"))!.fontName).toContain("Lato");
    expect(after.find(s => s.text === "5")!.fontName).not.toContain("Lato");
    expect(after.find(s => s.text === "0")!.fontName).toContain("Lato");
    // 復原回到原本
    e.undo();
    expect(e.getSpans(0).filter(s => s.text.trim()).map(s => s.text)).toEqual(["Total: 100"]);
  });

  it("整行編輯：多段合併的計畫也標示只換缺的字", () => {
    const { e } = openCjk();
    const line = e.getLines(0).find(l => l.text.includes("坐標"))!;
    const p = e.planLineEdit(0, line.id, "四、坐標與函數圖");
    expect(p.mixed).toBe(true);
    expect(p.missing).toEqual(["圖"]);
  });
});
