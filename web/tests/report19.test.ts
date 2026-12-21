// 12/21 第十輪報告（Duet、Muse）：換過底色的段落再改字，底色跳回之前的顏色；段落被拆成一行一行；單行段落和下一段的第一行合成一段。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import type { PdfEditorEngine } from "../src/core/engine";
import { at, open, pdf } from "./text-fixture";
import { coveredByLater, hiddenFills, isAxisRect } from "../src/core/engine/bg-fill";
import { visibleArt } from "../src/core/engine/art-rect";
import { detachLead } from "../src/core/engine/para-gap";
import type { MovedPath, Rect, TextLine } from "../src/core/engine/types";

type RGB = [number, number, number];
const hex = (c: number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const yellow: RGB = [1, 0xf2 / 255, 0xcc / 255];
const green: RGB = [0xd9 / 255, 0xea / 255, 0xd3 / 255];
const blue: RGB = [0xda / 255, 0xe8 / 255, 0xfc / 255];

const ZH = [
  "本季度營運報告顯示各區營收穩定成長，團隊下週將檢討預算與",
  "招募計畫，並在確認客戶意見後正式核准，同時安排新進同仁的",
  "教育訓練與績效面談。",
];
const doc = () => pdf("NotoSansTC-Regular.ttf", [
  { text: "季度報告", x: 60, y: 720, size: 20 },
  ...ZH.map((text, k) => ({ text, x: 60, y: 690 - 17 * k })),
  { text: "價格：每份 1,280 元", x: 60, y: 620 },
]);
/** 段落：和原本段落位置重疊最多的那一塊（改短後範圍會變） */
const para = (e: PdfEditorEngine) => {
  const top = 792 - 690 - 10;
  return [...e.getBlocks(0)].filter(b => b.bbox[1] < top + 6 && b.bbox[3] > top).sort((a, b) => b.text.length - a.text.length)[0];
};
const edit = (e: PdfEditorEngine, text: string, bg: RGB | null) => {
  const b = para(e);
  e.applyBlockEdit(0, b.id, { text, bg: bg ?? e.detectBackground(0, b.bbox), bgChosen: !!bg, bbox: b.bbox });
  return para(e);
};
const shorter = (t: string) => t.replace("，同時安排新進同仁的教育訓練與績效面談", "");

describe("換過底色的段落再改字：底色維持目前的顏色", () => {
  it("黃→綠→取代改短：維持綠色（以前被綠底蓋住的舊黃底畫回最上面，跳回黃色）；改短後空出來的地方回到白色", () => {
    const e = open(doc());
    const orig = para(e);
    expect(orig.para).toBeTruthy();
    edit(e, orig.text, yellow);
    let b = edit(e, para(e).text, green);
    b = edit(e, shorter(b.text), null);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#d9ead3");
    // 原本第三行的位置（改短後沒有字了）：不留黃色或綠色
    const r = e.renderRGB(0, 2);
    const y = orig.bbox[3] - 3;
    expect(hex(at(r, orig.bbox[0] + 40, y).map(v => v / 255))).toBe("#ffffff");
  });

  it("綠→改短→藍→只改一個字：維持藍色（以前跳回之前的顏色）", () => {
    const e = open(doc());
    let b = edit(e, para(e).text, green);
    b = edit(e, shorter(b.text), null);
    b = edit(e, b.text, blue);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#dae8fc");
    b = edit(e, b.text.replace("穩定成長", "成長穩定"), null);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#dae8fc");
  });

  it("hiddenFills／coveredByLater：被後面的矩形完全蓋住才算看不到；差 1 pt 以內算蓋住；不是矩形的不算", () => {
    const rect = (box: Rect, color = [1, 0.95, 0.8]): MovedPath => ({
      fill: true, ops: `${box[0]} ${box[1]} m ${box[2]} ${box[1]} l ${box[2]} ${box[3]} l ${box[0]} ${box[3]} l h`, ctm: [1, 0, 0, 1, 0, 0],
      evenOdd: false, color, width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0, box,
    } as unknown as MovedPath);
    const old = rect([59.5, 112.4, 391.9, 144.0]);
    const later = rect([59.5, 112.4, 391.4, 143.4], [0.85, 0.9, 0.99]);
    const small = rect([70, 115, 90, 125], [0.8, 0.1, 0.1]);
    const circle = { ...later, ops: "60 112 m 391 112 391 144 60 144 c h" } as MovedPath;
    expect(isAxisRect(later)).toBe(true);
    expect(isAxisRect(circle)).toBe(false);
    expect([...hiddenFills([old, later], null)]).toEqual([old]);
    // 後面的比較小：前面的沒被蓋住
    expect(hiddenFills([old, small], null).size).toBe(0);
    // 順序反過來（大的在後面）：小的被蓋住
    expect([...hiddenFills([small, old], null)]).toEqual([small]);
    expect(hiddenFills([old, circle], null).size).toBe(0);
    // 只看範圍裡面：範圍外露出的部分不算
    expect([...coveredByLater([{ box: [0, 0, 100, 100] as Rect }, { box: [0, 0, 50, 100] as Rect }], () => true, () => true, [0, 0, 50, 100])]).toHaveLength(1);
  });
});

describe("換過底色的段落再改字：還是一整段", () => {
  it("綠→改短→藍→加字變回三行：段落不會被拆成一行一行（以前被蓋住的舊綠底被當成段落裡的圖形，不能整段重排）", () => {
    const e = open(doc());
    let b = edit(e, para(e).text, green);
    b = edit(e, shorter(b.text), null);
    b = edit(e, b.text, blue);
    b = edit(e, b.text.replace("正式核准", "正式核准，同時安排新進同仁的教育訓練與績效面談，並檢討預算與招募計畫"), null);
    expect(b.para).toBeTruthy();
    expect(b.lineIds.length).toBeGreaterThan(1);
    // 還能整段換色
    b = edit(e, b.text, yellow);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#fff2cc");
    expect(b.para).toBeTruthy();
  });

  it("visibleArt：被後面的矩形蓋住的填色拿掉；線條、沒被蓋住的、蓋在上面的照留", () => {
    const region: Rect = [60, 88, 396, 140];
    const oldGreen = { box: [59.5, 87.6, 396.5, 123] as Rect, fill: green, rect: true };
    const blueNow = { box: [59.5, 87.6, 396.5, 139.5] as Rect, fill: blue, rect: true };
    const line = { box: [60, 130, 396, 131] as Rect };
    const icon = { box: [70, 95, 80, 105] as Rect, fill: [0.8, 0.1, 0.1] as RGB, rect: false };
    expect(visibleArt([oldGreen, blueNow, line, icon], region)).toEqual([blueNow, line, icon]);
    // 不是矩形的（圓形貼紙）蓋不住下面的
    expect(visibleArt([oldGreen, { ...blueNow, rect: false }], region)).toHaveLength(2);
  });
});

describe("單行段落後面有段後間距：不和下一段的第一行合成一段", () => {
  const EN = [
    "Revenue grew steadily this quarter across every region and the team expects",
    "continued growth next year. The team will review the budget, the hiring plan",
    "and customer feedback before final approval, and will share the results with",
    "everyone in January.",
  ];
  const latin = (gap: number) => open(pdf("NotoSerif-Regular.ttf", [
    { text: "Quarterly Operations Report", x: 60, y: 730, size: 20 },
    { text: EN[0], x: 60, y: 700 },
    ...EN.slice(1).map((text, k) => ({ text, x: 60, y: 700 - gap - 14 * k })),
    { text: "Price: $1,280 per unit", x: 60, y: 610, size: 14 },
  ]));
  const groups = (e: PdfEditorEngine) => e.getBlocks(0).map(b => b.lineIds.join(","));

  it("主段落（一行、排滿）和下面三行的段落：分成兩塊（以前主段落＋下一段第一行一塊、下一段只剩後兩行）", () => {
    const e = latin(26);
    expect(groups(e)).toEqual(["0", "1", "2,3,4", "5"]);
    expect(e.getBlocks(0)[2].para).toBeTruthy();
  });

  it("沒有段後間距（行距都一樣）：照舊是同一段", () => {
    expect(groups(latin(14))).toEqual(["0", "1,2,3,4", "5"]);
  });

  it("detachLead：第一個間距明顯比較大、而且後面接得起來才拆", () => {
    const L = (y: number) => ({ origin: [60, y] } as unknown as TextLine);
    const yes = () => true, no = () => false;
    expect(detachLead([L(100), L(126)], L(140), yes)).toBe(true);
    expect(detachLead([L(100), L(126)], L(140), no)).toBe(false);
    expect(detachLead([L(100), L(114)], L(128), yes)).toBe(false);
    // 第一個間距比較小（後面那行離得比較遠，是另一段）：不拆
    expect(detachLead([L(100), L(114)], L(140), yes)).toBe(false);
    expect(detachLead([L(100), L(126), L(140)], L(154), yes)).toBe(false);
  });
});
