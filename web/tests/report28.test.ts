// 12/28 第十四輪報告（Duet、Muse）：行尾的連字號、表格裡縮小的字、放大後的段距、改一個字後的字級、深色底標題的舊底色、頁碼從 0 開始、補字的說法
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import type { PdfEditorEngine } from "../src/core/engine";
import { collectWords, hyphenBetween, joinHyphen } from "../src/core/hyphen";
import { minGap } from "../src/core/engine/push-room";
import { cellBreaks } from "../src/core/engine/table-cells";
import { otherCodes, preferDrawnCodes } from "../src/core/engine/code-choice";
import { pdfToDocx } from "../src/core/to-word";
import { type Item, open, pdf } from "./text-fixture";

const LATO = "Lato-Regular.ttf";
const block = (e: PdfEditorEngine, start: string) => e.getBlocks(0).find(b => b.text.startsWith(start))!;
const line = (e: PdfEditorEngine, text: string) => e.getLines(0).find(l => l.text === text)!;
const rows = (lines: string[], x: number, y: number, lead = 14, size = 10): Item[] => lines.map((text, k) => ({ text, x, y: y - k * lead, size }));
const white: [number, number, number] = [1, 1, 1];

describe("行尾的連字號", () => {
  // 第一行斷在「sequence-」、第三行斷在「transduc-」；後面的段落有寫成一個字的 transduction
  const LINES = [
    "Recurrent memory models are based on attention instead of sequence-",
    "aligned recurrence and perform well on simple questions, while the first",
    "model for language and for all of the other tasks here relies on transduc-",
    "tion without any recurrence at all in the network.",
  ];
  const OTHER = "The first transduction model reads one sequence at a time";
  const doc = () => pdf(LATO, [...rows(LINES, 60, 700), { text: OTHER, x: 60, y: 600, size: 10 }]);

  it("改英文段落：詞本來就有的連字號留著，斷字的連字號拿掉", () => {
    const e = open(doc()), b = block(e, "Recurrent");
    expect(b.para).toBeTruthy();
    expect(b.text).toContain("instead of sequence-aligned recurrence");
    expect(b.text).toContain("relies on transduction without");
    e.applyBlockEdit(0, b.id, { text: b.text.replace("simple questions", "simple and long questions"), bg: white, bbox: b.bbox, pushDown: true });
    const all = e.getLines(0).map(l => l.text.trimEnd()).join("\n");
    expect(all.replace(/-\n/g, "-").replace(/\n/g, " ")).toContain("sequence-aligned");
    expect(all).not.toMatch(/sequencealigned|transduc-/);
  });
  it("轉成 Word：斷字接起來，詞本來就有的連字號留著", () => {
    const text = docxText(pdfToDocx(doc()).bytes);
    expect(text).toContain("relies on transduction without");
    expect(text).toContain("sequence-aligned");
  });
  it("看文件別處怎麼寫；看不出來時的規則", () => {
    const en = collectWords(["the output of the model is a sequence", "self-attention is used by the encoder", "a well known framework"]);
    expect([["self", "attention"], ["sequence", "aligned"], ["model", "ing"], ["frame", "work"], ["out", "put"], ["trans", "lation"]].map(([a, b]) => joinHyphen(a, b, en)))
      .toEqual(["keep", "keep", "join", "join", "join", "join"]);
    expect(joinHyphen("English", "to-German", en)).toBe("keep");
    expect(joinHyphen("short", "and long-term", en)).toBe("space");
    // 德文的複合詞連寫：兩邊都是詞也是斷字；懸掛的連字號後面要空一格
    const de = collectWords(["der Kunde und die Beratung", "die Daten sind das Ergebnis"]);
    expect(joinHyphen("Kunden", "beratung", de)).toBe("join");
    expect(joinHyphen("Haupt", "und Nebenwirkungen", de)).toBe("space");
    expect([hyphenBetween("COVID-", "19 cases", () => en), hyphenBetween("E-", "Mail", () => en), hyphenBetween("TRANSLA-", "TION", () => en), hyphenBetween("a dash -", "next", () => en), hyphenBetween("plain", "next", () => en)]).toEqual(["keep", "keep", "join", null, null]);
  });
});

