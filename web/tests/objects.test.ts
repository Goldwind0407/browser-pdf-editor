import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

const FIX = path.join(__dirname, "fixtures");
const load = (name: string) => new Uint8Array(fs.readFileSync(path.join(FIX, name)));
const FALLBACK = path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf");

const open = (name: string, fallback = false) => {
  const e = new PdfEditorEngine();
  e.open(load(name));
  if (fallback && fs.existsSync(FALLBACK)) e.addFallbackFont("Noto Sans TC", new Uint8Array(fs.readFileSync(FALLBACK)));
  return e;
};
const docOf = (b: Uint8Array) => mupdf.Document.openDocument(b, "application/pdf");
const textOf = (b: Uint8Array, page = 0) => docOf(b).loadPage(page).toStructuredText("").asText();
type Line = { text: string; bbox: { x: number; y: number; w: number; h: number } };
const lines = (b: Uint8Array, page = 0): Line[] =>
  JSON.parse(docOf(b).loadPage(page).toStructuredText("").asJSON()).blocks.flatMap((x: { lines?: Line[] }) => x.lines ?? []);
/** 頁面座標 (x,y) 的顏色（72 dpi） */
function colorAt(b: Uint8Array, x: number, y: number, page = 0) {
  const pix = docOf(b).loadPage(page).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const o = (Math.floor(y) * pix.getWidth() + Math.floor(x)) * 3, px = pix.getPixels();
  const c = [px[o], px[o + 1], px[o + 2]];
  pix.destroy();
  return c;
}
const near = (a: number[], b: number[], tol = 25) => a.every((v, k) => Math.abs(v - b[k]) <= tol);

describe("文字方塊", () => {
  it("拉丁字：內建 Helvetica、位置正確", () => {
    const e = open("basic.pdf");
    e.addObject(0, { kind: "text", x: 300, y: 400, text: "Hello World\nSecond line", size: 14, color: [0, 0, 1] });
    const out = e.save();
    const ls = lines(out);
    const l1 = ls.find(l => l.text.includes("Hello World"))!;
    const l2 = ls.find(l => l.text.includes("Second line"))!;
    expect(Math.abs(l1.bbox.x - 300)).toBeLessThan(2);
    expect(l1.bbox.y).toBeGreaterThan(395); expect(l1.bbox.y).toBeLessThan(405);
    expect(Math.abs(l2.bbox.y - l1.bbox.y - 17.5)).toBeLessThan(1);
    expect(textOf(out)).toContain("報價單"); // 原內容還在
  });

  it("中文：沒有備援字型 → no-font；有 → 寫入", () => {
    const e = open("basic.pdf");
    expect(e.planTextBox("備註：已付款")).toEqual({ missing: "備註：已付款" });
    expect(() => e.addObject(0, { kind: "text", x: 72, y: 500, text: "備註：已付款", size: 12, color: [0, 0, 0] })).toThrow(expect.objectContaining({ code: "no-font" }));
    expect(e.canUndo).toBe(false);
    if (!fs.existsSync(FALLBACK)) return;
    const f = open("basic.pdf", true);
    expect(f.planTextBox("備註：已付款").font).toBe("Noto Sans TC");
    f.addObject(0, { kind: "text", x: 72, y: 500, text: "備註：已付款 OK", size: 12, color: [0, 0, 0] });
    expect(textOf(f.save())).toContain("備註：已付款 OK");
  });

  it("旋轉 90 度的頁面：文字在畫面上是橫的、在點的位置", () => {
    const e = open("rotated.pdf");
    e.addObject(0, { kind: "text", x: 50, y: 60, text: "Stamp", size: 20, color: [1, 0, 0] });
    const l = lines(e.save()).find(x => x.text.includes("Stamp"))!;
    expect(l.bbox.w).toBeGreaterThan(l.bbox.h);
    expect(Math.abs(l.bbox.x - 50)).toBeLessThan(2);
    expect(Math.abs(l.bbox.y - 60)).toBeLessThan(6);
  });

  it("量文字方塊大小", () => {
    const e = open("basic.pdf");
    const m = e.measureTextBox("AB\nABCD", 10);
    expect(m.width).toBeGreaterThan(20); expect(m.width).toBeLessThan(35);
    expect(m.height).toBeCloseTo(10 * 1.25 + 11.5, 1);
  });
});

