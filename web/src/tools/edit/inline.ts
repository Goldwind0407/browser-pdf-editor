/** 編輯器：選取文字、直接在頁面上編輯 */
import { EngineCallError } from "../../core/client";
import type { RGB, Span, TextBlock } from "../../core/engine";
import { matchCatalog } from "../../core/fontname";
import { hanRegionOf } from "../../core/script-hint";
import { HAN_FALLBACK } from "../../i18n";
import { apply } from "./apply";
import { displayScale, statusExtra } from "./file";
import { getCatalog } from "./fonts";
import { startMove } from "./move";
import { checkOverlap, discardPanelChanges, fitLines, keepsPanelChanges, planSoon, readRange, setColor, setDetectedBg, setRange, showEditor, updatePlan } from "./panel";
import { hidePreview, schedulePreview } from "./preview";
import { styleFallback } from "./preview-font";
import { findMoved } from "./reselect";
import { ensureLook, isScan, SCAN_CSS } from "./scan";
import { hasPendingEdit, inlineMayWrap, layoutLikeInline, wrappedLines } from "./inline-layout";
import { renderList, renderOverlay } from "./side";
import { boxLeft, engine, isPara, S, vertOf } from "./state";
import { $, fitSize, FONT_BASE, fromHex, h, LINE_HEIGHT, locale, round1, status, t, toHex } from "./ui";

// ---------------- 選取與編輯 ----------------
export async function select(s: Span, scroll = false) {
  hidePreview();
  S.selected = s;
  showEditor(s);
  if (isScan(s)) {
    // 掃描行：量原字的樣子（紙色、字色）
    await ensureLook(s);
    if (S.selected !== s) return;
    if (s.scan.look) { setColor("eBg", s.scan.look.paper); setColor("eColor", s.scan.look.ink); }
  } else {
    const bg = await engine.detectBackground(S.pageIndex, s.bbox);
    if (S.selected !== s) return;
    setDetectedBg(bg);
  }
  await updatePlan();
  renderOverlay(); renderList();
  if (scroll) {
    const scale = displayScale();
    $("#canvasWrap").scrollTo({ top: Math.max(0, s.bbox[1] * scale - 120), behavior: "smooth" });
  }
}

// ---------------- 直接在頁面上編輯（點文字就在原位置輸入） ----------------
export let inlineEl: HTMLTextAreaElement | null = null;
export let inlineFor: Span | null = null;
export let inlineOriginal = "";

export let committing: Promise<void> | null = null;
/** 有直接編輯還在套用中時，先等它做完（換頁、下載、復原前呼叫） */
export const settle = () => committing ?? Promise.resolve();

/** 點文字：先把正在編輯的那段套用掉，再在新位置打開編輯框 */
export async function activate(s: Span, clientX?: number, scroll = false, clientY?: number) {
  if (inlineEl && inlineFor && inlineFor.id === s.id && inlineFor.text === s.text) return;
  if (inlineEl) {
    const was = { origin: s.origin, text: s.text };
    await commitInline();
    // 套用後頁面重新載入，區塊 id 可能變了：用位置與文字找回同一段
    s = findMoved(S.spans, was) ?? s;
    if (inlineEl) return; // 套用失敗：留在原本的編輯框
  }
  // 側邊改了還沒套用、又點同一段：打開編輯框，側邊的修改照舊（見 keepsPanelChanges）
  const keep = keepsPanelChanges(s);
  if (!keep) await select(s, scroll);
  if (!S.selected) return;
  openInline(S.selected, clientX, clientY);
  if (keep) { inlineOriginal = S.panelOriginal; schedulePreview(); }
}

