import { describe, it, expect } from "vitest";
// @ts-expect-error 純 JS 模組
import { TOOL_CONTENT } from "../scripts/i18n/tool-content.mjs";
// @ts-expect-error 純 JS 模組
import { TOOLS, NEXT } from "../scripts/i18n/tools.mjs";
import { TOOLS_UI } from "../src/i18n/tools-ui";
import { CONVERT_UI } from "../src/i18n/convert-ui";
import { PROCESS_UI } from "../src/i18n/process-ui";
import { ANNOT_UI } from "../src/i18n/annot-ui";
import { MORE_UI } from "../src/i18n/more-ui";

type Tool = { slug: string; ready: boolean };
type Content = { stepsTitle: (n: string) => string; common: [string, string][]; tools: Record<string, { title: string; desc: string; steps: string[]; faq: [string, string][] }> };
const ready = (TOOLS as Tool[]).filter(t => t.ready && t.slug !== "edit-pdf").map(t => t.slug);
// 9 種語言全部
const DONE = ["en", "zh-TW", "zh-CN", "ja", "ko", "es", "pt-BR", "de", "fr"];

describe("工具頁內容", () => {
  for (const code of DONE) it(`${code}：每個工具都有標題、描述、3 個步驟、FAQ`, () => {
    const c = (TOOL_CONTENT as Record<string, Content>)[code];
    expect(c.stepsTitle("X")).toContain("X");
    expect(c.common.length).toBeGreaterThanOrEqual(2);
    for (const slug of ready) {
      const t = c.tools[slug];
      expect(t, `${code} ${slug}`).toBeTruthy();
      expect(t.title.length, `${code} ${slug} title`).toBeLessThan(70);
      expect(t.desc.length, `${code} ${slug} desc`).toBeGreaterThan(30);
      expect(t.desc.length, `${code} ${slug} desc`).toBeLessThan(170);
      expect(t.steps).toHaveLength(3);
      expect(t.faq.length).toBeGreaterThanOrEqual(2);
      for (const [q, a] of t.faq) { expect(q.trim()).not.toBe(""); expect(a.trim()).not.toBe(""); }
    }
  });

  it("9 種語言都有內容（沒有漏掉的語言）", () => {
    expect(Object.keys(TOOL_CONTENT).sort()).toEqual([...DONE].sort());
  });

  it("「接著處理」只指向存在的工具，且不指向自己", () => {
    const slugs = new Set((TOOLS as Tool[]).map(t => t.slug));
    for (const [from, list] of Object.entries(NEXT as Record<string, string[]>)) {
      expect(slugs.has(from)).toBe(true);
      for (const to of list) { expect(slugs.has(to), `${from} → ${to}`).toBe(true); expect(to).not.toBe(from); }
    }
  });

  it("工具介面文字：9 種語言欄位一致", () => {
    for (const table of [TOOLS_UI, CONVERT_UI, PROCESS_UI, ANNOT_UI, MORE_UI] as Record<string, object>[]) {
      const keys = Object.keys(table.en).sort();
      expect(Object.keys(table).length).toBe(9);
      for (const [code, t] of Object.entries(table)) expect(Object.keys(t).sort(), code).toEqual(keys);
    }
  });
});
