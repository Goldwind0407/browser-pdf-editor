import { describe, it, expect } from "vitest";
import { boxesFromProb, ctcDecode, findMetadata, toTensorBGR } from "../src/core/paddle-ocr";

describe("PaddleOCR 前後處理（不需模型檔）", () => {
  it("CTC 解碼：去掉空白（0）與連續重複", () => {
    const chars = ["", "a", "b", "c"];
    // 每一步 4 類的分數：a a _ a b b _ c
    const seq = [1, 1, 0, 1, 2, 2, 0, 3];
    const logits = new Float32Array(seq.length * 4);
    seq.forEach((c, t) => { logits[t * 4 + c] = 0.9; });
    expect(ctcDecode(logits, seq.length, 4, chars)).toEqual({ text: "aabc", score: expect.closeTo(0.9, 5) });
  });

  it("機率圖 → 文字框：門檻、平均機率、往外擴；雜點不算", () => {
    const w = 40, h = 20, p = new Float32Array(w * h);
    for (let y = 5; y < 10; y++) for (let x = 5; x < 30; x++) p[y * w + x] = 0.9; // 一行字
    p[15 * w + 35] = 0.9; // 雜點
    const boxes = boxesFromProb(p, w, h);
    expect(boxes).toHaveLength(1);
    const [x0, y0, x1, y1] = boxes[0];
    // 膨脹讓外框多 1 格；再依面積／周長往外擴（26×6×1.6／64 ≈ 3.9）
    expect(x0).toBeLessThan(5); expect(y0).toBeLessThan(5); expect(x1).toBeGreaterThan(30); expect(y1).toBeGreaterThan(10);
    expect(x0).toBeCloseTo(5 - 3.9, 0);
  });

  it("縮放成 BGR 正規化的張量：白 → 1，黑 → -1，紅色在第三個平面", () => {
    const data = new Uint8Array([255, 0, 0, 255, 255, 255, 0, 0, 0, 255, 255, 255]);
    const t = toTensorBGR({ data, width: 2, height: 2, channels: 3 }, 0, 0, 2, 2, 2, 2);
    // 第一個像素是紅色：B=-1、G=-1、R=1
    expect([t[0], t[4], t[8]]).toEqual([-1, -1, 1]);
    expect([t[1], t[5], t[9]]).toEqual([1, 1, 1]);
    expect([t[2], t[6], t[10]]).toEqual([-1, -1, -1]);
  });

  it("從 ONNX 的 metadata_props 讀字典", () => {
    const enc = new TextEncoder();
    const str = (field: number, s: string) => { const b = enc.encode(s); return [field * 8 + 2, b.length, ...b]; };
    const entry = [...str(1, "character"), ...str(2, "甲\n乙")];
    // 前面放一個別的欄位（ir_version＝7，varint）
    const model = new Uint8Array([8, 7, 14 * 8 + 2, entry.length, ...entry]);
    expect(findMetadata(model, "character")).toBe("甲\n乙");
    expect(findMetadata(model, "other")).toBeNull();
  });
});
