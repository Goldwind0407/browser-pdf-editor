/**
 * 補底色的範圍和「畫回去的圖形」的前後關係（第十一輪）。writeLines 用；都是純函式。
 */
import type { MovedPath, Rect } from "./types";

const overlap = (a: Rect, b: Rect): Rect | null => {
  const r: Rect = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] > r[0] && r[3] > r[1] ? r : null;
};
const within = (a: Rect, b: Rect, e: number) => a[0] >= b[0] - e && a[1] >= b[1] - e && a[2] <= b[2] + e && a[3] <= b[3] + e;
/** 有沒有曲線（圓形徽章、圓角框，或矩形被裁成圓形）：外框的角落其實沒有蓋到 */
const curved = (p: MovedPath) => [p.ops, ...(p.clip?.shapes ?? []).map(s => s.ops)].some(ops => / c(\s|$)/.test(ops));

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

/** 擷取色塊時記的外框每一邊多 0.5 pt（MuPDF 算外框時留給邊緣）：拿掉才是色塊實際的範圍，不然每套用一次就往外長 */
export const trueBox = (b: Rect): Rect => [b[0] + 0.5, b[1] + 0.5, b[2] - 0.5, b[3] - 0.5];

/** 比段落範圍多出來多少以內，算是「同一塊底只差一點點」 */
const OVERHANG = 4;
/**
 * 段落原本的底（之前補的底色）比這次的範圍大一點點：範圍跟著擴大，蓋住整塊舊底色。
 * 每次套用段落的右緣都會縮一點（行尾空白、換行位置），新底色蓋不滿，右邊就留下一條舊顏色（葡文 2–3 px 的綠、黃細條）。
 * bases：段落的底（軸對齊的矩形）；blocked：這塊地方有沒有別的東西（別行的字、框線），有就不往那一邊擴大
 */
export function coverOldBase(paint: Rect, bases: Rect[], blocked: (strip: Rect) => boolean): Rect {
  const out: Rect = [...paint];
  for (const b of bases) {
    const o = overlap(b, paint);
    if (!o || (o[2] - o[0]) * (o[3] - o[1]) < 0.5 * (paint[2] - paint[0]) * (paint[3] - paint[1])) continue;
    const sides: [number, number, Rect][] = [
      [0, -1, [b[0], paint[1], paint[0], paint[3]]], [1, -1, [paint[0], b[1], paint[2], paint[1]]],
      [2, 1, [paint[2], paint[1], b[2], paint[3]]], [3, 1, [paint[0], paint[3], paint[2], b[3]]],
    ];
    for (const [k, sign, strip] of sides) {
      const over = (b[k] - paint[k]) * sign;
      if (over > 0.01 && over <= OVERHANG && (b[k] - out[k]) * sign > 0 && !blocked(strip)) out[k] = b[k];
    }
  }
  return out;
}

/**
 * 段落變長、下方內容往下推時：底色跟著長到新的最後一行。
 * 以前只補原本的範圍，多出來的行是白底，段落也因為底色只蓋一半而被拆開。
 */
export function growWithText(paint: Rect, lastBottom: number, ownBackground: boolean): Rect {
  return ownBackground && lastBottom > paint[3] ? [paint[0], paint[1], paint[2], lastBottom] : paint;
}
