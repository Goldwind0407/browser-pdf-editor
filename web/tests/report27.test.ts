// 12/28 第十三輪報告（Duet、Muse）：放大字級往下推、兩欄排版、深色底白字、改短再改長的底色、同名字型、跨字型的詞、陰影字、存檔不刪原字型的字、之前補的字、套用後選回同一段
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import type { PdfEditorEngine, RGB } from "../src/core/engine";
import { columnBreak, columnOf, sideBySideColumns } from "../src/core/engine/column-layout";
import { pushedArea, pushScope, staysPut } from "../src/core/engine/column-push";
import { needsRoom, paraGrowth } from "../src/core/engine/para-growth";
import { inkIsPage, plainRing } from "../src/core/engine/ring-color";
import { findApplied, findMoved } from "../src/tools/edit/reselect";
import { at, type Item, open, pdf, withSpace } from "./text-fixture";

const font = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", n)));
const block = (e: PdfEditorEngine, start: string) => e.getBlocks(0).find(b => b.text.startsWith(start))!;
const shot = (e: PdfEditorEngine) => {
  const p = e.requireDoc().loadPage(0).toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false);
  return { width: p.getWidth(), data: p.getPixels().slice() };
};
/** 照字型的字寬把文字排成 width 寬的行（英文以詞為單位、中日文以字為單位） */
const fonts = new Map<string, mupdf.Font>();
function wrap(file: string, text: string, width: number, size: number): string[] {
  let f = fonts.get(file);
  if (!f) fonts.set(file, f = new mupdf.Font("F", font(file)));
  const w = (s: string) => [...s].reduce((a, ch) => a + f!.advanceGlyph(f!.encodeCharacter(ch.codePointAt(0)!), 0), 0) * size;
  const out: string[] = [];
  let cur = "";
  for (const u of text.match(/[㐀-鿿぀-ヿ　-〿]|[^\s㐀-鿿぀-ヿ　-〿]+\s*/g)!) {
    if (cur && w(cur + u.trimEnd()) > width) { out.push(cur); cur = u; } else cur += u;
  }
  return [...out, cur];
}
/** 一段文字排成好幾行（y 是第一行的基線，由下往上算） */
const para = (file: string, text: string, x: number, y: number, width: number, size = 10, lead = 14): Item[] =>
  wrap(file, text, width, size).map((t, k) => ({ text: t, x, y: y - k * lead, size }));

const LATO = "Lato-Regular.ttf";
const LEFT = "The survey covered twelve hundred households across six districts and asked about daily travel habits, preferred routes and the reasons people gave for choosing one mode of transport over another during the week.";
const RIGHT = "Results show that shorter journeys are mostly made on foot, while longer ones depend on the season, the weather and the price of a monthly ticket, which rose twice during the period we looked at in this report.";

