/**
 * 文件資訊工具：讀取與修改標題、作者等資訊；移除隱藏資訊（XMP、附件、JavaScript、應用程式私有資料、縮圖）；
 * 修復損壞的 PDF。與介面無關，可在 Worker 或 Node 測試中執行。
 */
import { fillMissingPages, pagesWithLostContent } from "./pdf-fix";
import * as mupdf from "mupdf";
import { OpsError, openPdf } from "./ops";

export const INFO_KEYS = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer"] as const;
export type InfoKey = typeof INFO_KEYS[number];
export type InfoFields = Record<InfoKey, string>;

export interface DocReport {
  info: InfoFields;
  created: string;
  modified: string;
  /** 文件裡找得到的隱藏資訊 */
  hidden: { xmp: boolean; attachments: number; scripts: boolean; privateData: boolean; thumbnails: boolean; comments: number };
}

/** PDF 日期字串（D:20240102030405+08'00'）→ ISO；看不懂就原樣回傳 */
function pdfDate(s: string): string {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(s);
  if (!m) return s;
  const [, y, mo = "01", d = "01", h = "00", mi = "00", se = "00"] = m;
  return `${y}-${mo}-${d} ${h}:${mi}:${se}`;
}

/** 對空物件呼叫 resolve() 會出錯，先檢查 */
const res = (o: mupdf.PDFObject) => (o.isNull() ? o : o.resolve());

/** 名稱樹（Names 字典裡的 EmbeddedFiles、JavaScript）有幾個項目 */
function countNameTree(node: mupdf.PDFObject, depth = 0): number {
  if (node.isNull() || depth > 20) return 0;
  node = node.resolve();
  let n = 0;
  const names = node.get("Names");
  if (names.isArray()) n += Math.floor(names.length / 2);
  const kids = node.get("Kids");
  if (kids.isArray()) for (let i = 0; i < kids.length; i++) n += countNameTree(kids.get(i), depth + 1);
  return n;
}

const hasJsAction = (a: mupdf.PDFObject) => {
  if (a.isNull()) return false;
  a = a.resolve();
  if (a.isArray()) { for (let i = 0; i < a.length; i++) if (hasJsAction(a.get(i))) return true; return false; }
  return a.isDictionary() && a.get("S").asName?.() === "JavaScript";
};

/** 讀取文件資訊與隱藏資訊概況 */
export function inspect(bytes: Uint8Array): DocReport {
  const doc = openPdf(bytes);
  try {
    const info = {} as InfoFields;
    for (const k of INFO_KEYS) info[k] = doc.getMetaData(`info:${k}`) ?? "";
    const root = doc.getTrailer().get("Root").resolve();
    const names = res(root.get("Names"));
    let thumbnails = false, privateData = !root.get("PieceInfo").isNull(), comments = 0;
    for (let i = 0; i < doc.countPages(); i++) {
      const po = doc.findPage(i);
      if (!po.get("Thumb").isNull()) thumbnails = true;
      if (!po.get("PieceInfo").isNull()) privateData = true;
      const annots = po.get("Annots");
      if (annots.isArray()) for (let k = 0; k < annots.length; k++) {
        const st = annots.get(k).resolve().get("Subtype").asName?.();
        if (st && !["Link", "Widget", "Popup"].includes(st)) comments++;
      }
    }
    return {
      info,
      created: pdfDate(doc.getMetaData("info:CreationDate") ?? ""),
      modified: pdfDate(doc.getMetaData("info:ModDate") ?? ""),
      hidden: {
        xmp: !root.get("Metadata").isNull(),
        attachments: names.isNull() ? 0 : countNameTree(names.get("EmbeddedFiles")),
        scripts: (!names.isNull() && countNameTree(names.get("JavaScript")) > 0) || hasJsAction(root.get("OpenAction")) || !root.get("AA").isNull(),
        privateData, thumbnails, comments,
      },
    };
  } finally { doc.destroy(); }
}

export interface CleanOptions {
  /** 要寫入的文件資訊（空字串＝刪除該欄位）；不給就不改 */
  info?: Partial<InfoFields>;
  /** 移除所有文件資訊、XMP、日期 */
  removeMetadata?: boolean;
  removeAttachments?: boolean;
  removeScripts?: boolean;
  /** 應用程式私有資料（PieceInfo）、頁面縮圖 */
  removePrivate?: boolean;
  /** 註解（螢光筆、便利貼、畫筆…；連結與表單欄位保留） */
  removeComments?: boolean;
}

/**
 * 修改文件資訊、移除隱藏資訊。存檔時整份重寫（不是增量更新），
 * 舊版本的內容與已刪除的物件不會留在檔案裡。
 */
