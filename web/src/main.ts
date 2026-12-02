import "./style.css";
import { createEngineClient, EngineCallError } from "./core/client";
import type { Span, Rect, RGB } from "./core/engine";
import { matchLocalFont, matchCatalog, type LocalFontLike, type CatalogFace } from "./core/fontname";

const FALLBACK_FONT_URL = `${import.meta.env.BASE_URL}fonts/NotoSansTC-Regular.ttf`;
const MAX_BYTES = 30 * 1024 * 1024;

// ---------------- 小工具 ----------------
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const h = (tag: string, attrs: Record<string, string> = {}, text = "") => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
};
const toHex = (c: RGB) => "#" + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
const fromHex = (s: string): RGB | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const round1 = (v: number) => Math.round(v * 10) / 10;

// ---------------- 畫面骨架 ----------------
const app = $<HTMLDivElement>("#app");
app.innerHTML = `
  <header class="top">
    <h1>PDF 文字修改</h1>
    <p class="tagline">免費・檔案不上傳・改字保留原字型</p>
  </header>
  <section id="drop" class="drop">
    <p class="drop-title">把 PDF 拖到這裡，或</p>
    <label class="btn primary">選擇 PDF<input id="file" type="file" accept="application/pdf,.pdf" hidden></label>
    <p class="drop-note">檔案只在你的瀏覽器裡處理，不會上傳。上限 30 MB。</p>
  </section>
  <section id="editor" class="editor" hidden>
    <div class="toolbar">
      <label class="btn">開啟其他檔案<input id="file2" type="file" accept="application/pdf,.pdf" hidden></label>
      <button id="download" class="btn primary">下載 PDF</button>
      <span class="sep"></span>
      <button id="undo" class="btn icon" title="上一步" aria-label="上一步">↶</button>
      <button id="redo" class="btn icon" title="下一步" aria-label="下一步">↷</button>
      <span class="sep"></span>
      <button id="prev" class="btn icon" aria-label="上一頁">‹</button>
      <select id="page" aria-label="頁面"></select>
      <button id="next" class="btn icon" aria-label="下一頁">›</button>
      <span class="sep"></span>
      <button id="zoomOut" class="btn icon" aria-label="縮小">−</button>
      <span id="zoomLabel" class="zoom">100%</span>
      <button id="zoomIn" class="btn icon" aria-label="放大">＋</button>
    </div>
    <div class="workspace">
      <aside class="panel list-panel">
        <h2>文字區塊</h2>
        <input id="filter" class="field" placeholder="搜尋文字…" aria-label="搜尋文字區塊">
        <ul id="spanList" class="span-list"></ul>
      </aside>
      <div class="canvas-wrap" id="canvasWrap">
        <div class="page" id="pageBox">
          <canvas id="canvas"></canvas>
          <div id="overlay" class="overlay"></div>
        </div>
      </div>
      <aside class="panel edit-panel" id="editPanel">
        <h2>編輯文字</h2>
        <p id="editHint" class="hint">點選頁面上的藍框，或左側清單中的文字。</p>
        <form id="editForm" hidden>
          <label class="lbl">文字內容<textarea id="eText" class="field" rows="3"></textarea></label>
          <div id="planNote" class="plan"></div>
          <div class="row">
            <label class="lbl">字級<input id="eSize" class="field" type="number" step="any" min="1"></label>
            <label class="lbl">文字顏色<span class="color"><input id="eColorPick" type="color"><input id="eColor" class="field"></span></label>
          </div>
          <label class="lbl">背景色（自動偵測）<span class="color"><input id="eBgPick" type="color"><input id="eBg" class="field"></span></label>
          <fieldset class="range">
            <legend>塗改範圍（pt）<button type="button" id="resetRange" class="link">還原</button></legend>
            <label>左<input id="eX0" class="field" type="number" step="any"></label>
            <label>上<input id="eY0" class="field" type="number" step="any"></label>
            <label>右<input id="eX1" class="field" type="number" step="any"></label>
            <label>下<input id="eY1" class="field" type="number" step="any"></label>
          </fieldset>
          <button id="apply" class="btn primary wide" type="submit">套用修改</button>
          <p id="editError" class="error" role="alert"></p>
        </form>
      </aside>
    </div>
  </section>
  <div id="status" class="status" role="status" aria-live="polite"></div>
`;

