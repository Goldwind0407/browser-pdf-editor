// 說明頁、工具頁寫的例子，用引擎實際跑一次：頁面上說會怎樣，工具就要真的那樣
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import { CONTENT } from "../scripts/i18n/content.mjs";
import { GUIDE, GUIDE_CASES } from "../scripts/i18n/guide.mjs";
import { TOOL_CONTENT } from "../scripts/i18n/tool-content.mjs";
import { toolText } from "../scripts/i18n/tools.mjs";
import { addPageNumbers } from "../src/core/process";
import { UI } from "../src/i18n/all";
import { open, pdf } from "./text-fixture";

type Case = { same: [string, string]; miss: [string, string]; missing: string[] };
const cases = Object.entries(GUIDE_CASES as unknown as Record<string, Case>);
const FONT: Record<string, string> = { "zh-TW": "NotoSansTC", "zh-CN": "NotoSansSC", ja: "NotoSansJP", ko: "NotoSansKR" };

describe("說明頁的三個例子", () => {
  it("9 種語言都有例子，頁面上顯示的就是這幾行", () => {
    expect(cases.map(([c]) => c).sort()).toEqual(Object.keys(GUIDE).sort());
    for (const [code, c] of cases) {
      const html = (GUIDE as Record<string, { sections: [string, string][] }>)[code].sections.map(s => s[1]).join("");
      for (const [a, b] of [c.same, c.miss]) expect(html, code).toContain(`${a} → ${b}`);
      for (const ch of c.missing) expect(html, code).toMatch(new RegExp(`[「“‘«„]\\s?${ch}\\s?[」”’»“]`));
    }
  });
  for (const [code, c] of cases) it(`${code}：改金額沿用內嵌字型；另一個例子缺的字就是頁面上寫的那幾個`, () => {
    const e = open(pdf(`${FONT[code] ?? "Lato"}-Regular.ttf`, [{ text: c.same[0], x: 60, y: 700 }, { text: c.miss[0], x: 60, y: 660 }]));
    const [amount, other] = [...e.getLines(0)].sort((a, b) => a.origin[1] - b.origin[1]);
    expect([amount.text, other.text]).toEqual([c.same[0], c.miss[0]]);
    expect(e.planLineEdit(0, amount.id, c.same[1])).toMatchObject({ source: "original", exact: true, missing: [] });
    expect(e.planLineEdit(0, other.id, c.miss[1]).missing).toEqual(c.missing);
  });
});

describe("編輯器頁的問答", () => {
  it("提到的選項、工具名稱和介面上的一字不差（9 種語言）", () => {
    for (const [code, c] of Object.entries(CONTENT as Record<string, { faq: [string, string][] }>)) {
      const t = (UI as Record<string, { paraMode: string; pushDown: string; fitSize: (s: number) => string }>)[code], text = c.faq.map(f => f[1]).join("\n");
      for (const name of [t.paraMode, t.pushDown, t.fitSize(8).replace("8", "N"), toolText(code, "unlock-pdf").name]) expect(text, `${code} ${name}`).toContain(name);
    }
  });
});

describe("葡萄牙文「加頁碼」頁寫的用法", () => {
  const more = (TOOL_CONTENT as unknown as Record<string, { tools: Record<string, { more?: [string, string][] }> }>)["pt-BR"].tools["add-page-numbers"].more!.map(m => m.join(" ")).join(" ");
  const blank = (n: number) => {
    const doc = new mupdf.PDFDocument();
    for (let i = 0; i < n; i++) doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, doc.newDictionary(), ""));
    return doc.saveToBuffer("").asUint8Array().slice();
  };
  /** 每頁的文字與字的框（沒有字是 null） */
  const read = (bytes: Uint8Array) => {
    const doc = mupdf.Document.openDocument(bytes, "application/pdf");
    return Array.from({ length: doc.countPages() }, (_, i) => {
      const lines = JSON.parse(doc.loadPage(i).toStructuredText("preserve-whitespace").asJSON()).blocks.flatMap((b: { lines?: unknown[] }) => b.lines ?? []);
      return lines.length ? { text: lines[0].text as string, box: lines[0].bbox as { x: number; y: number; w: number; h: number } } : null;
    });
  };
  const run = (n: number, pages: number[], start: number, format = "{n}") =>
    read(addPageNumbers(blank(n), { format, position: "top-right", size: 11, margin: 28, start, pages }));

  it("封面不編號：起始號碼 1 → 第二頁是 1；起始號碼 2 → 第二頁是 2（封面算一頁）", () => {
    expect(run(3, [1, 2], 1).map(p => p?.text ?? "")).toEqual(["", "1", "2"]);
    expect(run(3, [1, 2], 2, "{n} de {total}").map(p => p?.text ?? "")).toEqual(["", "2 de 3", "3 de 3"]);
  });
  it("從前言開始：12-60 頁、起始號碼 11 → 前 11 頁沒有號碼，第 12 頁是 11，最後一頁是 59", () => {
    expect(more).toContain("12-60"); expect(more).toContain("<strong>11</strong>");
    const got = run(60, Array.from({ length: 49 }, (_, k) => k + 11), 11);
    expect(got.slice(0, 11).every(p => p === null)).toBe(true);
    expect([got[11]?.text, got[59]?.text]).toEqual(["11", "59"]);
  });
  it("右上角：離右邊、離上緣大約 1 公分", () => {
    expect(more).toContain("cerca de 1 cm");
    const { box } = run(1, [0], 1)[0]!;
    const cm = 72 / 2.54;
    expect(Math.abs((595.3 - box.x - box.w) / cm - 1)).toBeLessThan(0.15);
    expect(Math.abs(box.y / cm - 1)).toBeLessThan(0.25);
  });
});
