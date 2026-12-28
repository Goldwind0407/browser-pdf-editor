// 工具頁共用元件：選檔／拖放、頁面縮圖格（拖曳排序、旋轉、刪除）、多檔清單、結果下載（單檔或 ZIP）。
import { zipSync } from "fflate";
import { createOpsClient, EngineCallError } from "../core/client";
import { noWidow } from "../core/nowidow";
import { pageStrings } from "../i18n";
import { arrivedWithHandoff, goWithFiles, takeHandoff } from "../handoff";
import { openingFile } from "../early-view";

export const { locale, tools: t, ui, convert: c, process: pr, more: m } = pageStrings();
export const ops = createOpsClient();

// 檔案上限與編輯器相同：電腦 200 MB，手機 60–100 MB
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const DEVICE_GB = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
export const MAX_MB = IS_MOBILE ? (DEVICE_GB && DEVICE_GB >= 6 ? 100 : 60) : 200;

export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
};
export const mb = (bytes: number) => (bytes / 1048576).toFixed(1);
/**
 * 檔案大小：1 MB 以下用 KB（小檔案不會都顯示成 0.0 MB）；10 KB 以下帶一位小數
 * （壓縮前後「5 KB → 4 KB（−4%）」看起來對不上：實際是 4.8 → 4.6）。小數點照各語言的寫法（法文、德文是逗號）
 */
const oneDecimal = (() => { try { return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }); } catch { return null; } })();
const dec1 = (v: number) => oneDecimal ? oneDecimal.format(v) : v.toFixed(1);
export const fileSize = (bytes: number, precise = false) => {
  const [k, m] = locale === "fr" ? ["Ko", "Mo"] : ["KB", "MB"];
  if (bytes >= 1048576) return `${dec1(bytes / 1048576)} ${m}`;
  const kb = bytes / 1024;
  return kb < 9.95 || precise ? `${dec1(Math.max(0.1, kb))} ${k}` : `${Math.round(kb)} ${k}`;
};
/** 前後兩個大小：顯示成一樣（19 KB → 19 KB，實際少了 4%）時多帶一位小數 */
export const sizePair = (a: number, b: number): [string, string] => {
  const x = fileSize(a), y = fileSize(b);
  return x === y ? [fileSize(a, true), fileSize(b, true)] : [x, y];
};

/** 錯誤 → 目前語言的訊息 */
export function errMessage(err: unknown): string {
  if (err instanceof EngineCallError) {
    const name = String(err.detail?.name ?? "");
    switch (err.code) {
      case "not-pdf": return t.errNotPdf(name);
      case "encrypted": return t.errEncrypted(name);
      // 檔案本身沒有頁面（有檔名）≠ 使用者把頁面都刪了
      case "no-pages": return name ? t.errEmptyPdf(name) : t.errNoPages;
      case "out-of-memory": return t.errOutOfMemory;
      case "need-files": return t.errNeedFiles;
      case "bad-range": return err.detail?.pages ? t.errOutOfRange(String(err.detail.part ?? ""), Number(err.detail.pages)) : t.errBadRange(String(err.detail?.part ?? ""));
      case "not-image": return c.errNotImage(name);
      case "bad-password": return pr.errBadPassword;
      case "not-encrypted": return pr.errNotEncrypted;
      case "bad-input": return err.detail?.field === "password-chars" ? pr.badChars : t.errGeneric(err.message);
    }
  }
  return t.errGeneric((err as Error)?.message ?? String(err));
}

/** 狀態提示（畫面下方） */
export function status(msg: string, kind: "info" | "ok" | "error" = "info", action?: { label: string; run: () => void }) {
  let el = document.getElementById("status");
  if (!el) { el = h("div", { id: "status", class: "status", role: "status", "aria-live": "polite" }); document.body.append(el); }
  el.textContent = noWidow(msg);
  // 例如加密檔：「前往解除密碼」（提示本身不擋點擊，只有按鈕可以按）
  if (action && msg) {
    const b = h("button", { type: "button", class: "btn small status-act" }, action.label);
    b.addEventListener("click", action.run);
    el.append(b);
  }
  // 錯誤會一直顯示到下一個提示：給一個「×」可以自己關掉，不會一直遮住畫面下緣
  if (kind === "error" && msg) {
    const x = h("button", { type: "button", class: "status-close", "aria-label": t.dismiss, title: t.dismiss }, "×");
    x.addEventListener("click", () => el!.classList.remove("show"));
    el.append(x);
  }
  el.className = `status ${kind}${msg ? " show" : ""}`;
  // 「完成」類的提示幾秒後淡出（文字留著給螢幕閱讀器），不一直擋住手機下方的畫面；錯誤和進度會一直顯示
  clearTimeout(statusTimer);
  if (kind === "ok" && msg) { const shown = el; statusTimer = setTimeout(() => shown.classList.remove("show"), 4000); }
}
let statusTimer: ReturnType<typeof setTimeout> | undefined;

