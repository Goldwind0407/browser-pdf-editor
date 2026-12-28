import type { Rect } from "../core/engine";
import { arrivedWithHandoff, carryOnLanguageSwitch, takeHandoff } from "../handoff";
import { rememberCarry, takeCarry } from "./edit/lang-carry";
import type { Mode } from "../i18n/types";
import { addObj, constrainShape, layer, mode, modePanel, opts, renderModePanel, rgb, setMode, shapePreviewSvg, toPage } from "./edit/annot";
import { apply, download, saveAll, undoRedo } from "./edit/apply";
import { displayScale, loadPage, openFile, reload } from "./edit/file";
import { closeFind, deselectAfterReplace, findBar, type FindHit, findInput, findQuery, hitIndex, hits, openFind, replaceHit, replaceInput, replaceParts, runSearch, stepHit } from "./edit/find";
import { autosizeInline, closeInline, commitInline, inlineEl, inlineFor, settle, styleInline } from "./edit/inline";
import { goPage, showKeys } from "./edit/keys";
import { deleteSelected, nudgeSelected, renderObjects } from "./edit/objects";
import { checkOverlap, discardPanelChanges, fitLines, hasPendingWork, keepUnapplied, lineToggle, paraToggle, pushToggle, setRange, updatePlan } from "./edit/panel";
import { hidePreview, schedulePreview } from "./edit/preview";
import { pickScanLocalFont, recognizePage, scanRunning, showScanAsk } from "./edit/scan";
import { renderList, renderOverlay, setSideTab, SIDE_KEY } from "./edit/side";
import { rememberSignature, signatureImage, signatureSize } from "./edit/sign";
import { boxLeft, engine, LINE_MODE_KEY, PARA_MODE_KEY, PUSH_KEY, S } from "./edit/state";
import { commitText, openTextBox, textCommitting } from "./edit/textbox";
import { $, a, fromHex, h, locale, MODE_ORDER, round1, SCAN_LANG_DEFAULT, status, t, toHex, withBusy } from "./edit/ui";
import { readImage } from "./img-util";

// 按過「先不用」之後：點到圖片裡（掃描頁的任何地方、混合頁的圖片上）再問一次
$("#pageBox").addEventListener("click", (e) => {
  if (mode !== "edit" || !S.scanPending || !S.scanAsked || scanRunning || S.busy || (S.scanMixed ? S.scanAutoMixed : S.scanAuto)) return;
  if ((e.target as HTMLElement).closest(".box, .inline-layer *, .obj-layer *")) return;
  const r = $("#pageBox").getBoundingClientRect(), sc = displayScale();
  const x = (e.clientX - r.left) / sc, y = (e.clientY - r.top) / sc;
  if (!S.scanMixed) { showScanAsk(); return; }
  void engine.imageBoxes(S.pageIndex).then(imgs => { if (imgs.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) showScanAsk(); });
});
$<HTMLSelectElement>("#scanLang").value = SCAN_LANG_DEFAULT[locale];
$("#scanRun").addEventListener("click", () => { void recognizePage(); });
$("#scanStyle").addEventListener("change", () => {
  const sel = $<HTMLSelectElement>("#scanStyle");
  // 「電腦上的字型…」：先維持原本的選擇，挑好字型才換過去
  if (sel.value === "local") { sel.value = S.scanStyle; void pickScanLocalFont(); return; }
  document.getElementById("scanLocalBox")?.remove();
  S.scanStyle = sel.value;
  void updatePlan();
});
for (const ev of ["pointerdown", "keydown", "focusin"]) document.addEventListener(ev, (e) => {
  const el = e.target as Element | null;
  if (el?.closest?.("#editForm")) S.lastInPanel = true;
  else if (inlineEl && el === inlineEl) S.lastInPanel = false;
}, true);

