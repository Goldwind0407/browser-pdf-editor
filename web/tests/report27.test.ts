// 12/28 第十三輪報告（Duet、Muse）：放大字級往下推、兩欄排版、深色底白字、改短再改長的底色、同名字型、跨字型的詞、陰影字、存檔不刪原字型的字、之前補的字、套用後選回同一段
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import type { PdfEditorEngine } from "../src/core/engine";
import { columnBreak, columnOf, sideBySideColumns } from "../src/core/engine/column-layout";
import { needsRoom, paraGrowth } from "../src/core/engine/para-growth";
import { type Item, open, pdf } from "./text-fixture";
const font = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", n)));
const block = (e: PdfEditorEngine, start: string) => e.getBlocks(0).find(b => b.text.startsWith(start))!;
/** 照字型的字寬把文字排成 width 寬的行（英文以詞為單位、中日文以字為單位） */
const fonts = new Map<string, mupdf.Font>();
function wrap(file: string, text: string, width: number, size: number): string[] {
  let f = fonts.get(file);
  if (!f) fonts.set(file, f = new mupdf.Font("F", font(file)));
  const w = (s: string) => [...s].reduce((a, ch) => a + f!.advanceGlyph(f!.encodeCharacter(ch.codePointAt(0)!), 0), 0) * size;
  const out: string[] = [];
  let cur = "";
  for (const u of text.match(/[㐀-鿿぀-ヿ　-〿]|[^\s㐀-鿿぀-ヿ　-〿]+\s*/g)!) {
    if (cur && w(cur + u.trimEnd()) > width) { out.push(cur); cur = u; } else cur += u;
  }
  return [...out, cur];
}
/** 一段文字排成好幾行（y 是第一行的基線，由下往上算） */
const para = (file: string, text: string, x: number, y: number, width: number, size = 10, lead = 14): Item[] =>
  wrap(file, text, width, size).map((t, k) => ({ text: t, x, y: y - k * lead, size }));
const LATO = "Lato-Regular.ttf";
const LEFT = "The survey covered twelve hundred households across six districts and asked about daily travel habits, preferred routes and the reasons people gave for choosing one mode of transport over another during the week.";
const RIGHT = "Results show that shorter journeys are mostly made on foot, while longer ones depend on the season, the weather and the price of a monthly ticket, which rose twice during the period we looked at in this report.";

