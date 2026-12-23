// 2026-12-10 第三輪外部測試報告的回歸測試：中文字型寫拉丁文字時的撇號、右邊空著的行加長
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { tessLines, tessText } from "../src/core/tess-lines";
import { addPageNumbers } from "../src/core/process";

const FONTS = path.join(__dirname, "../public/fonts");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));

/** 一行字（子集字型），像 LibreOffice 匯出的檔：x0、字級可調 */
function oneLine(fontFile: string, text: string, x0 = 56.8, size = 16): Uint8Array {
  const f = new mupdf.Font("F", font(fontFile));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = [...text].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, `BT /F1 ${size} Tf ${x0} 700 Td <${hex}> Tj ET`));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}
/** 每個字的左右位置 */
function charBoxes(bytes: Uint8Array): { ch: string; x0: number; x1: number }[] {
  const out: { ch: string; x0: number; x1: number }[] = [];
  mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("").walk({
    onChar(ch, _o, _f, _s, q) { out.push({ ch, x0: q[0], x1: q[2] }); },
  });
  return out;
}

describe("中文字型寫的法文：撇號不會像多了一個空格", () => {
  it("思源黑體（全形的 ’）補 l’hôtel：’ 和 h 之間沒有大空隙，文字照樣是 l’hôtel", () => {
    const e = new PdfEditorEngine();
    e.open(oneLine("NotoSansTC-Regular.ttf", "Où est le café? Le garçon"));
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const l = e.getLines(0)[0];
    const text = l.text.replace(/le\s+café/u, "l’hôtel");
    e.applyLineEdit(0, l.id, { text, bbox: [l.bbox[0], l.bbox[1], l.bbox[2] + 60, l.bbox[3]] });
    const out = e.save();
    const cs = charBoxes(out);
    const k = cs.findIndex(c => c.ch === "’");
    expect(k).toBeGreaterThan(0);
    // 原本全形 ’ 佔 1 em（16 pt）：收緊後 ’ 到 h 的距離不到 0.3 em
    expect(cs[k + 1].x0 - cs[k - 1].x1).toBeLessThan(16 * 0.3);
    const after = new PdfEditorEngine(); after.open(out);
    expect(after.getLines(0)[0].text).toContain("l’hôtel");
  });

  it("中文之間的全形引號不動（「他說’好’」這種仍是全形寬）", () => {
    const e = new PdfEditorEngine();
    e.open(oneLine("NotoSansTC-Regular.ttf", "今天天氣很好"));
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const l = e.getLines(0)[0];
    e.applyLineEdit(0, l.id, { text: "今天‘天氣’很好", bbox: [l.bbox[0], l.bbox[1], l.bbox[2] + 60, l.bbox[3]] });
    const cs = charBoxes(e.save());
    const k = cs.findIndex(c => c.ch === "’");
    expect(cs[k + 1].x0 - cs[k - 1].x1).toBeGreaterThan(16 * 0.8);
  });
});

describe("右邊空著的一行加長：照「最多能寫到哪裡」的說法，縮小字級後就放得下", () => {
  const TEXT = "今天天氣晴朗，我們一起去公園散步，順便買咖啡和點心，下午再去河邊騎腳踏車，晚上一起吃晚餐看電影。";
  it("太長時說明最多到哪裡；照建議縮小字級後套用成功，不會再拿原本的範圍擋", () => {
    const e = new PdfEditorEngine();
    e.open(oneLine("NotoSansTC-Regular.ttf", "今天天氣晴朗，我們一起去公園散步。"));
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const l = e.getLines(0)[0];
    let detail: Record<string, number> = {};
    try { e.applyLineEdit(0, l.id, { text: TEXT, bbox: l.bbox }); }
    catch (err) { detail = (err as { detail: Record<string, number> }).detail; }
    expect(detail.width).toBeGreaterThan(detail.available);
    // 右邊留整頁左邊距的一半：595.3 − 28.4 − 56.8 ≈ 510 pt
    expect(detail.available).toBeGreaterThan(500);
    expect(detail.available).toBeLessThan(515);
    const fit = Math.floor((16 * detail.available) / detail.width * 10) / 10;
    e.applyLineEdit(0, l.id, { text: TEXT, bbox: l.bbox, size: fit });
    const after = new PdfEditorEngine(); after.open(e.save());
    expect(after.getLines(0)[0].text).toBe(TEXT);
    // 沒有寫到頁面邊緣
    expect(Math.max(...charBoxes(e.save()).map(c => c.x1))).toBeLessThan(595.3 - 20);
  });
});