/** PDF 字型名稱 → CSS 字型清單（電腦上有同名字型就會用它，外觀最接近） */
const catalogFaces = new Map<string, string>();
const SYMBOL_FAMILY = /^(Symbol|Wingdings[ -]?\d?|Webdings|ZapfDingbats|ZapfDingbatsITC|Marlett|MT ?Extra)$/i;
export function cssFamilies(s: Span): string {
  if (isScan(s)) return (s.scan.css ? `"${s.scan.css}", ` : "") + SCAN_CSS[s.scan.kind ?? "sans"];
  const names = new Set<string>();
  for (const raw of [s.realName, s.baseFont]) {
    if (!raw) continue;
    // 「Times New Roman」的 Roman 是名稱的一部分，不是字重（Times-Roman 才是）
    const n = raw.replace(/^[A-Z]{6}\+/, "").replace(/,.*$/, "")
      .replace(/[-_ ](Regular|Bold|Italic|Oblique|BoldItalic|BoldOblique|Medium|Light)$/i, "").replace(/(?<!New)[-_ ]Roman$/i, "").replace(/(PS)?MT$/, "").trim();
    // 符號字型（Symbol、Wingdings…）不拿來顯示：英文字母會畫成希臘字母或圖示
    if (n && !SYMBOL_FAMILY.test(n)) { names.add(n); names.add(n.replace(/([a-z])([A-Z])/g, "$1 $2")); }
  }
  const cat = catalogFaces.get(s.realName ?? s.baseFont);
  const list = [...(cat ? [cat] : []), ...names].map(n => `"${n.replace(/"/g, "")}"`);
  const region = hanRegionOf([s.text ?? ""], []) ?? S.pageHan ?? HAN_FALLBACK[locale];
  return [...list, ...styleFallback(s.kind, region), getComputedStyle(document.documentElement).fontFamily].join(", ");
}
/** 原文是網站有提供的開源字型 → 載入同一套給編輯框用 */
async function loadCatalogCss(s: Span) {
  const key = s.realName ?? s.baseFont;
  if (catalogFaces.has(key)) return;
  const face = matchCatalog(key, await getCatalog()) ?? matchCatalog(s.baseFont, await getCatalog());
  if (!face) return;
  const family = `pdfcat-${face.file.replace(/\W/g, "")}`;
  try {
    const ff = new FontFace(family, `url(${FONT_BASE}${face.file})`);
    document.fonts.add(await ff.load());
    catalogFaces.set(key, family);
    styleInline();
  } catch { /* 載不到就用系統字型 */ }
}

export function styleInline() {
  const s = inlineFor, ta = inlineEl;
  if (!s || !ta) return;
  const scale = displayScale();
  const size = parseFloat($<HTMLInputElement>("#eSize").value) || s.size;
  const k = size / s.size;
  const fg = fromHex($<HTMLInputElement>("#eColor").value) ?? s.color;
  const bg = fromHex($<HTMLInputElement>("#eBg").value) ?? [1, 1, 1];
  // 讓第一行的基線剛好落在原文的基線：上緣 = 基線 − 行內基線位置（字的上下高度取自原文外框）
  // 段落：外框是整段，下緣改用字級估；行距用段落原本的行距，首行縮排用 text-indent
  const v = vertOf(s);
  if (v) {
    // 直書：一欄由上往下，字距＝原本的字距（跟著字級縮放），第一個字的上緣對齊原本第一個字
    const colW = size * LINE_HEIGHT;
    Object.assign(ta.style, {
      writingMode: "vertical-rl", textOrientation: "upright",
      left: `${(v.cx - colW / 2) * scale}px`, top: `${s.bbox[1] * scale}px`,
      fontSize: `${size * scale}px`, lineHeight: `${colW * scale}px`, fontFamily: cssFamilies(s),
      fontWeight: s.bold ? "700" : "400", fontStyle: s.italic ? "italic" : "normal",
      color: toHex(fg as RGB), background: toHex(bg as RGB), caretColor: toHex(fg as RGB),
      letterSpacing: `${Math.max(0, v.step * k - size) * scale}px`,
      minWidth: "0px", minHeight: `${(s.bbox[3] - s.bbox[1]) * scale}px`,
    });
    autosizeInline();
    return;
  }
  const p = isPara(s) ? s.para! : null;
  const asc = (s.origin[1] - s.bbox[1]) * k, desc = p ? size * 0.22 : (s.bbox[3] - s.origin[1]) * k;
  const lh = p ? p.lineHeight * k : size * LINE_HEIGHT;
  const baseline = (lh - (asc + desc)) / 2 + asc;
  const x0 = boxLeft(s);
  Object.assign(ta.style, {
    left: `${x0 * scale}px`, top: `${(s.origin[1] - baseline) * scale}px`,
    fontSize: `${size * scale}px`, lineHeight: `${lh * scale}px`, fontFamily: cssFamilies(s),
    fontWeight: s.bold ? "700" : "400", fontStyle: s.italic ? "italic" : "normal",
    color: toHex(fg as RGB), background: toHex(bg as RGB),
    // 預覽實際結果時字是透明的，游標顏色要另外設，否則跟著消失
    caretColor: toHex(fg as RGB),
    minWidth: p ? "0px" : `${(s.bbox[2] - s.origin[0]) * scale}px`,
    boxSizing: p ? "border-box" : "",
    paddingLeft: p ? `${(p.left - x0) * scale}px` : "",
    textIndent: p ? `${(p.first - p.left) * scale}px` : "",
    textAlign: p?.justified ? "justify" : "",
  });
  // 字型設好之後才能量
  ta.style.letterSpacing = isPara(s) ? paraLetterSpacing(s, ta, size * scale) : "";
  autosizeInline();
}
/**
 * 段落編輯框的字距校正：瀏覽器字型的字寬常和 PDF 裡的不一樣（字型版本、像素取整），同樣的寬度會多放或少放一兩個字。
 * 用原本排滿的一行量瀏覽器寫出來多寬、和 PDF 裡的實際寬度比，差的平均分到每個字（letter-spacing），斷行就接近套用後的結果。
 */
