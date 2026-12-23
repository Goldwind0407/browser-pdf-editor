import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

const FIX = path.join(__dirname, "fixtures");
const FALLBACK = new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf")));
function engine(name = "basic.pdf") {
  const e = new PdfEditorEngine();
  e.open(new Uint8Array(fs.readFileSync(path.join(FIX, name))));
  e.addFallbackFont("Noto Sans TC", FALLBACK, []);
  return e;
}
const png = (() => { const p = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 20, 20], false); p.clear(30); return new Uint8Array(p.asPNG()); })();
/** 頁面座標（左上原點）某一點的顏色 */
function colorAt(b: Uint8Array, x: number, y: number) {
  const pix = mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const o = (Math.floor(y) * pix.getWidth() + Math.floor(x)) * 3, px = pix.getPixels();
  return [px[o], px[o + 1], px[o + 2]];
}
const dark = (c: number[]) => c.every(v => v < 80);
const white = (c: number[]) => c.every(v => v > 240);
const textOf = (b: Uint8Array) => mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText("").asText();

describe("加入的物件：移動、縮放、刪除", () => {
  it("列出物件；移動圖片後畫在新位置、舊位置變空白", () => {
    const e = engine();
    const oid = e.addObject(0, { kind: "image", rect: [300, 600, 340, 640], bytes: png });
    expect(e.listObjects(0)).toEqual([{ oid, kind: "image", rect: [300, 600, 340, 640], multiply: undefined }]);
    e.moveObject(oid, [400, 650, 440, 690]);
    expect(e.listObjects(0)[0].rect).toEqual([400, 650, 440, 690]);
    const out = e.save();
    expect(dark(colorAt(out, 420, 670))).toBe(true);
    expect(white(colorAt(out, 320, 620))).toBe(true);
  });

  it("縮放：圖片變大；文字方塊等比例改字級", () => {
    const e = engine();
    const img = e.addObject(0, { kind: "image", rect: [300, 600, 340, 640], bytes: png });
    e.moveObject(img, [300, 600, 380, 680]);
    expect(dark(colorAt(e.save(), 370, 670))).toBe(true);
    const tb = e.addObject(0, { kind: "text", x: 100, y: 700, text: "Hello", size: 12, color: [0, 0, 0] });
    const r = e.listObjects(0).find(o => o.oid === tb)!.rect;
    e.moveObject(tb, [r[0], r[1], r[0] + (r[2] - r[0]) * 2, r[1] + (r[3] - r[1]) * 2]);
    const r2 = e.listObjects(0).find(o => o.oid === tb)!.rect;
    expect((r2[2] - r2[0]) / (r[2] - r[0])).toBeCloseTo(2, 1);
  });

  it("刪除；上一步把刪除、移動依序還原；下一步再做一次", () => {
    const e = engine();
    const oid = e.addObject(0, { kind: "rect", rect: [100, 600, 200, 640], color: [0, 0, 0] });
    e.moveObject(oid, [300, 600, 400, 640]);
    e.deleteObject(oid);
    expect(e.listObjects(0)).toEqual([]);
    expect(white(colorAt(e.save(), 350, 620))).toBe(true);
    e.undo(); // 取消刪除
    expect(e.listObjects(0)[0].rect).toEqual([300, 600, 400, 640]);
    expect(dark(colorAt(e.save(), 350, 620))).toBe(true);
    e.undo(); // 取消移動
    expect(e.listObjects(0)[0].rect).toEqual([100, 600, 200, 640]);
    expect(dark(colorAt(e.save(), 150, 620))).toBe(true);
    e.redo(); e.redo();
    expect(e.listObjects(0)).toEqual([]);
  });

  it("畫筆、塗黑也能移動（塗黑移開後原本被刪的字回來）", () => {
    const e = engine();
    const before = textOf(e.save());
    const target = before.split("\n").find(l => l.includes("Total"))!;
    const line = e.getLines(0).find(l => l.text.includes("Total"))!;
    const red = e.addObject(0, { kind: "redact", rects: [[line.bbox[0] - 1, line.bbox[1] - 1, line.bbox[2] + 1, line.bbox[3] + 1]] });
    expect(textOf(e.save())).not.toContain(target.trim());
    e.moveObject(red, [10, 10, 60, 30]);
    expect(textOf(e.save())).toContain(target.trim());
    const ink = e.addObject(0, { kind: "ink", paths: [[[100, 500], [150, 550]]], color: [1, 0, 0], width: 2 });
    const r = e.listObjects(0).find(o => o.oid === ink)!.rect;
    e.moveObject(ink, [r[0] + 50, r[1], r[2] + 50, r[3]]);
    expect(e.listObjects(0).find(o => o.oid === ink)!.rect[0]).toBeCloseTo(r[0] + 50, 1);
  });

  it("先加文字方塊、再改原文；之後移動文字方塊，原文的修改仍套在同一行", () => {
    const e = engine();
    const tb = e.addObject(0, { kind: "text", x: 72, y: 40, text: "AAA first", size: 12, color: [0, 0, 0] });
    const total = e.getLines(0).find(l => l.text.includes("Total"))!;
    e.applyLineEdit(0, total.id, { text: total.text.replace("1,200", "9,999") });
    e.moveObject(tb, [72, 760, 140, 775]); // 文字方塊移到頁底：行的順序改變
    const t = textOf(e.save());
    expect(t).toContain("9,999");
    expect(t).not.toContain("1,200");
    expect(t).toContain("AAA first");
  });
});
