import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as mupdf from "mupdf";
import { boxesFromProb, ctcDecode, estimateSkew, findMetadata, PaddleOcr, rotate90, simplifiedFix, toTensorBGR } from "../src/core/paddle-ocr";
import { linesToText, readingOrder } from "../src/core/paddle-text";
import { applyLayers, type OcrLayer } from "../src/core/ocr";
import { openPdf } from "../src/core/ops";

describe("PaddleOCR 前後處理（不需模型檔）", () => {
  it("CTC 解碼：去掉空白（0）與連續重複", () => {
    const chars = ["", "a", "b", "c"];
    // 每一步 4 類的分數：a a _ a b b _ c
    const seq = [1, 1, 0, 1, 2, 2, 0, 3];
    const logits = new Float32Array(seq.length * 4);
    seq.forEach((c, t) => { logits[t * 4 + c] = 0.9; });
    expect(ctcDecode(logits, seq.length, 4, chars)).toEqual({ text: "aabc", score: expect.closeTo(0.9, 5) });
  });

  it("繁體中文／日文：只在簡體出現的字改成候選字裡分數最高的（題、図）；繁體、日文本來就用的字（后、学）不改", () => {
    const chars = ["", "题", "題", "图", "圖", "図", "后", "後", "学", "學"];
    const fix = simplifiedFix(chars);
    expect(fix.get(1)).toEqual([2]);
    expect(fix.get(3)?.sort()).toEqual([4, 5]);
    expect(fix.has(6)).toBe(false);
    expect(fix.has(8)).toBe(false);
    // 第一步：题 0.7、題 0.2；第二步：图 0.6、図 0.3、圖 0.05（日文的寫法分數比較高）；第三步：后
    const logits = new Float32Array(3 * chars.length);
    logits[1] = 0.7; logits[2] = 0.2;
    logits[chars.length + 3] = 0.6; logits[chars.length + 5] = 0.3; logits[chars.length + 4] = 0.05;
    logits[2 * chars.length + 6] = 0.9;
    expect(ctcDecode(logits, 3, chars.length, chars, fix)).toEqual({ text: "題図后", score: expect.closeTo(0.733, 2) });
    expect(ctcDecode(logits, 3, chars.length, chars).text).toBe("题图后");
  });

  it("機率圖 → 文字框：門檻、平均機率、往外擴；雜點不算", () => {
    const w = 40, h = 20, p = new Float32Array(w * h);
    for (let y = 5; y < 10; y++) for (let x = 5; x < 30; x++) p[y * w + x] = 0.9; // 一行字
    p[15 * w + 35] = 0.9; // 雜點
    const boxes = boxesFromProb(p, w, h);
    expect(boxes).toHaveLength(1);
    const [x0, y0, x1, y1] = boxes[0];
    // 膨脹讓外框多 1 格；再依面積／周長往外擴（26×6×1.6／64 ≈ 3.9）
    expect(x0).toBeLessThan(5); expect(y0).toBeLessThan(5); expect(x1).toBeGreaterThan(30); expect(y1).toBeGreaterThan(10);
    expect(x0).toBeCloseTo(5 - 3.9, 0);
  });

  it("縮放成 BGR 正規化的張量：白 → 1，黑 → -1，紅色在第三個平面", () => {
    const data = new Uint8Array([255, 0, 0, 255, 255, 255, 0, 0, 0, 255, 255, 255]);
    const t = toTensorBGR({ data, width: 2, height: 2, channels: 3 }, 0, 0, 2, 2, 2, 2);
    // 第一個像素是紅色：B=-1、G=-1、R=1
    expect([t[0], t[4], t[8]]).toEqual([-1, -1, 1]);
    expect([t[1], t[5], t[9]]).toEqual([1, 1, 1]);
    expect([t[2], t[6], t[10]]).toEqual([-1, -1, -1]);
  });

  it("從 ONNX 的 metadata_props 讀字典", () => {
    const enc = new TextEncoder();
    const str = (field: number, s: string) => { const b = enc.encode(s); return [field * 8 + 2, b.length, ...b]; };
    const entry = [...str(1, "character"), ...str(2, "甲\n乙")];
    // 前面放一個別的欄位（ir_version＝7，varint）
    const model = new Uint8Array([8, 7, 14 * 8 + 2, entry.length, ...entry]);
    expect(findMetadata(model, "character")).toBe("甲\n乙");
    expect(findMetadata(model, "other")).toBeNull();
  });
});

describe("閱讀順序與文字檔", () => {
  it("同一列的欄位由左往右排在一起；列由上往下", () => {
    const L = (text: string, x0: number, y0: number, x1: number, y1: number) => ({ text, box: [x0, y0, x1, y1] as [number, number, number, number] });
    const lines = [L("日期", 300, 102, 380, 128), L("第二列", 10, 200, 120, 230), L("公司", 10, 100, 120, 130)];
    expect(readingOrder(lines).map(l => l.text)).toEqual(["公司", "日期", "第二列"]);
    expect(linesToText(lines)).toBe("公司 日期\n第二列");
  });
});