function paraLetterSpacing(s: TextBlock, ta: HTMLTextAreaElement, px: number): string {
  const p = s.para!, n = p.starts.length;
  const k = n >= 3 ? 1 : 0;
  const chars = [...s.text];
  const line = chars.slice(p.starts[k], p.starts[k + 1]).join("").trimEnd();
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx || !line) return "";
  ctx.font = `${ta.style.fontStyle || "normal"} ${ta.style.fontWeight || "400"} ${px}px ${ta.style.fontFamily}`;
  const scale = displayScale(), kz = px / (s.size * scale);
  const target = (p.rights[k] - (k === 0 ? p.first : p.left)) * scale * kz;
  // 少算 1px：量的那一行常常就是最長的一行，剛好等寬時瀏覽器的小數取整會把最後一個字擠到下一行（法文段落的「et」）
  const ls = (target - 1 - ctx.measureText(line).width) / [...line].length;
  return Math.abs(ls) < px * 0.2 ? `${ls.toFixed(2)}px` : "";
}
/**
 * 自動換行的寬度（pt，從文字起點算）：使用者拉過右邊的拉桿就用拉的寬度；
 * 否則到頁面右邊界（留和左邊差不多的邊距）。直排、斜的文字不換行（null）。
 */
function wrapLimit(s: Span): number | null {
  if (isScan(s) || vertOf(s)) return null; // 掃描行、直書：一行，不自動換行
  // 段落：寬度就是段落寬（從編輯框左緣算）；拉過拉桿就用拉的寬度
  if (isPara(s)) return S.inlineW ?? s.para!.right - boxLeft(s);
  if (Math.abs(s.dir[0] - 1) > 0.01 || Math.abs(s.dir[1]) > 0.01) return null;
  if (S.inlineW !== null) return S.inlineW;
  // 左邊距用整頁最左邊的字量（不是這段自己的位置：右邊那一欄的金額離左邊很遠，用它會幾乎沒有空間、多打一位數就被換行）
  const pageLeft = S.spans.reduce((m, x) => (x.text.trim() ? Math.min(m, x.bbox[0]) : m), s.bbox[0]);
  const margin = Math.max(18, Math.min(54, pageLeft));
  // 一個數字或單字（沒有空白、不是中日韓文字）不能從中間斷開：可以伸進邊距，到離頁緣 18pt 才換行
  const v = inlineEl && inlineFor === s ? inlineEl.value : "";
  const word = !!v && !/\s/.test(v) && !/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(v);
  return Math.max(s.bbox[2] - s.origin[0], S.pageW - (word ? 18 : margin) - s.origin[0]);
}
export function autosizeInline() {
  const ta = inlineEl, s = inlineFor;
  if (!ta || !s) return;
  const scale = displayScale(), lh = parseFloat(ta.style.lineHeight);
  if (vertOf(s)) {
    // 直書：寬度一欄，高度跟著字數往下長
    ta.classList.remove("wrapping");
    ta.style.width = `${Math.max(1, ta.value.split("\n").length) * lh}px`;
    ta.style.height = "0px";
    ta.style.height = `${ta.scrollHeight + 4}px`;
    placeGrip();
    return;
  }
  const limit = wrapLimit(s);
  // 先量不換行時的寬度；超過寬度上限（或使用者拉過寬度）就固定寬度、自動換行
  ta.classList.remove("wrapping");
  ta.style.minWidth = S.inlineW !== null || isPara(s) ? "0px" : `${(s.bbox[2] - s.origin[0]) * scale}px`;
  ta.style.width = "0px";
  const natural = ta.scrollWidth + 4;
  const maxPx = limit === null ? Infinity : limit * scale;
  const wrap = S.inlineW !== null || isPara(s) || (natural > maxPx && inlineMayWrap(s));
  ta.classList.toggle("wrapping", wrap);
  ta.style.width = `${wrap ? maxPx : natural}px`;
  ta.style.height = "0px";
  ta.style.height = `${Math.max(ta.value.split("\n").length * lh, wrap ? ta.scrollHeight : 0)}px`;
  placeGrip();
}
/** 編輯框右邊的拉桿：拖拉調整寬度，文字依寬度自動換行 */
let gripEl: HTMLElement | null = null;

