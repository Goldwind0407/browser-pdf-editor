import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError, type TextBlock } from "../src/core/engine";

// fixtures/para.pdf（tests/make_para.py）：P1 中文段落（首行縮排、左右切齊、行距 20）、P2 中文段落（下面緊接著文字）、
// P3 英文段落（靠左）、編號清單、有上標、有底線的兩行
const FIX = path.join(__dirname, "fixtures/para.pdf");
const open = (b: Uint8Array = new Uint8Array(fs.readFileSync(FIX))) => { const e = new PdfEditorEngine(); e.open(b); return e; };
const block = (e: PdfEditorEngine, start: string) => e.getBlocks(0).find(b => b.text.startsWith(start))!;
const lineAt = (e: PdfEditorEngine, start: string) => e.getLines(0).find(l => l.text.startsWith(start))!;
/** 段落各行（getLines）的外框 */
const rows = (e: PdfEditorEngine, b: TextBlock) => b.lineIds.map(id => e.getLines(0)[id]);
const reopen = (e: PdfEditorEngine) => open(e.save());

describe("找出段落", () => {
  it("連續、同一欄、排滿才換行的幾行合成一段；記下首行縮排、左右邊界、行距、是否左右切齊", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    expect(p1.lineIds).toHaveLength(4);
    expect(p1.para).toMatchObject({ first: 96, left: 72, lineHeight: 20, justified: true });
    expect(p1.para!.right).toBeCloseTo(432, 0);
    // 中文行與行之間不補空白
    expect(p1.text).not.toMatch(/\s/);
    const p3 = block(e, "The program");
    expect(p3.para?.justified).toBe(false);
    // 英文跨行補一個空白
    expect(p3.text).toContain("read more widely and write");
  });

  it("標題、編號清單、上一行沒排滿的、有上標或底線的：不合成一段", () => {
    const e = open();
    for (const t of ["一、計畫目的", "1. First", "2. Second", "第三行", "The area", "for every", "This line has", "and goes on"]) {
      const b = block(e, t);
      expect(b, t).toBeTruthy();
      expect(b.para, t).toBeUndefined();
    }
  });
});

