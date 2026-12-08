// 同一行往右推：改完的字變寬時，緊接在後面的上標、單位、底線一起往右移；離得遠的欄位不動
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError } from "../src/core/engine";

const lato = new mupdf.Font("Lato", fs.readFileSync(path.join(__dirname, "../public/fonts/Lato-Regular.ttf")));
const w = (text: string, size: number) => [...text].reduce((s, ch) => s + lato.advanceGlyph(lato.encodeCharacter(ch.codePointAt(0)!)) * size, 0);

// 第一行：「Total: 100」12pt、緊接上標「2」7pt（基線高 5pt）、再接「kg」10pt（有底線）；右邊遠處另一欄「Note」
// 第二行（表格）：「Qty」和遠處的「5」
const AX = 72, BX = AX + w("Total: 100", 12) + 0.5, CX = BX + w("2", 7) + 2, KG = w("kg", 10);
function make() {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(lato, "Latin");
  const content =
    `BT /F1 12 Tf ${AX} 700 Td (Total: 100) Tj ET BT /F1 7 Tf ${BX} 705 Td (2) Tj ET BT /F1 10 Tf ${CX} 700 Td (kg) Tj ET ` +
    `0 0 0 RG 0.6 w ${CX} 698 m ${CX + KG} 698 l S ` +
    `BT /F1 12 Tf 400 700 Td (Note) Tj ET ` +
    `BT /F1 12 Tf 72 600 Td (Qty) Tj ET BT /F1 12 Tf 300 600 Td (5) Tj ET`;
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F1: font } }), content));
  const e = new PdfEditorEngine();
  e.open(doc.saveToBuffer("").asUint8Array().slice());
  return e;
}
/** 另一套同字型的字型字典（addSimpleFont 同一個字型會回傳同一個物件） */
function cloneFont(doc: mupdf.PDFDocument, ref: mupdf.PDFObject, base: string) {
  const d = doc.newDictionary();
  ref.resolve().forEach((v, k) => d.put(k as string, v));
  d.put("BaseFont", doc.newName(base));
  return doc.addObject(d);
}
const span = (e: PdfEditorEngine, pred: (s: ReturnType<PdfEditorEngine["getSpans"]>[number]) => boolean) => {
  const s = e.getSpans(0).find(pred);
  if (!s) throw new Error("span not found");
  return s;
};
const total = (e: PdfEditorEngine) => span(e, s => s.text.startsWith("Total"));
const sup = (e: PdfEditorEngine) => span(e, s => s.text.trim() === "2" && s.size < 8);
const kg = (e: PdfEditorEngine) => span(e, s => s.text.trim() === "kg");
const note = (e: PdfEditorEngine) => span(e, s => s.text.trim() === "Note");
/** 存檔後頁面上描邊線條的範圍 */
function strokes(bytes: Uint8Array): mupdf.Rect[] {
  const out: mupdf.Rect[] = [];
  const page = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0);
  const dev = new mupdf.Device({ strokePath(p, st, ctm) { out.push(p.getBounds(st, ctm)); } });
  page.run(dev, mupdf.Matrix.identity);
  dev.close();
  return out;
}