let moveEl: HTMLElement | null = null;
function placeGrip() {
  const ta = inlineEl, s = inlineFor;
  // 左上角的移動把手（任何方向的文字都可以移動）
  if (ta && s) {
    if (!moveEl) {
      const mv = h("div", { class: "inline-move", id: "inlineMove", title: t.moveHint, role: "button", "aria-label": t.moveHint });
      mv.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/></svg>';
      mv.addEventListener("pointerdown", (e) => { if (S.busy || !inlineFor) return; e.preventDefault(); e.stopPropagation(); startMove(inlineFor, e, mv); });
      $("#inlineLayer").append(mv);
      moveEl = mv;
    }
    Object.assign(moveEl.style, { left: `${ta.offsetLeft - 26}px`, top: `${ta.offsetTop - 4}px` });
  }
  if (!ta || !s || wrapLimit(s) === null) { gripEl?.remove(); gripEl = null; return; }
  if (!gripEl) {
    const g = h("div", { class: "inline-grip", id: "inlineGrip", title: t.resizeHint, "aria-hidden": "true" });
    g.addEventListener("pointerdown", (e) => {
      e.preventDefault(); e.stopPropagation();
      g.setPointerCapture(e.pointerId);
      const sp = inlineFor!, scale = displayScale(), left = $("#pageBox").getBoundingClientRect().left;
      const x0 = boxLeft(sp);
      g.onpointermove = (ev) => {
        const x = (ev.clientX - left) / scale;
        S.inlineW = Math.max(Math.max(sp.size, 12) * (isPara(sp) ? 3 : 1), Math.min(S.pageW - x0, x - x0));
        $<HTMLInputElement>("#eX1").value = String(round1(x0 + S.inlineW));
        if (isPara(sp)) fitLines();
        autosizeInline();
      };
      g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; g.onpointerup = null; checkOverlap(); inlineEl?.focus(); schedulePreview(); };
    });
    $("#inlineLayer").append(g);
    gripEl = g;
  }
  Object.assign(gripEl.style, { left: `${ta.offsetLeft + ta.offsetWidth + 3}px`, top: `${ta.offsetTop}px`, height: `${Math.max(16, ta.offsetHeight)}px` });
}
/** 點的位置換成游標位置（用同一個字型量每個字的寬度） */
function caretAt(ta: HTMLTextAreaElement, clientX: number, clientY?: number): number {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return ta.value.length;
  const cs = getComputedStyle(ta);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const rect = ta.getBoundingClientRect();
  if (vertOf(inlineFor) && clientY !== undefined) {
    // 直書：從上緣量第幾個字（每個字佔字級＋字距）
    const step = (parseFloat(cs.fontSize) || 1) + (parseFloat(cs.letterSpacing) || 0);
    return Math.max(0, Math.min(ta.value.length, Math.round((clientY - rect.top) / step)));
  }
  let x = clientX - rect.left;
  let line = ta.value.split("\n")[0], base = 0;
  // 段落：點在第幾行（依原本的斷行），從那一行的開頭量
  const s = inlineFor;
  if (isPara(s) && clientY !== undefined) {
    const p = s.para!, chars = [...ta.value];
    const k = Math.max(0, Math.min(p.starts.length - 1, Math.floor((clientY - rect.top) / (parseFloat(cs.lineHeight) || 1))));
    line = chars.slice(p.starts[k], p.starts[k + 1] ?? chars.length).join("");
    base = chars.slice(0, p.starts[k]).join("").length;
    x -= ((k === 0 ? p.first : p.left) - boxLeft(s)) * displayScale();
  }
  let best = line.length;
  for (let i = 0; i <= line.length; i++) {
    const w = ctx.measureText(line.slice(0, i)).width;
    const next = i < line.length ? ctx.measureText(line.slice(0, i + 1)).width : Infinity;
    if (x < (w + next) / 2) { best = i; break; }
  }
  return base + best;
}

