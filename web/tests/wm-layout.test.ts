import { describe, it, expect } from "vitest";
import { rotatedBox, wmCenters, WM_MAX_STAMPS, type WmPosition } from "../src/core/wm-layout";

const W = 595, H = 842;

describe("浮水印位置計算（預覽與輸出共用）", () => {
  it("九宮格：斜放也整個留在頁面內，角落貼近邊距", () => {
    const presets: WmPosition[] = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"];
    for (const angle of [0, 45, -30, 90]) {
      const { bw, bh } = rotatedBox(200, 60, angle);
      for (const position of presets) {
        const [[x, y]] = wmCenters(W, H, 200, 60, angle, { position });
        expect(x - bw / 2, `${position} ${angle}`).toBeGreaterThanOrEqual(-1e-6);
        expect(x + bw / 2).toBeLessThanOrEqual(W + 1e-6);
        expect(y - bh / 2).toBeGreaterThanOrEqual(-1e-6);
        expect(y + bh / 2).toBeLessThanOrEqual(H + 1e-6);
      }
    }
    const m = W * 0.06;
    expect(wmCenters(W, H, 200, 60, 0, { position: "top-left" })[0]).toEqual([m + 100, m + 30]);
    expect(wmCenters(W, H, 200, 60, 0, { position: "bottom-right" })[0]).toEqual([W - m - 100, H - m - 30]);
    expect(wmCenters(W, H, 200, 60, 0, { position: "center" })[0]).toEqual([W / 2, H / 2]);
  });

  it("自訂位置：頁寬、頁高的比例", () => {
    expect(wmCenters(W, H, 100, 20, 30, { position: "custom", x: 0.25, y: 0.75 })).toEqual([[W * 0.25, H * 0.75]]);
  });

  it("平鋪：頁面中心有一個；間距越大越少；錯開時奇數列偏移半格；有上限", () => {
    const tight = wmCenters(W, H, 100, 20, 0, { position: "tile", gapX: 0, gapY: 0 });
    const loose = wmCenters(W, H, 100, 20, 0, { position: "tile", gapX: 1, gapY: 2 });
    expect(tight).toContainEqual([W / 2, H / 2]);
    expect(loose).toContainEqual([W / 2, H / 2]);
    expect(loose.length).toBeLessThan(tight.length);
    // 間距 0、不錯開：相鄰兩個剛好接在一起
    const row = tight.filter(([, y]) => y === H / 2).map(([x]) => x).sort((a, b) => a - b);
    expect(row[1] - row[0]).toBeCloseTo(100);
    // 錯開：下一列的 x 偏移半格
    const st = wmCenters(W, H, 100, 20, 0, { position: "tile", gapX: 0, gapY: 0, stagger: true });
    expect(st.some(([x, y]) => y === H / 2 + 20 && Math.abs(x - (W / 2 + 50)) < 1e-6)).toBe(true);
    // 每個都至少有一部分在頁面上
    for (const [x, y] of loose) { expect(Math.abs(x - W / 2)).toBeLessThanOrEqual(W / 2 + 50); expect(Math.abs(y - H / 2)).toBeLessThanOrEqual(H / 2 + 10); }
    expect(wmCenters(W, H, 1, 1, 0, { position: "tile", gapX: 0, gapY: 0 }).length).toBe(WM_MAX_STAMPS);
  });
});
