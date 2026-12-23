import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

/**
 * 九種介面語言的文件，模擬某些產生器（Microsoft Print to PDF 一類）的輸出：
 * 字型裁成子集、名稱是 CIDFont+F1，而且每個字型都標成 Symbolic（Flags 4）。
 * 2026-12-09 使用者回報：這種檔的內文 Times New Roman 被當成符號字型，換個字順序就整段改用備援字型。
 */
const FONTS = path.join(__dirname, "../public/fonts");
type Inner = { loadSpans(i: number): { spans: { text: string; symbol?: true }[] } };

/** 每一行：文字＋字距微調（TJ 陣列裡第幾個字後面往左縮多少 1/1000 em） */
interface Line { text: string; kern?: Record<number, number> }
function makeDoc(fontFile: string, lines: Line[], size = 14): Uint8Array {
  const font = new mupdf.Font("F", fs.readFileSync(path.join(FONTS, fontFile)));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(font);
  const hex = (ch: string) => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0");
  const ops = lines.map((l, k) => {
    const parts = [...l.text].map((ch, i) => `<${hex(ch)}>${l.kern?.[i] ? ` ${l.kern[i]}` : ""}`).join(" ");
    return `BT /F1 ${size} Tf 72 ${760 - k * size * 2} Td [${parts}] TJ ET`;
  }).join("\n");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
  doc.subsetFonts();
  // 產生器的樣子：BaseFont 是 CIDFont+F1、FontDescriptor 標成 Symbolic
  const t0 = ref.resolve();
  t0.put("BaseFont", doc.newName("CIDFont+F1"));
  const desc = t0.get("DescendantFonts").get(0).resolve();
  desc.put("BaseFont", doc.newName("CIDFont+F1"));
  desc.get("FontDescriptor").resolve().put("Flags", 4);
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

/** 語言 → 字型、原文、只用原文的字重新排列的新句子 */
const CASES: { lang: string; font: string; lines: Line[]; reorder: [string, string] }[] = [
  // Va、AV、To 加上字距微調（Times New Roman 約 −0.1 em）
  { lang: "en", font: "NotoSerif-Regular.ttf", lines: [{ text: "AVATAR Tower Value Report", kern: { 0: 120, 1: 120, 2: 110, 7: 80, 13: 110 } }, { text: "System Information" }], reorder: ["System Information", "Information System ion"] },
  { lang: "es", font: "NotoSerif-Regular.ttf", lines: [{ text: "Información técnica del año" }, { text: "Señal del corazón" }], reorder: ["Información técnica del año", "año técnica del Información"] },
  { lang: "pt-BR", font: "OpenSans-Regular.ttf", lines: [{ text: "Relatório de manutenção" }, { text: "Atenção: não desligar" }], reorder: ["Relatório de manutenção", "manutenção de Relatório"] },
  { lang: "de", font: "Roboto-Regular.ttf", lines: [{ text: "Größenänderung für Übersicht" }, { text: "Straße und Weg" }], reorder: ["Größenänderung für Übersicht", "Übersicht für Größenänderung"] },
  { lang: "fr", font: "NotoSerif-Regular.ttf", lines: [{ text: "Événement à l'école déjà" }, { text: "Garçon et œuvre" }], reorder: ["Événement à l'école déjà", "déjà l'école à Événement"] },
  { lang: "zh-TW", font: "NotoSerifTC-Regular.ttf", lines: [{ text: "報價單編號 A123" }, { text: "交貨日期：十二月五日" }], reorder: ["交貨日期：十二月五日", "交貨日期：五月十二日"] },
  { lang: "zh-CN", font: "NotoSansSC-Regular.ttf", lines: [{ text: "报价单编号 A123" }, { text: "交货日期：十二月五日" }], reorder: ["交货日期：十二月五日", "交货日期：五月十二日"] },
  { lang: "ja", font: "NotoSansJP-Regular.ttf", lines: [{ text: "見積書番号 A123" }, { text: "納品日は十二月五日です" }], reorder: ["納品日は十二月五日です", "納品日は五月十二日です"] },
  { lang: "ko", font: "NotoSansKR-Regular.ttf", lines: [{ text: "견적서 번호 A123" }, { text: "납품 날짜 십이월 오일" }], reorder: ["납품 날짜 십이월 오일", "납품 날짜 오월 십이일"] },
];

describe("九種語言：被標成 Symbolic 的子集字型", () => {
  for (const c of CASES) {
    it(`${c.lang}：內文不當符號字型；同一行不會被字距微調切開；只用原有的字重排 → 完全用原字型`, () => {
      const e = new PdfEditorEngine();
      e.open(makeDoc(c.font, c.lines));
      expect((e as unknown as Inner).loadSpans(0).spans.filter(s => s.symbol).map(s => s.text)).toEqual([]);
      const lines = e.getLines(0);
      // 中日韓字型的空格字形也對應不換行空格（U+00A0），讀回來可能是它；「見」可能讀成相容漢字 U+FA0A（下面另有測試）
      const plain = (t: string) => t.replace(new RegExp(String.fromCharCode(0xa0), "g"), " ");
      expect(lines.map(l => plain(l.text).normalize("NFKC").trim())).toEqual(c.lines.map(l => l.text.normalize("NFKC")));
      const k = lines.findIndex(l => plain(l.text).includes(c.reorder[0]));
      const newText = plain(lines[k].text).replace(c.reorder[0], c.reorder[1]);
      const plan = e.planLineEdit(0, k, newText);
      expect(plan).toMatchObject({ source: "original", exact: true, missing: [] });
      // 套用後每個字都還是原字型（和改之前同一個）
      const fontsOf = (b: Uint8Array) => { const used = new Set<string>(); mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText("").walk({ onChar(ch, _o, f) { if (ch.trim()) used.add(f.getName().replace(/^[A-Z]{6}\+/, "")); } }); return [...used]; };
      const before = fontsOf(e.save());
      expect(before).toHaveLength(1);
      e.applyLineEdit(0, k, { text: newText, bbox: [lines[k].bbox[0], lines[k].bbox[1], lines[k].bbox[2] + 200, lines[k].bbox[3]] });
      expect(fontsOf(e.save())).toEqual(before);
    });
  }
});

describe("好幾套備援字型都寫得出來時，挑漢字地區對的那套（不看加入順序）", () => {
  const add = (e: PdfEditorEngine, region: "TC" | "SC" | "JP" | "KR") =>
    e.addFallbackFont(`Noto Sans ${region}`, fs.readFileSync(path.join(FONTS, `NotoSans${region}-Regular.ttf`)), [], { kind: "sans", weight: 400, region });
  const doc = () => makeDoc("NotoSerifTC-Regular.ttf", [{ text: "報價單編號 A123" }, { text: "交貨日期：十二月五日" }]);

  it("繁中文件：先載了繁中、後來又載日文 → 打了假名用日文，只有漢字用繁中", () => {
    const e = new PdfEditorEngine();
    e.open(doc());
    add(e, "TC"); add(e, "JP");
    const line = e.getLines(0).find(l => l.text.includes("交貨"))!;
    expect(e.planLineEdit(0, line.id, "交貨日期：十二月八日です")).toMatchObject({ source: "fallback", fallbackName: "Noto Sans JP" });
    expect(e.planLineEdit(0, line.id, "交貨日期：十二月八日")).toMatchObject({ source: "fallback", fallbackName: "Noto Sans TC" });
  });

  it("繁中文件：先載了簡中、日文，後來才載繁中 → 只有漢字仍用繁中（跟文件一致）", () => {
    const e = new PdfEditorEngine();
    e.open(doc());
    add(e, "SC"); add(e, "JP"); add(e, "TC");
    const line = e.getLines(0).find(l => l.text.includes("交貨"))!;
    expect(e.planLineEdit(0, line.id, "交貨日期：十二月八日")).toMatchObject({ source: "fallback", fallbackName: "Noto Sans TC" });
    expect(e.planTextBox("新增說明", false, undefined, 0)).toMatchObject({ font: "Noto Sans TC" });
  });
});

describe("Word 的項目符號（私用區 U+F0B7）", () => {
  /** 項目符號在 ToUnicode 裡對應成 U+F0B7（Word 用 Symbol 字型的樣子） */
  function bulletDoc(): Uint8Array {
    const lines = ["• Health Status Report", "• System Information"];
    const d = mupdf.Document.openDocument(makeDoc("NotoSerif-Regular.ttf", lines.map(text => ({ text }))), "application/pdf") as mupdf.PDFDocument;
    const font = new mupdf.Font("F", fs.readFileSync(path.join(FONTS, "NotoSerif-Regular.ttf")));
    const h4 = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
    const chars = [...new Set(lines.join(""))];
    const entries = chars.map(ch => `<${h4(font.encodeCharacter(ch.codePointAt(0)!))}> <${ch === "•" ? "F0B7" : h4(ch.codePointAt(0)!)}>`);
    const cmap = ["/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap", "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
      "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange", `${entries.length} beginbfchar`, ...entries, "endbfchar",
      "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end"].join("\n");
    const t0 = d.loadPage(0).getObject().get("Resources").get("Font").get("F1").resolve();
    t0.get("ToUnicode").writeStream(cmap);
    return d.saveToBuffer("compress=yes").asUint8Array().slice();
  }

  it("清單與編輯框顯示成 •；保留項目符號改字 → 完全用原字型、輸出仍是原本的項目符號字形", () => {
    const bytes = bulletDoc();
    // 原始文字裡確實是私用區字元（一般閱讀器、編輯框會顯示成方框）
    expect(mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("").asText()).toContain(String.fromCharCode(0xf0b7));
    const e = new PdfEditorEngine();
    e.open(bytes);
    const lines = e.getLines(0);
    expect(lines.map(l => l.text.trim())).toEqual(["• Health Status Report", "• System Information"]);
    const k = lines.findIndex(l => l.text.includes("System"));
    const newText = lines[k].text.replace("System Information", "Information System");
    expect(e.planLineEdit(0, k, newText)).toMatchObject({ source: "original", exact: true, missing: [] });
    e.applyLineEdit(0, k, { text: newText, bbox: [lines[k].bbox[0], lines[k].bbox[1], lines[k].bbox[2] + 200, lines[k].bbox[3]] });
    const after = new PdfEditorEngine();
    after.open(e.save());
    expect(after.getLines(0).map(l => l.text.trim())).toContain("• Information System");
  });
});

describe("項目符號和內文是不同字型的一行", () => {
  it("整行的字型以內文為主（不是排在前面的項目符號字型；介面拿它顯示即時編輯框）", () => {
    const doc = new mupdf.PDFDocument();
    const bulletFont = new mupdf.Font("B", fs.readFileSync(path.join(FONTS, "NotoSans-Regular.ttf")));
    const textFont = new mupdf.Font("T", fs.readFileSync(path.join(FONTS, "NotoSerif-Regular.ttf")));
    const r1 = doc.addFont(bulletFont), r2 = doc.addFont(textFont);
    const hex = (f: mupdf.Font, s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    const ops = `BT /F1 12 Tf 72 700 Td <${hex(bulletFont, "•")}> Tj ET\nBT /F2 12 Tf 90 700 Td <${hex(textFont, "Power UP / POST checking")}> Tj ET`;
    const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", r1); fonts.put("F2", r2); res.put("Font", fonts);
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
    doc.subsetFonts();
    const e = new PdfEditorEngine();
    e.open(doc.saveToBuffer("compress=yes").asUint8Array().slice());
    const line = e.getLines(0).find(l => l.text.includes("Power"))!;
    expect(line.text).toMatch(/^•/);
    expect(line.baseFont).toBe(e.planLineEdit(0, line.id, line.text).font?.baseFont);
    expect(e.planLineEdit(0, line.id, line.text).font?.baseFont).toMatch(/^([A-Z]{6}\+)?T$/);
  });
});

describe("Canva 匯出的樣子：字型在表單 XObject 裡、中文是 Type3 字型、底色是半透明群組", () => {
  /** 頁面只有一個表單；表單裡：半透明群組畫的底色帶、Type3 字型（「大」「家」各一個方塊字形）寫的「大家 大」 */
  function canvaDoc(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const dict = (o: Record<string, mupdf.PDFObject | number | string>) => {
      const d = doc.newDictionary();
      for (const [k, v] of Object.entries(o)) d.put(k, typeof v === "number" ? v : typeof v === "string" ? doc.newName(v) : v);
      return d;
    };
    const arr = (xs: (number | mupdf.PDFObject)[]) => { const a = doc.newArray(); xs.forEach(x => a.push(x)); return a; };
    const proc = (w: number) => doc.addStream(`512 0 0 0 512 512 d1 40 0 ${w} 420 re f`, {});
    const procs = dict({ a: proc(430), b: proc(200) });
    const enc = dict({ Type: "Encoding" }); enc.put("Differences", arr([65, doc.newName("a"), doc.newName("b")]));
    const cmap = ["/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap", "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
      "1 begincodespacerange", "<00> <FF>", "endcodespacerange", "2 beginbfchar", "<41> <5927>", "<42> <5BB6>", "endbfchar", "endcmap",
      "CMapName currentdict /CMap defineresource pop", "end", "end"].join("\n");
    // 字形空間 1/512（Canva 的樣子）：寬度 512 = 1 em
    // Canva 每幾個字就換一個 Type3 字型：同樣的字形放兩份
    const type3 = () => {
      const t3 = doc.addObject(dict({ Type: "Font", Subtype: "Type3", FirstChar: 65, LastChar: 66 }));
      t3.put("FontBBox", arr([0, 0, 512, 512])); t3.put("FontMatrix", arr([1 / 512, 0, 0, 1 / 512, 0, 0]));
      t3.put("Widths", arr([512, 512])); t3.put("CharProcs", procs); t3.put("Encoding", enc); t3.put("ToUnicode", doc.addStream(cmap, {}));
      return t3;
    };
    const t3 = type3(), t3b = type3();
    // 半透明群組：裡面是不透明的深粉紅，整組 30% 透明度
    const gs = doc.addObject(dict({ Type: "ExtGState", ca: 0.3, CA: 0.3 }));
    const band = doc.addStream("0.7 0.4 0.45 rg 0 700 595 60 re f", dict({ Type: "XObject", Subtype: "Form", Group: dict({ S: "Transparency" }) }));
    band.put("BBox", arr([0, 0, 595, 842]));
    const formRes = dict({}); formRes.put("Font", dict({ T1: t3, T2: t3b })); formRes.put("ExtGState", dict({ G1: gs })); formRes.put("XObject", dict({ Band: band }));
    // 「大家」後面隔 0.24 em 再寫一個「大」（Canva 用空隙代替空白）
    const form = doc.addStream("1 1 1 rg 0 0 595 842 re f q /G1 gs /Band Do Q 0 0 0 rg BT /T1 20 Tf 72 720 Td <4142> Tj 44.8 0 Td /T2 20 Tf <41> Tj ET",
      dict({ Type: "XObject", Subtype: "Form", Resources: formRes }));
    form.put("BBox", arr([0, 0, 595, 842]));
    const res = dict({}); res.put("XObject", dict({ Fm: form }));
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, "q /Fm Do Q"));
    return doc.saveToBuffer("compress=yes").asUint8Array().slice();
  }
  const px = (b: Uint8Array, x: number, y: number) => {
    const pix = mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
    const p = pix.getPixels(), o = (Math.round(y) * pix.getWidth() + Math.round(x)) * 3;
    return [p[o], p[o + 1], p[o + 2]];
  };

  it("表單裡的 Type3 字可以照原字形重寫；空隙當成空白保留；半透明底色不會被畫成不透明的深色", () => {
    const bytes = canvaDoc();
    const e = new PdfEditorEngine();
    e.open(bytes);
    const line = e.getLines(0)[0];
    expect(line.text).toBe("大家 大");
    expect(e.planLineEdit(0, line.id, "大 大")).toMatchObject({ source: "original", exact: true, missing: [] });
    const bgBefore = px(bytes, 70, 842 - 760 + 3);
    e.applyLineEdit(0, line.id, { text: "大 大", bbox: line.bbox });
    const out = e.save();
    const after = new PdfEditorEngine();
    after.open(out);
    expect(after.getLines(0)[0].text.replace(/ /g, "")).toBe("大大");
    // 刪掉「家」後面的字往左靠（不留洞）：第二個「大」在 72 + 20 + 約 5 的位置
    const xs: number[] = [];
    mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toStructuredText("").walk({ onChar(ch, o) { if (ch === "大") xs.push(o[0]); } });
    expect(xs).toHaveLength(2);
    expect(xs[1]).toBeGreaterThan(95);
    expect(xs[1]).toBeLessThan(100);
    // 改過的範圍裡（原本「家」的位置）是原本的淡粉紅底色，不是深粉紅
    const inside = px(out, line.bbox[2] - 2, (line.bbox[1] + line.bbox[3]) / 2);
    expect(inside.every((v, k) => Math.abs(v - bgBefore[k]) <= 3)).toBe(true);
  });
});

describe("ToUnicode 對到相容漢字／康熙部首", () => {
  it("PDF 裡「見」記成相容漢字 U+FA0A：使用者打一般的「見」仍用原字型", () => {
    const e = new PdfEditorEngine();
    e.open(makeDoc("NotoSansJP-Regular.ttf", [{ text: "見積書番号 A123" }]));
    const line = e.getLines(0)[0];
    expect(line.text.codePointAt(0)).toBe(0xfa0a); // 這個字型的 ToUnicode 選了相容漢字
    const typed = "番号" + String.fromCodePoint(0x898b) + "積書 A123"; // 一般的「見」
    expect(e.planLineEdit(0, line.id, typed)).toMatchObject({ source: "original", exact: true, missing: [] });
  });
});