// ---------------- 狀態 ----------------
const engine = createEngineClient();
let fileName = "document.pdf";
let pageCount = 0, pageIndex = 0;
let pageW = 595, pageH = 842;
let zoom = 1;
let spans: Span[] = [];
let selected: Span | null = null;
let dirty = false;
let busy = 0;

const status = (msg: string, kind: "info" | "ok" | "error" = "info") => {
  const el = $("#status");
  el.textContent = msg;
  el.className = `status ${kind}${msg ? " show" : ""}`;
};
async function withBusy<T>(msg: string, fn: () => Promise<T>): Promise<T> {
  busy++; status(msg);
  document.body.classList.add("busy");
  try { return await fn(); }
  finally { if (--busy === 0) document.body.classList.remove("busy"); }
}

// ---------------- 開檔 ----------------
async function openFile(file: File) {
  if (dirty && !confirm("目前有尚未下載的修改，開啟新檔案會捨棄這些修改。確定要繼續嗎？")) return;
  if (file.size > MAX_BYTES) { status(`檔案太大（${(file.size / 1048576).toFixed(1)} MB），上限 30 MB`, "error"); return; }
  try {
    await withBusy(`開啟中：${file.name}…`, async () => {
      await engine.ready;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await engine.open(bytes);
      fileName = file.name;
      pageCount = info.pageCount;
      pageIndex = 0; zoom = 1; dirty = false;
      const sel = $<HTMLSelectElement>("#page");
      sel.innerHTML = "";
      for (let i = 0; i < pageCount; i++) sel.append(h("option", { value: String(i) }, `${i + 1} / ${pageCount}`));
      $("#drop").hidden = true;
      $("#editor").hidden = false;
      await loadPage();
      status(info.hasText ? `已開啟：${file.name}（${pageCount} 頁）` : "這份 PDF 看起來是掃描檔（沒有文字層），無法直接修改文字。", info.hasText ? "ok" : "error");
    });
  } catch (err) {
    status(err instanceof EngineCallError ? err.message : `開啟失敗：${(err as Error).message}`, "error");
  }
}

// ---------------- 頁面 ----------------
function displayScale() {
  const wrap = $("#canvasWrap");
  const fit = Math.max(200, wrap.clientWidth - 32) / pageW;
  return Math.min(fit, 1.6) * zoom;
}

async function loadPage() {
  const size = await engine.pageSize(pageIndex);
  pageW = size.width; pageH = size.height;
  const scale = displayScale();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const img = await engine.render(pageIndex, scale * dpr);
  const canvas = $<HTMLCanvasElement>("#canvas");
  canvas.width = img.width; canvas.height = img.height;
  canvas.style.width = `${pageW * scale}px`;
  canvas.style.height = `${pageH * scale}px`;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const box = $("#pageBox");
  box.style.width = `${pageW * scale}px`; box.style.height = `${pageH * scale}px`;
  spans = await engine.getSpans(pageIndex);
  if (selected) selected = spans.find(s => s.id === selected!.id && s.text === selected!.text) ?? null;
  $<HTMLSelectElement>("#page").value = String(pageIndex);
  $("#zoomLabel").textContent = `${Math.round(zoom * 100)}%`;
  renderOverlay();
  renderList();
  if (!selected) showEditor(null);
  await refreshState();
}