describe("同一行往右推", () => {
  it("數字變長：後面的上標、單位和底線一起右移，間距不變；遠處的欄位不動", () => {
    const e = make();
    const a = total(e), b = sup(e), c = kg(e), n = note(e);
    const dx = w("Total: 100000", 12) - (a.bbox[2] - a.origin[0]);
    e.applyEdit(0, a.id, { text: "Total: 100000" });
    expect(total(e).text).toBe("Total: 100000");
    expect(sup(e).origin[0] - b.origin[0]).toBeCloseTo(dx, 1);
    expect(sup(e).origin[1]).toBeCloseTo(b.origin[1], 2);              // 上標高度不變
    expect(kg(e).origin[0] - c.origin[0]).toBeCloseTo(dx, 1);
    expect(sup(e).bbox[0] - total(e).bbox[2]).toBeCloseTo(b.bbox[0] - a.bbox[2], 0); // 間距不變
    expect(note(e).origin[0]).toBeCloseTo(n.origin[0], 2);
    const lines = strokes(e.save());
    expect(lines).toHaveLength(1);                                      // 底線搬過去，原位沒有殘留
    expect(lines[0][0]).toBeCloseTo(CX + dx - 0.3, 0);
  });
  it("整行編輯也會推", () => {
    const e = make();
    const b = sup(e);
    const line = e.getLines(0).find(l => l.text.startsWith("Total"))!;
    e.applyLineEdit(0, line.id, { text: "Total: 1000" });
    expect(sup(e).origin[0]).toBeGreaterThan(b.origin[0] + 5);
  });
  it("文字變短或差不多寬：後面的東西不動", () => {
    const e = make();
    const b = sup(e);
    e.applyEdit(0, total(e).id, { text: "Total: 99" });
    expect(sup(e).origin[0]).toBeCloseTo(b.origin[0], 2);
  });
  it("推了會碰到右邊的欄位 → overflow，文件沒被改", () => {
    const e = make();
    try { e.applyEdit(0, total(e).id, { text: "Total: 1" + "0".repeat(50) }); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("overflow"); expect((err as EngineError).detail.blocked).toBe(1); }
    expect(e.canUndo).toBe(false);
  });
  it("pushRight: false → 照舊只用範圍內的空間（放不下就 overflow）", () => {
    const e = make();
    try { e.applyEdit(0, total(e).id, { text: "Total: 100000", pushRight: false }); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("overflow"); }
  });
  it("表格：右邊的欄位離得遠 → 不推，照範圍寫", () => {
    const e = make();
    const q = span(e, s => s.text.trim() === "Qty"), five = span(e, s => s.text.trim() === "5");
    e.applyEdit(0, q.id, { text: "Quantity", bbox: [q.bbox[0], q.bbox[1], 250, q.bbox[3]] });
    expect(span(e, s => s.text.trim() === "5").origin[0]).toBeCloseTo(five.origin[0], 2);
  });
  it("後面的字無法用原字型重寫：範圍蓋到它時回報放不下，不會把它刪掉", () => {
    const doc = new mupdf.PDFDocument();
    const f1 = doc.addSimpleFont(lato, "Latin");
    // 第二套：沒有內嵌、也不是 PDF 標準字型 → 引擎無法用原字型重寫
    const f2 = doc.addObject({
      Type: doc.newName("Font"), Subtype: doc.newName("TrueType"), BaseFont: doc.newName("MysteryFont"),
      Encoding: doc.newName("WinAnsiEncoding"), FirstChar: 32, LastChar: 126, Widths: Array(95).fill(500),
    });
    const bx = AX + w("Total: 100", 12) + 2;
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F1: f1, F2: f2 } }),
      `BT /F1 12 Tf ${AX} 700 Td (Total: 100) Tj ET BT /F2 10 Tf ${bx} 700 Td (kg) Tj ET`));
    const e = new PdfEditorEngine();
    e.open(doc.saveToBuffer("").asUint8Array().slice());
    const a = total(e), k0 = kg(e).origin[0];
    try { e.applyEdit(0, a.id, { text: "Total: 100000", bbox: [a.bbox[0], a.bbox[1], a.bbox[2] + 30, a.bbox[3]] }); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("overflow"); }
    expect(kg(e).origin[0]).toBeCloseTo(k0, 2);
    expect(e.canUndo).toBe(false);
  });
  it("Word 另外放一套只有空白的子集（FirstChar＝LastChar＝32）：不會拿它寫其他字（字疊成一團）", () => {
    const doc = new mupdf.PDFDocument();
    const full = cloneFont(doc, doc.addSimpleFont(lato, "Latin"), "AAAAAA+Lato-Regular");
    const sp = cloneFont(doc, full, "CCCCCC+Lato-Regular");
    const spo = sp.resolve();
    spo.put("FirstChar", 32); spo.put("LastChar", 32); spo.put("Widths", [Math.round(lato.advanceGlyph(lato.encodeCharacter(32)) * 1000)]);
    spo.delete("ToUnicode");
    // 字和空白分別用兩套（同名不同子集），像 Word 輸出的一樣
    const t1 = w("Ship", 12), t2 = t1 + w(" ", 12);
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F2: sp, F1: full } }),
      `BT /F1 12 Tf ${AX} 700 Td (Ship) Tj ET BT /F2 12 Tf ${AX + t1} 700 Td ( ) Tj ET BT /F1 12 Tf ${AX + t2} 700 Td (every week) Tj ET`));
    const e = new PdfEditorEngine();
    e.open(doc.saveToBuffer("").asUint8Array().slice());
    // 這一段從空白開始：區塊的字型是只有空白的那一套（真實檔案就是這樣）
    const s = span(e, x => x.text.includes("every"));
    e.applyEdit(0, s.id, { text: s.text.replace("every", "every other"), bbox: [s.bbox[0], s.bbox[1], s.bbox[2] + 60, s.bbox[3]] });
    const xs: number[] = [];
    let text = "";
    const page = mupdf.Document.openDocument(e.save(), "application/pdf").loadPage(0);
    page.toStructuredText("preserve-whitespace").walk({ onChar(c, o) { text += c; if (c.trim()) xs.push(o[0]); } });
    expect(text.replace(/\s+/g, " ").trim()).toBe("Ship every other week");
    for (let k = 1; k < xs.length; k++) expect(xs[k]).toBeGreaterThan(xs[k - 1] + 1); // 每個字往右排，沒有疊在一起
  });
  it("上一步還原到推之前", () => {
    const e = make();
    const b = sup(e);
    e.applyEdit(0, total(e).id, { text: "Total: 100000" });
    e.undo();
    expect(sup(e).origin[0]).toBeCloseTo(b.origin[0], 2);
    expect(total(e).text).toBe("Total: 100");
  });
});
