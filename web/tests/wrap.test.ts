import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError } from "../src/core/engine";

/** 左邊三行 Helvetica 文字；可選擇在右邊（或壓在文字上）放一張跨好幾行的圖 */
function makePdf(image?: { x: number; w: number }): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary();
  const fonts = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica")));
  res.put("Font", fonts);
  // 頁面座標（y 向下）：三行基線 100、130、160；圖 y 90–200（跨在第二行的下緣上）
  let content = "BT /F1 12 Tf 50 742 Td (Line A) Tj 0 -30 Td (Line B) Tj 0 -30 Td (Line C) Tj ET\n";
  if (image) {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 20, 20], false);
    pix.clear(0);
    const xo = doc.newDictionary();
    xo.put("Im0", doc.addImage(new mupdf.Image(pix)));
    res.put("XObject", xo);
    content += `q ${image.w} 0 0 110 ${image.x} ${842 - 200} cm /Im0 Do Q\n`;
  }
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject(res), content));
  return doc.saveToBuffer("").asUint8Array().slice();
}
const open = (b: Uint8Array) => { const e = new PdfEditorEngine(); e.open(b); return e; };
const find = (e: PdfEditorEngine, t: string) => e.getSpans(0).find(s => s.text.includes(t))!;
/** 範圍往右加寬到 x=250（新的一行比原文長） */
const wide = (s: { bbox: number[] }): [number, number, number, number] => [s.bbox[0], s.bbox[1], 250, s.bbox[3]];
function images(b: Uint8Array) {
  const page = mupdf.Document.openDocument(b, "application/pdf").loadPage(0);
  const out: number[][] = [];
  const dev = new mupdf.Device({ fillImage(_i, ctm) { out.push([ctm[4], ctm[5], ctm[0], ctm[3]]); } });
  page.run(dev, mupdf.Matrix.identity);
  dev.close();
  return out;
}
const width = (e: PdfEditorEngine, id: number, t: string) => {
  // 量寬度：用同一個引擎換行到很寬（不會斷），再看實際寫入後的外框
  const c = open(e.save());
  c.applyEdit(0, id, { text: t, bbox: [0, 0, 595, 842] });
  return c.getSpans(0).filter(s => s.text.trim() && t.includes(s.text.trim())).reduce((w, s) => Math.max(w, s.bbox[2] - s.bbox[0]), 0);
};

describe("依寬度自動換行", () => {
  it("英文在空白處斷行，每一行都放得進寬度，內容不變", () => {
    const e = open(makePdf());
    const s = find(e, "Line A");
    const text = "The quick brown fox jumps over the lazy dog again and again";
    const out = e.wrapText(0, s.id, text, 120);
    const lines = out.split("\n");
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join(" ")).toBe(text);
    for (const l of lines) expect(width(e, s.id, l)).toBeLessThanOrEqual(121);
    // 每一行都盡量放滿：再加下一個字就放不下
    expect(width(e, s.id, `${lines[0]} ${lines[1].split(" ")[0]}`)).toBeGreaterThan(120);
  });

  it("單字比整行還長才從中間斷；標點不放在行首", () => {
    const e = open(makePdf());
    const s = find(e, "Line A");
    const out = e.wrapText(0, s.id, "aaaaaaaaaaaaaaaaaaaa,bbbb", 70);
    for (const l of out.split("\n")) expect(l.startsWith(",")).toBe(false);
    expect(out.replace(/\n/g, "")).toBe("aaaaaaaaaaaaaaaaaaaa,bbbb");
  });

  it("原本的換行保留；放得下就不動", () => {
    const e = open(makePdf());
    const s = find(e, "Line A");
    expect(e.wrapText(0, s.id, "Short\nAlso short", 200)).toBe("Short\nAlso short");
  });

  it("換行後的文字套用時不會放不下（寬度與實際寫入一致）", () => {
    const e = open(makePdf());
    const s = find(e, "Line B");
    const text = e.wrapText(0, s.id, "Line B with a much longer replacement text here", 100);
    e.applyEdit(0, s.id, { text, bbox: [s.bbox[0], s.bbox[1], s.bbox[0] + 100, s.bbox[3]], pushDown: true });
    const t = mupdf.Document.openDocument(e.save(), "application/pdf").loadPage(0).toStructuredText("").asText();
    expect(t.replace(/\s+/g, " ")).toContain("Line B with a much longer replacement text here".split(" ").slice(0, 3).join(" "));
  });
});

