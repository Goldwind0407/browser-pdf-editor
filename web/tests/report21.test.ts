// 12/22 第十一輪報告（Duet、Muse）：徽章改字出現橘色斜矩形、改短後段落拆開、換行處的空白不見、加長的行沒有底色、右緣留下舊底色。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import type { PdfEditorEngine } from "../src/core/engine";
import { at, open, pdf } from "./text-fixture";
import { curvedBaseOnTop, underDropped } from "../src/core/engine/bg-extent";
import type { MovedPath, Rect } from "../src/core/engine/types";

type RGB = [number, number, number];
const hex = (c: number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const rgb = (s: string) => [1, 3, 5].map(k => parseInt(s.slice(k, k + 2), 16) / 255) as RGB;
const longest = (e: PdfEditorEngine) => [...e.getBlocks(0)].sort((a, b) => b.text.length - a.text.length)[0];
const edit = (e: PdfEditorEngine, f: (s: string) => string, bg: string | null, push = false) => {
  const b = longest(e);
  e.applyBlockEdit(0, b.id, { text: f(b.text), bg: bg ? rgb(bg) : e.detectBackground(0, b.bbox), bgChosen: !!bg, bbox: b.bbox, pushDown: push });
  return longest(e);
};
const pixel = (e: PdfEditorEngine, x: number, y: number) => hex(at(e.renderRGB(0, 2), x, y).map(v => v / 255));
const fill = (box: Rect, ops = "", color = [1, 0, 0]): MovedPath => ({ fill: true, ops, ctm: [1, 0, 0, 1, 0, 0], evenOdd: false, color, width: 0, cap: 0, join: 0, miter: 0, dashes: [], phase: 0, box });

describe("圓形徽章上的斜字改字（Canva）", () => {
  const badge = () => {
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), fonts = doc.newDictionary();
    fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica-Bold"), "Latin")); res.put("Font", fonts);
    const c = "85 0 m 85 46.94 46.94 85 0 85 c -46.94 85 -85 46.94 -85 0 c -85 -46.94 -46.94 -85 0 -85 c 46.94 -85 85 -46.94 85 0 c f";
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res,
      `0.976 0.451 0.086 rg 0 0 595 842 re f q 0.951 -0.309 0.309 0.951 300 430 cm 0.863 0.149 0.149 rg ${c} 1 1 1 rg BT /F1 40 Tf -46 12 Td (-50%) Tj ET Q`));
    return doc.saveToBuffer("").asUint8Array().slice();
  };
  it("改數字後，字的旁邊還是紅色（以前墊在紅圓下面的整頁橘底被畫到最上面）；再改一次也一樣", () => {
    const e = open(badge());
    for (const text of ["-30%", "-70%"]) {
      const l = e.getLines(0).find(x => x.text.includes("%"))!;
      e.applyLineEdit(0, l.id, { text, bg: e.detectBackground(0, l.bbox), bbox: l.bbox });
      // 沿著紅圓中心一圈取樣（字的上下兩側）：不能有橘色
      const r = e.renderRGB(0, 2);
      const cx = 300, cy = 842 - 430;
      for (let dx = -60; dx <= 60; dx += 2) for (let dy = -45; dy <= 45; dy += 3) {
        const [R, G, B] = at(r, cx + dx, cy + dy);
        expect(R > 200 && G > 90 && G < 140 && B < 60, `${text} 在 (${dx},${dy}) 是橘色`).toBe(false);
      }
      expect(e.getLines(0).some(x => x.text.includes(text))).toBe(true);
    }
  });
  it("underDropped：不畫回去的底下面的色塊也不畫；curvedBaseOnTop：最上面是同色的圓形才整疊照畫", () => {
    const paint: Rect = [100, 100, 200, 150];
    const page = fill([0, 0, 600, 800], "0 0 m 600 0 l 600 800 l 0 800 l h "), circle = fill([80, 50, 220, 200], "85 0 m 85 46 46 85 0 85 c h ");
    const beside = fill([190, 100, 260, 150], "");
    expect([...underDropped([page, circle], new Set([circle]), paint)]).toEqual([page]);
    expect([...underDropped([circle, page], new Set([circle]), paint)]).toEqual([]);
    expect([...underDropped([page, beside], new Set([beside]), paint)]).toEqual([]);
    expect(curvedBaseOnTop([page, circle], paint, p => p === circle)).toBe(true);
    expect(curvedBaseOnTop([circle, page], paint, () => true)).toBe(false);
    expect(curvedBaseOnTop([page, circle], paint, () => false)).toBe(false);
  });
});
