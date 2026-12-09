import { describe, it, expect } from "vitest";
import { hanRegionOf } from "../src/core/script-hint";

describe("文件的漢字是哪一區的寫法（缺字時補字用的字型）", () => {
  it("有假名 → 日文；有韓文字母 → 韓文（不管字型名稱）", () => {
    expect(hanRegionOf(["納品日は十二月五日です", "見積書番号"], ["CIDFont+F1"])).toBe("JP");
    expect(hanRegionOf(["납품 날짜 십이월 오일", "見積"], ["CIDFont+F1"])).toBe("KR");
  });

  it("引用一個假名（例如「ー」）不算日文", () => {
    expect(hanRegionOf(["報價單編號：卡ー123，交貨日期十二月五日，請於期限內完成付款與簽收"], [])).toBe("TC");
  });

  it("只有漢字：看原字型名稱", () => {
    expect(hanRegionOf(["十二月五日"], ["ABCDEF+PMingLiU"])).toBe("TC");
    expect(hanRegionOf(["十二月五日"], ["Microsoft JhengHei Bold"])).toBe("TC");
    expect(hanRegionOf(["十二月五日"], ["SimSun"])).toBe("SC");
    expect(hanRegionOf(["十二月五日"], ["MicrosoftYaHei"])).toBe("SC");
    expect(hanRegionOf(["十二月五日"], ["MS-Mincho"])).toBe("JP");
    expect(hanRegionOf(["十二月五日"], ["Yu Gothic UI"])).toBe("JP");
    expect(hanRegionOf(["十二月五日"], ["Malgun Gothic"])).toBe("KR");
    expect(hanRegionOf(["十二月五日"], ["BatangChe"])).toBe("KR");
    expect(hanRegionOf(["十二月五日"], ["新細明體"])).toBe("TC");
  });

  it("字型名稱看不出來：看常用字的繁簡寫法", () => {
    expect(hanRegionOf(["这是我们的报价单，请确认后签名"], ["CIDFont+F1"])).toBe("SC");
    expect(hanRegionOf(["這是我們的報價單，請確認後簽名"], ["CIDFont+F1"])).toBe("TC");
  });

  it("看不出來（純英文、繁簡都通用的字）→ null，由介面語言決定", () => {
    expect(hanRegionOf(["Quarterly Report"], ["Times New Roman", "Century Gothic"])).toBeNull();
    expect(hanRegionOf(["十二月五日"], ["CIDFont+F1"])).toBeNull();
  });
});
