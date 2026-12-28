/**
 * 存檔時的字型子集化：只縮小改字時加進去的字型，原檔的字型原樣保留。
 * 以前整份一起縮：原檔字型裡沒用到的字也被拿掉，下載的檔再打開改字就缺字、換成替代字型
 * （Canva 的 Ubuntu Bold：標題「Big Savings」改成「Big Deals」，原檔有 e、l，改過徽章再存一次就沒了；第十三輪，Duet）。
 */
import type * as mupdf from "mupdf";

const FILES = ["FontFile", "FontFile2", "FontFile3"] as const;
/** 字型檔換到這個鍵底下：MuPDF 看不到字型檔就不會縮它 */
const KEPT = "SFPKeep";

/** originals：原檔有幾個物件（編號小於它的是原檔的，改字時加的都接在後面） */
export function subsetAddedFonts(doc: mupdf.PDFDocument, originals: number): void {
  const hidden: { fd: mupdf.PDFObject; key: string }[] = [];
  const total = Math.min(originals, doc.countObjects());
  for (let n = 1; n < total; n++) {
    // 不要呼叫 resolve()：逐一解開物件後再存（garbage=2 以上），MuPDF 會把內容相近的 Form 弄混，頁面上的字整段不見
    const fd = doc.newIndirect(n);
    if (!fd.isDictionary() || fd.get("FontName").isNull()) continue; // 只看 FontDescriptor
    for (const key of FILES) {
      const file = fd.get(key);
      if (file.isNull()) continue;
      fd.put(KEPT + key, file);
      fd.delete(key);
      hidden.push({ fd, key });
    }
  }
  try { doc.subsetFonts(); } finally {
    for (const { fd, key } of hidden) { fd.put(key, fd.get(KEPT + key)); fd.delete(KEPT + key); }
  }
}
