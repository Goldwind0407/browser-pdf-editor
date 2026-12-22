/**
 * 段落「每一行是不是排滿才換行」要先知道這一欄的右邊界：除了段落自己的行，也看附近同一個左緣開始的行（splitFull）。
 * 附近的行字級要和段落幾乎一樣才算。第七輪先排除了比內文大很多的標題；第十一輪（Duet 韓文）：
 * 段落上面那一行在側邊改成 13.6 pt（內文 12 pt，差 13%）、縮到放得下後一路寬到頁面右邊，
 * 下面的段落每一行都被當成「沒排滿」，整段拆成一行一行，下載後跨行的字搜尋不到。
 * 同一欄的內文字級一樣；差 5% 以上就是另一種樣式（或使用者改過字級的行），不拿來決定段落的右邊界。
 */
export function sameColumnSize(paraSize: number, otherSize: number): boolean {
  return Math.abs(otherSize - paraSize) <= 0.05 * paraSize;
}
