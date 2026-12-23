// 12/15 兩份再複查報告的第二階段：編輯器（直書整行編輯、拉開字距的標題、置中的一行）。
// 測試檔都在這裡自己產生，仿照測試者檔案的關鍵結構
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";

const FONTS = path.join(__dirname, "../public/fonts");
const save = (doc: mupdf.PDFDocument, opts = "compress=yes") => doc.saveToBuffer(opts).asUint8Array().slice();
const engine = () => {
  const e = new PdfEditorEngine();
  e.addFallbackFont("Noto Sans JP", jp(), [], { kind: "sans", weight: 400, region: "JP" });
  return e;
};
const jp = () => new Uint8Array(fs.readFileSync(path.join(FONTS, "NotoSansJP-Regular.ttf")));

/** 每個字的位置（從存出的檔重新抽） */
function glyphs(bytes: Uint8Array): { ch: string; x0: number; y0: number; x1: number; size: number }[] {
  const d = mupdf.Document.openDocument(bytes, "application/pdf");
  const st = d.loadPage(0).toStructuredText("");
  const out: { ch: string; x0: number; y0: number; x1: number; size: number }[] = [];
  st.walk({
    onChar(c: string, _o: mupdf.Point, _f: mupdf.Font, size: number, q: mupdf.Quad) {
      out.push({ ch: c, x0: Math.min(q[0], q[2], q[4], q[6]), y0: Math.min(q[1], q[3], q[5], q[7]), x1: Math.max(q[0], q[2], q[4], q[6]), size });
    },
  });
  st.destroy(); d.destroy();
  return out;
}