describe("圖形與圖片", () => {
  it("白底遮蓋、半透明螢光筆、畫筆", () => {
    const e = open("basic.pdf");
    const s = e.getSpans(0).find(x => x.text.includes("報價單"))!;
    const [x0, y0, x1, y1] = s.bbox;
    e.addObject(0, { kind: "rect", rect: [x0 - 1, y0 - 1, x1 + 1, y1 + 1], color: [1, 1, 1] });
    e.addObject(0, { kind: "rect", rect: [300, 600, 400, 620], color: [1, 0.9, 0], opacity: 0.4, multiply: true });
    e.addObject(0, { kind: "ink", paths: [[[100, 700], [200, 700]], [[150, 680]]], color: [0, 0.5, 0], width: 4 });
    const out = e.save();
    expect(colorAt(out, (x0 + x1) / 2, (y0 + y1) / 2)).toEqual([255, 255, 255]);
    const hl = colorAt(out, 350, 610);
    expect(hl[2]).toBeLessThan(200); expect(hl[0]).toBeGreaterThan(230); // 淡黃色
    expect(near(colorAt(out, 150, 700), [0, 128, 0], 40)).toBe(true);
    expect(near(colorAt(out, 150, 680), [0, 128, 0], 60)).toBe(true); // 單點也畫得出來
  });

  it("形狀：方框、橢圓只有框線，直線、箭頭（實心箭頭），可以移動", () => {
    const e = open("basic.pdf");
    e.addObject(0, { kind: "shape", shape: "rect", a: [100, 500], b: [200, 560], color: [1, 0, 0], width: 3 });
    e.addObject(0, { kind: "shape", shape: "ellipse", a: [300, 500], b: [400, 560], color: [0, 0, 1], width: 3 });
    e.addObject(0, { kind: "shape", shape: "line", a: [100, 650], b: [200, 650], color: [0, 0.5, 0], width: 4 });
    const arrow = e.addObject(0, { kind: "shape", shape: "arrow", a: [300, 700], b: [400, 700], color: [0, 0, 0], width: 2 });
    let out = e.save();
    expect(near(colorAt(out, 100, 530), [255, 0, 0])).toBe(true);    // 方框左邊
    expect(colorAt(out, 150, 530)).toEqual([255, 255, 255]);          // 方框裡面不填色
    expect(near(colorAt(out, 300, 530), [0, 0, 255])).toBe(true);    // 橢圓最左點
    expect(near(colorAt(out, 350, 500), [0, 0, 255])).toBe(true);    // 橢圓最上點
    expect(colorAt(out, 350, 530)).toEqual([255, 255, 255]);
    expect(colorAt(out, 302, 502)).toEqual([255, 255, 255]);          // 橢圓不是方框
    expect(near(colorAt(out, 150, 650), [0, 128, 0], 40)).toBe(true);
    expect(colorAt(out, 350, 702.5)).toEqual([255, 255, 255]);        // 線寬 2：線的上下是白的
    expect(near(colorAt(out, 393, 702.5), [0, 0, 0], 60)).toBe(true); // 箭頭的頭比線粗
    const info = e.listObjects(0).find(o => o.oid === arrow)!;
    expect(info.kind).toBe("shape");
    expect(info.rect[0]).toBeLessThan(300); expect(info.rect[2]).toBeGreaterThan(400);
    // 移動：整個往下 50
    const r = info.rect;
    e.moveObject(arrow, [r[0], r[1] + 50, r[2], r[3] + 50]);
    out = e.save();
    expect(colorAt(out, 350, 700)).toEqual([255, 255, 255]);
    expect(near(colorAt(out, 350, 750), [0, 0, 0], 40)).toBe(true);
  });

  it("塗黑：底下的文字真的被刪掉", () => {
    const e = open("basic.pdf");
    const s = e.getSpans(0).find(x => x.text.includes("報價單"))!;
    e.addObject(0, { kind: "redact", rects: [s.bbox] });
    const out = e.save();
    expect(textOf(out)).not.toContain("報價單");
    const [x0, y0, x1, y1] = s.bbox;
    expect(near(colorAt(out, (x0 + x1) / 2, (y0 + y1) / 2), [0, 0, 0], 10)).toBe(true);
  });

  it("插入圖片（簽名）：位置與方向正確", () => {
    // 上半紅、下半藍
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 40], false);
    const px = pix.getPixels();
    for (let i = 0; i < 1600; i++) { const top = i < 800; px[i * 3] = top ? 255 : 0; px[i * 3 + 1] = 0; px[i * 3 + 2] = top ? 0 : 255; }
    const png = pix.asPNG().slice(); pix.destroy();
    for (const f of ["basic.pdf", "rotated.pdf"]) {
      const e = open(f);
      e.addObject(0, { kind: "image", rect: [100, 100, 200, 200], bytes: png });
      const out = e.save();
      expect(near(colorAt(out, 150, 120), [255, 0, 0])).toBe(true);
      expect(near(colorAt(out, 150, 180), [0, 0, 255])).toBe(true);
      expect(colorAt(out, 90, 150)).not.toEqual([255, 0, 0]);
    }
  });

  it("不是圖片 → 錯誤且不改文件", () => {
    const e = open("basic.pdf");
    expect(() => e.addObject(0, { kind: "image", rect: [0, 0, 10, 10], bytes: new Uint8Array([1, 2, 3]) })).toThrow();
    expect(e.canUndo).toBe(false);
  });
});