describe("同一個字有好幾個字碼", () => {
  it("選真的有字形的：LaTeX 的「-」寫成 2D，不是沒有字形的 AD", () => {
    const names = new Map([[0x2d, "hyphen"], [0x31, "one"]]), charSet = new Set(["hyphen", "one"]);
    const codes = new Map([["-", ["AD", "2D"]], ["1", ["31"]]]);
    const pick = (f: Parameters<typeof preferDrawnCodes>[2]) => preferDrawnCodes(new Map([["-", "AD"], ["1", "31"]]), codes, f).get("-");
    expect(pick({ names, charSet })).toBe("2D");
    expect(pick({ names })).toBe("2D"); // 字型沒有列出字形名稱
    expect(pick({ names: new Map() })).toBe("2D"); // 沒有 Differences：字碼就是 ASCII 碼的那個
    expect(pick({ names: new Map([[0xad, "hyphen"], [0x2d, "minus"]]), charSet: new Set(["hyphen"]) })).toBe("AD");
    expect(pick({ names, charSet, widths: new Map([[0xad, 333], [0x2d, 0]]) })).toBe("AD"); // 寬度 0 的不能用
    expect(otherCodes(new Map([["-", "2D"], ["1", "31"]]), new Map([["-", ["00AD", "002D"]], ["1", ["31"]]]), false)).toEqual(new Map([["-", ["AD"]]]));
  });
  it("往下推、改字之後，畫面上的連字號還在", () => {
    const e = open(twoHyphens()), ink = () => dashInk(e);
    const before = ink();
    const same = (n: number) => Math.abs(n - before[0]) <= 0.35 * before[0]; // 橫線，不是空的、也不是缺字的方框
    expect(before[0] > 0 && before.every(same), JSON.stringify(before)).toBe(true);
    const b = block(e, "Self-attention");
    e.applyBlockEdit(0, b.id, { text: `${b.text} It is also used in the state-of-the-art models for the other tasks in this paper.`, bg: white, bbox: b.bbox, pushDown: true });
    const after = ink();
    expect(after.length).toBeGreaterThan(before.length);
    expect(after.every(same), JSON.stringify([before, after])).toBe(true);
  });
});

describe("往下推時搬動的文字", () => {
  it("左右對齊撐開的空白、每個字左右的位置都不變", () => {
    const e = open(justified());
    const row = (start: string) => {
      const y = e.getLines(0).find(l => l.text.replace(/\s/g, " ").startsWith(start))!.origin[1];
      return chars(e).filter(c => Math.abs(c.y - y) < 0.5).sort((p, q) => p.x - q.x);
    };
    const xs = () => ["Results", "depend", "rose"].flatMap(row);
    const y = () => row("Results")[0].y;
    const x0 = xs(), y0 = y(), b = block(e, "The");
    e.applyBlockEdit(0, b.id, { text: `${b.text} The second round looked at rural districts and asked about the price of fuel.`, bg: white, bbox: b.bbox, pushDown: true });
    expect(y()).toBeGreaterThan(y0 + 5);
    const now = xs();
    expect(now.map(c => c.ch).join("")).toBe(x0.map(c => c.ch).join(""));
    expect(Math.max(...now.map((c, k) => Math.abs(c.x - x0[k].x)))).toBeLessThan(0.1);
  });
});

describe("多打幾行，下面是大字和斜放的字", () => {
  // 傳單：小字的日期、大字的一行、轉了 -18 度的貼紙
  const doc = () => pdf(LATO, [
    { text: "Fifteenth of August", x: 80, y: 640, size: 20 }, { text: "EARLY TICKETS", x: 80, y: 570, size: 28 },
    { text: "HALF OFF", x: 300, y: 420, size: 30, turn: -18 },
  ]);
  const typed = (n: number) => {
    const e = open(doc()), l = line(e, "Fifteenth of August"), find = (t: string) => e.loadSpans(0).spans.find(s => s.text.trim() === t);
    const was = find("HALF OFF")!;
    e.applyLineEdit(0, l.id, { text: Array(n).fill(l.text).join("\n"), bg: white, bbox: l.bbox, pushDown: true });
    return { e, big: find("EARLY TICKETS"), turned: find("HALF OFF"), was, last: 792 - 640 + (n - 1) * 24 };
  };
  it("下面那行大字不會被刪掉，也不和新的行碰在一起", () => {
    const { big, last } = typed(3);
    expect(big).toBeTruthy();
    expect(big!.origin[1] - last).toBeGreaterThan(0.72 * 28 + 0.2 * 20); // 大寫字的高度 ＋ 小字往下伸的部分
  });
  it("往下推時，斜放的字保持原本的角度", () => {
    const { turned, was, big } = typed(4);
    expect(was.dir[1]).toBeCloseTo(Math.sin(Math.PI / 10), 2);
    expect(turned?.dir.map(v => +v.toFixed(2))).toEqual(was.dir.map(v => +v.toFixed(2)));
    expect(turned!.origin[0]).toBeCloseTo(was.origin[0], 1);
    expect(turned!.origin[1] - was.origin[1]).toBeCloseTo(big!.origin[1] - (792 - 570), 1);
    expect(turned!.bbox[2] - turned!.bbox[0]).toBeCloseTo(was.bbox[2] - was.bbox[0], 0);
  });
});