export interface Loaded { key: number; name: string; size: number; pages: number; sizes: { width: number; height: number; rotate: number }[] }

/**
 * 有密碼的 PDF：跳出對話框問開啟密碼，解除後回傳沒有密碼的內容；按取消或關掉回傳 null。
 * 只有權限密碼（不用密碼就能開）的檔直接解除，不問。
 */
export async function askUnlock(f: File): Promise<Uint8Array | null> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let needsPassword = true;
  try { needsPassword = (await ops.encryption(bytes, f.name)).needsPassword; } catch { return null; }
  if (!needsPassword) { try { return await ops.unlock(bytes, ""); } catch { return null; } }
  if (typeof HTMLDialogElement !== "function") return null;
  status("");
  return new Promise(resolve => {
    const pw = h("input", { type: "password", class: "field", id: "unlockPw", autocomplete: "current-password" }) as HTMLInputElement;
    const err = h("p", { class: "field-error", id: "unlockPwError", role: "alert" });
    err.hidden = true;
    const ok = h("button", { type: "submit", class: "btn primary", id: "unlockOk" }, pr.runUnlock) as HTMLButtonElement;
    const cancel = h("button", { type: "button", class: "btn", id: "unlockCancel" }, t.cancel);
    const form = h("form", { class: "fb-body" },
      h("h2", { id: "unlockTitle" }, t.lockedTitle(f.name)),
      h("p", { class: "hint small" }, t.lockedNote),
      h("label", { class: "lbl" }, pr.unlockPassword, pw),
      err,
      h("div", { class: "fb-row" }, ok, cancel));
    const dlg = h("dialog", { class: "fb-dialog", id: "unlockDialog", "aria-labelledby": "unlockTitle" }, form) as HTMLDialogElement;
    let done = false;
    const finish = (v: Uint8Array | null) => { if (done) return; done = true; if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      ok.disabled = true;
      try { finish(await ops.unlock(bytes, pw.value)); }
      catch (x) { err.textContent = errMessage(x); err.hidden = false; pw.setAttribute("aria-invalid", "true"); pw.select(); }
      finally { ok.disabled = false; }
    });
    cancel.addEventListener("click", () => finish(null));
    dlg.addEventListener("close", () => finish(null)); // Esc
    document.body.append(dlg);
    dlg.showModal();
    pw.focus();
  });
}

/** 同語言的另一個工具頁網址（/zh-tw/merge-pdf/ → /zh-tw/unlock-pdf/） */
export const toolHref = (slug: string) => new URL(`../${slug}/`, location.href).pathname;
/** 最近一次選的原始檔：結果不是 PDF（Word、Excel、圖片）時，「接著處理」改帶這個檔 */
let lastSource: File | null = null;

/** 讀檔並放進 Worker（超過上限、不是 PDF、有密碼都顯示錯誤並略過） */
export async function loadFiles(files: File[]): Promise<Loaded[]> {
  const out: Loaded[] = [];
  const errors: string[] = [];
  const locked: File[] = [];
  for (const f of files) {
    if (f.size > MAX_MB * 1048576) { errors.push(ui.tooLarge(mb(f.size), MAX_MB)); continue; }
    try {
      status(t.loading);
      const r = await ops.put(new Uint8Array(await f.arrayBuffer()), f.name);
      out.push({ key: r.key, name: f.name, size: f.size, pages: r.pages, sizes: r.sizes });
    } catch (err) {
      // 有密碼的檔：在這一頁問密碼、解除後照常讀進來（不用跳到解除密碼工具，合併清單等已選的檔不會不見）
      if (err instanceof EngineCallError && err.code === "encrypted" && !/\/unlock-pdf\/$/.test(location.pathname)) {
        const open = await askUnlock(f);
        if (open) {
          try {
            const r = await ops.put(open, f.name);
            out.push({ key: r.key, name: f.name, size: f.size, pages: r.pages, sizes: r.sizes });
            continue;
          } catch (e2) { errors.push(errMessage(e2)); continue; }
        }
      }
      errors.push(errMessage(err));
      if (err instanceof EngineCallError && err.code === "encrypted") locked.push(f);
    }
  }
  // 讀不了的檔最後一起說（原本下一個檔的「讀取中…」會把錯誤蓋掉，看起來一閃就沒了）；
  // 有密碼的檔附「前往解除密碼」，點了把那個檔帶到解除密碼工具
  if (errors.length) status(errors.join(" "), "error", locked.length && !/\/unlock-pdf\/$/.test(location.pathname)
    ? { label: t.goUnlock, run: () => goWithFiles(toolHref("unlock-pdf"), locked.slice(0, 1)) } : undefined);
  else if (out.length) status("");
  if (out.length) lastSource = files.find(f => f.name === out[0].name) ?? lastSource;
  return out;
}