/** 真的跑模型（Node 版 onnxruntime-web；模型取自 public/ocr/paddle） */
describe("PaddleOCR 實際辨識＋文字層", () => {
  it("掃描檔辨識後加上文字層：英文、中文都搜尋得到、位置對得上，畫面不變", async () => {
    const MODELS = path.join(__dirname, "../public/ocr/paddle");
    const model = (n: string) => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(MODELS, n))));
    const wasm = new Uint8Array(fs.readFileSync(path.join(__dirname, "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")));
    const engine = await PaddleOcr.create(model("PP-OCRv6_det_small.onnx.gz"), model("PP-OCRv6_rec_small.onnx.gz"), { binary: wasm });
    const OCR = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "ocr.pdf")));
    const src = openPdf(OCR);
    const layers: OcrLayer[] = [];
    for (const p of [0, 1]) {
      // 和瀏覽器版相同：畫面看到的方向、300 dpi、RGB
      const pix = src.loadPage(p).toPixmap(mupdf.Matrix.scale(300 / 72, 300 / 72), mupdf.ColorSpace.DeviceRGB, false);
      const img = { data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 as const };
      const lines = await engine.recognize(img);
      layers.push({ page: p, lines: { width: img.width, height: img.height, lines } });
      if (p === 0) {
        const txt = linesToText(lines);
        expect(txt).toContain("Invoice number 2024-117");
        expect(txt).toContain("台北市信義區");
      }
    }
    await engine.release();
    const out = applyLayers(OCR, layers);
    const d = mupdf.Document.openDocument(out, "application/pdf");
    for (const p of [0, 1]) {
      const t = d.loadPage(p).toStructuredText("").asText();
      expect(t.replace(/\s+/g, "")).toContain("Invoicenumber2024-117");
      expect(t).toMatch(/台北市信義區/);
      expect(t).toContain("3,480");
    }
    // 第 1 頁：「Invoice」在左上方（原圖 x≈72、y≈100 pt 附近）
    const hit = d.loadPage(0).search("Invoice", "")[0][0];
    expect(Math.min(hit[0], hit[4])).toBeGreaterThan(55); expect(Math.min(hit[0], hit[4])).toBeLessThan(90);
    expect(Math.min(hit[1], hit[3])).toBeGreaterThan(80); expect(Math.min(hit[1], hit[3])).toBeLessThan(125);
    // 第 2 頁（/Rotate 90 轉正的掃描）：畫面上一樣在左上方、是橫的
    const q = d.loadPage(1).search("Invoice", "")[0][0];
    const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
    expect(Math.min(...xs)).toBeGreaterThan(55); expect(Math.min(...xs)).toBeLessThan(90);
    expect(Math.min(...ys)).toBeGreaterThan(80); expect(Math.min(...ys)).toBeLessThan(125);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(Math.max(...ys) - Math.min(...ys));
    // 文字層看不見：渲染結果與原檔相同
    const render = (bytes: Uint8Array) => { const pix = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceGray, false); return Buffer.from(pix.getPixels()); };
    expect(render(out).equals(render(OCR))).toBe(true);
  }, 120_000);
});

describe("傾斜的掃描：先估角度轉正（B2、S2）", () => {
  /** 幾行黑色長條（代表文字行）轉 deg 度畫出來 */
  function skewedPage(deg: number) {
    const doc = new mupdf.PDFDocument();
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const bars = [0, 1, 2, 3, 4, 5].map(k => `0 g 80 ${700 - k * 60} 420 14 re f`).join(" ");
    // 以頁面中心旋轉（PDF 的 y 向上：畫面上往右下斜＝PDF 裡順時針，角度取負）
    const m = [c, -s, s, c, 297.5 - 297.5 * c - 421 * s, 421 + 297.5 * s - 421 * c].map(v => v.toFixed(5)).join(" ");
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.newDictionary(), `q ${m} cm ${bars} Q`));
    const pix = doc.loadPage(0).toPixmap(mupdf.Matrix.scale(1.5, 1.5), mupdf.ColorSpace.DeviceRGB, false);
    return { data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 as const };
  }
  it("往右下斜 3 度、往右上斜 2 度：估出來的角度差不到 0.3 度；正的頁面是 0", () => {
    expect(Math.abs(estimateSkew(skewedPage(3)) - 3)).toBeLessThan(0.3);
    expect(Math.abs(estimateSkew(skewedPage(-2)) + 2)).toBeLessThan(0.3);
    expect(estimateSkew(skewedPage(0))).toBe(0);
  });
});

