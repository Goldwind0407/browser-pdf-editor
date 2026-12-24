// 12/24 第十二輪報告（Muse）：置中的字改短後左邊不留舊底色、短的粗體字認得出後面的底色、空白比較寬的字型加長後仍是一段
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import type { PdfEditorEngine, RGB } from "../src/core/engine";
import { hugRect } from "../src/core/engine/bg-fill";
import { at, open, pdf } from "./text-fixture";

const line = (e: PdfEditorEngine, start: string) => e.getLines(0).find(l => l.text.startsWith(start))!;
const shot = (e: PdfEditorEngine) => {
  const p = e.requireDoc().loadPage(0).toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false);
  return { width: p.getWidth(), data: p.getPixels().slice() };
};

describe("置中的標題換底色、改長、再改短", () => {
  const GREEN: RGB = [0.851, 0.918, 0.827];
  const green = (px: number[]) => px.every((v, k) => Math.abs(v - 255 * GREEN[k]) < 3);
  const TITLE = "雙欄排版", LONG = "雙欄排版與跨欄表格測試";
  /** 兩行都以 306 為中心（全形字，寬＝字數 × 字級） */
  const file = () => pdf("NotoSansTC-Regular.ttf", [
    { text: TITLE, x: 306 - 40, y: 700, size: 20 }, { text: "研究部跨欄表格測試與單位說明", x: 306 - 70, y: 672, size: 10 },
    { text: (LONG + "二三四五六七八九十說明文字").repeat(2).slice(0, 41), x: 60, y: 500, size: 12 }, // 內文 60～552：標題改長後放得下
  ]);
  it("左右兩邊都收到新字後面，舊範圍補回白色", () => {
    const e = open(file());
    const edit = (from: string, text: string, bg?: RGB) => { const l = line(e, from); e.applyLineEdit(0, l.id, { text, bg: bg ?? e.detectBackground(0, l.bbox), bgChosen: !!bg, bbox: l.bbox }); return line(e, "雙"); };
    const long = edit(TITLE, LONG, GREEN);
    expect((long.bbox[0] + long.bbox[2]) / 2).toBeCloseTo(306, 0);
    const y = (long.bbox[1] + long.bbox[3]) / 2;
    expect(green(at(shot(e), long.bbox[0] + 1, long.bbox[1] + 1))).toBe(true);
    const short = edit(LONG, "雙欄");
    expect((short.bbox[0] + short.bbox[2]) / 2).toBeCloseTo(306, 0);
    expect(short.bbox[0]).toBeGreaterThan(long.bbox[0] + 60);
    const s = shot(e);
    for (const x of [long.bbox[0] + 3, short.bbox[0] - 4, short.bbox[2] + 4, long.bbox[2] - 3]) expect(at(s, x, y), `x=${x.toFixed(0)}`).toEqual([255, 255, 255]);
    expect(green(at(s, short.bbox[0] + 1, short.bbox[1] + 1))).toBe(true);
  });
  it("hugRect：左邊空出來才收左邊；差不到 1 pt、外面也是同一個底色就照舊", () => {
    const white = { color: [1, 1, 1] as RGB, spread: 0 }, green = { color: GREEN, spread: 0 };
    const hug = (left: number, right: number, ring = white) => hugRect([100, 10, 300, 30], { left, right, bottom: 30 }, GREEN, ring as Parameters<typeof hugRect>[3], true);
    expect(hug(160, 240)).toEqual([159.5, 10, 240.5, 30]);
    expect(hug(160, 300)).toEqual([159.5, 10, 300, 30]);
    expect(hug(100.8, 299.8)).toBeNull();
    expect(hug(100, 200)).toEqual([100, 10, 200.5, 30]);
    expect(hug(160, 240, green)).toBeNull();
  });
});