/**
 * 從首頁或上一個工具帶過來的檔案：頁面上第一個選檔區自動收下（多檔的區全部收、單檔的區收一個，
 * 剩下的給下一個選檔區，例如「比較 PDF」的原始版、新版本）。
 */
let handoffQueue: Promise<File[]> | null = arrivedWithHandoff() ? takeHandoff().then(f => {
  // 帶不過來（瀏覽器不讓暫存、等太久過期）：說一聲，不要只留一個空的選檔區
  if (!f?.length) setTimeout(() => status(t.handoffLost, "error"), 0);
  return f ?? [];
}) : null;
function claimHandoff(multiple: boolean): Promise<File[]> | null {
  if (!handoffQueue) return null;
  const q = handoffQueue;
  return q.then(files => {
    const take = multiple ? files.splice(0) : files.splice(0, 1);
    if (!files.length) handoffQueue = null;
    return take;
  });
}

/** 選檔區（按鈕＋拖放）；onFiles 拿到使用者選的檔案 */
export function dropZone(opts: { multiple: boolean; accept?: string; label?: string; title?: string; note?: string; onFiles: (files: File[]) => unknown }): HTMLElement {
  const input = h("input", { type: "file", accept: opts.accept ?? "application/pdf,.pdf", class: "file-in" }) as HTMLInputElement;
  input.multiple = opts.multiple;
  input.id = "file";
  const zone = h("section", { class: "drop" },
    h("label", { class: "btn primary big" }, opts.label ?? (opts.multiple ? t.chooseFiles : t.chooseFile), input),
    h("p", { class: "drop-title after" }, opts.title ?? (opts.multiple ? t.dropFiles : t.dropFile)),
    h("p", { class: "drop-note" }, ui.dropNote(MAX_MB), ...(opts.note ? [h("br"), opts.note] : [])));
  // 開得慢就先把版面換好（早一點動，不要等開好了才跳）；onFiles 結束（工作區已經放上去，或開不了）就收掉
  const take = (files: File[], now = false) => { const done = openingFile(now); void (async () => opts.onFiles(files))().finally(done); };
  input.addEventListener("change", () => { if (input.files?.length) take([...input.files]); input.value = ""; });
  zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) take(opts.multiple ? files : files.slice(0, 1));
  });
  claimHandoff(opts.multiple)?.then(files => { if (files.length) take(files, true); });
  return zone;
}

/**
 * 欄位旁的錯誤（例如頁面範圍）：一直顯示到使用者改了欄位，不用畫面下方會被蓋掉的提示。
 * msg 空字串＝清掉
 */
export function fieldError(input: HTMLInputElement, msg: string) {
  const id = `${input.id}Error`;
  let el = document.getElementById(id);
  if (!el && msg) {
    el = h("p", { class: "field-error", id, role: "alert" });
    (input.closest("label") ?? input).after(el);
  }
  if (el) { el.textContent = msg; el.hidden = !msg; }
  if (msg) {
    input.setAttribute("aria-invalid", "true"); input.setAttribute("aria-describedby", id); input.focus();
    input.addEventListener("input", () => fieldError(input, ""), { once: true });
  }
  else { input.removeAttribute("aria-invalid"); input.removeAttribute("aria-describedby"); }
}

