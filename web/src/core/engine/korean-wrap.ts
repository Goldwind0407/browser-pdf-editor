/**
 * 韓文段落的換行（段落重排用）。
 *
 * 1. 以詞（어절，空白隔開的一串韓文）為單位換行，不從詞的中間斷開：以前韓文和中文一樣一個字一個字斷，
 *    重排後會出現「승인하 / 겠습니다」（韓文文件、Word、HWP 都是整個詞換到下一行）。
 * 2. 換行處的空白。韓文和英文一樣用空白分詞（어절）；段落重排時行尾的空白會拿掉，
 * 重新讀這一段時兩行接在一起，韓文又和中日文一樣直接相連，詞之間的空白就不見了
 * （第八輪：「최종 / 승인」→「최종승인」，再改字重排到同一行時看得出來，搜尋也找不到「최종 승인」）。
 * 做法：在空白處換行、前後有一邊是中日韓文字時，行尾留下那個空白（寫進 PDF）。以前只看前後都是韓文，
 * 「했습니다. / 또한」「뒤 / QA」、中文「人力 / QA」的空白還是不見（第十一輪）；兩邊都是英文時讀取會自己補空白。空白不能超出段落右緣（和原檔一樣：Word、HWP 的
 * 行尾空白也在右緣以內）：超出的話這一行的範圍變寬，下次讀取時段落會被拆成兩段，補的底色也蓋不到。
 * 左右對齊的行，對齊的目標往左縮一個空白寬；沒撐開的行，空白超出右緣就往左挪（fitTrail）。
 * （空白字一定要和前面的字同字級：字級不同會自成一段，讀取時只有空白的段落會略過，空白還是不見）
 */
import type { StyledRun } from "./types";
import { isCJK } from "./text";

export const isHangul = (ch: string | undefined) => !!ch && /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(ch);

/** 從 k 開始的一個韓文詞的結尾（連續的韓文字；詞比整行還寬時，排版會照英文長字的規則從中間斷） */
export function hangulWordEnd(B: readonly string[], k: number): number {
  let e = k + 1;
  while (e < B.length && isHangul(B[e])) e++;
  return e;
}

/** B：段落文字（一個字一格）；end：去掉行尾空白後這一行的結尾；rawEnd：原本的結尾（含行尾空白） */
export function keepsBreakSpace(B: readonly string[], end: number, rawEnd: number): boolean {
  if (rawEnd <= end || end <= 0) return false;
  let next = rawEnd;
  while (next < B.length && B[next] !== "\n" && /\s/.test(B[next])) next++;
  const prev = B[end - 1], after = B[next];
  return !!after && after !== "\n" && (isCJK(prev) || isCJK(after));
}

/**
 * 行尾那個空白，用這一行最後一段（last）的同一套字型寫。用原字型寫的話，前一個字是替代字型時兩者字型不同，
 * 讀取時空白自成一段、當成純空白丟掉，兩個詞就黏在一起（第十一輪：「최신 / 상황」→「최신상황」）。
 */
export function breakSpaceRun(last: StyledRun | undefined): StyledRun[] {
  const r = last?.space?.();
  if (!last || !r) return [];
  const { size, color, slant, scale, bolden } = last;
  return [{ ...r, size, color, slant, ...(scale ? { scale } : {}), ...(bolden ? { bolden } : {}) }];
}

/** 行尾留了空白時，字距（Tc）多出來的個數：Tc 加在每個字後面，最後一個字後面、空白後面各多一個 */
export const trailGaps = (trail: readonly unknown[]) => (trail.length ? 2 : 0);

/** 行尾空白超出右緣 over 點時往左挪（空白看不見，挪了不影響畫面；不挪的話這一行的範圍變寬，段落會被拆成兩段） */
export function fitTrail<T extends { pre?: number }>(trail: readonly T[], over: number): T[] {
  return trail.map((r, k) => (k === 0 && over > 0.01 ? { ...r, pre: -over } : r));
}
