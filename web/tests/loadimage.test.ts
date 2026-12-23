// mupdf.js 的 loadImage 多 keep 一次、圖永遠不釋放（mupdf-patch.ts 第 3 項）。
// 這個檔要在載入 mupdf 之前拿到 WASM 模組（量記憶體），所以用動態 import。
// 漏掉的是每張圖從檔案讀出的壓縮資料，所以要用「從檔案開的 PDF、各自不同的 JPEG 物件」才看得出來
// （同一個物件再載入會從快取拿到同一張，記憶體內新建的未壓縮圖則不會複製資料）。
import { it, expect } from "vitest";
import type { PDFObject } from "mupdf"; // 只有型別，不會先載入模組

it("loadImage 的圖 destroy 後真的釋放：一張張載入 50 張 JPEG，WASM 記憶體不會一路長", async () => {
  const M: { HEAPU8?: Uint8Array } = {};
  (globalThis as Record<string, unknown>).$libmupdf_wasm_Module = M;
  const mupdf = await import("mupdf");
  const { loadImagePatched } = await import("../src/core/mupdf-patch");
  expect(loadImagePatched).toBe(true);

  // 一張壓不小的雜訊 JPEG（約 1.5 MB），存成 50 個各自獨立的影像物件，再存檔、重新開啟
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 1000, 1000], false);
  const px = pix.getPixels();
  for (let k = 0; k < px.length; k++) px[k] = (k * 2654435761) >>> 24;
  const jpg = pix.asJPEG(90, false);
  pix.destroy();
  const src = new mupdf.PDFDocument();
  for (let i = 0; i < 50; i++) {
    const dict = src.newDictionary();
    dict.put("Type", src.newName("XObject"));
    dict.put("Subtype", src.newName("Image"));
    dict.put("Width", 1000);
    dict.put("Height", 1000);
    dict.put("ColorSpace", src.newName("DeviceRGB"));
    dict.put("BitsPerComponent", 8);
    dict.put("Filter", src.newName("DCTDecode"));
    src.addRawStream(jpg, dict);
  }
  const bytes = src.saveToBuffer("").asUint8Array().slice();
  const doc = mupdf.Document.openDocument(bytes, "application/pdf").asPDF()!;
  const refs: PDFObject[] = [];
  for (let i = 1; i < doc.countObjects(); i++) {
    const obj = doc.newIndirect(i);
    if (obj.isStream() && obj.resolve().get("Subtype").asName?.() === "Image") refs.push(obj);
  }
  expect(refs.length).toBe(50);

  const load = (ref: PDFObject) => {
    const img = doc.loadImage(ref);
    expect(img.getWidth()).toBe(1000);
    img.destroy();
    mupdf.emptyStore();
  };
  refs.slice(0, 10).forEach(load); // 先讓配置器暖身
  const before = M.HEAPU8!.length;
  refs.slice(10).forEach(load);
  // 沒修正時 40 張的壓縮資料全留著（量到約 +50 MB）；修正後同一塊記憶體重複使用
  expect((M.HEAPU8!.length - before) / 1048576).toBeLessThan(16);
  // 放掉之後再載入、解碼仍然正常（沒有多放一次造成的錯誤）
  const img = doc.loadImage(refs[0]);
  const p = img.toPixmap();
  expect(p.getWidth()).toBe(1000);
  p.destroy();
  img.destroy();
}, 120_000);

it("判斷要不要修正：原始碼與打包縮短名稱後都認得出來；上游修好的寫法不會再多放一次", async () => {
  const { needsLoadImageFix } = await import("../src/core/mupdf-patch");
  // mupdf.js 原始碼
  const srcImage = `class Image extends Userdata {\n\tconstructor(data, mask) {\n\t\tlet pointer = 0;\n\t\tif (typeof data === "number") {\n\t\t\tpointer = libmupdf._wasm_keep_image(data);\n\t\t}\n\t}\n}`;
  const srcLoad = `loadImage(ref) {\n\t\tcheckType(ref, PDFObject);\n\t\treturn new Image(libmupdf._wasm_pdf_load_image(this.pointer, ref.pointer));\n\t}`;
  expect(needsLoadImageFix(srcImage, srcLoad)).toBe(true);
  // vite 打包後（實際的 dist 內容）
  const minImage = "class e extends F{constructor(e,t){let i=0;if(typeof e==`number`)i=r._wasm_keep_image(e);else if(e instanceof H)i=r._wasm_new_image_from_pixmap(e.pointer,t?t.pointer:0);super(i)}getMask(){let t=r._wasm_image_get_mask(this.pointer);return t?new e(r._wasm_keep_image(t)):null}}";
  const minLoad = "loadImage(e){return g(e,Y),new z(r._wasm_pdf_load_image(this.pointer,e.pointer))}";
  expect(needsLoadImageFix(minImage, minLoad)).toBe(true);
  // 上游若改成建構子不再 keep，或 loadImage 自己處理參照，就不修
  expect(needsLoadImageFix("class e extends F{constructor(e,t){let i=e;super(i)}getMask(){return new e(r._wasm_keep_image(t))}}", minLoad)).toBe(false);
  expect(needsLoadImageFix(minImage, "loadImage(e){let t=r._wasm_pdf_load_image(this.pointer,e.pointer),i=new z(t);return r._wasm_drop_image(t),i}")).toBe(false);
});
