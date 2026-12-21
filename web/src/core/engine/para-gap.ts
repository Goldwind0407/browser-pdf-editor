/**
 * 段落分組：前一段只有一行、而且排滿（Word 的單行段落），段落之間又有「段後間距」時，
 * 它和下一段的第一行看起來也像同一段：行距一致的檢查要到第三行才做，結果在第三行切開，
 * 變成「單行段落＋下一段第一行」一塊、下一段只剩第二行以後（第十輪：英、西、法文件的主段落）。
 * 這時第一個間距比後面的大：第一行自己一段，第二行起和後面的行一段。
 */
import type { TextLine } from "./types";

/**
 * g 剛好兩行、l 接不上時：要不要改成 g[0] 自己一段、g[1] 和 l 一段。
 * 條件：g[0]→g[1] 的間距明顯比 g[1]→l 大（段後間距），而且 g[1] 和 l 本身接得起來（continues）。
 */
export function detachLead(g: TextLine[], l: TextLine, continues: (g: TextLine[], l: TextLine) => boolean): boolean {
  if (g.length !== 2) return false;
  const first = g[1].origin[1] - g[0].origin[1], next = l.origin[1] - g[1].origin[1];
  if (!(next > 0) || first <= next + Math.max(0.6, 0.08 * next)) return false;
  return continues([g[1]], l);
}