function renderOverlay() {
  const scale = displayScale();
  const overlay = $("#overlay");
  overlay.innerHTML = "";
  for (const s of spans) {
    const el = h("button", { class: "box" + (selected?.id === s.id ? " selected" : ""), title: s.text, "aria-label": `編輯「${s.text}」` });
    Object.assign(el.style, { left: `${s.bbox[0] * scale}px`, top: `${s.bbox[1] * scale}px`, width: `${(s.bbox[2] - s.bbox[0]) * scale}px`, height: `${(s.bbox[3] - s.bbox[1]) * scale}px` });
    el.addEventListener("click", () => select(s));
    overlay.append(el);
  }
  if (selected) {
    // 即時預覽：範圍框 + 新文字（瀏覽器字型近似，實際以套用結果為準）
    const r = readRange() ?? selected.bbox;
    const pv = h("div", { class: "preview" });
    const bg = fromHex($<HTMLInputElement>("#eBg").value);
    const fg = fromHex($<HTMLInputElement>("#eColor").value);
    const size = parseFloat($<HTMLInputElement>("#eSize").value) || selected.size;
    Object.assign(pv.style, {
      left: `${r[0] * scale}px`, top: `${r[1] * scale}px`, width: `${(r[2] - r[0]) * scale}px`, height: `${(r[3] - r[1]) * scale}px`,
      background: bg ? toHex(bg) : "transparent",
    });
    const txt = h("span", { class: "preview-text" }, $<HTMLTextAreaElement>("#eText").value);
    Object.assign(txt.style, {
      left: `${(selected.origin[0] - r[0]) * scale}px`, top: `${(selected.origin[1] - r[1] - size * 0.88) * scale}px`,
      fontSize: `${size * scale}px`, color: fg ? toHex(fg) : "#000", fontWeight: selected.bold ? "700" : "400",
    });
    pv.append(txt);
    overlay.append(pv);
  }
}

function renderList() {
  const q = $<HTMLInputElement>("#filter").value.trim().toLowerCase();
  const list = $("#spanList");
  list.innerHTML = "";
  for (const s of spans) {
    if (q && !s.text.toLowerCase().includes(q)) continue;
    const li = h("li");
    const b = h("button", { class: "span-item" + (selected?.id === s.id ? " selected" : "") }, s.text);
    b.addEventListener("click", () => select(s, true));
    li.append(b);
    list.append(li);
  }
  if (!list.children.length) list.append(h("li", { class: "hint" }, spans.length ? "沒有符合的文字" : "這一頁沒有可編輯的文字"));
}

// ---------------- 選取與編輯 ----------------
async function select(s: Span, scroll = false) {
  selected = s;
  showEditor(s);
  const bg = await engine.detectBackground(pageIndex, s.bbox);
  if (selected !== s) return;
  setColor("eBg", bg);
  await updatePlan();
  renderOverlay(); renderList();
  if (scroll) {
    const scale = displayScale();
    $("#canvasWrap").scrollTo({ top: Math.max(0, s.bbox[1] * scale - 120), behavior: "smooth" });
  }
}

function setColor(id: string, c: RGB) {
  $<HTMLInputElement>(`#${id}`).value = toHex(c);
  $<HTMLInputElement>(`#${id}Pick`).value = toHex(c);
}

function showEditor(s: Span | null) {
  $("#editForm").hidden = !s;
  $("#editHint").hidden = !!s;
  $("#editError").textContent = "";
  if (!s) { renderOverlay(); renderList(); return; }
  $<HTMLTextAreaElement>("#eText").value = s.text;
  $<HTMLInputElement>("#eSize").value = String(round1(s.size));
  setColor("eColor", s.color);
  setRange(s.bbox);
}
const rangeIds = ["eX0", "eY0", "eX1", "eY1"];
function setRange(r: Rect) { rangeIds.forEach((id, k) => ($<HTMLInputElement>(`#${id}`).value = String(round1(r[k])))); }
function readRange(): Rect | null {
  const v = rangeIds.map(id => parseFloat($<HTMLInputElement>(`#${id}`).value));
  if (v.some(Number.isNaN) || v[2] <= v[0] || v[3] <= v[1]) return null;
  return v as Rect;
}