describe("韓文 OCR：照圖上真正的空白把 Tesseract 拆開的詞接回去", () => {
  // 合成的一行：字高 27 像素、每個音節寬 24；同一個詞裡空 4 像素，詞與詞之間空 10 像素
  // Tesseract 的框：單一音節的左緣往右偏 3 像素、右緣常往右延伸蓋住後面的字（實測就是這樣）
  const H = 27, Y0 = 10;
  function scene(words: string[], gaps: number[]) {
    const img = { width: 900, height: 50, gray: new Uint8Array(900 * 50).fill(255) };
    const out: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[] = [];
    let x = 5;
    words.forEach((wd, k) => {
      const x0 = x;
      [...wd].forEach((_ch, j) => {
        if (j) x += 4;
        for (let y = Y0; y < Y0 + H; y++) for (let i = x; i < x + 24; i++) img.gray[y * img.width + i] = 0;
        x += 24;
      });
      const single = [...wd].length === 1;
      out.push({ text: wd, bbox: { x0: x0 + (single ? 3 : 0), y0: Y0, x1: single ? x + 40 : x, y1: Y0 + H } });
      x += gaps[k] ?? 0;
    });
    return { img, words: out };
  }
  const line = (words: ReturnType<typeof scene>["words"]) => ({ blocks: [{ paragraphs: [{ lines: [
    { text: words.map(w => w.text).join(" "), confidence: 90, bbox: { x0: 0, y0: Y0, x1: 900, y1: Y0 + H }, words },
  ] }] }] });

  it("오 늘 은 날 씨 가 좋습니다 / 시 작 합니다 → 照圖上的空白接回去；兩邊都是多音節的詞不動", () => {
    // 오늘은␣날씨가␣좋습니다␣시작합니다␣광학␣문자（광학|문자 的空白只有 8：兩邊都是多音節，照 Tesseract 分）
    const { img, words } = scene(["오", "늘", "은", "날", "씨", "가", "좋습니다", "시", "작", "합니다", "광학", "문자"],
      [4, 4, 10, 4, 4, 10, 10, 4, 4, 10, 8]);
    expect(tessLines(line(words), img).map(l => l.text)).toEqual(["오늘은 날씨가 좋습니다 시작합니다 광학 문자"]);
    // 文字檔用同一套整理
    expect(tessText(line(words), img)).toBe("오늘은 날씨가 좋습니다 시작합니다 광학 문자");
  });

  it("數字和韓文：3시에 接起來、오후 3 之間的空白留著", () => {
    const { img, words } = scene(["오후", "3", "시", "에"], [10, 4, 4]);
    expect(tessLines(line(words), img)[0].text).toBe("오후 3시에");
  });

  it("文字檔：段落之間空一行，中文字之間不留空白", () => {
    const w = (text: string, x0: number) => ({ text, bbox: { x0, y0: 0, x1: x0 + 20, y1: 20 } });
    const data = { blocks: [{ paragraphs: [
      { lines: [{ text: "台北 市", confidence: 90, bbox: { x0: 0, y0: 0, x1: 100, y1: 20 }, words: [w("台北", 0), w("市", 25)] }] },
      { lines: [{ text: "Hello World", confidence: 90, bbox: { x0: 0, y0: 30, x1: 100, y1: 50 }, words: [w("Hello", 0), w("World", 30)] }] },
    ] }] };
    expect(tessText(data)).toBe("台北市\n\nHello World");
  });
});

describe("頁碼：中日韓的寫法（「第 1 頁，共 2 頁」）", () => {
  function blank(n: number): Uint8Array {
    const doc = new mupdf.PDFDocument();
    for (let i = 0; i < n; i++) doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.newDictionary(), ""));
    return doc.saveToBuffer("").asUint8Array().slice();
  }
  it("用給的字型寫、只嵌入用到的字；文字抽得出來", () => {
    const out = addPageNumbers(blank(2), { format: "第 {n} 頁，共 {total} 頁", position: "bottom-center", size: 11, margin: 28, start: 1, font: font("NotoSansTC-Regular.ttf") });
    const doc = mupdf.Document.openDocument(out, "application/pdf");
    expect(doc.loadPage(0).toStructuredText("").asText()).toContain("第 1 頁，共 2 頁");
    expect(doc.loadPage(1).toStructuredText("").asText()).toContain("第 2 頁，共 2 頁");
    // 完整的思源黑體 7 MB：子集只有幾 KB
    expect(out.length).toBeLessThan(60_000);
  });
  it("拉丁字母的格式照舊用 Helvetica（給了字型也不用）", () => {
    const out = addPageNumbers(blank(1), { format: "Page {n} of {total}", position: "bottom-center", size: 11, margin: 28, start: 1, font: font("NotoSansTC-Regular.ttf") });
    const doc = mupdf.Document.openDocument(out, "application/pdf") as mupdf.PDFDocument;
    expect(doc.loadPage(0).toStructuredText("").asText()).toContain("Page 1 of 1");
    expect(out.length).toBeLessThan(5_000);
  });
});