/** 頁面範圍打錯：工具頁上有範圍欄位（#ranges、#pages）就把錯誤放在欄位下方 */
function rangeFieldError(err: unknown): boolean {
  if (!(err instanceof EngineCallError && err.code === "bad-range")) return false;
  const input = app.querySelector<HTMLInputElement>("input#ranges, input#pages");
  if (!input || !input.getClientRects().length) return false;
  status("");
  fieldError(input, errMessage(err));
  return true;
}

/** 把 RGBA 縮圖畫到 canvas */
export function drawThumb(canvas: HTMLCanvasElement, th: { width: number; height: number; data: Uint8ClampedArray }) {
  canvas.width = th.width; canvas.height = th.height;
  canvas.dataset.loaded = "1";
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(th.data), th.width, th.height), 0, 0);
}

/** 大的單頁預覽：先照頁面的長寬比留好位置，圖畫好時下面的東西不會被往下推 */
export function bigThumb(file: Loaded, page = 0): HTMLCanvasElement {
  const canvas = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
  reserveThumb(canvas, file, page);
  ops.thumbnails(file.key, BIG_THUMB, [page]).then(([th]) => drawThumb(canvas, th)).catch(() => {});
  return canvas;
}
export const BIG_THUMB = 360;
/** 照頁面的長寬比先設好 canvas 的大小（圖還沒畫）；比 width 窄的頁面不放大，和 renderThumbs 一樣 */
export function reserveThumb(canvas: HTMLCanvasElement, file: Loaded, page: number, width = BIG_THUMB) {
  const s = file.sizes[page];
  if (!s?.width || !s.height) return;
  const w = Math.min(width, s.width);
  canvas.width = Math.round(w); canvas.height = Math.max(1, Math.round(w * s.height / s.width));
}

/** 拖曳排序：在 container 的子元素之間拖放，完成後呼叫 onReorder */
export function makeSortable(container: HTMLElement, itemSelector: string, onReorder: () => void) {
  let dragging: HTMLElement | null = null;
  container.addEventListener("dragstart", (e) => {
    dragging = (e.target as HTMLElement).closest(itemSelector);
    if (!dragging) return;
    dragging.classList.add("dragging");
    e.dataTransfer?.setData("text/plain", "");
  });
  container.addEventListener("dragend", () => { dragging?.classList.remove("dragging"); dragging = null; onReorder(); });
  container.addEventListener("dragover", (e) => {
    if (!dragging) return;
    e.preventDefault();
    const over = (e.target as HTMLElement).closest(itemSelector) as HTMLElement | null;
    if (!over || over === dragging) return;
    const r = over.getBoundingClientRect();
    const after = r.width > r.height * 1.5 ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    over.parentElement!.insertBefore(dragging, after ? over.nextSibling : over);
  });
}

const ARROW_L = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const ARROW_R = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

/** 給螢幕閱讀器念的訊息（畫面上看不到，不會蓋住內容） */
export function announce(msg: string) {
  let live = document.getElementById("srLive");
  if (!live) { live = h("p", { class: "sr-only", id: "srLive", "aria-live": "polite" }); document.body.append(live); }
  live.textContent = "";
  setTimeout(() => { live!.textContent = msg; }, 50);
}

/**
 * 「往前移／往後移」按鈕：拖曳排序以外，只用鍵盤（或螢幕閱讀器）也能調整順序。
 * name：念出來的名稱（例如頁碼、檔名）
 */
/** 第一個的「往前移」、最後一個的「往後移」標成停用（aria-disabled：焦點留在按鈕上，連按到頭也不會跳走） */
function syncMoveEnds(parent: Element, itemSelector: string) {
  const all = [...parent.children].filter(c => c.matches(itemSelector));
  all.forEach((c, k) => {
    c.querySelector(".pg-earlier")?.setAttribute("aria-disabled", String(k === 0));
    c.querySelector(".pg-later")?.setAttribute("aria-disabled", String(k === all.length - 1));
  });
}
const watchedMoveLists = new WeakSet<Element>();
function watchMoveEnds(item: HTMLElement, itemSelector: string) {
  // 加進清單之後才知道在哪個容器；拖曳排序、加檔、刪檔都會改變頭尾
  queueMicrotask(() => {
    const parent = item.parentElement;
    if (!parent) return;
    syncMoveEnds(parent, itemSelector);
    if (watchedMoveLists.has(parent)) return;
    watchedMoveLists.add(parent);
    new MutationObserver(() => syncMoveEnds(parent, itemSelector)).observe(parent, { childList: true });
  });
}

