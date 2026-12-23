// 2026-12-11 第四輪外部測試報告的回歸測試：LibreOffice 匯出的段落（行距 2.17 倍、Type1 字型）、斜著畫的仿斜體
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";

const FONTS = path.join(__dirname, "../public/fonts");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));

/** 一頁字：每段是 [x, y, 字, 斜度]（斜度 0 是正體；0.34 像 LibreOffice 對沒有斜體的字型畫的仿斜體） */
function page(items: [number, number, string, number?][], size = 12): Uint8Array {
  const f = new mupdf.Font("F", font("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = items.map(([x, y, s, sk]) => `BT /F1 ${size} Tf 1 0 ${sk ?? 0} 1 ${x} ${841.9 - y} Tm <${hex(s)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}
/** 每個字的位置與傾斜（字框頂邊比底邊往右多少 ÷ 字框高） */
function chars(bytes: Uint8Array): { ch: string; x: number; y: number; lean: number }[] {
  const out: { ch: string; x: number; y: number; lean: number }[] = [];
  mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("").walk({
    onChar(ch, o, _f, _s, q) { out.push({ ch, x: o[0], y: o[1], lean: (q[0] - q[4]) / (q[5] - q[1]) }); },
  });
  return out;
}
// NFC：MuPDF 產生測試檔時會把部分字（行、句…）記成相容字（U+FA08、U+F906），正規化後才比得對
const pageText = (bytes: Uint8Array) => mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("").asText().normalize("NFC");

describe("LibreOffice 的段落：行距 2.17 倍字級也是同一段，加長時下方往下推", () => {
  // 12 pt 字、行距 26.1 pt（思源黑體本身行高 1.45 em，單行間距就這麼大）；每行排滿 36 個字到右邊界
  const LINE = "今天天氣晴朗我們一起去公園散步順便買咖啡和點心下午再去河邊騎腳踏車晚上一起";
  const rows: [number, number, string][] = [0, 1, 2].map(k => [56.7, 130 + 26.1 * k, LINE.slice(k, k + 36)]);
  const below: [number, number, string] = [56.7, 230, "下方的文字"];

  it("三行認成一個段落；加長後多出一行，下方那行往下推一個行距、內容不變", () => {
    const e = new PdfEditorEngine();
    e.open(page([...rows, below]));
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const b = e.getBlocks(0).find(x => x.para);
    expect(b?.lineIds.length).toBe(3);
    e.applyBlockEdit(0, b!.id, { text: b!.text.replace("散步", "散步散步散步散步散步散步"), pushDown: true });
    const out = e.save();
    const moved = chars(out).find(c => c.ch === "下" && c.x < 60 && c.y > 230);
    expect(moved!.y).toBeCloseTo(230 + 26.1, 0);
    expect(pageText(out)).toContain("下方的文字");
  });
});

describe("Type1／CFF 子集（沒有 cmap）：字在不在以 ToUnicode 與 /Widths 為準", () => {
  it("MuPDF 依 Unicode 找到的字形編號是空字形時，ToUnicode 有對應、/Widths 有寬度就當成有這個字", () => {
    const e = new PdfEditorEngine() as unknown as {
      hasInk: () => boolean;
      subsetHas: (c: unknown, ch: string) => boolean;
    };
    e.hasInk = () => false; // 「d」→ 字形 100，剛好是空字形（LibreOffice 匯出的思源黑體）
    const fakeFont = { encodeCharacter: () => 100 };
    const info = { type0: false, toUnicode: new Map([["d", "07"]]), widths: new Map([[7, 620]]), tuFromPdf: true };
    expect(e.subsetHas({ info: { ...info, noCmap: true }, font: fakeFont }, "d")).toBe(true);
    // TrueType 子集有自己的 cmap：空字形就是真的沒有這個字
    expect(e.subsetHas({ info, font: fakeFont }, "d")).toBe(false);
  });
});

describe("斜著畫的仿斜體：和後面的字同一行，改字後照樣斜著寫", () => {
  // 「一般 」正體，接著「斜體字」仿斜體，再接正體「後面」：斜體字框頂邊凸出到「後面」的起點之後
  const items: [number, number, string, number?][] = [[56.7, 300, "一般"], [84, 300, "斜體字", 0.34], [120.5, 300, "後面"]];

  it("三段合成一行；改「後面」時斜體字照樣斜著寫、一個字都沒少", () => {
    const e = new PdfEditorEngine();
    e.open(page(items));
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const lines = e.getLines(0);
    expect(lines.length).toBe(1);
    expect(lines[0].text.replace(/\s/g, "")).toBe("一般斜體字後面");
    e.applyLineEdit(0, lines[0].id, { text: lines[0].text.replace("後面", "後面的字") });
    const out = e.save();
    const cs = chars(out);
    expect(cs.map(c => c.ch).join("").replace(/\s/g, "")).toBe("一般斜體字後面的字");
    // 依順序：一 般 斜 體 字 後 面 的 字（前 2 個正體、3 個斜體、後 4 個正體）
    const ink = cs.filter(c => c.ch.trim());
    ink.forEach((c, k) => {
      if (k >= 2 && k < 5) expect(c.lean, c.ch).toBeGreaterThan(0.25);
      else expect(Math.abs(c.lean), c.ch).toBeLessThan(0.02);
    });
  });
});

describe("頁面最底下的一行加長成好幾行：擋下來，不會把字畫到頁面外", () => {
  it("下方沒有東西可推、新的行會超出頁面底部：push-overflow，文件不變", () => {
    const e = new PdfEditorEngine();
    e.open(page([[56.7, 800, "最後一句"]]));
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const l = e.getLines(0)[0];
    const text = Array.from({ length: 6 }, () => "最後一句").join("\n");
    expect(() => e.applyLineEdit(0, l.id, { text, pushDown: true })).toThrow(expect.objectContaining({ code: "push-overflow" }));
    expect(pageText(e.save())).toContain("最後一句");
  });
});
