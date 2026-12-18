// 12/18 Muse 第九輪報告：第二次換底色沒有生效（舊的底色被畫回去蓋住新的）。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import type { PdfEditorEngine } from "../src/core/engine";
import { at, open, pdf } from "./text-fixture";
import { artToRedraw, replacedBackground } from "../src/core/engine/bg-fill";
import type { MovedPath } from "../src/core/engine/types";

type RGB = [number, number, number];
const hex = (c: number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const yellow: RGB = [1, 0xf2 / 255, 0xcc / 255];
const green: RGB = [0xd9 / 255, 0xea / 255, 0xd3 / 255];
const isGreen = (c: number[]) => Math.abs(c[0] - 0xd9) < 6 && Math.abs(c[1] - 0xea) < 6 && Math.abs(c[2] - 0xd3) < 6;

const ZH = ["本季度營運報告顯示各區營收穩定成長，團隊下週將檢討預算與", "招募計畫，並在確認客戶意見後正式核准。"];
const doc = () => pdf("NotoSansTC-Regular.ttf", [
  { text: "季度報告", x: 60, y: 720, size: 20 },
  ...ZH.map((text, k) => ({ text, x: 60, y: 690 - 17 * k })),
  { text: "價格：每份 1,280 元", x: 60, y: 620 },
]);
const para = (e: PdfEditorEngine) => e.getBlocks(0).find(b => b.text.startsWith("本季度"))!;

/** 段落第一行字和字之間的取樣點，有幾個是綠色 */
const greenSamples = (e: PdfEditorEngine) => {
  const b = para(e), r = e.renderRGB(0, 2);
  const y = b.bbox[1] + 3;
  return Array.from({ length: 40 }, (_, k) => b.bbox[0] + 2 + k * (b.bbox[2] - b.bbox[0] - 4) / 40).filter(x => isGreen(at(r, x, y))).length;
};

describe("第二次換底色", () => {
  it("黃底的段落改成綠底：換成綠色（以前舊的黃底被畫回去蓋在上面，看起來沒變）", () => {
    const e = open(doc());
    let b = para(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = para(e);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#fff2cc");
    e.applyBlockEdit(0, b.id, { text: b.text, bg: green, bgChosen: true, bbox: b.bbox });
    b = para(e);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#d9ead3");
    expect(greenSamples(e)).toBeGreaterThan(20);
  });

  it("中間先取代改短一次，再換綠底，也會換", () => {
    const e = open(doc());
    let b = para(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = para(e);
    e.applyBlockEdit(0, b.id, { text: b.text.replace("，並在確認客戶意見後正式核准。", "。"), bg: e.detectBackground(0, b.bbox), bbox: b.bbox });
    b = para(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: green, bgChosen: true, bbox: b.bbox });
    b = para(e);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#d9ead3");
    expect(greenSamples(e)).toBeGreaterThan(20);
  });

  it("沒有自己選底色（只改字）時，原本的底色照舊留著", () => {
    const e = open(doc());
    let b = para(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = para(e);
    e.applyBlockEdit(0, b.id, { text: b.text.replace("穩定成長", "成長穩定"), bg: e.detectBackground(0, b.bbox), bbox: b.bbox });
    b = para(e);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#fff2cc");
  });

  it("replacedBackground／artToRedraw：蓋住範圍一半以上的色塊才算段落的底；小的圖形照舊畫回去", () => {
    const paint: [number, number, number, number] = [60, 100, 460, 140];
    const fill = (box: [number, number, number, number], color = [1, 0.95, 0.8]): MovedPath => ({ fill: true, ops: [], ctm: [1, 0, 0, 1, 0, 0], evenOdd: false, color, width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0, box } as unknown as MovedPath);
    const bigOld = fill([58, 98, 462, 142]);
    const icon = fill([70, 105, 90, 125], [0.8, 0.1, 0.1]);
    expect(replacedBackground(bigOld, paint)).toBe(true);
    expect(replacedBackground(icon, paint)).toBe(false);
    expect(artToRedraw([bigOld, icon], true, green, null, [1, 1, 1], paint, true)).toEqual([icon]);
    // 沒有自己選：舊的黃底不是新底色、也不是頁面顏色，照舊畫回去（只改字時的行為不變）
    expect(artToRedraw([bigOld, icon], true, green, null, [1, 1, 1], paint, false)).toEqual([bigOld, icon]);
  });
});
