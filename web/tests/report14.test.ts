// 12/18 Muse 第七輪報告：西文段落被大標題拆開、底色欄位顯示白色、取代變短後留一條空的色塊、
// 日文／韓文文件的字型名稱標成簡中。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";

const FONTS = path.join(__dirname, "../public/fonts");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));
const save = (doc: mupdf.PDFDocument) => doc.saveToBuffer("compress=yes").asUint8Array().slice();
type Item = { text: string; x: number; y: number; size?: number; f?: 1 | 2 };

/** 一頁文字：F1、F2 兩套字型（rename：把字型名稱改成這個，模擬「字型名稱標的地區和內容不同」） */
function pdf(f1: string, items: Item[], opts: { f2?: string; rename?: string } = {}): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const fonts = doc.newDictionary();
  const enc: Record<number, mupdf.Font> = {};
  for (const [k, f] of [[1, f1], [2, opts.f2]] as const) {
    if (!f) continue;
    const fo = new mupdf.Font("F", font(f));
    const ref = doc.addFont(fo);
    fixFontToUnicode(doc, ref);
    fonts.put(`F${k}`, ref);
    enc[k] = fo;
  }
  const hex = (fo: mupdf.Font, s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const ops = items.map(l => `BT /F${l.f ?? 1} ${l.size ?? 12} Tf ${l.x} ${l.y} Td <${hex(enc[l.f ?? 1], l.text)}> Tj ET`).join("\n");
  const res = doc.newDictionary(); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  doc.subsetFonts();
  if (opts.rename) {
    // 子集化之後的名稱是「ABCDEF+原名」：換成指定的名稱（Type0 的上層、子字型、字型描述都改）
    const set = (o: mupdf.PDFObject, key: string) => { const v = o.get(key); if (v.isName()) o.put(key, doc.newName((v.asName().match(/^[A-Z]{6}\+/)?.[0] ?? "") + opts.rename)); };
    const f = doc.findPage(0).get("Resources").get("Font").get("F1").resolve();
    set(f, "BaseFont");
    const desc = f.get("DescendantFonts");
    const kid = desc.isArray() ? desc.get(0).resolve() : f;
    set(kid, "BaseFont");
    set(kid.get("FontDescriptor").resolve(), "FontName");
  }
  return save(doc);
}
const at = (r: { width: number; data: Uint8Array | Uint8ClampedArray }, x: number, y: number, s = 2) => {
  const k = (Math.round(y * s) * r.width + Math.round(x * s)) * 3;
  return [r.data[k], r.data[k + 1], r.data[k + 2]];
};
const yellow: [number, number, number] = [1, 0xf3 / 255, 0xc0 / 255];
const hex = (c: number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");

describe("段落", () => {
  it("上面比較寬的大標題不算這一欄的右邊界：三行內文還是同一段（以前西文段落被拆成兩塊）", () => {
    const src = pdf("NotoSans-Regular.ttf", [
      { text: "Informe trimestral de operaciones", x: 60, y: 710, size: 20 },
      { text: "Los ingresos crecieron de forma constante este", x: 60, y: 670 },
      { text: "trimestre. El equipo revisará el presupuesto, el plan", x: 60, y: 652 },
      { text: "de contratación y los comentarios de los clientes.", x: 60, y: 634 },
    ]);
    const e = new PdfEditorEngine();
    e.open(src);
    const body = e.getBlocks(0).filter(b => !b.text.startsWith("Informe"));
    expect(body).toHaveLength(1);
    expect(body[0].lineIds).toHaveLength(3);
    e.destroy();
  });
});

describe("底色", () => {
  it("之前補的底色剛好只蓋到字框：偵測到的仍是那個底色，不是框外的白色", () => {
    const src = pdf("NotoSansSC-Regular.ttf", [
      { text: "季度运营报告", x: 57, y: 720, size: 20 },
      { text: "本季度营收稳定成长。团队下周将检讨预算、招募计划与客户反馈，确认后再正式核准。", x: 57, y: 690 },
    ]);
    const e = new PdfEditorEngine();
    e.open(src);
    const l = e.getLines(0)[1];
    e.applyLineEdit(0, l.id, { text: l.text, bg: yellow, bgChosen: true, bbox: l.bbox });
    const again = e.getLines(0).find(x => x.text.startsWith("本季度"))!;
    expect(hex(e.detectBackground(0, again.bbox))).toBe("#fff3c0");
    e.destroy();
  });

  it("有底色的段落改短：底色跟著新文字縮小，空出來的地方回到頁面的白色（以前右邊、下面留一條空的色塊）", () => {
    const src = pdf("NotoSans-Regular.ttf", [
      { text: "Quarterly Operations Report", x: 60, y: 710, size: 20 },
      { text: "Revenue grew steadily this quarter. The team will", x: 60, y: 670 },
      { text: "review the budget, hiring plan, and customer feedback", x: 60, y: 652 },
      { text: "next week before final approval.", x: 60, y: 634 },
    ]);
    const e = new PdfEditorEngine();
    e.open(src);
    let b = e.getBlocks(0).find(x => x.text.startsWith("Revenue"))!;
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = e.getBlocks(0).find(x => x.text.startsWith("Revenue"))!;
    const old = b.bbox;
    const bg = e.detectBackground(0, old);
    expect(hex(bg)).toBe("#fff3c0");
    e.applyBlockEdit(0, b.id, { text: "Revenue grew.", bg, bbox: old });
    const now = e.getBlocks(0).find(x => x.text.startsWith("Revenue"))!;
    expect(now.text).toBe("Revenue grew.");
    const r = e.renderRGB(0, 2);
    // 新字後面還是黃色
    const behind = at(r, now.bbox[0] + 1, now.bbox[1] + 1);
    expect(Math.abs(behind[2] - 0xc0)).toBeLessThan(12);
    // 原本第二行的右端、第三行：白色
    for (const [x, y] of [[old[2] - 3, old[1] + 22], [old[0] + 20, old[3] - 3]]) {
      const p = at(r, x, y);
      expect(p[2]).toBeGreaterThan(245);
    }
    e.destroy();
  });

  it("框外也是同一個底色（色塊、表格儲存格）：改短後整塊照舊，不會挖出白色", () => {
    const src = pdf("NotoSans-Regular.ttf", [{ text: "Revenue grew steadily this quarter.", x: 60, y: 670 }]);
    // 在字後面畫一大塊黃色（比字框大很多）
    const doc = mupdf.PDFDocument.openDocument(src, "application/pdf") as mupdf.PDFDocument;
    const page = doc.findPage(0);
    const c = page.get("Contents");
    const arr = doc.newArray();
    arr.push(doc.addStream("q 1 0.953 0.753 rg 40 600 400 120 re f Q\n", {}));
    if (c.isArray()) c.forEach(v => arr.push(v)); else arr.push(c);
    page.put("Contents", arr);
    const e = new PdfEditorEngine();
    e.open(save(doc));
    const l = e.getLines(0)[0];
    e.applyLineEdit(0, l.id, { text: "Revenue grew.", bg: e.detectBackground(0, l.bbox), bbox: l.bbox });
    const r = e.renderRGB(0, 2);
    const p = at(r, l.bbox[2] - 3, (l.bbox[1] + l.bbox[3]) / 2);
    expect(Math.abs(p[2] - 0xc0)).toBeLessThan(12);
    e.destroy();
  });
});

describe("字型名稱標的地區", () => {
  it("日文文件用了名稱是簡中的字型（同一套也寫假名）：只有漢字的那一行也算日文", () => {
    const src = pdf("NotoSerifJP-Regular.ttf", [
      { text: "四半期 運営", x: 60, y: 710, size: 20 },
      { text: "今四半期の売上は安定して伸びました。", x: 60, y: 670 },
    ], { rename: "NotoSerifCJKsc-Regular" });
    const e = new PdfEditorEngine();
    e.open(src);
    const s = e.getSpans(0)[0];
    expect(s.baseFont).toMatch(/^([A-Z]{6}\+)?NotoSerifCJKsc-Regular$/);
    expect(e.hanRegionFor("年間", 0, [s.baseFont])).toBe("JP");
    e.destroy();
  });

  it("名稱是繁中字型、只寫中文的行在有日文的頁面上：照字型名稱算繁中（原本的規則不變）", () => {
    const src = pdf("NotoSerifTC-Regular.ttf", [
      { text: "季度營運報告", x: 60, y: 710, size: 20 },
      { text: "今四半期の売上は安定して伸びました。", x: 60, y: 670, f: 2 },
    ], { f2: "NotoSerifJP-Regular.ttf", rename: "NotoSerifCJKtc-Regular" });
    const e = new PdfEditorEngine();
    e.open(src);
    const s = e.getSpans(0)[0];
    expect(s.baseFont).toMatch(/^([A-Z]{6}\+)?NotoSerifCJKtc-Regular$/);
    expect(e.hanRegionFor("年度", 0, [s.baseFont])).toBe("TC");
    e.destroy();
  });
});

describe("最後一行不只剩一個字", () => {
  it("長訊息的最後兩個字用不換行空格連起來；短訊息、中文不變", async () => {
    const { noWidow } = await import("../src/core/nowidow");
    expect(noWidow("Fichier trop volumineux (80 Mo). La limite est de 50 Mo.")).toBe("Fichier trop volumineux (80 Mo). La limite est de 50\u00a0Mo.");
    expect(noWidow("Terminé.")).toBe("Terminé.");
    expect(noWidow("已取代 2 處，可以按上一步還原。這是一段比較長的中文訊息，用來確認不受影響。")).toBe("已取代 2 處，可以按上一步還原。這是一段比較長的中文訊息，用來確認不受影響。");
  });
  it("法文：數字和 Mo 之間、「comme différent」都是不換行空格", async () => {
    const { UI } = await import("../src/i18n/all");
    expect(UI.fr.tooLarge("80", 50)).toBe("Fichier trop volumineux (80\u00a0Mo). La limite est de 50\u00a0Mo.");
    expect(UI.fr.fileMismatch("A", "B")).toMatch(/comme\u00a0différent\.$/);
  });
});
