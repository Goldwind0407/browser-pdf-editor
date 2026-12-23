import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { crop, resize, detectMargins, PAPER } from "../src/core/pagebox";
import { inspect, clean, repair } from "../src/core/docinfo";
import { OpsError, openPdf } from "../src/core/ops";

const FIX = path.join(__dirname, "fixtures");
const load = (n: string) => new Uint8Array(fs.readFileSync(path.join(FIX, n)));
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as OpsError).code + ":" + String((e as OpsError).detail?.field ?? ""); } return "no error"; };
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, "application/pdf").asPDF()!;
/** 每頁「看起來」的寬高 */
const sizes = (b: Uint8Array) => { const d = open(b); return Array.from({ length: d.countPages() }, (_, i) => { const r = d.loadPage(i).getBounds(); return [Math.round(r[2] - r[0]), Math.round(r[3] - r[1])]; }); };
const text = (b: Uint8Array) => { const d = open(b); return Array.from({ length: d.countPages() }, (_, i) => d.loadPage(i).toStructuredText("").asText()).join("\n"); };
/** 某段文字在畫面上的位置（以頁面看到的方向） */
const where = (b: Uint8Array, needle: string, page = 0) => {
  const d = open(b);
  const hits = d.loadPage(page).search(needle, "");
  if (!hits.length) return null;
  const q = hits[0][0];
  return [Math.min(q[0], q[4]), Math.min(q[1], q[3])];
};

/** 產生一頁有已知內容位置的 PDF：A4，文字在 (100,100)–(300,140)（左上原點） */
function makeDoc(rotate: mupdf.Rotate = 0) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.addObject(doc.newDictionary());
  const fonts = doc.newDictionary(); fonts.put("F1", font); res.put("Font", fonts);
  // 黑框 100..300 × 701.89..741.89（PDF 座標，左下原點）＋文字
  const page = doc.addPage([0, 0, 595.28, 841.89], rotate, res, "0 g 100 701.89 200 40 re f BT /F1 12 Tf 1 g 110 715 Td (HELLO) Tj ET");
  doc.insertPage(-1, page);
  const buf = doc.saveToBuffer("compress=yes");
  return buf.asUint8Array().slice();
}

describe("裁切", () => {
  it("相同邊距：可視範圍變小，內容位置跟著移動", () => {
    const out = crop(makeDoc(), { mode: "margins", margins: { top: 50, right: 45, bottom: 40, left: 60 } });
    expect(sizes(out)[0]).toEqual([595 - 105, 842 - 90]);
    const p = where(out, "HELLO")!;
    expect(p[0]).toBeCloseTo(110 - 60, 0);
  });

  it("自動裁白邊：只留下內容（加 padding）", () => {
    const out = crop(makeDoc(), { mode: "auto", padding: 10 });
    const [w, h] = sizes(out)[0];
    expect(w).toBeGreaterThan(215); expect(w).toBeLessThan(228);
    expect(h).toBeGreaterThan(55); expect(h).toBeLessThan(68);
    expect(text(out)).toContain("HELLO");
  });

  it("掃描檔：米白紙、零星雜點也能裁（B5）", () => {
    // 整頁米白（235/236/228），中間一塊字，四周散落幾個單獨的雜點
    const doc = new mupdf.PDFDocument();
    const dots = [[30, 30], [560, 40], [40, 800], [550, 810], [300, 20]].map(([x, y]) => `${x} ${y} 1 1 re f`).join(" ");
    const page = doc.addPage([0, 0, 595.28, 841.89], 0, doc.newDictionary(),
      `0.922 0.925 0.894 rg 0 0 595.28 841.89 re f 0.6 0.6 0.6 rg ${dots} 0.1 g 100 300 300 300 re f`);
    doc.insertPage(-1, page);
    const m = detectMargins(doc, 0)!;
    expect(m.left).toBeGreaterThan(90); expect(m.right).toBeGreaterThan(185);
    expect(m.top).toBeGreaterThan(230); expect(m.bottom).toBeGreaterThan(290);
    doc.destroy();
  });

  it("偵測白邊：四邊大致正確", () => {
    const m = detectMargins(openPdf(makeDoc()), 0)!;
    expect(m.left).toBeGreaterThan(95); expect(m.left).toBeLessThan(101);
    expect(m.top).toBeGreaterThan(95); expect(m.top).toBeLessThan(101);
    expect(m.right).toBeGreaterThan(290); expect(m.bottom).toBeGreaterThan(695);
  });

  it("旋轉 90° 的頁面：邊距以畫面方向計算", () => {
    const out = crop(makeDoc(90), { mode: "margins", margins: { top: 0, right: 0, bottom: 0, left: 100 } });
    // 旋轉後畫面是橫的：842 × 595，左邊裁掉 100
    expect(sizes(out)[0]).toEqual([842 - 100, 595]);
  });

  it("裁太多會被拒絕；空白頁自動裁切不動", () => {
    expect(code(() => crop(makeDoc(), { mode: "margins", margins: { top: 400, right: 0, bottom: 420, left: 0 } }))).toBe("bad-input:crop-too-small");
    const blank = new mupdf.PDFDocument();
    blank.insertPage(-1, blank.addPage([0, 0, 200, 200], 0, blank.newDictionary(), ""));
    const b = blank.saveToBuffer("").asUint8Array().slice();
    expect(code(() => crop(b, { mode: "auto" }))).toBe("bad-input:nothing-to-crop");
  });

  it("只裁指定的頁面", () => {
    const two = load("multipage.pdf");
    const before = sizes(two);
    const out = crop(two, { mode: "margins", margins: { top: 20, right: 20, bottom: 20, left: 20 }, pages: [1] });
    const after = sizes(out);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toEqual([before[1][0] - 40, before[1][1] - 40]);
  });
});

