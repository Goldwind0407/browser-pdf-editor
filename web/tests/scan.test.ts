import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, type Rect } from "../src/core/engine";
import { matchInk, matchInkDetail } from "../src/core/scan";

// fixtures/scan.pdf（tests/make_scan.py）：200 dpi 的 JPEG 掃描（偏黃紙張＋雜點），只有圖、沒有文字層。
// scan.json：每一行的正確答案（墨跡外框、字級、基線、起點、黑體／明體／楷書、粗體）。
// scan_ocr.pdf：同一張圖再加上看不見的文字層（GlyphLessFont），模擬已經 OCR 過的檔案。
const FIX = path.join(__dirname, "fixtures");
interface Truth { text: string; ink: Rect; size: number; kind: "sans" | "serif" | "kai"; bold: boolean; baseline: number; x: number; spacing: number; rule: boolean }
const truth: Truth[] = JSON.parse(fs.readFileSync(path.join(FIX, "scan.json"), "utf8"));
const inks = truth.map(t => t.ink);
const line = (start: string) => truth.find(t => t.text.startsWith(start))!;
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", f)));
function open(file: string | Uint8Array = "scan.pdf") {
  const e = new PdfEditorEngine();
  e.open(typeof file === "string" ? new Uint8Array(fs.readFileSync(path.join(FIX, file))) : file);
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

  it("頁面上的圖片範圍：掃描檔是一整頁的圖", () => {
    const e = open();
    const boxes = e.imageBoxes(0);
    expect(boxes).toHaveLength(1);
    const [x0, y0, x1, y1] = boxes[0];
    expect(x0).toBeLessThan(1); expect(y0).toBeLessThan(1);
    expect(x1).toBeGreaterThan(590); expect(y1).toBeGreaterThan(835);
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

describe("改字時沒改到的字留在原位", () => {
  // 一行明體字、詞和詞之間多空 0.4 個字（像日文講義的分詞書寫），畫成 300 dpi 的圖（沒有文字層）
  const F = new mupdf.Font("Noto Serif TC", font("NotoSerifTC-Regular.ttf"));
  const SIZE = 12, BASE = 100, GAP = 0.4 * SIZE;
  const words = ["我們", "明天", "要去", "台北"];
  const orig = words.join("");
  const adv = (ch: string) => F.advanceGlyph(F.encodeCharacter(ch.codePointAt(0)!)) * SIZE;
  const X: number[] = [];
  { let x = 60; for (const w of words) { for (const ch of w) { X.push(x); x += adv(ch); } x += GAP; } }
  // 第二行（scanDoc(true) 才有）：有第一行沒有的「後」
  const LINE2 = "後天再說吧", BASE2 = 150;
  const X2: number[] = [];
  { let x = 60; for (const ch of LINE2) { X2.push(x); x += adv(ch); } }
  const box2: Rect = [X2[0] - 1, BASE2 - SIZE * 0.95, X2.at(-1)! + SIZE + 1, BASE2 + SIZE * 0.2];
  const DPI = 300 / 72;
  /** mark：畫好的圖上再改幾個像素（RGB、每列 stride 位元組） */
  /**
   * off：圖放的位置（Canva 這類檔案的圖常放在非整數位置）；
   * other：頁上再放一張更大、解析度不同的圖（在頁面外，不蓋到字）：一頁好幾張圖時要對齊字底下那一張
   */
  function scanDoc(two = false, mark?: (px: Uint8ClampedArray, stride: number) => void, off: [number, number] = [0, 0], other = false): Uint8Array {
    const src = new mupdf.PDFDocument();
    const res = src.addObject({ Font: { F1: src.addFont(F) } });
    const hex = (ch: string) => F.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0");
    const ops = [...orig].map((ch, k) => `BT /F1 ${SIZE} Tf ${X[k]} ${200 - BASE} Td <${hex(ch)}> Tj ET`)
      .concat(two ? [...LINE2].map((ch, k) => `BT /F1 ${SIZE} Tf ${X2[k]} ${200 - BASE2} Td <${hex(ch)}> Tj ET`) : []).join(" ");
    src.insertPage(-1, src.addPage([0, 0, 400, 200], 0, res, ops));
    const pix = src.loadPage(0).toPixmap(mupdf.Matrix.scale(DPI, DPI), mupdf.ColorSpace.DeviceRGB, false);
    mark?.(pix.getPixels(), pix.getStride());
    const doc = new mupdf.PDFDocument();
    const big = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 700, 420], false);
    big.clear(255);
    const res2 = doc.addObject({ XObject: { Im0: doc.addImage(new mupdf.Image(pix)), ...(other ? { Im1: doc.addImage(new mupdf.Image(big)) } : {}) } });
    doc.insertPage(-1, doc.addPage([0, 0, 400, 200], 0, res2, `q 400 0 0 200 ${off[0]} ${off[1]} cm /Im0 Do Q` + (other ? " q 500 0 0 300 0 -400 cm /Im1 Do Q" : "")));
    return doc.saveToBuffer("").asUint8Array().slice();
  }
  const box: Rect = [X[0] - 1, BASE - SIZE * 0.95, X.at(-1)! + SIZE + 1, BASE + SIZE * 0.2];
  /** 存檔後新字每個字的原點 x */
  const origins = (out: Uint8Array) => {
    const xs: number[] = [];
    const d = mupdf.Document.openDocument(out, "application/pdf");
    d.loadPage(0).toStructuredText("preserve-whitespace").walk({ onChar(_c: string, o: mupdf.Point) { xs.push(o[0]); } });
    d.destroy();
    return xs;
  };

  it("把墨跡對回每個字：一個字分成兩段（左右兩半）也對得起來；兩個字黏在一起也切得開；差太多就放棄", () => {
    expect(matchInk([[0, 10], [12, 14], [15, 22], [30, 40]], [10, 10, 10], 10)).toEqual([[0, 10], [12, 22], [30, 40]]);
    // 第 2、3 個字黏成一段：依預期寬度比例切開，標成 merged（留在原位可以，不拿去別處畫）
    expect(matchInkDetail([[0, 10], [12, 27], [30, 40]], [10, 5, 10, 10], 10)).toEqual({
      ink: [[0, 10], [12, 17], [17, 27], [30, 40]], merged: [false, true, true, false],
    });
    // 能分開對就不切
    expect(matchInkDetail([[0, 10], [12, 22], [24, 34]], [10, 10, 10], 10)?.merged).toEqual([false, false, false]);
    expect(matchInk([[0, 50]], [10, 10], 10)).toBeNull();
  });

  it("換掉中間一個詞（字數一樣）：每個字都在原本的位置，詞和詞的空隙不變", () => {
    const e = open(scanDoc());
    const look = e.scanLook(0, box, []);
    const p = e.planScan(0, { look, orig, text: "我們後天要去台北" });
    expect(p.xs).toHaveLength(8);
    p.xs!.forEach((x, k) => expect(Math.abs(x - X[k]), `第 ${k} 個字`).toBeLessThan(0.3));
    // 寫進 PDF 的字也在這些位置（TJ）
    e.applyScan(0, { look, orig, text: "我們後天要去台北" });
    origins(e.save()).forEach((x, k) => expect(Math.abs(x - X[k]), `第 ${k} 個字`).toBeLessThan(0.3));
  });

  it("換成比較長的詞：前面的字不動，後面的字整段往後移，詞和詞的空隙還在", () => {
    const e = open(scanDoc());
    const look = e.scanLook(0, box, []);
    const p = e.planScan(0, { look, orig, text: "我們下星期要去台北" });
    const xs = p.xs!;
    expect(xs).toHaveLength(9);
    for (const k of [0, 1, 2]) expect(Math.abs(xs[k] - X[k])).toBeLessThan(0.3);
    // 多一個字：後面「要去台北」往後移一個字寬
    for (let k = 0; k < 4; k++) expect(Math.abs(xs[5 + k] - (X[4 + k] + adv("下")))).toBeLessThan(0.4);
    // 刪掉一個詞：後面的詞接在前一個詞後面，中間還是空一個詞間距
    const del = e.planScan(0, { look, orig, text: "我們要去台北" }).xs!;
    expect(Math.abs(del[1] - X[1])).toBeLessThan(0.3);
    expect(Math.abs(del[2] - (X[1] + adv("們") + GAP))).toBeLessThan(0.4);
  });

  /** 頁面內容（所有內容串流接起來） */
  const pageOps = (bytes: Uint8Array) => {
    const d = mupdf.Document.openDocument(bytes, "application/pdf");
    let s = "";
    const c = (d.loadPage(0) as mupdf.PDFPage).getObject().get("Contents");
    if (c.isArray()) c.forEach(v => { s += v.readStream().asString(); }); else s = c.readStream().asString();
    d.destroy();
    return s;
  };

  it("改成這一頁別處有的字：用原圖那個字的樣子畫（連原圖上的小污點都一樣），文字只有一份", () => {
    // 第二行的「後」字裡面空白的地方點一個黑點（字型寫出來的「後」不會有）
    let dot: [number, number] = [0, 0];
    const doc = scanDoc(true, (px, stride) => {
      const white = (x: number, y: number, r: number) => {
        for (let v = y - r; v <= y + r; v++) for (let u = x - r; u <= x + r; u++) for (let c = 0; c < 3; c++) if (px[v * stride + u * 3 + c] < 220) return false;
        return true;
      };
      const x0 = Math.round(X2[0] * DPI), x1 = Math.round((X2[0] + adv("後")) * DPI);
      const y0 = Math.round((BASE2 - SIZE * 0.8) * DPI), y1 = Math.round(BASE2 * DPI);
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      let best: [number, number] | null = null;
      for (let y = y0 + 4; y < y1 - 4; y++) for (let x = x0 + 4; x < x1 - 4; x++) {
        if (!white(x, y, 4)) continue;
        if (!best || Math.hypot(x - cx, y - cy) < Math.hypot(best[0] - cx, best[1] - cy)) best = [x, y];
      }
      expect(best, "「後」裡面要有空白的地方").not.toBeNull();
      const [bx, by] = best!;
      for (let v = by - 1; v <= by + 1; v++) for (let u = bx - 1; u <= bx + 1; u++) for (let c = 0; c < 3; c++) px[v * stride + u * 3 + c] = 0;
      dot = [bx / DPI, by / DPI];
    });
    const e = open(doc);
    const look = e.scanLook(0, box, [box2]);
    const req = { look, orig, text: "我們後天要去台北", sources: [{ line: box2, text: LINE2 }] };
    const p = e.planScan(0, req);
    // 每個字都用原圖的字形：沒改到的字用自己的，「後」借第二行的
    expect(p.glyphs?.map(Boolean)).toEqual(Array(8).fill(true));
    e.applyScan(0, req);
    const out = e.save();
    // 搜尋、複製得到新字，而且只有一份（畫上去的字形不是文字，文字是看不見的那一層）
    expect(textOf(out).replace(/\s/g, "")).toBe("我們後天要去台北");
    expect(pageOps(out)).toMatch(/3 Tr/);
    // 第一行新的「後」同一個位置也有那個黑點
    const at: Rect = [p.xs![2] + (dot[0] - X2[0]) - 0.8, BASE + (dot[1] - BASE2) - 0.8, p.xs![2] + (dot[0] - X2[0]) + 0.8, BASE + (dot[1] - BASE2) + 0.8];
    expect(darkCount(gray(out, at, DPI), 100)).toBeGreaterThan(2);
  });

  it("原圖裡沒有的字用相近字型寫（看得見），其他字照樣用原圖的", () => {
    const e = open(scanDoc(true));
    const look = e.scanLook(0, box, [box2]);
    const req = { look, orig, text: "我們下週要去台北", sources: [{ line: box2, text: LINE2 }] };
    const p = e.planScan(0, req);
    expect(p.glyphs?.map(Boolean)).toEqual([true, true, false, false, true, true, true, true]);
    e.applyScan(0, req);
    const out = e.save();
    expect(textOf(out).replace(/\s/g, "")).toBe("我們下週要去台北");
    // 「下週」有寫出來（看得見的字）
    expect(darkCount(gray(out, [X[2], BASE - SIZE, X[4] - GAP, BASE + 2]))).toBeGreaterThan(20);
  });

  it("圖放在非整數位置、橫直解析度不同、頁上還有別張圖：補丁對齊字底下那張圖的像素格，沒改到的字和原圖像素一模一樣（不會變糊）", () => {
    const off: [number, number] = [0.37, -0.29];
    const before = scanDoc(false, undefined, off, true);
    const e = open(before);
    const look = e.scanLook(0, box, []);
    const req = { look, orig, text: "我們後天要去台北" };
    expect(e.planScan(0, req).glyphs?.[0]).toBeTruthy();
    e.applyScan(0, req);
    const after = e.save();
    // 原圖（1667×834 像素放在 400×200 pt：橫直每 pt 像素數不一樣）和存出來的補丁圖
    const imageOf = (bytes: Uint8Array, pick: (name: string) => boolean) => {
      const d = mupdf.Document.openDocument(bytes, "application/pdf") as mupdf.PDFDocument;
      const xo = (d.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("XObject");
      let found: mupdf.PDFObject | null = null;
      xo.forEach((v: mupdf.PDFObject, k: string | number) => { if (!found && pick(String(k))) found = v; });
      const pix = d.loadImage(found!).toPixmap();
      return { w: pix.getWidth(), h: pix.getHeight(), n: pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0), stride: pix.getStride(), data: pix.getPixels().slice() };
    };
    const O = imageOf(before, k => k === "Im0"), P = imageOf(after, k => k.startsWith("EdImg"));
    const sx = O.w / 400, sy = O.h / 200;
    // 補丁左上角在原圖的第幾個像素（原圖左上角在頁面 (0.37, 0.29)）
    const ix = (look.rect[0] - off[0]) * sx, iy = (look.rect[1] + off[1]) * sy;
    expect(Math.abs(ix - Math.round(ix)), "補丁對在原圖的像素邊界上").toBeLessThan(0.01);
    expect(Math.abs(iy - Math.round(iy))).toBeLessThan(0.01);
    expect(P.w).toBe(Math.round((look.rect[2] - look.rect[0]) * sx));
    // 沒改到的「我們」、「要去台北」：補丁上的像素和原圖同一個位置的像素一樣；錯開一個像素就差很多（區域裡真的有字）
    const diff = (x0: number, x1: number, shift: number) => {
      let sum = 0, n = 0;
      for (let y = 3; y < P.h - 3; y++) for (let x = x0; x < x1; x++) {
        sum += Math.abs(P.data[y * P.stride + x * P.n] - O.data[(y + Math.round(iy)) * O.stride + (x + Math.round(ix) + shift) * O.n]); n++;
      }
      return sum / n;
    };
    for (const [a, b] of [[X[0] - 1, X[2] - 1], [X[4] - 1, X.at(-1)! + SIZE]]) {
      const x0 = Math.round((a - look.rect[0]) * sx), x1 = Math.round((b - look.rect[0]) * sx);
      expect(diff(x0, x1, 0)).toBeLessThan(0.5);
      expect(diff(x0, x1, 1)).toBeGreaterThan(5);
    }
  });

  it("使用者自己選了風格：整行用字型寫，不混用原圖的字形", () => {
    const e = open(scanDoc(true));
    const look = e.scanLook(0, box, [box2]);
    const p = e.planScan(0, { look, orig, text: "我們後天要去台北", kind: "serif", bold: false, sources: [{ line: box2, text: LINE2 }] });
    expect(p.glyphs).toBeUndefined();
  });

  it("使用者改了字級：不照原字位置排（照平均字距）", () => {
    const e = open(scanDoc());
    const p = e.planScan(0, { look: e.scanLook(0, box, []), orig, text: "我們後天要去台北", size: 14 });
    expect(p.xs).toBeUndefined();
  });
});
