// 「改字後其他內容不變」檢查（invariance.test.ts）在真實檔案上找到的問題：
// 斜著排、互相疊在一起的字（Canva 貼紙），和頁面物件不見的損壞檔
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { repair } from "../src/core/docinfo";

const FONTS = path.join(__dirname, "../public/fonts");
const text = (bytes: Uint8Array, p = 0) => mupdf.Document.openDocument(bytes, "application/pdf").loadPage(p).toStructuredText("").asText();

describe("斜著排、疊在一起的字：改下面那段不能刪到上面那段的字", () => {
  // 仿 Canva 的「HOT -50%」貼紙：兩段都轉 12°，大字 HOT 的 H 落在「-50%」的軸對齊外框裡
  function sticker(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const font = new mupdf.Font("NotoSans-Bold", new Uint8Array(fs.readFileSync(path.join(FONTS, "NotoSans-Bold.ttf"))));
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts);
    fonts.put("F0", doc.addFont(font));
    const hex = (s: string) => [...s].map(ch => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    const c = Math.cos(12 * Math.PI / 180), s = Math.sin(12 * Math.PI / 180);
    const tm = (x: number, y: number) => `${c} ${s} ${-s} ${c} ${x} ${y} Tm`;
    const body = `BT /F0 40 Tf ${tm(438, 635.3)} <${hex("HOT")}> Tj ET\nBT /F0 24 Tf ${tm(453.5, 614)} <${hex("-50%")}> Tj ET\n`;
    doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
    doc.subsetFonts();
    return doc.saveToBuffer("compress=yes").asUint8Array().slice();
  }

  it("前提：「-50%」的軸對齊外框蓋到「HOT」", () => {
    const e = new PdfEditorEngine();
    e.open(sticker());
    const lines = e.getLines(0);
    const hot = lines.find(l => l.text === "HOT")!, pct = lines.find(l => l.text === "-50%")!;
    expect(pct.bbox[1]).toBeLessThan(hot.bbox[3]);
    expect(pct.bbox[0]).toBeLessThan(hot.bbox[2]);
    e.destroy();
  });

  it("改「-50%」：HOT 的每個字都還在，新字寫上去", () => {
    const e = new PdfEditorEngine();
    e.open(sticker());
    const pct = e.getLines(0).find(l => l.text === "-50%")!;
    e.applyLineEdit(0, pct.id, { text: "-05%", bg: [1, 1, 1], bbox: pct.bbox });
    const t = text(e.save());
    expect(t).toContain("HOT");
    expect(t).toContain("-05%");
    expect(t).not.toContain("-50%");
    e.destroy();
  });
});

describe("頁面物件不見的損壞檔（被截斷）", () => {
  // 3 頁的檔案，把第 2、3 頁的頁面物件抹掉：MuPDF 修復後仍顯示 3 頁，但存檔時那兩格會寫成 null
  function truncated(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const font = doc.addSimpleFont(new mupdf.Font("Helvetica"));
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", font);
    const nums: number[] = [];
    for (let p = 0; p < 3; p++) {
      const page = doc.addPage([0, 0, 612, 792], 0, res, `BT /F0 20 Tf 72 700 Td (Page ${p + 1}) Tj ET`);
      doc.insertPage(-1, page);
      nums.push(page.asIndirect());
    }
    const bytes = doc.saveToBuffer("").asUint8Array().slice();
    let src = new TextDecoder("latin1").decode(bytes);
    for (const n of nums.slice(1)) {
      const at = src.indexOf(`\n${n} 0 obj`);
      const end = src.indexOf("endobj", at) + "endobj".length;
      expect(at).toBeGreaterThan(0);
      src = src.slice(0, at + 1) + " ".repeat(end - at - 1) + src.slice(end);
    }
    return Uint8Array.from(src, ch => ch.charCodeAt(0));
  }
  const allPagesRender = (bytes: Uint8Array) => {
    const d = mupdf.Document.openDocument(bytes, "application/pdf");
    const n = d.countPages();
    for (let p = 0; p < n; p++) d.loadPage(p).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false).destroy();
    d.destroy();
    return n;
  };

  it("前提：不處理的話，存出來的檔案從第 2 頁起打不開", () => {
    const d = mupdf.Document.openDocument(truncated(), "application/pdf").asPDF()!;
    expect(d.countPages()).toBe(3);
    const out = d.saveToBuffer("garbage=4").asUint8Array().slice();
    expect(() => allPagesRender(out)).toThrow();
  });

  it("編輯器：改第 1 頁再下載，3 頁都打得開，改的字在", () => {
    const e = new PdfEditorEngine();
    e.open(truncated());
    expect(e.pageCount).toBe(3);
    const l = e.getLines(0).find(x => x.text.includes("Page 1"))!;
    e.applyLineEdit(0, l.id, { text: "Page one", bg: [1, 1, 1], bbox: l.bbox });
    const out = e.save();
    expect(allPagesRender(out)).toBe(3);
    expect(text(out)).toContain("Page one");
    e.destroy();
  });

  it("修復 PDF：修好的檔案 3 頁都打得開", () => {
    const r = repair(truncated());
    expect(r.pages).toBe(3);
    expect(allPagesRender(r.bytes)).toBe(3);
  });
});
