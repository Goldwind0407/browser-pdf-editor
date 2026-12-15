/**
 * 頁面層級的 PDF 工具（合併、分割、整理／旋轉／刪除頁面）。與介面無關，可在 Worker 或 Node 測試中執行。
 * 原則：每個操作都在「新開的副本」上做（用選項存檔會改到文件本身），
 * 盡量在原文件上重新排列頁面而不是把頁面複製到新文件，書籤、連結、表單才會保留。
 */
import * as mupdf from "mupdf";
import { addImage } from "./pdf-image";
import { isOutOfMemory } from "./mupdf-patch";
import { fillMissingPages } from "./pdf-fix";
export { jpegOrientation } from "./exif";

export class OpsError extends Error {
  code: "not-pdf" | "encrypted" | "no-pages" | "bad-range" | "need-files" | "not-image" | "bad-password" | "not-encrypted" | "bad-input" | "out-of-memory";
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
  catch (e) {
    if (isOutOfMemory(e)) throw new OpsError("out-of-memory", "記憶體不夠，處理不了這個檔案", { name });
    throw new OpsError("not-pdf", "這不是有效的 PDF 檔", { name });
  }
  const pdf = d.asPDF();
  if (!pdf) throw new OpsError("not-pdf", "這不是 PDF 檔", { name });
  if (pdf.needsPassword()) throw new OpsError("encrypted", "這份 PDF 有密碼保護", { name });
  if (pdf.countPages() === 0) throw new OpsError("no-pages", "這份 PDF 沒有任何頁面", { name });
  // 被截斷的檔：缺的頁補成同尺寸的空白頁，不然讀頁、存檔都會丟出「not a dict」這類原始錯誤
  fillMissingPages(pdf);
  return pdf;
}

