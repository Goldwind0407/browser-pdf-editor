// 2026-12 外部測試報告修正的回歸測試：透明圖片在 Poppler 等閱讀器也畫得出來、斜的浮水印、
// OCR 文字層的中文空白、比較結果分行、頁碼範圍超出、圖片轉 PDF 的頁面大小
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { addImage } from "../src/core/pdf-image";
import { imagesToPdf, openPdf, parseRanges } from "../src/core/ops";
import { watermark } from "../src/core/process";
import { tessLines, tidyOcrText } from "../src/core/tess-lines";
import { compare } from "../src/core/compare";

const FIX = path.join(__dirname, "fixtures");
const read = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));

/** 中間一塊不透明、其他透明的 PNG */
function alphaPng(w: number, h: number) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], true);
  pix.clear();
  const px = pix.getPixels();
  for (let y = h / 4; y < (3 * h) / 4; y++) for (let x = w / 4; x < (3 * w) / 4; x++) {
    const o = (y * w + x) * 4; px[o] = 220; px[o + 1] = 38; px[o + 2] = 38; px[o + 3] = 255;
  }
  const out = pix.asPNG().slice();
  pix.destroy();
  return out;
}
/** 灰階 PNG */
function grayPng(w: number, h: number, v: (x: number, y: number) => number) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, w, h], false);
  const px = pix.getPixels();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = v(x, y);
  const out = pix.asPNG().slice();
  pix.destroy();
  return out;
}
/** 放到一頁上、存檔後重新打開，找出所有圖片物件（間接參照：isStream 要對參照問） */
function savedImages(doc: mupdf.PDFDocument, ref: mupdf.PDFObject) {
  const res = doc.newDictionary(), xo = doc.newDictionary();
  xo.put("Im0", ref); res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, 100, 100], 0, res, "q 40 0 0 20 0 0 cm /Im0 Do Q"));
  const buf = doc.saveToBuffer("garbage=4,compress=yes");
  const out = openPdf(buf.asUint8Array().slice());
  buf.destroy();
  const imgs: mupdf.PDFObject[] = [];
  for (let i = 1; i < out.countObjects(); i++) {
    const r = out.newIndirect(i), o = r.resolve();
    if (o.isDictionary() && o.get("Subtype").isName() && o.get("Subtype").asName() === "Image") imgs.push(r);
  }
  return { doc: out, imgs };
}

describe("透明圖片的遮罩（SMask）", () => {
  it("遮罩一律是 DeviceGray（掃描改字的補丁圖：Poppler 遇到 ICC 色彩空間的遮罩會整張不畫，舊字露出來）", () => {
    const doc = new mupdf.PDFDocument();
    const patch = new mupdf.Image(alphaPng(40, 20)).toPixmap();
    const mask = new mupdf.Image(grayPng(40, 20, x => (x < 20 ? 255 : 0)));
    const img = new mupdf.Image(patch, mask);
    const ref = addImage(doc, img);
    img.destroy(); patch.destroy(); mask.destroy();
    const { doc: out, imgs } = savedImages(doc, ref);
    const main = imgs.find(o => !o.get("SMask").isNull())!;
    expect(main).toBeTruthy();
    const sm = main.get("SMask");
    expect(sm.get("ColorSpace").isName() && sm.get("ColorSpace").asName()).toBe("DeviceGray");
    // 圖片本身的資料還在（不能只剩字典）
    expect(main.isStream()).toBe(true);
    out.destroy(); doc.destroy();
  });
});

describe("浮水印", () => {
  it("斜的浮水印：先轉好角度再正放（Poppler 畫旋轉的透明圖片會變鋸齒、筆畫斷掉），背景仍透明", () => {
    const out = openPdf(watermark(read("multipage.pdf"), { image: alphaPng(200, 60), opacity: 0.5, angle: 45, position: "center", pages: [0] } as Parameters<typeof watermark>[1]));
    const page = out.loadPage(0) as mupdf.PDFPage;
    const xo = page.getObject().getInheritable("Resources").get("XObject");
    let im: mupdf.PDFObject | null = null;
    xo.forEach((v: mupdf.PDFObject, k: string | number) => { if (String(k).startsWith("Wm")) im = v; });
    expect(im).not.toBeNull();
    const img = im! as mupdf.PDFObject;
    expect(img.isStream()).toBe(true);
    // 轉過 45° 的外框接近正方形
    const w = img.get("Width").asNumber(), h = img.get("Height").asNumber();
    expect(Math.abs(w - h)).toBeLessThan(3);
    expect(img.get("SMask").isNull()).toBe(false);
    // 內容串流裡放圖片的矩陣沒有旋轉（b、c 為 0）
    let content = "";
    const c = page.getObject().get("Contents");
    if (c.isArray()) for (let k = 0; k < c.length; k++) content += c.get(k).readStream().asString(); else content = c.readStream().asString();
    const m = /q 1 0 -?0 1 [\d.-]+ [\d.-]+ cm [\d.]+ 0 0 [\d.]+ [\d.-]+ [\d.-]+ cm \/Wm\w+ Do Q/.exec(content);
    expect(m).not.toBeNull();
    // 頁面四角沒有被灰底蓋住（透明度保留）
    const pix = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
    const bounds = page.getBounds();
    const cx = Math.round((bounds[2] - bounds[0]) / 2), cy = Math.round((bounds[3] - bounds[1]) / 2);
    const px = pix.getPixels(), pw = pix.getWidth();
    const at = (x: number, y: number) => { const o = (y * pw + x) * 3; return [px[o], px[o + 1], px[o + 2]]; };
    // 浮水印寬為頁寬一半、轉 45° 後外框約 ±135 pt；外框角落（透明處）應該是白紙，不是黑或灰
    expect(Math.min(...at(cx + 110, cy + 110))).toBeGreaterThan(200);
    // 中心是浮水印的紅色
    const mid = at(cx, cy);
    expect(mid[0] - mid[2]).toBeGreaterThan(40);
    pix.destroy(); out.destroy();
  });
});

