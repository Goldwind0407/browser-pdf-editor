// 編輯中預覽實際結果：照套用的流程寫入、畫出改到的範圍，再整個還原
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError, type EditPreview } from "../src/core/engine";

const lato = new mupdf.Font("Lato", fs.readFileSync(path.join(__dirname, "../public/fonts/Lato-Regular.ttf")));
const w = (text: string, size: number) => [...text].reduce((s, ch) => s + lato.advanceGlyph(lato.encodeCharacter(ch.codePointAt(0)!)) * size, 0);
const AX = 72, BX = AX + w("Total: 100", 12) + 0.5, CX = BX + w("2", 7) + 2;
function make() {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(lato, "Latin");
  const content =
    `BT /F1 12 Tf ${AX} 700 Td (Total: 100) Tj ET BT /F1 7 Tf ${BX} 705 Td (2) Tj ET BT /F1 10 Tf ${CX} 700 Td (kg) Tj ET ` +
    `BT /F1 12 Tf 400 700 Td (Note) Tj ET BT /F1 12 Tf 72 650 Td (Second line) Tj ET BT /F1 12 Tf 72 630 Td (Third line) Tj ET`;
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F1: font } }), content));
  const e = new PdfEditorEngine();
  e.open(doc.saveToBuffer("").asUint8Array().slice());
  return e;
}
const find = (e: PdfEditorEngine, t: string) => e.getSpans(0).find(s => s.text.startsWith(t))!;
const textOf = (bytes: Uint8Array) => mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("preserve-whitespace").asText();
/** 套用後整頁畫出來，取預覽同一塊範圍的像素 */
function crop(e: PdfEditorEngine, p: EditPreview, scale: number) {
  const img = e.renderRGBA(0, scale);
  const x0 = Math.round(p.rect[0] * scale), y0 = Math.round(p.rect[1] * scale);
  const out = new Uint8ClampedArray(p.width * p.height * 4);
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const s = ((y0 + y) * img.width + (x0 + x)) * 4, d = (y * p.width + x) * 4;
    // 整頁圖有透明背景（一般 RGBA）：疊到白底上比較
    const a = img.data[s + 3] / 255;
    for (let c = 0; c < 3; c++) out[d + c] = Math.round(img.data[s + c] * a + 255 * (1 - a));
    out[d + 3] = 255;
  }
  return out;
}
const dark = (d: Uint8ClampedArray) => { let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] < 128) n++; return n; };

describe("編輯中預覽實際結果", () => {
  it("預覽後文件完全沒變（不能復原、沒有未存的修改、文字一樣）", () => {
    const e = make();
    const before = textOf(e.save());
    const p = e.previewEdit(0, find(e, "Total").id, { text: "Total: 100000" }, {}, 2);
    expect(p.width).toBeGreaterThan(0);
    expect(p.data.length).toBe(p.width * p.height * 4);
    expect(dark(p.data)).toBeGreaterThan(50);
    expect(e.canUndo).toBe(false);
    expect(e.dirty).toBe(false);
    expect(find(e, "Total").text).toBe("Total: 100");
    expect(textOf(e.save())).toBe(before);
  });
  it("預覽的範圍包含往右推的東西，畫出來和實際套用的結果一樣", () => {
    const e = make();
    const kg = find(e, "kg");
    const req = { text: "Total: 100000" };
    const p = e.previewEdit(0, find(e, "Total").id, req, {}, 2);
    const dx = w("Total: 100000", 12) - w("Total: 100", 12);
    expect(p.rect[2]).toBeGreaterThan(kg.bbox[2] + dx);           // 推過去的 kg 也在範圍裡
    expect(p.widths[0]).toBeCloseTo(w("Total: 100000", 12), 1);    // 實際寫出的寬度
    e.applyEdit(0, find(e, "Total").id, req);
    const real = crop(e, p, 2);
    let diff = 0;
    for (let k = 0; k < real.length; k += 4) if (Math.abs(real[k] - p.data[k]) > 40) diff++;
    expect(diff / (p.width * p.height)).toBeLessThan(0.005);
  });
  it("多一行往下推：預覽涵蓋下面整片", () => {
    const e = make();
    const s = find(e, "Second");
    const p = e.previewEdit(0, s.id, { text: "Second line\nAdded", pushDown: true }, {}, 1.5);
    expect(p.rect[3]).toBeGreaterThan(find(e, "Third").bbox[3] + 10);
    expect(find(e, "Third").text).toBe("Third line"); // 沒被推
  });
  it("放不下：照常丟錯，文件不變", () => {
    const e = make();
    try { e.previewEdit(0, find(e, "Total").id, { text: "Total: 1" + "0".repeat(50) }, {}, 2); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("overflow"); }
    expect(e.canUndo).toBe(false);
  });
  it("預覽之後照常套用、復原、重做", () => {
    const e = make();
    e.applyEdit(0, find(e, "Second").id, { text: "Second row" });
    e.previewEdit(0, find(e, "Total").id, { text: "Total: 5" }, {}, 1);
    expect(e.canUndo).toBe(true);
    e.previewEdit(0, find(e, "Third").id, { text: "Third row" }, { line: true }, 1);
    e.applyEdit(0, find(e, "Total").id, { text: "Total: 7" });
    expect(textOf(e.save())).toContain("Total: 7");
    e.undo();
    expect(find(e, "Total").text).toBe("Total: 100");
    expect(find(e, "Second").text).toBe("Second row");
    e.undo();
    expect(find(e, "Second").text).toBe("Second line");
    e.redo(); e.redo();
    expect(find(e, "Total").text).toBe("Total: 7");
  });
});
