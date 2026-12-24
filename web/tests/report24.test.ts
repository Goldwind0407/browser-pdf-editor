// 12/24 第十二輪報告（Duet）：補字的字型寫完再編輯要認得出來（不然明體會變黑體、同一個字型又下載一次）
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import type { FontKind } from "../src/core/fontname";
import type { HanRegion } from "../src/core/script-hint";
import { open } from "./text-fixture";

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