describe("調整頁面尺寸", () => {
  it("A4 → Letter：等比例縮放並置中，文字還在", () => {
    const out = resize(makeDoc(), { width: PAPER.Letter[0], height: PAPER.Letter[1], orientation: "auto", scale: "fit" });
    expect(sizes(out)[0]).toEqual([612, 792]);
    expect(text(out)).toContain("HELLO");
    // 縮放比例 = min(612/595.28, 792/841.89) ≈ 0.9407；水平置中
    const p = where(out, "HELLO")!;
    const s = 792 / 841.89, dx = (612 - 595.28 * s) / 2;
    expect(p[0]).toBeCloseTo(dx + 110 * s, 0);
  });

  it("橫的頁面自動用橫式；可強制直式", () => {
    const land = makeDoc(90);
    expect(sizes(resize(land, { width: PAPER.A4[0], height: PAPER.A4[1], orientation: "auto", scale: "fit" }))[0]).toEqual([842, 595]);
    expect(sizes(resize(land, { width: PAPER.A4[0], height: PAPER.A4[1], orientation: "portrait", scale: "fit" }))[0]).toEqual([595, 842]);
  });

  it("旋轉的頁面：內容方向不變（文字仍讀得到）", () => {
    const out = resize(makeDoc(90), { width: PAPER.A3[0], height: PAPER.A3[1], orientation: "auto", scale: "fit" });
    expect(sizes(out)[0]).toEqual([1191, 842]);
    expect(text(out)).toContain("HELLO");
  });

  it("不縮放：內容大小不變、置中", () => {
    const out = resize(makeDoc(), { width: PAPER.A3[0], height: PAPER.A3[1], orientation: "portrait", scale: "none" });
    const p = where(out, "HELLO")!;
    expect(p[0]).toBeCloseTo((841.89 - 595.28) / 2 + 110, 0);
  });

  it("註解跟著移動與縮放", () => {
    const doc = open(makeDoc());
    const page = doc.loadPage(0) as mupdf.PDFPage;
    const a = page.createAnnotation("Square"); a.setRect([100, 100, 300, 140]); a.update();
    const withAnnot = doc.saveToBuffer("").asUint8Array().slice();
    // 直接讀 /Rect（getRect 會扣掉不縮放的框線寬度）
    const rawRect = (bytes: Uint8Array) => { const o = (open(bytes).loadPage(0) as mupdf.PDFPage).getObject().get("Annots").get(0).resolve().get("Rect"); return [0, 1, 2, 3].map(k => o.get(k).asNumber()); };
    const r0 = rawRect(withAnnot);
    const out = resize(withAnnot, { width: 297.64, height: 420.94, orientation: "portrait", scale: "fit" }); // A6：縮成一半
    const r = rawRect(out);
    expect(r[2] - r[0]).toBeCloseTo((r0[2] - r0[0]) / 2, 1);
    expect(r[0]).toBeCloseTo(r0[0] / 2, 1);
  });

  it("不合理的尺寸會被拒絕", () => {
    expect(code(() => resize(makeDoc(), { width: 10, height: 10, orientation: "auto", scale: "fit" }))).toBe("bad-input:size");
  });
});

