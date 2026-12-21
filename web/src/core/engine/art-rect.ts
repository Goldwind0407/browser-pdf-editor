/**
 * 頁面上的線條、色塊（artBoxes）哪些看得到：段落判斷「能不能整段重排」只看看得到的。
 * 換過幾次底色的段落，內容串流裡疊著好幾層之前補的底色，下面幾層被後來的底色整塊蓋住；
 * 以前把被蓋住的舊底色也當成「段落裡有別的顏色的色塊」，段落就不能重排、被拆成一行一行（第十輪：法文取代後只剩單行）。
 */
import * as mupdf from "mupdf";
import { coveredByLater, isAxisRect } from "./bg-fill";
import type { RGB, Rect } from "./types";

export interface ArtBox { box: Rect; fill?: RGB; rect?: boolean }

/** 填色的路徑是不是一個軸對齊的矩形（照 bg-fill 的 isAxisRect 判斷） */
export function pathIsAxisRect(path: mupdf.Path, ctm: mupdf.Matrix): boolean {
  let ops = "";
  const f = (v: number) => v.toFixed(3);
  path.walk({
    moveTo: (x, y) => { ops += `${f(x)} ${f(y)} m `; },
    lineTo: (x, y) => { ops += `${f(x)} ${f(y)} l `; },
    curveTo: () => { ops += "c "; },
    closePath: () => { ops += "h "; },
  });
  return isAxisRect({ fill: true, ops, ctm });
}

/** region 範圍裡看得到的線條與色塊：拿掉被後面畫的矩形完全蓋住的填色（boxes 依畫的順序） */
export function visibleArt<T extends ArtBox>(boxes: T[], region: Rect): T[] {
  const hidden = coveredByLater(boxes, b => !!b.fill, b => !!b.rect, region);
  return boxes.filter(b => !hidden.has(b));
}