describe("往下推時照原本的畫法", () => {
  // 仿粗體（2 Tr）和一般的字接在一起；下面一行是看不見的字（3 Tr，OCR）
  const doc = () => {
    const d = mupdf.PDFDocument.openDocument(pdf(LATO, [...rows(["First line here"], 60, 700), { text: "Bold text", x: 60, y: 680, size: 10 }, { text: "Hidden words", x: 60, y: 660, size: 10 }]), "application/pdf") as mupdf.PDFDocument;
    const c = d.loadPage(0) as mupdf.PDFPage, st = c.getObject().get("Contents");
    const src = st.readStream().asString().split("\n");
    src[1] = src[1].replace("Tf", "Tf 1 0 0 RG 0.4 w 2 Tr") + " 0 Tr"; src[2] = src[2].replace("Tf", "Tf 3 Tr") + " 0 Tr";
    st.writeStream(src.join("\n"));
    return d.saveToBuffer("").asUint8Array().slice();
  };
  it("描邊的粗體照樣描邊，隱藏的字還是看不見", () => {
    const e = open(doc()), l = line(e, "First line here");
    e.applyLineEdit(0, l.id, { text: Array(4).fill(l.text).join("\n"), bg: white, bbox: l.bbox, pushDown: true });
    const got: string[] = [], page = e.requireDoc().loadPage(0);
    const dev = new mupdf.Device({
      strokeText(_t, s) { got.push(`stroke ${s.getLineWidth().toFixed(1)}`); }, ignoreText() { got.push("hidden"); },
    });
    page.run(dev, mupdf.Matrix.identity); dev.close();
    expect(got).toEqual(["stroke 0.4", "hidden"]);
    expect(line(e, "Bold text").origin[1]).toBeGreaterThan(792 - 680 + 5);
    expect(line(e, "Hidden words").origin[1]).toBeGreaterThan(792 - 660 + 5);
  });
});

describe("表格裡的字縮小後", () => {
  const TABLE: Item[] = [["Consulting", "12", "90.00"], ["Training day", "3", "450.00"], ["Licence", "25", "18.00"]]
    .flatMap(([a, b, c], k): Item[] => [{ text: a, x: 60, y: 700 - 20 * k, size: 10 }, { text: b, x: 260, y: 700 - 20 * k, size: 10 }, { text: c, x: 330, y: 700 - 20 * k, size: 10 }]);
  it("離隔壁那一格只剩一點點，仍然是兩格", () => {
    const f = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", LATO))));
    const text = "Consulting for the introduction of the accounting software";
    const e = open(pdf(LATO, [...TABLE, { text, x: 60, y: 500, size: 10 }])), cell = line(e, "Consulting");
    const em = [...text].reduce((a, ch) => a + f.advanceGlyph(f.encodeCharacter(ch.codePointAt(0)!), 0), 0);
    const size = Math.floor(197 / em * 100) / 100; // 剛好離下一格 3 pt
    e.applyLineEdit(0, cell.id, { text, size, bg: white, bbox: cell.bbox });
    const got = e.getLines(0).filter(l => l.text === text).find(l => l.origin[1] < 200)!;
    expect(got, e.getLines(0).map(l => l.text).join(" | ")).toBeTruthy();
    expect(260 - got.bbox[2]).toBeLessThan(4);
    expect(line(e, "12").origin[0]).toBeCloseTo(260, 0);
  });
  const c = (x: number, right: number, base: number, text = "x") => ({ x, right, base, size: 10, text });
  it("cellBreaks：和別列的格對齊才切；只是同一行的下一個詞不切", () => {
    const grid = [[c(60, 257, 100), c(260, 272, 100)], [c(60, 100, 120)], [c(260, 266, 120)]];
    expect(cellBreaks(grid)).toEqual([[1], [], []]);
    // 段落裡兩段字的空隙，上下幾行沒有對齊的格
    expect(cellBreaks([[c(60, 200, 100), c(203, 400, 100)], [c(60, 180, 114), c(183, 390, 114)], [c(60, 390, 128)]])).toEqual([[], [], []]);
    // 本來就有空白、或兩段連在一起
    expect(cellBreaks([[c(60, 257, 100, "a "), c(260, 272, 100)], ...grid.slice(1)])[0]).toEqual([]);
    expect(cellBreaks([[c(60, 259.5, 100), c(260, 272, 100)], ...grid.slice(1)])[0]).toEqual([]);
    // 靠右對齊的金額是下一格；左右對齊的內文每一行右緣都一樣，符號後面的字不是
    expect(cellBreaks([[c(60, 255, 100), c(258, 290, 100, "1,500")], [c(60, 100, 120)], [c(253, 290, 120, "24,000")]])[0]).toEqual([1]);
    expect(cellBreaks([[c(305, 398, 100), c(401, 548, 100, "3 MJ. In his scenario, dust")], [c(42, 285, 112)], [c(305, 548, 112, "planets of 5 au and")], [c(530, 548, 124, "(3)")], [c(42, 285, 124)]])[0]).toEqual([]);
  });
});

