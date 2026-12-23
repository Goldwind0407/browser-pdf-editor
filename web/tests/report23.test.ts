// 12/24：Canva 下載檔再改標題，深色底變成一整塊橘色；裁切過的圖片往下推時變成整張；新打的字被說成「之前補上的」。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import type { PdfEditorEngine } from "../src/core/engine";
import { at, open } from "./text-fixture";

/** 一頁（595×842，Helvetica＝F1，20×20 的黑色圖片＝Im），內容自己寫 */
function page(ops: string): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary(), xo = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin")); res.put("Font", fonts);
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 20, 20], false); pix.clear(0);
  xo.put("Im", doc.addImage(new mupdf.Image(pix))); res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
  return doc.saveToBuffer("").asUint8Array().slice();
}
const text = (s: string, x: number, y: number, size = 14, color = "0 g") => `${color} BT /F1 ${size} Tf ${x} ${y} Td (${s}) Tj ET\n`;
const editLine = (e: PdfEditorEngine, has: string, to: string, more = {}) => {
  const l = e.getLines(0).find(x => x.text.includes(has))!;
  return e.applyLineEdit(0, l.id, { text: to, bg: e.detectBackground(0, l.bbox), bbox: l.bbox, ...more });
};
/** 範圍裡符合條件的點（x、y 是頁面座標，左上原點） */
const count = (e: PdfEditorEngine, box: number[], ok: (c: number[]) => boolean) => {
  const r = e.renderRGB(0, 1);
  let n = 0;
  for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) if (ok(at(r, x, y, 1))) n++;
  return n;
};
const ORANGE = "0.976 0.451 0.086 rg", isOrange = ([r, g, b]: number[]) => r > 200 && g > 80 && g < 160 && b < 80;
const isBlack = (c: number[]) => c.every(v => v < 60);
const isBlue = ([r, g, b]: number[]) => b > 180 && r < 120 && g < 160;

describe("裁切過的色塊", () => {
  it("整頁的橘底只在徽章那一小塊看得到：改標題時不會畫到標題上", () => {
    const e = open(page(`0.486 0.176 0.067 rg 0 640 595 202 re f\n${text("Summer Festival", 60, 740, 40, "1 g")}q 400 100 120 60 re W n ${ORANGE} 0 0 595 842 re f Q`));
    editLine(e, "Summer", "Winter Festival");
    expect(e.getLines(0).some(l => l.text === "Winter Festival")).toBe(true);
    expect(count(e, [0, 0, 595, 200], isOrange)).toBe(0);
    // 徽章還在
    expect(count(e, [395, 675, 525, 750], isOrange)).toBeGreaterThan(120 * 60 * 0.95);
  });
  it.each([["矩形", "0 700 200 60 re"], ["其他形狀", "0 700 m 200 700 l 230 760 l 0 760 l h"]])("%s裁切只蓋到這一行的左半邊：改完右半邊還是白的，左半邊還是藍的", (_n, shape) => {
    const e = open(page(`q ${shape} W n 0.4 0.6 1 rg 0 0 595 842 re f Q\n${text("Left half is blue and right half is white", 72, 725)}`));
    const left = [0, 85, 195, 140], right = [240, 85, 595, 140];
    const before = count(e, left, isBlue);
    expect(before).toBeGreaterThan(7000);
    for (const to of ["Left half was blue and right half was white", "Left half is blue and right half is white"]) {
      editLine(e, "Left half", to);
      expect(count(e, right, isBlue)).toBe(0);
      expect(Math.abs(count(e, left, isBlue) - before)).toBeLessThan(200);
    }
  });
});

describe("裁切過的圖片搬動時照樣裁切", () => {
  // 200×200 的黑圖只露出 60×60
  const cropped = (y: number) => `q 72 ${y} 60 60 re W n q 200 0 0 200 20 ${y - 100} cm /Im Do Q Q\n`;
  it("往下推：只露出原本那一塊，不會變成整張圖蓋住文字", () => {
    const e = open(page(text("Hello world", 72, 700) + text("Second line here", 72, 680) + cropped(560)));
    const below = [0, 200, 595, 842], n = count(e, below, isBlack);
    editLine(e, "Hello", "Hello world\nmore\nand more\nlast", { pushDown: true });
    expect(e.getLines(0).map(l => l.text)).toEqual(expect.arrayContaining(["Second line here", "last"]));
    expect(Math.abs(count(e, below, isBlack) - n)).toBeLessThan(250);
  });
  it("裁掉的部分跨過改字的那一行、露出的部分在下面：可以往下推", () => {
    const e = open(page(text("Hello world", 72, 700) + text("Second line here", 72, 680) + cropped(600)));
    const n = count(e, [0, 170, 595, 842], isBlack);
    editLine(e, "Hello", "Hello world\nmore\nand more\nlast", { pushDown: true });
    expect(Math.abs(count(e, [0, 200, 595, 842], isBlack) - n)).toBeLessThan(250);
  });
  it("有透明背景的圖片（簽名）照樣可以往下推，透明的地方還是透明的", () => {
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), fonts = doc.newDictionary(), xo = doc.newDictionary();
    fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin")); res.put("Font", fonts);
    const black = (cs: string, bytes: number[]) => doc.addStream(new Uint8Array(bytes), { Type: doc.newName("XObject"), Subtype: doc.newName("Image"), Width: 2, Height: 1, BitsPerComponent: 8, ColorSpace: doc.newName(cs) });
    const im = black("DeviceRGB", [0, 0, 0, 0, 0, 0]);
    im.put("SMask", black("DeviceGray", [255, 0])); // 左半不透明、右半透明
    xo.put("Im", im); res.put("XObject", xo);
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, text("Hello world", 72, 700) + text("Second line here", 72, 680) + "q 100 0 0 40 72 600 cm /Im Do Q"));
    const e = open(doc.saveToBuffer("").asUint8Array().slice());
    const below = [0, 190, 595, 842], n = count(e, below, isBlack);
    expect(n).toBeGreaterThan(1500);
    editLine(e, "Hello", "Hello world\nmore\nand more\nlast", { pushDown: true });
    expect(Math.abs(count(e, [0, 215, 595, 842], isBlack) - n)).toBeLessThan(250);
  });
  it("往右推：行內的裁切小圖跟著移，還是一樣大", () => {
    const e = open(page(text("Total: 5", 72, 700) + "q 128 698 12 12 re W n q 60 0 0 60 100 670 cm /Im Do Q Q\n"));
    const row = [122, 110, 595, 170], n = count(e, row, isBlack);
    expect(n).toBeGreaterThan(100);
    editLine(e, "Total", "Total: 5,000,000");
    const icon = count(e, [170, 110, 595, 170], isBlack);
    expect(icon).toBeGreaterThan(100);
    expect(icon).toBeLessThan(260);
  });
});
