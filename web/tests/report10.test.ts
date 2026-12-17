// 12/17 第五輪報告的第一階段：編輯器（自己選的底色、直書縮小一次放得下、整行的字型標籤）。
// 測試檔都在這裡自己產生，仿照測試者檔案的關鍵結構
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";

const FONTS = path.join(__dirname, "../public/fonts");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));
const save = (doc: mupdf.PDFDocument) => doc.saveToBuffer("compress=yes").asUint8Array().slice();

/** 一頁拉丁文字（Lato）；extra：另外畫的東西（框線之類）；subset：存檔前把字型縮成只有用到的字 */
function latinDoc(lines: { text: string; x: number; y: number }[], extra = "", subset = false): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const f = new mupdf.Font("Lato", font("Lato-Regular.ttf"));
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const ops = lines.map(l => `BT /F1 12 Tf ${l.x} ${l.y} Td <${hex(l.text)}> Tj ET`).join("\n") + "\n" + extra;
  const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  if (subset) doc.subsetFonts();
  return save(doc);
}

describe("自己選的底色", () => {
  it("範圍旁邊有框線（底色看起來很雜）：使用者選的底色一樣補上，不當成「原本的底色」略過", () => {
    // 表格框線緊貼著這一行（測試者的檔：段落上下是表格線和紅字，底色的變化量 205）
    const line = [{ text: "Next steps: expand delivery coverage", x: 90, y: 700 }];
    const probe = new PdfEditorEngine();
    probe.open(latinDoc(line, "", true));
    const b = probe.getLines(0)[0].bbox;
    probe.destroy();
    const src = latinDoc(line, `0 0 0 RG 1.5 w ${b[0] - 1} ${792 - b[3] - 1} ${b[2] - b[0] + 2} ${b[3] - b[1] + 2} re S`, true);
    const yellow: [number, number, number] = [1, 0xf3 / 255, 0xc0 / 255];
    const run = (bgChosen: boolean) => {
      const e = new PdfEditorEngine();
      e.open(src);
      const l = e.getLines(0).find(x => x.text.startsWith("Next"))!;
      expect(e.backgroundStats(0, l.bbox).spread).toBeGreaterThan(6);
      e.applyLineEdit(0, l.id, { text: "Next steps", bg: yellow, bgChosen, bbox: l.bbox });
      // 新字比較短：範圍右半邊只剩底色
      const r = e.renderRGB(0, 2);
      const x = Math.round((l.bbox[0] + (l.bbox[2] - l.bbox[0]) * 0.85) * 2), y = Math.round((l.bbox[1] + l.bbox[3]) * 0.5 * 2);
      const k = (y * r.width + x) * 3;
      e.destroy();
      return [r.data[k], r.data[k + 1], r.data[k + 2]];
    };
    const chosen = run(true);
    expect(Math.abs(chosen[1] - 0xf3)).toBeLessThan(8);
    expect(Math.abs(chosen[2] - 0xc0)).toBeLessThan(8);
    // 沒有自己選（自動偵測的底色）：照舊不補實心色
    expect(run(false)[2]).toBeGreaterThan(240);
  });
});

describe("直書太長：引擎算好縮到多少才放得下", () => {
  const jp = () => font("NotoSansJP-Regular.ttf");
  // LibreOffice 匯出的直書：每個字各自定位、由上往下疊（兩欄）
  function vertical(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const f = new mupdf.Font("NotoSansJP", jp());
    const ref = doc.addFont(f);
    fixFontToUnicode(doc, ref);
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", ref);
    const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    let ops = "";
    const column = (x: number, top: number, text: string) => {
      let y = top;
      for (const ch of text) { ops += `BT /F0 12 Tf 1 0 0 1 ${x} ${792 - y - 12 * 0.88} Tm <${hex(ch)}> Tj ET\n`; y += 12; }
    };
    column(300, 100, "本年の忘年会は、十二月二十日に開催します。");
    column(270, 100, "出欠のご連絡は、総務部へ");
    doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
    return save(doc);
  }

  it("overflow 附上 fit；照 fit 的字級套用一次就放得下（之前按一次還長約 3%）", () => {
    const e = new PdfEditorEngine();
    e.addFallbackFont("Noto Sans JP", jp(), [], { kind: "sans", weight: 400, region: "JP" });
    e.open(vertical());
    const l = e.getLines(0).find(x => x.vertical && x.text.startsWith("出欠"))!;
    const text = l.text + "ご不明な点は、メールでもお問い合わせいただけます。";
    let detail: Record<string, unknown> | undefined;
    try { e.applyLineEdit(0, l.id, { text, bg: [1, 1, 1] }); } catch (err) { detail = (err as { detail?: Record<string, unknown> }).detail; }
    const fit = Number(detail?.fit);
    expect(fit).toBeGreaterThan(3);
    expect(fit).toBeLessThan(12);
    // 只照長度比例算的字級（舊的算法）比 fit 大：那樣縮一次還放不下
    expect(Math.floor(12 * Number(detail!.available) / Number(detail!.width) * 10) / 10).toBeGreaterThanOrEqual(fit);
    expect(() => e.applyLineEdit(0, l.id, { text, size: fit, bg: [1, 1, 1] })).not.toThrow();
    e.destroy();
  });
});

describe("整行的字型標籤", () => {
  it("上次補字用的備援字型（完全一致）不會變成整行的字型", () => {
    // 原字型（子集）沒有大寫 E：把 Budget 改成 Etat，E 用 Noto Serif 補、其他字照原字型
    const src = latinDoc([{ text: "• Budget: 120.000 €", x: 90, y: 700 }], "", true);
    const e = new PdfEditorEngine();
    e.addFallbackFont("Noto Serif", font("NotoSerif-Regular.ttf"), [], { kind: "serif", weight: 400 });
    e.open(src);
    const l = e.getLines(0).find(x => x.text.includes("Budget"))!;
    const main = l.baseFont;
    e.applyLineEdit(0, l.id, { text: "• Etat: 120.000 €", bbox: l.bbox });
    const after = e.getLines(0).find(x => x.text.includes("Etat"))!;
    expect(after.spanIds.length).toBeGreaterThan(1); // E 是另外一段
    const plan = e.planLineEdit(0, after.id, after.text);
    expect(plan.exact).toBe(true);
    expect(plan.font?.baseFont).toBe(main);
    e.destroy();
  });
});