export function moveButtons(item: HTMLElement, itemSelector: string, name: string, onReorder: () => void): HTMLButtonElement[] {
  watchMoveEnds(item, itemSelector);
  const mk = (dir: -1 | 1) => {
    const label = dir < 0 ? t.moveEarlier : t.moveLater;
    const b = h("button", { type: "button", class: `pg-btn pg-move ${dir < 0 ? "pg-earlier" : "pg-later"}`, title: label, "aria-label": `${label} ${name}` }) as HTMLButtonElement;
    b.innerHTML = dir < 0 ? ARROW_L : ARROW_R;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const sib = dir < 0 ? item.previousElementSibling : item.nextElementSibling;
      if (!sib || !sib.matches(itemSelector)) return;
      item.parentElement!.insertBefore(item, dir < 0 ? sib : sib.nextSibling);
      b.focus(); // 移動元素後焦點留在同一個按鈕，可以連按
      onReorder();
      const all = [...item.parentElement!.querySelectorAll(itemSelector)];
      announce(t.movedTo(all.indexOf(item) + 1, all.length));
    });
    return b;
  };
  return [mk(-1), mk(1)];
}

// ---------- 頁面縮圖格 ----------
export interface PageState { page: number; rotate: number; deleted: boolean }
const ROT_L = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v5h5"/></svg>';
const ROT_R = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v5h-5"/></svg>';
const TRASH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';

/**
 * 頁面縮圖格。縮圖在捲到時才分批載入（上千頁的檔案也不會卡）。
 * features：reorder 拖曳排序、rotate 每頁旋轉、remove 每頁刪除、toggleDelete 點整頁切換刪除。
 */