describe("復原／重做", () => {
  it("存檔前後都能復原新物件，並與改字混用", () => {
    const e = open("basic.pdf");
    e.addObject(0, { kind: "text", x: 300, y: 400, text: "First", size: 12, color: [0, 0, 0] });
    e.addObject(0, { kind: "text", x: 300, y: 450, text: "Second", size: 12, color: [0, 0, 0] });
    let out = e.save();
    expect(textOf(out)).toContain("Second");
    e.undo();
    out = e.save();
    expect(textOf(out)).toContain("First");
    expect(textOf(out)).not.toContain("Second");
    e.redo();
    expect(textOf(e.save())).toContain("Second");
    e.undo(); e.undo();
    expect(textOf(e.save())).not.toContain("First");
    expect(e.canUndo).toBe(false);
  });
});

describe("改字保留範圍內的線條", () => {
  it("底線與穿過的表格框線改字後仍在", () => {
    const doc = new mupdf.PDFDocument();
    const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
    const res = doc.newDictionary(); const fd = doc.newDictionary(); fd.put("F1", font); res.put("Font", fd);
    // 文字基線 y=700（PDF 座標），底線在 697；一條垂直框線 x=150 從上到下穿過文字
    const content = "BT /F1 14 Tf 100 700 Td (Hello World) Tj ET\n0 0 0 rg 100 696.5 80 1 re f\n0 0 0 RG 1 w 150 680 m 150 720 l S";
    doc.insertPage(-1, doc.addPage([0, 0, 400, 842], 0, res, content));
    const src = doc.saveToBuffer("").asUint8Array().slice();
    const e = new PdfEditorEngine();
    e.open(src);
    const line = e.getLines(0).find(l => l.text.includes("Hello"))!;
    e.applyLineEdit(0, line.id, { text: "Hello Earth", bg: [1, 1, 1] });
    const out = e.save();
    expect(textOf(out)).toContain("Hello Earth");
    // 底線（頁面座標 y≈145）、框線（x=150）的像素要和原檔一樣，不能被底色蓋成白色
    for (const [x, y] of [[140, 144], [140, 145], [170, 145], [150, 140], [150, 130]]) {
      const before = colorAt(src, x, y), after = colorAt(out, x, y);
      expect(before[0], `原檔 ${x},${y}`).toBeLessThan(200);
      expect(Math.abs(after[0] - before[0]), `${x},${y}`).toBeLessThan(30);
    }
  });
});

