// 12/18 Muse 第八輪報告：段落底色（取代後消失、改短後下面留一條色塊）、底色顏色每改一次差一階、
// 韓文跨行的空格不見；修的時候一起發現的：韓文從詞的中間換行、左右對齊的行補的底色比字窄。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";
import { pdfColorNum } from "../src/core/engine/pdf-color";
import { fitTrail, hangulWordEnd, keepsBreakSpace, trailGaps } from "../src/core/engine/korean-wrap";
import { artToRedraw } from "../src/core/engine/bg-fill";
import type { MovedPath } from "../src/core/engine/types";
import { paraHits } from "../src/tools/edit/find-para";

const FONTS = path.join(__dirname, "../public/fonts");
type Item = { text: string; x: number; y: number; size?: number };

/**
 * 一頁文字，一套字型。ToUnicode 自己寫、包含空白（一般文書軟體輸出的 PDF 空白也在子集裡，
 * 這樣行尾的空白才寫得回去；MuPDF 產生的 ToUnicode 沒有空白）
 */
function pdf(file: string, items: Item[]): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const fo = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(FONTS, file))));
  const ref = doc.addFont(fo);
  fixFontToUnicode(doc, ref);
  const code = (ch: string) => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0");
  const used = [...new Set(items.flatMap(l => [...l.text]))];
  const u16 = (ch: string) => [...Buffer.from(ch, "utf16le")].reduce((s, b, k, a) => (k % 2 ? s : s + a[k + 1].toString(16).padStart(2, "0") + b.toString(16).padStart(2, "0")), "");
  const chunks: string[] = [];
  for (let k = 0; k < used.length; k += 100) {
    const part = used.slice(k, k + 100);
    chunks.push(`${part.length} beginbfchar\n${part.map(ch => `<${code(ch)}> <${u16(ch)}>`).join("\n")}\nendbfchar`);
  }
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n${chunks.join("\n")}\nendcmap CMapName currentdict /CMap defineresource pop end end`;
  ref.resolve().put("ToUnicode", doc.addStream(cmap, {}));
  const fonts = doc.newDictionary(); fonts.put("F1", ref);
  const hex = (s: string) => [...s].map(code).join("");
  const ops = items.map(l => `BT /F1 ${l.size ?? 12} Tf ${l.x} ${l.y} Td <${hex(l.text)}> Tj ET`).join("\n");
  const res = doc.newDictionary(); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}
const open = (bytes: Uint8Array) => { const e = new PdfEditorEngine(); e.open(bytes); return e; };
const at = (r: { width: number; data: Uint8Array }, x: number, y: number, s = 2) => {
  const k = (Math.round(y * s) * r.width + Math.round(x * s)) * 3;
  return [r.data[k], r.data[k + 1], r.data[k + 2]];
};
const isYellow = (c: number[]) => c[0] > 240 && c[1] > 225 && c[2] > 170 && c[2] < 225;
const isWhite = (c: number[]) => c.every(v => v > 250);
const hex = (c: number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const yellow: [number, number, number] = [1, 0xf3 / 255, 0xc0 / 255];

// 韓文段落：第一行在空白處換行（行尾有空白），第二行接「승인하겠습니다.」（第八輪 doc-ko.pdf 的樣子）
const KO1 = "이번 분기 매출은 꾸준히 성장했습니다. 다음 주에 예산과 채용 계획, 고객 의견을 검토한 뒤 최종 ";
const KO2 = "승인하겠습니다.";
const korean = () => pdf("NotoSerifKR-Regular.ttf", [
  { text: "분기 운영 보고서", x: 57, y: 720, size: 22 },
  { text: KO1, x: 57, y: 690 },
  { text: KO2, x: 57, y: 672.8 },
  { text: "가격: 개당 1,280 원", x: 57, y: 630 },
]);
const koPara = (e: PdfEditorEngine) => e.getBlocks(0).find(b => b.text.startsWith("이번"))!;

// 英文三行段落（左右對齊）
const EN = [
  "Revenue grew steadily this quarter across all of our regions and",
  "products. The team will review the budget, the hiring plan and the",
  "customer feedback next week before the final approval is given.",
];
const english = () => pdf("NotoSans-Regular.ttf", [
  { text: "Quarterly report", x: 60, y: 720, size: 20 },
  ...EN.map((text, k) => ({ text, x: 60, y: 690 - 17 * k })),
  // 同一欄還有別的行（只有兩行、又沒有別的行可以確認右邊界時，不當成段落）
  { text: "Prices: standard plan $1,280.", x: 60, y: 600 },
]);
const enPara = (e: PdfEditorEngine) => e.getBlocks(0).find(b => b.text.startsWith("Revenue"))!;

describe("段落底色", () => {
  it("選了底色的段落改短，底色還在（以前之前補回頁面顏色的那一塊被畫在新底色上面，底色整個不見）", () => {
    const e = open(korean());
    let b = koPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = koPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text.slice(0, 30), bg: e.detectBackground(0, b.bbox), bbox: b.bbox });
    b = koPara(e);
    const r = e.renderRGB(0, 2);
    // 第一行字的中間（字和字之間）是黃色
    const y = (b.bbox[1] + b.bbox[3]) / 2;
    const xs = Array.from({ length: 40 }, (_, k) => b.bbox[0] + 2 + k * (b.bbox[2] - b.bbox[0] - 4) / 40);
    expect(xs.filter(x => isYellow(at(r, x, y))).length).toBeGreaterThan(10);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#fff3c0");
  });

  it("只改第二行以後、段落少了一行：原本最後一行的位置不留色塊（以前上面那一行的底色讓它以為不是純色、沒有縮小）", () => {
    const e = open(english());
    let b = enPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = enPara(e);
    expect(b.lineIds.length).toBe(3);
    const lastLine = e.getLines(0)[b.lineIds[2]].bbox;
    // 第二行起刪掉一大段：三行變兩行，第一行不變
    const next = b.text.replace(/budget, the hiring plan and the customer feedback next week before the /, "");
    e.applyBlockEdit(0, b.id, { text: next, bg: e.detectBackground(0, b.bbox), bbox: b.bbox });
    b = enPara(e);
    expect(b.lineIds.length).toBe(2);
    expect(b.bbox[3]).toBeLessThan(lastLine[1] + 1);
    const r = e.renderRGB(0, 2);
    const y = (lastLine[1] + lastLine[3]) / 2;
    for (const x of [lastLine[0] + 20, (lastLine[0] + lastLine[2]) / 2, lastLine[2] - 20]) expect(isWhite(at(r, x, y))).toBe(true);
    // 留下來的兩行還是黃底
    expect(isYellow(at(r, b.bbox[0] + 1, (b.bbox[1] + b.bbox[3]) / 2))).toBe(true);
  });

  it("底色改了又改，顏色不會一次差一階（以前寫進 PDF 只留小數三位，#fff2cc → #fff1cc → #fff0cc）", () => {
    const e = open(english());
    const c: [number, number, number] = [1, 0xf2 / 255, 0xcc / 255];
    let b = enPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: c, bgChosen: true, bbox: b.bbox });
    for (let k = 0; k < 2; k++) {
      b = enPara(e);
      e.applyBlockEdit(0, b.id, { text: b.text, bg: e.detectBackground(0, b.bbox), bgChosen: true, bbox: b.bbox });
    }
    b = enPara(e);
    expect(hex(e.detectBackground(0, b.bbox))).toBe("#fff2cc");
    const r = e.renderRGB(0, 2);
    expect(at(r, b.bbox[0] + 0.5, (b.bbox[1] + b.bbox[3]) / 2)).toEqual([255, 0xf2, 0xcc]);
  });

  it("pdfColorNum：0–255 的整數顏色寫進 PDF 再讀回來，還是同一個整數", () => {
    for (let v = 0; v <= 255; v++) expect(Math.floor(Number(pdfColorNum(v / 255)) * 255 + 1e-9)).toBe(v);
  });

  it("artToRedraw：這一次沒有補底色時，原有的色塊全部畫回去", () => {
    const p = (color: number[], box: [number, number, number, number]) => ({ fill: true, color, box }) as unknown as MovedPath;
    const keep = [p([1, 1, 1], [50, 80, 560, 130]), p([1, 0.95, 0.8], [50, 80, 550, 130])];
    expect(artToRedraw(keep, false, [1, 0.95, 0.8], null, [1, 1, 1], [50, 80, 560, 100])).toHaveLength(2);
    expect(artToRedraw(keep, true, [1, 0.95, 0.8], null, [1, 1, 1], [50, 80, 560, 100])).toHaveLength(0);
  });
});

describe("韓文段落", () => {
  it("跨行的空格：段落重寫後「최종 승인」還是兩個詞（以前行尾空白被拿掉，讀回來變成「최종승인」）", () => {
    const e = open(korean());
    let b = koPara(e);
    expect(b.lineIds.length).toBe(2);
    expect(b.text).toContain("최종 승인");
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = koPara(e);
    expect(b.lineIds.length).toBe(2);
    expect(b.text).toContain("최종 승인");
    expect(e.requireDoc().loadPage(0).toStructuredText().asText()).toContain("최종 ");
  });

  it("以詞換行、改短後還是同一段、黃底蓋住整段（以前從「승인하 / 겠습니다」中間斷開；撐開的行底色比字窄，下次讀取段落被拆開）", () => {
    const e = open(korean());
    let b = koPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = koPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text.replace("꾸준히 ", ""), bg: e.detectBackground(0, b.bbox), bbox: b.bbox });
    b = koPara(e);
    expect(b.lineIds.length).toBe(2);
    expect(b.text).toBe("이번 분기 매출은 성장했습니다. 다음 주에 예산과 채용 계획, 고객 의견을 검토한 뒤 최종 승인하겠습니다.");
    const second = e.getLines(0)[b.lineIds[1]];
    expect(second.text.trim()).toBe(KO2);
    // 第一行最右邊（撐開對齊的那一行）也在黃底裡
    const first = e.getLines(0)[b.lineIds[0]];
    const r = e.renderRGB(0, 2);
    const y = first.bbox[1] + 1;
    expect(isYellow(at(r, first.bbox[2] - 1, y))).toBe(true);
    expect(isYellow(at(r, first.bbox[0] + 1, y))).toBe(true);
  });

  it("沒帶底色參數重寫其中一行，原本的黃底不會被拿掉", () => {
    const e = open(korean());
    let b = koPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text, bg: yellow, bgChosen: true, bbox: b.bbox });
    b = koPara(e);
    e.applyBlockEdit(0, b.id, { text: b.text.replace("꾸준히 ", ""), bbox: b.bbox });
    b = koPara(e);
    expect(b.lineIds.length).toBe(2);
    const first = e.getLines(0)[b.lineIds[0]];
    const r = e.renderRGB(0, 2);
    expect(isYellow(at(r, first.bbox[0] + 1, first.bbox[1] + 1))).toBe(true);
  });
});

describe("korean-wrap", () => {
  it("hangulWordEnd：連續的韓文算一個詞，遇到標點、空白停下", () => {
    const B = [..."최종 승인하겠습니다."];
    expect(hangulWordEnd(B, 0)).toBe(2);
    expect(hangulWordEnd(B, 3)).toBe(10);
  });
  it("keepsBreakSpace：前後都是韓文、行尾有空白才留", () => {
    const B = [..."최종 승인"];
    expect(keepsBreakSpace(B, 2, 3)).toBe(true);
    expect(keepsBreakSpace(B, 2, 2)).toBe(false);
    expect(keepsBreakSpace([..."final 승인"], 5, 6)).toBe(false);
    expect(keepsBreakSpace([..."최종 approval"], 2, 3)).toBe(false);
  });
  it("fitTrail／trailGaps：超出右緣才往左挪；有行尾空白多兩個字距", () => {
    const run = { width: 3 };
    expect(fitTrail([run], 0)[0]).toEqual({ width: 3 });
    expect(fitTrail([run], 1.5)[0]).toEqual({ width: 3, pre: -1.5 });
    expect(trailGaps([])).toBe(0);
    expect(trailGaps([run])).toBe(2);
  });
});

describe("尋找：段落裡被換行切開的字", () => {
  // 繁中段落：「第三季」被切成「第三 / 季」
  const ZH = ["本公司營運穩定成長，預計在明年第三", "季推出新產品，並擴大海外市場與客服人", "力，以維持服務品質。"];
  const zh = () => pdf("NotoSansTC-Regular.ttf", [
    { text: "季度營運報告", x: 60, y: 720, size: 20 },
    ...ZH.map((text, k) => ({ text, x: 60, y: 690 - 18 * k, size: 14 })),
    { text: "價格調整：標準方案", x: 60, y: 600, size: 14 },
  ]);

  it("跨兩行的詞找得到，每一行各一段、位置對", () => {
    const e = open(zh());
    const lines = e.getLines(0), blocks = e.getBlocks(0);
    expect(blocks.some(b => b.lineIds.length === 3)).toBe(true);
    const hits = paraHits(0, blocks, lines, "第三季");
    expect(hits).toHaveLength(1);
    const [h] = hits;
    expect(h.para).toBe(true);
    expect(h.parts!.map(p => p.match)).toEqual(["第三", "季"]);
    expect(h.parts![0].text.slice(h.parts![0].start)).toBe("第三");
    expect(h.parts![1].start).toBe(0);
    // 跨三個字切開的也找得到；在同一行裡的不重複列出
    expect(paraHits(0, blocks, lines, "客服人力")[0].parts!.map(p => p.match)).toEqual(["客服人", "力"]);
    expect(paraHits(0, blocks, lines, "新產品")).toHaveLength(0);
  });

  it("英文：行尾的詞和下一行開頭的詞中間算一個空白", () => {
    const e = open(english());
    const hits = paraHits(0, e.getBlocks(0), e.getLines(0), "and products");
    expect(hits).toHaveLength(1);
    expect(hits[0].parts!.map(p => p.match)).toEqual(["and", "products"]);
  });

  it("整段取代：段落文字照搜尋到的位置換掉，換完重排還是同一段", () => {
    const e = open(zh());
    const b = e.getBlocks(0).find(x => x.lineIds.length === 3)!;
    const h = paraHits(0, e.getBlocks(0), e.getLines(0), "第三季")[0];
    // 取代時用段落文字裡同一個位置（replaceHit 的整段模式：從那一行在段落裡的位置開始找）
    const base = [...b.text].slice(0, b.para!.starts[b.lineIds.indexOf(h.id)]).join("").length;
    expect(b.text.slice(base + h.start, base + h.start + h.match.length)).toBe("第三季");
    e.applyBlockEdit(0, b.id, { text: b.text.replace("第三季", "營運季度"), bbox: b.bbox });
    const now = e.getBlocks(0).find(x => x.text.startsWith("本公司"))!;
    expect(now.text).toContain("明年營運季度推出");
    expect(paraHits(0, e.getBlocks(0), e.getLines(0), "第三季")).toHaveLength(0);
  });
});
