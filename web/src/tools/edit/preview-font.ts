/**
 * 編輯框的備用字型：電腦上沒有原字型時，用同一種風格的系統字型顯示。
 * 沒有這一層的話會退到介面用的黑體，宋體標題一點下去就變成黑體（第十一輪補充報告，Muse），
 * 旁邊卻寫著「使用原來的字型，完全一致」（那句說的是寫進 PDF 的字型，不是編輯框的顯示）。
 */
import type { FontKind } from "../../core/fontname";
import type { HanRegion } from "../../core/script-hint";

const SERIF: Record<HanRegion, string[]> = {
  TC: ["Noto Serif TC", "Source Han Serif TC", "Noto Serif CJK TC", "PMingLiU", "Songti TC"],
  SC: ["Noto Serif SC", "Source Han Serif SC", "Noto Serif CJK SC", "SimSun", "Songti SC"],
  JP: ["Noto Serif JP", "Source Han Serif", "Noto Serif CJK JP", "Yu Mincho", "MS PMincho", "Hiragino Mincho ProN"],
  KR: ["Noto Serif KR", "Source Han Serif K", "Noto Serif CJK KR", "Batang", "AppleMyungjo"],
};
const KAI: Partial<Record<HanRegion, string[]>> = { TC: ["DFKai-SB", "BiauKai", "Kaiti TC"], SC: ["KaiTi", "STKaiti", "Kaiti SC"] };

/** 接在原字型名稱後面的 CSS 字型清單；黑體、圓體和看不出風格的回傳空清單（用介面字型就好） */
export function styleFallback(kind: FontKind | null | undefined, region: HanRegion): string[] {
  if (kind !== "serif" && kind !== "kai") return [];
  const han = [...(kind === "kai" ? KAI[region] ?? [] : []), ...SERIF[region]];
  // 英數字先用 Times：中文宋體裡的英數字又細又寬，和原字型差很多
  return ["Times New Roman", ...han].map(n => `"${n}"`).concat("serif");
}
