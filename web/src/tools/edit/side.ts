/** 編輯器：左側頁面縮圖與文字清單、頁面上的文字框 */
import { EngineCallError } from "../../core/client";
import { mode, setMode } from "./annot";
import { markThumbsFresh, refreshState } from "./apply";
import { displayScale, loadPage } from "./file";
import { refreshFind } from "./find";
import { activate, closeInline, cssFamilies, inlineEl, settle } from "./inline";
import { enableBoxMove, moveJustEnded } from "./move";
import { readRange } from "./panel";
import { truePreview } from "./preview";
import { isScan } from "./scan";
import { boxLeft, engine, isPara, S } from "./state";
import { $, errText, fromHex, h, LINE_HEIGHT, paren, round1, status, t, toHex, withBusy } from "./ui";

// ---------------- 左側：頁面縮圖／文字清單 ----------------
export const SIDE_KEY = "pdfedit-side-tab";
export function setSideTab(tab: "pages" | "text") {
  $("#thumbs").hidden = tab !== "pages";
  $("#textTab").hidden = tab !== "text";
  $("#tabPages").setAttribute("aria-selected", String(tab === "pages"));
  $("#tabText").setAttribute("aria-selected", String(tab === "text"));
  try { localStorage.setItem(SIDE_KEY, tab); } catch { /* 私密模式 */ }
  if (tab === "pages") revealThumb();
}
/** 只捲動縮圖清單本身（scrollIntoView 會連整個網頁一起捲） */
function revealThumb() {
  const box = $("#thumbs");
  const item = box.querySelector<HTMLElement>(".thumb-item.current");
  if (!item || box.hidden) return;
  // 用畫面上的位置算：縮圖包在 position: relative 的格子裡，offsetTop 是相對格子（幾乎是 0），清單不會捲到那一頁
  const r = item.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollTo({ top: box.scrollTop + r.top - b.top - (box.clientHeight - r.height) / 2, left: box.scrollLeft + r.left - b.left - (box.clientWidth - r.width) / 2 });
}
const THUMB_W = 132;
let thumbObserver: IntersectionObserver | null = null;
/** 縮圖：捲到才畫；目前頁在每次重畫後直接從主畫面縮小複製（改字後也會更新） */
export function buildThumbs() {
  thumbObserver?.disconnect();
  markThumbsFresh();
  const box = $("#thumbs");
  box.innerHTML = "";
  box.title = t.pgMoveHint;
  thumbObserver = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) {
      thumbObserver!.unobserve(en.target);
      const i = Number((en.target as HTMLElement).dataset.page);
      if (i !== S.pageIndex) drawThumb(i).catch(() => {});
    }
  }, { root: box, rootMargin: "400px" });
  for (let i = 0; i < S.pageCount; i++) {
    const b = h("button", { type: "button", class: "thumb-item", "data-page": String(i), "aria-label": `${t.pageLabel} ${i + 1}` });
    const c = document.createElement("canvas");
    c.className = "thumb-canvas";
    b.append(c, h("span", { class: "thumb-num" }, String(i + 1)));
    b.addEventListener("click", () => {
      if (thumbDragJustEnded) return;
      if (i === S.pageIndex) return;
      const sel = $<HTMLSelectElement>("#page");
      sel.value = String(i);
      sel.dispatchEvent(new Event("change"));
    });
    // 頁面管理：旋轉、插入空白頁、刪除；整格可以拖曳調整順序
    const cell = h("div", { class: "thumb-cell", "data-cell": String(i) });
    const acts = h("div", { class: "thumb-actions" });
    const act = (label: string, icon: string, op: () => Promise<void>, cls = "") => {
      const a = h("button", { type: "button", class: `thumb-act ${cls}`, title: label, "aria-label": paren(label, `${t.pageLabel} ${i + 1}`) }, icon);
      a.addEventListener("click", (e) => { e.stopPropagation(); op(); });
      acts.append(a);
    };
    act(t.pgRotL, "⟲", () => doPageOp({ type: "rotate", page: i, deg: 270 }, i));
    act(t.pgRotR, "⟳", () => doPageOp({ type: "rotate", page: i, deg: 90 }, i));
    act(t.pgInsert, "＋", () => doPageOp({ type: "insert", at: i + 1 }, i + 1));
    act(t.pgDelete, "🗑", async () => {
      if (S.pageCount <= 1) { status(t.pgLastPage, "error"); return; }
      await doPageOp({ type: "delete", page: i }, Math.min(i, S.pageCount - 2));
    }, "danger");
    cell.append(b, acts);
    enableThumbDrag(cell, b, i);
    box.append(cell);
    thumbObserver.observe(b);
  }
}