describe("放大段落後和下一段的距離", () => {
  const P = ["The survey covered twelve hundred households across six districts and asked", "about daily travel habits, preferred routes and the reasons people gave for", "choosing one mode."];
  const NEXT = "Results show that shorter journeys are mostly made on foot.";
  const at = (gap: number) => open(pdf(LATO, [...rows(P, 60, 700, 16, 11), { text: NEXT, x: 60, y: 700 - 32 - gap, size: 11 }]));
  const grow = (e: PdfEditorEngine, size: number, pushDown = true) => {
    const b = block(e, "The survey"), y0 = line(e, NEXT).origin[1];
    const said = e.pushPreview(0, b.id, b.text, { block: true, size, bbox: b.bbox });
    e.applyBlockEdit(0, b.id, { text: b.text, size, bg: white, bbox: b.bbox, pushDown });
    const own = e.getLines(0).filter(l => l.text !== NEXT).map(l => l.origin[1]).sort((p, q) => p - q);
    return { moved: line(e, NEXT).origin[1] - y0, said: said.by, gap: line(e, NEXT).origin[1] - own.at(-1)!, lead: own.at(-1)! - own.at(-2)! };
  };
  it("段距變得比段落裡的行距還小時往下推，介面說的距離和實際一樣", () => {
    const r = grow(at(21), 12);
    expect(r.gap).toBeGreaterThan(r.lead * 1.05);
    // 差多少推多少，不是把段落多出來的高度整個推下去
    expect(r.moved).toBeGreaterThan(0.5);
    expect(r.moved).toBeLessThan(3);
    expect(r.moved).toBeCloseTo(r.said, 1);
  });
  it("原本就緊貼著的不另外拉開；沒勾往下推時照舊寫進空位", () => {
    expect(grow(at(18.5), 12).moved).toBeCloseTo(0, 1);
    expect(grow(at(21), 12, false).moved).toBeCloseTo(0, 1);
  });
  it("下方空位夠：不動", () => { expect(grow(at(60), 12).moved).toBeCloseTo(0, 1); });
  it("minGap：原本就貼著的（表格、清單）照舊；有段距的留 1.1 行", () => {
    expect([minGap(24, 20, true), minGap(21, 20, true), minGap(24, 20, false)].map(v => +v.toFixed(1))).toEqual([22, 18, 18]);
  });
});

describe("改一個字後的字級", () => {
  it("右邊是空的：改六次還是 12 pt，字距也沒有壓縮", () => {
    const e = open(pdf(LATO, [{ text: "Order no. A-1250 QOGW6", x: 60, y: 700, size: 12 }, { text: "Date 5 May", x: 60, y: 660, size: 12 }]));
    let now = "Order no. A-1250 QOGW6";
    for (const to of ["Order no. Q-1250 QOGW6", "Order no. Q-1260 QOGW6", "Order no. O-1260 QOGW6", "Order no. Q-1266 QOGW6", "Order no. G-1266 QOGW6", "Order no. W-1266 QOGW6"]) {
      const l = line(e, now);
      e.applyLineEdit(0, l.id, { text: to, bg: white, bbox: l.bbox });
      now = to;
    }
    expect(line(e, now).size).toBeCloseTo(12, 2);
    expect([...content(e).matchAll(/([\d.]+) Tz/g)].map(m => +m[1]).filter(v => Math.abs(v - 100) > 0.01)).toEqual([]);
  });
});

