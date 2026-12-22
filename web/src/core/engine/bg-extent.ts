/**
 * 補底色的範圍和「畫回去的圖形」的前後關係（第十一輪）。writeLines 用；都是純函式。
 */
import type { MovedPath, Rect } from "./types";

const overlap = (a: Rect, b: Rect): Rect | null => {
  const r: Rect = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
};
const within = (a: Rect, b: Rect, e: number) => a[0] >= b[0] - e && a[1] >= b[1] - e && a[2] <= b[2] + e && a[3] <= b[3] + e;
/** 有沒有曲線（圓形徽章、圓角框）：外框的角落其實沒有蓋到 */
const curved = (p: MovedPath) => / c(\s|$)/.test(p.ops);

/**
 * 最上面那塊底是圓形之類的曲線圖形、顏色就是底色：全部照原本的順序畫回去，看起來就和沒改過一樣
 * （圓形外面的角落也是原本的顏色）。回傳 true＝不必挑，整疊都畫回去。
 */
export function curvedBaseOnTop(keep: MovedPath[], paint: Rect | null, isBg: (p: MovedPath) => boolean): boolean {
  if (!paint) return false;
  const top = keep.filter(p => p.fill && p.box && overlap(p.box, paint)).at(-1);
  return !!top && curved(top) && isBg(top) && within(paint, top.box!, 1);
}

/**
 * 不畫回去的「底」（dropped）下面的色塊也不能畫回去：原本被那塊底蓋住，單獨畫回去就跑到最上面
 * （Canva 徽章：紅圓不畫回去，墊在下面的整頁橘底卻畫回來，變成橘色斜矩形）。keep 依畫的順序排列。
 */
export function underDropped(keep: MovedPath[], dropped: Set<MovedPath>, paint: Rect | null): Set<MovedPath> {
  const out = new Set<MovedPath>();
  if (!paint) return out;
  keep.forEach((p, k) => {
    if (!p.fill || !p.box || dropped.has(p)) return;
    const own = overlap(p.box, paint);
    if (own && keep.slice(k + 1).some(q => dropped.has(q) && q.box && within(own, q.box, 1))) out.add(p);
  });
  return out;
}