export function pageGrid(file: Loaded, features: { reorder?: boolean; rotate?: boolean; remove?: boolean; toggleDelete?: boolean }, onChange: () => void) {
  const states: PageState[] = Array.from({ length: file.pages }, (_, i) => ({ page: i, rotate: 0, deleted: false }));
  const grid = h("div", { class: "page-grid" + (features.toggleDelete ? " pick" : "") });
  const cards = new Map<number, HTMLElement>();
  const canvases = new Map<number, HTMLCanvasElement>();
  // 排序後：號碼改成新的位置，移動過的頁註明原本是第幾頁
  const renumber = () => grid.querySelectorAll<HTMLElement>(".page-card").forEach((c, k) => {
    const orig = Number(c.dataset.page);
    c.querySelector(".pg-num")!.textContent = k === orig ? String(k + 1) : /^(zh|ja)/.test(locale) ? `${k + 1}（${t.wasPage(orig + 1)}）` : `${k + 1} (${t.wasPage(orig + 1)})`;
  });

  const updateCard = (st: PageState) => {
    const card = cards.get(st.page)!;
    card.classList.toggle("deleted", st.deleted);
    const total = (file.sizes[st.page].rotate + st.rotate) % 360;
    // 轉 90°／270°：直式縮圖轉成橫的會比卡片寬，縮小到放得下（框是 4:5，縮成 0.8 倍）
    card.querySelector<HTMLElement>(".thumb-box")!.style.transform = `rotate(${st.rotate}deg)${st.rotate % 180 ? " scale(0.8)" : ""}`;
    card.dataset.rotate = String(total);
    const del = card.querySelector<HTMLButtonElement>(".pg-del");
    if (del) { del.title = st.deleted ? t.restorePage : t.deletePage; del.setAttribute("aria-label", `${del.title} ${st.page + 1}`); }
  };

  for (const st of states) {
    const canvas = h("canvas", { class: "thumb", "aria-hidden": "true" }) as HTMLCanvasElement;
    const sz = file.sizes[st.page];
    const landscape = (sz.rotate % 180 === 0 ? sz.width > sz.height : sz.height > sz.width);
    const box = h("div", { class: "thumb-box" + (landscape ? " landscape" : "") }, canvas);
    const tools = h("div", { class: "pg-tools" });
    if (features.rotate) {
      const l = h("button", { type: "button", class: "pg-btn", title: t.rotateLeft, "aria-label": `${t.rotateLeft} ${st.page + 1}` }); l.innerHTML = ROT_L;
      const r = h("button", { type: "button", class: "pg-btn", title: t.rotateRight, "aria-label": `${t.rotateRight} ${st.page + 1}` }); r.innerHTML = ROT_R;
      l.addEventListener("click", (e) => { e.stopPropagation(); st.rotate = (st.rotate + 270) % 360; updateCard(st); onChange(); });
      r.addEventListener("click", (e) => { e.stopPropagation(); st.rotate = (st.rotate + 90) % 360; updateCard(st); onChange(); });
      tools.append(l, r);
    }
    if (features.remove) {
      const d = h("button", { type: "button", class: "pg-btn pg-del" }); d.innerHTML = TRASH;
      d.addEventListener("click", (e) => { e.stopPropagation(); st.deleted = !st.deleted; updateCard(st); onChange(); });
      tools.append(d);
    }
    const card = h("div", { class: "page-card", "data-page": String(st.page), draggable: features.reorder ? "true" : "false" },
      box, h("span", { class: "pg-num" }, String(st.page + 1)), tools);
    if (features.reorder) tools.prepend(...moveButtons(card, ".page-card", String(st.page + 1), () => { renumber(); onChange(); }));
    if (features.toggleDelete) {
      card.tabIndex = 0;
      card.setAttribute("role", "checkbox");
      const toggle = () => { st.deleted = !st.deleted; card.setAttribute("aria-checked", String(st.deleted)); updateCard(st); onChange(); };
      card.addEventListener("click", toggle);
      card.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); } });
      card.setAttribute("aria-checked", "false");
    }
    cards.set(st.page, card);
    canvases.set(st.page, canvas);
    grid.append(card);
    updateCard(st);
  }
  if (features.reorder) makeSortable(grid, ".page-card", () => { renumber(); onChange(); });

  // 縮圖：看得到才載入，每批最多 12 頁
  const queue = new Set<number>();
  let loading = false;
  const pump = async () => {
    if (loading || !queue.size) return;
    loading = true;
    const batch = [...queue].slice(0, 12);
    batch.forEach(p => queue.delete(p));
    try {
      const thumbs = await ops.thumbnails(file.key, 180, batch);
      for (const th of thumbs) drawThumb(canvases.get(th.page)!, th);
    } catch { /* 單頁畫不出來就留白 */ }
    loading = false;
    pump();
  };
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) {
      const p = Number((en.target as HTMLElement).dataset.page);
      // 注意：新的 canvas 預設寬 300，不能用 width 判斷有沒有畫過
      if (!canvases.get(p)!.dataset.loaded) queue.add(p);
      io.unobserve(en.target);
    }
    pump();
  }, { rootMargin: "400px" });
  cards.forEach(c => io.observe(c));

  return {
    el: grid,
    /** 目前畫面上的順序（含已標記刪除的頁） */
    ordered(): PageState[] {
      return [...grid.querySelectorAll<HTMLElement>(".page-card")].map(c => states[Number(c.dataset.page)]);
    },
    rotateAll(deg: number) { for (const st of states) { st.rotate = (st.rotate + deg + 360) % 360; updateCard(st); } onChange(); },
    setDeleted(pages: Set<number>) { for (const st of states) { st.deleted = pages.has(st.page); cards.get(st.page)!.setAttribute("aria-checked", String(st.deleted)); updateCard(st); } onChange(); },
    dispose() { io.disconnect(); },
  };
}

// ---------- 結果 ----------
export interface Output { name: string; bytes: Uint8Array; type?: string }