// 點編輯框以外的地方（側邊面板、其他文字框除外）= 套用
document.addEventListener("pointerdown", (e) => {
  const target = e.target as HTMLElement;
  if (!inlineEl || inlineEl.contains(target) || $("#editPanel").contains(target) || target.closest(".box, .span-item, .inline-grip, .inline-move, .fit-size")) return;
  // 按「上一步／下一步」= 放棄還沒套用的直接編輯（不是先套用再復原）
  if (target.closest("#undo, #redo")) return;
  commitInline();
}, true);
// 點文字方塊以外的地方 = 完成
document.addEventListener("pointerdown", (e) => {
  const target = e.target as HTMLElement;
  if (!S.textBox || S.textBox.el.contains(target) || modePanel.contains(target)) return;
  commitText();
}, true);
layer.addEventListener("pointerdown", (e) => {
  if (mode === "edit" || e.button > 0 || S.textBox || textCommitting) return;
  e.preventDefault();
  layer.setPointerCapture(e.pointerId);
  const start = toPage(e);
  S.drag = { start };
  const s = displayScale();
  if (mode === "draw") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ink-preview");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("fill", "none"); line.setAttribute("stroke", opts.penColor);
    line.setAttribute("stroke-width", String(opts.penWidth * s)); line.setAttribute("stroke-linecap", "round"); line.setAttribute("stroke-linejoin", "round");
    svg.append(line); layer.append(svg);
    S.drag.path = [start]; S.drag.svg = line;
    line.setAttribute("points", `${start[0] * s},${start[1] * s}`);
  } else if (mode === "shape") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ink-preview shape-preview");
    layer.append(svg);
    S.drag.shapeSvg = svg;
  } else if (mode !== "text") {
    S.drag.box = h("div", { class: `drag-rect ${mode}` });
    layer.append(S.drag.box);
  }
});
layer.addEventListener("pointermove", (e) => {
  if (!S.drag) return;
  const p = toPage(e), s = displayScale();
  if (S.drag.path && S.drag.svg) {
    const last = S.drag.path[S.drag.path.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.8) return;
    S.drag.path.push(p);
    S.drag.svg.setAttribute("points", S.drag.path.map(q => `${q[0] * s},${q[1] * s}`).join(" "));
  } else if (S.drag.shapeSvg) {
    S.drag.shapeSvg.innerHTML = shapePreviewSvg(opts.shapeKind, S.drag.start, constrainShape(opts.shapeKind, S.drag.start, p, e.shiftKey), s);
  } else if (S.drag.box) {
    const [x0, y0] = S.drag.start;
    Object.assign(S.drag.box.style, { left: `${Math.min(x0, p[0]) * s}px`, top: `${Math.min(y0, p[1]) * s}px`, width: `${Math.abs(p[0] - x0) * s}px`, height: `${Math.abs(p[1] - y0) * s}px` });
  }
});
layer.addEventListener("pointercancel", () => { S.drag?.box?.remove(); S.drag?.svg?.parentElement?.remove(); S.drag?.shapeSvg?.remove(); S.drag = null; });
layer.addEventListener("pointerup", async (e) => {
  if (!S.drag) return;
  const d = S.drag; S.drag = null;
  const end = toPage(e);
  const rect: Rect = [Math.min(d.start[0], end[0]), Math.min(d.start[1], end[1]), Math.max(d.start[0], end[0]), Math.max(d.start[1], end[1])];
  const isClick = rect[2] - rect[0] < 4 && rect[3] - rect[1] < 4;
  const cleanup = () => { d.box?.remove(); d.svg?.parentElement?.remove(); d.shapeSvg?.remove(); };
  if (mode === "text") { openTextBox(d.start[0], d.start[1]); return; }
  if (mode === "draw") { await addObj({ kind: "ink", paths: [d.path!], color: rgb(opts.penColor), width: opts.penWidth }); cleanup(); return; }
  if (mode === "image" || mode === "sign") {
    const img = mode === "image" ? S.image : await signatureImage();
    if (!img) { cleanup(); status(mode === "image" ? a.needImage : a.needSignature, "error"); return; }
    const ar = img.height / img.width;
    let r: Rect;
    if (isClick) {
      // 點一下：預設大小（簽名跟著內文字級，見 signatureSize；圖片寬 220 pt），以點的位置為中心
      const [w, hh] = mode === "sign" ? signatureSize(ar) : (() => { const w0 = Math.min(220, S.pageW * 0.6, S.pageH * 0.4 / ar); return [w0, w0 * ar]; })();
      r = [d.start[0] - w / 2, d.start[1] - hh / 2, d.start[0] + w / 2, d.start[1] + hh / 2];
    } else {
      // 拖出來的框裡等比例放入；框很扁（只往旁邊拖）時改照寬度放，不會小到看不見
      const bw = rect[2] - rect[0], bh = rect[3] - rect[1];
      const w = bh < 16 ? bw : Math.min(bw, bh / ar), hh = w * ar;
      r = [rect[0], rect[1], rect[0] + w, rect[1] + hh];
    }
    // 整個放在頁面裡（點在邊緣附近時不會有一半跑到頁面外、看起來貼在邊上）
    const dx = Math.max(0, -r[0]) - Math.max(0, r[2] - S.pageW), dy = Math.max(0, -r[1]) - Math.max(0, r[3] - S.pageH);
    r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
    await addObj({ kind: "image", rect: r, bytes: img.bytes });
    if (mode === "sign") S.signedOnce = true;
    if (mode === "sign" && opts.sigRemember && opts.sigTab !== "saved") rememberSignature(img);
    cleanup();
    return;
  }
  if (mode === "shape") {
    const b = constrainShape(opts.shapeKind, d.start, end, e.shiftKey);
    if (Math.hypot(b[0] - d.start[0], b[1] - d.start[1]) < 4) { cleanup(); return; }
    await addObj({ kind: "shape", shape: opts.shapeKind, a: d.start, b, color: rgb(opts.shapeColor), width: opts.shapeWidth });
    cleanup();
    return;
  }
  if (isClick) { cleanup(); return; }
  // 螢光筆、白底、塗黑只往旁邊拖（幾乎沒有高度）：當成畫過一行字，給一行的高度
  if (rect[3] - rect[1] < 6) { const cy = (rect[1] + rect[3]) / 2; rect[1] = Math.max(0, cy - 7); rect[3] = Math.min(S.pageH, cy + 7); }
  if (mode === "highlight") await addObj({ kind: "rect", rect, color: rgb(opts.hlColor), opacity: 0.45, multiply: true });
  else if (mode === "whiteout") await addObj({ kind: "rect", rect, color: [1, 1, 1] });
  else if (mode === "redact") await addObj({ kind: "redact", rects: [rect] });
  cleanup();
});
for (const b of document.querySelectorAll<HTMLButtonElement>("#modebar [data-mode]")) b.addEventListener("click", () => setMode(b.dataset.mode as Mode));

