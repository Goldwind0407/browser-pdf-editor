import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { unzipSync, strFromU8 } from "fflate";
import * as mupdf from "mupdf";
import { pdfToDocx, familyName } from "../src/core/to-word";
import { imagesToPdf } from "../src/core/ops";

const FIX = path.join(__dirname, "fixtures");
const load = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));
const PY = path.join(__dirname, "../.venv-docx/Scripts/python.exe");
const hasPy = fs.existsSync(PY);

/** 用 python-docx 讀（等於 Word 相容性檢查） */
function inspect(bytes: Uint8Array) {
  const file = path.join(os.tmpdir(), `w${Date.now()}${Math.random().toString(36).slice(2)}.docx`);
  fs.writeFileSync(file, bytes);
  try {
    return JSON.parse(execFileSync(PY, [path.join(__dirname, "check_docx.py"), file], { encoding: "utf-8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } })) as
      { paras: string[]; runs: { text: string; bold: boolean | null; size: number | null; font: string | null; color: string | null }[]; images: number; page: number[]; tables: string[][][] };
  } finally { fs.unlinkSync(file); }
}
const docXml = (b: Uint8Array) => strFromU8(unzipSync(b)["word/document.xml"]);

describe("PDF 轉 Word", () => {
  it("字型名稱整理", () => {
    expect(familyName("ABCDEF+NotoSansTC-Bold")).toBe("Noto Sans TC");
    expect(familyName("ArialMT")).toBe("Arial");
    expect(familyName("TimesNewRomanPS-BoldMT")).toBe("Times New Roman");
    expect(familyName("Helvetica-Oblique")).toBe("Arial");
  });

  it("中文文件：文字、字級、頁面大小", () => {
    const r = pdfToDocx(load("basic.pdf"), "basic");
    expect(r.pages).toBe(1);
    expect(r.chars).toBeGreaterThan(10);
    const xml = docXml(r.bytes);
    expect(xml).toContain("報價單");
    expect(xml).toContain("<w:sz w:val=\"40\"/>"); // 20pt 標題
    if (!hasPy) return;
    const d = inspect(r.bytes);
    const all = d.paras.join("\n");
    expect(all).toContain("報價單 編號 A123");
    expect(all).toContain("交貨日期");
    expect(Math.round(d.page[0])).toBe(595);
    expect(d.runs.find(x => x.text.includes("報價單"))!.size).toBe(20);
  });

  it("多頁：每頁分頁、順序正確", () => {
    const r = pdfToDocx(load("multipage.pdf"));
    expect(r.pages).toBe(20);
    const xml = docXml(r.bytes);
    expect((xml.match(/<w:pageBreakBefore\/>/g) ?? []).length).toBe(19);
    expect(xml.indexOf("Page 2 heading")).toBeGreaterThan(xml.indexOf("Page 1 heading"));
    if (!hasPy) return;
    const d = inspect(r.bytes);
    expect(d.paras.filter(p => /Page \d+ heading/.test(p)).length).toBe(20);
  });

  it("圖片會放進去；掃描檔回報沒有文字", () => {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 300, 200], false);
    pix.clear(128);
    const png = pix.asPNG().slice(); pix.destroy();
    const pdf = imagesToPdf([{ bytes: png, name: "a.png" }], { pageSize: "a4", orientation: "portrait", margin: 40 });
    const r = pdfToDocx(pdf);
    expect(r.images).toBe(1);
    expect(r.chars).toBe(0);
    const files = unzipSync(r.bytes);
    expect(Object.keys(files).some(k => k.startsWith("word/media/"))).toBe(true);
    if (!hasPy) return;
    expect(inspect(r.bytes).images).toBe(1);
  });

  it("XML 特殊字元與控制字元不會弄壞檔案", () => {
    const doc = new mupdf.PDFDocument();
    const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
    const res = doc.newDictionary(); const fd = doc.newDictionary(); fd.put("F1", font); res.put("Font", fd);
    doc.insertPage(-1, doc.addPage([0, 0, 400, 200], 0, res, "BT /F1 14 Tf 60 120 Td (A < B & C > \"D\") Tj ET"));
    const pdf = doc.saveToBuffer("").asUint8Array().slice();
    const r = pdfToDocx(pdf);
    expect(docXml(r.bytes)).toContain("A &lt; B &amp; C &gt; &quot;D&quot;");
    if (!hasPy) return;
    expect(inspect(r.bytes).paras.join("")).toContain('A < B & C > "D"');
  });

  /**
   * 有框線的表格：3 欄 × 3 列。第 1 列「標題」跨兩欄（中間沒有直線）；第 3 欄第 2、3 列合併（中間沒有橫線）。
   * 表格上下各有一段文字。
   */
  function tablePdf() {
    const doc = new mupdf.PDFDocument();
    const f = new mupdf.Font("TC", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"))));
    const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F", doc.addFont(f)); res.put("Font", fonts);
    const hex = (t: string) => [...t].map(c => f.encodeCharacter(c.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    const text = (x: number, y: number, t: string) => `BT /F 11 Tf ${x} ${y} Td <${hex(t)}> Tj ET`;
    // PDF 座標（左下原點）：表格 x 100–400（欄界 100、200、300、400），y 700–610（列界 700、670、640、610）
    const line = (x0: number, y0: number, x1: number, y1: number) => `${x0} ${y0} m ${x1} ${y1} l S`;
    const ops = [
      text(100, 730, "表格前面的說明文字"),
      "0 G 0.8 w",
      line(100, 700, 400, 700), line(100, 670, 400, 670), line(100, 640, 300, 640), line(100, 610, 400, 610), // 第 3 欄 y=640 沒有橫線
      line(100, 700, 100, 610), line(200, 670, 200, 610), line(300, 700, 300, 610), line(400, 700, 400, 610), // x=200 在第 1 列沒有直線
      text(110, 680, "合併標題"), text(310, 680, "金額"),
      text(110, 650, "品名甲"), text(210, 650, "數量一"), text(310, 635, "跨兩列"),
      text(110, 620, "品名乙"), text(210, 620, "數量二"),
      text(100, 580, "表格後面的備註"),
    ].join("\n");
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
    return doc.saveToBuffer("compress=yes").asUint8Array().slice();
  }

  it("有框線的表格轉成 Word 表格：合併儲存格（跨欄、跨列）、表格前後的段落順序", () => {
    const r = pdfToDocx(tablePdf(), "table");
    expect(r.tables).toBe(1);
    const xml = docXml(r.bytes);
    expect((xml.match(/<w:tbl>/g) ?? []).length).toBe(1);
    expect(xml).toContain('<w:gridSpan w:val="2"/>');
    expect(xml).toContain('<w:vMerge w:val="restart"/>');
    expect(xml).toContain("<w:vMerge/>");
    // 順序：前面的說明 → 表格 → 後面的備註
    const before = xml.indexOf("表格前面的說明文字"), tbl = xml.indexOf("<w:tbl>"), after = xml.indexOf("表格後面的備註");
    expect(before).toBeLessThan(tbl);
    expect(tbl).toBeLessThan(after);
    // 表格裡的字不會重複出現在表格外
    expect(xml.split("品名甲").length - 1).toBe(1);
    if (!hasPy) return;
    const d = inspect(r.bytes);
    expect(d.tables).toHaveLength(1);
    const t = d.tables[0];
    expect(t).toHaveLength(3);
    expect(t[0]).toEqual(["合併標題", "合併標題", "金額"]);
    expect(t[1]).toEqual(["品名甲", "數量一", "跨兩列"]);
    expect(t[2][0]).toBe("品名乙");
    expect(t[2][2]).toBe("跨兩列"); // 第 3 欄第 2、3 列是同一格
    expect(d.paras).toContain("表格前面的說明文字");
    expect(d.paras).toContain("表格後面的備註");
  });

  it("沒有框線的文字照一般段落，不會誤判成表格", () => {
    expect(pdfToDocx(load("basic.pdf"), "basic").tables).toBe(0);
  });
});