function save(name: string, bytes: Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** 結果區：一個檔直接下載；多個檔打包成 ZIP（也可以單獨下載每一個） */
/** 下載按鈕寫出檔案種類（轉成 Word 的結果不寫「下載 PDF」） */
const KINDS: Record<string, string> = { docx: "Word", xlsx: "Excel", jpg: "JPG", jpeg: "JPG", png: "PNG", txt: "TXT", zip: "ZIP" };
function downloadLabel(name: string): string {
  const kind = KINDS[(/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase()];
  return kind ? t.downloadAs(kind) : t.download;
}
/** 結果有問題（例如掃描檔轉 Excel 找不到文字）：不打綠勾，改成警告標題，主要按鈕換成建議的下一步 */
export interface ResultWarn { title: string; action?: { label: string; slug: string } }
export function resultPanel(outputs: Output[], summary: string, onRestart: () => void, zipName = "files.zip", warn?: ResultWarn): HTMLElement {
  const panel = h("section", { class: warn ? "result warn" : "result" });
  const check = h("div", { class: "result-check", "aria-hidden": "true" });
  check.innerHTML = warn
    ? '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9"/></svg>'
    : '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';
  const main = h("button", { type: "button", class: warn?.action ? "btn big" : "btn primary big", id: "downloadResult" },
    warn?.action ? t.downloadAnyway : outputs.length === 1 ? downloadLabel(outputs[0].name) : t.downloadZip(outputs.length));
  main.addEventListener("click", () => {
    if (outputs.length === 1) save(outputs[0].name, outputs[0].bytes, outputs[0].type ?? "application/pdf");
    else save(zipName, zipSync(Object.fromEntries(outputs.map(o => [o.name, o.bytes])), { level: 0 }), "application/zip");
  });
  const again = h("button", { type: "button", class: "btn" }, t.startOver);
  again.addEventListener("click", onRestart);
  // 結果不如預期時可以直接回饋（shell.ts 會攔下 data-feedback 打開回饋視窗）
  const fb = h("a", { class: "result-feedback", href: "mailto:feedback@samefontpdf.com?subject=SameFontPDF", "data-feedback": "" }, ui.fbOpen);
  const actions = h("div", { class: "result-actions" }, main, again);
  if (warn?.action) {
    // 例如「先用 OCR 辨識文字」：帶著原始的 PDF 過去
    const go = h("a", { class: "btn primary big", id: "resultAction", href: toolHref(warn.action.slug) }, warn.action.label) as HTMLAnchorElement;
    go.addEventListener("click", (e) => {
      if (!lastSource || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      goWithFiles(go.href, [lastSource]);
    });
    actions.prepend(go);
  }
  panel.append(check, h("h2", {}, warn?.title ?? t.done), h("p", { class: "result-sub" }, summary), actions, fb);
  // 接著處理：頁面上有 <template id="next-tools"> 就放到結果下方
  const next = document.getElementById("next-tools") as HTMLTemplateElement | null;
  if (next) queueMicrotask(() => panel.append(next.content.cloneNode(true)));
  // 點「接著處理」的工具：把這次的 PDF 結果直接帶過去，不必重新選檔
  panel.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>(".next-tools a");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    // 帶什麼過去：結果是 PDF 就帶結果；結果是圖片而下一個工具是「圖片轉 PDF」就帶圖片；
    // 其他（Word、Excel、圖片給 PDF 工具）帶原本選的 PDF（原本這幾種什麼都沒帶，進去是空的選檔區）
    const pdfs = outputs.filter(o => /\.pdf$/i.test(o.name));
    const images = outputs.filter(o => /\.(jpe?g|png)$/i.test(o.name));
    const toImages = /\/jpg-to-pdf\/$/.test(new URL(a.href, location.href).pathname);
    const files = pdfs.length ? pdfs.map(o => new File([o.bytes as Uint8Array<ArrayBuffer>], o.name, { type: "application/pdf" }))
      : toImages && images.length ? images.map(o => new File([o.bytes as Uint8Array<ArrayBuffer>], o.name, { type: o.type ?? "image/jpeg" }))
      : lastSource ? [lastSource] : [];
    if (!files.length) return;
    e.preventDefault();
    goWithFiles(a.href, files);
  });
  if (outputs.length > 1) {
    const list = h("ul", { class: "result-files" });
    for (const o of outputs) {
      const b = h("button", { type: "button", class: "link" }, o.name);
      b.addEventListener("click", () => save(o.name, o.bytes, o.type ?? "application/pdf"));
      list.append(h("li", {}, b, h("span", { class: "hint small" }, ` ${fileSize(o.bytes.length)}`)));
    }
    panel.append(list);
  }
  return panel;
}

/** 檔名：去掉 .pdf 加上後綴 */
export const outName = (name: string, suffix: string) => `${name.replace(/\.pdf$/i, "")}${suffix}.pdf`;

/** 執行一個步驟：按鈕變成處理中、錯誤顯示在狀態列 */
export async function run<T>(button: HTMLButtonElement, fn: () => Promise<T>, onError?: (err: unknown) => boolean): Promise<T | undefined> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = t.processing;
  document.body.classList.add("busy");
  try { return await fn(); }
  catch (err) { if (!onError?.(err) && !rangeFieldError(err)) status(errMessage(err), "error"); return undefined; }
  finally { button.disabled = false; button.textContent = label; document.body.classList.remove("busy"); }
}

