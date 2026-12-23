// 12/15 兩份再複查報告（Duet QA round4、Muse 再複查）的第一階段：會讓內容出錯的問題。
// 測試檔都在這裡自己產生，仿照測試者檔案的關鍵結構
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { compress } from "../src/core/process";
import { listFields, fill } from "../src/core/forms";

const FONTS = path.join(__dirname, "../public/fonts");
const save = (doc: mupdf.PDFDocument, opts = "compress=yes") => doc.saveToBuffer(opts).asUint8Array().slice();

describe("被截斷的檔：加簽名、移動後下載", () => {
  // 3 頁的檔案，第 2、3 頁的頁面物件被抹掉（同 report7）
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
    let src = new TextDecoder("latin1").decode(save(doc, ""));
    for (const n of nums.slice(1)) {
      const at = src.indexOf(`\n${n} 0 obj`);
      const end = src.indexOf("endobj", at) + "endobj".length;
      src = src.slice(0, at + 1) + " ".repeat(end - at - 1) + src.slice(end);
    }
    return Uint8Array.from(src, ch => ch.charCodeAt(0));
  }
  function png(): Uint8Array {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 20, 10], false);
    pix.clear(0);
    try { return pix.asPNG().slice(); } finally { pix.destroy(); }
  }
  // 合併工具的做法：每一頁搬到新文件。缺頁寫成 null 的檔會丟「cycle in page tree」
  const mergeable = (bytes: Uint8Array) => {
    const d = mupdf.Document.openDocument(bytes, "application/pdf").asPDF()!;
    const m = new mupdf.PDFDocument();
    for (let p = 0; p < d.countPages(); p++) m.graftPage(-1, d, p);
    const n = mupdf.Document.openDocument(save(m), "application/pdf").countPages();
    d.destroy(); m.destroy();
    return n;
  };

  it("移動過簽名（修改會重開原檔重做一遍）：存出的檔每一頁都讀得到，合併得了", () => {
    const e = new PdfEditorEngine();
    e.open(truncated());
    const oid = e.addObject(0, { kind: "image", rect: [400, 40, 500, 90], bytes: png() });
    e.moveObject(oid, [402, 42, 502, 92]);
    e.moveObject(oid, [404, 44, 504, 94]);
    expect(mergeable(e.save())).toBe(3);
    e.destroy();
  });

  it("其他工具（壓縮）處理截斷檔：不丟「not a dict」，結果每頁都讀得到", () => {
    const res = compress(truncated(), "medium");
    expect(mergeable(res.bytes)).toBe(3);
  });
});