describe("直書（LibreOffice 匯出：每個字各自定位、由上往下疊）", () => {
  // 三欄：本文（含橫排數字「12」「20」）、本文旁的注音假名（6 pt）、隔壁一欄
  function vertical(): Uint8Array {
    const doc = new mupdf.PDFDocument();
    const font = new mupdf.Font("NotoSansJP", jp());
    const ref = doc.addFont(font);
    fixFontToUnicode(doc, ref); // 「年」不要記成相容表意字 U+F98E
    const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", ref);
    const hex = (s: string) => [...s].map(ch => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    let ops = "";
    const cell = (x: number, top: number, size: number, text: string, w = size) => {
      ops += `BT /F0 ${size} Tf 1 0 0 1 ${x + (size - w) / 2} ${792 - top - size * 0.88} Tm <${hex(text)}> Tj ET\n`;
    };
    const column = (x: number, top: number, cells: string[]) => {
      let y = top;
      for (const c of cells) {
        const latin = /^[0-9]+$/.test(c);
        if (latin) y += 2.4;
        cell(x, y, 12, c, latin ? c.length * 6.6 : 12);
        y += 12 + (latin ? 2.4 : 0);
      }
    };
    column(300, 100, [..."本年の忘年会は、", "12", "月", "20", ..."日に開催します。"]);
    // 注音假名：「忘年会」三格的右邊
    let y = 136;
    for (const ch of "ぼうねんかい") { cell(312, y, 6, ch); y += 6; }
    column(270, 100, [..."出欠のご連絡は、総務部へ"]);
    const page = doc.addPage([0, 0, 612, 792], 0, res, ops);
    doc.insertPage(-1, page);
    return save(doc);
  }

  it("一欄的字（含橫排數字）合成一行直書；注音假名、隔壁一欄各自一行", () => {
    const e = engine();
    e.open(vertical());
    const v = e.getLines(0).filter(l => l.vertical).map(l => l.text);
    expect(v).toContain("本年の忘年会は、12月20日に開催します。");
    expect(v).toContain("出欠のご連絡は、総務部へ");
    expect(v).toContain("ぼうねんかい");
    e.destroy();
  });

  it("換一個字：只換那一格，注音假名、後面的字（含數字）留在原位", () => {
    const e = engine();
    const src = vertical();
    e.open(src);
    const l = e.getLines(0).find(x => x.text.startsWith("本年"))!;
    e.applyLineEdit(0, l.id, { text: "今" + l.text.slice(1), bg: [1, 1, 1] } as never);
    const out = e.save();
    const text = glyphs(out).map(g => g.ch).join("");
    expect(text).toContain("今");
    expect(text).not.toContain("本");
    for (const ch of "ぼうねんかい出欠総務部") expect(text).toContain(ch);
    // 「12」「月」的位置沒變
    const pos = (b: Uint8Array, ch: string) => glyphs(b).filter(g => g.ch === ch && g.x0 > 290 && g.x0 < 315).map(g => Math.round(g.y0));
    expect(pos(out, "月")).toEqual(pos(src, "月"));
    expect(pos(out, "1")).toEqual(pos(src, "1"));
    e.destroy();
  });

  it("刪掉兩個字：後面的字往上移兩格，隔壁一欄不動", () => {
    const e = engine();
    const src = vertical();
    e.open(src);
    const l = e.getLines(0).find(x => x.text.startsWith("出欠"))!;
    e.applyLineEdit(0, l.id, { text: "出欠の連絡は総務部へ", bg: [1, 1, 1] } as never);
    const out = e.save();
    const col = (b: Uint8Array, x: number) => glyphs(b).filter(g => g.x0 > x - 5 && g.x0 < x + 8).sort((a, c) => a.y0 - c.y0);
    expect(col(out, 270).map(g => g.ch).join("")).toBe("出欠の連絡は総務部へ");
    const before = col(src, 270).find(g => g.ch === "総")!.y0, after = col(out, 270).find(g => g.ch === "総")!.y0;
    expect(before - after).toBeCloseTo(24, 0);
    // 本文那一欄一個字都沒少、位置沒變
    expect(col(out, 300).map(g => [g.ch, Math.round(g.y0)])).toEqual(col(src, 300).map(g => [g.ch, Math.round(g.y0)]));
    e.destroy();
  });

  it("加長到頁面底下放不下：丟 overflow（不會寫出頁面外）", () => {
    const e = engine();
    e.open(vertical());
    const l = e.getLines(0).find(x => x.text.startsWith("出欠"))!;
    expect(() => e.applyLineEdit(0, l.id, { text: l.text + "あ".repeat(80), bg: [1, 1, 1] } as never)).toThrow(/超過/);
    e.destroy();
  });
});

describe("橫排：拉開字距的標題、置中的一行", () => {
  function doc(ops: string): Uint8Array {
    const d = new mupdf.PDFDocument();
    const ref = d.addFont(new mupdf.Font("NotoSansJP", jp()));
    fixFontToUnicode(d, ref);
    const res = d.newDictionary(), fonts = d.newDictionary(); res.put("Font", fonts); fonts.put("F0", ref);
    d.insertPage(-1, d.addPage([0, 0, 612, 792], 0, res, ops));
    return save(d);
  }
  const font = new mupdf.Font("NotoSansJP", jp());
  const hex = (s: string) => [...s].map(ch => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");

  it("字距拉開的標題換字：字距照舊（不會擠在一起）", () => {
    const src = doc(`BT /F0 24 Tf 12 Tc 90 700 Td <${hex("年度報告")}> Tj ET\nBT /F0 12 Tf 0 Tc 90 650 Td <${hex("本文の一行目です。")}> Tj ET`);
    const e = engine();
    e.open(src);
    const l = e.getLines(0).find(x => x.text.replace(/\s/g, "").startsWith("年度"))!;
    e.applyLineEdit(0, l.id, { text: l.text.replace("年", "季"), bg: [1, 1, 1] } as never);
    const xs = glyphs(e.save()).filter(g => g.size > 20).map(g => g.x0);
    expect(xs.length).toBe(4);
    for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeCloseTo(36, 0);
    e.destroy();
  });

  it("一組置中的行（論文標題下的作者、單位）：改長改短都還是置中", () => {
    const line = (y: number, s: string) => `BT /F0 12 Tf ${306 - s.length * 6} ${y} Td <${hex(s)}> Tj ET\n`;
    // 下面的本文（左右排滿 72–540）決定新字可以排到哪裡
    const src = doc(line(700, "論文の題目") + line(680, "山田太郎、佐藤花子") + line(660, "東京大学") + `BT /F0 12 Tf 72 600 Td <${hex("本文".repeat(19) + "で")}> Tj ET`);
    const e = engine();
    e.open(src);
    const l = e.getLines(0).find(x => x.text === "東京大学")!;
    e.applyLineEdit(0, l.id, { text: "東京大学大学院工学系研究科", bg: [1, 1, 1] } as never);
    const gs = glyphs(e.save()).filter(g => g.y0 > 792 - 680 && g.y0 < 792 - 665);
    const mid = (Math.min(...gs.map(g => g.x0)) + Math.max(...gs.map(g => g.x1))) / 2;
    expect(mid).toBeCloseTo(306, 0);
    e.destroy();
  });

  it("置中的一行加長到置中放不下：說放不下（不往右延伸），照建議的字級縮小一次就置中放得下", () => {
    const line = (y: number, s: string) => `BT /F0 12 Tf ${306 - s.length * 6} ${y} Td <${hex(s)}> Tj ET\n`;
    const src = doc(line(700, "論文の題目") + line(680, "山田太郎、佐藤花子") + line(660, "東京大学") + `BT /F0 12 Tf 72 600 Td <${hex("本文".repeat(19) + "で")}> Tj ET`);
    const e = engine();
    e.open(src);
    const l = e.getLines(0).find(x => x.text === "東京大学")!;
    const text = "東京大学大学院工学系研究科・情報理工学系研究科・総合文化研究科・理学系研究科・農学生命科学研究科";
    let detail: Record<string, string | number> = {};
    try { e.applyLineEdit(0, l.id, { text, bg: [1, 1, 1] } as never); } catch (err) { detail = (err as { detail: Record<string, string | number> }).detail; }
    expect(Number(detail.available)).toBeLessThan(Number(detail.width));
    expect(detail.blocked).toBeUndefined();
    const size = Math.floor(l.size * Number(detail.available) / Number(detail.width) * 10) / 10;
    e.applyLineEdit(0, l.id, { text, size, bg: [1, 1, 1] } as never);
    const gs = glyphs(e.save()).filter(g => g.y0 > 792 - 680 && g.y0 < 792 - 662);
    const mid = (Math.min(...gs.map(g => g.x0)) + Math.max(...gs.map(g => g.x1))) / 2;
    expect(mid).toBeCloseTo(306, 0);
    expect(Math.max(...gs.map(g => g.x1))).toBeLessThanOrEqual(540.5);
    e.destroy();
  });
});