// 處理中（壓縮、OCR、合併…）重新整理或離開：結果會不見，先提醒
window.addEventListener("beforeunload", (e) => { if (document.body.classList.contains("busy")) { e.preventDefault(); e.returnValue = ""; } });

// ---------- 版面 ----------
export const app = document.getElementById("app") as HTMLDivElement;

/** 工作區：左邊主要內容、右邊選項與執行按鈕 */
/** 執行中才出現、黏在側欄底部的按鈕（取消）：把側欄捲到最底，按鈕落在自己的位置，不浮在其他選項上面 */
export function revealAtEnd(el: HTMLElement) {
  const side = el.closest<HTMLElement>(".tool-side");
  if (side) side.scrollTop = side.scrollHeight;
}
export function workspace(main: HTMLElement, side: HTMLElement[]) {
  const aside = h("aside", { class: "tool-side panel" }, ...side) as HTMLElement;
  fitSide(aside);
  return h("div", { class: "tool-work" }, h("div", { class: "tool-main" }, main), aside);
}

/**
 * 右邊選項很長時（OCR）：整個側欄留在畫面內、裡面自己捲動，執行／取消按鈕固定在側欄最下方。
 * 只靠 CSS 的 max-height 不夠：頁面還沒往下捲時側欄的頂端在標題下面，側欄下半段（連同按鈕）會在畫面外。
 * 依側欄目前的頂端位置算出最多能多高（捲動、改視窗大小時重算；側欄移除後自己停掉）。
 */
function fitSide(aside: HTMLElement) {
  let raf = 0;
  const update = () => {
    raf = 0;
    if (!aside.isConnected) { if (aside.dataset.fit) for (const ev of ["scroll", "resize", "sfp-layout"]) removeEventListener(ev, schedule); return; }
    aside.dataset.fit = "1";
    // 手機版側欄排在上面、不捲動（CSS 的 max-height: none）：不設
    if (getComputedStyle(aside).position !== "sticky") { aside.style.maxHeight = ""; return; }
    const box = aside.getBoundingClientRect();
    // 右下角的「切換語言」提示蓋在側欄上時，側欄停在提示上方（按鈕不會被擋住）
    const bar = document.getElementById("langSuggest")?.getBoundingClientRect();
    const bottom = bar && bar.width && bar.left < box.right && bar.right > box.left ? bar.top - 8 : window.innerHeight - 16;
    aside.style.maxHeight = `${Math.max(240, bottom - Math.max(box.top, 0))}px`;
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule);
  addEventListener("sfp-layout", schedule); // 切換語言提示出現／關掉
  requestAnimationFrame(update);
}

export function showResult(outputs: Output[], summary: string, restart: () => void, zipName?: string, warn?: ResultWarn) {
  app.replaceChildren(resultPanel(outputs, summary, restart, zipName, warn));
  // 結果比原本的工作區短：畫面可能停在下面的說明、FAQ，捲回結果
  const top = app.getBoundingClientRect().top;
  if (top < 0 || top > innerHeight * 0.5) window.scrollTo({ top: Math.max(0, scrollY + top - 90), behavior: "smooth" });
  if (warn) { status(""); return; } // 有問題時不說「完成！」
  status(t.done, "ok");
  setTimeout(() => status(""), 2500);
}

// ---------- 單一檔案的工具（分割、整理、旋轉、刪除） ----------
export type Grid = ReturnType<typeof pageGrid>;
export function singleFile(setup: (file: Loaded, restart: () => void) => { main: HTMLElement; side: HTMLElement[]; grid?: Grid }) {
  let current: Loaded | null = null;
  let grid: Grid | undefined;
  const start = () => {
    grid?.dispose(); grid = undefined;
    if (current) ops.drop(current.key);
    current = null;
    app.replaceChildren(dropZone({
      multiple: false, onFiles: async (picked) => {
        const [file] = await loadFiles(picked);
        if (!file) return;
        current = file;
        const parts = setup(file, start);
        grid = parts.grid;
        const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: file.name }, file.name), h("span", { class: "hint small" }, ` ${t.pages(file.pages)} · ${fileSize(file.size)}`));
        app.replaceChildren(workspace(h("div", {}, head, parts.main), parts.side));
      },
    }));
  };
  start();
}

