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

/**
 * 這一欄的右邊界：段落自己最寬的行（own）和附近行的右緣（others）。
 * 三行以上、附近的行只寬一點（2 個字級以內）：用段落自己的寬度。段落改短、重排後最寬的行會變窄，
 * 而旁邊那一行沒動；照旁邊的寬度算，排滿的行會被當成沒排滿、段落拆成好幾塊
 * （第十一輪，Duet 法文：旁邊單行右緣 520、段落重排後 503，下一個詞只有「et」，剛好放得進 520）。
 * 兩行的看不出來（第一行一定最寬），照舊看附近的行。
 */
export function columnRight(own: number, others: number, lines: number, size: number): number {
  return lines >= 3 && others - own <= 2 * size ? own : Math.max(own, others);
}

/**
 * 只有兩行、附近沒有別的行時的右邊界：和左邊界對稱的地方。看不出來就回傳 null（兩行分開）。
 * 第一行要接近頁面寬、不超出對稱的邊界，而且不是一句話剛好結束；短的兩行（「電話…」「傳真…」、標題和下一行）不會符合。
 * （第十二輪，Duet：整頁只有一段兩行的內文，被拆成兩塊，跨行的詞搜尋不到。）
 */
export function mirroredRight(first: { text: string; size: number; bbox: number[] }, left: number, pageWidth: number): number | null {
  const edge = pageWidth - left;
  const wide = first.bbox[2] - first.bbox[0] >= 0.6 * pageWidth;
  const inside = first.bbox[2] <= edge + 0.5 * first.size;
  return wide && inside && !/[.。!！?？:：;；]["'”’」』）)]*\s*$/u.test(first.text) ? edge : null;
}
