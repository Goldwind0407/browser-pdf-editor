import { describe, it, expect } from "vitest";
import { HAN_FALLBACK } from "../src/i18n";
import { UI } from "../src/i18n/all";
import { LOCALES, CONTENT } from "../scripts/i18n/content.mjs";

type Loc = { code: keyof typeof UI; dir: string; html: string };
const locales = LOCALES as Loc[];

describe("多語系", () => {
  it("介面文字：每個語言都有全部的字串，且不是空的", () => {
    const keys = Object.keys(UI.en).sort();
    for (const [code, t] of Object.entries(UI)) {
      expect(Object.keys(t).sort(), code).toEqual(keys);
      for (const [k, v] of Object.entries(t)) {
        // 巢狀的字串表（例如快捷鍵說明）：鍵要和英文一樣，每一個都要有字
        if (v && typeof v === "object") {
          expect(Object.keys(v).sort(), `${code}.${k}`).toEqual(Object.keys((UI.en as unknown as Record<string, object>)[k]).sort());
          for (const [k2, v2] of Object.entries(v)) expect(String(v2).trim().length, `${code}.${k}.${k2}`).toBeGreaterThan(0);
          continue;
        }
        const out = typeof v === "function" ? (v as (...a: unknown[]) => string)("X", "Y") : v;
        expect(typeof out, `${code}.${k}`).toBe("string");
        expect((out as string).trim().length, `${code}.${k}`).toBeGreaterThan(0);
      }
    }
  });
  it("非英文版本的介面確實有翻譯（不是照抄英文）", () => {
    for (const code of Object.keys(UI) as (keyof typeof UI)[]) {
      if (code === "en") continue;
      expect(UI[code].choose, code).not.toBe(UI.en.choose);
      expect(UI[code].apply, code).not.toBe(UI.en.apply);
    }
  });
  it("頁面內容：每個語言結構一致（3 步驟、5 特色、7 題 FAQ、隱私與條款）", () => {
    const keys = Object.keys(CONTENT.en).sort();
    for (const loc of locales) {
      const c = CONTENT[loc.code];
      expect(c, loc.code).toBeTruthy();
      expect(Object.keys(c).sort(), loc.code).toEqual(keys);
      expect(c.steps).toHaveLength(3);
      expect(c.features).toHaveLength(5);
      expect(c.faq).toHaveLength(7);
      expect(c.notice).toContain("{terms}");
      expect(c.privacyBody.length).toBeGreaterThan(300);
      expect(c.termsBody.length).toBeGreaterThan(300);
    }
  });
  it("語言清單與介面文字一致，網址不重複", () => {
    expect(locales.map(l => l.code).sort()).toEqual(Object.keys(UI).sort());
    expect(new Set(locales.map(l => l.dir)).size).toBe(locales.length);
    expect(Object.keys(HAN_FALLBACK).sort()).toEqual(Object.keys(UI).sort());
  });
});
