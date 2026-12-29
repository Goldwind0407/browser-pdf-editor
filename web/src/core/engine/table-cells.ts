/**
 * 表格裡隔壁的兩格靠得很近時，仍然是兩格。
 * 字改長、縮小到剛好放得下，離右邊那一格只剩 3 pt，兩格就被當成同一行：再點一次會兩格一起選到（第十四輪，Muse）。
 * 只看間距分不出「同一行的下一個詞」和「下一格」，所以看上下幾列：右邊那段字和別列的某一格左緣對齊，就是下一格；
 * 右緣對齊只算數字（金額、數量靠右）：內文左右對齊時每一行的右緣都一樣，「∼ 3 MJ …」這種符號後面的字會被當成下一格。
 */
export interface CellSpan { x: number; right: number; base: number; size: number; text: string }

/** 左右對齊差多少 pt 以內算同一欄 */
const ALIGN = 0.6;
/** 上下看多遠（幾個字級）：同一個表格的別列 */
const REACH = 10;
/** 數字的格：金額、數量、百分比（可以帶貨幣代號） */
const isNumber = (t: string) => /\d/.test(t) && !/\p{L}{4}|\p{L}.*\s.*\p{L}/u.test(t);

/** 每一行切成幾段的起點；rows：目前的每一行（由左到右的每一段字）。回傳每一行要從第幾段切開（空的＝不切） */
export function cellBreaks(rows: CellSpan[][]): number[][] {
  // 別列的「格」：左邊還有同一列的別的字，自己是一行的開頭
  const cells = rows.map(r => ({ x: r[0].x, right: r[r.length - 1].right, base: r[0].base, size: r[0].size, text: r.map(s => s.text).join(" ") }));
  const isCell = cells.map((c, k) => cells.some((o, j) => j !== k && Math.abs(o.base - c.base) <= 0.35 * Math.max(o.size, c.size) && o.right <= c.x));
  return rows.map((r, k) => {
    const out: number[] = [];
    for (let m = 1; m < r.length; m++) {
      const a = r[m - 1], b = r[m];
      // 沒有空隙、或本來就有空白字元：同一行的字
      if (b.x - a.right <= 0.2 * Math.min(a.size, b.size) || /\s$/.test(a.text) || /^\s/.test(b.text)) continue;
      // 右邊那段到下一個空隙為止
      let e = m;
      while (e + 1 < r.length && r[e + 1].x - r[e].right <= 0.2 * r[e].size) e++;
      const number = isNumber(r.slice(m, e + 1).map(s => s.text).join(" "));
      const aligned = cells.some((c, j) => j !== k && isCell[j] && Math.abs(c.base - b.base) > 0.5 * b.size && Math.abs(c.base - b.base) <= REACH * b.size &&
        (Math.abs(c.x - b.x) <= ALIGN || (number && isNumber(c.text) && Math.abs(c.right - r[e].right) <= ALIGN)));
      if (aligned) out.push(m);
    }
    return out;
  });
}