describe("OCR 文字層（Tesseract）", () => {
  it("中日韓字之間不留空白，旁邊的半形標點改成全形", () => {
    expect(tidyOcrText("掃描 文 件 測試")).toBe("掃描文件測試");
    expect(tidyOcrText("請 把 這 一 行 改 掉 , 檢 查")).toBe("請把這一行改掉，檢查");
    expect(tidyOcrText("Invoice number 2026")).toBe("Invoice number 2026");
  });
  it("一行一行：字距很大的地方拆成兩行，座標是整行的外框", () => {
    const w = (text: string, x0: number, x1: number) => ({ text, bbox: { x0, y0: 10, x1, y1: 30 } });
    const lines = tessLines({ blocks: [{ paragraphs: [{ lines: [
      { text: "品名 數量", confidence: 90, bbox: { x0: 0, y0: 10, x1: 400, y1: 30 }, words: [w("品", 0, 20), w("名", 22, 42), w("數", 300, 320), w("量", 322, 342)] },
    ] }] }] });
    expect(lines.map(l => l.text)).toEqual(["品名", "數量"]);
    expect(lines[0].box).toEqual([0, 10, 42, 30]);
  });
});

describe("比較兩份 PDF", () => {
  it("整段不同時一行對一行列出，多行的內容保留換行", () => {
    const make = (lines: string[]) => {
      const doc = new mupdf.PDFDocument();
      const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
      const res = doc.newDictionary(), fonts = doc.newDictionary();
      fonts.put("F1", font); res.put("Font", fonts);
      const body = lines.map((l, i) => `BT /F1 12 Tf 72 ${700 - i * 30} Td (${l}) Tj ET`).join("\n");
      doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, body));
      const buf = doc.saveToBuffer("");
      const bytes = buf.asUint8Array().slice();
      buf.destroy(); doc.destroy();
      return bytes;
    };
    const r = compare(make(["Alpha one", "Bravo two", "Charlie three"]), make(["Delta four", "Echo five", "Foxtrot six"]));
    expect(r.changes.length).toBe(3);
    expect(r.changes.map(c => [c.a, c.b])).toEqual([["Alpha one", "Delta four"], ["Bravo two", "Echo five"], ["Charlie three", "Foxtrot six"]]);
  });
});

describe("頁碼範圍", () => {
  it("超出頁數：錯誤帶著總頁數（顯示「超出頁數」而不是「看不懂」）", () => {
    try { parseRanges("99-100", 2); expect.unreachable(); }
    catch (e) { expect((e as { code: string; detail: { pages: number } }).detail.pages).toBe(2); }
    try { parseRanges("abc", 2); expect.unreachable(); }
    catch (e) { expect((e as { detail: { pages?: number } }).detail.pages).toBeUndefined(); }
  });
});

describe("圖片轉 PDF「依圖片大小」", () => {
  it("大圖（例如標成 72 dpi 的掃描圖）頁面長邊不超過 A4", () => {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 1240, 1754], false);
    pix.clear(255);
    const png = pix.asPNG().slice();
    pix.destroy();
    const doc = openPdf(imagesToPdf([{ bytes: png, name: "a.png" }], { pageSize: "fit", orientation: "auto", margin: 0 }));
    const b = doc.loadPage(0).getBounds();
    expect(Math.max(b[2] - b[0], b[3] - b[1])).toBeLessThanOrEqual(842);
    expect((b[3] - b[1]) / (b[2] - b[0])).toBeCloseTo(1754 / 1240, 2);
    doc.destroy();
  });
});

describe("韓文 OCR：Tesseract 拆成一個個音節的詞接回去", () => {
  // 2026-12-10 實際用 kor 模型辨識「오늘은 날씨가 좋습니다」得到的詞與位置（200 dpi）
  const w = (text: string, x0: number, y0: number, x1: number, y1: number) => ({ text, bbox: { x0, y0, x1, y1 } });
  it("오 늘 은 날 씨 가 좋습니다 → 오늘은 날씨가 좋습니다；本來就分好的詞不動", () => {
    const lines = tessLines({ blocks: [{ paragraphs: [{ lines: [
      { text: "한국어 스캔 문서", confidence: 90, bbox: { x0: 203, y0: 177, x1: 614, y1: 233 },
        words: [w("한국어", 203, 177, 361, 233), w("스캔", 385, 177, 490, 232), w("문서", 511, 177, 614, 233)] },
      { text: "오 늘 은 날 씨 가 좋습니다", confidence: 90, bbox: { x0: 202, y0: 283, x1: 628, y1: 367 },
        words: [w("오", 202, 303, 321, 342), w("늘", 245, 283, 282, 367), w("은", 282, 283, 314, 367), w("날", 336, 302, 372, 342),
          w("씨", 376, 302, 409, 343), w("가", 417, 306, 437, 335), w("좋습니다", 444, 302, 628, 343)] },
      { text: "Hello World", confidence: 90, bbox: { x0: 0, y0: 400, x1: 300, y1: 440 }, words: [w("Hello", 0, 400, 120, 440), w("World", 130, 400, 300, 440)] },
    ] }] }] });
    expect(lines.map(l => l.text)).toEqual(["한국어 스캔 문서", "오늘은 날씨가 좋습니다", "Hello World"]);
  });
});
