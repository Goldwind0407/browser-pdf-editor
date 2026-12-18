/// <reference lib="webworker" />
// 頁面工具在 Web Worker 裡跑，處理大檔時畫面不會卡住。協定同 worker.ts。
// 檔案只傳進來一次（put，轉移不複製），之後用編號參照；縮圖用快取的已開啟文件，不必每次重開。
import * as mupdf from "mupdf";
import * as ops from "./ops";
import { isOutOfMemory } from "./mupdf-patch";
import * as proc from "./process";
import { pdfToDocx } from "./to-word";
import { pdfToXlsx, type ExcelOptions } from "./to-excel";
import * as box from "./pagebox";
import * as docinfo from "./docinfo";
import * as forms from "./forms";
import * as cmp from "./compare";
import * as ocr from "./ocr";
import type * as digi from "./digisign";
// 數位簽章用的加密函式庫（node-forge）只在簽章時才載入，其他工具不必下載
const digisign = () => import("./digisign");

const files = new Map<number, Uint8Array>();
const opened = new Map<number, mupdf.PDFDocument>();
let nextKey = 1;
const bytesOf = (key: number) => {
  const b = files.get(key);
  if (!b) throw new ops.OpsError("not-pdf", "檔案已不在記憶體中");
  return b;
};

const methods = {
  /** 放入一個檔案，回傳編號與頁面資訊（不是 PDF、有密碼會丟錯，且不保留） */
  put(bytes: Uint8Array, name: string) {
    const meta = ops.info(bytes, name);
    const key = nextKey++;
    files.set(key, bytes);
    return { key, ...meta };
  },
  drop(key: number) {
    files.delete(key);
    opened.get(key)?.destroy();
    opened.delete(key);
  },
  thumbnails(key: number, maxWidth: number, pages: number[], opt?: ops.ThumbOptions) {
    let doc = opened.get(key);
    if (!doc) { doc = ops.openPdf(bytesOf(key)); opened.set(key, doc); }
    return ops.renderThumbs(doc, maxWidth, pages, opt);
  },
  organize: (key: number, order: number[], rotate: number[]) => ops.organize(bytesOf(key), order, rotate),
  merge: (keys: number[]) => ops.merge(keys.map(bytesOf)),
  split: (key: number, groups: number[][]) => ops.split(bytesOf(key), groups),
  splitEvery: (key: number) => ops.splitEvery(bytesOf(key)),
  parseRanges: ops.parseRanges,
  imagesToPdf: ops.imagesToPdf,
  compress: (key: number, level: proc.CompressLevel) => proc.compress(bytesOf(key), level),
  /** 取回放進來的檔案（複本；壓縮改在另一個可以取消的 Worker 執行時用） */
  bytes: (key: number) => bytesOf(key).slice(),
  watermark: (key: number, opt: proc.WatermarkOptions) => proc.watermark(bytesOf(key), opt),
  addPageNumbers: (key: number, opt: proc.PageNumberOptions) => proc.addPageNumbers(bytesOf(key), opt),
  protect: (key: number, opt: proc.ProtectOptions) => proc.protect(bytesOf(key), opt),
  /** 加密的檔不能用 put（會被拒），直接傳內容進來 */
  encryption: proc.encryption,
  unlock: proc.unlock,
  pdfToDocx: (key: number, title: string) => pdfToDocx(bytesOf(key), title),
  pdfToXlsx: (key: number, opt: ExcelOptions) => pdfToXlsx(bytesOf(key), opt),
  crop: (key: number, opt: box.CropOptions) => box.crop(bytesOf(key), opt),
  detectMargins(key: number, page: number) {
    let doc = opened.get(key);
    if (!doc) { doc = ops.openPdf(bytesOf(key)); opened.set(key, doc); }
    return box.detectMargins(doc, page);
  },
  resize: (key: number, opt: box.ResizeOptions) => box.resize(bytesOf(key), opt),
  inspect: (key: number) => docinfo.inspect(bytesOf(key)),
  clean: (key: number, opt: docinfo.CleanOptions) => docinfo.clean(bytesOf(key), opt),
  /** 損壞的檔可能過不了 put 的檢查，直接傳內容進來 */
  repair: docinfo.repair,
  listFields: (key: number) => forms.listFields(bytesOf(key)),
  fillForm: (key: number, opt: forms.FillOptions) => forms.fill(bytesOf(key), opt),
  compare: (a: number, b: number) => cmp.compare(bytesOf(a), bytesOf(b)),
  markup: (key: number, list: { page: number; quads: cmp.Quad[] }[], color: [number, number, number]) => cmp.markup(bytesOf(key), list, color),
  /** 每頁是否已經有文字 */
  textPages(key: number) {
    let doc = opened.get(key);
    if (!doc) { doc = ops.openPdf(bytesOf(key)); opened.set(key, doc); }
    return Array.from({ length: doc.countPages() }, (_, i) => ocr.pageHasText(doc!, i));
  },
  ocrApply: (key: number, layers: ocr.OcrLayer[]) => ocr.applyLayers(bytesOf(key), layers),
  /** 一頁畫成 RGB 像素（精準模式 OCR 用，不必先壓成 PNG 再解開） */
  renderPixels(key: number, page: number, dpi: number) {
    let doc = opened.get(key);
    if (!doc) { doc = ops.openPdf(bytesOf(key)); opened.set(key, doc); }
    const s = dpi / 72;
    const pix = doc.loadPage(page).toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false);
    try { return { data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight() }; } finally { pix.destroy(); }
  },
  /** 數位憑證簽章：先讀憑證（名字、有效期，畫簽章外觀用），再簽 */
  certInfo: async (p12: Uint8Array, password: string) => (await digisign()).readP12(p12, password).info,
  digitalSign: async (key: number, opt: digi.SignOptions) => (await digisign()).signPdf(bytesOf(key), opt),
  renderImages(key: number, pages: number[], opt: ops.RenderOptions) {
    let doc = opened.get(key);
    if (!doc) { doc = ops.openPdf(bytesOf(key)); opened.set(key, doc); }
    return ops.renderImages(doc, pages, opt);
  },
};

