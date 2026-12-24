// 12/17 第五輪報告的第二階段：全部取代一次復原、尋找不分重音與保留大小寫、之前補過的字的說明、
// 開檔前先檢查、清空＝刪除、字距拉開的直書、直書整行重寫時保住旁邊的注音假名。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";
import { keepCase, matchesIn } from "../src/core/find-text";

const FONTS = path.join(__dirname, "../public/fonts");
const FIX = path.join(__dirname, "fixtures");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));
const save = (doc: mupdf.PDFDocument) => doc.saveToBuffer("compress=yes").asUint8Array().slice();
/** Lato 的空白在 ToUnicode 裡是 U+00A0：比對前換回一般空白 */
const txt = (l: { text: string }) => l.text.replace(/\s/gu, " ");

/** 一頁拉丁文字（Lato 子集） */
function latinDoc(lines: string[]): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const f = new mupdf.Font("Lato", font("Lato-Regular.ttf"));
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const ops = lines.map((l, k) => `BT /F1 12 Tf 90 ${700 - k * 30} Td <${hex(l)}> Tj ET`).join("\n");
  const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  doc.subsetFonts();
  return save(doc);
}

describe("上一步／下一步的群組（全部取代）", () => {
  it("群組裡的幾筆修改：上一步一次還原、下一步一次重做；群組外照舊一筆一筆", () => {
    const e = new PdfEditorEngine();
    e.open(latinDoc(["Budget one", "Budget two", "Budget three"]));
    const edit = (from: string, to: string) => {
      const l = e.getLines(0).find(x => txt(x) === from)!;
      e.applyLineEdit(0, l.id, { text: to, bbox: l.bbox });
    };
    edit("Budget three", "tee three"); // 群組外
    e.beginGroup();
    edit("Budget one", "tee one");
    edit("Budget two", "tee two");
    e.endGroup();
    const texts = () => e.getLines(0).map(txt).sort();
    expect(texts()).toEqual(["tee one", "tee three", "tee two"]);
    e.undo();
    expect(texts()).toEqual(["Budget one", "Budget two", "tee three"]);
    e.redo();
    expect(texts()).toEqual(["tee one", "tee three", "tee two"]);
    e.undo(); e.undo();
    expect(texts()).toEqual(["Budget one", "Budget three", "Budget two"]);
    expect(e.canUndo).toBe(false);
    e.destroy();
  });
});

describe("尋找與取代的比對", () => {
  it("不分重音（拉丁字母）、不分大小寫；日文濁音、韓文不折疊", () => {
    expect(matchesIn("Orçamento e orcamento", "orcamento")).toEqual([[0, "Orçamento"], [12, "orcamento"]]);
    expect(matchesIn("Café CAFE", "cafe").map(m => m[1])).toEqual(["Café", "CAFE"]);
    expect(matchesIn("S A L E now", "sale")).toEqual([[0, "S A L E"]]);
    expect(matchesIn("がか", "か")).toEqual([[1, "か"]]);
    expect(matchesIn("한하", "하")).toEqual([[1, "하"]]);
  });
  it("取代字全小寫時保留原文的大小寫；有大寫就照打的", () => {
    expect(keepCase("BUDGET", "etat")).toBe("ETAT");
    expect(keepCase("Budget", "etat")).toBe("Etat");
    expect(keepCase("budget", "etat")).toBe("etat");
    expect(keepCase("Budget", "eTat")).toBe("eTat");
    expect(keepCase("I", "we")).toBe("We");
    expect(keepCase("預算", "支出")).toBe("支出");
  });
});

describe("之前用替代字型補過的字", () => {
  it("整行是原字型、完全一致，但說出哪幾個字是之前補的（以前只說完全一致）", () => {
    const doc = new mupdf.PDFDocument();
    const f = new mupdf.Font("Lato", font("Lato-Regular.ttf"));
    const ref = doc.addFont(f);
    const hex = [..."• Budget: 120.000 €"].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
    doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, `BT /F1 12 Tf 90 700 Td <${hex}> Tj ET`));
    doc.subsetFonts();
    const e = new PdfEditorEngine();
    e.addFallbackFont("Noto Serif", font("NotoSerif-Regular.ttf"), [], { kind: "serif", weight: 400 });
    e.open(save(doc));
    const l = e.getLines(0)[0];
    e.applyLineEdit(0, l.id, { text: "• Etat: 120.000 €", bbox: l.bbox });
    const after = e.getLines(0).find(x => x.text.includes("Etat"))!;
    const plan = e.planLineEdit(0, after.id, after.text);
    expect(plan.source).toBe("original");
    expect(plan.exact).toBe(true);
    expect(plan.kept?.chars).toBe("Ea"); // 子集裡沒有 E、a
    expect(plan.kept?.name).toMatch(/^Noto ?Serif$/);
    e.destroy();
  });
});

