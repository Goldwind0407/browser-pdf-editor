import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, type Rect } from "../src/core/engine";

// fixtures/scan.pdf（tests/make_scan.py）：200 dpi 的 JPEG 掃描（偏黃紙張＋雜點），只有圖、沒有文字層。
// scan.json：每一行的正確答案（墨跡外框、字級、基線、起點、黑體／明體／楷書、粗體）。
// scan_ocr.pdf：同一張圖再加上看不見的文字層（GlyphLessFont），模擬已經 OCR 過的檔案。
const FIX = path.join(__dirname, "fixtures");
interface Truth { text: string; ink: Rect; size: number; kind: "sans" | "serif" | "kai"; bold: boolean; baseline: number; x: number; spacing: number; rule: boolean }
const truth: Truth[] = JSON.parse(fs.readFileSync(path.join(FIX, "scan.json"), "utf8"));
const inks = truth.map(t => t.ink);
const line = (start: string) => truth.find(t => t.text.startsWith(start))!;
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", f)));
function open(file = "scan.pdf") {
  const e = new PdfEditorEngine();
  e.open(new Uint8Array(fs.readFileSync(path.join(FIX, file))));
  e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400 });
  e.addFallbackFont("Noto Sans TC Bold", font("NotoSansTC-Bold.ttf"), [], { kind: "sans", weight: 700 });
  e.addFallbackFont("Noto Serif TC", font("NotoSerifTC-Regular.ttf"), [], { kind: "serif", weight: 400 });
  e.addFallbackFont("TW-Kai", font("TWKai-Regular.ttf"), [], { kind: "kai", weight: 400 });
  return e;
}
/** 頁面某一塊的灰階像素（3 倍） */
function gray(e: PdfEditorEngine | Uint8Array, r: Rect, k = 3) {
  const doc = e instanceof Uint8Array ? mupdf.Document.openDocument(e, "application/pdf") : null;
  const bytes = doc ? null : (e as PdfEditorEngine).save();
  const d = doc ?? mupdf.Document.openDocument(bytes!, "application/pdf");
  const pix = d.loadPage(0).toPixmap(mupdf.Matrix.scale(k, k), mupdf.ColorSpace.DeviceGray, false);
  const w = pix.getWidth(), px = pix.getPixels(), stride = pix.getStride();
  const out: number[][] = [];
  for (let y = Math.round(r[1] * k); y < Math.round(r[3] * k); y++) {
    const row: number[] = [];
    for (let x = Math.round(r[0] * k); x < Math.min(w, Math.round(r[2] * k)); x++) row.push(px[y * stride + x]);
    out.push(row);
  }
  pix.destroy(); d.destroy();
  return out;
}
const darkCount = (g: number[][], t = 140) => g.flat().filter(v => v < t).length;
const textOf = (bytes: Uint8Array) => {
  const d = mupdf.Document.openDocument(bytes, "application/pdf");
  try { return d.loadPage(0).toStructuredText("").asText(); } finally { d.destroy(); }
};

describe("量掃描字的樣子", () => {
  it("墨跡範圍、字級、基線、起點、字距都接近原本", () => {
    const e = open();
    for (const t of truth) {
      const look = e.scanLook(0, t.ink, inks);
      for (let k = 0; k < 4; k++) expect(Math.abs(look.inkBox[k] - t.ink[k]), `${t.text} ink ${k}`).toBeLessThan(0.7);
      const p = e.planScan(0, { look, orig: t.text, text: t.text, kind: t.kind === "kai" ? "kai" : undefined });
      expect(Math.abs(p.size / t.size - 1), `${t.text} size ${p.size}`).toBeLessThan(0.07);
      expect(Math.abs(p.baseline - t.baseline), `${t.text} baseline ${p.baseline}`).toBeLessThan(1.2);
      expect(Math.abs(p.x - t.x), `${t.text} x ${p.x}`).toBeLessThan(0.6);
      // 字是深灰色（不是取到紙色）
      expect(Math.max(...look.ink), t.text).toBeLessThan(0.32);
      expect(Math.min(...look.paper), t.text).toBeGreaterThan(0.8);
    }
  });

  it("黑體／明體、粗體依筆畫判斷；英數字用內建的 Helvetica／Times，中文用對應風格的備援字型", () => {
    const e = open();
    for (const t of truth.filter(x => x.kind !== "kai")) {
      const look = e.scanLook(0, t.ink, inks);
      expect(look.kind, t.text).toBe(t.kind);
      const p = e.planScan(0, { look, orig: t.text, text: t.text });
      expect(p.bold, t.text).toBe(t.bold);
    }
    const plan = (s: string) => { const t = line(s); return e.planScan(0, { look: e.scanLook(0, t.ink, inks), orig: t.text, text: t.text }); };
    expect(plan("一、申請人").fallbackName).toBe("Noto Sans TC Bold");
    expect(plan("本公司").fallbackName).toBe("Noto Serif TC");
    expect(plan("Invoice").fallbackName).toBe("Helvetica");
    expect(plan("The quick").fallbackName).toBe("Times-Roman");
  });

  it("字距拉開的字：用字距把寬度撐回原本的樣子", () => {
    const e = open();
    const t = line("核准日期");
    const p = e.planScan(0, { look: e.scanLook(0, t.ink, inks), orig: t.text, text: "審核日期" });
    expect(p.tc!).toBeGreaterThan(t.spacing * 0.8);
    expect(p.tc!).toBeLessThan(t.spacing * 1.2);
  });

  it("備援字型沒有的字：不能寫，回報缺哪些字", () => {
    const e = new PdfEditorEngine();
    e.open(new Uint8Array(fs.readFileSync(path.join(FIX, "scan.pdf"))));
    const t = line("本公司");
    const p = e.planScan(0, { look: e.scanLook(0, t.ink, inks), orig: t.text, text: "換貨" });
    expect(p.source).toBeNull();
    expect(p.missing.join("")).toBe("換貨");
  });
});

