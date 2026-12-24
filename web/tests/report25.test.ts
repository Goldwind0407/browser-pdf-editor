// 12/24 第十二輪報告（Muse）：置中的字改短後左邊不留舊底色、短的粗體字認得出後面的底色、空白比較寬的字型加長後仍是一段
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import type { PdfEditorEngine, RGB } from "../src/core/engine";
import { hugRect } from "../src/core/engine/bg-fill";
import { solidBehindText } from "../src/core/engine/background";
import { at, open, pdf, withSpace } from "./text-fixture";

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

describe("短的粗體字後面的底色", () => {
  it.each<[string, RGB]>([["淡紫", [0.878, 0.906, 1]], ["淡黃", [1, 0.949, 0.8]]])("%s：套用後再選取，底色還是選的那個；改長後多出來的部分也是", (_, bg) => {
    const e = open(pdf("NotoSansTC-Bold.ttf", [{ text: "項目組別說明", x: 72, y: 700 }, { text: "第二行文字說明組別一二三四五", x: 72, y: 600 }]));
    const near = (c: number[], w: number[]) => c.every((v, k) => Math.abs(v - w[k]) < 0.02);
    const l = line(e, "項目");
    e.applyLineEdit(0, l.id, { text: "組別", bg, bgChosen: true, bbox: l.bbox });
    const m = line(e, "組別");
    const found = e.detectBackground(0, m.bbox);
    expect(near(found, bg), found.join()).toBe(true);
    e.applyLineEdit(0, m.id, { text: "組別說明一二三", bg: found, bbox: m.bbox });
    const n = line(e, "組別");
    const px = at(shot(e), n.bbox[2] - 0.6, n.bbox[1] + 1).map(v => v / 255);
    expect(near(px, bg), px.join()).toBe(true);
  });
  it("solidBehindText：混色很多時看最多的那組夠不夠突出；兩種底色各半、點太少就看不出來", () => {
    const g = (...n: number[]) => new Map(n.map((v, k) => [k, v]));
    expect(solidBehindText(g(20, 75, 5), 100)).toBe(1);
    expect(solidBehindText(g(55, 8, 7, 7, 7, 6, 5, 5), 100)).toBe(0);
    expect(solidBehindText(g(50, 45, 5), 100)).toBeNull();
    expect(solidBehindText(g(30, 5, 5), 100)).toBeNull();
    expect(solidBehindText(g(30), 30)).toBeNull();
    expect(solidBehindText(g(), 0)).toBeNull();
  });
});

describe("空白比較寬的字型（Verdana 0.352 em、DejaVu Sans 0.318 em）", () => {
  const LINES = ["Revenue grew eight percent this quarter because the online", "channel kept adding new customers in the central region and", "two long contracts were signed by the sales team in May."];
  const bytes = pdf(withSpace("NotoSans-Regular.ttf", 0.352), [
    { text: "Quarterly report", x: 72, y: 720, size: 22 }, ...LINES.map((text, k) => ({ text, x: 72, y: 660 - 20 * k, size: 14 })),
    { text: "abcdefghijklmnopqrstuvwxyz", x: 72, y: 60, size: 8 }, // 子集裡要有全部字母，才用原字型寫
  ]);
  it.each([
    "schedule summarize additional regional international regional on partners customer.",
    "be meeting and finance the on publish international confirmed it partners additional hiring on.",
  ])("段落加長後仍是一段：%s", (added) => {
    const e = open(bytes);
    const b = e.getBlocks(0).find(x => x.text.startsWith("Revenue"))!;
    expect(b.lineIds).toHaveLength(3);
    const text = `${b.text} ${added}`;
    e.applyBlockEdit(0, b.id, { text, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    const after = e.getBlocks(0).filter(x => !/^(Quarterly|abcdef)/.test(x.text));
    expect(after.map(x => x.text.replace(/\s+/g, " ").trim())).toEqual([text.replace(/\s+/g, " ").trim()]);
  });
});