describe("頁面方向：倒著、橫躺的掃描自動轉正（12/14 報告 B7）", () => {
  it("整張圖轉 90°／180°／270°：像素位置正確，框換回原圖座標", () => {
    // 3×2 的圖，每個像素的 R 是編號
    const img = { data: new Uint8Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0, 0]), width: 3, height: 2, channels: 3 as const };
    const r = (t: 90 | 180 | 270) => { const o = rotate90(img, t); return { w: o.img.width, h: o.img.height, px: [...o.img.data].filter((_, k) => k % 3 === 0), back: o.back }; };
    // 順時針 90°：左下角（3）到左上
    expect(r(90)).toMatchObject({ w: 2, h: 3, px: [3, 0, 4, 1, 5, 2] });
    expect(r(180).px).toEqual([5, 4, 3, 2, 1, 0]);
    expect(r(270)).toMatchObject({ w: 2, h: 3, px: [2, 5, 1, 4, 0, 3] });
    // 轉 90° 後左上角 1×1 的框（像素 3）在原圖的左下角
    expect(r(90).back([0, 0, 1, 1])).toEqual([0, 1, 1, 2]);
    expect(r(180).back([0, 0, 1, 1])).toEqual([2, 1, 3, 2]);
    expect(r(270).back([0, 0, 1, 1])).toEqual([2, 0, 3, 1]);
  });

  it("倒著（180°）、橫躺（90°）的掃描頁：判斷出方向、文字正確；存檔時頁面轉正，文字層對得上", async () => {
    const MODELS = path.join(__dirname, "../public/ocr/paddle");
    const model = (n: string) => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(MODELS, n))));
    const wasm = new Uint8Array(fs.readFileSync(path.join(__dirname, "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")));
    const engine = await PaddleOcr.create(model("PP-OCRv6_det_small.onnx.gz"), model("PP-OCRv6_rec_small.onnx.gz"), { binary: wasm });
    const src = openPdf(new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "ocr.pdf"))));
    // 掃描檔：第 1 頁的畫面轉 deg 度後當成一張圖放進新的 PDF
    const doc = new mupdf.PDFDocument();
    for (const deg of [180, 90]) {
      const pix = src.loadPage(0).toPixmap(mupdf.Matrix.concat(mupdf.Matrix.scale(150 / 72, 150 / 72), mupdf.Matrix.rotate(deg)), mupdf.ColorSpace.DeviceRGB, false);
      const w = (pix.getWidth() * 72) / 150, hgt = (pix.getHeight() * 72) / 150;
      const res = doc.newDictionary(), xo = doc.newDictionary();
      xo.put("Im0", doc.addImage(new mupdf.Image(pix)));
      res.put("XObject", xo);
      doc.insertPage(-1, doc.addPage([0, 0, w, hgt], 0, res, `q ${w} 0 0 ${hgt} 0 0 cm /Im0 Do Q`));
    }
    const scan = Uint8Array.from(doc.saveToBuffer("").asUint8Array());
    const layers: OcrLayer[] = [];
    for (const [p, turns] of [[0, [180]], [1, [90, 270]]] as [number, number[]][]) {
      const pix = openPdf(scan).loadPage(p).toPixmap(mupdf.Matrix.scale(300 / 72, 300 / 72), mupdf.ColorSpace.DeviceRGB, false);
      const r = await engine.recognizePage({ data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 });
      expect(turns).toContain(r.turn);
      expect(r.quality).toBeGreaterThan(0.85);
      expect(linesToText(r.lines)).toContain("Invoice number 2024-117");
      layers.push({ page: p, turn: r.turn, lines: { width: r.width, height: r.height, lines: r.lines } });
    }
    await engine.release();
    const d = mupdf.Document.openDocument(applyLayers(scan, layers), "application/pdf") as mupdf.PDFDocument;
    for (const p of [0, 1]) {
      const page = d.loadPage(p) as mupdf.PDFPage;
      expect(Number(page.getObject().getInheritable("Rotate"))).toBe(p === 0 ? 180 : 270);
      // 轉正後「Invoice」在畫面左上方、是橫的（和原本正的頁面一樣）
      const q = page.search("Invoice", "")[0][0];
      const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
      expect(Math.min(...xs)).toBeGreaterThan(55); expect(Math.min(...xs)).toBeLessThan(90);
      expect(Math.min(...ys)).toBeGreaterThan(80); expect(Math.min(...ys)).toBeLessThan(125);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(Math.max(...ys) - Math.min(...ys));
    }
  }, 180_000);

  it("正的頁面只辨識一次（不多花時間試別的方向）", async () => {
    const MODELS = path.join(__dirname, "../public/ocr/paddle");
    const model = (n: string) => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(MODELS, n))));
    const wasm = new Uint8Array(fs.readFileSync(path.join(__dirname, "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")));
    const engine = await PaddleOcr.create(model("PP-OCRv6_det_small.onnx.gz"), model("PP-OCRv6_rec_small.onnx.gz"), { binary: wasm });
    const pix = openPdf(new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "ocr.pdf")))).loadPage(0).toPixmap(mupdf.Matrix.scale(300 / 72, 300 / 72), mupdf.ColorSpace.DeviceRGB, false);
    let detections = 0;
    const det = (engine as unknown as { det: { run: (...a: unknown[]) => unknown } }).det;
    const run = det.run.bind(det);
    det.run = (...a: unknown[]) => { detections++; return run(...a); };
    const r = await engine.recognizePage({ data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 });
    await engine.release();
    expect(r.turn).toBe(0);
    expect(detections).toBe(1);
  }, 120_000);
});