let planSeq = 0;
async function updatePlan() {
  if (!selected) return;
  const seq = ++planSeq;
  const text = $<HTMLTextAreaElement>("#eText").value;
  const baseFont = selected.baseFont;
  let p = await engine.planEdit(pageIndex, selected.id, text);
  if (!p.exact && (await loadCatalogFont(baseFont))) {
    // 原文用的是網站有提供的開源字型 → 自動下載同一套來補字
    p = await engine.planEdit(pageIndex, selected.id, text);
  }
  if (!p.source && p.needFontFor) {
    // 原字型缺字 → 按需下載備援字型（第一次較久）
    await ensureFallbackFont();
    p = await engine.planEdit(pageIndex, selected.id, text);
  }
  if (seq !== planSeq || !selected) return;
  const note = $("#planNote");
  if (!text.trim()) { note.className = "plan"; note.textContent = ""; return; }
  const missing = p.missing.join("");
  if (p.exact) {
    note.className = "plan ok";
    note.textContent =
      p.source === "original" ? (p.fromOtherSubset ? "✓ 使用原本的字型（部分字取自本文件其他頁），完全一致" : "✓ 使用原本的字型，完全一致")
      : p.source === "standard" ? "✓ 使用 PDF 標準字型，完全一致"
      : registeredFrom.get(baseFont) === "catalog" ? `✓ 使用網站提供的同一套開源字型「${baseFont}」，完全一致`
      : "✓ 使用同名字型，完全一致";
  } else if (p.source === "registered") {
    note.className = "plan warn";
    note.textContent = `⚠ 原字型沒有「${missing}」，這段將改用你選的字型檔，與原字型「${baseFont}」不同`;
  } else if (p.source === "fallback") {
    note.className = "plan warn";
    note.textContent = `⚠ 原字型沒有「${missing}」，這段將改用思源黑體，與原字型不同`;
  } else {
    note.className = "plan error";
    note.textContent = `✕ 找不到可用的字型來寫入「${missing}」`;
  }
  if (!p.exact) offerFontOptions(note, baseFont);
}

