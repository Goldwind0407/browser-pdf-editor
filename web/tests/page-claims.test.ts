// 說明頁、工具頁寫的例子，用引擎實際跑一次：頁面上說會怎樣，工具就要真的那樣
import { describe, it, expect } from "vitest";
import { CONTENT } from "../scripts/i18n/content.mjs";
import { GUIDE, GUIDE_CASES } from "../scripts/i18n/guide.mjs";
import { toolText } from "../scripts/i18n/tools.mjs";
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
      const t = (UI as Record<string, { paraMode: string; pushDown: string }>)[code], text = c.faq.map(f => f[1]).join("\n");
      for (const name of [t.paraMode, t.pushDown, toolText(code, "unlock-pdf").name]) expect(text, `${code} ${name}`).toContain(name);
    }
  });
});
