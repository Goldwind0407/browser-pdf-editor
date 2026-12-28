/** 編輯器：語言、小工具、畫面骨架、狀態列提示 */
import { EngineCallError } from "../../core/client";
import type { RGB } from "../../core/engine";
import { noWidow } from "../../core/nowidow";
import { pageStrings } from "../../i18n";
import type { LocaleCode, Mode } from "../../i18n/types";
import { S } from "./state";

/** 多行文字行距倍數（與引擎一致） */
export const LINE_HEIGHT = 1.2;

// 檔案上限：全部在瀏覽器裡處理，受裝置記憶體限制。
// 實測 194 MB、1000 頁：開檔 0.15 秒、改字 0.04 秒、下載時暫時多用約 0.7 GB → 電腦 200 MB；手機保守一點。
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const DEVICE_GB = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
export const MAX_MB = IS_MOBILE ? (DEVICE_GB && DEVICE_GB >= 6 ? 100 : 60) : 200;
export const MAX_BYTES = MAX_MB * 1024 * 1024;
export const FONT_BASE = "/fonts/";

// ---------------- 語言 ----------------
export const { locale, ui: t, annot: a, tools } = pageStrings();

// ---------------- 小工具 ----------------
export const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
export const h = (tag: string, attrs: Record<string, string> = {}, text = "") => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
};
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const toHex = (c: RGB) => "#" + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
export const fromHex = (s: string): RGB | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const round1 = (v: number) => Math.round(v * 10) / 10;
export const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

/**
 * 放不下（寬度不夠）時剛好放得下的字級：寬度和字級成正比，照比例縮小、取到 0.1pt。
 * 要縮到一半以下就不提議（這時應該縮短文字）。
 */
export function fitSize(err: unknown, size: number): number | null {
  if (!(err instanceof EngineCallError) || err.code !== "overflow") return null;
  const w = Number(err.detail?.width), a = Number(err.detail?.available);
  if (!(w > 0) || !(a > 0) || !(size > 0) || a >= w) return null;
  // 引擎算好的字級（直書：縮小時整行重寫，長度不是照比例）優先
  const fit = Number(err.detail?.fit);
  const k = fit > 0 ? fit : Math.floor((size * a) / w * 10) / 10;
  return k >= size * 0.5 && k >= 3 ? k : null;
}

/** 引擎錯誤 → 目前語言的訊息 */

export function showPushToggleFor(err: unknown) {
  if (err instanceof EngineCallError && (err.code === "push-unsupported" || err.code === "push-overflow")) { S.pushOffered = true; $("#pushWrap").hidden = false; }
}
export function errText(err: unknown): string {
  if (err instanceof EngineCallError) {
    const d = err.detail ?? {};
    switch (err.code) {
      case "encrypted": return t.errEncrypted;
      case "not-pdf": return t.errNotPdf;
      case "bad-image": return a.errImage;
      case "no-pages": return t.errNoPages;
      case "out-of-memory": return t.errOutOfMemory;
      case "overflow": return d.blocked ? t.errOverflowBlocked(Number(d.width), Number(d.available)) : t.errOverflow(Number(d.width), Number(d.available));
      case "overflow-height": return t.errOverflowHeight(Number(d.extra));
      case "push-overflow": return t.errPushOverflow(Number(d.extra));
      case "push-unsupported": {
        // 說出是哪一種原因（圖片／文字跨在這一行上、字型無法重寫、直排），後面接原本「可以取消往下推」的建議
        const why = t.errPushWhy[String(d.reason) as keyof typeof t.errPushWhy];
        const g = t.errPushUnsupported, cut = Math.max(g.lastIndexOf("）"), g.lastIndexOf(")"));
        return why ? `${why} ${g.slice(cut + 1).replace(/^[。.]\s*/, "")}` : g;
      }
      case "no-font": return t.errNoFont(String(d.missing ?? ""));
      case "unsupported-script": return t.errScript;
    }
  }
  return (err as Error)?.message ?? String(err);
}

