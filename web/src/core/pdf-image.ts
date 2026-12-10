import * as mupdf from "mupdf";

/**
 * 加入圖片到 PDF。圖片有透明遮罩（SMask）時，把遮罩的色彩空間改成 DeviceGray：
 * MuPDF 會沿用 ICC 灰階色彩空間，但規格要求 SMask 用 DeviceGray，
 * Poppler 等閱讀器遇到別的會整張圖不畫或畫壞（掃描檔改字時舊字露出來、浮水印變破碎）。
 */
export function addImage(doc: mupdf.PDFDocument, image: mupdf.Image): mupdf.PDFObject {
  const ref = doc.addImage(image);
  try {
    const sm = ref.get("SMask");
    if (sm.isNull()) return ref;
    const cs = sm.get("ColorSpace");
    if (!(cs.isName() && cs.asName() === "DeviceGray")) sm.put("ColorSpace", doc.newName("DeviceGray"));
  } catch { /* 沒有遮罩 */ }
  return ref;
}
