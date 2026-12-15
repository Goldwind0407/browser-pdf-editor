import * as mupdf from "mupdf";

/**
 * 被截斷或損壞的檔案：頁面清單（Kids）裡指到的頁面物件不在檔案裡（xref 是好的、物件被抹掉時 MuPDF 也不算「修復過」，所以每次都查）。MuPDF 修復後照樣當成空白頁顯示，
 * 但存檔時那幾格寫成 null，存出來的檔從那一頁起就打不開（「cycle in page tree」）。
 * 在原位換成同尺寸的空白頁，存出來的檔案和畫面上看到的一致。回傳補了哪幾頁（從 0 起算）
 */
export function fillMissingPages(pdf: mupdf.PDFDocument): number[] {
  const filled: number[] = [];
  const n = pdf.countPages();
  for (let p = 0; p < n; p++) {
    let ok = true;
    try { ok = pdf.findPage(p).isDictionary(); } catch { ok = false; }
    if (ok) continue;
    let bounds: mupdf.Rect = [0, 0, 612, 792];
    try { bounds = pdf.loadPage(p).getBounds(); } catch { /* 用預設的 Letter 尺寸 */ }
    try {
      const page = pdf.addPage(bounds, 0, pdf.newDictionary(), "");
      pdf.deletePage(p);
      pdf.insertPage(p, page);
      filled.push(p);
    } catch { /* 換不了就維持原樣 */ }
  }
  return filled;
}