describe("表單：欄位與元件分開（Kids）、字級自動、沒有預設資源的多選清單", () => {
  // 仿 pymupdf 產生的表單：選項、Ff、DA 都在上層欄位，DA 字級 0（自動），AcroForm 沒有 DR；日期格式腳本也在上層欄位
  function form(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const page = doc.addPage([0, 0, 595, 842], 0, doc.newDictionary(), "");
    doc.insertPage(-1, page);
    const pageRef = doc.findPage(0);
    const arr = (vs: (number | string)[]) => { const a = doc.newArray(); for (const v of vs) a.push(typeof v === "number" ? v : doc.newString(v)); return a; };
    const annots = doc.newArray(), fields = doc.newArray();
    const field = (ft: string, name: string, rect: number[], extra: (f: mupdf.PDFObject) => void) => {
      const f = doc.newDictionary();
      f.put("FT", doc.newName(ft)); f.put("T", doc.newString(name)); f.put("DA", doc.newString("0 0 0 rg /Helv 0 Tf"));
      extra(f);
      const fref = doc.addObject(f);
      const w = doc.newDictionary();
      w.put("Type", doc.newName("Annot")); w.put("Subtype", doc.newName("Widget"));
      w.put("Rect", arr(rect)); w.put("P", pageRef); w.put("F", 4); w.put("Parent", fref);
      const wref = doc.addObject(w);
      fref.put("Kids", (() => { const k = doc.newArray(); k.push(wref); return k; })());
      annots.push(wref); fields.push(fref);
    };
    field("Ch", "interests", [200, 452, 400, 532], f => {
      f.put("Ff", 2097152);
      f.put("Opt", arr(["Travel", "Music", "Sports", "Cooking", "Reading"]));
    });
    field("Tx", "date", [200, 652, 500, 672], f => {
      const aa = doc.newDictionary(), js = doc.newDictionary();
      js.put("S", doc.newName("JavaScript")); js.put("JS", doc.newString('AFDate_FormatEx("yyyy-mm-dd");'));
      aa.put("F", doc.addObject(js)); f.put("AA", aa);
    });
    pageRef.put("Annots", annots);
    const acro = doc.newDictionary(); acro.put("Fields", fields);
    doc.getTrailer().get("Root").put("AcroForm", acro);
    return save(doc);
  }
  const listAp = (bytes: Uint8Array) => {
    const d = mupdf.Document.openDocument(bytes, "application/pdf").asPDF()!;
    const w = (d.loadPage(0) as mupdf.PDFPage).getWidgets().find(w => w.getFieldType() === "listbox")!;
    const b = w.getObject().get("AP").get("N").readStream();
    try { return { ap: b.asString(), optOnWidget: !w.getObject().get("Opt").isNull() }; } finally { b.destroy(); d.destroy(); }
  };

  it("多選清單填了兩個：值存進檔案，外觀列出選項、選到的兩列有底色（任何閱讀器都看得到）", () => {
    const bytes = form();
    const id = listFields(bytes).find(f => f.name === "interests")!.id;
    const out = fill(bytes, { values: { [id]: ["Music", "Sports"] } });
    expect(listFields(out).find(f => f.name === "interests")!.values).toEqual(["Music", "Sports"]);
    const { ap, optOnWidget } = listAp(out);
    expect(ap).toContain("(Music) Tj");
    expect(ap).toContain("(Travel) Tj");
    expect((ap.match(/ re /g) ?? []).length).toBeGreaterThanOrEqual(2); // 兩列底色
    expect(optOnWidget).toBe(false); // 暫時借到元件上的 Opt 畫完就拿掉
  });

  it("日期格式腳本寫在上層欄位：看得出是 yyyy-mm-dd", () => {
    expect(listFields(form()).find(f => f.name === "date")!.date).toBe("yyyy-mm-dd");
  });
});

describe("Type1 子集：PDF 用 /Differences 指字形名稱、字型內建編碼查不到（LaTeX 的 Times：é）", () => {
  // 字型檔只留「Jrme」（沒有 é、ô 的字形）；/Differences 把 0xE9 指到 eacute、0xF4 指到 ocircumflex；
  // CharSet 列出 eacute（子集裡有）、沒有 ocircumflex。判斷要照 CharSet，不能照字型內建的對應
  function type1(): Uint8Array {
    // 先做出只含 J r m e 的子集字型檔
    const src = new mupdf.PDFDocument();
    const noto = new mupdf.Font("NotoSans", new Uint8Array(fs.readFileSync(path.join(FONTS, "NotoSans-Regular.ttf"))));
    const sres = src.newDictionary(), sf = src.newDictionary(); sres.put("Font", sf); sf.put("F0", src.addSimpleFont(noto, "Latin"));
    src.insertPage(-1, src.addPage([0, 0, 200, 200], 0, sres, "BT /F0 12 Tf 10 10 Td (Jrme) Tj ET"));
    src.subsetFonts();
    const sub = mupdf.Document.openDocument(save(src), "application/pdf").asPDF()!;
    const ff = sub.findPage(0).get("Resources").get("Font").get("F0").get("FontDescriptor").get("FontFile2").readStream().asUint8Array().slice();

    const doc = new mupdf.PDFDocument();
    const fd = doc.newDictionary();
    fd.put("Type", doc.newName("FontDescriptor")); fd.put("FontName", doc.newName("ABCDEF+TestRoman"));
    fd.put("Flags", 4); fd.put("ItalicAngle", 0); fd.put("Ascent", 700); fd.put("Descent", -200); fd.put("CapHeight", 700); fd.put("StemV", 80);
    const bbox = doc.newArray(); for (const v of [0, -200, 1000, 900]) bbox.push(v); fd.put("FontBBox", bbox);
    fd.put("CharSet", doc.newString("/J/e/eacute/m/r"));
    fd.put("FontFile", doc.addStream(ff, {}));
    const enc = doc.newDictionary(), diff = doc.newArray();
    diff.push(233); diff.push(doc.newName("eacute")); diff.push(244); diff.push(doc.newName("ocircumflex"));
    enc.put("Type", doc.newName("Encoding")); enc.put("Differences", diff);
    const widths = doc.newArray(); for (let c = 32; c <= 255; c++) widths.push(500);
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def 1 begincodespacerange <00> <FF> endcodespacerange
2 beginbfrange <20> <7E> <0020> <E9> <E9> <00E9> endbfrange 1 beginbfchar <F4> <00F4> endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const font = doc.newDictionary();
    font.put("Type", doc.newName("Font")); font.put("Subtype", doc.newName("Type1")); font.put("BaseFont", doc.newName("ABCDEF+TestRoman"));
    font.put("FirstChar", 32); font.put("LastChar", 255); font.put("Widths", widths); font.put("Encoding", enc);
    font.put("FontDescriptor", doc.addObject(fd)); font.put("ToUnicode", doc.addStream(cmap, {}));
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", doc.addObject(font));
    doc.insertPage(-1, doc.addPage([0, 0, 300, 200], 0, res, "BT /F0 14 Tf 20 100 Td (J\\351r\\364me) Tj ET"));
    return save(doc);
  }

  it("CharSet 有 eacute：é 用原字型；沒有 ocircumflex：只有 ô 是缺字", () => {
    const e = new PdfEditorEngine();
    e.open(type1());
    const line = e.getLines(0).find(l => l.text.includes("J"))!;
    expect(line.text).toBe("Jérôme");
    expect(e.planLineEdit(0, line.id, "Jéré").missing).toEqual([]);
    expect(e.planLineEdit(0, line.id, line.text).missing).toEqual(["ô"]);
    e.destroy();
  });
});