describe("往下推：旁邊一欄的圖片跨在這一行上", () => {
  it("圖片在右邊、和新文字左右不重疊 → 可以推；圖片留在原位，下面的文字往下移", () => {
    const src = makePdf({ x: 300, w: 100 });
    const e = open(src);
    const b = find(e, "Line B"), c = find(e, "Line C");
    e.applyEdit(0, b.id, { text: "Line B\nInserted\nMore", pushDown: true, bbox: wide(b) });
    const out = e.save();
    const t = mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toStructuredText("").asText();
    for (const w of ["Line A", "Line B", "Inserted", "More", "Line C"]) expect(t).toContain(w);
    expect(find(e, "Line C").origin[1] - c.origin[1]).toBeCloseTo(2 * 12 * 1.2, 1);
    // 圖片只有一張，位置、大小不變
    const before = images(src), after = images(out);
    expect(after).toHaveLength(1);
    after[0].forEach((v, k) => expect(v).toBeCloseTo(before[0][k], 1));
  });

  it("圖片壓在新文字要放的位置 → 仍然不推（push-unsupported），文件沒被改", () => {
    const e = open(makePdf({ x: 40, w: 100 }));
    const b = find(e, "Line B");
    try { e.applyEdit(0, b.id, { text: "Line B\nInserted", pushDown: true, bbox: wide(b) }); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("push-unsupported"); }
    expect(e.canUndo).toBe(false);
  });

  it("上一步、重做（重放）結果一樣", () => {
    const e = open(makePdf({ x: 300, w: 100 }));
    const b = find(e, "Line B");
    e.applyEdit(0, b.id, { text: "Line B\nInserted\nMore", pushDown: true, bbox: wide(b) });
    const y = find(e, "Line C").origin[1];
    e.undo(); e.redo();
    expect(find(e, "Line C").origin[1]).toBeCloseTo(y, 1);
    expect(images(e.save())).toHaveLength(1);
  });
});

describe("拖曳移動文字", () => {
  it("移到新位置：原位置的字刪掉，新位置用原字型寫出同樣的字；上一步還原", () => {
    const e = open(makePdf());
    const b = find(e, "Line B");
    e.applyEdit(0, b.id, { text: b.text, offset: [100, 40] });
    const moved = find(e, "Line B");
    expect(moved.origin[0] - b.origin[0]).toBeCloseTo(100, 1);
    expect(moved.origin[1] - b.origin[1]).toBeCloseTo(40, 1);
    expect(moved.baseFont).toBe(b.baseFont);
    expect(moved.size).toBeCloseTo(b.size, 2);
    expect(e.getSpans(0).filter(s => s.text.includes("Line B"))).toHaveLength(1);
    // 其他行不動
    expect(find(e, "Line C").origin[1]).toBeCloseTo(160, 0);
    e.undo();
    expect(find(e, "Line B").origin[0]).toBeCloseTo(b.origin[0], 1);
    e.redo();
    expect(find(e, "Line B").origin[0]).toBeCloseTo(b.origin[0] + 100, 1);
  });

  it("整行模式也能移動，同時改字", () => {
    const e = open(makePdf());
    const l = e.getLines(0).find(x => x.text.includes("Line A"))!;
    e.applyLineEdit(0, l.id, { text: "Line A moved", offset: [0, 300], bbox: [l.bbox[0], l.bbox[1], 250, l.bbox[3]] });
    const a = find(e, "Line A moved");
    expect(a.origin[1] - l.origin[1]).toBeCloseTo(300, 1);
  });
});

describe("往下推：下方有空位就不推", () => {
  it("多一行放得進下方的空位 → 下方內容不動，新的行照樣寫出來", () => {
    const e = open(makePdf());
    const a = find(e, "Line A"), b = find(e, "Line B");
    expect(e.pushPreview(0, a.id, "Line A\nNew")).toEqual({ added: 1, by: 0 });
    e.applyEdit(0, a.id, { text: "Line A\nNew", pushDown: true });
    expect(find(e, "Line B").origin[1]).toBeCloseTo(b.origin[1], 1);
    expect(find(e, "New").origin[1] - a.origin[1]).toBeCloseTo(12 * 1.2, 1);
  });
  it("放不下（會壓到下一行）→ 照常整片往下推", () => {
    const e = open(makePdf());
    const a = find(e, "Line A"), b = find(e, "Line B");
    expect(e.pushPreview(0, a.id, "Line A\nNew\nMore").by).toBeCloseTo(2 * 12 * 1.2, 1);
    e.applyEdit(0, a.id, { text: "Line A\nNew\nMore", pushDown: true });
    expect(find(e, "Line B").origin[1] - b.origin[1]).toBeCloseTo(2 * 12 * 1.2, 1);
  });
});
