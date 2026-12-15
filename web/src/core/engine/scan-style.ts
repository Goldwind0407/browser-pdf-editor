/** 掃描頁的字：粗體門檻與筆畫粗細 → 字重對照 */
import type { FontKind } from "../fontname";

/** 掃描字的粗體門檻：豎筆畫粗細 ÷ 字級（微軟正黑體一般 0.055、粗體 0.08；Arial 0.09、Arial Bold 0.15） */
export const SCAN_BOLD_LATIN = 0.12;
/** 同一頁至少幾行才用「比同頁內文粗多少」判斷粗體；最多取樣幾行；比內文粗幾倍算粗體 */
export const SCAN_BODY_MIN = 4, SCAN_BODY_SAMPLE = 16, SCAN_BOLD_REL = 1.2;
/**
 * 中日韓字的豎筆畫粗細 ÷ 字級 → 字重（思源黑體／宋體各字重畫成 300 dpi 圖片實測，2026-12-10）。
 * 明體豎筆畫本來就比較粗（橫細豎粗），要分開對照。
 */
export const SCAN_WEIGHT: Record<"sans" | "serif", [number, number][]> = {
  serif: [[0.054, 300], [0.065, 400], [0.079, 500], [0.110, 700]],
  sans: [[0.050, 300], [0.078, 400], [0.096, 500], [0.122, 700]],
};
/** 依對照表內插出字重（超出範圍就用兩端） */
export function scanWeight(ratio: number, kind: FontKind): number {
  const t = SCAN_WEIGHT[kind === "sans" || kind === "rounded" ? "sans" : "serif"];
  if (ratio <= t[0][0]) return t[0][1];
  for (let k = 1; k < t.length; k++) {
    const [r0, w0] = t[k - 1], [r1, w1] = t[k];
    if (ratio <= r1) return w0 + ((ratio - r0) / (r1 - r0)) * (w1 - w0);
  }
  return t[t.length - 1][1];
}