describe("放大字級後往下推的距離", () => {
  it("每一行都變高：下方的文字離段落最後一行的距離不變，不會壓在一起", () => {
    const body = para(LATO, LEFT, 60, 700, 480, 12, 15);
    const e = open(pdf(LATO, [...body, { text: "Net price per unit", x: 60, y: 700 - body.length * 15 - 9, size: 12 }]));
    const gap = () => block(e, "Net price").origin[1] - Math.max(...e.getLines(0).filter(l => !l.text.startsWith("Net")).map(l => l.origin[1]));
    const before = gap(), b = block(e, "The survey");
    expect(b.para).toBeTruthy();
    const size = 16;
    const said = e.pushPreview(0, b.id, b.text, { block: true, size, bbox: b.bbox });
    const y0 = block(e, "Net price").origin[1];
    e.applyBlockEdit(0, b.id, { text: b.text, size, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    expect(gap()).toBeGreaterThan(before - 1);
    // 介面說的「會往下移 x pt」和實際一樣
    expect(block(e, "Net price").origin[1] - y0).toBeCloseTo(said.by, 0);
  });
  it("paraGrowth：多的行加上原本每一行多出來的行距；沒有變就不用讓位", () => {
    expect(paraGrowth(3, 1, 20, 15)).toBe(30);
    expect(paraGrowth(3, 2, 15, 15)).toBe(30);
    expect(paraGrowth(1, 0, 20, 15)).toBe(0);
    expect(needsRoom({ added: 0, grow: 10 })).toBe(true);
    expect(needsRoom({ added: 0, grow: 0.3 })).toBe(false);
  });
});

describe("兩欄排版", () => {
  const two = (gap = 40, extra: Item[] = []) => {
    const w = (612 - 120 - gap) / 2;
    return open(pdf(LATO, [...para(LATO, LEFT, 60, 700, w), ...para(LATO, RIGHT, 60 + w + gap, 700, w), ...extra]));
  };
  it("左右欄各自是一段，加長左欄只重排左欄", () => {
    const e = two();
    const [l, r] = [block(e, "The survey"), block(e, "Results")];
    expect([l.text, r.text]).toEqual([LEFT, RIGHT]);
    expect([!!l.para, !!r.para]).toEqual([true, true]);
    const right = e.getLines(0).filter(x => x.origin[0] > 300).map(x => [x.text, ...x.origin.map(Math.round)]);
    e.applyBlockEdit(0, l.id, { text: LEFT + " The second round of the survey looked at rural districts and asked about the price of fuel.", bg: [1, 1, 1], bbox: l.bbox, pushDown: true });
    const now = block(e, "The survey");
    expect(now.para).toBeTruthy();
    expect(now.text.endsWith("price of fuel.")).toBe(true);
    expect(now.bbox[2]).toBeLessThan(l.bbox[2] + 2);
    expect(e.getLines(0).filter(x => x.origin[0] > 300).map(x => [x.text, ...x.origin.map(Math.round)])).toEqual(right);
  });
  it("加長左欄：左欄下面的跟著往下推，右欄和上面都不動；橫跨兩欄的東西開始才整頁推", () => {
    const wide = "This table covers both columns and lists the number of households in every district of the survey for each month";
    const body = (right: string): Item[] => [...para(LATO, LEFT, 60, 700, 226), { text: "Sample size", x: 60, y: 610, size: 10 }, ...para(LATO, RIGHT, 326, 700, 226), ...para(LATO, right, 326, 610, 226),
      { text: wide, x: 60, y: 480, size: 10 }, { text: "Source", x: 326, y: 460, size: 10 }];
    const e = open(pdf(LATO, body(LEFT)));
    const rows = () => e.getLines(0).map(l => [l.text.slice(0, 14), Math.round(l.origin[0]), l.origin[1]] as const);
    const before = rows(), b = block(e, "The survey");
    e.applyBlockEdit(0, b.id, { text: `${LEFT} The second round looked at rural districts and asked about the price of fuel.`, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    const after = rows(), added = e.getLines(0).length - before.length;
    const y = (list: typeof after, start: string, x: number) => list.filter(l => l[0].startsWith(start) && l[1] === x).map(l => l[2]).at(-1)!;
    expect(added).toBeGreaterThan(0);
    for (const [start, x] of [["Sample size", 60], ["This table", 60], ["Source", 326]] as const) expect(y(after, start, x) - y(before, start, x), start).toBeCloseTo(14 * added, 0);
    // 右欄：表格以上每一行都在原位，一行不多、一行不少
    const right = (list: typeof after) => list.filter(l => l[1] === 326 && l[0] !== "Source").map(l => `${l[0]} ${l[2].toFixed(2)}`);
    expect(right(after)).toEqual(right(before));
  });
  it("右欄有搬不動的東西（圖片遮罩）：不影響左欄往下推", () => {
    const doc = mupdf.PDFDocument.openDocument(pdf(LATO, [...para(LATO, LEFT, 60, 700, 226), { text: "Sample size", x: 60, y: 610, size: 10 }, ...para(LATO, RIGHT, 326, 700, 226)]), "application/pdf").asPDF()!;
    const mask = doc.addRawStream(new Uint8Array([0x0f, 0xf0]), { Type: "XObject", Subtype: "Image", Width: 8, Height: 2, ImageMask: true, BitsPerComponent: 1 });
    const page = (doc.loadPage(0) as mupdf.PDFPage).getObject(), res = page.get("Resources"), xo = doc.newDictionary();
    xo.put("Im1", mask); res.put("XObject", xo);
    const old = page.get("Contents"), list = doc.newArray(); list.push(old); list.push(doc.addStream("q 60 0 0 40 400 540 cm /Im1 Do Q", {})); page.put("Contents", list);
    const e = open(doc.saveToBuffer("").asUint8Array().slice());
    const b = block(e, "The survey"), y0 = block(e, "Sample").origin[1];
    e.applyBlockEdit(0, b.id, { text: `${LEFT} The second round looked at rural districts and asked about the price of fuel.`, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    expect(block(e, "Sample").origin[1]).toBeGreaterThan(y0 + 10);
  });
  it("兩欄靠得很近，同一個高度的字不併成一行", () => {
    const e = two(5);
    expect(e.getLines(0).every(l => l.bbox[2] < 310 || l.origin[0] > 300)).toBe(true);
    expect([block(e, "The survey").text, block(e, "Results").text]).toEqual([LEFT, RIGHT]);
  });
  it("表格的各列不會併成一段", () => {
    const rows = ["Annual support contract", "On-site training day", "Extended warranty plan", "Data migration service", "Priority phone support", "Custom report design"];
    const e = open(pdf(LATO, rows.flatMap((t, k): Item[] => [{ text: t, x: 60, y: 700 - 16 * k, size: 10 }, { text: `${k + 2} units per site and year`, x: 260, y: 700 - 16 * k, size: 10 }, { text: `${(k + 3) * 125}.00`, x: 480, y: 700 - 16 * k, size: 10 }])));
    expect(e.getBlocks(0).filter(b => b.para).map(b => b.text)).toEqual([]);
  });
  const L = (x: number, right: number, base: number, size = 10) => ({ x, right, base, size });
  const col = (x: number, right: number, from: number, n: number, size = 10) => Array.from({ length: n }, (_, k) => L(x, right, from + 14 * k, size));
  it("sideBySideColumns：單欄、只有一兩行並排時沒有欄；圖說和內文、縮排的首行算同一欄", () => {
    expect(sideBySideColumns(col(60, 550, 100, 20))).toEqual([]);
    expect(sideBySideColumns([...col(60, 290, 100, 2), ...col(320, 550, 100, 2)])).toEqual([]);
    const cols = sideBySideColumns([...col(60, 290, 100, 30), ...col(320, 550, 100, 5, 8), ...col(320, 550, 180, 20), ...col(330, 550, 200, 4)]);
    expect(cols.map(c => [c.left, c.right])).toEqual([[60, 290], [320, 550]]);
    // 圖說最後一行、內文第一行和第二行都在同一欄（以前圖說自己一欄，段落從第一行後面斷開）
    expect([L(320, 550, 156, 8), L(330, 550, 180), L(320, 550, 194)].map(l => columnOf(cols, l))).toEqual([1, 1, 1]);
    expect(columnOf(cols, L(60, 550, 80))).toBe(-1); // 跨欄的標題
  });
  it("pushScope：只有同一欄；單欄、字比這一欄寬時整頁推", () => {
    const cols = sideBySideColumns([...col(60, 290, 100, 20), ...col(320, 550, 100, 20)]);
    const table: [number, number, number, number] = [60, 420, 550, 440];
    const s = pushScope(cols, [60, 280], 200, [[60, 210, 280, 222], [320, 210, 550, 222], table])!;
    expect([s.left, s.right, s.limit]).toEqual([-Infinity, 302, 420]);
    expect([staysPut(s, [320, 210, 550, 222]), staysPut(s, [60, 210, 280, 222]), staysPut(s, table), staysPut(s, [320, 450, 400, 462])]).toEqual([true, false, false, false]);
    expect(pushedArea(s, 200, 700, [0, 0, 612, 792])).toEqual([[-1, 200, 302, 700], [-1, 420, 613, 700]]);
    expect(pushScope([], [60, 280], 200, [])).toBeNull();
    expect(pushScope(cols, [60, 340], 200, [])).toBeNull();
    expect(pushedArea(null, 200, 700, [0, 0, 612, 792])).toEqual([[-1, 200, 613, 700]]);
  });
  it("columnBreak：從右欄的左緣切開；同一欄裡的好幾段不切", () => {
    const cols = sideBySideColumns([...col(60, 290, 100, 10), ...col(300, 550, 100, 10)]);
    expect(columnBreak(cols, [60, 150, 300, 420], 128, 10)).toBe(2);
    expect(columnBreak(cols, [60, 150, 220], 128, 10)).toBe(-1);
    expect(columnBreak(cols, [300, 420], 128, 10)).toBe(-1);
  });
});

describe("換過底色的標題", () => {
  const SC = "NotoSansSC-Bold.ttf";
  const near = (px: number[], c: RGB) => px.every((v, k) => Math.abs(v - 255 * c[k]) < 4);
  /** 標題和副標題都以 306 為中心，下面一行內文 */
  const file = (size = 20) => {
    const t = "华东区客户研究报告", sub = "受访者组别与人数统计说明";
    return open(pdf(SC, [{ text: t, x: 306 - (t.length * size) / 2, y: 700, size }, { text: sub, x: 306 - sub.length * 5, y: 670, size: 10 }, { text: "修订版组别划分方式与人数统计受访者一二三四五六七八九十说明".repeat(2).slice(0, 41), x: 60, y: 600, size: 12 }])); // 內文 60～552：標題改長後放得下
  };
  const edit = (e: PdfEditorEngine, from: string, text: string, o: { bg?: RGB; color?: RGB } = {}) => {
    const l = e.getLines(0).find(x => x.text.startsWith(from))!;
    e.applyLineEdit(0, l.id, { text, bg: o.bg ?? e.detectBackground(0, l.bbox), bgChosen: !!o.bg, bbox: l.bbox, ...(o.color ? { color: o.color } : {}) });
    return e.getLines(0).find(x => x.text.startsWith(text.slice(0, 3)) && Math.abs(x.origin[1] - l.origin[1]) < 1)!;
  };
  it("深綠底白字改短：兩邊不留舊的綠底", () => {
    const GREEN: RGB = [0.078, 0.325, 0.176], e = file();
    const long = edit(e, "华东区", "华东区客户研究报告修订版", { bg: GREEN, color: [1, 1, 1] });
    const short = edit(e, "华东区", "华东区");
    const s = shot(e), y = (long.bbox[1] + long.bbox[3]) / 2;
    for (const x of [long.bbox[0] + 4, short.bbox[0] - 6, short.bbox[2] + 6, long.bbox[2] - 4]) expect(at(s, x, y), `x=${x.toFixed(0)}`).toEqual([255, 255, 255]);
    expect(near(at(s, short.bbox[0] + 1, short.bbox[1] + 1), GREEN)).toBe(true);
  });
  it("改短再改長：底色是連續的一整塊", () => {
    const BLUE: RGB = [0.878, 0.906, 1], e = file(12);
    edit(e, "华东区", "华东区", { bg: BLUE });
    const long = edit(e, "华东区", "华东区受访者组别划分方式");
    const s = shot(e);
    for (let x = long.bbox[0] + 1; x < long.bbox[2] - 1; x += 3) expect(near(at(s, x, long.bbox[1] + 0.8), BLUE), `x=${x.toFixed(0)} ${at(s, x, long.bbox[1] + 0.8)}`).toBe(true);
  });
  it("inkIsPage、plainRing：大半和字同色時，同色的是頁面", () => {
    expect(inkIsPage(100, 20)).toBe(true);
    expect(inkIsPage(100, 80)).toBe(false);
    expect(inkIsPage(4, 0)).toBe(false);
    expect(plainRing([0xffffff, 0xffffff, 0xffffff, 0x14532d]).color).toEqual([1, 1, 1]);
  });
});

describe("同一段裡有好幾份字型", () => {
  it("日文段落加長三次：每一行都在段落的範圍裡，不會擠成一行", () => {
    const JP = "NotoSerifJP-Regular.ttf";
    const text = "本見積書にはソフトウェアのライセンス、設置作業、一年間の保守サービスが含まれます。お支払いは契約時に半額、検収後に残額をお願いいたします。";
    const adds = ["納品は発注日から三週間後を予定しております。", "有効期限は本書発行日より三十日間です。", "追加の研修をご希望の場合は別途ご相談ください。"];
    const e = open(pdf(JP, para(JP, text, 72, 700, 468, 12, 20)));
    const name = e.getSpans(0)[0].baseFont;
    // 完整版裡，原檔已經有的字寬度不同：真實的檔子集重新編號過，拿原檔的字碼去查完整版會查到別的字，效果一樣
    e.registerFont(name, withSpace(JP, 0.37, [...new Set(text)].join("")), { trustName: true, matchName: name });
    for (const add of adds) {
      const b = block(e, "本見積書");
      e.applyBlockEdit(0, b.id, { text: b.text + add, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    }
    const lines = e.getLines(0).map(l => [...l.text].length);
    expect(Math.max(...lines), lines.join()).toBeLessThanOrEqual(40); // 468 / 12 = 39 個字，行尾標點可以多一個
    expect(block(e, "本見積書").text.endsWith("ご相談ください。")).toBe(true);
  });
  it("行首的詞用到兩種字型：下載後重開還是一整段", () => {
    const text = "Le chiffre d’affaires progresse de douze pour cent ce trimestre, surtout dans les magasins du sud et sur le site internet.";
    const split: string[] = [];
    // 前面多放幾個詞，讓「Zoé」落在各種位置，一定有幾次剛好在行首
    for (const pad of ["", " net", " bien", " encore", " toujours", " doucement", " net bien", " encore net", " toujours bien", " doucement net", " encore toujours", " doucement encore"]) {
      const e = open(pdf(LATO, para(LATO, text, 60, 700, 300, 12, 16)));
      e.addFallbackFont("Noto Serif", font("NotoSerif-Regular.ttf"), [], { kind: "serif", weight: 400 });
      const b = block(e, "Le chiffre");
      e.applyBlockEdit(0, b.id, { text: `${text}${pad} WWune formation est prévue dans les magasins pour toute la saison.`, bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
      const r = open(e.save());
      if (r.getBlocks(0).length !== 1) split.push(`${pad}: ${r.getBlocks(0).map(x => x.text.slice(0, 12)).join(" | ")}`);
    }
    expect(split).toEqual([]);
  });
  it("之前補過的字在上面幾行、這次的新字都有：說明仍說出補過的字，不說完全一致", () => {
    const e = open(pdf(LATO, para(LATO, LEFT, 60, 700, 300, 12, 16)));
    e.addFallbackFont("Noto Serif", font("NotoSerif-Regular.ttf"), [], { kind: "serif", weight: 400 });
    const b = block(e, "The survey");
    e.applyBlockEdit(0, b.id, { text: LEFT.replace("twelve", "Ötzi twelve"), bg: [1, 1, 1], bbox: b.bbox, pushDown: true });
    const n = block(e, "The survey");
    const plan = e.planBlockEdit(0, n.id, n.text + " The end.");
    expect([plan.source, plan.exact]).toEqual(["original", true]);
    expect(plan.kept?.chars).toContain("Ö");
    // 把補的字刪掉：說明不再提它
    expect(e.planBlockEdit(0, n.id, n.text.replace("Ötzi ", "") + " The end.").kept).toBeUndefined();
  });
});

describe("陰影字混用兩種字型", () => {
  it("陰影不會變成重複的碎塊", () => {
    const text = "Big Deals", doc = new mupdf.PDFDocument(), f = new mupdf.Font("Lato", font("Lato-Bold.ttf")), g = new mupdf.Font("Noto Sans Bold", font("NotoSans-Bold.ttf"));
    const fd = doc.newDictionary(); fd.put("F1", doc.addFont(f)); fd.put("F2", doc.addFont(g));
    // 「Big D」用原字型，e、a、l、s 各自一段（兩種字型輪流）
    const parts: [string, 1 | 2][] = [["Big D", 1], ["e", 2], ["a", 1], ["l", 2], ["s", 1]];
    const draw = (dx: number, c: number) => {
      let x = 72 + dx;
      return parts.map(([t, k]) => {
        const q = k === 1 ? f : g, gids = [...t].map(ch => q.encodeCharacter(ch.codePointAt(0)!));
        const op = `BT ${c} g /F${k} 40 Tf ${x} ${600 - dx} Td <${gids.map(n => n.toString(16).padStart(4, "0")).join("")}> Tj ET`;
        x += gids.reduce((a, n) => a + q.advanceGlyph(n, 0), 0) * 40;
        return op;
      }).join("\n");
    };
    const res = doc.newDictionary(); res.put("Font", fd);
    doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, `0.1 0.1 0.3 rg 0 0 612 792 re f\n${draw(3, 0)}\n${draw(0, 1)}`));
    const e = open(doc.saveToBuffer("").asUint8Array().slice());
    expect(e.getLines(0).map(l => l.text.replace(/\s/gu, " "))).toEqual([text]);
  });
});

describe("存檔", () => {
  /** 整套嵌入、沒有子集化的字型（Canva 會留著沒用到的字） */
  const whole = () => {
    const doc = new mupdf.PDFDocument(), f = new mupdf.Font("Brand", font(LATO)), fd = doc.newDictionary(), res = doc.newDictionary();
    fd.put("F1", doc.addFont(f)); res.put("Font", fd);
    const hex = (t: string) => [...t].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, `BT /F1 20 Tf 72 700 Td <${hex("Big Savings")}> Tj ET BT /F1 12 Tf 72 600 Td <${hex("Off")}> Tj ET`));
    return doc.saveToBuffer("compress=yes").asUint8Array().slice();
  };
  it("原檔字型裡沒用到的字留著：下載後再改字仍用原字型", () => {
    const e = open(whole());
    const off = e.getLines(0).find(l => l.text === "Off")!;
    e.applyLineEdit(0, off.id, { text: "On", bg: [1, 1, 1], bbox: off.bbox });
    const r = open(e.save()), l = r.getLines(0).find(x => x.text.startsWith("Big"))!;
    expect(r.planLineEdit(0, l.id, "Big Deals")).toMatchObject({ source: "original", exact: true });
  });
  it("改字時加進去的字型仍然只留用到的字", () => {
    const e = open(whole());
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400, region: "TC" });
    const l = e.getLines(0).find(x => x.text.startsWith("Big"))!;
    e.applyLineEdit(0, l.id, { text: "Big 特價", bg: [1, 1, 1], bbox: l.bbox });
    expect(e.save().length).toBeLessThan(whole().length + 60_000);
  });
});

describe("套用後選回同一段", () => {
  const s = (text: string, x: number, y: number, w = 100) => ({ text, origin: [x, y], bbox: [x, y - 10, x + w, y + 3] });
  const was = { origin: [200, 100], bbox: [200, 90, 400, 103] as const };
  it("置中的字改短，起點往右移：同一條基線、範圍重疊、字一樣的那一段", () => {
    const row = [s("左邊的標籤", 50, 100), s("報告", 280, 100, 40), s("報告", 280, 130, 40)];
    expect(findApplied(row, was, "報告")).toBe(row[1]);
  });
  it("起點沒變的優先；旁邊的欄位、清空後剩下的字都不選", () => {
    const row = [s("A", 200, 100), s("新的字", 230, 100)];
    expect(findApplied(row, was, "新的字")).toBe(row[0]);
    expect(findApplied([s("隔壁欄", 390, 100, 200)], was, "新的字")).toBeUndefined();
    expect(findApplied([s("別的字", 210, 100)], was, "")).toBeUndefined();
  });
  it("findMoved：被往下推的那一段，用文字和左右位置找", () => {
    const row = [s("小計", 60, 100), s("小計", 60, 260), s("小計", 300, 118)];
    expect(findMoved(row, { origin: [60, 240], text: "小計" })).toBe(row[1]);
    expect(findMoved(row, { origin: [60, 240], text: "合計" })).toBeUndefined();
  });
});