// ---------------- 網站提供的開源字型（方法 4） ----------------
const registeredFrom = new Map<string, "catalog" | "local" | "file">();
let catalogPromise: Promise<CatalogFace[]> | null = null;
const getCatalog = () => (catalogPromise ??= fetch(`${import.meta.env.BASE_URL}fonts/catalog.json`).then(r => (r.ok ? r.json() : [])).catch(() => []));
const catalogTried = new Set<string>();
/** 原字型在目錄裡有同一套 → 下載並註冊，回傳是否有載入 */
async function loadCatalogFont(baseFont: string): Promise<boolean> {
  if (catalogTried.has(baseFont)) return false;
  catalogTried.add(baseFont);
  const face = matchCatalog(baseFont, await getCatalog());
  if (!face) return false;
  try {
    await withBusy(`下載開源字型 ${face.family} ${face.style}（${(face.bytes / 1048576).toFixed(1)} MB）…`, async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}fonts/${face.file}`);
      if (!res.ok) throw new Error(`字型下載失敗（${res.status}）`);
      await engine.registerFont(baseFont, new Uint8Array(await res.arrayBuffer()), { trustName: true });
      registeredFrom.set(baseFont, "catalog");
      status("");
    });
    return true;
  } catch (err) {
    status((err as Error).message, "error");
    return false;
  }
}

// ---------------- 本機同名字型（Local Font Access API，限 Chrome / Edge） ----------------
type LocalFontData = LocalFontLike & { blob(): Promise<Blob> };
const localFontApi = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
const localFontTried = new Map<string, "missing" | "denied">();

function offerFontOptions(note: HTMLElement, baseFont: string) {
  const tried = localFontTried.get(baseFont);
  const extra = h("div", { class: "plan-extra" });
  extra.append(h("span", {}, `想要完全一致，可以提供原字型「${baseFont}」：`));
  // 方法 1：本機同名字型（Chrome / Edge）
  if (localFontApi && !tried) {
    const btn = h("button", { type: "button", class: "btn small" }, "用我電腦上的同名字型");
    btn.addEventListener("click", () => useLocalFont(baseFont));
    extra.append(btn);
  } else if (tried === "missing") {
    extra.append(h("span", { class: "hint small" }, "你的電腦沒有安裝這個字型。"));
  } else if (tried === "denied") {
    extra.append(h("span", { class: "hint small" }, "沒有取得讀取本機字型的權限，可在網址列左側的網站設定中允許「字型」。"));
  }
  // 方法 3：自己選字型檔（所有瀏覽器）
  const label = h("label", { class: "btn small" }, "選擇字型檔（.ttf / .otf / .ttc）");
  const input = h("input", { type: "file", accept: ".ttf,.otf,.ttc,.otc,font/ttf,font/otf,font/collection", hidden: "" }) as HTMLInputElement;
  input.setAttribute("data-font-file", "");
  input.addEventListener("change", () => { if (input.files?.[0]) useFontFile(baseFont, input.files[0]); });
  label.append(input);
  extra.append(label, h("span", { class: "hint small" }, "字型只在你的瀏覽器裡使用，不會上傳。Windows 的字型在 C:\\Windows\\Fonts。"));
  note.append(extra);
}

async function useFontFile(baseFont: string, file: File) {
  try {
    await withBusy("讀取字型檔…", async () => {
      const r = await engine.registerFont(baseFont, new Uint8Array(await file.arrayBuffer()), {});
      registeredFrom.set(baseFont, "file");
      status(r.exact ? `已載入字型「${r.name}」，與原字型相同` : `已載入「${r.name}」，但與原字型「${baseFont}」名稱不同，補出的字會標示為不一致`, r.exact ? "ok" : "error");
    });
  } catch (err) {
    status(`無法讀取這個字型檔：${(err as Error).message}`, "error");
  }
  await updatePlan();
}

async function useLocalFont(baseFont: string) {
  try {
    await withBusy("讀取本機字型…", async () => {
      let fonts: LocalFontData[];
      try { fonts = await localFontApi!(); }
      catch { localFontTried.set(baseFont, "denied"); return; }
      if (!fonts.length) { localFontTried.set(baseFont, "denied"); return; }
      const match = matchLocalFont(baseFont, fonts);
      if (!match) { localFontTried.set(baseFont, "missing"); return; }
      const bytes = new Uint8Array(await (await match.blob()).arrayBuffer());
      await engine.registerFont(baseFont, bytes, { trustName: true });
      registeredFrom.set(baseFont, "local");
      status(`已載入本機字型：${match.fullName}`, "ok");
    });
  } catch (err) {
    status(`讀取本機字型失敗：${(err as Error).message}`, "error");
  }
  await updatePlan();
}

let fallbackLoading: Promise<void> | null = null;
function ensureFallbackFont(): Promise<void> {
  if (!fallbackLoading) {
    fallbackLoading = withBusy("第一次使用中文備援字型，下載中…", async () => {
      const res = await fetch(FALLBACK_FONT_URL);
      if (!res.ok) throw new Error(`字型下載失敗（${res.status}）`);
      await engine.setFallbackFont(new Uint8Array(await res.arrayBuffer()));
      status("");
    }).catch(err => { fallbackLoading = null; status((err as Error).message, "error"); });
  }
  return fallbackLoading;
}

async function apply(ev: Event) {
  ev.preventDefault();
  if (!selected) return;
  const errEl = $("#editError");
  errEl.textContent = "";
  const text = $<HTMLTextAreaElement>("#eText").value;
  const size = parseFloat($<HTMLInputElement>("#eSize").value);
  const color = fromHex($<HTMLInputElement>("#eColor").value);
  const bg = fromHex($<HTMLInputElement>("#eBg").value);
  const bbox = readRange();
  if (!text.trim()) { errEl.textContent = "文字內容不能空白"; return; }
  if (!(size > 0)) { errEl.textContent = "字級要大於 0"; return; }
  if (!color || !bg) { errEl.textContent = "顏色格式要像 #FF0000"; return; }
  if (!bbox) { errEl.textContent = "範圍數值不正確（右要大於左、下要大於上）"; return; }
  if (/\n/.test(text)) { errEl.textContent = "目前一個區塊只支援一行文字"; return; }
  try {
    await withBusy("套用中…", async () => {
      await updatePlan();
      const used = await engine.applyEdit(pageIndex, selected!.id, { text, size, color, bg, bbox });
      const keep = { text, origin: selected!.origin };
      selected = null;
      await loadPage();
      // 套用後重新選回同一位置的新區塊，方便繼續微調
      const again = spans.find(s => Math.abs(s.origin[0] - keep.origin[0]) < 1 && Math.abs(s.origin[1] - keep.origin[1]) < 1);
      if (again) await select(again);
      status(used.exact ? "已套用修改" : "已套用修改（部分文字改用思源黑體）", "ok");
    });
  } catch (err) {
    errEl.textContent = err instanceof EngineCallError ? err.message : `套用失敗：${(err as Error).message}`;
    status("");
  }
}

// ---------------- 復原 / 下載 ----------------
async function refreshState() {
  const st = await engine.state();
  dirty = st.dirty;
  $<HTMLButtonElement>("#undo").disabled = !st.canUndo;
  $<HTMLButtonElement>("#redo").disabled = !st.canRedo;
}
async function undoRedo(which: "undo" | "redo") {
  await withBusy(which === "undo" ? "復原中…" : "重做中…", async () => {
    await engine[which]();
    selected = null;
    await loadPage();
    status("");
  });
}
async function download() {
  await withBusy("產生 PDF 中…", async () => {
    const bytes = await engine.save();
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
    const a = h("a", { href: URL.createObjectURL(blob), download: fileName.replace(/\.pdf$/i, "") + "_edited.pdf" }) as HTMLAnchorElement;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    await refreshState();
    status("已下載", "ok");
  });
}

// ---------------- 事件 ----------------
const pick = (input: HTMLInputElement) => input.addEventListener("change", () => { if (input.files?.[0]) openFile(input.files[0]); input.value = ""; });
pick($<HTMLInputElement>("#file"));
pick($<HTMLInputElement>("#file2"));
for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());
window.addEventListener("drop", (e) => { const f = (e as DragEvent).dataTransfer?.files[0]; if (f) openFile(f); });
const drop = $("#drop");
drop.addEventListener("dragenter", () => drop.classList.add("over"));
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", () => drop.classList.remove("over"));

$("#page").addEventListener("change", (e) => { pageIndex = Number((e.target as HTMLSelectElement).value); selected = null; withBusy("載入頁面…", loadPage).then(() => status("")); });
$("#prev").addEventListener("click", () => { if (pageIndex > 0) { pageIndex--; selected = null; withBusy("載入頁面…", loadPage).then(() => status("")); } });
$("#next").addEventListener("click", () => { if (pageIndex < pageCount - 1) { pageIndex++; selected = null; withBusy("載入頁面…", loadPage).then(() => status("")); } });
$("#zoomIn").addEventListener("click", () => { zoom = Math.min(3, zoom * 1.25); withBusy("縮放中…", loadPage).then(() => status("")); });
$("#zoomOut").addEventListener("click", () => { zoom = Math.max(0.5, zoom / 1.25); withBusy("縮放中…", loadPage).then(() => status("")); });
$("#undo").addEventListener("click", () => undoRedo("undo"));
$("#redo").addEventListener("click", () => undoRedo("redo"));
$("#download").addEventListener("click", download);
$("#filter").addEventListener("input", renderList);
$("#editForm").addEventListener("submit", apply);
$("#resetRange").addEventListener("click", () => { if (selected) { setRange(selected.bbox); renderOverlay(); } });

let planTimer = 0;
$("#eText").addEventListener("input", () => { renderOverlay(); clearTimeout(planTimer); planTimer = window.setTimeout(updatePlan, 250); });
for (const id of ["eSize", "eX0", "eY0", "eX1", "eY1"]) $(`#${id}`).addEventListener("input", renderOverlay);
for (const id of ["eColor", "eBg"]) {
  $(`#${id}`).addEventListener("input", () => { const c = fromHex($<HTMLInputElement>(`#${id}`).value); if (c) $<HTMLInputElement>(`#${id}Pick`).value = toHex(c); renderOverlay(); });
  $(`#${id}Pick`).addEventListener("input", () => { $<HTMLInputElement>(`#${id}`).value = $<HTMLInputElement>(`#${id}Pick`).value; renderOverlay(); });
}
window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
let resizeTimer = 0;
window.addEventListener("resize", () => { if (!pageCount) return; clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => loadPage(), 300); });
window.addEventListener("keydown", (e) => {
  if (!pageCount || (e.target as HTMLElement).closest("input, textarea")) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoRedo(e.shiftKey ? "redo" : "undo"); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); undoRedo("redo"); }
});