export function openInline(s: Span, clientX?: number, clientY?: number) {
  closeInline(false);
  const ta = document.createElement("textarea");
  ta.className = "inline-edit";
  ta.spellcheck = false;
  ta.wrap = "off";
  ta.setAttribute("aria-label", t.editBlock(s.text));
  ta.title = t.inlineHint;
  ta.value = $<HTMLTextAreaElement>("#eText").value;
  inlineEl = ta; inlineFor = s; inlineOriginal = ta.value; S.inlineW = null;
  $("#inlineLayer").append(ta);
  styleInline();
  renderOverlay();
  // 編輯框要等字型檢查完才出現；這段時間使用者若已經在別的欄位打字，就不要搶走游標
  const active = document.activeElement as HTMLElement | null;
  const userMovedOn = !!active && active !== document.body && !active.closest(".box, .span-item, #pageBox");
  if (!userMovedOn) {
    ta.focus({ preventScroll: true });
    ta.scrollIntoView({ block: "nearest", inline: "nearest" }); // 留出下方浮動換頁列的空間（scroll-margin）
    const at = clientX === undefined ? ta.value.length : caretAt(ta, clientX, clientY);
    ta.setSelectionRange(at, at);
  }
  status(isScan(s) ? t.scanInline : isPara(s) ? t.paraInline : t.inlineHint, "info", true);
  loadCatalogCss(s);
  ta.addEventListener("input", (e) => {
    ta.classList.remove("error");
    const panel = $<HTMLTextAreaElement>("#eText");
    panel.value = ta.value;
    panel.dispatchEvent(new InputEvent("input", { isComposing: (e as InputEvent).isComposing }));
    autosizeInline();
  });
  ta.addEventListener("compositionend", () => planSoon());
  ta.addEventListener("compositionstart", () => hidePreview()); // 輸入法組字時用瀏覽器字型顯示
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); cancelInline(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitInline(true); }
  });
}

export function closeInline(redraw = true) {
  hidePreview();
  inlineEl?.remove();
  gripEl?.remove();
  moveEl?.remove();
  inlineEl = null; inlineFor = null; gripEl = null; moveEl = null; S.inlineW = null;
  if (redraw) renderOverlay();
}
/** 編輯框的字沒改就關掉。側邊改了字級、顏色還沒套用的話，頁面上仍要看得到真正的結果（關掉編輯框會一起拿掉預覽） */
function closeUnchanged() {
  closeInline();
  status("");
  schedulePreview(); // 側邊也沒改就不會畫
}
/** 在側邊面板按 Esc（文字、字級、顏色、範圍哪一欄都一樣）：放棄還沒套用的修改，全部回到原本的樣子 */
export function abandonPanel() {
  const s = S.selected;
  if (!s) return;
  if (S.sizeTouched) { $<HTMLInputElement>("#eSize").value = String(round1(s.size)); S.sizeTouched = false; }
  discardPanelChanges();
  if (!isScan(s)) setRange(s.bbox); // 只改了範圍時，上一行不會動到
  $("#editError").textContent = "";
  const panel = $<HTMLTextAreaElement>("#eText");
  panel.value = S.panelOriginal;
  panel.dispatchEvent(new Event("input")); // 頁面上的編輯框也跟著回去
  closeInline();
  status("");
}
export function cancelInline() {
  const panel = $<HTMLTextAreaElement>("#eText");
  panel.value = inlineOriginal;
  panel.dispatchEvent(new Event("input"));
  discardPanelChanges(); // 側邊改了還沒套用的字級、顏色也放棄，頁面上不留放大的預覽
  closeInline();
  status("");
}
/**
 * 套用直接編輯：文字變寬就把範圍右緣延伸到編輯框的寬度，再走一般的套用流程。
 * explicit：使用者在編輯框按了 Ctrl+Enter（側邊面板改過的字級、顏色也一起套用，見 hasPendingEdit）；
 * 點框外、按下載時只看文字（只在側邊改的照舊先問要不要套用）
 */
