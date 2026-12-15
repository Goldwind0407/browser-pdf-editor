/** 往下推：決定下方每個東西推多少（頁尾固定、用段落間空白吸收） */
import type { Rect } from "./types";

/** 往下推時要搬的一個東西：範圍＋設定它的位移 */
export interface Mover { box: Rect; set: (dy: number) => void; item: object; fixed?: boolean }

/**
 * 決定下方每個東西往下推多少（預設都推 pushBy）：
 * - 頁尾（頁碼等：最後一條橫帶、在頁面下方 12% 內、不高、上方有一大段空白）固定不動。
 * - 會超出頁面（或壓到頁尾）時，用段落之間多出來的空白吸收：把東西依上下位置合成一條條橫帶，
 *   帶與帶的「正常間距」取中位數，比它大的空隙可以縮到正常間距；從最下面的空隙開始吸收（離修改處最近的排版不變）。
 * 回傳吸收後仍超出的量（0＝放得下）。
 */
export function settleBelow(movers: Mover[], pushBy: number, pageBottom: number): { left: number; footTop?: number } {
  for (const m of movers) m.set(pushBy);
  if (!movers.length) return { left: 0 };
  const order = movers.map((_, k) => k).sort((a, b) => movers[a].box[1] - movers[b].box[1]);
  let bands: { top: number; bottom: number; members: number[] }[] = [];
  for (const k of order) {
    const b = movers[k].box, last = bands.at(-1);
    if (last && b[1] < last.bottom - 0.5) { last.bottom = Math.max(last.bottom, b[3]); last.members.push(k); }
    else bands.push({ top: b[1], bottom: b[3], members: [k] });
  }
  const median = (v: number[]) => { const w = [...v].sort((a, b) => a - b); return w.length ? w[Math.floor((w.length - 1) / 2)] : 0; };
  let limit = pageBottom, footTop: number | undefined;
  if (bands.length >= 2) {
    const foot = bands[bands.length - 1], above = bands[bands.length - 2];
    const normal = median(bands.slice(1).map((b, k) => b.top - bands[k].bottom));
    const gap = foot.top - above.bottom;
    if (foot.top > pageBottom - (pageBottom * 0.12) && foot.bottom - foot.top < 24 && gap >= Math.max(2 * normal, 12)) {
      for (const k of foot.members) { movers[k].set(0); movers[k].fixed = true; }
      footTop = foot.top;
      limit = foot.top - Math.max(normal, 6);
      bands = bands.slice(0, -1);
    }
  }
  const over = Math.max(...bands.map(b => b.bottom)) + pushBy - limit;
  if (over <= 0.5) return { left: 0, footTop };
  if (bands.length < 2) return { left: over, footTop };
  const gaps = bands.slice(1).map((b, k) => b.top - bands[k].bottom);
  const normal = median(gaps);
  const take = gaps.map(() => 0);
  let need = over, sum = 0;
  for (let k = gaps.length - 1; k >= 0 && need > 0; k--) {
    const room = Math.max(0, gaps[k] - Math.max(normal, 0) - 0.5);
    take[k] = Math.min(room, need, pushBy - sum); // 位移不會變成往上
    need -= take[k]; sum += take[k];
  }
  // 第 j 條帶的位移 = 整體位移 − 上方各空隙吸收的總和
  let absorbed = 0;
  bands.forEach((band, j) => {
    if (j > 0) absorbed += take[j - 1];
    for (const k of band.members) movers[k].set(pushBy - absorbed);
  });
  return { left: need > 0.5 ? need : 0, footTop };
}