describe("開檔", () => {
  it("check：有密碼的檔丟 encrypted，目前開著的檔案不受影響", () => {
    const e = new PdfEditorEngine();
    e.open(latinDoc(["Keep me"]));
    let code = "";
    try { e.check(new Uint8Array(fs.readFileSync(path.join(FIX, "encrypted.pdf")))); } catch (err) { code = (err as { code?: string }).code ?? ""; }
    expect(code).toBe("encrypted");
    expect(txt(e.getLines(0)[0])).toBe("Keep me");
    expect(() => e.check(new Uint8Array(fs.readFileSync(path.join(FIX, "basic.pdf"))))).not.toThrow();
    expect(txt(e.getLines(0)[0])).toBe("Keep me");
    e.destroy();
  });
  it("清空文字套用＝刪掉那一行", () => {
    const e = new PdfEditorEngine();
    e.open(latinDoc(["Delete me", "Stay"]));
    const l = e.getLines(0).find(x => txt(x) === "Delete me")!;
    e.applyLineEdit(0, l.id, { text: "", bbox: l.bbox });
    expect(e.getLines(0).map(txt)).toEqual(["Stay"]);
    e.destroy();
  });
});

describe("直書", () => {
  const jp = () => font("NotoSansJP-Regular.ttf");
  /** 一個字一個字畫的直書：cols＝[x, 字, 字距] */
  function vertical(cols: [number, string, number][], size = 12): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const f = new mupdf.Font("NotoSansJP", jp());
    const ref = doc.addFont(f);
    fixFontToUnicode(doc, ref);
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", ref);
    const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    let ops = "";
    for (const [x, text, step] of cols) {
      let y = 100;
      for (const ch of text) { ops += `BT /F0 ${size} Tf 1 0 0 1 ${x} ${792 - y - size * 0.88} Tm <${hex(ch)}> Tj ET\n`; y += step; }
    }
    doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
    return save(doc);
  }

  it("字距拉開（22 pt 的字每格 30 pt）的直書也認得出來；表格裡一格一個漢字的欄（沒有假名、標點）不算", () => {
    const e = new PdfEditorEngine();
    e.open(vertical([[400, "忘年会のお知らせ", 30], [300, "甲乙丙丁戊己", 30]], 22));
    const v = e.getLines(0).filter(l => l.vertical).map(l => l.text);
    expect(v).toContain("忘年会のお知らせ");
    expect(v).not.toContain("甲乙丙丁戊己");
    e.destroy();
  });

  // report9 的直書：本文（含橫排數字「12」「20」）、本文旁的注音假名（6 pt）
  function withFurigana(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const f = new mupdf.Font("NotoSansJP", jp());
    const ref = doc.addFont(f);
    fixFontToUnicode(doc, ref);
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", ref);
    const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    let ops = "";
    const cell = (x: number, top: number, size: number, text: string, w = size) => {
      ops += `BT /F0 ${size} Tf 1 0 0 1 ${x + (size - w) / 2} ${792 - top - size * 0.88} Tm <${hex(text)}> Tj ET\n`;
    };
    let y = 100;
    for (const c of [..."本年の忘年会は、", "12", "月", "20", ..."日に開催します。"]) {
      const latin = /^[0-9]+$/.test(c);
      if (latin) y += 2.4;
      cell(300, y, 12, c, latin ? c.length * 6.6 : 12);
      y += 12 + (latin ? 2.4 : 0);
    }
    y = 136;
    for (const ch of "ぼうねんかい") { cell(312, y, 6, ch); y += 6; }
    doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
    return save(doc);
  }

  it("整欄重寫（倒過來）：旁邊的注音假名留著（以前擦掉的範圍碰到注音，一起被刪）", () => {
    const e = new PdfEditorEngine();
    e.addFallbackFont("Noto Sans JP", jp(), [], { kind: "sans", weight: 400, region: "JP" });
    e.open(withFurigana());
    const l = e.getLines(0).find(x => x.vertical && x.text.startsWith("本年"))!;
    const text = [...l.text].reverse().join(""); // 「12」「20」倒過來變成直立的兩格：比原來長，照 fit 縮小
    let fit = 0;
    try { e.applyLineEdit(0, l.id, { text, bg: [1, 1, 1] }); } catch (err) { fit = Number((err as { detail?: { fit?: number } }).detail?.fit); }
    if (fit) e.applyLineEdit(0, l.id, { text, size: fit, bg: [1, 1, 1] });
    const all = e.getLines(0).map(x => x.text);
    expect(all).toContain("ぼうねんかい");
    expect(all.some(t => t.startsWith("。す"))).toBe(true);
    e.destroy();
  });
});
