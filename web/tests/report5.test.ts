// 2026-12-13 兩份外部測試報告（第三階段）的回歸測試：被標成 Symbolic 的字型寫的純數字不是符號
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fill, listFields } from "../src/core/forms";

const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", f)));
type Inner = { loadSpans(i: number): { spans: { id: number; text: string; symbol?: true }[] } };

/** 一頁字，字型的 FontDescriptor 標成 Symbolic（Flags 4），像部分 Word／LibreOffice 匯出的表格 */
function symbolicPage(items: [number, number, string][]): Uint8Array {
  const f = new mupdf.Font("F", font("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const desc = ref.get("DescendantFonts").get(0).get("FontDescriptor");
  desc.put("Flags", 4);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = items.map(([x, y, s]) => `BT /F1 12 Tf ${x} ${841.9 - y} Td <${hex(s)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

describe("被標成 Symbolic 的字型寫數字：不是符號字型（M2）", () => {
  it("同一頁有中文：數字格不標成符號，改數字用原字型", () => {
    const e = new PdfEditorEngine();
    e.open(symbolicPage([[60, 100, "比例"], [200, 100, "81.0%"], [300, 100, "624"]]));
    const spans = (e as unknown as Inner).loadSpans(0).spans;
    expect(spans.filter(s => s.symbol)).toEqual([]);
    const pct = spans.find(s => s.text === "81.0%")!;
    expect(e.planEdit(0, pct.id, "80.1%")).toMatchObject({ exact: true, source: "original", missing: [] });
  });

  it("整頁只有數字：兩位以上的數字也不標成符號", () => {
    const e = new PdfEditorEngine();
    e.open(symbolicPage([[200, 100, "81.0%"], [300, 100, "1,248"], [400, 100, "2026/12/13"]]));
    expect((e as unknown as Inner).loadSpans(0).spans.filter(s => s.symbol)).toEqual([]);
  });

  it("單一個字母（符號字型畫的根號、選項框常這樣）仍然標成符號", () => {
    const e = new PdfEditorEngine();
    e.open(symbolicPage([[200, 100, "a"]]));
    expect((e as unknown as Inner).loadSpans(0).spans.filter(s => s.symbol).map(s => s.text)).toEqual(["a"]);
  });
});

/** 第 k 條色帶的顏色（每 2 pt 一條，120 pt 一個循環，變化明顯） */
const band = (k: number) => [0.10 + (k % 60) * 0.008, 0.08 + (k % 60) * 0.004, 0.25 + (k % 60) * 0.008];
/** 深色漸層背景（每 2 pt 一條顏色略不同的色帶），Form XObject 裡先畫往右下偏 3 pt 的黑色陰影、再畫白字（Canva 標題） */
function shadowPoster(): Uint8Array {
  const f = new mupdf.Font("F", font("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const fres = doc.newDictionary(); const ffonts = doc.newDictionary(); ffonts.put("F1", ref); fres.put("Font", ffonts);
  const text = (x: number, y: number, c: string) => `BT /F1 48 Tf ${c} rg 1 0 0 1 ${x} ${y} Tm <${hex("Big Savings")}> Tj ET`;
  const form = doc.addStream(`${text(63, 697, "0 0 0")}\n${text(60, 700, "1 1 1")}`, {});
  form.put("Type", doc.newName("XObject")); form.put("Subtype", doc.newName("Form"));
  const bb = doc.newArray(); for (const v of [0, 0, 595.3, 841.9]) bb.push(v);
  form.put("BBox", bb);
  form.put("Resources", fres);
  const bands = Array.from({ length: 421 }, (_, k) => `${band(k).map(v => v.toFixed(4)).join(" ")} rg 0 ${k * 2} 595.3 2 re f`).join("\n");
  const res = doc.newDictionary(); const xo = doc.newDictionary(); xo.put("X1", form); res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, `${bands}\n/X1 Do`));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}
/** MuPDF 產生測試檔時空白會記成別的空白字元（U+00A0 之類），比對前統一 */
const norm = (t: string) => t.replace(/\s/gu, " ");
const pixel = (bytes: Uint8Array, x: number, y: number) => {
  const pix = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const p = Math.round(y) * pix.getStride() + Math.round(x) * pix.getNumberOfComponents();
  const px = pix.getPixels();
  return [px[p], px[p + 1], px[p + 2]];
};

describe("Canva 白字加陰影、漸層背景（B1）", () => {
  type ShadowSpan = { id: number; text: string; color: number[]; bbox: [number, number, number, number]; shadow?: { dx: number; dy: number; color: number[] } };
  it("陰影不列成另一個區塊，記在白字上；底色取到深色背景，不是白字本身", () => {
    const e = new PdfEditorEngine();
    e.open(shadowPoster());
    const all = (e as unknown as { loadSpans(i: number): { spans: ShadowSpan[] } }).loadSpans(0).spans;
    const spans = all.filter(s => norm(s.text) === "Big Savings");
    expect(spans).toHaveLength(1);
    expect(spans[0].color).toEqual([1, 1, 1]);
    expect(spans[0].shadow).toMatchObject({ dx: 3, dy: 3, color: [0, 0, 0] });
    expect(e.getLines(0).filter(l => norm(l.text) === "Big Savings")).toHaveLength(1);
    const bg = e.detectBackground(0, spans[0].bbox);
    expect(bg[0]).toBeLessThan(0.5); // 不是白字的白色
    expect(bg[1]).toBeLessThan(0.5);
  });

  it("改字：陰影跟著重寫；漸層上不補實心底色（背景原樣露出來）", () => {
    const src = shadowPoster();
    const e = new PdfEditorEngine();
    e.open(src);
    const line = e.getLines(0).find(l => norm(l.text) === "Big Savings")!;
    const s = (e as unknown as { loadSpans(i: number): { spans: ShadowSpan[] } }).loadSpans(0).spans[line.spanIds[0]];
    e.applyLineEdit(0, line.id, { text: "Big Sav", bg: e.detectBackground(0, s.bbox) });
    const out = e.save();
    const chars: { c: string; color: number[]; x: number }[] = [];
    mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toStructuredText("").walk({ onChar(c, o, _f, _s, _q, color) { if (c === "B") chars.push({ c, color: [...color], x: o[0] }); } });
    expect(chars.map(o => o.color)).toEqual([[0, 0, 0], [1, 1, 1]]); // 先陰影、後白字
    expect(chars[0].x - chars[1].x).toBeCloseTo(3, 1);
    // 字框裡沒有字的地方（左上角、右下角，不同色帶）：還是原本那一條色帶的顏色（沒有補一塊實心底色）
    for (const [x, y] of [[s.bbox[0] + 1, s.bbox[1] + 1], [s.bbox[2] - 2, s.bbox[3] - 1]]) {
      const k = Math.floor((841.9 - y) / 2);
      const want = band(k).map(v => v * 255);
      pixel(out, x, y).forEach((v, c) => expect(Math.abs(v - want[c])).toBeLessThanOrEqual(3));
    }
  });
});

describe("表單的清單（listbox）（B6）", () => {
  /** 一頁、一個可複選的清單欄位（直接寫物件：Widget＋AcroForm） */
  function listboxPdf(multi: boolean): Uint8Array {
    const doc = new mupdf.PDFDocument();
    doc.insertPage(-1, doc.addPage([0, 0, 300, 300], 0, doc.newDictionary(), ""));
    const page = doc.findPage(0);
    const w = doc.newDictionary();
    w.put("Type", doc.newName("Annot")); w.put("Subtype", doc.newName("Widget")); w.put("FT", doc.newName("Ch"));
    w.put("T", doc.newString("topics"));
    const opt = doc.newArray(); for (const o of ["AI", "Chips", "Travel", "Fintech"]) opt.push(doc.newString(o));
    w.put("Opt", opt);
    w.put("Ff", multi ? 2097152 : 0);
    const rect = doc.newArray(); for (const v of [50, 150, 200, 230]) rect.push(v);
    w.put("Rect", rect); w.put("P", page); w.put("F", 4);
    w.put("DA", doc.newString("/Helv 10 Tf 0 g"));
    const ref = doc.addObject(w);
    const annots = doc.newArray(); annots.push(ref); page.put("Annots", annots);
    const form = doc.newDictionary(); const fields = doc.newArray(); fields.push(ref); form.put("Fields", fields);
    const dr = doc.newDictionary(); const fonts = doc.newDictionary();
    const helv = doc.newDictionary(); helv.put("Type", doc.newName("Font")); helv.put("Subtype", doc.newName("Type1")); helv.put("BaseFont", doc.newName("Helvetica"));
    fonts.put("Helv", doc.addObject(helv)); dr.put("Font", fonts); form.put("DR", dr);
    doc.getTrailer().get("Root").put("AcroForm", doc.addObject(form));
    return doc.saveToBuffer("").asUint8Array().slice();
  }

  it("認得是清單、可不可以複選；複選的值寫成陣列", () => {
    const [f] = listFields(listboxPdf(true));
    expect(f).toMatchObject({ type: "choice", list: true, multi: true, options: ["AI", "Chips", "Travel", "Fintech"], values: [] });
    const out = fill(listboxPdf(true), { values: { [f.id]: ["AI", "Travel"] } });
    const [g] = listFields(out);
    expect(g.values).toEqual(["AI", "Travel"]);
  });

  it("只能單選的清單：選一個照舊寫成文字", () => {
    const [f] = listFields(listboxPdf(false));
    expect(f.list).toBe(true);
    expect(f.multi).toBeUndefined();
    const [g] = listFields(fill(listboxPdf(false), { values: { [f.id]: "Chips" } }));
    expect(g.value).toBe("Chips");
  });
});

describe("同一頁有日文、韓文時，中文行補字跟這一行的字型走（M7）", () => {
  /** 繁中黑體寫的中文行，加一行日文（整頁會被判成日文） */
  function mixedPage(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const tc = new mupdf.Font("NotoSansTC", font("NotoSansTC-Regular.ttf"));
    const jp = new mupdf.Font("NotoSansJP", font("NotoSansJP-Regular.ttf"));
    const res = doc.newDictionary(); const fonts = doc.newDictionary();
    fonts.put("F1", doc.addFont(tc)); fonts.put("F2", doc.addFont(jp)); res.put("Font", fonts);
    const hex = (f: mupdf.Font, s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    const body = `BT /F1 16 Tf 50 760 Td <${hex(tc, "臺北的冬天")}> Tj ET\nBT /F2 16 Tf 50 720 Td <${hex(jp, "東京の天気は晴れです")}> Tj ET`;
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, body));
    doc.subsetFonts();
    return doc.saveToBuffer("compress=yes").asUint8Array();
  }
  it("繁中字型的行打簡體字：用簡中備援字型補，不會被擋", () => {
    const e = new PdfEditorEngine();
    e.open(mixedPage());
    e.addFallbackFont("Noto Sans SC", font("NotoSansSC-Regular.ttf"), [], { region: "SC" });
    e.addFallbackFont("Noto Sans JP", font("NotoSansJP-Regular.ttf"), [], { region: "JP" });
    const line = e.getLines(0).find(l => l.text.startsWith("臺北"))!;
    // 「台」「体」日文字型也有：整頁被當成日文時會挑日文字型（字形不同）
    const p = e.planLineEdit(0, line.id, "台北的天体");
    expect(p.source).toBe("fallback");
    expect(p.fallbackName).not.toBe("Noto Sans JP");
  });
});

describe("頁碼用中文字型時，「行」抽出來是一般的字（不是 U+FA08）", () => {
  it("第 1 行", async () => {
    const { addPageNumbers } = await import("../src/core/process");
    const doc = new mupdf.PDFDocument();
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.newDictionary(), ""));
    const out = addPageNumbers(doc.saveToBuffer("").asUint8Array(), { format: "第 {n} 行", font: font("NotoSansTC-Regular.ttf"), position: "bottom-center", size: 12, margin: 30, start: 1 });
    const text = mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toStructuredText("").asText();
    expect(text).toContain("第 1 行");
    expect(text).not.toContain("\uFA08");
  });
});

describe("表單：單選按鈕的選項名稱、日期欄格式（B14）", () => {
  /** 三個單選按鈕（每個的「開」狀態都叫 None，右邊有說明文字）＋一個「Date (YYYY-MM-DD)」文字欄 */
  function radioPdf(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const helvRef = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
    const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", helvRef); res.put("Font", fonts);
    const labels = ["Very good", "Okay", "Poor"];
    const body = labels.map((l, k) => `BT /F1 10 Tf 72 ${700 - k * 20} Td (${l}) Tj ET`).join("\n");
    doc.insertPage(-1, doc.addPage([0, 0, 300, 800], 0, res, body));
    const page = doc.findPage(0);
    const annots = doc.newArray(); const fields = doc.newArray();
    const arr = (vs: number[]) => { const a = doc.newArray(); for (const v of vs) a.push(v); return a; };
    const parent = doc.newDictionary();
    parent.put("FT", doc.newName("Btn")); parent.put("T", doc.newString("satisfaction")); parent.put("Ff", 32768);
    const pref = doc.addObject(parent);
    const kids = doc.newArray();
    labels.forEach((_l, k) => {
      const w = doc.newDictionary();
      w.put("Type", doc.newName("Annot")); w.put("Subtype", doc.newName("Widget"));
      w.put("Rect", arr([56, 697 - k * 20, 68, 709 - k * 20])); w.put("P", page); w.put("F", 4); w.put("Parent", pref);
      const n = doc.newDictionary(); n.put("Off", doc.addStream("", {})); n.put("None", doc.addStream("0 g 2 2 8 8 re f", {}));
      const ap = doc.newDictionary(); ap.put("N", n); w.put("AP", ap); w.put("AS", doc.newName("Off"));
      const ref = doc.addObject(w); kids.push(ref); annots.push(ref);
    });
    parent.put("Kids", kids); fields.push(pref);
    const d = doc.newDictionary();
    d.put("Type", doc.newName("Annot")); d.put("Subtype", doc.newName("Widget")); d.put("FT", doc.newName("Tx"));
    d.put("T", doc.newString("date")); d.put("TU", doc.newString("Date (YYYY-MM-DD)"));
    d.put("Rect", arr([56, 600, 200, 620])); d.put("P", page); d.put("F", 4); d.put("DA", doc.newString("/Helv 10 Tf 0 g"));
    const dref = doc.addObject(d); annots.push(dref); fields.push(dref);
    page.put("Annots", annots);
    const form = doc.newDictionary(); form.put("Fields", fields);
    doc.getTrailer().get("Root").put("AcroForm", doc.addObject(form));
    return doc.saveToBuffer("").asUint8Array().slice();
  }
  it("每個單選按鈕用右邊的說明文字當選項名稱；日期欄看出格式", () => {
    const fs_ = listFields(radioPdf());
    expect(fs_.filter(f => f.type === "radio").map(f => f.choice)).toEqual(["Very good", "Okay", "Poor"]);
    expect(fs_.find(f => f.name === "date")?.date).toBe("yyyy-mm-dd");
  });
});
