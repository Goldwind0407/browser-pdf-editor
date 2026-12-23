// 2026-12-14 Duet／Muse 複查報告的回歸測試：Word 的連字、PowerPoint 上下重疊的行框、Canva 沿圓弧排的字
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine, useLigatures } from "../src/core/engine";

const FONTS = path.join(__dirname, "../public/fonts");
function uint8(f: string) { return new Uint8Array(fs.readFileSync(path.join(FONTS, f))); }
const pageText = (bytes: Uint8Array) => mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("").asText().normalize("NFC");

/** 每段：[字型檔, 字級, 文字矩陣 a b c d e f, 字（以 Unicode 編字形；"ﬀ" 這類連字字元直接用連字字形）] */
type Item = [string, number, number[], string];
function pdf(items: Item[], toUnicode?: (gid: number, ch: string) => string): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts);
  const loaded = new Map<string, { f: mupdf.Font; key: string; used: Map<number, string> }>();
  let body = "";
  for (const [file, size, m, text] of items) {
    let e = loaded.get(file);
    if (!e) {
      const f = new mupdf.Font(file, uint8(file));
      e = { f, key: `F${loaded.size}`, used: new Map() };
      fonts.put(e.key, doc.addFont(f));
      loaded.set(file, e);
    }
    const hex = [...text].map(ch => { const g = e!.f.encodeCharacter(ch.codePointAt(0)!); e!.used.set(g, ch); return g.toString(16).padStart(4, "0"); }).join("");
    body += `BT /${e.key} ${size} Tf ${m.join(" ")} Tm <${hex}> Tj ET\n`;
  }
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  if (toUnicode) {
    // 換成自訂的 ToUnicode（例如 Word：連字字形對應成「ff」兩個字）
    for (const e of loaded.values()) {
      const fd = fonts.get(e.key);
      const lines = [...e.used].map(([g, ch]) => `<${g.toString(16).padStart(4, "0")}> <${[...toUnicode(g, ch)].map(c => c.charCodeAt(0).toString(16).padStart(4, "0")).join("")}>`);
      const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${lines.length} beginbfchar ${lines.join(" ")} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
      fd.put("ToUnicode", doc.addStream(cmap, doc.newDictionary()));
    }
  }
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}

describe("連字（Word 匯出的英文）：子集裡只有 ff 連字、沒有單獨的 f", () => {
  const LIG: Record<string, string> = { "ﬀ": "ff", "ﬁ": "fi" };
  const src = () => pdf([["NotoSerif-Regular.ttf", 12, [1, 0, 0, 1, 72, 700], "staﬀ ﬁt tea"]], (_g, ch) => LIG[ch] ?? ch);

  it("useLigatures：缺單獨的字才換成連字字元，有的話不動", () => {
    const has = (set: string) => (ch: string) => set.includes(ch);
    expect(useLigatures([..."staff"], has("staﬀ"))).toEqual(["s", "t", "a", "ﬀ"]);
    expect(useLigatures([..."staff"], has("stafﬀ"))).toEqual([..."staff"]);
    expect(useLigatures([..."office"], has("oﬃﬀice"))).toEqual(["o", "ﬃ", "c", "e"]);
  });

  it("抽出來是「staff」的行可以用原字型改寫（不會說缺 f、往下推不再被擋）", () => {
    const bytes = src();
    expect(pageText(bytes)).toContain("staff fit tea");
    const e = new PdfEditorEngine();
    e.open(bytes);
    const line = e.getBlocks(0)[0];
    const plan = e.applyLineEdit(0, line.lineIds[0], { text: "tea staff fit" });
    expect(plan.source).toBe("original");
    expect(plan.missing).toEqual([]);
    expect(pageText(e.save())).toContain("tea staff fit");
  });
});

describe("PowerPoint：上下兩行的行框重疊幾 pt，改上面那行不能刪到下面那行", () => {
  // 28 pt 與 24 pt 的思源黑體，基線只差 30 pt：上一行的下緣（含字母下緣空間）蓋到下一行的上緣
  const bytes = pdf([
    ["NotoSansTC-Regular.ttf", 28, [1, 0, 0, 1, 72, 700], "新功能：即時協作與離線模式"],
    ["NotoSansTC-Regular.ttf", 24, [1, 0, 0, 1, 72, 670], "售價一千二百八十元，首月免費"],
  ]);

  it("前提：兩行的範圍真的上下重疊", () => {
    const e = new PdfEditorEngine();
    e.open(bytes);
    const [a, b] = e.getBlocks(0);
    expect(a.bbox[3]).toBeGreaterThan(b.bbox[1]);
  });

  it.each([["同樣長度", "新功能：即時協作與離線功能"], ["縮短", "新功能：即時協作"]])("%s：下一行原封不動", (_n, text) => {
    const e = new PdfEditorEngine();
    e.open(bytes);
    const first = e.getBlocks(0)[0];
    e.applyLineEdit(0, first.lineIds[0], { text });
    const out = pageText(e.save());
    expect(out).toContain(text);
    expect(out).toContain("售價一千二百八十元，首月免費");
  });
});

describe("Canva：同一行右邊沿圓弧排的字母不跟著往右推", () => {
  // 64 pt 標題；右邊幾個旋轉 30° 的小字母（像 LIMITED TIME OFFER 那一圈）
  const rot = (x: number, y: number): number[] => [0.866, 0.5, -0.5, 0.866, x, y];
  const bytes = pdf([
    ["NotoSans-Regular.ttf", 64, [1, 0, 0, 1, 48, 700], "Big Savings"],
    // 沿圓弧斜放的字母，落在標題那一行的高度內、彼此不重疊
    ...[..."OFFER"].map((ch, k): Item => ["NotoSans-Regular.ttf", 12, rot(410 + k * 16, 690 + k * 10), ch]),
  ]);

  it("放不下時建議的字級，一次就放得下（不必再縮第二次）", () => {
    expect(pageText(bytes)).toContain("O");
    const e = new PdfEditorEngine();
    e.open(bytes);
    e.addFallbackFont("Noto Sans", uint8("NotoSans-Regular.ttf"), [], { kind: "sans", weight: 400 });
    const title = e.getBlocks(0).find(b => b.text.startsWith("Big"))!;
    const id = title.lineIds[0];
    const text = "Big Sale Savings";
    let detail: { width: number; available: number } | undefined;
    try { e.applyLineEdit(0, id, { text }); } catch (err) { detail = (err as { detail: { width: number; available: number } }).detail; }
    expect(detail).toBeTruthy();
    // 可用寬度只算到第一個斜放字母之前（以前把那一圈字母當成能往右推，先給太大的數字，縮了還是放不下）
    const firstLetter = Math.min(...e.getBlocks(0).filter(b => b.id !== title.id).map(b => b.bbox[0]));
    expect(detail!.available).toBeLessThanOrEqual(firstLetter - 48 + 0.5);
    const k = Math.floor((64 * detail!.available) / detail!.width * 10) / 10;
    expect(() => e.applyLineEdit(0, id, { text, size: k })).not.toThrow();
    const out = pageText(e.save());
    expect(out).toContain(text);
    for (const ch of "OFFER") expect(out).toContain(ch);
  });
});
