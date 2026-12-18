// 12/17 Muse 第六輪報告：整段自己選的底色、之前補過的字（重開後）、選錯語言的 OCR 不亂轉向。
// 測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";

const FONTS = path.join(__dirname, "../public/fonts");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));
const save = (doc: mupdf.PDFDocument) => doc.saveToBuffer("compress=yes").asUint8Array().slice();

/** 一頁文字（字型檔 f）：每項是一個字串和位置 */
function pdf(f: string, items: { text: string; x: number; y: number; size?: number }[], subset = true): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const fo = new mupdf.Font("F", font(f));
  const ref = doc.addFont(fo);
  fixFontToUnicode(doc, ref);
  const hex = (s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const ops = items.map(l => `BT /F1 ${l.size ?? 12} Tf ${l.x} ${l.y} Td <${hex(l.text)}> Tj ET`).join("\n");
  const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  if (subset) doc.subsetFonts();
  return save(doc);
}

describe("整段模式自己選的底色", () => {
  it("文字沒改、只換底色：每一行都補上底色，套用後還是同一段（以前只有最後一行有底色，段落被拆成三塊）", () => {
    const lines = [
      "這是第一行，用來確認段落重排時上方內容不動。這是第二行，今天天氣晴朗，",
      "我們一起去公園散步。這是第三行，下方內容應該被正確往下推。這是第四行，",
      "縮短文字後下方應該往上補。這是第五行，段落結束。",
    ];
    const src = pdf("NotoSansTC-Regular.ttf", lines.map((text, k) => ({ text, x: 72, y: 700 - k * 18 })));
    const e = new PdfEditorEngine();
    e.open(src);
    const b = e.getBlocks(0).find(x => x.para)!;
    expect(b.lineIds).toHaveLength(3);
    const yellow: [number, number, number] = [1, 0xf3 / 255, 0xc0 / 255];
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    const after = e.getBlocks(0).filter(x => x.text.trim());
    expect(after).toHaveLength(1);
    expect(after[0].lineIds).toHaveLength(3);
    // 每一行字框上緣（字的上方留白）都是黃色
    const r = e.renderRGB(0, 2);
    for (const lid of after[0].lineIds) {
      const l = e.getLines(0)[lid];
      const x = Math.round((l.bbox[0] + 2) * 2), y = Math.round((l.bbox[1] + 1) * 2);
      const k = (y * r.width + x) * 3;
      expect(Math.abs(r.data[k + 2] - 0xc0)).toBeLessThan(10);
    }
    e.destroy();
  });
});

describe("之前補過的字（存檔重開後）", () => {
  it("補字寫進去的替代字型成了「原字型」：仍說出哪幾個字是之前補的", () => {
    const src = pdf("NotoSansTC-Bold.ttf", [{ text: "季度營運報告", x: 72, y: 700, size: 20 }]);
    const fb = () => { const e = new PdfEditorEngine(); e.addFallbackFont("Noto Sans SC", font("NotoSansSC-Bold.ttf"), [], { kind: "sans", weight: 700, region: "SC" }); return e; };
    const e = fb();
    e.open(src);
    const l = e.getLines(0)[0];
    const used = e.applyLineEdit(0, l.id, { text: "第三季度營運報告", bbox: l.bbox });
    expect(used.source).toBe("fallback");
    const saved = e.save();
    e.destroy();
    // 重開（瀏覽器每次套用後都是重新讀頁面；存檔再開最接近）
    const e2 = fb();
    e2.open(saved);
    const again = e2.getLines(0).find(x => x.text.includes("營運"))!;
    const plan = e2.planLineEdit(0, again.id, again.text);
    expect(plan.exact).toBe(true);
    expect(plan.kept?.chars).toBe("第三");
    expect(plan.kept?.name).toMatch(/Noto ?Sans ?SC/);
    e2.destroy();
  });
});

describe("選錯語言的 OCR 不亂轉向", () => {
  it("轉個方向只剩一兩個字（信心反而比較高）：不轉，信心照正著的算（介面才會留著語言選單）", async () => {
    const { PaddleOcr } = await import("../src/core/paddle-ocr");
    const line = (text: string, score: number) => ({ text, score, box: [0, 0, 40 * [...text].length, 30] as [number, number, number, number] });
    // 韓文收據用中文模型：正著 14 個字 0.67；轉 270° 只剩「3,€」0.84
    const byTurn: Record<number, ReturnType<typeof line>[]> = {
      0: [line("人 3H", 0.7), line("R17H", 0.62), line("2", 0.66), line("堂", 0.7), line("10.9", 0.68)],
      180: [line("HCT", 0.6), line("H∠E", 0.6), line("C一", 0.6)],
      90: [line("品", 0.68), line("T", 0.67)],
      270: [line("3,€", 0.84)],
    };
    let n = 0;
    const order = [0, 180, 90, 270];
    const fake = Object.create(PaddleOcr.prototype);
    fake.recognizeStraight = async () => byTurn[order[n++]];
    const img = { data: new Uint8Array(4 * 4 * 3), width: 4, height: 4, channels: 3 as const };
    const r = await fake.recognizePage(img);
    expect(r.turn).toBe(0);
    expect(r.quality).toBeLessThan(0.8);
  });
});