// ---------------- 畫面骨架 ----------------
export const ico = (d: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MODE_ICONS: Record<Mode, string> = {
  edit: ico('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/>'),
  text: ico('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
  image: ico('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>'),
  sign: ico('<path d="M3 17c3-1 4-9 7-9 2 0 0 8 3 8 1.5 0 2.5-3 4-3 1 0 1 2 4 2"/><path d="M3 21h18"/>'),
  highlight: ico('<path d="M15 4l5 5-9 9H6v-5z"/><path d="M4 21h16"/>'),
  draw: ico('<path d="M3 17c4-6 7-9 9-9s1 5 3 5 3-3 6-5"/>'),
  shape: ico('<rect x="3" y="3" width="10" height="10" rx="1"/><circle cx="16" cy="16" r="5"/>'),
  whiteout: ico('<rect x="4" y="6" width="16" height="12" rx="1"/><path d="M8 10h8M8 14h5" opacity=".35"/>'),
  redact: ico('<rect x="4" y="6" width="16" height="12" rx="1" fill="currentColor"/>'),
};
export const MODE_ORDER: Mode[] = ["edit", "text", "image", "sign", "highlight", "draw", "shape", "whiteout", "redact"];
/** 「黑體（粗）」「Serif (bold)」：中文、日文介面用全形括號；韓文和西方語言一樣用半形 */
export const paren = (a: string, b: string) => (/^(zh|ja)/.test(document.documentElement.dataset.locale ?? "") ? `${a}（${b}）` : `${a} (${b})`);
/** 掃描頁辨識文字的語言（tesseract 語言碼） */
const SCAN_LANGS: [string, string][] = [["chi_tra+eng", "繁體中文 + English"], ["chi_sim+eng", "简体中文 + English"], ["jpn+eng", "日本語 + English"], ["kor+eng", "한국어 + English"],
  ["eng", "English"], ["spa", "Español"], ["por", "Português"], ["deu", "Deutsch"], ["fra", "Français"]];
export const SCAN_LANG_DEFAULT: Record<LocaleCode, string> = { en: "eng", "zh-TW": "chi_tra+eng", "zh-CN": "chi_sim+eng", ja: "jpn+eng", ko: "kor+eng", es: "spa", "pt-BR": "por", de: "deu", fr: "fra" };
export const app = $<HTMLDivElement>("#app");
app.innerHTML = `
  <section id="drop" class="drop">
    <p class="drop-title">${esc(t.dropTitle)}</p>
    <label class="btn primary">${esc(t.choose)}<input id="file" type="file" accept="application/pdf,.pdf" class="file-in"></label>
    <p class="drop-note">${esc(t.dropNote(MAX_MB))}</p>
  </section>
  <section id="opening" class="opening" aria-hidden="true" hidden><span class="spinner"></span></section>
  <section id="editor" class="editor" hidden>
    <div class="ed-head">
      <div class="toolbar">
        <strong id="docName" class="doc-name"></strong>
        <label class="btn open-other" title="${esc(t.openOther)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span class="full">${esc(t.openOther)}</span><input id="file2" type="file" accept="application/pdf,.pdf" class="file-in"></label>
        <span class="sep"></span>
        <button id="undo" class="btn icon" title="${esc(t.undo)}" aria-label="${esc(t.undo)}">↶</button>
        <button id="redo" class="btn icon" title="${esc(t.redo)}" aria-label="${esc(t.redo)}">↷</button>
        <button id="findBtn" class="btn icon" title="${esc(t.find)}" aria-label="${esc(t.find)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></button>
        <button id="keysBtn" class="btn icon" title="${esc(t.keys)}" aria-label="${esc(t.keys)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg></button>
        <span class="grow"></span>
        <button id="download" class="btn primary"><span class="full">${esc(t.download)}</span><span class="short" aria-hidden="true">↓ PDF</span></button>
      </div>
      <div class="modebar-wrap" id="modebarWrap">
        <button type="button" class="mb-more left" tabindex="-1" aria-hidden="true">‹</button>
        <div class="modebar" id="modebar" role="toolbar" aria-label="${esc(a.tools)}">
          ${MODE_ORDER.map(m =>
            `<button type="button" class="mode-btn" data-mode="${m}" aria-pressed="${m === "edit"}">${MODE_ICONS[m]}<span>${esc(a.modes[m])}</span></button>`).join("")}
        </div>
        <button type="button" class="mb-more right" tabindex="-1" aria-hidden="true">›</button>
      </div>
      <div class="find-bar" id="findBar" role="search" hidden>
        <input id="findInput" class="field" type="search" placeholder="${esc(t.findPh)}" aria-label="${esc(t.findPh)}" autocomplete="off">
        <span id="findCount" class="find-count" aria-live="polite"></span>
        <button id="findPrev" type="button" class="btn icon" title="${esc(t.findPrev)}" aria-label="${esc(t.findPrev)}">‹</button>
        <button id="findNext" type="button" class="btn icon" title="${esc(t.findNext)}" aria-label="${esc(t.findNext)}">›</button>
        <input id="replaceInput" class="field" type="text" placeholder="${esc(t.replacePh)}" aria-label="${esc(t.replacePh)}" autocomplete="off">
        <button id="replaceOne" type="button" class="btn">${esc(t.replaceOne)}</button>
        <button id="replaceAll" type="button" class="btn">${esc(t.replaceAll)}</button>
        <button id="findClose" type="button" class="btn icon" title="${esc(t.findClose)}" aria-label="${esc(t.findClose)}">✕</button>
      </div>
      <div class="next-bar" id="nextBar" hidden></div>
    </div>
    <div class="workspace">
      <aside class="panel side-panel">
        <div class="side-tabs" role="tablist">
          <button type="button" id="tabPages" role="tab" class="side-tab">${esc(t.pagesTab)}</button>
          <button type="button" id="tabText" role="tab" class="side-tab">${esc(t.blocks)}</button>
        </div>
        <div id="thumbs" class="thumbs" role="tabpanel"></div>
        <div id="textTab" class="list-panel" role="tabpanel" hidden>
          <label class="toggle" title="${esc(t.lineModeHint)}"><input type="checkbox" id="lineMode"> ${esc(t.lineMode)}</label>
          <label class="toggle sub" title="${esc(t.paraModeHint)}"><input type="checkbox" id="paraMode"> ${esc(t.paraMode)}</label>
          <input id="filter" class="field" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}">
          <ul id="spanList" class="span-list"></ul>
        </div>
      </aside>
      <div class="canvas-wrap" id="canvasWrap">
        <div class="page" id="pageBox">
          <canvas id="canvas"></canvas>
          <div id="overlay" class="overlay"></div>
          <div id="inlineLayer" class="inline-layer"></div>
          <div id="drawLayer" class="draw-layer" hidden></div>
          <div id="objLayer" class="obj-layer"></div>
        </div>
        <div class="page-nav" role="group" aria-label="${esc(t.pageLabel)}">
          <button id="prev" class="nav-btn" aria-label="${esc(t.prevPage)}">‹</button>
          <select id="page" aria-label="${esc(t.pageLabel)}"></select>
          <button id="next" class="nav-btn" aria-label="${esc(t.nextPage)}">›</button>
          <span class="nav-sep"></span>
          <button id="zoomOut" class="nav-btn" aria-label="${esc(t.zoomOut)}">−</button>
          <span id="zoomLabel" class="zoom">100%</span>
          <button id="zoomIn" class="nav-btn" aria-label="${esc(t.zoomIn)}">＋</button>
          <button id="fitWidth" class="nav-btn" aria-label="${esc(t.fitWidth)}" title="${esc(t.fitWidth)}">⤢</button>
        </div>
      </div>
      <aside class="panel edit-panel" id="editPanel">
        <h2 id="editTitle">${esc(t.editTitle)}</h2>
        <p id="editHint" class="hint">${esc(t.editHint)}</p>
        <div id="scanBox" class="scan-box" hidden>
          <p class="hint" id="scanPrompt">${esc(t.scanPrompt)}</p>
          <label class="lbl">${esc(t.scanLang)}<select id="scanLang" class="field">${SCAN_LANGS.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join("")}</select></label>
          <button type="button" id="scanRun" class="btn primary wide">${esc(t.scanRun)}</button>
        </div>
        <div id="modePanel" class="mode-panel" hidden></div>
        <form id="editForm" hidden>
          <label class="lbl">${esc(t.text)}<textarea id="eText" class="field" rows="3"></textarea></label>
          <div id="planNote" class="plan"></div>
          <label class="lbl" id="scanStyleWrap" hidden>${esc(t.scanStyle)}<select id="scanStyle" class="field">
            <option value="">${esc(t.scanStyleAuto)}</option>
            ${(["sans", "serif", "kai"] as const).flatMap(k => [`<option value="${k}">${esc(t.scanStyles[k])}</option>`, ...(k === "kai" ? [] : [`<option value="${k}-bold">${esc(paren(t.scanStyles[k], t.scanBold))}</option>`])]).join("")}
            ${"queryLocalFonts" in window ? `<option value="local">${esc(t.scanStyleLocal)}</option>` : ""}
          </select></label>
          <a class="fb-inline" href="mailto:feedback@samefontpdf.com?subject=SameFontPDF" data-feedback>${esc(t.fbOpen)}</a>
          <label class="toggle" id="pushWrap" hidden><input type="checkbox" id="pushDown"> ${esc(t.pushDown)}</label>
          <div id="overlapNote" class="plan warn"></div>
          <div class="row">
            <label class="lbl">${esc(t.size)}<input id="eSize" class="field" type="number" step="any" min="1"></label>
            <label class="lbl">${esc(t.textColor)}<span class="color"><input id="eColorPick" type="color" aria-label="${esc(t.textColor)}"><input id="eColor" class="field" aria-label="${esc(t.textColor)} (#RRGGBB)"></span></label>
          </div>
          <label class="lbl" id="bgWrap">${esc(t.bgColor)}<span class="color"><input id="eBgPick" type="color" aria-label="${esc(t.bgColor)}"><input id="eBg" class="field" aria-label="${esc(t.bgColor)} (#RRGGBB)"></span></label>
          <fieldset class="range" id="rangeBox">
            <legend>${esc(t.range)}<button type="button" id="resetRange" class="link">${esc(t.reset)}</button></legend>
            <label>${esc(t.left)}<input id="eX0" class="field" type="number" step="any"></label>
            <label>${esc(t.top)}<input id="eY0" class="field" type="number" step="any"></label>
            <label>${esc(t.right)}<input id="eX1" class="field" type="number" step="any"></label>
            <label>${esc(t.bottom)}<input id="eY1" class="field" type="number" step="any"></label>
          </fieldset>
          <button id="apply" class="btn primary wide" type="submit">${esc(t.apply)}</button>
          <p id="editError" class="error" role="alert"></p>
        </form>
      </aside>
    </div>
  </section>
  <div id="status" class="status" role="status" aria-live="polite"></div>
`;

// 「完成」類提示幾秒後淡出（文字留著給螢幕閱讀器）；觸控裝置上的操作說明也淡出，不一直擋住手機下方的畫面。
// 錯誤和進度訊息會一直顯示。
let statusTimer: ReturnType<typeof setTimeout> | undefined;
/** 窄畫面時側邊面板排在頁面下方（和 style.css 的 1000px 相同） */
export const panelBelow = () => matchMedia("(max-width: 1000px)").matches;
const TOUCH = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;
export const status = (msg: string, kind: "info" | "ok" | "error" = "info", hint = false) => {
  const el = $("#status");
  el.textContent = noWidow(msg);
  // 錯誤會一直顯示：給一個「×」可以自己關掉（和其他工具一樣）
  if (kind === "error" && msg) {
    const x = h("button", { type: "button", class: "status-close", "aria-label": tools.dismiss, title: tools.dismiss }, "×");
    x.addEventListener("click", () => el.classList.remove("show"));
    el.append(x);
  }
  el.className = `status ${kind}${msg ? " show" : ""}`;
  clearTimeout(statusTimer);
  if (msg && (kind === "ok" || (hint && TOUCH))) statusTimer = setTimeout(() => el.classList.remove("show"), hint ? 6000 : 4000);
};
export async function withBusy<T>(msg: string, fn: () => Promise<T>): Promise<T> {
  S.busy++; status(msg);
  document.body.classList.add("busy");
  try { return await fn(); }
  finally { if (--S.busy === 0) document.body.classList.remove("busy"); }
}
