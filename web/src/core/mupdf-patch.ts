/**
 * MuPDF.js 的兩個小修正（engine.ts、ops.ts 載入時套用一次）。
 *
 * 1. PDFObject.Null（缺少的鍵、指到不存在物件的參照都會得到它）沒有所屬文件，
 *    對它再呼叫 get()／getInheritable()／resolve() 會丟 TypeError（讀 null 的 _fromPDFObjectKeep）。
 *    C 版 MuPDF 的 pdf_dict_get(NULL, …) 回傳 NULL；這裡比照辦理，讓損壞檔案（截斷、位元組壞掉）
 *    的鏈式讀取 a.get("X").get("Y") 得到 Null，而不是整個功能打不開。只動 Null 這一個實例。
 *
 * 2. 頁面物件會持有它的文件：只 destroy() 文件、頁面留給垃圾回收時，整份檔案（含原始位元組）
 *    要等 JS 垃圾回收才釋放；WASM 記憶體不會催促垃圾回收，所以大檔反覆開關（縮圖、各種工具）
 *    會一路累積到配置失敗（200 MB 的檔案大約第 10 次）。這裡記住每份文件載入過的頁面（WeakRef，
 *    不妨礙回收），文件 destroy() 時一併釋放還在的頁面。
 */
import * as mupdf from "mupdf";

const N = mupdf.PDFObject.Null;
Object.assign(N, { get: () => N, getInheritable: () => N, resolve: () => N });

type Owned = { destroy(): void; pointer: number };
type Pages = { refs: Set<WeakRef<Owned>>; limit: number };
const pagesOf = new WeakMap<object, Pages>();
const D = mupdf.Document.prototype as unknown as { loadPage(i: number): Owned; destroy(): void };
const loadPage = D.loadPage, destroy = D.destroy;

D.loadPage = function (this: object, i: number) {
  const page = loadPage.call(this, i);
  let p = pagesOf.get(this);
  if (!p) pagesOf.set(this, p = { refs: new Set(), limit: 1024 });
  p.refs.add(new WeakRef(page));
  // 長時間編輯會載入很多次頁面：已回收或已釋放的定期清掉（門檻加倍，平均 O(1)）
  if (p.refs.size >= p.limit) {
    for (const r of p.refs) { const o = r.deref(); if (!o || !o.pointer) p.refs.delete(r); }
    p.limit = Math.max(1024, p.refs.size * 2);
  }
  return page;
};

D.destroy = function (this: object) {
  const p = pagesOf.get(this);
  if (p) { for (const r of p.refs) r.deref()?.destroy(); pagesOf.delete(this); }
  destroy.call(this);
};

/** MuPDF（WASM）配置記憶體失敗：瀏覽器分頁的記憶體不夠，不是檔案的問題 */
export function isOutOfMemory(e: unknown): boolean {
  return /malloc .*failed|out of memory|enlarge memory|allocation failed/i.test(String((e as Error)?.message ?? e));
}