export function clean(bytes: Uint8Array, opt: CleanOptions): Uint8Array {
  const doc = openPdf(bytes);
  try {
    const trailer = doc.getTrailer();
    const root = trailer.get("Root").resolve();
    if (opt.removeMetadata) {
      trailer.delete("Info");
      root.delete("Metadata");
      for (let i = 0; i < doc.countPages(); i++) doc.findPage(i).delete("Metadata");
    } else if (opt.info) {
      for (const k of INFO_KEYS) {
        const v = opt.info[k];
        if (v === undefined) continue;
        doc.setMetaData(`info:${k}`, v.trim());
      }
      // XMP 裡的舊標題、作者會和新的不一致：拿掉（閱讀器會改用文件資訊）
      root.delete("Metadata");
    }
    const names = root.get("Names");
    if (opt.removeAttachments) {
      if (!names.isNull()) names.resolve().delete("EmbeddedFiles");
      root.delete("AF");
      for (let i = 0; i < doc.countPages(); i++) removeAnnots(doc, doc.findPage(i), st => st === "FileAttachment");
    }
    if (opt.removeScripts) {
      if (!names.isNull()) names.resolve().delete("JavaScript");
      if (hasJsAction(root.get("OpenAction"))) root.delete("OpenAction");
      root.delete("AA");
      for (let i = 0; i < doc.countPages(); i++) {
        const po = doc.findPage(i);
        po.delete("AA");
        const annots = po.get("Annots");
        if (annots.isArray()) for (let k = 0; k < annots.length; k++) {
          const a = annots.get(k).resolve();
          if (hasJsAction(a.get("A"))) a.delete("A");
          a.delete("AA");
        }
      }
    }
    if (opt.removePrivate) {
      root.delete("PieceInfo");
      for (let i = 0; i < doc.countPages(); i++) { const po = doc.findPage(i); po.delete("PieceInfo"); po.delete("Thumb"); }
    }
    if (opt.removeComments) {
      for (let i = 0; i < doc.countPages(); i++) removeAnnots(doc, doc.findPage(i), st => !["Link", "Widget"].includes(st));
    }
    const buf = doc.saveToBuffer("garbage=4,compress=yes");
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}

function removeAnnots(doc: mupdf.PDFDocument, po: mupdf.PDFObject, drop: (subtype: string) => boolean) {
  const annots = po.get("Annots");
  if (!annots.isArray()) return;
  const keep: mupdf.PDFObject[] = [];
  for (let k = 0; k < annots.length; k++) {
    const ref = annots.get(k);
    const st = ref.resolve().get("Subtype").asName?.() ?? "";
    // 跟著被刪的註解一起出現的彈出視窗（Popup）也刪掉
    if (drop(st)) continue;
    if (st === "Popup") { const parent = res(ref.resolve().get("Parent")).get("Subtype").asName?.() ?? ""; if (drop(parent)) continue; }
    keep.push(ref);
  }
  if (keep.length === annots.length) return;
  if (!keep.length) { po.delete("Annots"); return; }
  const arr = doc.newArray();
  for (const r of keep) arr.push(r);
  po.put("Annots", arr);
}

export interface RepairResult { bytes: Uint8Array; repaired: boolean; pages: number; badPages: number[]; /** 內容已經不在檔案裡、只能留白的頁 */ lost: number[] }

/**
 * 修復：MuPDF 開檔時會自動重建損壞的交互參照表（xref），再整份重寫。
 * 畫不出來的頁面記錄下來（仍保留，讓使用者知道哪幾頁有問題）。
 */
export function repair(bytes: Uint8Array, name = ""): RepairResult {
  let d: mupdf.Document;
  try { d = mupdf.Document.openDocument(bytes, "application/pdf"); }
  catch { throw new OpsError("not-pdf", "無法修復這個檔案", { name }); }
  const doc = d.asPDF();
  if (!doc) { d.destroy(); throw new OpsError("not-pdf", "這不是 PDF 檔", { name }); }
  try {
    if (doc.needsPassword()) throw new OpsError("encrypted", "這份 PDF 有密碼保護", { name });
    let pages: number;
    try { pages = doc.countPages(); } catch { throw new OpsError("not-pdf", "找不到任何頁面", { name }); }
    if (!pages) throw new OpsError("no-pages", "這份 PDF 沒有任何頁面", { name });
    // 先記下內容不見的頁（整頁不見的會被補成空白頁，之後就看不出來了）
    const lost = pagesWithLostContent(doc);
    fillMissingPages(doc);
    const badPages: number[] = [];
    for (let i = 0; i < pages; i++) {
      try { const p = doc.loadPage(i); p.toDisplayList(false).destroy(); }
      catch { badPages.push(i); }
    }
    const repaired = doc.wasRepaired();
    const buf = doc.saveToBuffer("garbage=4,compress=yes,clean=yes");
    try { return { bytes: buf.asUint8Array().slice(), repaired, pages, badPages: badPages.filter(p => !lost.includes(p)), lost }; } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}