describe("斜著排的字，底下有線條圖案（Canva 的紅色圓）：重畫的圖案不能蓋到旁邊的字", () => {
  // 仿 Muse 的 canva-flyer-v2：轉 -18° 的紅色圓上，白色「-50%」與正下方的「HOT」（Helvetica-Bold，沒有嵌入）
  function flyer(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts);
    fonts.put("F3", doc.addSimpleFont(new mupdf.Font("Helvetica-Bold")));
    const k = 46.9442;
    const circle = `85 0 m 85 ${k} ${k} 85 0 85 c -${k} 85 -85 ${k} -85 0 c -85 -${k} -${k} -85 0 -85 c ${k} -85 85 -${k} 85 0 c f*`;
    const body = `.976 .451 .086 rg 0 0 595 842 re f q .951057 -.309017 .309017 .951057 450 430 cm .863 .149 .149 rg ${circle} ` +
      `1 1 1 rg BT /F3 40 Tf -45 2 Td (-50%) Tj ET BT /F3 26 Tf -27.443 -32 Td (HOT) Tj ET Q`;
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, body));
    return save(doc);
  }
  // HOT 的 H：stext 的字框（四邊形）內、原本是白色（字）的像素，改字後還是白色
  function hInk(bytes: Uint8Array, quad: number[]): number {
    const d = mupdf.Document.openDocument(bytes, "application/pdf");
    const pix = d.loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
    const w = pix.getWidth(), px = pix.getPixels();
    const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
    let n = 0;
    for (let y = Math.floor(Math.min(...ys)); y < Math.max(...ys); y++)
      for (let x = Math.floor(Math.min(...xs)); x < Math.max(...xs); x++) {
        const i = (y * w + x) * 3;
        if (px[i] > 230 && px[i + 1] > 230 && px[i + 2] > 230) n++;
      }
    pix.destroy(); d.destroy();
    return n;
  }

  it("改「-50%」成「-30%」：H 的白色筆畫一點都沒少", () => {
    const bytes = flyer();
    let hQuad: number[] = [];
    const st = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("");
    let seen = "";
    st.walk({ onChar(c, _o, _f, _s, q) { if (c === "H" && seen.endsWith("%")) hQuad = [...q]; seen += c; } });
    expect(hQuad.length).toBe(8);
    const before = hInk(bytes, hQuad);
    expect(before).toBeGreaterThan(50);

    const e = new PdfEditorEngine();
    e.open(bytes);
    const pct = e.getSpans(0).find(s => s.text === "-50%")!;
    e.applyEdit(0, pct.id, { text: "-30%", bg: e.detectBackground(0, pct.bbox) });
    const after = e.save();
    expect(mupdf.Document.openDocument(after, "application/pdf").loadPage(0).toStructuredText("").asText()).toContain("-30%");
    expect(hInk(after, hQuad)).toBeGreaterThanOrEqual(before - 2);
    e.destroy();
  });
});
