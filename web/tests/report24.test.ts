// 12/24 第十二輪報告（Duet）：補字的字型寫完再編輯要認得出來（不然明體會變黑體、同一個字型又下載一次）；整頁只有一段兩行的內文也是一段
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import type { FontKind } from "../src/core/fontname";
import type { HanRegion } from "../src/core/script-hint";
import { mirroredRight } from "../src/core/engine/column-edge";
import { open, pdf } from "./text-fixture";

const font = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", n)));
/** 一行 Times（明體類，不內嵌） */
function times(): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Times-Roman"), "Latin")); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, "BT /F1 14 Tf 72 700 Td (Quarterly report) Tj ET"));
  return doc.saveToBuffer("").asUint8Array().slice();
}

describe("再編輯時認得出自己補字用的字型", () => {
  it("黑體先載好、補字用的是思源宋體：重新選取時是原字型，再補的字也還是宋體", () => {
    const e = open(times());
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), ["Noto Sans CJK TC"], { kind: "sans", weight: 400, region: "TC" });
    e.addFallbackFont("Noto Serif TC", font("NotoSerifTC-Regular.ttf"), ["Noto Serif CJK TC"], { kind: "serif", weight: 400, region: "TC" });
    const edit = (text: string) => { const l = e.getLines(0)[0]; e.applyLineEdit(0, l.id, { text, bg: [1, 1, 1], bbox: [l.bbox[0], l.bbox[1], 500, l.bbox[3]] }); };
    const fontOf = (ch: string) => e.getSpans(0).find(s => s.text.includes(ch))!;
    edit("Quarterly report 季報");
    expect(fontOf("季").baseFont).toMatch(/Serif/);
    expect(fontOf("季").kind).toBe("serif");
    // 沒改字：每一段都是檔案裡的字型，介面不會再去下載
    const plan = e.planLineEdit(0, 0, e.getLines(0)[0].text);
    expect(plan.exact).toBe(true);
    // 在補過的字後面再打新的字
    edit("Quarterly report 季報表");
    for (const ch of ["季", "表"]) expect(fontOf(ch).baseFont, ch).toMatch(/Serif/);
  });
  it.each<[string, string, FontKind, HanRegion | undefined, string]>([
    ["Noto Sans TC", "NotoSansTC-Regular.ttf", "sans", "TC", "永"], ["Noto Serif TC Medium", "NotoSerifTC-Medium.ttf", "serif", "TC", "永"], ["TW-Kai", "TWKai-Regular.ttf", "kai", "TC", "永"],
    ["jf open huninn", "JfOpenHuninn-Regular.ttf", "rounded", "TC", "永"], ["Noto Serif KR", "NotoSerifKR-Regular.ttf", "serif", "KR", "한"], ["Noto Sans", "NotoSans-Regular.ttf", "sans", undefined, "Ω"],
  ])("%s：寫進 PDF 後知道是哪個字型、哪種風格", (name, file, kind, region, ch) => {
    const e = open(times());
    e.addFallbackFont(name, font(file), [], { kind, weight: 400, region });
    const l = e.getLines(0)[0];
    e.applyLineEdit(0, l.id, { text: ch + ch, bg: [1, 1, 1], bbox: l.bbox });
    const s = e.getSpans(0).find(x => x.text.includes(ch))!;
    expect(s.baseFont).toBe(name);
    expect(s.kind).toBe(kind);
    expect(e.planEdit(0, s.id, ch)).toMatchObject({ source: "original", exact: true });
  });
});

describe("整頁只有一段兩行的內文", () => {
  const FIRST = "本季度營收穩定成長的原因有三：線上通路轉換率提高、中部地區新客戶簽下長期", SECOND = "合約，以及客服團隊縮短了回應時間";
  const blocks = (items: { text: string; x: number; y: number; size?: number }[]) => open(pdf("NotoSerifTC-Regular.ttf", items)).getBlocks(0).map(b => b.lineIds.length);
  it("第一行排到和左邊界對稱的右邊界：是一段，跨行的詞找得到", () => {
    // 頁寬 612、左邊界 84：36 個字 × 12 pt 排到 516，右邊界 528
    expect([...FIRST]).toHaveLength(36);
    expect(blocks([{ text: "營運報告", x: 84, y: 700, size: 20 }, { text: FIRST, x: 84, y: 600 }, { text: SECOND, x: 84, y: 574 }])).toEqual([1, 2]);
  });
  it("第一行沒排滿、是完整的一句、或是短的兩行：維持分開", () => {
    expect(blocks([{ text: FIRST.slice(0, 32), x: 84, y: 600 }, { text: SECOND, x: 84, y: 574 }])).toEqual([1, 1]);
    expect(blocks([{ text: FIRST.slice(0, 35) + "。", x: 84, y: 600 }, { text: SECOND, x: 84, y: 574 }])).toEqual([1, 1]);
    expect(blocks([{ text: "電話：02-1234-5678", x: 84, y: 600 }, { text: "傳真：02-1234-5679", x: 84, y: 580 }])).toEqual([1, 1]);
  });
  it("mirroredRight：超出對稱的邊界（左邊界不對稱）就看不出來", () => {
    const line = (right: number, text = "abc") => ({ text, size: 12, bbox: [72, 0, right, 12] });
    expect(mirroredRight(line(520), 72, 612)).toBe(540);
    expect(mirroredRight(line(560), 72, 612)).toBeNull();
    expect(mirroredRight(line(300), 72, 612)).toBeNull();
    expect(mirroredRight(line(520, "That is all."), 72, 612)).toBeNull();
  });
});