/**
 * 會回報進度的方法：先拿到「這一次呼叫自己的」進度回報，再回傳真正的方法。
 * 以前進度回報是整個 Worker 共用一個變數，每來一個呼叫就換掉：非同步的呼叫同時進行時，
 * 前一個呼叫的進度會報到後一個呼叫的編號（程式碼審查 P1）。
 */
type Report = (p: number) => void;
const reporting = {
  /** 壓縮直接傳內容進來，邊做邊回報進度 */
  compressBytes: (report: Report) => (bytes: Uint8Array, level: proc.CompressLevel) => proc.compress(bytes, level, report),
};
export type OpsMethods = typeof methods & { [K in keyof typeof reporting]: ReturnType<(typeof reporting)[K]> };

/** 這一次呼叫要執行的函式（會回報進度的方法，進度帶著這一次的編號） */
export function methodFor(method: keyof OpsMethods, report: Report): (...a: unknown[]) => unknown {
  if (method in reporting) return reporting[method as keyof typeof reporting](report) as (...a: unknown[]) => unknown;
  return methods[method as keyof typeof methods] as (...a: unknown[]) => unknown;
}

/** 收集結果裡的 TypedArray 緩衝區，用「轉移」傳回主執行緒（不複製） */
function transferables(v: unknown, out: Transferable[] = [], depth = 0): Transferable[] {
  if (depth > 3 || v === null || typeof v !== "object") return out;
  if (ArrayBuffer.isView(v)) { if (!out.includes(v.buffer as ArrayBuffer)) out.push(v.buffer as ArrayBuffer); return out; }
  for (const x of Array.isArray(v) ? v : Object.values(v)) transferables(x, out, depth + 1);
  return out;
}

self.onmessage = async (ev: MessageEvent<{ id: number; method: keyof OpsMethods; args: unknown[] }>) => {
  const { id, method, args } = ev.data;
  try {
    // 方法可以是非同步的（例如要先載入數位簽章的函式庫）
    const result = await methodFor(method, (p: number) => self.postMessage({ id, progress: p }))(...args);
    self.postMessage({ id, ok: true, result }, { transfer: transferables(result) });
  } catch (err) {
    const signCode = (err as { name?: string; code?: string })?.name === "SignError" ? (err as { code: string }).code : null;
    const code = err instanceof ops.OpsError ? err.code : signCode ?? (isOutOfMemory(err) ? "out-of-memory" : "internal");
    const message = err instanceof Error ? err.message : String(err);
    const detail = err instanceof ops.OpsError ? err.detail : {};
    self.postMessage({ id, ok: false, code, message, detail });
  }
};
self.postMessage({ ready: true });