export function commitInline(explicit = false): Promise<void> {
  if (!inlineEl || !inlineFor) return Promise.resolve();
  if (committing) return committing;
  const ta = inlineEl;
  if (!hasPendingEdit(ta.value, inlineOriginal, explicit)) { closeUnchanged(); return Promise.resolve(); }
  committing = (async () => {
    const r = readRange();
    let text = ta.value, wrapped = 0;
    if (isPara(inlineFor) || isScan(inlineFor) || vertOf(inlineFor)) {
      // 直書：引擎一個字一格往下排，範圍不變；段落：引擎依段落寬度自己重排；掃描行：照打的字寫，不換行（範圍右緣 = 段落寬，拉過拉桿時已經更新）
    } else if (r) {
      // 單行：照編輯框的樣子排（自動換行或變寬，見 inline-layout.ts）
      const laid = await layoutLikeInline(inlineFor, text, parseFloat($<HTMLInputElement>("#eSize").value) || inlineFor.size, r);
      text = laid.text;
      wrapped = wrappedLines(laid, ta.value);
      $<HTMLInputElement>("#eX1").value = String(laid.bbox[2]);
    }
    const panel = $<HTMLTextAreaElement>("#eText");
    panel.value = text;
    fitLines();
    S.wrapLines = wrapped;
    const ok = await apply(new Event("submit")).finally(() => { S.wrapLines = 0; });
    if (!ok && inlineEl) { inlineEl.classList.add("error"); inlineEl.focus(); }
  })().finally(() => { committing = null; });
  return committing;
}
/** 放不下時在提示後面附「縮小到 X pt」按鈕（側邊面板的錯誤訊息和頁面下方的提示都有） */
export function offerFit(err: unknown) {
  const k = fitSize(err, parseFloat($<HTMLInputElement>("#eSize").value));
  if (k === null) return;
  // 引擎量的可用寬度（從文字起點算）：縮小後頁面上的編輯框照這個寬度排。瀏覽器字型通常比 PDF 的字寬，
  // 照預設的換行寬度會又斷成兩行、預覽也跟著變兩行（還可能要往下推），和「縮小到放得下一行」不符
  const avail = err instanceof EngineCallError ? Number(err.detail?.available) : NaN;
  const make = () => {
    const b = h("button", { type: "button", class: "btn small fit-size" }, t.fitSize(k)) as HTMLButtonElement;
    b.addEventListener("click", () => {
      const el = $<HTMLInputElement>("#eSize");
      el.value = String(k);
      const s = inlineFor;
      if (s && avail > 0 && !isPara(s) && !isScan(s) && !vertOf(s) && wrapLimit(s) !== null) S.inlineW = Math.max(avail, S.inlineW ?? 0);
      el.dispatchEvent(new Event("input")); // 記成使用者改過字級、重新排版與預覽
      $("#editError").textContent = "";
      inlineEl?.classList.remove("error");
      status(inlineFor ? (isPara(inlineFor) ? t.paraInline : t.inlineHint) : "", "info", true);
      inlineEl?.focus();
    });
    return b;
  };
  const errEl = $("#editError");
  if (errEl.textContent) errEl.append(" ", make());
  if ($("#status").textContent) statusExtra(make());
}
/** 元素有顯示、而且在畫面範圍內 */
function onScreen(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight;
}

export function panelInUse(): boolean {
  const form = $("#editForm");
  return (S.lastInPanel || !inlineEl) && onScreen(form);
}