describe("文件資訊與隱藏資訊", () => {
  function docWithStuff() {
    const doc = open(makeDoc());
    doc.setMetaData("info:Title", "Secret plan");
    doc.setMetaData("info:Author", "Alice");
    const root = doc.getTrailer().get("Root").resolve();
    root.put("Metadata", doc.addStream("<x:xmpmeta/>", doc.newDictionary()));
    root.put("PieceInfo", doc.newDictionary());
    // 附件與 JavaScript
    const names = doc.newDictionary();
    const ef = doc.newDictionary(); const arr = doc.newArray(); arr.push(doc.newString("a.txt")); arr.push(doc.addObject(doc.newDictionary())); ef.put("Names", arr);
    names.put("EmbeddedFiles", ef);
    const js = doc.newDictionary(); const ja = doc.newArray(); ja.push(doc.newString("x")); const act = doc.newDictionary(); act.put("S", doc.newName("JavaScript")); act.put("JS", doc.newString("app.alert(1)")); ja.push(doc.addObject(act)); js.put("Names", ja);
    names.put("JavaScript", js);
    root.put("Names", names);
    const page = doc.loadPage(0) as mupdf.PDFPage;
    const hl = page.createAnnotation("Highlight"); hl.setQuadPoints([[100, 100, 300, 100, 100, 140, 300, 140]]); hl.update();
    page.createLink([10, 10, 50, 50], "https://example.com");
    return doc.saveToBuffer("").asUint8Array().slice();
  }

  it("一般檔案（沒有 Names、沒有任何隱藏資訊）也能讀、能清理", () => {
    const r = inspect(makeDoc());
    expect(r.hidden).toEqual({ xmp: false, attachments: 0, scripts: false, privateData: false, thumbnails: false, comments: 0 });
    const out = clean(makeDoc(), { removeMetadata: true, removeAttachments: true, removeScripts: true, removePrivate: true, removeComments: true });
    expect(text(out)).toContain("HELLO");
  });

  it("讀出資訊與隱藏資訊", () => {
    const r = inspect(docWithStuff());
    expect(r.info.Title).toBe("Secret plan");
    expect(r.info.Author).toBe("Alice");
    expect(r.hidden).toMatchObject({ xmp: true, attachments: 1, scripts: true, privateData: true, comments: 1 });
  });

  it("修改標題、作者；空白＝刪除", () => {
    const out = clean(docWithStuff(), { info: { Title: "New title", Author: "" } });
    const r = inspect(out);
    expect(r.info.Title).toBe("New title");
    expect(r.info.Author).toBe("");
  });

  it("全部移除：資訊、XMP、附件、腳本、私有資料、註解；連結保留", () => {
    const out = clean(docWithStuff(), { removeMetadata: true, removeAttachments: true, removeScripts: true, removePrivate: true, removeComments: true });
    const r = inspect(out);
    expect(r.info.Title).toBe("");
    expect(r.hidden).toEqual({ xmp: false, attachments: 0, scripts: false, privateData: false, thumbnails: false, comments: 0 });
    // 舊資訊不會留在檔案的任何地方（整份重寫，不是增量更新）
    const raw = Buffer.from(out).toString("latin1");
    expect(raw).not.toContain("Secret plan");
    expect(raw).not.toContain("app.alert");
    const links = (open(out).loadPage(0)).getLinks();
    expect(links.length).toBe(1);
    expect(text(out)).toContain("HELLO");
  });
});

describe("修復", () => {
  it("交互參照表損壞的檔案可以修好", () => {
    const good = makeDoc();
    // 把 startxref 指到錯的位置
    const s = Buffer.from(good).toString("latin1").replace(/startxref\s+\d+/, "startxref\n999999");
    const broken = new Uint8Array(Buffer.from(s, "latin1"));
    const r = repair(broken);
    expect(r.repaired).toBe(true);
    expect(r.pages).toBe(1);
    expect(r.badPages).toEqual([]);
    expect(text(r.bytes)).toContain("HELLO");
    // 修好的檔案再開一次不需要修復
    expect(repair(r.bytes).repaired).toBe(false);
  });

  it("正常的檔案：沒有修復，照樣輸出", () => {
    const r = repair(load("multipage.pdf"));
    expect(r.repaired).toBe(false);
    expect(r.pages).toBeGreaterThan(1);
  });

  it("完全不是 PDF、或有密碼：清楚的錯誤", () => {
    expect(code(() => repair(new Uint8Array([1, 2, 3, 4])))).toMatch(/^not-pdf/);
    expect(code(() => repair(load("encrypted.pdf")))).toBe("encrypted:");
  });
});