describe("擦字、寫字", () => {
  it("改一行：舊字擦乾淨、新字寫上去；底線、表格框線留著；鄰行一個像素都不動", () => {
    const e = open();
    const before = new Uint8Array(fs.readFileSync(path.join(FIX, "scan.pdf")));
    const name = line("申請人姓名"), qty = line("120 件"), unit = line("數量");
    for (const t of [name, qty, unit]) e.applyScan(0, { look: e.scanLook(0, t.ink, inks), orig: t.text, text: "" });
    const out = e.save();
    // 文字的範圍（底線上方）沒有字了
    expect(darkCount(gray(out, [name.ink[0], name.ink[1], name.ink[2], 131.8]))).toBe(0);
    expect(darkCount(gray(out, [qty.ink[0], qty.ink[1], qty.ink[2], qty.ink[3]]))).toBe(0);
    // 底線（y = 133，x 144–260）、表格直線（x = 180）、外框還在
    const under = gray(out, [150, 132.4, 255, 133.6]);
    expect(under.some(row => row.filter(v => v < 140).length > row.length * 0.9)).toBe(true);
    const vline = gray(out, [179.4, 258, 180.6, 278]);
    expect(vline.every(row => row.some(v => v < 140))).toBe(true);
    for (const r of [[100, 254.4, 170, 255.6], [100, 279.4, 170, 280.6]] as Rect[]) {
      expect(gray(out, r).some(row => row.filter(v => v < 140).length > row.length * 0.9), String(r)).toBe(true);
    }
    // 其他行完全沒變
    for (const t of truth.filter(x => ![name, qty, unit].includes(x))) {
      expect(gray(out, t.ink), t.text).toEqual(gray(before, t.ink));
    }
  });

  it("寫上的新字是真的文字（可搜尋、複製），存檔重開後還在", () => {
    const e = open();
    const t = line("Invoice");
    e.applyScan(0, { look: e.scanLook(0, t.ink, inks), orig: t.text, text: "Invoice number 2026-342" });
    const t2 = line("本公司");
    e.applyScan(0, { look: e.scanLook(0, t2.ink, inks), orig: t2.text, text: "本公司同意依照合約條款辦理換貨事宜。" });
    const out = e.save();
    const text = textOf(out);
    expect(text).toContain("Invoice number 2026-342");
    expect(text).toContain("辦理換貨事宜");
    // 新字落在原本那一行的位置（墨跡上下緣差不到 1pt）
    const reopened = new PdfEditorEngine();
    reopened.open(out);
    const sp = reopened.getLines(0).find(l => l.text.includes("2026-342"))!;
    expect(Math.abs(sp.origin[1] - t.baseline)).toBeLessThan(1.2);
    expect(Math.abs(sp.origin[0] - t.x)).toBeLessThan(0.8);
  });

  it("同一行再改一次：換掉上一次的內容（不疊上去）；上一步、下一步", () => {
    const e = open();
    const t = line("120 件");
    const look = e.scanLook(0, t.ink, inks);
    const first = e.applyScan(0, { look, orig: t.text, text: "85 件" });
    expect(e.scanEdits(0).map(s => s.text)).toEqual(["85 件"]);
    e.applyScan(0, { look, orig: t.text, text: "90 件" }, first.oid);
    expect(e.scanEdits(0).map(s => s.text)).toEqual(["90 件"]);
    expect(textOf(e.save())).toContain("90 件");
    expect(textOf(e.save())).not.toContain("85");
    // 掃描改字不出現在可拖動的物件清單（拖走會露出底下的原字）
    expect(e.listObjects(0)).toEqual([]);
    e.undo();
    expect(e.scanEdits(0).map(s => s.text)).toEqual(["85 件"]);
    e.undo();
    expect(e.scanEdits(0)).toEqual([]);
    e.redo(); e.redo();
    expect(e.scanEdits(0).map(s => s.text)).toEqual(["90 件"]);
  });

  it("已經 OCR 過的檔案：這一行看不見的文字層一起換成新字（搜尋到的是新內容），其他行的文字層留著", () => {
    const e = open("scan_ocr.pdf");
    expect(e.getSpans(0).map(s => s.baseFont)).toContain("GlyphLessFont");
    const t = line("Invoice");
    e.applyScan(0, { look: e.scanLook(0, t.ink, inks), orig: t.text, text: "Invoice number 2026-342" });
    const text = textOf(e.save());
    expect(text).toContain("2026-342");
    expect(text).not.toContain("2024-117");
    expect(text).toContain("The quick brown fox");
  });
});
