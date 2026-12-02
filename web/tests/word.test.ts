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
      { paras: string[]; runs: { text: string; bold: boolean | null; size: number | null; font: string | null; color: string | null }[]; images: number; page: number[] };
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
});