describe("Word 的外框粗體（2 Tr + 線寬）改字後不變粗", () => {
  it("改第一行後，第二行的外框線寬保持原樣", () => {
    const doc = new mupdf.PDFDocument();
    const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
    const res = doc.newDictionary(); const fd = doc.newDictionary(); fd.put("F1", font); res.put("Font", fd);
    // 仿 Word：每段文字各自 q…Q，BT 裡設 2 Tr（填色＋外框）與很細的線寬
    const content = [
      "q BT /F1 20 Tf 1 0 0 1 60 760 Tm 2 Tr 0.3 w 0 g 0 G (First line here) Tj ET Q",
      "q BT /F1 20 Tf 1 0 0 1 60 720 Tm 2 Tr 0.3 w 0 g 0 G (Second line stays) Tj ET Q",
    ].join("\n");
    doc.insertPage(-1, doc.addPage([0, 0, 400, 842], 0, res, content));
    const src = doc.saveToBuffer("").asUint8Array().slice();
    const e = new PdfEditorEngine();
    e.open(src);
    const first = e.getLines(0).find(l => l.text.includes("First"))!;
    e.applyLineEdit(0, first.id, { text: "First line ereh" });
    const out = e.save();
    // 第二行（頁面座標 y≈105–125）逐像素比對
    const px = (b: Uint8Array) => { const p = mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false); return { w: p.getWidth(), d: p.getPixels().slice() }; };
    const a = px(src), b = px(out);
    let diff = 0;
    for (let y = 100; y < 130; y++) for (let x = 0; x < a.w; x++) if (Math.abs(a.d[y * a.w + x] - b.d[y * a.w + x]) > 40) diff++;
    expect(diff).toBe(0);
    expect(textOf(out)).toContain("First line ereh");
  });
});

describe("備援字型寫入的字，複製／搜尋時是原本的字（不是相容表意字）", () => {
  it("改字與文字方塊：利、金、年 讀回來是標準字碼", () => {
    if (!fs.existsSync(FALLBACK)) return;
    const e = open("basic.pdf", true);
    const line = e.getLines(0).find(l => l.text.includes("交貨"))!;
    e.applyLineEdit(0, line.id, { text: "交貨利金年" });
    e.addObject(0, { kind: "text", x: 300, y: 600, text: "利率\n金年", size: 14, color: [0, 0, 0] });
    const t = textOf(e.save());
    expect(t).toContain("交貨利金年");
    expect(t).toContain("利率");
    expect(t).toContain("金年");
    expect(t).not.toMatch(/[\uf900-\ufaff]/);
  });
});

describe("需要複雜排版的文字：明確拒絕，不畫出錯的字", () => {
  it("改成阿拉伯文、泰文、印地文 → unsupported-script；文字方塊同樣", () => {
    const e = open("basic.pdf", true);
    const line = e.getLines(0).find(l => l.text.includes("Total"))!;
    for (const text of ["Total: مرحبا", "Total: สวัสดี", "Total: नमस्ते"]) {
      expect(e.planLineEdit(0, line.id, text).unsupported).toBe("script");
      expect(() => e.applyLineEdit(0, line.id, { text })).toThrow(expect.objectContaining({ code: "unsupported-script" }));
    }
    expect(e.planTextBox("שלום").unsupported).toBe("script");
    expect(() => e.addObject(0, { kind: "text", x: 50, y: 50, text: "שלום", size: 12, color: [0, 0, 0] })).toThrow(expect.objectContaining({ code: "unsupported-script" }));
    expect(e.canUndo).toBe(false);
    // 越南文（拉丁字母＋附加符號）不受影響
    expect(e.planLineEdit(0, line.id, "Tổng: 1,200 USD").unsupported).toBeUndefined();
  });
});

