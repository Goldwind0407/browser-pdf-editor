// 12/17 第五輪報告的第三階段：文案（單複數、法文引號、「部分字取自…」、簡中空格）與沒寫格式的日期欄
import { describe, it, expect } from "vitest";
import { UI, type LocaleCode } from "../src/i18n/ui";
import { PROCESS_UI } from "../src/i18n/process-ui";
import { impossibleDate } from "../src/core/date-format";

describe("全部取代的單複數", () => {
  it("西、葡、法、德文：1 處用單數，2 處用複數", () => {
    expect(UI.es.replacedAll(1, 0)).toBe("1 reemplazado.");
    expect(UI.es.replacedAll(2, 0)).toBe("2 reemplazados.");
    expect(UI.es.replacedAll(2, 1)).toContain(" 1 no se pudo reemplazar");
    expect(UI["pt-BR"].replacedAll(1, 0)).toBe("1 substituído.");
    expect(UI["pt-BR"].replacedAll(3, 2)).toContain("2 não puderam");
    expect(UI.fr.replacedAll(1, 0)).toBe("1 remplacé.");
    expect(UI.fr.replacedAll(2, 0)).toBe("2 remplacés.");
    expect(UI.fr.replacedAll(1, 0)).not.toContain("(s)");
    expect(UI.de.replacedAll(2, 1)).toContain("1 konnte nicht");
  });
});

describe("缺字警告的引號", () => {
  it("法文：缺的字本身有「« »」時不再包一層書名號，逐字列出", () => {
    const w = UI.fr.warnFallback("H«Œ»", "Noto Serif");
    expect(w).not.toMatch(/« [^»]*«/);
    expect(w).toContain("les caractères H « Œ »");
    expect(UI.fr.warnFallback("Œ", "Noto Serif")).toContain("« Œ »");
  });
  it("簡中：「改用思源黑体」不多空格（和繁中一致）", () => {
    expect(UI["zh-CN"].warnFallback("覃", "思源黑体")).toContain("改用思源黑体，");
    expect(UI["zh-CN"].warnMixed("覃", "思源黑体")).toContain("改用思源黑体，");
  });
});

describe("用到文件裡另一份同名字型的字", () => {
  it("不說「其他頁」（單頁文件也會出現：存檔後同一頁有兩份同名字型）", () => {
    for (const loc of Object.keys(UI) as LocaleCode[]) {
      expect(UI[loc].okOriginalOther).not.toMatch(/其他頁|其他页|他のページ|다른 페이지|otras páginas|outras páginas|anderen Seiten|autres pages|other pages/);
    }
    expect(UI["zh-TW"].okOriginalOther).toContain("另一份同名字型");
  });
});

describe("壓縮幾乎沒變小", () => {
  it("9 種語言都有「幾乎沒有變小」的標題", () => {
    for (const p of Object.values(PROCESS_UI)) expect(p.littleGainTitle.length).toBeGreaterThan(3);
    expect(PROCESS_UI["zh-TW"].littleGainTitle).toBe("檔案幾乎沒有變小");
  });
});

describe("沒寫格式的日期欄", () => {
  it("照哪種寫法都不可能是日期的數字：回傳照使用者分隔符號的格式", () => {
    expect(impossibleDate("2026-13-40", true)).toBe("yyyy-mm-dd");
    expect(impossibleDate("2026/13/45", true)).toBe("yyyy/mm/dd");
    expect(impossibleDate("2026.02.30", true)).toBe("yyyy.mm.dd");
    expect(impossibleDate("32/13/2026", true)).toBe("dd/mm/yyyy");
    expect(impossibleDate("32/13/2026", false)).toBe("mm/dd/yyyy");
    expect(impossibleDate("13/32/26", false)).toBe("mm/dd/yy");
  });
  it("真的日期（日在前或月在前都算）、不是數字日期：不管", () => {
    for (const v of ["2026-12-14", "2028-02-29", "31/12/2026", "12/31/2026", "1.2.2026", "", "下週一", "Dec 14, 2026", "12345"]) {
      expect(impossibleDate(v, true)).toBeUndefined();
    }
    expect(impossibleDate("2026-02-29", true)).toBe("yyyy-mm-dd"); // 不是閏年
  });
});
