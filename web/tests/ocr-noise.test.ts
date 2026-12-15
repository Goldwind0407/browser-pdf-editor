// OCR 結果大多是雜訊行（照片背景被認成「|」「ㅣ」「.」）時要提醒不準
import { describe, it, expect } from "vitest";
import { mostlyNoise } from "../src/core/tess-lines";

const L = (...t: string[]) => t.map(text => ({ text }));

describe("mostlyNoise", () => {
  it("28 行裡 12 行是一兩個符號：算不準", () => {
    const real = Array.from({ length: 16 }, (_, k) => `삼각김밥 참치마요 ${k}`);
    expect(mostlyNoise(L(...real, "|", "ㅣ", ".", "-", "|", "'", "ㅣ", ":", "|", ".", "_", "~"))).toBe(true);
  });
  it("正常的收據：有幾個單獨的數字、符號不算", () => {
    const real = Array.from({ length: 20 }, (_, k) => `품목 ${k} 1,500원`);
    expect(mostlyNoise(L(...real, "12", "|", "*"))).toBe(false);
  });
  it("行數很少不判斷", () => {
    expect(mostlyNoise(L("|", ".", "ㅣ"))).toBe(false);
  });
});
