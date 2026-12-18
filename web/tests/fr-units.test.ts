// 法文：數字和單位之間不換行（第八輪：說明頁「… 200 Mo.」最後一行只剩「Mo.」）
import { describe, it, expect } from "vitest";
import { frenchUnits, frenchUnitsDeep } from "../src/core/fr-units.mjs";
import { renderPage, PAGES } from "../scripts/gen-pages.mjs";
import { LOCALES } from "../scripts/i18n/content.mjs";
import { MORE_UI } from "../src/i18n/more-ui";

const LOOSE = /\d (Mo|Ko|Go|%|pt|€)(?![\p{L}\p{N}])/u;

describe("frenchUnits", () => {
  it("數字和單位之間換成不換行空格", () => {
    expect(frenchUnits("fichiers jusqu’à 200 Mo.")).toBe("fichiers jusqu’à 200 Mo.");
    expect(frenchUnits("de 60–100 Mo sur mobile")).toBe("de 60–100 Mo sur mobile");
    expect(frenchUnits("Page 3 sur 9… 45 %")).toBe("Page 3 sur 9… 45 %");
    expect(frenchUnits("taille 12 pt, 5 €")).toBe("taille 12 pt, 5 €");
  });
  it("不是單位的不動", () => {
    expect(frenchUnits("les 2 Mondes, 3 points, Mo seul")).toBe("les 2 Mondes, 3 points, Mo seul");
  });
  it("frenchUnitsDeep：物件、陣列、回傳字串的函式都換", () => {
    const d = frenchUnitsDeep({ a: "30 Mo", b: ["1 Ko"], f: (n: number) => `${n} %`, n: 3 });
    expect(d.a).toBe("30 Mo");
    expect(d.b[0]).toBe("1 Ko");
    expect(d.f(50)).toBe("50 %");
    expect(d.n).toBe(3);
  });
});

describe("法文頁面與介面", () => {
  it("產生的法文頁面：數字後面的單位都不會單獨換行", () => {
    const fr = LOCALES.find((l: { code: string }) => l.code === "fr")!;
    for (const p of PAGES) {
      const html = renderPage(fr, p);
      expect(LOOSE.exec(html)?.[0], p).toBeUndefined();
    }
  });
  it("其他語言的頁面不受影響", () => {
    const en = LOCALES.find((l: { code: string }) => l.code === "en")!;
    expect(renderPage(en, "index")).not.toContain(" MB");
  });
  it("法文介面文字（OCR 下載量）：數字和 Mo 之間不換行", () => {
    const m = MORE_UI.fr;
    expect(m.ocrBest).toContain("30 Mo");
    expect(m.ocrQualityHint).toContain("20 Mo");
    expect(m.ocrLangHint).toContain("2 Mo");
    expect(m.ocrProgress(1, 3, 40)).toContain("40 %");
  });
});