/**
 * 縮圖拖曳排序（用 pointer 事件自己做：瀏覽器不會從 <button> 開始原生拖曳，觸控也能用）。
 * 滑鼠：按住移動超過 6 px 開始拖；觸控：按住 300 ms 才開始（直接滑動仍是捲動清單）。
 */
let thumbDragJustEnded = false;
function enableThumbDrag(cell: HTMLElement, handle: HTMLElement, i: number) {
  let sx = 0, sy = 0, active = false, armed = false, timer = 0, pid = -1;
  // 放在縮圖之間的空隙、第一張上方或最後一張下方也算：取最近的一格
  const targetAt = (x: number, y: number) => {
    const hit = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(".thumb-cell");
    if (hit) return hit;
    const list = cell.parentElement?.getBoundingClientRect();
    if (!list || x < list.left - 40 || x > list.right + 40 || y < list.top - 80 || y > list.bottom + 80) return null;
    let best: HTMLElement | null = null, bd = Infinity;
    for (const c of cell.parentElement!.querySelectorAll<HTMLElement>(".thumb-cell")) {
      const r = c.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };
  const clear = () => document.querySelectorAll(".thumb-cell.drop-target").forEach(e => e.classList.remove("drop-target"));
  const start = () => { active = true; cell.classList.add("dragging"); try { handle.setPointerCapture(pid); } catch { /* */ } };
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    sx = e.clientX; sy = e.clientY; pid = e.pointerId; active = false; armed = true;
    if (e.pointerType === "touch") timer = window.setTimeout(() => { if (armed) start(); }, 300);
  });
  handle.addEventListener("pointermove", (e) => {
    if (!armed) return;
    const moved = Math.hypot(e.clientX - sx, e.clientY - sy) > 6;
    if (!active) {
      if (e.pointerType === "touch") { if (moved) { armed = false; clearTimeout(timer); } return; } // 觸控先滑動＝捲動清單
      if (moved) start(); else return;
    }
    e.preventDefault();
    clear();
    const over = targetAt(e.clientX, e.clientY);
    if (over && over !== cell) over.classList.add("drop-target");
  });
  const end = (e: PointerEvent) => {
    clearTimeout(timer);
    if (!armed) return;
    armed = false;
    if (!active) return;
    active = false;
    cell.classList.remove("dragging");
    const over = targetAt(e.clientX, e.clientY);
    clear();
    thumbDragJustEnded = true;
    setTimeout(() => { thumbDragJustEnded = false; }, 0);
    const to = over ? Number(over.dataset.cell) : -1;
    if (to >= 0 && to !== i) doPageOp({ type: "move", from: i, to }, to);
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", () => { clearTimeout(timer); armed = false; active = false; cell.classList.remove("dragging"); clear(); });
}

/** 執行頁面管理，之後重建頁碼選單與縮圖，跳到 goTo 頁 */
export async function doPageOp(op: Parameters<typeof engine.pageOp>[0], goTo: number) {
  await settle();
  closeInline(false);
  try {
    await withBusy(t.applying, async () => {
      S.pageCount = await engine.pageOp(op);
      const sel = $<HTMLSelectElement>("#page");
      sel.innerHTML = "";
      for (let k = 0; k < S.pageCount; k++) sel.append(h("option", { value: String(k) }, `${k + 1} / ${S.pageCount}`));
      S.pageIndex = Math.max(0, Math.min(S.pageCount - 1, goTo));
      S.selected = null;
      S.findDirty = true;
      buildThumbs();
      await loadPage();
      await refreshState();
    });
    status(""); // 「套用中…」做完就收起來
    await refreshFind();
  } catch (err) {
    status(err instanceof EngineCallError ? errText(err) : t.errApply(errText(err)), "error");
  }
}
async function drawThumb(i: number) {
  const size = await engine.pageSize(i);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const img = await engine.render(i, THUMB_W / size.width * dpr);
  const c = document.querySelector<HTMLCanvasElement>(`.thumb-item[data-page="${i}"] canvas`);
  if (!c) return;
  c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  c.dataset.loaded = "1";
}
export function syncThumb() {
  document.querySelectorAll(".thumb-item.current").forEach(e => { e.classList.remove("current"); e.removeAttribute("aria-current"); });
  const item = document.querySelector<HTMLElement>(`.thumb-item[data-page="${S.pageIndex}"]`);
  if (!item) return;
  item.classList.add("current");
  item.setAttribute("aria-current", "page");
  const main = $<HTMLCanvasElement>("#canvas");
  const c = item.querySelector("canvas")!;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(THUMB_W * dpr); c.height = Math.round(THUMB_W * dpr * main.height / main.width);
  c.getContext("2d")!.drawImage(main, 0, 0, c.width, c.height);
  c.dataset.loaded = "1";
  revealThumb();
}

