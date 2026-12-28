/** 認「頁面本來的顏色」：框外那一圈（backgroundStats 的 ringOnly）；純函式 */
import type { RGB } from "./types";

/**
 * 框外那一圈有幾個點（total）、其中不是字色的有幾個（kept）：大半都和字同色時，同色的是頁面本身，不是字。
 * 深綠底白字放在白紙上，框外的白色以前全被當成「字」略過，剩下的點都在底色上，頁面就被認成綠色，
 * 標題改短時底色不收、左右留著一大片舊綠底（第十三輪，Duet）
 */
export const inkIsPage = (total: number, kept: number) => total >= 10 && kept < 0.5 * total;
/** 框外那一圈出現最多的顏色，和亮度的變化範圍（keys：每一點的 0xRRGGBB） */
export function plainRing(keys: number[]): { color: RGB; spread: number } {
  const n = new Map<number, number>();
  for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1);
  const best = [...n].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const lum = keys.map(k => 0.299 * (k >> 16) + 0.587 * ((k >> 8) & 255) + 0.114 * (k & 255)).sort((a, b) => a - b);
  return { color: [(best >> 16) / 255, ((best >> 8) & 255) / 255, (best & 255) / 255], spread: lum[Math.floor(lum.length * 0.9)] - lum[Math.floor(lum.length * 0.1)] };
}
