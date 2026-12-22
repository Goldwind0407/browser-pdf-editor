// 12/22 第十一輪（Duet 韓文 doc-ko）：段落上面那一行改大字級、縮到放得下後比段落寬，下面的段落被拆成一行一行，下載後跨行的字搜尋不到。測試檔在這裡自己產生
import { describe, it, expect } from "vitest";
import { open, pdf } from "./text-fixture";
import { sameColumnSize } from "../src/core/engine/column-edge";
import { matchesIn } from "../src/core/find-text";
import { paraHits } from "../src/tools/edit/find-para";

const LEAD = "本季營收穩定成長，主要來自線上通路與新客戶的長期訂單。";
const PARA = [
  "營收成長的原因有三項：線上通路的轉換率提高，與高雄地區",
  "新客戶簽下長期合約，客服團隊的回覆時間也縮短了。下一季",
  "將擴大台中業務團隊，並在三月底前推出新的網站。",
];
const doc = () => pdf("NotoSansTC-Regular.ttf", [
  { text: "季度報告", x: 60, y: 730, size: 20 },
  { text: LEAD, x: 60, y: 700 },
  ...PARA.map((text, k) => ({ text, x: 60, y: 676 - 17 * k })),
]);

describe("段落上面那一行改了字級、比段落寬：段落不會被拆開", () => {
  it("上一行改成 13.6 pt（內文 12 pt）後，段落仍是一段；存檔再打開，跨行的字找得到", () => {
    const e = open(doc());
    const before = e.getBlocks(0).find(b => b.text.startsWith("營收成長"))!;
    expect(before.para).toBeTruthy();
    const lead = e.getLines(0).find(l => l.text === LEAD)!;
    e.applyLineEdit(0, lead.id, { text: LEAD, size: 13.6, bbox: lead.bbox } as any);
    const edited = e.getLines(0).find(l => l.text === LEAD)!;
    // 前提：改過的那一行比段落每一行都寬
    expect(edited.bbox[2]).toBeGreaterThan(Math.max(...e.getLines(0).filter(l => PARA.includes(l.text)).map(l => l.bbox[2])) + 5);
    expect(e.getBlocks(0).find(b => b.text.startsWith("營收成長"))?.para).toBeTruthy();

    const r = open(e.save());
    const blocks = r.getBlocks(0);
    const b = blocks.find(x => x.text.startsWith("營收成長"))!;
    expect(b.para).toBeTruthy();
    expect(b.lineIds).toHaveLength(3);
    // 「高雄地區新客戶」跨第一、二行
    const lines = r.getLines(0);
    expect(lines.some(l => matchesIn(l.text, "地區新客戶").length)).toBe(false);
    expect(paraHits(0, blocks, lines, "地區新客戶")).toHaveLength(1);
  });

  it("sameColumnSize：字級一樣（含些微誤差）才拿來決定這一欄的右邊界", () => {
    expect(sameColumnSize(12, 12)).toBe(true);
    expect(sameColumnSize(12, 12.3)).toBe(true);
    expect(sameColumnSize(12, 13.6)).toBe(false);
    expect(sameColumnSize(12, 20)).toBe(false);
    expect(sameColumnSize(12, 10)).toBe(false);
  });
});