// 工具列放不下時（手機）可以左右捲：在還有按鈕的那一側顯示淡出＋箭頭，點箭頭捲過去
{
  const wrap = $("#modebarWrap"), bar = $("#modebar");
  const update = () => {
    const max = bar.scrollWidth - bar.clientWidth;
    wrap.classList.toggle("more-left", bar.scrollLeft > 4);
    wrap.classList.toggle("more-right", max - bar.scrollLeft > 4);
  };
  bar.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  new ResizeObserver(update).observe(bar);
  for (const b of wrap.querySelectorAll<HTMLButtonElement>(".mb-more"))
    b.addEventListener("click", () => bar.scrollBy({ left: (b.classList.contains("left") ? -1 : 1) * bar.clientWidth * 0.7, behavior: "smooth" }));
  // 選到的模式按鈕被擋住時，捲到看得見
  // （只捲工具列本身；scrollIntoView 會連整個網頁一起捲）
  bar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>(".mode-btn");
    if (!btn) return;
    const pad = 36, left = btn.offsetLeft, right = left + btn.offsetWidth; // .modebar 是 position: relative，offsetLeft 以它的內容為準
    if (left - pad < bar.scrollLeft) bar.scrollTo({ left: left - pad, behavior: "smooth" });
    else if (right + pad > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: right + pad - bar.clientWidth, behavior: "smooth" });
  });
}
// 點頁面其他地方：取消選取
document.addEventListener("pointerdown", (e) => {
  if (S.selectedObj === null || (e.target as HTMLElement).closest(".obj-box")) return;
  S.selectedObj = null;
  renderObjects();
}, true);
window.addEventListener("keydown", (e) => {
  if (S.selectedObj === null || (e.key !== "Delete" && e.key !== "Backspace")) return;
  const tag = (document.activeElement?.tagName ?? "").toLowerCase();
  if (tag === "input" || tag === "textarea" || (document.activeElement as HTMLElement | null)?.isContentEditable) return;
  e.preventDefault();
  deleteSelected();
});