describe("放大字級後往下推的距離", () => {
  it("每一行都變高：下方的文字離段落最後一行的距離不變，不會壓在一起", () => {
    const body = para(LATO, LEFT, 60, 700, 480, 12, 15);
    const e = open(pdf(LATO, [...body, { text: "Net price per unit", x: 60, y: 700 - body.length * 15 - 9, size: 12 }]));
    const gap = () => block(e, "Net price").origin[1] - Math.max(...e.getLines(0).filter(l => !l.text.startsWith("Net")).map(l => l.origin[1]));
    const before = gap(), b = block(e, "The survey");
    expect(b.para).toBeTruthy();
    const size = 16;
    const said = e.pushPreview(0, b.id, b.text, { block: true, size, bbox: b.bbox });
    const y0 = block(e, "Net price").origin[1];
    e.applyBlockEdit(0, b.id, { text: b.text, size, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    expect(gap()).toBeGreaterThan(before - 1);
    // 介面說的「會往下移 x pt」和實際一樣
    expect(block(e, "Net price").origin[1] - y0).toBeCloseTo(said.by, 0);
  });
  it("paraGrowth：多的行加上原本每一行多出來的行距；沒有變就不用讓位", () => {
    expect(paraGrowth(3, 1, 20, 15)).toBe(30);
    expect(paraGrowth(3, 2, 15, 15)).toBe(30);
    expect(paraGrowth(1, 0, 20, 15)).toBe(0);
    expect(needsRoom({ added: 0, grow: 10 })).toBe(true);
    expect(needsRoom({ added: 0, grow: 0.3 })).toBe(false);
  });
});

describe("兩欄排版", () => {
  const two = (gap = 40, extra: Item[] = []) => {
    const w = (612 - 120 - gap) / 2;
    return open(pdf(LATO, [...para(LATO, LEFT, 60, 700, w), ...para(LATO, RIGHT, 60 + w + gap, 700, w), ...extra]));
  };
  it("左右欄各自是一段，加長左欄只重排左欄", () => {
    const e = two();
    const [l, r] = [block(e, "The survey"), block(e, "Results")];
    expect([l.text, r.text]).toEqual([LEFT, RIGHT]);
    expect([!!l.para, !!r.para]).toEqual([true, true]);
    const right = e.getLines(0).filter(x => x.origin[0] > 300).map(x => [x.text, ...x.origin.map(Math.round)]);
    e.applyBlockEdit(0, l.id, { text: LEFT + " The second round of the survey looked at rural districts and asked about the price of fuel.", bg: [1, 1, 1], bbox: l.bbox, pushDown: true });
    const now = block(e, "The survey");
    expect(now.para).toBeTruthy();
    expect(now.text.endsWith("price of fuel.")).toBe(true);
    expect(now.bbox[2]).toBeLessThan(l.bbox[2] + 2);
    expect(e.getLines(0).filter(x => x.origin[0] > 300).map(x => [x.text, ...x.origin.map(Math.round)])).toEqual(right);
  });
  it("兩欄靠得很近，同一個高度的字不併成一行", () => {
    const e = two(5);
    expect(e.getLines(0).every(l => l.bbox[2] < 310 || l.origin[0] > 300)).toBe(true);
    expect([block(e, "The survey").text, block(e, "Results").text]).toEqual([LEFT, RIGHT]);
  });
  it("表格的各列不會併成一段", () => {
    const rows = ["Annual support contract", "On-site training day", "Extended warranty plan", "Data migration service", "Priority phone support", "Custom report design"];
    const e = open(pdf(LATO, rows.flatMap((t, k): Item[] => [{ text: t, x: 60, y: 700 - 16 * k, size: 10 }, { text: `${k + 2} units per site and year`, x: 260, y: 700 - 16 * k, size: 10 }, { text: `${(k + 3) * 125}.00`, x: 480, y: 700 - 16 * k, size: 10 }])));
    expect(e.getBlocks(0).filter(b => b.para).map(b => b.text)).toEqual([]);
  });
  const L = (x: number, right: number, base: number, size = 10) => ({ x, right, base, size });
  const col = (x: number, right: number, from: number, n: number, size = 10) => Array.from({ length: n }, (_, k) => L(x, right, from + 14 * k, size));
  it("sideBySideColumns：單欄、只有一兩行並排時沒有欄；圖說和內文、縮排的首行算同一欄", () => {
    expect(sideBySideColumns(col(60, 550, 100, 20))).toEqual([]);
    expect(sideBySideColumns([...col(60, 290, 100, 2), ...col(320, 550, 100, 2)])).toEqual([]);
    const cols = sideBySideColumns([...col(60, 290, 100, 30), ...col(320, 550, 100, 5, 8), ...col(320, 550, 180, 20), ...col(330, 550, 200, 4)]);
    expect(cols.map(c => [c.left, c.right])).toEqual([[60, 290], [320, 550]]);
    // 圖說最後一行、內文第一行和第二行都在同一欄（以前圖說自己一欄，段落從第一行後面斷開）
    expect([L(320, 550, 156, 8), L(330, 550, 180), L(320, 550, 194)].map(l => columnOf(cols, l))).toEqual([1, 1, 1]);
    expect(columnOf(cols, L(60, 550, 80))).toBe(-1); // 跨欄的標題
  });
  it("columnBreak：從右欄的左緣切開；同一欄裡的好幾段不切", () => {
    const cols = sideBySideColumns([...col(60, 290, 100, 10), ...col(300, 550, 100, 10)]);
    expect(columnBreak(cols, [60, 150, 300, 420], 128, 10)).toBe(2);
    expect(columnBreak(cols, [60, 150, 220], 128, 10)).toBe(-1);
    expect(columnBreak(cols, [300, 420], 128, 10)).toBe(-1);
  });
});
