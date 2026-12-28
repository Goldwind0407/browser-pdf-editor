// 12/28 第十三輪報告（Duet、Muse）：放大字級往下推、兩欄排版、深色底白字、改短再改長的底色、同名字型、跨字型的詞、陰影字、存檔不刪原字型的字、之前補的字、套用後選回同一段
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import type { PdfEditorEngine } from "../src/core/engine";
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