// ---------------- 事件 ----------------
const pick = (input: HTMLInputElement) => input.addEventListener("change", () => { if (input.files?.[0]) openFile(input.files[0]); input.value = ""; });
pick($<HTMLInputElement>("#file"));
pick($<HTMLInputElement>("#file2"));
// 從首頁或上一個工具帶檔案過來：直接開啟
if (arrivedWithHandoff()) takeHandoff().then(async files => {
  const f = files?.find(x => /\.pdf$/i.test(x.name) || x.type === "application/pdf");
  const carried = takeCarry();
  if (!f) return;
  await openFile(f, true);
  if (S.fileName !== f.name) return;
  // 換語言帶過來、還沒下載的修改：離開前照樣提醒；之前的步驟不能「上一步」了，說一聲（見 edit/lang-carry.ts）
  if (carried.dirty) S.dirty = true;
  if (carried.history) status(t.carriedNoUndo);
});
window.addEventListener("sfp-carried", () => { S.dirty = false; }); // 檔案帶走了，離開時不再提醒
// 換語言：把目前的 PDF（含還沒下載的修改）帶到新語言的編輯器，檔名不變
carryOnLanguageSwitch(() => {
  if ($("#editor").hidden) return null;
  return (async () => {
    await settle();
    const bytes = await withBusy(t.generating, saveAll);
    rememberCarry({ dirty: S.dirty, history: (await engine.state()).canUndo });
    return [new File([bytes as Uint8Array<ArrayBuffer>], S.fileName, { type: "application/pdf" })];
  })();
});
for (const ev of ["dragover", "drop"]) window.addEventListener(ev, (e) => e.preventDefault());
// 拖進來的檔案：PDF → 開啟；圖片 → 放到頁面上（滑鼠放開的位置）；其他 → 提示
window.addEventListener("drop", async (e) => {
  const ev = e as DragEvent;
  const f = ev.dataTransfer?.files[0];
  if (!f) return;
  const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  if (isPdf || !S.pageCount) { openFile(f); return; }
  const isImage = f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i.test(f.name);
  if (!isImage) { status(t.errNotPdf, "error"); return; }
  try {
    const img = await readImage(f);
    if (S.image) URL.revokeObjectURL(S.image.url);
    S.image = { ...img, url: URL.createObjectURL(new Blob([img.bytes as Uint8Array<ArrayBuffer>])) };
  } catch { status(a.errImage, "error"); return; }
  await settle();
  if (mode !== "image") await setMode("image"); else renderModePanel();
  // 放開的位置換成頁面座標；不在頁面上就放在頁面中央
  const box = $("#pageBox").getBoundingClientRect(), s = displayScale();
  const inside = ev.clientX >= box.left && ev.clientX <= box.right && ev.clientY >= box.top && ev.clientY <= box.bottom;
  const [cx, cy] = inside ? [(ev.clientX - box.left) / s, (ev.clientY - box.top) / s] : [S.pageW / 2, S.pageH / 2];
  const w = Math.min(220, S.pageW * 0.6), hh = w * S.image.height / S.image.width;
  const x0 = Math.max(0, Math.min(S.pageW - w, cx - w / 2)), y0 = Math.max(0, Math.min(S.pageH - hh, cy - hh / 2));
  await addObj({ kind: "image", rect: [x0, y0, x0 + w, y0 + hh], bytes: S.image.bytes });
});
const drop = $("#drop");
drop.addEventListener("dragenter", () => drop.classList.add("over"));
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", () => drop.classList.remove("over"));
setSideTab((() => { try { return localStorage.getItem(SIDE_KEY) === "text" ? "text" : "pages"; } catch { return "pages"; } })());
$("#tabPages").addEventListener("click", () => setSideTab("pages"));
$("#tabText").addEventListener("click", () => setSideTab("text"));
$("#page").addEventListener("change", (e) => { S.pageIndex = Number((e.target as HTMLSelectElement).value); S.selected = null; reload(t.loadingPage); });
$("#prev").addEventListener("click", () => { if (S.pageIndex > 0) { S.pageIndex--; S.selected = null; reload(t.loadingPage); } });
$("#next").addEventListener("click", () => { if (S.pageIndex < S.pageCount - 1) { S.pageIndex++; S.selected = null; reload(t.loadingPage); } });
$("#zoomIn").addEventListener("click", () => { S.zoom = Math.min(3, S.zoom * 1.25); reload(t.zooming); });
$("#zoomOut").addEventListener("click", () => { S.zoom = Math.max(0.5, S.zoom / 1.25); reload(t.zooming); });
$("#fitWidth").addEventListener("click", () => { S.zoom = 1; reload(t.zooming); });
$("#undo").addEventListener("click", () => undoRedo("undo"));
$("#redo").addEventListener("click", () => undoRedo("redo"));
$("#download").addEventListener("click", download);
$("#filter").addEventListener("input", renderList);
$("#editForm").addEventListener("submit", apply);
$("#resetRange").addEventListener("click", () => { if (S.selected) { setRange(S.selected.bbox); fitLines(); renderOverlay(); } });

