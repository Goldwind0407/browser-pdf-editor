/**
 * 頁面層級的 PDF 工具（合併、分割、整理／旋轉／刪除頁面）。與介面無關，可在 Worker 或 Node 測試中執行。
 * 原則：每個操作都在「新開的副本」上做（用選項存檔會改到文件本身），
 * 盡量在原文件上重新排列頁面而不是把頁面複製到新文件，書籤、連結、表單才會保留。
 */
import * as mupdf from "mupdf";

export class OpsError extends Error {
  code: "not-pdf" | "encrypted" | "no-pages" | "bad-range" | "need-files";
  detail: Record<string, string | number>;
  constructor(code: OpsError["code"], message: string, detail: Record<string, string | number> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

/** 開檔並檢查：不是 PDF、有密碼、沒頁面都丟錯 */
export function openPdf(bytes: Uint8Array, name = ""): mupdf.PDFDocument {
  let d: mupdf.Document;
  try { d = mupdf.Document.openDocument(bytes, "application/pdf"); }
  catch { throw new OpsError("not-pdf", "這不是有效的 PDF 檔", { name }); }
  const pdf = d.asPDF();
  if (!pdf) throw new OpsError("not-pdf", "這不是 PDF 檔", { name });
  if (pdf.needsPassword()) throw new OpsError("encrypted", "這份 PDF 有密碼保護", { name });
  if (pdf.countPages() === 0) throw new OpsError("no-pages", "這份 PDF 沒有任何頁面", { name });
  return pdf;
}

/** 輸出：清理沒用到的物件並壓縮，用完立刻釋放 WASM 記憶體 */
function finish(doc: mupdf.PDFDocument): Uint8Array {
  const buf = doc.saveToBuffer("garbage=4,compress=yes");
  try { return buf.asUint8Array().slice(); } finally { buf.destroy(); doc.destroy(); }
}

export interface PdfInfo { pages: number; sizes: { width: number; height: number; rotate: number }[] }

export function info(bytes: Uint8Array, name = ""): PdfInfo {
  const doc = openPdf(bytes, name);
  try {
    const sizes = [];
    for (let i = 0; i < doc.countPages(); i++) {
      const p = doc.loadPage(i);
      const b = p.getBounds();
      sizes.push({ width: b[2] - b[0], height: b[3] - b[1], rotate: rotationOf(p as mupdf.PDFPage) });
    }
    return { pages: sizes.length, sizes };
  } finally { doc.destroy(); }
}

function rotationOf(page: mupdf.PDFPage): number {
  const r = page.getObject().getInheritable("Rotate");
  return r.isNull() ? 0 : ((r.asNumber() % 360) + 360) % 360;
}

export interface Thumb { page: number; width: number; height: number; data: Uint8ClampedArray }

/** 在已開啟的文件上畫縮圖（RGBA），寬度不超過 maxWidth 像素 */
export function renderThumbs(doc: mupdf.PDFDocument, maxWidth: number, pages?: number[]): Thumb[] {
  const list = pages ?? Array.from({ length: doc.countPages() }, (_, i) => i);
  return list.map(i => {
    const page = doc.loadPage(i);
    const b = page.getBounds();
    const scale = Math.min(1, maxWidth / Math.max(1, b[2] - b[0]));
    const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, true);
    try { return { page: i, width: pix.getWidth(), height: pix.getHeight(), data: new Uint8ClampedArray(pix.getPixels()) }; }
    finally { pix.destroy(); }
  });
}

/** 頁面縮圖（開檔、畫完就關） */
export function thumbnails(bytes: Uint8Array, maxWidth: number, pages?: number[]): Thumb[] {
  const doc = openPdf(bytes);
  try { return renderThumbs(doc, maxWidth, pages); } finally { doc.destroy(); }
}

/**
 * 整理頁面：依 order 重新排列（沒列到的頁面刪掉），rotate[k] 是第 k 個輸出頁要再轉幾度（90 的倍數）。
 * 旋轉、刪除頁面、整理頁面三個工具都用這個。
 */
export function organize(bytes: Uint8Array, order: number[], rotate: number[] = []): Uint8Array {
  const doc = openPdf(bytes);
  const n = doc.countPages();
  if (!order.length) { doc.destroy(); throw new OpsError("no-pages", "至少要保留一頁"); }
  if (order.some(i => !Number.isInteger(i) || i < 0 || i >= n)) { doc.destroy(); throw new OpsError("bad-range", "頁碼超出範圍", { pages: n }); }
  try {
    doc.rearrangePages(order);
    rotate.forEach((deg, k) => {
      if (!deg) return;
      const page = doc.loadPage(k) as mupdf.PDFPage;
      page.getObject().put("Rotate", (((rotationOf(page) + deg) % 360) + 360) % 360);
    });
  } catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}

/** 合併：第一個檔案當底（保留它的書籤），其他檔案的頁面依序接在後面 */
export function merge(files: Uint8Array[]): Uint8Array {
  if (files.length < 2) throw new OpsError("need-files", "至少要兩個檔案");
  const base = openPdf(files[0], "1");
  try {
    files.slice(1).forEach((bytes, k) => {
      const src = openPdf(bytes, String(k + 2));
      try {
        const map = base.newGraftMap(); // 同一份來源的頁面共用字型、圖片等資源，不會重複複製
        for (let i = 0; i < src.countPages(); i++) map.graftPage(-1, src, i);
      } finally { src.destroy(); }
    });
  } catch (e) { base.destroy(); throw e; }
  return finish(base);
}

/**
 * 解析頁面範圍文字（從 1 開始）："1-3, 5, 8-" → [[0,1,2],[4],[7..最後]]。
 * 每個逗號分隔的部分是一個輸出檔。
 */
export function parseRanges(text: string, pageCount: number): number[][] {
  const groups: number[][] = [];
  for (const part of text.split(/[,，、;；\s]+/).map(s => s.trim()).filter(Boolean)) {
    const m = /^(\d*)\s*[-–~]\s*(\d*)$/.exec(part) ?? /^(\d+)$/.exec(part);
    if (!m) throw new OpsError("bad-range", `看不懂「${part}」`, { part });
    const a = m[1] ? parseInt(m[1], 10) : 1;
    const b = m.length > 2 ? (m[2] ? parseInt(m[2], 10) : pageCount) : a;
    if (a < 1 || b < 1 || a > pageCount || b > pageCount) throw new OpsError("bad-range", `「${part}」超出 1–${pageCount} 頁`, { part, pages: pageCount });
    const step = a <= b ? 1 : -1;
    const g: number[] = [];
    for (let p = a; step > 0 ? p <= b : p >= b; p += step) g.push(p - 1);
    groups.push(g);
  }
  if (!groups.length) throw new OpsError("bad-range", "請輸入頁面範圍");
  return groups;
}

/** 分割：每個群組各輸出一個檔（在原文件副本上重新排列頁面，書籤與連結能保留的就保留） */
export function split(bytes: Uint8Array, groups: number[][]): Uint8Array[] {
  return groups.map(g => organize(bytes, g));
}

/** 每頁一個檔 */
export function splitEvery(bytes: Uint8Array): Uint8Array[] {
  const n = info(bytes).pages;
  return Array.from({ length: n }, (_, i) => organize(bytes, [i]));
}
