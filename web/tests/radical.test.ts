import { describe, it, expect } from "vitest";
import { parseToUnicode, normalizeRadicalCMap } from "../src/core/engine";

// Word 匯出的日文 PDF：人 力 自 的字形在 ToUnicode 裡對應到康熙部首 ⼈ ⼒ ⾃
const CMAP = `begincmap
3 beginbfchar
<09AF> <2F08>
<09E1> <2F12>
<0001> <3042>
endbfchar
2 beginbfrange
<0100> <0100> <2F83>
<0200> <0201> [<2F08> <4E00>]
endbfrange
1 beginbfrange
<0300> <0302> <2F00>
endbfrange
endcmap`;

describe("康熙部首對應", () => {
  it("一般的字也查得到原字型的字碼（不會誤判缺字）", () => {
    const m = parseToUnicode(CMAP);
    expect(m.get("人")).toBe("09AF");
    expect(m.get("力")).toBe("09E1");
    expect(m.get("自")).toBe("0100");
    expect(m.get("あ")).toBe("0001");
    // 原本的部首對應仍保留
    expect(m.get("⼈")).toBe("09AF");
  });

  it("改寫 ToUnicode：部首換成一般的字，多字碼的連續範圍不動", () => {
    const out = normalizeRadicalCMap(CMAP)!;
    const m = parseToUnicode(out);
    expect(m.get("人")).toBe("09AF");
    expect(m.get("力")).toBe("09E1");
    expect(m.get("自")).toBe("0100");
    expect(m.get("一")).toBe("0201");
    expect(m.get("⼒")).toBeUndefined();
    expect(out).toContain("<0300> <0302> <2F00>"); // 範圍不改，避免後面的字位移
    expect(m.get("あ")).toBe("0001");
  });

  it("沒有部首時回傳 null", () => {
    expect(normalizeRadicalCMap("beginbfchar\n<0001> <4EBA>\nendbfchar")).toBeNull();
  });
});