describe("上一步之後再加入（MuPDF 字型／圖片快取指向已撤銷的物件）", () => {
  it("加中文文字 → 上一步 → 再加：字型物件存在、文字讀得到；之後的操作也不受影響", () => {
    const e = open("basic.pdf", true);
    e.addObject(0, { kind: "text", x: 300, y: 500, text: "你好世界", size: 14, color: [0, 0, 0] });
    e.undo();
    e.addObject(0, { kind: "text", x: 300, y: 500, text: "你好世界", size: 14, color: [0, 0, 0] });
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 16, 16], false); pix.clear(60);
    const png = new Uint8Array(pix.asPNG());
    e.addObject(0, { kind: "image", rect: [100, 600, 140, 640], bytes: png });
    e.undo();
    e.addObject(0, { kind: "image", rect: [100, 600, 140, 640], bytes: png });
    e.addObject(0, { kind: "rect", rect: [100, 650, 200, 670], color: [1, 0.9, 0.3], opacity: 0.4, multiply: true });
    const out = e.save();
    expect(textOf(out)).toContain("你好世界");
    // 頁面上用到的字型、圖片都真的存在（不是指向撤銷掉的物件）
    const d = docOf(out).asPDF()!;
    const res = (d.loadPage(0) as mupdf.PDFPage).getObject().get("Resources");
    const dangling: string[] = [];
    for (const cat of ["Font", "XObject"]) {
      const dict = res.get(cat);
      if (dict.isNull()) continue;
      dict.forEach((v: mupdf.PDFObject, k: string | number) => { const o = v.resolve(); if (!o || o.isNull()) dangling.push(`${cat}/${k}`); });
    }
    expect(dangling).toEqual([]);
    expect(near(colorAt(out, 120, 620), [60, 60, 60])).toBe(true);
  });
});

describe("加文字：沿用文件裡的字型", () => {
  const fontsOf = (b: Uint8Array) => {
    const out: { text: string; font: string }[] = [];
    for (const blk of JSON.parse(docOf(b).loadPage(0).toStructuredText("").asJSON()).blocks)
      for (const l of blk.lines ?? []) out.push({ text: l.text, font: l.font.name });
    return out;
  };
  it("列出文件字型（常用的在前），用其中一套寫新字：字型和原文完全相同", () => {
    const e = open("basic.pdf");
    const fonts = e.docFonts();
    expect(fonts.length).toBeGreaterThan(1);
    expect(fonts[0].chars).toBeGreaterThanOrEqual(fonts[1].chars);
    const total = e.getSpans(0).find(s => s.text.includes("Total"))!;
    const f = fonts.find(x => x.name === total.baseFont)!;
    expect(f.sample).toContain("Total");
    expect(e.planTextBox("Total 1,200", false, f.name)).toMatchObject({ exact: true });
    e.addObject(0, { kind: "text", x: 100, y: 600, text: "Total 1,200", size: 14, color: [0, 0, 0], font: f.name });
    const out = e.save();
    const orig = fontsOf(load("basic.pdf")).find(l => l.text.includes("Total"))!.font;
    const added = fontsOf(out).find(l => l.text.includes("Total 1,200") && !l.text.includes("USD"))!;
    expect(added.font).toBe(orig);
  });
  it("文件字型裡沒有的字：改用風格最接近的替代字型，並回報缺哪些字", () => {
    const e = open("basic.pdf", true);
    const total = e.getSpans(0).find(s => s.text.includes("Total"))!;
    const p = e.planTextBox("Total 你好", false, total.baseFont);
    expect(p.exact).toBe(false);
    expect(p.substitute?.missing).toContain("你");
    const oid = e.addObject(0, { kind: "text", x: 100, y: 650, text: "Total 你好", size: 14, color: [0, 0, 0], font: total.baseFont });
    expect(textOf(e.save())).toContain("你好");
    const r = e.listObjects(0).find(o => o.oid === oid)!.rect;
    expect(r[2] - r[0]).toBeGreaterThan(40);
  });
  it("沒有備援字型、文件字型又沒有那些字 → 回報缺字（介面會先下載替代字型）", () => {
    const e = open("basic.pdf");
    const total = e.getSpans(0).find(s => s.text.includes("Total"))!;
    expect(e.planTextBox("你好", false, total.baseFont).missing).toContain("你");
  });
});
