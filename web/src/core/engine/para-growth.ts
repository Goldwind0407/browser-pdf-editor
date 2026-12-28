/**
 * 段落重排後，最後一行的基線比原本低多少：多出來的行，加上原本每一行因為行距變大（字級放大）多出來的部分。
 * 以前只算多出來的行：德文段落 12 → 16 pt 只推一行的高度，最後一行壓在下面那行字上（第十三輪，Muse）。
 * lines：要重寫的那幾行原本有幾行；added：多了幾行；lh、oldLh：新、舊行距
 */
export function paraGrowth(lines: number, added: number, lh: number, oldLh: number): number {
  return added * lh + Math.max(0, lines - 1) * (lh - oldLh);
}
/** 重排後需要下方讓出空間：多了行，或字級放大後最後一行往下移了（差不到 0.5 pt 不算） */
export const needsRoom = (L: { added: number; grow: number }) => L.added > 0 || L.grow > 0.5;