export function renderOverlay() {
  const scale = displayScale();
  const overlay = $("#overlay");
  overlay.innerHTML = "";
  for (const s of S.spans) {
    // 符號字型畫的符號（根號、分數線…）：框改成灰色點線，滑鼠移上去說明框裡的字母其實是符號
    const el = h("button", { class: "box" + (s.symbol ? " sym" : "") + (S.selected?.id === s.id ? " selected" : ""), title: s.symbol ? `${s.text} — ${t.symbolBox}` : s.text, "aria-label": t.editBlock(s.text) });
    Object.assign(el.style, { left: `${s.bbox[0] * scale}px`, top: `${s.bbox[1] * scale}px`, width: `${(s.bbox[2] - s.bbox[0]) * scale}px`, height: `${(s.bbox[3] - s.bbox[1]) * scale}px` });
    el.addEventListener("click", (ev) => { if (!moveJustEnded) activate(s, ev.clientX, false, ev.clientY); });
    if (!isScan(s)) enableBoxMove(el, s); // 掃描行不能拖動（拖走會露出原字）
    overlay.append(el);
  }
  if (S.selected) {
    // 即時預覽：範圍框 + 新文字（瀏覽器字型近似，實際以套用結果為準）
    const r = readRange() ?? S.selected.bbox;
    const pv = h("div", { class: "preview" });
    const bg = fromHex($<HTMLInputElement>("#eBg").value);
    const fg = fromHex($<HTMLInputElement>("#eColor").value);
    const size = parseFloat($<HTMLInputElement>("#eSize").value) || S.selected.size;
    const value = $<HTMLTextAreaElement>("#eText").value;
    // 沒改（或剛套用完）時不蓋預覽：頁面上就是實際結果（原字型）；預覽是瀏覽器字型的近似，蓋上去反而像字型跑掉了。
    // 改了字、字級或顏色才蓋；段落依段落寬度、行距、首行縮排排出近似的樣子
    const p = isPara(S.selected) ? S.selected.para! : null;
    // 字級欄顯示到小數一位：和四捨五入後的原字級比（套用後重新選回，45.25 pt 顯示成 45.3 不算改過，否則預覽會蓋住實際結果，例如陰影）
    const changed = value !== S.selected.text || Math.abs(size - round1(S.selected.size)) > 0.01 || (!!fg && toHex(fg) !== toHex(S.selected.color));
    const showText = !inlineEl && changed && !truePreview;
    Object.assign(pv.style, {
      left: `${r[0] * scale}px`, top: `${r[1] * scale}px`, width: `${(r[2] - r[0]) * scale}px`, height: `${(r[3] - r[1]) * scale}px`,
      background: bg && showText ? toHex(bg) : "transparent",
    });
    const txt = h("span", { class: "preview-text" }, value);
    const k = size / S.selected.size;
    const lh = p ? p.lineHeight * k : size * LINE_HEIGHT;
    const x0 = boxLeft(S.selected);
    Object.assign(txt.style, {
      left: `${(x0 - r[0]) * scale}px`, top: `${(S.selected.origin[1] - r[1] - size * 0.88 - (lh - size) / 2) * scale}px`,
      fontSize: `${size * scale}px`, lineHeight: `${lh * scale}px`, color: fg ? toHex(fg) : "#000", fontWeight: S.selected.bold ? "700" : "400",
      fontFamily: cssFamilies(S.selected), // 和編輯框同一套字型：不設的話是介面的黑體，明體字看起來像換了字型
      ...(p ? {
        whiteSpace: "pre-wrap", boxSizing: "border-box", width: `${(r[2] - x0) * scale}px`,
        paddingLeft: `${(p.left - x0) * scale}px`, textIndent: `${(p.first - p.left) * scale}px`, textAlign: p.justified ? "justify" : "",
      } : {}),
    });
    if (showText) pv.append(txt);
    overlay.append(pv);
  }
}

export function renderList() {
  const q = $<HTMLInputElement>("#filter").value.trim().toLowerCase();
  const list = $("#spanList");
  list.innerHTML = "";
  for (const s of S.spans) {
    if (q && !s.text.toLowerCase().includes(q)) continue;
    const li = h("li");
    const b = h("button", { class: "span-item" + (S.selected?.id === s.id ? " selected" : "") }, s.text);
    // 在「加文字」等其他工具時點清單：先切回改文字，不然兩個面板疊在一起
    b.addEventListener("click", async () => { if (mode !== "edit") await setMode("edit"); activate(s, undefined, true); });
    li.append(b);
    list.append(li);
  }
  if (!list.children.length) list.append(h("li", { class: "hint" }, S.spans.length ? t.noMatch : t.noTextOnPage));
}
