import { describe, it, expect } from "vitest";
import { stripEmoji } from "../src/core/emoji";

describe("stripEmoji", () => {
  it("只拿掉表情符號，前後的空白合成一個", () => {
    expect(stripEmoji("Great job 😀 team")).toEqual({ text: "Great job team", skipped: "😀" });
    expect(stripEmoji("SHOP 😀 NOW")).toEqual({ text: "SHOP NOW", skipped: "😀" });
    expect(stripEmoji("好😀棒")).toEqual({ text: "好棒", skipped: "😀" });
    expect(stripEmoji("end 🎉")).toEqual({ text: "end ", skipped: "🎉" });
  });
  it("組合字元（膚色、零寬連接、變體選擇符）一起拿掉；國旗算一個", () => {
    expect(stripEmoji("hi 👍🏽 there").text).toBe("hi there");
    expect(stripEmoji("a 👨‍👩‍👧 b")).toEqual({ text: "a b", skipped: "👨👩👧" });
    expect(stripEmoji("x ❤️ y").text).toBe("x ❤️ y"); // ❤ 在一般符號範圍，交給缺字處理
    expect(stripEmoji("台灣 🇹🇼").text).toBe("台灣 ");
  });
  it("沒有表情符號原樣回傳；© ™ ☀ 不動", () => {
    expect(stripEmoji("© 2026 ™ ☀ ok")).toEqual({ text: "© 2026 ™ ☀ ok", skipped: "" });
  });
});
