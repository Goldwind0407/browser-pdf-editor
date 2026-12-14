import { describe, it, expect } from "vitest";
import { dateFormatOf, validDate } from "../src/core/date-format";

describe("表單日期欄（B14）", () => {
  it("從格式化腳本或欄位說明找出格式", () => {
    expect(dateFormatOf('AFDate_FormatEx("yyyy/mm/dd");', "")).toBe("yyyy/mm/dd");
    expect(dateFormatOf("", "날짜 日期 (YYYY-MM-DD)")).toBe("yyyy-mm-dd");
    expect(dateFormatOf("", "Date (MM/DD/YYYY)")).toBe("mm/dd/yyyy");
    expect(dateFormatOf("", "Name")).toBeUndefined();
  });
  it("不存在的日期、格式不對都不行；空白可以", () => {
    expect(validDate("2026-12-14", "yyyy-mm-dd")).toBe(true);
    expect(validDate("2026/13/45", "yyyy-mm-dd")).toBe(false);
    expect(validDate("2026-13-45", "yyyy-mm-dd")).toBe(false);
    expect(validDate("2026-02-29", "yyyy-mm-dd")).toBe(false);
    expect(validDate("2028-02-29", "yyyy-mm-dd")).toBe(true);
    expect(validDate("12/31/2026", "mm/dd/yyyy")).toBe(true);
    expect(validDate("", "yyyy-mm-dd")).toBe(true);
  });
});
