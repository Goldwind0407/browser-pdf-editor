// 每一頁只載入自己語言的介面文字：登記與等待的順序、程式不引用彙總表
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("介面文字的載入", () => {
  beforeEach(() => vi.resetModules());
  it("程式先執行也沒關係：等文字登記好才開始", async () => {
    const { define, whenStrings } = await import("../src/i18n");
    const log: string[] = [];
    whenStrings(() => log.push("early"));
    expect(log).toEqual([]);
    define("ko", {} as never);
    expect(log).toEqual(["early"]);
    whenStrings(() => log.push("late"));
    expect(log).toEqual(["early", "late"]);
    define("ko", {} as never);
    expect(log).toEqual(["early", "late"]);
  });
  it("頁面程式不引用彙總表或個別語言檔（否則每一頁都會下載多種語言）", () => {
    const src = path.resolve(__dirname, "../src");
    const files = fs.readdirSync(src, { recursive: true, encoding: "utf8" }).filter(f => /\.ts$/.test(f) && !/^i18n[\\/]/.test(f));
    expect(files.length).toBeGreaterThan(50);
    const bad = files.filter(f => /i18n\/(all|strings\/)/.test(fs.readFileSync(path.join(src, f), "utf8")));
    expect(bad).toEqual([]);
  });
});
