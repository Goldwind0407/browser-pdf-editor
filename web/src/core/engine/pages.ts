/** 引擎方法：編輯器裡的頁面管理（旋轉、刪除、插入空白頁、搬移） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { EngineError, type PageOp } from "./types";

// ---------------- 頁面管理 ----------------
/** 旋轉、刪除、插入空白頁、搬移：記進修改清單後重開原始檔重放（頁碼會變，journal 不適用） */
export function pageOp(this: PdfEditorEngine, op: PageOp) {
  const n = this.pageCount;
  if (op.type === "delete" && n <= 1) throw new EngineError("no-pages", "至少要保留一頁");
  const ok = (i: number, max: number) => Number.isInteger(i) && i >= 0 && i < max;
  if ((op.type === "rotate" || op.type === "delete") && !ok(op.page, n)) throw new EngineError("no-pages", "頁碼超出範圍");
  if (op.type === "insert" && !ok(op.at, n + 1)) throw new EngineError("no-pages", "頁碼超出範圍");
  if (op.type === "move" && (!ok(op.from, n) || !ok(op.to, n))) throw new EngineError("no-pages", "頁碼超出範圍");
  this.log = this.log.slice(0, this.pos);
  this.log.push({ kind: "page", op: structuredClone(op) });
  this.rebuild(this.log.length);
  this.dirty = true;
}

export function applyPageOp(this: PdfEditorEngine, op: PageOp) {
  const doc = this.requireDoc();
  const n = doc.countPages();
  // journal 開著時，每個改動都要包在一個 operation 裡
  doc.beginOperation("page");
  try {
  if (op.type === "rotate") {
    const page = doc.loadPage(op.page) as mupdf.PDFPage;
    const cur = page.getObject().getInheritable("Rotate");
    const r = cur.isNumber() ? cur.asNumber() : 0;
    page.getObject().put("Rotate", (((r + op.deg) % 360) + 360) % 360);
  } else if (op.type === "delete") {
    doc.deletePage(op.page);
  } else if (op.type === "insert") {
    // 空白頁的大小同旁邊那一頁（前一頁；插在最前面時用第一頁）
    const ref = doc.loadPage(Math.max(0, Math.min(n - 1, op.at - 1))) as mupdf.PDFPage;
    const box = ref.getObject().getInheritable("MediaBox");
    const r: [number, number, number, number] = box.isArray() ? [0, 1, 2, 3].map(k => box.get(k).asNumber()) as [number, number, number, number] : [0, 0, 595, 842];
    doc.insertPage(op.at, doc.addPage(r, 0, doc.newDictionary(), ""));
  } else {
    const order = Array.from({ length: n }, (_, i) => i);
    const [m] = order.splice(op.from, 1);
    order.splice(op.to, 0, m);
    doc.rearrangePages(order);
  }
  doc.endOperation();
  } catch (err) { doc.abandonOperation(); throw err; }
  this.invalidate();
}

/** 修改清單第 from 筆之後的頁面管理，對某一頁的頁碼造成的變化（被刪除回傳 -1） */
export function mapPage(this: PdfEditorEngine, page: number, from: number, to: number): number {
  let p = page;
  for (const e of this.log.slice(from, to)) {
    if (e.kind !== "page" || p < 0) continue;
    const op = e.op;
    if (op.type === "delete") p = p === op.page ? -1 : p > op.page ? p - 1 : p;
    else if (op.type === "insert") p = p >= op.at ? p + 1 : p;
    else if (op.type === "move") {
      if (p === op.from) p = op.to;
      else if (op.from < op.to && p > op.from && p <= op.to) p--;
      else if (op.from > op.to && p >= op.to && p < op.from) p++;
    }
  }
  return p;
}