let planTimer = 0;
// 側邊文字框按 Esc：放棄還沒套用的修改（文字、字級回到原本的樣子）
$("#eText").addEventListener("keydown", (e) => {
  const k = e as KeyboardEvent;
  // Ctrl+Enter：和頁面上的編輯框一樣直接套用
  if (k.key === "Enter" && (k.ctrlKey || k.metaKey) && S.selected) { e.preventDefault(); $<HTMLFormElement>("#editForm").requestSubmit(); return; }
  if (k.key !== "Escape" || !S.selected) return;
  e.preventDefault();
  if (S.sizeTouched) { $<HTMLInputElement>("#eSize").value = String(round1(S.selected.size)); S.sizeTouched = false; }
  discardPanelChanges();
  $("#editError").textContent = "";
  const panel = $<HTMLTextAreaElement>("#eText");
  panel.value = S.panelOriginal;
  panel.dispatchEvent(new Event("input")); // 頁面上的編輯框也跟著回去
  closeInline();
  status("");
});
$("#eText").addEventListener("input", () => { hidePreview(); if (inlineEl && inlineEl.value !== $<HTMLTextAreaElement>("#eText").value) { inlineEl.value = $<HTMLTextAreaElement>("#eText").value; autosizeInline(); } fitLines(); renderOverlay(); clearTimeout(planTimer); planTimer = window.setTimeout(updatePlan, 250); schedulePreview(); });
// 要排在最前面：下面的 fitLines 看它決定用哪個字級算「會往下移多少」（以前第一下是用舊字級算的，什麼都沒說）
$("#eSize").addEventListener("input", () => { S.sizeTouched = true; });
for (const id of ["eSize", "eColor", "eColorPick", "eBg", "eBgPick"]) $(`#${id}`).addEventListener("input", () => { styleInline(); schedulePreview(); });
for (const id of ["eSize", "eX0", "eY0", "eX1", "eY1"]) $(`#${id}`).addEventListener("input", () => { if (id === "eSize") fitLines(); else checkOverlap(); renderOverlay(); });
// 面板改了範圍右緣：直接編輯的框跟著變寬／變窄（自動換行）
$("#eX1").addEventListener("input", () => {
  const x1 = parseFloat($<HTMLInputElement>("#eX1").value);
  if (!inlineEl || !inlineFor || !(x1 > boxLeft(inlineFor))) return;
  S.inlineW = x1 - boxLeft(inlineFor);
  autosizeInline();
});
for (const id of ["eColor", "eColorPick"]) $(`#${id}`).addEventListener("input", () => { S.colorTouched = true; });
for (const id of ["eBg", "eBgPick"]) $(`#${id}`).addEventListener("input", () => { S.bgTouched = true; });
pushToggle.checked = S.pushDown;
pushToggle.addEventListener("change", () => {
  S.pushDown = pushToggle.checked;
  try { localStorage.setItem(PUSH_KEY, S.pushDown ? "1" : "0"); } catch { /* 無痕模式等 */ }
  fitLines(); renderOverlay(); schedulePreview();
});
lineToggle.checked = S.lineMode;
paraToggle.checked = S.paraMode;
paraToggle.disabled = !S.lineMode;
lineToggle.addEventListener("change", async () => {
  if (await keepUnapplied(lineToggle)) return;
  S.lineMode = lineToggle.checked;
  paraToggle.disabled = !S.lineMode;
  try { localStorage.setItem(LINE_MODE_KEY, S.lineMode ? "1" : "0"); } catch { /* 無痕模式等 */ }
  S.selected = null;
  if (S.pageCount) reload(t.loadingPage);
});
paraToggle.addEventListener("change", async () => {
  if (await keepUnapplied(paraToggle)) return;
  S.paraMode = paraToggle.checked;
  try { localStorage.setItem(PARA_MODE_KEY, S.paraMode ? "1" : "0"); } catch { /* 無痕模式等 */ }
  S.selected = null;
  if (S.pageCount) reload(t.loadingPage);
});
for (const id of ["eColor", "eBg"]) {
  $(`#${id}`).addEventListener("input", () => { const c = fromHex($<HTMLInputElement>(`#${id}`).value); if (c) $<HTMLInputElement>(`#${id}Pick`).value = toHex(c); renderOverlay(); });
  $(`#${id}Pick`).addEventListener("input", () => { $<HTMLInputElement>(`#${id}`).value = $<HTMLInputElement>(`#${id}Pick`).value; renderOverlay(); });
}
// 點站內的連結離開（站名、其他工具）：先在頁面上問一次。
// 瀏覽器自己的離開提醒（beforeunload）要使用者在這一頁操作過才會出現：換語言帶過來、還沒點過頁面時不會跳出來
let leaving = 0;
document.addEventListener("click", (e) => {
  if (!hasPendingWork() || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
  if (!confirm(t.leaveUnsaved)) { e.preventDefault(); return; }
  leaving = Date.now(); // 問過了：瀏覽器的提醒不要再跳一次
});
window.addEventListener("beforeunload", (e) => { if (hasPendingWork() && Date.now() - leaving > 3000) { e.preventDefault(); e.returnValue = ""; } });
let resizeTimer = 0;
window.addEventListener("resize", () => { if (!S.pageCount) return; clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => loadPage(), 300); });
window.addEventListener("keydown", (e) => {
  if (!S.pageCount || $("#editor").hidden || e.defaultPrevented) return;
  const mod = e.ctrlKey || e.metaKey;
  // 縮放：在輸入框裡也可以用（否則瀏覽器會把整個網頁放大）
  if (mod && !e.altKey && (e.key === "=" || e.key === "+")) { e.preventDefault(); $("#zoomIn").click(); return; }
  if (mod && !e.altKey && (e.key === "-" || e.key === "_")) { e.preventDefault(); $("#zoomOut").click(); return; }
  if (mod && !e.altKey && e.key === "0") { e.preventDefault(); $("#fitWidth").click(); return; }
  if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
  if (document.querySelector("dialog[open]")) return;
  if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); undoRedo(e.shiftKey ? "redo" : "undo"); return; }
  if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); undoRedo("redo"); return; }
  if (mod || e.altKey) return;
  // 方向鍵微調選取的物件（簽名、圖片…）：一次 1 pt，按住 Shift 一次 10 pt
  const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
  if (arrow && S.selectedObj !== null) { e.preventDefault(); nudgeSelected(arrow[0] * (e.shiftKey ? 10 : 1), arrow[1] * (e.shiftKey ? 10 : 1)); return; }
  if (e.key === "PageDown") { e.preventDefault(); goPage(S.pageIndex + 1); }
  else if (e.key === "PageUp") { e.preventDefault(); goPage(S.pageIndex - 1); }
  else if (e.key === "Home") { e.preventDefault(); goPage(0); }
  else if (e.key === "End") { e.preventDefault(); goPage(S.pageCount - 1); }
  else if (/^[1-9]$/.test(e.key) && MODE_ORDER[Number(e.key) - 1]) { e.preventDefault(); setMode(MODE_ORDER[Number(e.key) - 1]); }
  else if (e.key === "Escape") {
    if (S.selectedObj !== null) { S.selectedObj = null; renderObjects(); }
    else if (mode !== "edit" && !S.textBox) setMode("edit");
  }
  else if (e.key === "?") { e.preventDefault(); showKeys(); }
});
$("#keysBtn").addEventListener("click", showKeys);