/** 輸出：清理沒用到的物件並壓縮，用完立刻釋放 WASM 記憶體 */
export function finish(doc: mupdf.PDFDocument): Uint8Array {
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

export function rotationOf(page: mupdf.PDFPage): number {
  const r = page.getObject().getInheritable("Rotate");
  return r.isNull() ? 0 : ((r.asNumber() % 360) + 360) % 360;
}

export interface Thumb { page: number; width: number; height: number; data: Uint8ClampedArray }

/** 在已開啟的文件上畫縮圖（RGBA），寬度不超過 maxWidth 像素 */
export interface ThumbOptions {
  /** 畫表單欄位（預設是）；填寫表單時不畫，由網頁上的輸入框取代 */
  widgets?: boolean;
  /** 最大放大倍率（預設 1：縮圖不放大） */
  maxScale?: number;
}
export function renderThumbs(doc: mupdf.PDFDocument, maxWidth: number, pages?: number[], opt: ThumbOptions = {}): Thumb[] {
  const list = pages ?? Array.from({ length: doc.countPages() }, (_, i) => i);
  return list.map(i => {
    const page = doc.loadPage(i);
    const b = page.getBounds();
    const scale = Math.min(opt.maxScale ?? 1, maxWidth / Math.max(1, b[2] - b[0]));
    let pix: mupdf.Pixmap;
    if (opt.widgets === false) {
      // 頁面內容＋一般註解，不畫表單欄位
      const w = Math.max(1, Math.round((b[2] - b[0]) * scale)), h = Math.max(1, Math.round((b[3] - b[1]) * scale));
      pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], true);
      pix.clear(255); // 白底不透明（縮圖資料是 RGBA）
      const ctm = mupdf.Matrix.concat(mupdf.Matrix.translate(-b[0], -b[1]), mupdf.Matrix.scale(scale, scale));
      const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
      try { page.runPageContents(dev, ctm); page.runPageAnnots(dev, ctm); dev.close(); } finally { dev.destroy(); }
    } else {
      pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, true);
    }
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

// ---------- 圖片 ↔ PDF ----------
export interface ImageInput { bytes: Uint8Array; name: string; orientation?: number }
export interface ImagesToPdfOptions {
  /** fit：頁面＝圖片大小；a4／letter：固定紙張、圖片等比縮放置中 */
  pageSize: "fit" | "a4" | "letter";
  orientation: "auto" | "portrait" | "landscape";
  /** 邊界（pt） */
  margin: number;
}
const PAPER = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/** EXIF 方向：原圖座標 (s,t)（t 向下，0–1）→ 顯示座標 (dx,dy) */
const ORIENT: Record<number, (s: number, t: number) => [number, number]> = {
  1: (s, t) => [s, t], 2: (s, t) => [1 - s, t], 3: (s, t) => [1 - s, 1 - t], 4: (s, t) => [s, 1 - t],
  5: (s, t) => [t, s], 6: (s, t) => [1 - t, s], 7: (s, t) => [1 - t, 1 - s], 8: (s, t) => [t, 1 - s],
};

/** 圖片轉 PDF：每張圖一頁，JPEG 原封不動放進去（不重新壓縮、不失真） */
export function imagesToPdf(images: ImageInput[], opt: ImagesToPdfOptions): Uint8Array {
  if (!images.length) throw new OpsError("need-files", "沒有圖片");
  const doc = new mupdf.PDFDocument();
  try {
    images.forEach((img, k) => {
      let image: mupdf.Image;
      try { image = new mupdf.Image(img.bytes); }
      catch { throw new OpsError("not-image", "無法讀取這張圖片", { name: img.name, index: k }); }
      try {
        const o = img.orientation && ORIENT[img.orientation] ? img.orientation : 1;
        const swap = o >= 5;
        const res = image.getXResolution();
        const dpi = res >= 50 && res <= 1200 ? res : 96;
        let w = image.getWidth() * 72 / dpi, h = image.getHeight() * 72 / dpi;
        if (swap) [w, h] = [h, w];
        // 「依圖片大小」：照片和掃描圖常標成 72 dpi，照算會變成幾十公分寬的頁面；長邊超過 A4 時縮成 A4 長邊
        //（圖片本身不重新壓縮，解析度不變，只是頁面變成合理的紙張大小）
        if (opt.pageSize === "fit" && Math.max(w, h) > PAPER.a4[1]) { const k = PAPER.a4[1] / Math.max(w, h); w *= k; h *= k; }
        let pw: number, ph: number;
        if (opt.pageSize === "fit") { pw = w + 2 * opt.margin; ph = h + 2 * opt.margin; }
        else {
          const [a, b] = PAPER[opt.pageSize];
          const landscape = opt.orientation === "landscape" || (opt.orientation === "auto" && w > h);
          [pw, ph] = landscape ? [b, a] : [a, b];
        }
        if (opt.pageSize !== "fit") {
          const scale = Math.min((pw - 2 * opt.margin) / w, (ph - 2 * opt.margin) / h);
          w *= scale; h *= scale;
        }
        const x = (pw - w) / 2, y = (ph - h) / 2;
        // 原圖單位方塊 (u,v)（v 向上）→ 頁面座標
        const map = (u: number, v: number) => { const [dx, dy] = ORIENT[o](u, 1 - v); return [x + dx * w, y + (1 - dy) * h]; };
        const [e, f] = map(0, 0), [ua, ub] = map(1, 0), [vc, vd] = map(0, 1);
        const n = (z: number) => +z.toFixed(4);
        const res2 = doc.newDictionary();
        const xo = doc.newDictionary();
        xo.put("Im0", addImage(doc, image));
        res2.put("XObject", xo);
        const content = `q ${n(ua - e)} ${n(ub - f)} ${n(vc - e)} ${n(vd - f)} ${n(e)} ${n(f)} cm /Im0 Do Q`;
        doc.insertPage(-1, doc.addPage([0, 0, n(pw), n(ph)], 0, res2, content));
      } finally { image.destroy(); }
    });
  } catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}

export interface RenderOptions { format: "jpg" | "png"; dpi: number; quality?: number }

/** PDF 頁面轉圖片（JPG 或 PNG），透明處填白 */
export function renderImages(doc: mupdf.PDFDocument, pages: number[], opt: RenderOptions): { page: number; bytes: Uint8Array }[] {
  return pages.map(i => {
    const page = doc.loadPage(i);
    const s = opt.dpi / 72;
    const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false);
    try {
      pix.setResolution(opt.dpi, opt.dpi);
      const out = opt.format === "png" ? pix.asPNG() : pix.asJPEG(opt.quality ?? 90);
      return { page: i, bytes: out.slice() };
    } finally { pix.destroy(); }
  });
}
