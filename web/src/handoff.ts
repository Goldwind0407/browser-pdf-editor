/**
 * 在工具之間傳遞檔案（首頁拖放 → 工具、處理完「接著處理」→ 下一個工具），不必重新選檔。
 * 檔案只暫存在這台裝置的瀏覽器儲存空間（IndexedDB），下一頁讀取後立刻刪除；不會傳到任何伺服器。
 * 瀏覽器不允許（例如部分私密模式）時就退回一般流程：照常開啟工具頁、請使用者自己選檔。
 */
const DB = "samefontpdf", STORE = "handoff", KEY = "pending";
/** 放太久的不用（例如使用者按了之後沒等頁面開好就關掉） */
const TTL = 10 * 60 * 1000;
export const HANDOFF_PARAM = "handoff";

/** 存原始位元組（ArrayBuffer）而不是 File／Blob：部分瀏覽器（WebKit、Firefox 私密環境）不能把 Blob 存進 IndexedDB */
interface Stored { at: number; files: { name: string; type: string; data: ArrayBuffer }[] }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = t.onabort = () => { db.close(); reject(t.error); };
  }));
}

/** 存起來給下一頁用；成功回傳 true */
export async function putHandoff(files: File[]): Promise<boolean> {
  try {
    const value: Stored = { at: Date.now(), files: await Promise.all(files.map(async f => ({ name: f.name, type: f.type, data: await f.arrayBuffer() }))) };
    await tx("readwrite", s => s.put(value, KEY));
    return true;
  } catch { return false; }
}

/** 取出並刪除（只能取一次）；沒有或過期回傳 null */
export async function takeHandoff(): Promise<File[] | null> {
  try {
    const v = await tx<Stored | undefined>("readonly", s => s.get(KEY));
    await tx("readwrite", s => s.delete(KEY));
    if (!v || Date.now() - v.at > TTL || !v.files.length) return null;
    return v.files.map(f => new File([f.data], f.name, { type: f.type }));
  } catch { return null; }
}

/**
 * 清掉放太久的暫存（每一頁載入時，見 shell.ts）：按了「接著處理」之後瀏覽器當掉、分頁被關掉，檔案會留在這台裝置的
 * 儲存空間，以前要等下一次從「帶檔案過來」的連結開啟才會刪（程式碼審查 P2）。
 * 沒暫存過（資料庫不存在）就什麼都不做，不會為了檢查而建立資料庫；只刪過期的，剛放的（別的分頁正要帶過去的）不動。
 */
export async function sweepStaleHandoff(now = Date.now()): Promise<void> {
  try {
    if (!indexedDB.databases || !(await indexedDB.databases()).some(d => d.name === DB)) return;
    const db = await open();
    await new Promise<void>(resolve => {
      const t = db.transaction(STORE, "readwrite");
      const s = t.objectStore(STORE);
      const g = s.get(KEY);
      // 讀和刪在同一個交易裡：中間不會有別的分頁剛放進來的檔案被刪掉
      g.onsuccess = () => { const v = g.result as Stored | undefined; if (v && now - v.at > TTL) s.delete(KEY); };
      t.oncomplete = t.onerror = t.onabort = () => { db.close(); resolve(); };
    });
  } catch { /* 瀏覽器不允許時略過 */ }
}

/** 這一頁是不是從「帶檔案過來」的連結開啟的；是的話把網址上的標記拿掉（重新整理不會再取一次） */
export function arrivedWithHandoff(): boolean {
  const u = new URL(location.href);
  if (!u.searchParams.has(HANDOFF_PARAM)) return false;
  u.searchParams.delete(HANDOFF_PARAM);
  history.replaceState(null, "", u.pathname + u.search + u.hash);
  return true;
}

/**
 * 切換語言時要帶過去的檔案（編輯器：目前編輯中的 PDF，含修改）。
 * 工具頁登記一個函式：沒有開啟的檔案回傳 null（照常換頁），有的話回傳要帶過去的檔案。
 */
let carry: (() => Promise<File[]> | null) | null = null;
export function carryOnLanguageSwitch(fn: () => Promise<File[]> | null) { carry = fn; }
export function languageCarry(): Promise<File[]> | null { return carry ? carry() : null; }

/** 帶著檔案前往另一個工具頁；無法暫存時照常開啟該頁 */
export async function goWithFiles(href: string, files: File[]) {
  const ok = files.length ? await putHandoff(files) : false;
  const u = new URL(href, location.href);
  if (ok) u.searchParams.set(HANDOFF_PARAM, "1");
  location.href = u.pathname + u.search + u.hash;
}