describe("深色底的標題改短", () => {
  it("舊位置的底色真的拿掉，不是用白色蓋住", () => {
    const TITLE = "Customer research report", GREEN: [number, number, number] = [0.08, 0.33, 0.18];
    const e = open(pdf(LATO, [{ text: TITLE, x: 60, y: 700, size: 24 }, { text: "The first paragraph of the report", x: 60, y: 640, size: 11 }]));
    const b1 = block(e, "Customer"), old = b1.bbox;
    e.applyBlockEdit(0, b1.id, { text: TITLE, color: white, bg: GREEN, bgChosen: true, bbox: b1.bbox, pushDown: true });
    const b2 = block(e, "Customer");
    e.applyBlockEdit(0, b2.id, { text: "Customer", bg: GREEN, bgChosen: false, bbox: b2.bbox, pushDown: true });
    const kept = block(e, "Customer").bbox;
    // 放大到各種比例：舊底色的位置都是純白
    for (const s of [1, 1.31, 1.7, 2.2]) {
      const p = e.requireDoc().loadPage(0).toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false), w = p.getWidth(), d = p.getPixels();
      let dark = 0;
      for (let y = Math.floor((old[1] - 5) * s); y < (old[3] + 5) * s; y++) for (let x = Math.ceil((kept[2] + 4) * s); x < (old[2] + 6) * s; x++) if (Math.min(...d.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)) < 255) dark++;
      expect(dark, `${s} 倍`).toBe(0);
    }
    const wide: number[] = [];
    const sharp = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    e.requireDoc().loadPage(0).run(new mupdf.Device({
      fillPath(path: mupdf.Path, _eo: boolean, ctm: mupdf.Matrix, _cs: unknown, color: number[]) { if (color[0] < 0.5) { const q = path.getBounds(sharp, ctm); wide.push(q[2] - q[0]); } },
    } as unknown as ConstructorParameters<typeof mupdf.Device>[0]), mupdf.Matrix.identity);
    expect(wide.length).toBeGreaterThan(0);
    expect(Math.max(...wide)).toBeLessThan(kept[2] - kept[0] + 12);
  });
});

describe("補過字之後的字型說明", () => {
  it("記得那一份字型是這次補上的；原檔本來就有的另一份不算", () => {
    const FULL = new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", LATO)));
    const e = open(pdf(LATO, [{ text: "Order 1250", x: 60, y: 700 }, { text: "Date 5 May", x: 60, y: 660 }]));
    const name = line(e, "Order 1250").baseFont;
    e.registerFont(name, FULL, { trustName: true });
    const l = line(e, "Order 1250");
    expect(e.planLineEdit(0, l.id, "Order 1250 XQ")).toMatchObject({ source: "registered", exact: true });
    e.applyLineEdit(0, l.id, { text: "Order 1250 XQ", bg: white, bbox: l.bbox });
    const again = e.planLineEdit(0, line(e, "Date 5 May").id, "Date 5 May XQ");
    expect(again).toMatchObject({ source: "original", exact: true, fromOtherSubset: true, added: "" });
    // 存檔重開：看不出是誰補的，照舊說「另一份同名字型」
    const r = open(e.save());
    const p = r.planLineEdit(0, line(r, "Date 5 May").id, "Date 5 May XQ");
    expect(p.added).toBeUndefined();
  });
});

