// 12/22 第十一輪補充報告（Muse）：段落多了行、下方有空位時不推也要說明
import { describe, expect, it } from "vitest";
import type { PdfEditorEngine } from "../src/core/engine";
import { open, pdf } from "./text-fixture";

/** 三行的段落（行距 18），gap：最後一行到下一行的基線距離 */
const doc = (gap: number) => open(pdf("NotoSerif-Regular.ttf", [
  { text: "Revenue grew steadily this quarter. The team will review", x: 60, y: 700, size: 12 },
  { text: "the budget, the hiring plan and the customer feedback in", x: 60, y: 682, size: 12 },
  { text: "the next week before the final approval of the plan.", x: 60, y: 664, size: 12 },
  { text: "Price per unit", x: 60, y: 664 - gap, size: 12 },
]));
const para = (e: PdfEditorEngine) => e.getBlocks(0).find(b => b.text.startsWith("Revenue"))!;
const MORE = " The team will review the plan.";

describe("往下推的預覽分得出「多了行但有空位」和「沒有多行」", () => {
  it("段落多一行、下方有空位：added 是 1、by 是 0，套用後下方不動", () => {
    const e = doc(38.5), p = para(e);
    expect(p.lineIds).toHaveLength(3);
    expect(e.pushPreview(0, p.id, p.text + MORE, { block: true })).toEqual({ added: 1, by: 0 });
    const y = () => e.getLines(0).find(l => l.text.startsWith("Price"))!.origin[1];
    const before = y();
    e.applyBlockEdit(0, p.id, { text: p.text + MORE, pushDown: true });
    expect(y()).toBeCloseTo(before, 1);
  });
  it("下方緊接著文字：by 是一個行距", () => {
    const e = doc(24), p = para(e);
    const r = e.pushPreview(0, p.id, p.text + MORE, { block: true });
    expect(r.added).toBe(1);
    expect(r.by).toBeCloseTo(18, 1);
  });
  it("行數沒變：兩個都是 0", () => {
    const e = doc(38.5), p = para(e);
    expect(e.pushPreview(0, p.id, p.text.replace("steadily", "steady"), { block: true })).toEqual({ added: 0, by: 0 });
  });
});
