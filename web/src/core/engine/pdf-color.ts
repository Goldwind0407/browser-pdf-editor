/**
 * 寫進 PDF 內容串流的顏色數值（0–1）。
 * 以前和座標一樣只取小數 3 位：#fff2cc 的 0xf2/255 = 0.949019… 寫成 0.949，換回 0–255 是 241.995、畫出來變 241（#fff1cc），
 * 每改一次底色就少一階（第八輪：#fff2cc → #fff1cc → #fff0cc）。
 * 改成小數 6 位、無條件進位：寫進去的值不會比原值小，換回 0–255 一定是同一階。
 */
export function pdfColorNum(v: number): string {
  return String(Math.ceil(Math.min(1, Math.max(0, v)) * 1e6) / 1e6);
}
/** 一組顏色分量（灰階 1 個、RGB 3 個、CMYK 4 個），用空白隔開 */
export const pdfColor = (c: readonly number[]) => c.map(pdfColorNum).join(" ");