findInput.addEventListener("input", () => { S.findDirty = true; clearTimeout(S.findTimer); S.findTimer = window.setTimeout(() => runSearch(), 250); });
findInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); }
  else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
});
replaceInput.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closeFind(); } else if (e.key === "Enter") { e.preventDefault(); $("#replaceOne").click(); } });
$("#findPrev").addEventListener("click", () => stepHit(-1));
$("#findNext").addEventListener("click", () => stepHit(1));
$("#findClose").addEventListener("click", closeFind);
$("#findBtn").addEventListener("click", () => (findBar.hidden ? openFind() : closeFind()));
$("#replaceOne").addEventListener("click", async () => {
  clearTimeout(S.findTimer); // 打字後還沒跑的延遲搜尋不要在取代途中才跑
  if (S.findDirty || findInput.value !== findQuery) await runSearch();
  const hh = hits[hitIndex];
  if (!hh) return;
  // 跨行的結果一個字一行、各自是一筆修改：包成一組，上一步一次還原
  await engine.beginGroup();
  const r = await (hh.parts && !hh.para ? replaceParts(hh, replaceInput.value) : replaceHit(hh, hh.match, replaceInput.value)).finally(() => engine.endGroup());
  if (r === true) deselectAfterReplace();
  await runSearch();
  if (r === "count") status(t.spacedSameCount, "error");
  else if (r === "para") status(t.crossLineNeedsPara, "error");
  else if (!r) status(t.replacedAll(0, 1), "error");
});
$("#replaceAll").addEventListener("click", async () => {
  clearTimeout(S.findTimer); // 打字後還沒跑的延遲搜尋不要在取代途中才跑
  if (S.findDirty || findInput.value !== findQuery) await runSearch();
  const todo = [...hits];
  if (!todo.length) return;
  const from = findQuery, to = replaceInput.value;
  let ok = 0, failed = 0, spaced = false, needPara = false;
  // 同一行的幾處一次換完（換了一處，這一行的文字就變了，同一行的其他筆會找不回來）；由後往前做，前面的位置不受影響
  const groups: FindHit[][] = [];
  for (const hh of todo) {
    const last = groups[groups.length - 1];
    if (!hh.parts && last && !last[0].parts && last[0].page === hh.page && last[0].id === hh.id && last[0].text === hh.text) last.push(hh);
    else groups.push([hh]);
  }
  let done = 0;
  // 全部取代是一個動作：上一步一次還原全部（以前一行一行復原，要按好幾次）
  await engine.beginGroup();
  try {
    for (let k = groups.length - 1; k >= 0; k--) {
      const g = groups[k];
      done += g.length;
      status(t.replacing(done, todo.length));
      if (g[0].parts && !g[0].para) {
        const r = await replaceParts(g[0], to);
        if (r === true) ok++; else { failed++; if (r === "count") spaced = true; }
      } else {
        const r = await replaceHit(g[0], g[0].match || from, to, g.length);
        if (r === true) ok += g.length; else { failed += g.length; if (r === "para") needPara = true; }
      }
    }
  } finally { await engine.endGroup(); }
  if (ok) deselectAfterReplace();
  await runSearch();
  status(t.replacedAll(ok, failed) + (spaced ? " " + t.spacedSameCount : "") + (needPara ? " " + t.crossLineNeedsPara : ""), failed ? "error" : "ok");
});
// Ctrl+F／Cmd+F：編輯器開著時開自己的尋找列；Ctrl+H：直接到「取代為」
document.addEventListener("keydown", (e) => {
  if (!S.pageCount || $("#editor").hidden) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === "f" || k === "h")) { e.preventDefault(); openFind(k === "h"); }
});