/** 一頁左右對齊的文字：每一行的空白撐開的程度不同（TJ） */
function justified(): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const fo = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", LATO))));
  const fonts = doc.newDictionary(), res = doc.newDictionary();
  fonts.put("F1", doc.addFont(fo)); res.put("Font", fonts);
  const hex = (s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const line = (words: string, y: number, extra: number) => `BT /F1 10 Tf 60 ${y} Td [${words.split(" ").map((w, k) => `${k ? `${-extra} ` : ""}<${hex((k ? " " : "") + w)}>`).join(" ")}] TJ ET`;
  const ops = [
    line("The survey covered twelve hundred households across six districts and asked about their", 620, 0),
    line("daily travel habits, preferred routes and the reasons people gave for choosing one mode.", 606, 0),
    line("Results show that shorter journeys are mostly made on foot, while longer ones", 580, 180),
    line("depend on the season, the weather and the price of a monthly ticket which", 566, 260),
    line("rose twice during the period.", 552, 0),
  ];
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops.join("\n")));
  doc.subsetFonts();
  return doc.saveToBuffer("").asUint8Array().slice();
}
/** 像 pdfTeX：簡單字型，ToUnicode 把兩個字碼都對應成「-」，寫在前面的那個（D8）畫出來不是連字號 */
function twoHyphens(): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const fo = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts", LATO))));
  const ref = doc.addSimpleFont(fo, "Latin"), font = ref.resolve();
  const all = Array.from({ length: 95 }, (_, k) => k + 32).filter(c => c !== 0x2d), h = (n: number, w = 2) => n.toString(16).toUpperCase().padStart(w, "0");
  const map = `1 begincodespacerange <00> <FF> endcodespacerange\n1 beginbfchar\n<D8> <002D>\nendbfchar\n1 beginbfchar\n<2D> <002D>\nendbfchar\n${all.map(c => `1 beginbfchar\n<${h(c)}> <${h(c, 4)}>\nendbfchar`).join("\n")}`;
  font.put("ToUnicode", doc.addStream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def\n${map}\nendcmap end end`, {}));
  const fonts = doc.newDictionary(), res = doc.newDictionary();
  fonts.put("F1", ref); res.put("Font", fonts);
  const ops = [["Self-attention is an attention mechanism relating different positions of one sequence", 700], ["in order to compute a well-known representation of the sequence for every task.", 686],
    ["Multi-head attention counteracts the effect of the attention-weighted positions here", 660], ["and in the decoder.", 646]] as const;
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops.map(([t, y]) => `BT /F1 10 Tf 60 ${y} Td (${t}) Tj ET`).join("\n")));
  return doc.saveToBuffer("").asUint8Array().slice();
}
interface Char { ch: string; x: number; y: number; right: number }
function chars(e: PdfEditorEngine): Char[] {
  const out: Char[] = [];
  const st = e.requireDoc().loadPage(0).toStructuredText("preserve-whitespace");
  st.walk({ onChar(ch, o, _f, _s, q) { if (ch.trim()) out.push({ ch, x: o[0], y: o[1], right: q[6] }); } });
  st.destroy();
  return out;
}
/** 每個「-」在頁面上畫了多少點 */
function dashInk(e: PdfEditorEngine): number[] {
  const s = 4, p = e.requireDoc().loadPage(0).toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceGray, false), w = p.getWidth(), d = p.getPixels();
  return chars(e).filter(c => c.ch === "-").map(c => {
    let n = 0;
    for (let y = Math.floor((c.y - 5) * s); y < (c.y - 1) * s; y++) for (let x = Math.ceil((c.x + 0.4) * s); x < (c.right - 0.4) * s; x++) if (d[y * w + x] < 128) n++;
    return n;
  });
}

function content(e: PdfEditorEngine): string {
  const c = (e.requireDoc().loadPage(0) as mupdf.PDFPage).getObject().get("Contents");
  const one = (o: mupdf.PDFObject) => Buffer.from(o.readStream().asUint8Array()).toString("latin1");
  if (!c.isArray()) return one(c);
  let s = ""; for (let k = 0; k < c.length; k++) s += one(c.get(k)) + "\n";
  return s;
}
/** docx 的文字（每段一行） */
function docxText(bytes: Uint8Array): string {
  const z = Buffer.from(bytes);
  let end = z.length - 22; while (z.readUInt32LE(end) !== 0x06054b50) end--;
  let p = z.readUInt32LE(end + 16);
  for (let k = 0; k < z.readUInt16LE(end + 10); k++) {
    const n = z.readUInt16LE(p + 28), off = z.readUInt32LE(p + 42);
    if (z.toString("utf8", p + 46, p + 46 + n) === "word/document.xml") {
      const s = off + 30 + z.readUInt16LE(off + 26) + z.readUInt16LE(off + 28), raw = z.subarray(s, s + z.readUInt32LE(p + 20));
      return (z.readUInt16LE(p + 10) ? zlib.inflateRawSync(raw) : raw).toString("utf8").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
    }
    p += 46 + n + z.readUInt16LE(p + 30) + z.readUInt16LE(p + 32);
  }
  return "";
}