describe("段落自動重排", () => {
  it("第一行中間加字：後面的行跟著重排，仍是同樣首行縮排、左右切齊的一段；下面的段落不動", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const at = p1.text.indexOf("提升學生的") + 5;
    const text = p1.text.slice(0, at) + "學習" + p1.text.slice(at);
    const plan = e.applyBlockEdit(0, p1.id, { text, pushDown: true });
    expect(plan.exact).toBe(true);
    for (const x of [e, reopen(e)]) {
      const nb = block(x, "本計畫");
      expect(nb.text).toBe(text);
      expect(nb.para).toMatchObject({ first: 96, left: 72, lineHeight: 20, justified: true });
      expect(nb.para!.right).toBeCloseTo(432, 0);
      // 排滿的行右緣切齊，最後一行不超過
      const rs = rows(x, nb);
      for (const r of rs.slice(0, -1)) expect(r.bbox[2]).toBeCloseTo(432, 0);
      expect(rs.at(-1)!.bbox[2]).toBeLessThanOrEqual(432.5);
      expect(lineAt(x, "第二段").origin[1]).toBeCloseTo(220, 1);
      expect(lineAt(x, "一、計畫目的").origin[1]).toBeCloseTo(80, 1);
    }
  });

  it("只改一個字、寬度不變：只重寫那一行（其他行不動）", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const k = p1.para!.starts[1] + 3;
    const text = p1.text.slice(0, k) + "學" + p1.text.slice(k + 1);
    const L = (e as unknown as { layoutBlock: (i: number, b: TextBlock, t: string, o: object) => { lines: unknown[]; added: number; region: number[] } }).layoutBlock(0, p1, text, {});
    expect(L.lines).toHaveLength(1);
    expect(L.added).toBe(0);
    expect(L.region[1]).toBeGreaterThan(115); // 從第二行開始
    e.applyBlockEdit(0, p1.id, { text });
    expect(block(e, "本計畫").text).toBe(text);
  });

  it("刪掉一大段：後面的行往上補，段落變短；下面的段落不會被往上拉", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const last = p1.text.length - p1.para!.starts[3];
    const at = p1.text.indexOf("透過");
    const text = p1.text.slice(0, at) + p1.text.slice(at + last + 2);
    e.applyBlockEdit(0, p1.id, { text, pushDown: true });
    const nb = block(e, "本計畫");
    expect(nb.text).toBe(text);
    expect(nb.lineIds).toHaveLength(3);
    expect(lineAt(e, "第二段").origin[1]).toBeCloseTo(220, 1);
    // 原本第四行的位置清乾淨了
    expect(e.getLines(0).some(l => Math.abs(l.origin[1] - 170) < 1)).toBe(false);
  });

  it("多一行、下面有空位：寫進空位，不推（預覽也說不推）；沒勾往下推也可以", () => {
    for (const pushDown of [true, false]) {
      const e = open();
      const p1 = block(e, "本計畫");
      // 只用原字型子集裡有的字（測試沒有載入備援字型）
      const text = p1.text + p1.text.slice(0, 24);
      expect(e.pushPreview(0, p1.id, text, { block: true })).toEqual({ added: 1, by: 0 });
      e.applyBlockEdit(0, p1.id, { text, pushDown });
      const nb = block(e, "本計畫");
      expect(nb.text).toBe(text);
      expect(nb.lineIds.length).toBe(5);
      expect(lineAt(e, "第二段").origin[1]).toBeCloseTo(220, 1);
    }
  });

  it("多一行、下面緊接著文字：整片往下推一個行距（預覽一致）；沒勾往下推則擋下來、文件不變", () => {
    const e = open();
    const p2 = block(e, "第二段");
    const text = p2.text + p2.text.slice(0, 30);
    expect(e.pushPreview(0, p2.id, text, { block: true }).by).toBeCloseTo(20, 1);
    const foot = lineAt(e, "Footer").origin[1];
    const third = lineAt(e, "第三行").origin[1];
    e.applyBlockEdit(0, p2.id, { text, pushDown: true });
    expect(block(e, "第二段").text).toBe(text);
    expect(lineAt(e, "第三行").origin[1]).toBeCloseTo(third + 20, 1);
    expect(lineAt(e, "Footer").origin[1]).toBeCloseTo(foot, 1); // 頁尾固定不動

    const e2 = open();
    const q = block(e2, "第二段");
    try { e2.applyBlockEdit(0, q.id, { text, pushDown: false }); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("overflow-height"); }
    expect(e2.canUndo).toBe(false);
  });

  it("英文段落：加一個詞，依詞斷行、靠左（不撐開詞距），每行不超過原本的右邊界", () => {
    const e = open();
    const p3 = block(e, "The program");
    const text = p3.text.replace("helps students", "really helps all of the students");
    e.applyBlockEdit(0, p3.id, { text, pushDown: true });
    const nb = block(e, "The program");
    expect(nb.text.replace(/\s+/g, " ")).toBe(text.replace(/\s+/g, " "));
    expect(nb.para?.justified).toBe(false);
    for (const r of rows(e, nb)) {
      expect(r.bbox[2]).toBeLessThanOrEqual(p3.para!.right + 0.5);
      expect(r.text.trim()).not.toMatch(/^[a-z]{1,2}$/); // 沒有把詞拆開
    }
  });

  it("打換行：照使用者的換行分行（換行前那行不撐開）", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const at = p1.text.indexOf("透過");
    const text = p1.text.slice(0, at) + "\n" + p1.text.slice(at);
    e.applyBlockEdit(0, p1.id, { text, pushDown: true });
    const ls = e.getLines(0).filter(l => l.origin[1] > 100 && l.origin[1] < 200);
    const before = ls.find(l => l.text.endsWith("寫作技巧，"))!;
    expect(before).toBeTruthy();
    expect(before.bbox[2]).toBeCloseTo(96 + 20 * 12, 0);
    expect(ls.some(l => l.text.startsWith("透過") && Math.abs(l.origin[0] - 72) < 0.5 && Math.abs(l.origin[1] - 130) < 0.5)).toBe(true);
  });

  it("拉寬段落（右邊界改了）：整段依新寬度重排", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    e.applyBlockEdit(0, p1.id, { text: p1.text, bbox: [72, p1.bbox[1], 504, p1.bbox[3]], pushDown: true });
    const nb = block(e, "本計畫");
    expect(nb.text).toBe(p1.text);
    expect(nb.para!.right).toBeCloseTo(504, 0);
    expect(nb.lineIds.length).toBeLessThan(4);
  });

  it("整段拖曳移動：每一行照原本斷行移到新位置", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const before = rows(e, p1).map(l => l.text);
    e.applyBlockEdit(0, p1.id, { text: p1.text, offset: [10, 8] });
    const nb = block(e, "本計畫");
    expect(rows(e, nb).map(l => l.text)).toEqual(before);
    expect(nb.para).toMatchObject({ first: 106, left: 82 });
    expect(rows(e, nb)[0].origin[1]).toBeCloseTo(118, 1);
  });

  it("上一步、下一步、重放（rebuild）結果相同", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const text = p1.text.replace("閱讀能力", "閱讀與學習能力");
    e.applyBlockEdit(0, p1.id, { text, pushDown: true });
    const after = rows(e, block(e, "本計畫")).map(l => [l.text, l.origin[1]]);
    e.undo();
    expect(block(e, "本計畫").text).toBe(p1.text);
    e.redo();
    expect(rows(e, block(e, "本計畫")).map(l => [l.text, l.origin[1]])).toEqual(after);
    (e as unknown as { rebuild: (n: number) => void }).rebuild(1);
    expect(rows(e, block(e, "本計畫")).map(l => [l.text, l.origin[1]])).toEqual(after);
  });

  it("只有一行的區塊：照整行處理", () => {
    const e = open();
    const h = block(e, "一、計畫目的");
    e.applyBlockEdit(0, h.id, { text: "一、計畫目的與說明", bbox: [72, h.bbox[1], 300, h.bbox[3]] });
    expect(lineAt(e, "一、計畫目的與說明")).toBeTruthy();
  });

  it("下載的檔案：重排後文字可以複製、搜尋（順序正確）", () => {
    const e = open();
    const p1 = block(e, "本計畫");
    const text = p1.text.replace("閱讀能力", "閱讀與學習能力");
    e.applyBlockEdit(0, p1.id, { text, pushDown: true });
    const t = mupdf.Document.openDocument(e.save(), "application/pdf").loadPage(0).toStructuredText("").asText().replace(/\s+/g, "");
    expect(t).toContain(text);
  });
});
