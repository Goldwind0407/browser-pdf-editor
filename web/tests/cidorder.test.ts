import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

const CNS1: number[] = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/cmaps/Adobe-CNS1.json"), "utf8"));
/** 字 → Adobe-CNS1 的 CID */
function cidOf(ch: string): number {
  const u = ch.codePointAt(0)!;
  for (let k = 0; k < CNS1.length; k += 3) if (u >= CNS1[k] && u <= CNS1[k + 1]) return CNS1[k + 2] + (u - CNS1[k]);
  throw new Error("not in CNS1: " + ch);
}

/**
 * 模擬排版軟體輸出的講義：中文用 Identity-H 編碼、CIDSystemInfo 是 Adobe-CNS1 的 CID 字型，
 * 字碼＝標準 CID，而且沒有 ToUnicode（閱讀器靠 Adobe 標準順序顯示文字）。
 * 字型本身用思源黑體，只放 SUBSET 裡的字（其他字在 CIDToGIDMap 對到 0＝沒有字形）。
 */
const SUBSET = "四、坐標與函數";
function makeDoc() {
  const font = new mupdf.Font("NotoSansTC", fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf")));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(font);
  const t0 = ref.resolve();
  t0.delete("ToUnicode");
  t0.put("BaseFont", doc.newName("NotoSansTC-Regular")); // 外層與內層同名（真實檔案都是這樣）
  const desc = t0.get("DescendantFonts").get(0).resolve();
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

describe("沒有 ToUnicode 的中日韓 CID 字型（Adobe 標準順序）", () => {
  it("開檔時回報需要哪張字集表；載入前判定缺字，載入後沿用原字型", () => {
    const e = new PdfEditorEngine();
    const info = e.open(makeDoc());
    expect(info.cmaps).toEqual(["Adobe-CNS1"]);
    const line = e.getLines(0).find(l => l.text.includes("坐標"))!;
    expect(line.text).toBe(SUBSET); // MuPDF 自己用標準順序讀得出文字
    expect(e.planLineEdit(0, line.id, line.text).exact).toBe(false);
    e.addOrderingMap("Adobe-CNS1", CNS1);
    expect(e.neededOrderings()).toEqual([]);
    const l2 = e.getLines(0).find(l => l.text.includes("坐標"))!;
    expect(e.planLineEdit(0, l2.id, l2.text).exact).toBe(true);
    // 子集裡有的字換順序：完全一致；子集裡沒有的字：仍正確回報缺字
    expect(e.planLineEdit(0, l2.id, "四、函數與坐標").exact).toBe(true);
    const rare = e.planLineEdit(0, l2.id, "四、坐標與函數圖形");
    expect(rare.exact).toBe(false);
    expect(rare.missing).toEqual(["圖", "形"]);
  });

  it("套用後用原字型寫入，文字讀回正確、寬度不變", () => {
    const e = new PdfEditorEngine();
    e.open(makeDoc());
    e.addOrderingMap("Adobe-CNS1", CNS1);
    const l = e.getLines(0).find(x => x.text.includes("坐標"))!;
    const w0 = l.bbox[2] - l.bbox[0];
    const r = e.applyLineEdit(0, l.id, { text: "四、函數與坐標" } as never);
    expect(r.exact).toBe(true);
    const after = e.getLines(0).find(x => x.text.includes("函數"))!;
    expect(after.text).toBe("四、函數與坐標");
    expect(Math.abs((after.bbox[2] - after.bbox[0]) - w0)).toBeLessThan(0.5);
    // 存檔後用一般閱讀方式也讀得到
    const out = e.save();
    // 用的是原本的字型（字集 CNS1），沒有換成備援字型
    const d = mupdf.Document.openDocument(out, "application/pdf").asPDF()!;
    const ords: string[] = [];
    (d.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("Font").forEach((v: mupdf.PDFObject) => ords.push(v.resolve().get("DescendantFonts").get(0).resolve().get("CIDSystemInfo").resolve().get("Ordering").asString()));
    expect(ords).toEqual(["CNS1"]);
    expect(mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toStructuredText("").asText()).toContain("四、函數與坐標");
  });

  it("已載入同名的備援字型時，仍優先用原字型", () => {
    const e = new PdfEditorEngine();
    e.open(makeDoc());
    e.addOrderingMap("Adobe-CNS1", CNS1);
    e.addFallbackFont("Noto Sans TC", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"))), ["NotoSansTC-Regular", "Source Han Sans TC"]);
    const l = e.getLines(0).find(x => x.text.includes("坐標"))!;
    const p = e.planLineEdit(0, l.id, "四、函數與坐標");
    console.log("PLAN", JSON.stringify({ source: p.source, exact: p.exact }));
    expect(p.source).toBe("original");
  });
});
