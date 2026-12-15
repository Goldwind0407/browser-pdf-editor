import { createEngineClient, EngineCallError } from "../core/client";
import { mostlyNoise, tessLines, tidyOcrText, type OcrBlocks, type OcrImage } from "../core/tess-lines";
import { grayImage, recognizeTurned, TESS_LOW } from "../core/tess-orient";
import type { Turn } from "../core/paddle-ocr";
import type { Span, Rect, RGB, NewObject, ShapeKind, TextBlock, ScanLook, ScanEditRequest, EditRequest, EditPreview } from "../core/engine";
import { ANNOT_UI, type Mode } from "../i18n/annot-ui";
import { readImage, trimCanvas } from "./img-util";
import { arrivedWithHandoff, carryOnLanguageSwitch, goWithFiles, takeHandoff } from "../handoff";

/** 多行文字行距倍數（與引擎一致） */
const LINE_HEIGHT = 1.2;
import { matchLocalFont, matchCatalog, fontKindOf, weightFromName, type LocalFontLike, type CatalogFace, type FontKind } from "../core/fontname";
import { fontRegion, hanRegionOf, type HanRegion } from "../core/script-hint";
import { stripEmoji } from "../core/emoji";
import { TOOLS_UI } from "../i18n/tools-ui";
import { startPaddle, type PaddleClient } from "../core/paddle-client";
import type { LinesLayer, TextLine } from "../core/ocr";
import { UI, HAN_FALLBACK, type LocaleCode } from "../i18n/ui";

// 檔案上限：全部在瀏覽器裡處理，受裝置記憶體限制。
// 實測 194 MB、1000 頁：開檔 0.15 秒、改字 0.04 秒、下載時暫時多用約 0.7 GB → 電腦 200 MB；手機保守一點。
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const DEVICE_GB = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
const MAX_MB = IS_MOBILE ? (DEVICE_GB && DEVICE_GB >= 6 ? 100 : 60) : 200;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const FONT_BASE = "/fonts/";

// ---------------- 語言 ----------------
const locale = ((document.documentElement.dataset.locale as LocaleCode) in UI ? document.documentElement.dataset.locale : "en") as LocaleCode;
const t = UI[locale];

// ---------------- 小工具 ----------------
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const h = (tag: string, attrs: Record<string, string> = {}, text = "") => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
};
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const toHex = (c: RGB) => "#" + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
const fromHex = (s: string): RGB | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const round1 = (v: number) => Math.round(v * 10) / 10;
const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

/**
 * 放不下（寬度不夠）時剛好放得下的字級：寬度和字級成正比，照比例縮小、取到 0.1pt。
 * 要縮到一半以下就不提議（這時應該縮短文字）。
 */
function fitSize(err: unknown, size: number): number | null {
  if (!(err instanceof EngineCallError) || err.code !== "overflow") return null;
  const w = Number(err.detail?.width), a = Number(err.detail?.available);
  if (!(w > 0) || !(a > 0) || !(size > 0) || a >= w) return null;
  const k = Math.floor((size * a) / w * 10) / 10;
  return k >= size * 0.5 && k >= 3 ? k : null;
}

/** 引擎錯誤 → 目前語言的訊息 */
/**
 * 訊息叫使用者取消「下方內容往下推」時，那個選項要看得到：在頁面上直接改、自動換行成多行時，
 * 面板裡的文字只有一行，選項原本是藏起來的
 */
let pushOffered = false;
function showPushToggleFor(err: unknown) {
  if (err instanceof EngineCallError && (err.code === "push-unsupported" || err.code === "push-overflow")) { pushOffered = true; $("#pushWrap").hidden = false; }
}
function errText(err: unknown): string {
  if (err instanceof EngineCallError) {
    const d = err.detail ?? {};
    switch (err.code) {
      case "encrypted": return t.errEncrypted;
      case "not-pdf": return t.errNotPdf;
      case "bad-image": return ANNOT_UI[locale].errImage;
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
const ico = (d: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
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
const MODE_ORDER: Mode[] = ["edit", "text", "image", "sign", "highlight", "draw", "shape", "whiteout", "redact"];
/** 「黑體（粗）」「Serif (bold)」：中文、日文介面用全形括號；韓文和西方語言一樣用半形 */
const paren = (a: string, b: string) => (/^(zh|ja)/.test(document.documentElement.dataset.locale ?? "") ? `${a}（${b}）` : `${a} (${b})`);
/** 掃描頁辨識文字的語言（tesseract 語言碼） */
const SCAN_LANGS: [string, string][] = [["chi_tra+eng", "繁體中文 + English"], ["chi_sim+eng", "简体中文 + English"], ["jpn+eng", "日本語 + English"], ["kor+eng", "한국어 + English"],
  ["eng", "English"], ["spa", "Español"], ["por", "Português"], ["deu", "Deutsch"], ["fra", "Français"]];
const SCAN_LANG_DEFAULT: Record<LocaleCode, string> = { en: "eng", "zh-TW": "chi_tra+eng", "zh-CN": "chi_sim+eng", ja: "jpn+eng", ko: "kor+eng", es: "spa", "pt-BR": "por", de: "deu", fr: "fra" };
const app = $<HTMLDivElement>("#app");
app.innerHTML = `
  <section id="drop" class="drop">
    <p class="drop-title">${esc(t.dropTitle)}</p>
    <label class="btn primary">${esc(t.choose)}<input id="file" type="file" accept="application/pdf,.pdf" class="file-in"></label>
    <p class="drop-note">${esc(t.dropNote(MAX_MB))}</p>
  </section>
  <section id="editor" class="editor" hidden>
    <div class="ed-head">
      <div class="toolbar">
        <strong id="docName" class="doc-name"></strong>
        <label class="btn">${esc(t.openOther)}<input id="file2" type="file" accept="application/pdf,.pdf" class="file-in"></label>
        <span class="sep"></span>
        <button id="undo" class="btn icon" title="${esc(t.undo)}" aria-label="${esc(t.undo)}">↶</button>
        <button id="redo" class="btn icon" title="${esc(t.redo)}" aria-label="${esc(t.redo)}">↷</button>
        <button id="findBtn" class="btn icon" title="${esc(t.find)}" aria-label="${esc(t.find)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></button>
        <button id="keysBtn" class="btn icon" title="${esc(t.keys)}" aria-label="${esc(t.keys)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg></button>
        <span class="grow"></span>
        <button id="download" class="btn primary">${esc(t.download)}</button>
      </div>
      <div class="modebar-wrap" id="modebarWrap">
        <button type="button" class="mb-more left" tabindex="-1" aria-hidden="true">‹</button>
        <div class="modebar" id="modebar" role="toolbar" aria-label="${esc(ANNOT_UI[locale].tools)}">
          ${MODE_ORDER.map(m =>
            `<button type="button" class="mode-btn" data-mode="${m}" aria-pressed="${m === "edit"}">${MODE_ICONS[m]}<span>${esc(ANNOT_UI[locale].modes[m])}</span></button>`).join("")}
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

// ---------------- 狀態 ----------------
const engine = createEngineClient();
let fileName = "document.pdf";
let pageCount = 0, pageIndex = 0;
let pageW = 595, pageH = 842;
let zoom = 1;
let spans: Span[] = [];
/** 這一頁的漢字是哪一區的寫法（看假名、韓文、原字型名稱、繁簡常用字）；缺字時補字的字型跟著它，看不出來才看介面語言 */
let pageHan: HanRegion | null = null;
let selected: Span | null = null;
let dirty = false;
/** 簽署工具：這份檔案放過簽名沒有（沒放就下載先確認，檔名也不叫 _signed） */
let signedOnce = false;
let busy = 0;
// 整行編輯（預設開啟，記住使用者選擇）
const LINE_MODE_KEY = "pdfedit-line-mode";
let lineMode = (() => { try { return localStorage.getItem(LINE_MODE_KEY) !== "0"; } catch { return true; } })();
/** 整段自動重排（整行編輯時才有作用）：文字框是段落，改字後後面的行自動重排 */
const PARA_MODE_KEY = "pdfedit-para-mode";
let paraMode = (() => { try { return localStorage.getItem(PARA_MODE_KEY) !== "0"; } catch { return true; } })();
const blockMode = () => lineMode && paraMode;
/** 這個文字框是能重排的段落（兩行以上） */
const isPara = (s: Span | null | undefined): s is TextBlock => !!s && !!(s as TextBlock).para;
/** 編輯框的左緣：段落取首行與其他行較左的那個（首行縮排或凸排），其他取文字起點 */
const boxLeft = (s: Span) => (isPara(s) ? Math.min(s.para!.first, s.para!.left) : s.origin[0]);

// ---------------- 掃描頁：辨識出來的每一行 ----------------
/** OCR 辨識出的一行（或已 OCR 檔案文字層的一行）：text 是辨識結果，current 是目前頁面上的內容（改過就是新字） */
interface ScanLine {
  bbox: Rect; text: string; current: string;
  /** 量過的樣子（含擦字補丁）：第一次選到這一行時量，之後重改同一行都用它（原圖已經被蓋掉了） */
  look?: ScanLook;
  /** 這一行改過的物件編號（再改就換掉它） */
  oid?: number;
  /** look 是在這一行還沒改過時量的（量的是原圖）：再改時可以換掉上一次的物件；否則只能疊上去 */
  lookBase?: boolean;
  /** 規劃後的字級、起點、風格（給編輯框對齊） */
  size?: number; origin?: [number, number]; kind?: FontKind; bold?: boolean;
  /** 編輯框用的字型（和寫進 PDF 的備援字型同一個檔，載入成網頁字型） */
  css?: string;
}
type ScanSpan = Span & { scan: ScanLine };
const isScan = (s: Span | null | undefined): s is ScanSpan => !!s && "scan" in s;
const SCAN_ID = 100000;
/** 每一頁辨識出的行；ops 是辨識當時的頁面管理次數（之後旋轉、搬移過就作廢重來） */
/** lang：辨識時選的語言（只有漢字的行用它決定字形地區） */
const scanPages = new Map<number, { ops: number; lines: ScanLine[]; lang?: string }>();
/** 辨識時自動轉正過的頁（這份檔案）：使用者復原後不要再自動辨識、又轉回去 */
const autoTurned = new Set<number>();
/** 這一頁是掃描頁、還沒辨識 */
let scanPending = false;
/** 使用者辨識過一頁 → 換到其他還沒辨識的掃描頁時自動辨識 */
let scanAuto = false;
/**
 * 這一頁有看得見的文字、也有大張圖片（表格、講義做成圖片，Canva 匯出）：文字照常改，圖片裡的字辨識後也能改。
 * scanPending 同時為 true 時，右側顯示「辨識圖片裡的文字」。scanAutoMixed：辨識過一頁這種頁，換頁時自動辨識
 */
let scanMixed = false, scanAutoMixed = false;
/** 圖片至少佔頁面這個比例才提供辨識圖片裡的字（小圖示、商標不算） */
const MIXED_MIN_AREA = 0.2;
/** 使用者選的字型風格（空字串 = 依原字判斷） */
let scanStyle = "";
// 整行編輯時：使用者有動過字級／顏色才統一覆蓋，否則每段保留原樣式
let sizeTouched = false, colorTouched = false;
// 多行時把下方內容往下推（預設開啟，記住使用者選擇）
const PUSH_KEY = "pdfedit-push-down";
let pushDown = (() => { try { return localStorage.getItem(PUSH_KEY) !== "0"; } catch { return true; } })();

// 「完成」類提示幾秒後淡出（文字留著給螢幕閱讀器）；觸控裝置上的操作說明也淡出，不一直擋住手機下方的畫面。
// 錯誤和進度訊息會一直顯示。
let statusTimer: ReturnType<typeof setTimeout> | undefined;
const TOUCH = typeof matchMedia === "function" && matchMedia("(hover: none)").matches;
const status = (msg: string, kind: "info" | "ok" | "error" = "info", hint = false) => {
  const el = $("#status");
  el.textContent = msg;
  // 錯誤會一直顯示：給一個「×」可以自己關掉（和其他工具一樣）
  if (kind === "error" && msg) {
    const x = h("button", { type: "button", class: "status-close", "aria-label": TOOLS_UI[locale].dismiss, title: TOOLS_UI[locale].dismiss }, "×");
    x.addEventListener("click", () => el.classList.remove("show"));
    el.append(x);
  }
  el.className = `status ${kind}${msg ? " show" : ""}`;
  clearTimeout(statusTimer);
  if (msg && (kind === "ok" || (hint && TOUCH))) statusTimer = setTimeout(() => el.classList.remove("show"), hint ? 6000 : 4000);
};
async function withBusy<T>(msg: string, fn: () => Promise<T>): Promise<T> {
  busy++; status(msg);
  document.body.classList.add("busy");
  try { return await fn(); }
  finally { if (--busy === 0) document.body.classList.remove("busy"); }
}

// ---------------- 開檔 ----------------
let unsavedDeclined = 0;
async function openFile(file: File) {
  await settle();
  closeInline(false);
  // 有些環境（App 內建瀏覽器、自動化工具）會擋掉確認對話框、直接當成「取消」：
  // 取消後在頁面上說明，一分鐘內再選一次檔案就直接開（使用者已經看過說明）
  if (dirty && Date.now() - unsavedDeclined > 60_000 && !confirm(t.unsaved)) {
    unsavedDeclined = Date.now();
    status(t.unsavedKept, "info");
    return;
  }
  unsavedDeclined = 0;
  // 上一份檔案還沒放上去的文字框：丟掉（不能寫進新檔案）
  if (textBox) { textBox.el.remove(); textBox = null; }
  docFontList = null; opts.textFont = ""; opts.textFontTouched = false;
  scanPages.clear(); autoTurned.clear(); scanAuto = false; scanAutoMixed = false; scanPending = false; scanMixed = false;
  scanAsked = false; hideScanAsk();
  if (file.size > MAX_BYTES) { status(t.tooLarge(mb(file.size), MAX_MB), "error"); return; }
  try {
    await withBusy(t.opening(file.name), async () => {
      await engine.ready;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await engine.open(bytes);
      // 中日韓 CID 字型沒有 ToUnicode（排版軟體輸出的書籍、講義常見）：下載 Adobe 標準字集表，才能沿用原字型改字
      if (info.cmaps?.length) await Promise.all(info.cmaps.map(async (n) => {
        try { const r = await fetch(`/cmaps/${n}.json`); if (r.ok) await engine.addOrderingMap(n, await r.json()); } catch { /* 沒有就退回備援字型 */ }
      }));
      fileName = file.name;
      pageCount = info.pageCount;
      pageIndex = 0; zoom = 1; dirty = false; signedOnce = false;
      resetFind();
      const sel = $<HTMLSelectElement>("#page");
      sel.innerHTML = "";
      for (let i = 0; i < pageCount; i++) sel.append(h("option", { value: String(i) }, `${i + 1} / ${pageCount}`));
      $("#drop").hidden = true;
      $("#editor").hidden = false;
      // 編輯中：收起工具標題區，編輯器佔滿畫面（像文件編輯器）
      document.body.classList.add("editing");
      $("#nextBar").hidden = true;
      window.scrollTo({ top: 0 });
      $("#docName").textContent = file.name;
      $("#docName").title = file.name;
      buildThumbs();
      await loadPage();
      // 新檔從第一頁的最上面開始看（頁面在自己的捲動區裡，不會跟著 window 捲回去；以前沿用上一份的位置，開在頁尾）
      $("#canvasWrap").scrollTo({ top: 0, left: 0 });
      // 沒有文字：有掃描圖片才叫人按右邊的「辨識」；空白頁（或內容遺失的頁）右邊沒有那個按鈕
      const noText = scanPending ? t.scanned : t.noEditable;
      status(info.hasText ? t.opened(file.name, pageCount) : noText, info.hasText ? "ok" : "info");
      // 掃描檔的說明：右邊面板已經有「辨識這一頁的文字」，提示幾秒後收起，不一直蓋住畫面下方
      if (!info.hasText) { const st = $("#status"); setTimeout(() => { if (st.textContent === noText) st.classList.remove("show"); }, 8000); }
      prefetchFallbackFont();
      // 換了檔案：回到「改文字」，不沿用上一份的塗黑、畫筆等工具（避免一點就塗黑新檔案）
      if (mode !== "edit") await setMode("edit");
      // 「簽署 PDF」「塗黑 PDF」頁：開檔後直接進對應的模式
      if (app.dataset.tool === "sign-pdf" && mode === "edit") await setMode("sign");
      if (app.dataset.tool === "redact-pdf" && mode === "edit") await setMode("redact");
    });
  } catch (err) {
    status(err instanceof EngineCallError ? errText(err) : t.errOpen(errText(err)), "error");
    // 打不開的 PDF（損壞）：指引到「修復 PDF」
    if (err instanceof EngineCallError && (err.code === "not-pdf" || err.code === "no-pages") && /\.pdf$/i.test(file.name)) {
      statusExtra(h("a", { href: location.pathname.replace(/[^/]+\/?$/, "repair-pdf/"), id: "tryRepair" }, t.tryRepair));
    }
    // 有密碼的 PDF：附「前往解除密碼」，把這個檔帶到解除密碼工具（解除後再回來編輯）
    if (err instanceof EngineCallError && err.code === "encrypted") {
      const b = h("button", { type: "button", class: "btn small status-act", id: "goUnlock" }, TOOLS_UI[locale].goUnlock);
      b.addEventListener("click", () => goWithFiles(location.pathname.replace(/[^/]+\/?$/, "unlock-pdf/"), [file]));
      statusExtra(b);
    }
  }
}
/** 提示後面接的連結或按鈕：放在「×」前面 */
function statusExtra(node: HTMLElement) {
  const el = $("#status"), x = el.querySelector(".status-close");
  if (x) x.before(" ", node); else el.append(" ", node);
}

// ---------------- 頁面 ----------------
function displayScale() {
  const wrap = $("#canvasWrap");
  const fit = Math.max(200, wrap.clientWidth - 32) / pageW;
  // 「100%」＝符合寬度；寬螢幕上限 2 倍（A4 約 1190 px 寬），免得字大到要一直捲
  return Math.min(fit, 2) * zoom;
}

async function loadPage() {
  hidePreview();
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
  const raw = blockMode() ? await engine.getBlocks(pageIndex) : lineMode ? await engine.getLines(pageIndex) : await engine.getSpans(pageIndex);
  spans = await scanAware(raw);
  pageHan = hanRegionOf(spans.map(s => s.text), spans.flatMap(s => [s.baseFont, s.realName ?? ""]));
  if (selected) selected = spans.find(s => s.id === selected!.id && s.text === selected!.text) ?? null;
  $<HTMLSelectElement>("#page").value = String(pageIndex);
  $("#zoomLabel").textContent = `${Math.round(zoom * 100)}%`;
  renderOverlay();
  renderList();
  renderHits(); // 尋找結果的標示（換頁、縮放後重畫）
  if (!selected) { closeInline(false); showEditor(null); }
  else styleInline();
  syncThumb();
  objects = await engine.listObjects(pageIndex);
  if (selectedObj !== null && !objects.some(o => o.oid === selectedObj)) selectedObj = null;
  renderObjects();
  await refreshState();
  updateScanBox();
  // 這一頁有圖片裡的字、還沒決定要不要辨識：問一次（先讓使用者看到頁面）
  if (scanPending && !scanAsked && !(scanMixed ? scanAutoMixed : scanAuto) && mode === "edit") showScanAsk();
  // 辨識過一頁之後，換到其他還沒辨識的掃描頁就自動辨識
  // 自動轉正過、又被使用者復原的頁：不再自動辨識（否則又轉回去）；要辨識就自己按
  if (scanPending && (scanMixed ? scanAutoMixed : scanAuto) && !scanRunning && mode === "edit" && !autoTurned.has(pageIndex)) void recognizePage();
}

// ---------------- 掃描頁 ----------------
const overlapRatio = (a: Rect, b: Rect) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), hh = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || hh <= 0) return 0;
  return (w * hh) / Math.max(1e-6, Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])));
};
/**
 * 掃描頁（沒有看得見的文字：只有 OCR 的隱形文字層，或掃描改字寫上的字）改用辨識出的行，一行一個可以點的框。
 * 還沒辨識 → scanPending（右側顯示「辨識這一頁的文字」）。
 */
async function scanAware(raw: Span[]): Promise<Span[]> {
  scanPending = false; scanMixed = false;
  const st = await engine.state();
  let entry = scanPages.get(pageIndex);
  if (entry && entry.ops !== st.pageOps) { scanPages.delete(pageIndex); entry = undefined; }
  const edits = await engine.scanEdits(pageIndex);
  const layer = raw.filter(sp => /GlyphLess/i.test(sp.baseFont));
  const visible = raw.filter(sp => !/GlyphLess/i.test(sp.baseFont) && !edits.some(e => overlapRatio(sp.bbox, e.line) > 0.5));
  if (visible.length) {
    // 有看得見的文字：照常編輯（改過的圖片裡的字除外，它們是下面的辨識行）
    const own = raw.filter(sp => !/GlyphLess/i.test(sp.baseFont) && !edits.some(e => overlapRatio(sp.bbox, e.line) > 0.5));
    if (!entry && !edits.length && !layer.length) {
      // 頁上有大張圖片：提供辨識圖片裡的字
      const imgs = await engine.imageBoxes(pageIndex);
      const area = imgs.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
      if (area >= pageW * pageH * MIXED_MIN_AREA) { scanPending = true; scanMixed = true; }
      return own;
    }
    if (!entry && layer.length) {
      // 看不見的文字層（之前存檔時加的圖片裡的字）：直接當成辨識過的行；和看得見的字重疊的不算（那些本來就能改）
      const lines = (await engine.getLines(pageIndex)).filter(l => /GlyphLess/i.test(l.baseFont) && l.text.trim()
        && !own.some(sp => overlapRatio(l.bbox, sp.bbox) > 0.3));
      entry = { ops: st.pageOps, lines: lines.map(l => ({ bbox: l.bbox, text: l.text.trim(), current: l.text.trim() })) };
    }
    entry ??= { ops: st.pageOps, lines: [] };
    scanPages.set(pageIndex, entry);
    return [...own, ...reconcileScan(entry, edits)];
  }
  if (!entry && (layer.length || edits.length)) {
    // 已經 OCR 過的檔案：直接用看不見的文字層，一行一個（不合成段落）
    const lines = layer.length ? (await engine.getLines(pageIndex)).filter(l => /GlyphLess/i.test(l.baseFont) && l.text.trim()) : [];
    entry = { ops: st.pageOps, lines: lines.map(l => ({ bbox: l.bbox, text: l.text.trim(), current: l.text.trim() })) };
    scanPages.set(pageIndex, entry);
  }
  if (!entry) {
    // 沒有文字、也沒有大張圖片（例如插入的空白頁）：不是掃描頁，不必辨識
    const imgs = await engine.imageBoxes(pageIndex);
    const area = imgs.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
    if (area >= pageW * pageH * MIXED_MIN_AREA) scanPending = true;
    return [];
  }
  return reconcileScan(entry, edits);
}
/** 對回改過的行（上一步、下一步之後也對得上）；對不到的（頁面管理後重建的）當成新的一行 */
function reconcileScan(entry: { lines: ScanLine[] }, edits: { oid: number; line: Rect; text: string }[]): ScanSpan[] {
  for (const e of edits) if (!entry.lines.some(l => overlapRatio(l.bbox, e.line) > 0.5)) entry.lines.push({ bbox: e.line, text: e.text, current: e.text });
  for (const l of entry.lines) {
    const e = edits.find(x => overlapRatio(l.bbox, x.line) > 0.5);
    l.oid = e?.oid; l.current = e ? e.text : l.text;
  }
  return entry.lines.map((l, k) => scanSpan(l, k));
}
function scanSpan(l: ScanLine, k: number): ScanSpan {
  const hh = Math.max(1, l.bbox[3] - l.bbox[1]);
  return {
    id: SCAN_ID + k, text: l.current, bbox: l.bbox, fontName: "", baseFont: "", size: l.size ?? hh * 0.95, color: l.look?.ink ?? [0, 0, 0],
    origin: l.origin ?? [l.bbox[0], l.bbox[3] - hh * 0.12], dir: [1, 0], bold: !!l.bold, italic: false, kind: l.kind, scan: l,
  };
}
function updateScanBox() {
  const show = scanPending && mode === "edit" && !selected;
  $("#scanBox").hidden = !show;
  $("#scanPrompt").textContent = scanMixed ? t.scanMixedPrompt : t.scanPrompt;
  $("#scanRun").textContent = scanMixed ? t.scanMixedRun : t.scanRun;
  if (show && !scanMixed) $("#editHint").hidden = true;
}
// ----- 開檔後問一次：圖片裡的字要不要也能改（掃描檔、Canva 匯出的檔案）-----
/** 這份檔案問過了（按了「好」、「先不用」，或自己按了辨識）：之後只有點到圖片裡才再問 */
let scanAsked = false;
/** 第一次要下載多少 MB（PaddleOCR 的模型）；已經載入過，或這個語言用 tesseract（很小）就不提 */
/**
 * Tesseract（韓文）第一次要下載的語言資料（MB，壓縮後，public/ocr/lang-best）；核心（.wasm.js 4.5 MB）
 * 傳輸時會再壓縮，實際約 3 MB（韓文＋英文測得約 26 MB）
 */
const TESS_LANG_MB: Record<string, number> = { chi_sim: 11.4, chi_tra: 11.4, deu: 7.3, eng: 12.2, fra: 3.2, jpn: 12.4, kor: 11, por: 6.6, spa: 11.4 };
function scanAskMb(): number | null {
  if (paddle) return null;
  const codes = $<HTMLSelectElement>("#scanLang").value.split("+");
  if (codes.every(l => PADDLE_LANGS.includes(l))) return 26;
  if (ocrWorker) return null;
  return Math.max(1, Math.round(3 + codes.reduce((n, l) => n + (TESS_LANG_MB[l] ?? 10), 0)));
}
function showScanAsk() {
  if (document.getElementById("scanAsk")) return;
  const bar = h("div", { id: "scanAsk", class: "lang-suggest scan-ask", role: "alertdialog" });
  const yes = h("button", { type: "button", class: "btn small primary", id: "scanAskYes" }, t.scanAskYes);
  const no = h("button", { type: "button", class: "btn small", id: "scanAskNo" }, t.scanAskNo);
  yes.addEventListener("click", () => {
    bar.remove(); scanAsked = true; scanAuto = scanAutoMixed = true;
    if (scanPending && mode === "edit") void recognizePage();
  });
  no.addEventListener("click", () => { bar.remove(); scanAsked = true; });
  bar.append(h("span", {}, t.scanAsk(scanAskMb())), yes, no);
  document.body.append(bar);
}
const hideScanAsk = () => document.getElementById("scanAsk")?.remove();
// 按過「先不用」之後：點到圖片裡（掃描頁的任何地方、混合頁的圖片上）再問一次
$("#pageBox").addEventListener("click", (e) => {
  if (mode !== "edit" || !scanPending || !scanAsked || scanRunning || busy || (scanMixed ? scanAutoMixed : scanAuto)) return;
  if ((e.target as HTMLElement).closest(".box, .inline-layer *, .obj-layer *")) return;
  const r = $("#pageBox").getBoundingClientRect(), sc = displayScale();
  const x = (e.clientX - r.left) / sc, y = (e.clientY - r.top) / sc;
  if (!scanMixed) { showScanAsk(); return; }
  void engine.imageBoxes(pageIndex).then(imgs => { if (imgs.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) showScanAsk(); });
});
/** 量這一行的樣子（擦字補丁、紙色、字色、風格）；第一次選到時量 */
async function ensureLook(s: ScanSpan) {
  const l = s.scan;
  if (l.look) return;
  const others = spans.filter(x => x !== s).map(x => x.bbox);
  try {
    l.look = await engine.scanLook(pageIndex, l.bbox, others);
    l.lookBase = l.oid === undefined;
  } catch (err) { status(errText(err), "error"); }
}
/** tesseract 的結果 → 每一行（頁面座標）；同一行裡空很大的地方拆開、韓文拆開的詞接回去（core/tess-lines.ts） */
function ocrLines(data: OcrBlocks, scale: number, gray?: OcrImage): ScanLine[] {
  const out: ScanLine[] = [];
  for (const l of tessLines(data, gray)) {
    const bb: Rect = [l.box[0] / scale, l.box[1] / scale, l.box[2] / scale, l.box[3] / scale];
    if (bb[3] - bb[1] < 3 || bb[2] - bb[0] < 2) continue;
    out.push({ bbox: bb, text: l.text, current: l.text });
  }
  return out;
}
let scanRunning = false;
type OcrWorker = { setParameters(p: Record<string, string>): Promise<unknown>; recognize(img: Blob, o: object, out: object): Promise<{ data: OcrBlocks & { text: string; confidence: number } }>; terminate(): Promise<unknown> };
let ocrWorker: { langs: string; job: Promise<OcrWorker> } | null = null;
/**
 * 辨識引擎（同一種語言重複用；語言資料由本站提供，不連外部）。只有韓文走這裡（其他語言用 PaddleOCR），
 * 用精準模型（tessdata_best）：快速模型對照片、收據只認得出數字（實測韓文收據 6 行 vs 29 行）。
 * 精準模型是浮點數模型，要用一般完整版核心（精簡版、SIMD 版缺 DotProductSSE 會中止）
 */
function getOcrWorker(langs: string): Promise<OcrWorker> {
  if (ocrWorker?.langs === langs) return ocrWorker.job;
  if (ocrWorker) { const old = ocrWorker.job; ocrWorker = null; old.then(w => w.terminate()).catch(() => {}); }
  const job = (async () => {
    const { createWorker, OEM } = await import("tesseract.js");
    return (await createWorker(langs.split("+"), OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js", corePath: "/ocr/core/tesseract-core.wasm.js", langPath: "/ocr/lang-best", gzip: true, cacheMethod: "none", workerBlobURL: false,
      logger: (m: { status: string; progress: number }) => { if (m.status === "recognizing text") status(t.scanProgress(Math.round(m.progress * 100))); },
    })) as unknown as OcrWorker;
  })();
  ocrWorker = { langs, job };
  job.catch(() => { if (ocrWorker?.job === job) ocrWorker = null; });
  return job;
}
/**
 * PaddleOCR（PP-OCRv6）認得的語言：這些語言用它辨識（實測比 tesseract 準很多，表格每一格各自一行）；
 * 韓文它不認得，照舊用 tesseract
 */
const PADDLE_LANGS = ["eng", "chi_tra", "chi_sim", "jpn", "spa", "por", "deu", "fra"];
let paddle: PaddleClient | null = null;
/** PaddleOCR 的結果（像素座標）→ 每一行（頁面座標） */
function paddleLines(lines: TextLine[], scale: number): ScanLine[] {
  const out: ScanLine[] = [];
  for (const l of lines) {
    const text = tidyOcrText(l.text.trim());
    const bb: Rect = [l.box[0] / scale, l.box[1] / scale, l.box[2] / scale, l.box[3] / scale];
    if (!text || bb[3] - bb[1] < 3 || bb[2] - bb[0] < 2) continue;
    out.push({ bbox: bb, text, current: text });
  }
  return out;
}
/** 辨識目前這一頁的文字 */
async function recognizePage() {
  if (scanRunning) return;
  scanRunning = true;
  hideScanAsk(); scanAsked = true;
  const page = pageIndex;
  const langs = $<HTMLSelectElement>("#scanLang").value;
  try {
    let lines: ScanLine[] = [];
    // 頁面倒著或橫躺：辨識時轉過來了（lines 是轉正後的座標），之後把這一頁也轉正
    let turn: Turn = 0;
    let low = false;
    await withBusy(t.scanLoading, async () => {
      // 300 dpi（大頁面降低，長邊最多約 3500 像素，免得手機記憶體不夠）
      const dpi = Math.min(300, Math.floor(3500 / Math.max(pageW, pageH) * 72));
      const scale = dpi / 72;
      const codes = langs.split("+");
      if (codes.every(l => PADDLE_LANGS.includes(l))) {
        // 模型約 26 MB，第一次下載後靠瀏覽器快取；載入失敗（斷線）就停掉，下次重來
        paddle ??= startPaddle();
        try { await paddle.init(); } catch (err) { paddle.stop(); paddle = null; throw err; }
        const img = await engine.renderRGB(page, scale);
        status(t.scanProgress(0));
        // 選了繁體中文或日文、沒選簡體：只在簡體出現的字（题、东）改回繁體／日文寫法
        const traditional = codes.some(l => l === "chi_tra" || l === "jpn") && !codes.includes("chi_sim");
        const found = await paddle.recognize({ data: img.data, width: img.width, height: img.height, channels: 3 },
          p => status(t.scanProgress(Math.round(p * 100))), { traditional });
        turn = found.turn;
        low = found.quality < 0.8;
        lines = paddleLines(found.lines, scale);
        return;
      }
      const worker = await getOcrWorker(langs);
      const png = await engine.renderPNG(page, scale);
      // 版面分析兩種都試，取認到比較多（信心 × 字數）的：
      // 單欄模式（PSM 4）：自動版面分析常把表格格子、框起來的字當成圖片漏掉；並排的格子之後依間距拆開
      // 單一區塊（PSM 6，OCR 工具用的 tesseract.js 預設）：照片、收據這類版面單欄模式（和自動 PSM 3）只切得出幾行
      // （實測韓文收據 6 行 vs 28 行）
      const score = (d: { text: string; confidence: number }) => d.text.replace(/\s/g, "").length * d.confidence;
      const both = async (img: Uint8Array) => {
        const blob = new Blob([img as Uint8Array<ArrayBuffer>], { type: "image/png" });
        await worker.setParameters({ user_defined_dpi: String(dpi), tessedit_pageseg_mode: "4" });
        const a = await worker.recognize(blob, {}, { blocks: true, text: true });
        await worker.setParameters({ tessedit_pageseg_mode: "6" });
        const b = await worker.recognize(blob, {}, { blocks: true, text: true });
        return score(b.data) > score(a.data) ? b : a;
      };
      status(t.scanProgress(0));
      const found = await recognizeTurned(png, both);
      turn = found.turn;
      low = found.result.data.confidence < TESS_LOW && !!found.result.data.text.trim();
      // 韓文：照圖上真正的空白把拆開的詞接回去
      lines = ocrLines(found.result.data, scale, /[가-힯]/.test(found.result.data.text) ? await grayImage(found.png) : undefined);
    });
    if (turn) {
      // 轉正這一頁（可以復原），辨識結果的座標就是轉正後的方向
      autoTurned.add(page);
      await doPageOp({ type: "rotate", page, deg: turn }, pageIndex);
    }
    // 有文字的頁（混合頁）：只留圖片裡的行；和看得見的文字重疊的是原本就能改的字，不要重複
    const mixed = scanMixed && page === pageIndex;
    if (mixed) {
      const imgs = await engine.imageBoxes(page);
      const texts = spans.filter(s => !isScan(s)).map(s => s.bbox);
      const inside = (b: Rect, r: Rect) => { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; return cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3]; };
      lines = lines.filter(l => imgs.some(r => inside(l.bbox, r)) && !texts.some(b => overlapRatio(l.bbox, b) > 0.3));
    }
    // 平均信心還可以、但一大堆只有一兩個符號的行（照片背景被認成字）：一樣提醒不準
    if (!low && mostlyNoise(lines)) low = true;
    const st = await engine.state();
    scanPages.set(page, { ops: st.pageOps, lines, lang: langs });
    // 使用者要改圖片裡的字：這份檔案其他有圖片字的頁（掃描頁、混合頁）換過去時都自動辨識
    scanAuto = scanAutoMixed = true;
    if (page === pageIndex) await loadPage();
    const note = [lines.length ? t.scanDone(lines.length) : t.scanNone];
    if (turn && lines.length) note.unshift(t.scanTurned);
    // 認不好常常是選錯語言（介面是繁中、頁面是韓文）：提醒可以換辨識語言
    if (low && lines.length) note.push(t.scanLow, t.scanLowLang);
    status(note.join(/^(zh|ja)/.test(locale) ? "" : " "), !lines.length ? "error" : low ? "info" : "ok");
  } catch {
    status(t.scanFailed, "error");
  } finally { scanRunning = false; }
}
const SCAN_CSS: Record<FontKind, string> = {
  sans: `"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", "Noto Sans CJK TC", Arial, sans-serif`,
  serif: `"Noto Serif TC", PMingLiU, MingLiU, "Songti TC", "Noto Serif CJK TC", "Times New Roman", serif`,
  kai: `"TW-Kai", DFKai-SB, BiauKai, "Kaiti TC", KaiTi, serif`,
  rounded: `"jf open huninn", "Noto Sans TC", sans-serif`,
};
const scanStyleName = (kind: FontKind, bold: boolean) => {
  const name = t.scanStyles[kind === "serif" || kind === "kai" ? kind : "sans"];
  return bold ? paren(name, t.scanBold) : name;
};
/** 辨識語言 → 漢字字形的地區 */
const LANG_HAN: Record<string, HanRegion> = { chi_tra: "TC", chi_sim: "SC", jpn: "JP", kor: "KR" };
/**
 * 掃描行的漢字用哪個地區的字形：有假名／韓文就是日文／韓文；只有漢字時看字本身（簡繁體特有的字），
 * 看不出來就照辨識時選的語言（日文講義裡的中文翻譯、中文文件裡的日文例句，同一頁兩種都有，不能整頁看）
 */
function scanRegion(text: string): HanRegion | undefined {
  if (/[ᄀ-ᇿ㄰-㆏가-힣]/.test(text)) return "KR";
  if (/[぀-ヿㇰ-ㇿ]/.test(text)) return "JP";
  if (!/[㐀-鿿豈-﫿]/.test(text)) return undefined;
  const lang = scanPages.get(pageIndex)?.lang?.split("+").map(l => LANG_HAN[l]).find(Boolean);
  return hanRegionOf([text], []) ?? lang ?? pageHan ?? HAN_FALLBACK[locale];
}
/** 使用者選的電腦上的字型：在 #scanStyle 裡的值是「font:全名」，載入引擎時的名稱加上前綴（不和內建備援字型同名） */
const LOCAL_STYLE = "font:", LOCAL_FONT = "local:";
const localScanFont = () => (scanStyle.startsWith(LOCAL_STYLE) ? scanStyle.slice(LOCAL_STYLE.length) : "");
function scanRequest(s: ScanSpan, text: string): ScanEditRequest | null {
  const l = s.scan;
  if (!l.look) return null;
  const local = localScanFont();
  const [kind, b] = local ? [] : scanStyle.split("-");
  const size = parseFloat($<HTMLInputElement>("#eSize").value);
  const color = fromHex($<HTMLInputElement>("#eColor").value);
  const region = scanRegion(text.trim() ? text : l.text);
  // 同一頁還沒改過的其他行：新打的字在那裡出現過，就照原圖上那個字的樣子畫
  const sources = (scanPages.get(pageIndex)?.lines ?? [])
    .filter(x => x !== l && x.oid === undefined && x.text.trim()).map(x => ({ line: x.bbox, text: x.text }));
  return {
    look: l.look, orig: l.text, text,
    ...(kind ? { kind: kind as FontKind, bold: b === "bold" } : {}),
    ...(local ? { font: LOCAL_FONT + local } : {}),
    ...(sizeTouched && size > 0 ? { size } : {}), ...(colorTouched && color ? { color } : {}),
    ...(region ? { region } : {}),
    ...(sources.length ? { sources } : {}),
  };
}
/** 編輯框也用寫進 PDF 的那個備援字型（同一個檔，瀏覽器已快取），打字時看到的字形才一樣 */
async function scanInlineFont(l: ScanLine, file: string) {
  const family = `scanfb-${file.replace(/\W/g, "")}`;
  if (l.css === family) return;
  try {
    if (!scanFaces.has(family)) {
      const job = new FontFace(family, `url(${FONT_BASE}${file})`).load().then(ff => { document.fonts.add(ff); });
      scanFaces.set(family, job);
      job.catch(() => scanFaces.delete(family));
    }
    await scanFaces.get(family);
    l.css = family;
    styleInline();
  } catch { /* 載不到就用系統字型 */ }
}
const scanFaces = new Map<string, Promise<void>>();
/** 掃描行的字型提示：用哪個相近字型、依原字判斷的風格；缺的備援字型先下載 */
async function updateScanPlan(s: ScanSpan, text: string, seq: number) {
  const note = $("#planNote");
  const req = scanRequest(s, text);
  if (!req) return;
  let p = await engine.planScan(pageIndex, req);
  // 粗細要等有字型、知道字級才判斷得出來：下載後再規劃，最多兩輪
  const all = text + req.orig;
  // 字重（依原字筆畫估的）和地區一起決定下載哪個檔：例如日文明體中等 → Noto Serif JP Medium
  const wantOf = (): FallbackWant => ({ bold: p.bold, kind: p.kind, weight: p.weight, region: req.region });
  // 使用者選了電腦上的字型：就用它（缺字時下載備援字型也幫不上）
  for (let k = 0; k < 2 && !req.font && /[^\x00-\x7f]/.test(all); k++) {
    if (fallbackDone.has(fallbackSpec(all, wantOf()).file) && p.source) break;
    if (!(await ensureFallbackFont(all, wantOf()))) break;
    p = await engine.planScan(pageIndex, req);
  }
  if (seq !== planSeq || selected !== s) return;
  const l = s.scan;
  const local = localScanFont();
  if (local) { const css = localCss.get(local); if (css && l.css !== css) { l.css = css; styleInline(); } }
  else if (p.source && /[^\x00-\x7f]/.test(all)) void scanInlineFont(l, fallbackSpec(all, wantOf()).file);
  l.size = s.size = p.size; l.origin = s.origin = [p.x, p.baseline]; l.kind = s.kind = p.kind; l.bold = s.bold = p.bold;
  if (!sizeTouched) $<HTMLInputElement>("#eSize").value = String(round1(p.size));
  styleInline();
  note.dataset.key = "";
  if (p.unsupported) { note.className = "plan error"; note.textContent = "✕ " + t.errScript; }
  else if (!p.source) { note.className = "plan error"; note.textContent = "✕ " + t.errNoFont(p.missing.join("")); }
  else {
    // 不講技術名詞：能照原圖畫的字就說「和原本一樣」，只有原稿裡沒有的字才提一下用相近的字型
    note.className = "plan info";
    note.textContent = local ? t.scanNoteLocal(local)
      : p.glyphs ? (p.fontChars ? t.scanSimilar(p.fontChars) : t.scanSame)
      : t.scanNote(scanStyleName(p.kind, p.bold));
  }
}
async function applyScanEdit(s: ScanSpan): Promise<boolean> {
  const errEl = $("#editError");
  errEl.textContent = "";
  const text = $<HTMLTextAreaElement>("#eText").value.replace(/\s+$/, "");
  try {
    await withBusy(t.applying, async () => {
      await ensureLook(s);
      await updatePlan();
      const req = scanRequest(s, text);
      if (!req) throw new Error(t.scanFailed);
      const l = s.scan;
      // 改過的行再改：換掉上一次的（補丁是原圖量的才行，否則疊上去）
      const r = await engine.applyScan(pageIndex, req, l.lookBase ? l.oid : undefined);
      l.oid = r.oid; l.current = text;
      const id = s.id;
      selected = null;
      await loadPage();
      closeInline();
      const again = spans.find(x => x.id === id);
      if (again) await select(again);
      status(t.scanApplied, "ok");
      findDirty = true;
    });
    return true;
  } catch (err) {
    errEl.textContent = err instanceof EngineCallError ? errText(err) : t.errApply(errText(err));
    showPushToggleFor(err);
    // 同一句話不要同時出現在側邊和頁面下方：在頁面上直接改、或側邊面板不在畫面上（手機）時才用下方提示
    if (!panelInUse()) { status(errEl.textContent, "error"); errEl.textContent = ""; } else { status(""); errEl.scrollIntoView({ block: "nearest" }); }
    offerFit(err);
    return false;
  }
}
$<HTMLSelectElement>("#scanLang").value = SCAN_LANG_DEFAULT[locale];
$("#scanRun").addEventListener("click", () => { void recognizePage(); });
$("#scanStyle").addEventListener("change", () => {
  const sel = $<HTMLSelectElement>("#scanStyle");
  // 「電腦上的字型…」：先維持原本的選擇，挑好字型才換過去
  if (sel.value === "local") { sel.value = scanStyle; void pickScanLocalFont(); return; }
  document.getElementById("scanLocalBox")?.remove();
  scanStyle = sel.value;
  void updatePlan();
});
/** 已載入的電腦字型（全名 → 編輯框用的網頁字型名稱） */
const localCss = new Map<string, string>();
/** 列出電腦上的字型（Chrome、Edge 電腦版）讓使用者挑一個來寫這一行；和這一行同風格的排前面 */
async function pickScanLocalFont() {
  document.getElementById("scanLocalBox")?.remove();
  let fonts: LocalFontData[] = [];
  try { fonts = await localFontApi!(); } catch { /* 使用者不允許 */ }
  if (!fonts.length) { status(t.localDenied, "error"); return; }
  const byName = new Map<string, LocalFontData>();
  for (const f of fonts) if (!byName.has(f.fullName)) byName.set(f.fullName, f);
  const kind = isScan(selected) ? selected.scan.look?.kind : undefined;
  const sameKind = (n: string) => (kind && fontKindOf([n]) === kind ? 0 : 1);
  const names = [...byName.keys()].sort((a, b) => sameKind(a) - sameKind(b) || a.localeCompare(b));
  const select = h("select", { class: "field", id: "scanLocalFont" }) as HTMLSelectElement;
  for (const n of names) select.append(h("option", { value: n }, n));
  const use = h("button", { type: "button", class: "btn small primary", id: "scanLocalUse" }, t.otherLocalUse);
  const box = h("div", { class: "other-local", id: "scanLocalBox" });
  box.append(select, use);
  $("#scanStyleWrap").after(box);
  use.addEventListener("click", async () => {
    const f = byName.get(select.value);
    if (!f) return;
    try {
      await withBusy(t.readingLocal, async () => {
        if (localCss.has(f.fullName)) return;
        const bytes = new Uint8Array(await (await f.blob()).arrayBuffer());
        await engine.addFallbackFont(LOCAL_FONT + f.fullName, bytes, [],
          { kind: fontKindOf([f.fullName]) ?? "sans", weight: weightFromName(f.fullName) ?? 400, manual: true, face: f.fullName });
        // 編輯框也用這個字型顯示（載不到就用系統字型）
        const family = `scanlocal-${localCss.size}`;
        try { const ff = new FontFace(family, bytes); await ff.load(); document.fonts.add(ff); } catch { /* 略過 */ }
        localCss.set(f.fullName, family);
      });
    } catch (err) { status(t.localFailed(errText(err)), "error"); return; }
    // 選單裡加上這個字型：之後改別行可以直接選
    const sel = $<HTMLSelectElement>("#scanStyle");
    const value = LOCAL_STYLE + f.fullName;
    if (![...sel.options].some(o => o.value === value)) sel.insertBefore(h("option", { value }, f.fullName), sel.querySelector('option[value="local"]'));
    sel.value = value; scanStyle = value;
    box.remove();
    void updatePlan();
  });
}

// ---------------- 左側：頁面縮圖／文字清單 ----------------
const SIDE_KEY = "pdfedit-side-tab";
function setSideTab(tab: "pages" | "text") {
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
  box.scrollTo({ top: item.offsetTop - (box.clientHeight - item.offsetHeight) / 2, left: item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2 });
}
const THUMB_W = 132;
let thumbObserver: IntersectionObserver | null = null;
/** 縮圖：捲到才畫；目前頁在每次重畫後直接從主畫面縮小複製（改字後也會更新） */
function buildThumbs() {
  thumbObserver?.disconnect();
  const box = $("#thumbs");
  box.innerHTML = "";
  box.title = t.pgMoveHint;
  thumbObserver = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) {
      thumbObserver!.unobserve(en.target);
      const i = Number((en.target as HTMLElement).dataset.page);
      if (i !== pageIndex) drawThumb(i).catch(() => {});
    }
  }, { root: box, rootMargin: "400px" });
  for (let i = 0; i < pageCount; i++) {
    const b = h("button", { type: "button", class: "thumb-item", "data-page": String(i), "aria-label": `${t.pageLabel} ${i + 1}` });
    const c = document.createElement("canvas");
    c.className = "thumb-canvas";
    b.append(c, h("span", { class: "thumb-num" }, String(i + 1)));
    b.addEventListener("click", () => {
      if (thumbDragJustEnded) return;
      if (i === pageIndex) return;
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
      if (pageCount <= 1) { status(t.pgLastPage, "error"); return; }
      await doPageOp({ type: "delete", page: i }, Math.min(i, pageCount - 2));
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
async function doPageOp(op: Parameters<typeof engine.pageOp>[0], goTo: number) {
  await settle();
  closeInline(false);
  try {
    await withBusy(t.applying, async () => {
      pageCount = await engine.pageOp(op);
      const sel = $<HTMLSelectElement>("#page");
      sel.innerHTML = "";
      for (let k = 0; k < pageCount; k++) sel.append(h("option", { value: String(k) }, `${k + 1} / ${pageCount}`));
      pageIndex = Math.max(0, Math.min(pageCount - 1, goTo));
      selected = null;
      findDirty = true;
      buildThumbs();
      await loadPage();
      await refreshState();
    });
    status(""); // 「套用中…」做完就收起來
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
function syncThumb() {
  document.querySelectorAll(".thumb-item.current").forEach(e => { e.classList.remove("current"); e.removeAttribute("aria-current"); });
  const item = document.querySelector<HTMLElement>(`.thumb-item[data-page="${pageIndex}"]`);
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

function renderOverlay() {
  const scale = displayScale();
  const overlay = $("#overlay");
  overlay.innerHTML = "";
  for (const s of spans) {
    // 符號字型畫的符號（根號、分數線…）：框改成灰色點線，滑鼠移上去說明框裡的字母其實是符號
    const el = h("button", { class: "box" + (s.symbol ? " sym" : "") + (selected?.id === s.id ? " selected" : ""), title: s.symbol ? `${s.text} — ${t.symbolBox}` : s.text, "aria-label": t.editBlock(s.text) });
    Object.assign(el.style, { left: `${s.bbox[0] * scale}px`, top: `${s.bbox[1] * scale}px`, width: `${(s.bbox[2] - s.bbox[0]) * scale}px`, height: `${(s.bbox[3] - s.bbox[1]) * scale}px` });
    el.addEventListener("click", (ev) => { if (!moveJustEnded) activate(s, ev.clientX, false, ev.clientY); });
    if (!isScan(s)) enableBoxMove(el, s); // 掃描行不能拖動（拖走會露出原字）
    overlay.append(el);
  }
  if (selected) {
    // 即時預覽：範圍框 + 新文字（瀏覽器字型近似，實際以套用結果為準）
    const r = readRange() ?? selected.bbox;
    const pv = h("div", { class: "preview" });
    const bg = fromHex($<HTMLInputElement>("#eBg").value);
    const fg = fromHex($<HTMLInputElement>("#eColor").value);
    const size = parseFloat($<HTMLInputElement>("#eSize").value) || selected.size;
    const value = $<HTMLTextAreaElement>("#eText").value;
    // 沒改（或剛套用完）時不蓋預覽：頁面上就是實際結果（原字型）；預覽是瀏覽器字型的近似，蓋上去反而像字型跑掉了。
    // 改了字、字級或顏色才蓋；段落依段落寬度、行距、首行縮排排出近似的樣子
    const p = isPara(selected) ? selected.para! : null;
    // 字級欄顯示到小數一位：和四捨五入後的原字級比（套用後重新選回，45.25 pt 顯示成 45.3 不算改過，否則預覽會蓋住實際結果，例如陰影）
    const changed = value !== selected.text || Math.abs(size - round1(selected.size)) > 0.01 || (!!fg && toHex(fg) !== toHex(selected.color));
    const showText = !inlineEl && changed && !truePreview;
    Object.assign(pv.style, {
      left: `${r[0] * scale}px`, top: `${r[1] * scale}px`, width: `${(r[2] - r[0]) * scale}px`, height: `${(r[3] - r[1]) * scale}px`,
      background: bg && showText ? toHex(bg) : "transparent",
    });
    const txt = h("span", { class: "preview-text" }, value);
    const k = size / selected.size;
    const lh = p ? p.lineHeight * k : size * LINE_HEIGHT;
    const x0 = boxLeft(selected);
    Object.assign(txt.style, {
      left: `${(x0 - r[0]) * scale}px`, top: `${(selected.origin[1] - r[1] - size * 0.88 - (lh - size) / 2) * scale}px`,
      fontSize: `${size * scale}px`, lineHeight: `${lh * scale}px`, color: fg ? toHex(fg) : "#000", fontWeight: selected.bold ? "700" : "400",
      ...(p ? {
        whiteSpace: "pre-wrap", boxSizing: "border-box", width: `${(r[2] - x0) * scale}px`,
        paddingLeft: `${(p.left - x0) * scale}px`, textIndent: `${(p.first - p.left) * scale}px`, textAlign: p.justified ? "justify" : "",
      } : {}),
    });
    if (showText) pv.append(txt);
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
    // 在「加文字」等其他工具時點清單：先切回改文字，不然兩個面板疊在一起
    b.addEventListener("click", async () => { if (mode !== "edit") await setMode("edit"); activate(s, undefined, true); });
    li.append(b);
    list.append(li);
  }
  if (!list.children.length) list.append(h("li", { class: "hint" }, spans.length ? t.noMatch : t.noTextOnPage));
}

// ---------------- 選取與編輯 ----------------
async function select(s: Span, scroll = false) {
  hidePreview();
  selected = s;
  showEditor(s);
  if (isScan(s)) {
    // 掃描行：量原字的樣子（紙色、字色）
    await ensureLook(s);
    if (selected !== s) return;
    if (s.scan.look) { setColor("eBg", s.scan.look.paper); setColor("eColor", s.scan.look.ink); }
  } else {
    const bg = await engine.detectBackground(pageIndex, s.bbox);
    if (selected !== s) return;
    setColor("eBg", bg);
  }
  await updatePlan();
  renderOverlay(); renderList();
  if (scroll) {
    const scale = displayScale();
    $("#canvasWrap").scrollTo({ top: Math.max(0, s.bbox[1] * scale - 120), behavior: "smooth" });
  }
}

// ---------------- 直接在頁面上編輯（點文字就在原位置輸入） ----------------
let inlineEl: HTMLTextAreaElement | null = null;
let inlineFor: Span | null = null;
let inlineOriginal = "";
/** 側邊面板選到這一段時的文字（Esc 回到這裡；頁面上的編輯框要等背景色量好才開，這之前就可能已經在面板打字） */
let panelOriginal = "";
let committing: Promise<void> | null = null;
/** 有直接編輯還在套用中時，先等它做完（換頁、下載、復原前呼叫） */
const settle = () => committing ?? Promise.resolve();

/** 點文字：先把正在編輯的那段套用掉，再在新位置打開編輯框 */
async function activate(s: Span, clientX?: number, scroll = false, clientY?: number) {
  if (inlineEl && inlineFor && inlineFor.id === s.id && inlineFor.text === s.text) return;
  if (inlineEl) {
    const was = { origin: s.origin, text: s.text };
    await commitInline();
    // 套用後頁面重新載入，區塊 id 可能變了：用位置與文字找回同一段
    s = spans.find(x => x.text === was.text && Math.abs(x.origin[0] - was.origin[0]) < 1 && Math.abs(x.origin[1] - was.origin[1]) < 1) ?? s;
    if (inlineEl) return; // 套用失敗：留在原本的編輯框
  }
  await select(s, scroll);
  if (selected) openInline(selected, clientX, clientY);
}

/** PDF 字型名稱 → CSS 字型清單（電腦上有同名字型就會用它，外觀最接近） */
const catalogFaces = new Map<string, string>();
const SYMBOL_FAMILY = /^(Symbol|Wingdings[ -]?\d?|Webdings|ZapfDingbats|ZapfDingbatsITC|Marlett|MT ?Extra)$/i;
function cssFamilies(s: Span): string {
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
  return [...list, getComputedStyle(document.documentElement).fontFamily].join(", ");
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

function styleInline() {
  const s = inlineFor, ta = inlineEl;
  if (!s || !ta) return;
  const scale = displayScale();
  const size = parseFloat($<HTMLInputElement>("#eSize").value) || s.size;
  const k = size / s.size;
  const fg = fromHex($<HTMLInputElement>("#eColor").value) ?? s.color;
  const bg = fromHex($<HTMLInputElement>("#eBg").value) ?? [1, 1, 1];
  // 讓第一行的基線剛好落在原文的基線：上緣 = 基線 − 行內基線位置（字的上下高度取自原文外框）
  // 段落：外框是整段，下緣改用字級估；行距用段落原本的行距，首行縮排用 text-indent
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
  const ls = (target - ctx.measureText(line).width) / [...line].length;
  return Math.abs(ls) < px * 0.2 ? `${ls.toFixed(2)}px` : "";
}
/**
 * 自動換行的寬度（pt，從文字起點算）：使用者拉過右邊的拉桿就用拉的寬度；
 * 否則到頁面右邊界（留和左邊差不多的邊距）。直排、斜的文字不換行（null）。
 */
function wrapLimit(s: Span): number | null {
  if (isScan(s)) return null; // 掃描行：一行，不自動換行
  // 段落：寬度就是段落寬（從編輯框左緣算）；拉過拉桿就用拉的寬度
  if (isPara(s)) return inlineW ?? s.para!.right - boxLeft(s);
  if (Math.abs(s.dir[0] - 1) > 0.01 || Math.abs(s.dir[1]) > 0.01) return null;
  if (inlineW !== null) return inlineW;
  // 左邊距用整頁最左邊的字量（不是這段自己的位置：右邊那一欄的金額離左邊很遠，用它會幾乎沒有空間、多打一位數就被換行）
  const pageLeft = spans.reduce((m, x) => (x.text.trim() ? Math.min(m, x.bbox[0]) : m), s.bbox[0]);
  const margin = Math.max(18, Math.min(54, pageLeft));
  // 一個數字或單字（沒有空白、不是中日韓文字）不能從中間斷開：可以伸進邊距，到離頁緣 18pt 才換行
  const v = inlineEl && inlineFor === s ? inlineEl.value : "";
  const word = !!v && !/\s/.test(v) && !/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(v);
  return Math.max(s.bbox[2] - s.origin[0], pageW - (word ? 18 : margin) - s.origin[0]);
}
function autosizeInline() {
  const ta = inlineEl, s = inlineFor;
  if (!ta || !s) return;
  const scale = displayScale(), lh = parseFloat(ta.style.lineHeight);
  const limit = wrapLimit(s);
  // 先量不換行時的寬度；超過寬度上限（或使用者拉過寬度）就固定寬度、自動換行
  ta.classList.remove("wrapping");
  ta.style.minWidth = inlineW !== null || isPara(s) ? "0px" : `${(s.bbox[2] - s.origin[0]) * scale}px`;
  ta.style.width = "0px";
  const natural = ta.scrollWidth + 4;
  const maxPx = limit === null ? Infinity : limit * scale;
  const wrap = inlineW !== null || natural > maxPx || isPara(s);
  ta.classList.toggle("wrapping", wrap);
  ta.style.width = `${wrap ? maxPx : natural}px`;
  ta.style.height = "0px";
  ta.style.height = `${Math.max(ta.value.split("\n").length * lh, wrap ? ta.scrollHeight : 0)}px`;
  placeGrip();
}
/** 編輯框右邊的拉桿：拖拉調整寬度，文字依寬度自動換行 */
let gripEl: HTMLElement | null = null;
let inlineW: number | null = null;
let moveEl: HTMLElement | null = null;
function placeGrip() {
  const ta = inlineEl, s = inlineFor;
  // 左上角的移動把手（任何方向的文字都可以移動）
  if (ta && s) {
    if (!moveEl) {
      const mv = h("div", { class: "inline-move", id: "inlineMove", title: t.moveHint, role: "button", "aria-label": t.moveHint });
      mv.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/></svg>';
      mv.addEventListener("pointerdown", (e) => { if (busy || !inlineFor) return; e.preventDefault(); e.stopPropagation(); startMove(inlineFor, e, mv); });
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
        inlineW = Math.max(Math.max(sp.size, 12) * (isPara(sp) ? 3 : 1), Math.min(pageW - x0, x - x0));
        $<HTMLInputElement>("#eX1").value = String(round1(x0 + inlineW));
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

function openInline(s: Span, clientX?: number, clientY?: number) {
  closeInline(false);
  const ta = document.createElement("textarea");
  ta.className = "inline-edit";
  ta.spellcheck = false;
  ta.wrap = "off";
  ta.setAttribute("aria-label", t.editBlock(s.text));
  ta.title = t.inlineHint;
  ta.value = $<HTMLTextAreaElement>("#eText").value;
  inlineEl = ta; inlineFor = s; inlineOriginal = ta.value; inlineW = null;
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
  ta.addEventListener("input", () => {
    ta.classList.remove("error");
    const panel = $<HTMLTextAreaElement>("#eText");
    panel.value = ta.value;
    panel.dispatchEvent(new Event("input"));
    autosizeInline();
  });
  ta.addEventListener("compositionstart", () => hidePreview()); // 輸入法組字時用瀏覽器字型顯示
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); cancelInline(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitInline(); }
  });
}
// ---------------- 編輯中預覽實際結果（原字型） ----------------
// 打字時編輯框用瀏覽器字型（游標、輸入法才正常）；停下來 0.35 秒就請引擎照套用的流程寫一次、畫出改到的範圍再還原，
// 把那張圖蓋在頁面上、編輯框的字變透明（只留游標）：看到的就是套用後的樣子，包括往右推、往下推、段落重排。
let truePreview: HTMLCanvasElement | null = null;
let previewTimer = 0, previewSeq = 0, previewLs = "", previewErr = false;
/** 停止打字後多久預覽：一般 0.18 秒；上一次預覽算得久（大頁、整段重排）就等久一點，免得打字中一直重算 */
let previewDelay = 180;
function hidePreview() {
  previewSeq++;
  clearTimeout(previewTimer);
  // 預覽時發現放不下的提示：一改字就先拿掉（之後重新預覽）
  if (previewErr) {
    previewErr = false;
    inlineEl?.classList.remove("error");
    // 側邊面板上的同一句也拿掉（縮短到放得下之後，舊的「放不下」不能還留著）
    $("#editError").textContent = "";
    status(inlineFor ? (isPara(inlineFor) ? t.paraInline : t.inlineHint) : "", "info", true);
  }
  const had = !!truePreview;
  truePreview?.remove();
  truePreview = null;
  if (inlineEl?.classList.contains("previewing")) {
    inlineEl.classList.remove("previewing");
    inlineEl.style.letterSpacing = previewLs;
  }
  if (had && !inlineEl) renderOverlay();
}
function schedulePreview() {
  hidePreview();
  if (!selected || isScan(selected) || mode !== "edit") return;
  previewTimer = window.setTimeout(() => void runPreview(), previewDelay);
}
/** 和套用時一樣的請求（直接編輯時的範圍延伸、自動換行也照做）；沒有改動就回傳 null */
async function previewRequest(sel: Span): Promise<EditRequest | null> {
  const inline = inlineEl && inlineFor === sel ? inlineEl : null;
  let text = stripEmoji(inline ? inline.value : $<HTMLTextAreaElement>("#eText").value).text;
  const size = parseFloat($<HTMLInputElement>("#eSize").value);
  const color = fromHex($<HTMLInputElement>("#eColor").value);
  const bg = fromHex($<HTMLInputElement>("#eBg").value);
  const r = readRange();
  if (!text.trim() || !(size > 0) || !color || !bg || !r) return null;
  const changed = text !== sel.text || Math.abs(size - round1(sel.size)) > 0.01 || toHex(color) !== toHex(sel.color);
  if (!changed) return null;
  let bbox: Rect = r;
  if (inline && !isPara(sel)) {
    const scale = displayScale();
    if (inline.classList.contains("wrapping")) {
      const w = inline.offsetWidth / scale;
      try { text = await engine.wrapText(pageIndex, sel.id, text, w, { line: lineMode, block: blockMode(), size: lineMode && !sizeTouched ? undefined : size }); } catch { /* 照原文字 */ }
      bbox = [r[0], r[1], Math.ceil((sel.origin[0] + w) * 2) / 2, r[3]];
    } else {
      const right = (parseFloat(inline.style.left) + inline.offsetWidth) / scale + 1;
      if (right > r[2]) bbox = [r[0], r[1], Math.ceil(right * 2) / 2, r[3]];
    }
  }
  const multi = /\n/.test(text) || isPara(sel);
  const base = { text, bg, bbox, pushDown: multi && pushDown };
  return blockMode() || lineMode
    ? { ...base, ...(sizeTouched ? { size } : {}), ...(colorTouched ? { color } : {}) }
    : { ...base, size, color };
}
async function runPreview() {
  const sel = selected;
  if (!sel || busy || committing) return;
  const seq = ++previewSeq;
  const req = await previewRequest(sel);
  if (!req || seq !== previewSeq || selected !== sel) return;
  const scale = displayScale(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  let p: EditPreview;
  const t0 = performance.now();
  try {
    p = await engine.previewEdit(pageIndex, sel.id, req, { line: lineMode, block: blockMode() }, scale * dpr);
    previewDelay = performance.now() - t0 > 250 ? 350 : 180;
  } catch (err) {
    // 放不下之類：先標出來（套用時會說明原因）；缺字型等由字型提示處理
    if (seq === previewSeq && selected === sel && err instanceof EngineCallError && /^(overflow|overflow-height|push-overflow|push-unsupported)$/.test(err.code)) {
      inlineEl?.classList.add("error");
      // 側邊面板看得到時只寫在面板上，不在頁面下方重複一次
      const errEl = $("#editError");
      if (panelInUse()) { errEl.textContent = errText(err); status(""); } else status(errText(err), "error");
      offerFit(err);
      previewErr = true;
    }
    return;
  }
  if (seq !== previewSeq || selected !== sel) return;
  const cv = document.createElement("canvas");
  cv.className = "true-preview";
  cv.width = p.width; cv.height = p.height;
  cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  Object.assign(cv.style, {
    left: `${p.rect[0] * scale}px`, top: `${p.rect[1] * scale}px`,
    width: `${(p.rect[2] - p.rect[0]) * scale}px`, height: `${(p.rect[3] - p.rect[1]) * scale}px`,
  });
  $("#inlineLayer").prepend(cv);
  truePreview = cv;
  const ta = inlineEl;
  if (ta && inlineFor === sel) {
    previewLs = ta.style.letterSpacing;
    // 單行：字距調成和實際寫出的寬度一樣，透明的字和畫出來的字對齊，游標才會落在對的字之間
    const value = ta.value;
    if (!isPara(sel) && p.widths.length === 1 && !value.includes("\n")) {
      const ctx = document.createElement("canvas").getContext("2d");
      const cs = getComputedStyle(ta);
      if (ctx && value) {
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const n = [...value].length;
        const ls = (p.widths[0] * scale - ctx.measureText(value).width) / n;
        if (Math.abs(ls) < parseFloat(cs.fontSize) * 0.3) ta.style.letterSpacing = `${ls.toFixed(2)}px`;
      }
    } else if (isPara(sel) && p.widths.length) {
      // 段落：瀏覽器字型和 PDF 字型的字寬不同，編輯框裡的斷行、游標會和畫出來的字錯開。
      // 用實際寫出的各行總寬校正字距（平均分到每個字），斷行和游標就接近畫出來的樣子
      const ctx = document.createElement("canvas").getContext("2d");
      const cs = getComputedStyle(ta);
      const flat = value.replace(/\n/g, "");
      if (ctx && flat) {
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        // 斷行處的空白不會寫出來（不算寬度）
        const breaks = /\s/.test(flat) ? (p.widths.length - 1) * ctx.measureText(" ").width : 0;
        const target = p.widths.reduce((a, w) => a + w, 0) * scale;
        const ls = (target - (ctx.measureText(flat).width - breaks)) / [...flat].length;
        if (Math.abs(ls) < parseFloat(cs.fontSize) * 0.2) ta.style.letterSpacing = `${ls.toFixed(2)}px`;
      }
    }
    ta.classList.add("previewing");
  } else renderOverlay();
}

function closeInline(redraw = true) {
  hidePreview();
  inlineEl?.remove();
  gripEl?.remove();
  moveEl?.remove();
  inlineEl = null; inlineFor = null; gripEl = null; moveEl = null; inlineW = null;
  if (redraw) renderOverlay();
}
function cancelInline() {
  const panel = $<HTMLTextAreaElement>("#eText");
  panel.value = inlineOriginal;
  panel.dispatchEvent(new Event("input"));
  closeInline();
  status("");
}
/** 套用直接編輯：文字變寬就把範圍右緣延伸到編輯框的寬度，再走一般的套用流程 */
function commitInline(): Promise<void> {
  if (!inlineEl || !inlineFor) return Promise.resolve();
  if (committing) return committing;
  const ta = inlineEl;
  if (ta.value === inlineOriginal) { closeInline(); status(""); return Promise.resolve(); }
  committing = (async () => {
    const scale = displayScale();
    const r = readRange();
    let text = ta.value;
    if (isPara(inlineFor) || isScan(inlineFor)) {
      // 段落：引擎依段落寬度自己重排；掃描行：照打的字寫，不換行（範圍右緣 = 段落寬，拉過拉桿時已經更新）
    } else if (ta.classList.contains("wrapping") && selected && inlineFor) {
      // 自動換行：用引擎依實際字型寬度斷行（編輯框裡的換行只是瀏覽器字型的近似），範圍右緣 = 編輯框右緣
      const w = ta.offsetWidth / scale;
      const size = parseFloat($<HTMLInputElement>("#eSize").value) || inlineFor.size;
      try {
        text = await engine.wrapText(pageIndex, selected.id, text, w, { line: lineMode, block: blockMode(), size: lineMode && !sizeTouched ? undefined : size });
      } catch { /* 量不到（例如缺字型）：照原文字套用，由套用流程顯示原因 */ }
      $<HTMLInputElement>("#eX1").value = String(Math.ceil((inlineFor.origin[0] + w) * 2) / 2);
    } else {
      const right = (parseFloat(ta.style.left) + ta.offsetWidth) / scale + 1;
      if (r && right > r[2]) $<HTMLInputElement>("#eX1").value = String(Math.ceil(right * 2) / 2);
    }
    const panel = $<HTMLTextAreaElement>("#eText");
    panel.value = text;
    fitLines();
    const ok = await apply(new Event("submit"));
    if (!ok && inlineEl) { inlineEl.classList.add("error"); inlineEl.focus(); }
  })().finally(() => { committing = null; });
  return committing;
}
/** 放不下時在提示後面附「縮小到 X pt」按鈕（側邊面板的錯誤訊息和頁面下方的提示都有） */
function offerFit(err: unknown) {
  const k = fitSize(err, parseFloat($<HTMLInputElement>("#eSize").value));
  if (k === null) return;
  const make = () => {
    const b = h("button", { type: "button", class: "btn small fit-size" }, t.fitSize(k)) as HTMLButtonElement;
    b.addEventListener("click", () => {
      const el = $<HTMLInputElement>("#eSize");
      el.value = String(k);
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
/**
 * 使用者正在用側邊面板（最後是在面板裡點或打字、或沒在頁面上直接改），而且面板在畫面上：
 * 錯誤只寫在面板上；在頁面上直接改、或面板不在畫面上（手機）時只用頁面下方的提示。
 * 不能只看焦點：Safari 點按鈕不會把焦點移到按鈕上
 */
let lastInPanel = false;
for (const ev of ["pointerdown", "keydown", "focusin"]) document.addEventListener(ev, (e) => {
  const el = e.target as Element | null;
  if (el?.closest?.("#editForm")) lastInPanel = true;
  else if (inlineEl && el === inlineEl) lastInPanel = false;
}, true);
function panelInUse(): boolean {
  const form = $("#editForm");
  return (lastInPanel || !inlineEl) && onScreen(form);
}

// 點編輯框以外的地方（側邊面板、其他文字框除外）= 套用
document.addEventListener("pointerdown", (e) => {
  const target = e.target as HTMLElement;
  if (!inlineEl || inlineEl.contains(target) || $("#editPanel").contains(target) || target.closest(".box, .span-item, .inline-grip, .inline-move, .fit-size")) return;
  // 按「上一步／下一步」= 放棄還沒套用的直接編輯（不是先套用再復原）
  if (target.closest("#undo, #redo")) return;
  commitInline();
}, true);

function setColor(id: string, c: RGB) {
  $<HTMLInputElement>(`#${id}`).value = toHex(c);
  $<HTMLInputElement>(`#${id}Pick`).value = toHex(c);
}

function showEditor(s: Span | null) {
  $("#editForm").hidden = !s;
  $("#editHint").hidden = !!s || mode !== "edit";
  // 空白頁（例如剛插入的）：沒有虛線框可以點，改說要用「加文字」
  $("#editHint").textContent = spans.some(sp => sp.text.trim()) ? t.editHint : t.noTextHint;
  $("#editError").textContent = "";
  if (!s) { renderOverlay(); renderList(); updateScanBox(); return; }
  $<HTMLTextAreaElement>("#eText").value = panelOriginal = s.text;
  $<HTMLInputElement>("#eSize").value = String(round1(s.size));
  setColor("eColor", s.color);
  setRange(s.bbox);
  $("#overlapNote").textContent = "";
  $("#pushWrap").hidden = true;
  pushOffered = false;
  sizeTouched = colorTouched = false;
  // 掃描行：沒有背景色、範圍可調（擦的是原字的像素），改成選字型風格
  const scan = isScan(s);
  $("#scanStyleWrap").hidden = !scan;
  $("#bgWrap").hidden = scan;
  $("#rangeBox").hidden = scan;
  scanStyle = "";
  $<HTMLSelectElement>("#scanStyle").value = "";
  document.getElementById("scanLocalBox")?.remove();
  updateScanBox();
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
  // 表情符號寫不成 PDF 文字：套用時會略過，字型說明只看其他字（以前整段說「找不到字型」）
  const { text, skipped: emoji } = stripEmoji($<HTMLTextAreaElement>("#eText").value);
  if (isScan(selected)) { await updateScanPlan(selected, text, seq); return; }
  const plan = (txt: string) => (blockMode() ? engine.planBlockEdit(pageIndex, selected!.id, txt) : lineMode ? engine.planLineEdit(pageIndex, selected!.id, txt) : engine.planEdit(pageIndex, selected!.id, txt));
  const bold = selected.bold;
  let p = await plan(text);
  let loaded = false;
  // 字型提示用「結果最不一致的那一段」原本的字型（整行編輯時可能不是第一段）
  const baseFont = p.font?.baseFont ?? selected.baseFont;
  // 比對本機字型、開源字型時用真實名稱（BaseFont 可能只是 CIDFont+F2 這種代號）
  const label = p.font?.realName ?? (p.font ? p.font.baseFont : selected.realName ?? baseFont);
  if (!p.exact && registeredFrom.get(baseFont) !== "catalog" && (await loadCatalogFont(baseFont, label))) {
    // 原文用的是網站有提供的開源字型 → 自動下載同一套來補字
    p = await plan(text);
    loaded = true;
  }
  // 原字型缺字 → 依原字型的風格與粗細挑替代字型；已經在用的備援字型風格不合（例如原文是明體、卻用了先載好的黑體），也改下載對的那套
  const want: FallbackWant = { bold, kind: p.font?.kind ?? selected.kind, weight: p.font?.weight ?? selected.weight };
  // 原字型的名稱看得出是繁中或簡中字型（例如 Noto Serif CJK TC）：補字跟這一行走，不看整頁
  // （同一頁有日文、韓文時整頁會被當成日文，簡體字就只會去找日文字型）
  if (!/[\u3040-\u30ff\u31f0-\u31ff\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(text)) {
    const own = fontRegion([p.font?.baseFont ?? selected?.baseFont ?? "", p.font?.realName ?? selected?.realName ?? ""]);
    if (own === "TC" || own === "SC") want.region = own;
  }
  const needBetter = p.source === "fallback" && !fallbackDone.has(fallbackSpec(text, want).file);
  if (((!p.source && p.needFontFor) || needBetter) && (await ensureFallbackFont(text, want))) {
    // 原字型缺字 → 依文字的書寫系統下載對應的備援字型（第一次較久）
    p = await plan(text);
    loaded = true;
  }
  // 依文件挑的是繁中字型、打的卻是簡體字（例如簡體文件用了繁中字型名稱），或反過來：改用另一套再試
  const alt = otherHan(want, text);
  if (!p.source && p.needFontFor && alt && (await ensureFallbackFont(text, alt))) {
    p = await plan(text);
    loaded = true;
  }
  if (seq !== planSeq || !selected) return;
  // 剛下載好字型：預覽可能剛才因為缺字型做不出來，現在重做（不然要再打一個字才會出現）
  if (loaded && !truePreview) schedulePreview();
  const note = $("#planNote");
  if (!text.trim()) { note.className = "plan"; note.textContent = ""; note.dataset.key = ""; return; }
  const missing = p.missing.join("");
  let cls: string, msg: string;
  if (p.unsupported) {
    cls = "plan error"; msg = "✕ " + t.errScript;
  } else if (p.exact) {
    cls = "plan ok";
    msg = p.nearby ? t.okNearby(p.nearby)
      : p.source === "original" ? (p.fromOtherSubset ? t.okOriginalOther : t.okOriginal)
      : p.source === "standard" ? t.okStandard
      : registeredFrom.get(baseFont) === "catalog" ? t.okCatalog(label)
      : t.okSame;
  } else if (p.source === "registered") {
    cls = "plan warn"; msg = t.warnUserFile(missing, label);
  } else if (p.source === "fallback") {
    cls = "plan warn"; msg = (p.mixed ? t.warnMixed : t.warnFallback)(missing, fallbackDisplayName(p.fallbackName ?? "Noto Sans"));
    if (want.kind || (want.weight && want.weight !== 400)) msg += " " + t.styleMatched;
    if (p.fauxBold) msg += " " + t.fauxBold;
  } else {
    cls = "plan error"; msg = "✕ " + t.errNoFont(missing);
  }
  // 點到符號（根號等）還沒打新字：先說明框裡的字母其實是符號
  if (selected.symbol && p.exact && !p.nearby) msg = "ⓘ " + t.symbolBox;
  // 表情符號會略過：另起一行、用警告色，不和「✓ 完全一致」混在同一句（字型本身沒問題）
  const skipLine = emoji ? a.willSkip.replace("{chars}", emoji) : "";
  // 半形標點、英數字原字型沒有，但有全形的（中文字型的子集常見，例如原文是「！」、使用者打了「!」）→ 提議改用全形
  let fw: { text: string; chars: string } | null = null;
  const halves = p.missing.filter(ch => /^[\x21-\x7e]$/.test(ch));
  if (!p.exact && halves.length) {
    const full = (ch: string) => String.fromCodePoint(ch.codePointAt(0)! + 0xfee0);
    const q = await plan([...text].map(ch => (halves.includes(ch) ? full(ch) : ch)).join(""));
    if (seq !== planSeq || !selected) return;
    const ok = halves.filter(ch => !q.missing.includes(full(ch)) && (q.source === "original" || q.missing.length < p.missing.length));
    if (ok.length) fw = { text: [...text].map(ch => (ok.includes(ch) ? full(ch) : ch)).join(""), chars: ok.map(full).join("") };
  }
  // 內容沒變就不要重建：重建會換掉「選擇字型檔」的 <input>，Safari 在 input 被移除後就讀不到已選的檔案
  const key = [cls, msg, skipLine, p.exact, baseFont, label, localFontTried.get(baseFont) ?? "", fw?.text ?? ""].join("|");
  if (note.dataset.key === key) return;
  note.dataset.key = key;
  note.className = cls;
  note.textContent = msg;
  if (skipLine) note.append(h("span", { class: "plan-skip" }, skipLine));
  if (fw) {
    const use = fw;
    const b = h("button", { type: "button", class: "btn small fw-offer", id: "useFullWidth" }, t.fullWidthOffer(use.chars));
    b.addEventListener("click", () => {
      const panel = $<HTMLTextAreaElement>("#eText");
      panel.value = use.text;
      panel.dispatchEvent(new Event("input"));
      inlineEl?.focus();
    });
    note.append(h("br"), b);
  }
  if (!p.exact) offerFontOptions(note, baseFont, label, want.kind, /[㐀-鿿]/.test(text));
}

// ---------------- 網站提供的開源字型（方法 4） ----------------
const registeredFrom = new Map<string, "catalog" | "local" | "file">();
let catalogPromise: Promise<CatalogFace[]> | null = null;
// 目錄抓不到（網路斷掉等）不要記住空清單，下次再抓
const getCatalog = () => (catalogPromise ??= fetch(`${FONT_BASE}catalog.json`)
  .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
  .catch(() => { catalogPromise = null; return []; }));
/** 每個字型只下載一次；下載中再被問到（例如選取時與打字後的排版檢查同時跑）就等同一個下載，不要當成「沒有」而改用備援字型 */
const catalogLoads = new Map<string, Promise<boolean>>();
/** 原字型在目錄裡有同一套 → 下載並註冊，回傳是否已載入 */
function loadCatalogFont(baseFont: string, label: string): Promise<boolean> {
  let p = catalogLoads.get(baseFont);
  if (!p) {
    p = fetchCatalogFont(baseFont, label).then(r => {
      if (r === "retry") catalogLoads.delete(baseFont); // 下載失敗或目錄暫時抓不到 → 之後可以再試
      return r === "loaded";
    });
    catalogLoads.set(baseFont, p);
  }
  return p;
}
async function fetchCatalogFont(baseFont: string, label: string): Promise<"loaded" | "none" | "retry"> {
  const catalog = await getCatalog();
  const face = matchCatalog(label, catalog) ?? matchCatalog(baseFont, catalog);
  if (!face) return catalog.length ? "none" : "retry";
  try {
    await withBusy(t.downloadingFont(`${face.family} ${face.style}`, mb(face.bytes)), async () => {
      const res = await fetch(`${FONT_BASE}${face.file}`);
      if (!res.ok) throw new Error(t.fontFailed(res.status));
      await engine.registerFont(baseFont, new Uint8Array(await res.arrayBuffer()), { trustName: true, matchName: label });
      registeredFrom.set(baseFont, "catalog");
      status("");
    });
    return "loaded";
  } catch (err) {
    status((err as Error).message, "error");
    return "none"; // 下載失敗只試一次，免得每打一個字就重下載、重報錯
  }
}

// ---------------- 備援字型：依書寫系統挑選 ----------------
const FALLBACKS = {
  TC: { family: "Noto Sans TC", file: "NotoSansTC", aliases: ["Noto Sans CJK TC", "Source Han Sans TC", "思源黑體"] },
  SC: { family: "Noto Sans SC", file: "NotoSansSC", aliases: ["Noto Sans CJK SC", "Source Han Sans SC", "Source Han Sans CN", "思源黑体"] },
  JP: { family: "Noto Sans JP", file: "NotoSansJP", aliases: ["Noto Sans CJK JP", "Source Han Sans JP", "Source Han Sans"] },
  KR: { family: "Noto Sans KR", file: "NotoSansKR", aliases: ["Noto Sans CJK KR", "Source Han Sans KR"] },
  LATIN: { family: "Noto Sans", file: "NotoSans", aliases: [] as string[] },
} as const;
type FallbackKey = keyof typeof FALLBACKS;
/** 備援字型在中日文介面用當地通稱，例如「思源黑體（Noto Sans TC）」 */
const LOCAL_FONT_NAMES: Partial<Record<LocaleCode, Record<string, string>>> = {
  "zh-TW": { "Noto Sans TC": "思源黑體", "Noto Serif TC": "思源宋體", "TW-Kai": "全字庫正楷體", "jf open huninn": "jf open 粉圓", "Noto Sans SC": "思源黑體簡體", "Noto Sans JP": "思源黑體日文", "Noto Serif JP": "思源宋體日文", "Noto Sans KR": "思源黑體韓文" },
  "zh-CN": { "Noto Sans TC": "思源黑体繁体", "Noto Serif TC": "思源宋体繁体", "TW-Kai": "全字库正楷体", "jf open huninn": "jf open 粉圆", "Noto Sans SC": "思源黑体", "Noto Sans JP": "思源黑体日文", "Noto Serif JP": "思源宋体日文", "Noto Sans KR": "思源黑体韩文" },
  ja: { "Noto Sans JP": "源ノ角ゴシック", "Noto Serif JP": "源ノ明朝" },
};
function fallbackDisplayName(name: string): string {
  const family = name.replace(/ (Light|Medium|Bold)$/, "");
  const local = LOCAL_FONT_NAMES[locale]?.[family];
  return local ? `${local}（${name}）` : name;
}
/** 這段文字該用哪一套備援字型 */
function fallbackFor(text: string): FallbackKey {
  if (/[ᄀ-ᇿ㄰-㆏가-힣]/.test(text)) return "KR";
  if (/[぀-ヿㇰ-ㇿ]/.test(text)) return "JP";
  if (/[㐀-鿿豈-﫿　-〿＀-￯]/.test(text)) return pageHan ?? HAN_FALLBACK[locale];
  return "LATIN";
}
/**
 * 繁中替代字型依原字型的風格挑（原字型是商用字型、電腦也沒有時）：
 * 黑體 → 思源黑體、明體／宋體／仿宋 → 思源宋體、楷書 → 全字庫正楷體、圓體 → jf open 粉圓；再挑最接近的字重。
 */
const TC_STYLES: Record<FontKind, { family: string; file: string; weights: Record<number, string>; aliases: string[] }> = {
  sans: { family: "Noto Sans TC", file: "NotoSansTC", weights: { 300: "Light", 400: "Regular", 500: "Medium", 700: "Bold" }, aliases: [...FALLBACKS.TC.aliases] },
  serif: { family: "Noto Serif TC", file: "NotoSerifTC", weights: { 300: "Light", 400: "Regular", 500: "Medium", 700: "Bold" }, aliases: ["Noto Serif CJK TC", "Source Han Serif TC", "思源宋體"] },
  kai: { family: "TW-Kai", file: "TWKai", weights: { 400: "Regular" }, aliases: ["全字庫正楷體", "TW-Kai-98_1"] },
  rounded: { family: "jf open huninn", file: "JfOpenHuninn", weights: { 400: "Regular" }, aliases: ["jf open 粉圓", "jf-openhuninn-2.1"] },
};
/** 日文明體（源ノ明朝）：日文講義、日文書的內文 */
const JP_SERIF = { family: "Noto Serif JP", file: "NotoSerifJP", weights: { 400: "Regular", 500: "Medium", 700: "Bold" } as Record<number, string>, aliases: ["Noto Serif CJK JP", "Source Han Serif JP", "Source Han Serif", "源ノ明朝"] };
const LATIN_SERIF = { family: "Noto Serif", file: "NotoSerif", weights: { 400: "Regular", 700: "Bold" } as Record<number, string>, aliases: [] as string[] };
/** 想要的替代字型：粗體、原字型風格、原字型粗細；region：漢字用哪個地區的字形（掃描行由介面決定，省略＝看文字） */
export interface FallbackWant { bold: boolean; kind?: FontKind; weight?: number; region?: HanRegion }
/** 這段文字、這種風格該用哪一個備援字型檔 */
function fallbackSpec(text: string, want: FallbackWant) {
  const key: FallbackKey = want.region ?? fallbackFor(text);
  // 漢字地區：引擎有好幾套都寫得出來時（例如先預載了繁中、又為假名下載了日文），用它挑對的那套
  const region = key === "LATIN" ? undefined : key;
  const weight = want.weight ?? (want.bold ? 700 : 400);
  const nearest = (weights: Record<number, string>) =>
    Object.keys(weights).map(Number).sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || b - a)[0];
  const st = key === "TC" ? TC_STYLES[want.kind ?? "sans"]
    : key === "JP" && (want.kind === "serif" || want.kind === "kai") ? JP_SERIF
    : key === "LATIN" && want.kind === "serif" ? LATIN_SERIF : null;
  if (st) {
    const w = nearest(st.weights);
    const style = st.weights[w];
    return { file: `${st.file}-${style}.ttf`, name: style === "Regular" ? st.family : `${st.family} ${style}`,
      aliases: style === "Regular" ? st.aliases : [], meta: { kind: key === "TC" ? (want.kind ?? "sans") : "serif" as FontKind, weight: w, region } };
  }
  const fb = FALLBACKS[key];
  const bold = weight >= 600;
  return { file: `${fb.file}-${bold ? "Bold" : "Regular"}.ttf`, name: `${fb.family}${bold ? " Bold" : ""}`,
    aliases: bold ? [] : [...fb.aliases], meta: { kind: "sans" as FontKind, weight: bold ? 700 : 400, region } };
}
/** 備援字型是繁中（或簡中）時，換成另一套的要求；不是繁簡中文就回傳 null */
function otherHan(want: FallbackWant, text: string): FallbackWant | null {
  if (!/[㐀-鿿]/.test(text)) return null;
  const region = fallbackSpec(text, want).meta.region;
  return region === "TC" ? { ...want, region: "SC" } : region === "SC" ? { ...want, region: "TC" } : null;
}
/** 備援字型下載工作（同一個檔只下載一次；背景預載與使用者觸發共用） */
const fallbackJobs = new Map<string, Promise<void>>();
const fallbackDone = new Set<string>();
function loadFallback(text: string, want: FallbackWant) {
  const { file, name, aliases, meta } = fallbackSpec(text, want);
  let job = fallbackJobs.get(file);
  if (!job) {
    job = (async () => {
      const res = await fetch(`${FONT_BASE}${file}`);
      if (!res.ok) throw new Error(t.fontFailed(res.status));
      await engine.addFallbackFont(name, new Uint8Array(await res.arrayBuffer()), aliases, meta);
      fallbackDone.add(file);
    })();
    // 失敗就移除，下次需要時重新下載
    job.catch(() => fallbackJobs.delete(file));
    fallbackJobs.set(file, job);
  }
  return { job, file, name };
}
/** 需要備援字型時：已下載好就直接用；還在下載（例如背景預載中）就顯示進度等它完成 */
async function ensureFallbackFont(text: string, want: FallbackWant): Promise<boolean> {
  const { job, file, name } = loadFallback(text, want);
  if (fallbackDone.has(file)) return true;
  try {
    const size = (await getCatalog()).find((c: CatalogFace) => c.file === file)?.bytes ?? 0;
    await withBusy(t.downloadingFont(name, mb(size)), () => job);
    status("");
    return true;
  } catch (err) {
    status((err as Error).message, "error");
    return false;
  }
}
/**
 * 開檔後在背景預先下載這份文件文字對應的備援字型（中文常常要打原檔沒有的字）。
 * 省流量模式或 2G 連線不預載；失敗不提示，之後需要時照常下載。
 */
function prefetchFallbackFont() {
  const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || /2g/.test(conn?.effectiveType ?? "")) return;
  const text = spans.map(s => s.text).join("");
  if (!text.trim()) return;
  // 預載這份文件最常見的風格與粗細（例如整份是明體，就預載思源宋體）
  const count = new Map<string, number>();
  for (const s of spans) if (/[\u3400-\u9fff]/.test(s.text)) { const k = `${s.kind ?? "sans"}|${s.weight ?? 400}`; count.set(k, (count.get(k) ?? 0) + s.text.length); }
  const top = [...count].sort((a, b) => b[1] - a[1])[0]?.[0].split("|");
  const want: FallbackWant = { bold: false, kind: (top?.[0] as FontKind) ?? undefined, weight: top ? Number(top[1]) : undefined };
  const run = () => { loadFallback(text, want).job.catch(() => {}); };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(run, { timeout: 3000 }); else setTimeout(run, 1500);
}

// ---------------- 本機同名字型 / 自選字型檔 ----------------
type LocalFontData = LocalFontLike & { blob(): Promise<Blob> };
const localFontApi = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
const localFontTried = new Map<string, "missing" | "denied">();

/** 各風格可以自己安裝的免費字型（都可商用）：裝好後用「用我電腦上的其他字型」選它 */
const FREE_ALTERNATIVES: Record<FontKind, [string, string, string][]> = {
  sans: [["思源黑體", "Noto Sans TC", "https://fonts.google.com/noto/specimen/Noto+Sans+TC"], ["台北黑體", "Taipei Sans TC", "https://github.com/max32002/TaipeiSansTCBeta"]],
  serif: [["思源宋體", "Noto Serif TC", "https://fonts.google.com/noto/specimen/Noto+Serif+TC"], ["源樣明體", "GenYoMin", "https://github.com/ButTaiwan/genyo-font"]],
  kai: [["全字庫正楷體", "TW-Kai", "https://www.cns11643.gov.tw/"], ["霞鶩文楷 TC", "LXGW WenKai TC", "https://github.com/lxgw/LxgwWenkaiTC"]],
  rounded: [["jf open 粉圓", "jf open huninn", "https://github.com/justfont/open-huninn-font"], ["源泉圓體", "GenSen Rounded", "https://github.com/ButTaiwan/gensen-font"]],
};
/** 簡中介面：簡體字型與簡體名稱 */
const FREE_ALTERNATIVES_SC: Record<FontKind, [string, string, string][]> = {
  sans: [["思源黑体", "Noto Sans SC", "https://fonts.google.com/noto/specimen/Noto+Sans+SC"]],
  serif: [["思源宋体", "Noto Serif SC", "https://fonts.google.com/noto/specimen/Noto+Serif+SC"]],
  kai: [["霞鹜文楷", "LXGW WenKai", "https://github.com/lxgw/LxgwWenKai"]],
  rounded: [["思源黑体", "Noto Sans SC", "https://fonts.google.com/noto/specimen/Noto+Sans+SC"]],
};
function offerFontOptions(note: HTMLElement, baseFont: string, label: string, kind?: FontKind, han = false) {
  const tried = localFontTried.get(baseFont);
  const extra = h("div", { class: "plan-extra" });
  extra.append(h("span", {}, t.offerIntro(label)));
  // 方法 1：本機同名字型（Chrome / Edge）
  if (localFontApi && !tried) {
    const btn = h("button", { type: "button", class: "btn small" }, t.useLocal);
    btn.addEventListener("click", () => useLocalFont(baseFont, label));
    extra.append(btn);
  } else if (tried === "missing") {
    extra.append(h("span", { class: "hint small" }, t.localMissing));
  } else if (tried === "denied") {
    extra.append(h("span", { class: "hint small" }, t.localDenied));
  }
  // 電腦上名稱不同的字型（例如自己裝了源樣明體）：列出全部讓使用者挑
  if (localFontApi) {
    const other = h("button", { type: "button", class: "btn small", id: "useOtherLocal" }, t.useOtherLocal);
    other.addEventListener("click", () => chooseOtherLocalFont(extra, other, baseFont, label, kind));
    extra.append(other);
  }
  // 方法 3：自己選字型檔（所有瀏覽器）
  const pickBtn = h("label", { class: "btn small" }, t.pickFile);
  const input = h("input", { type: "file", accept: ".ttf,.otf,.ttc,.otc,font/ttf,font/otf,font/collection", class: "file-in" }) as HTMLInputElement;
  input.setAttribute("data-font-file", "");
  // 選到檔案就立刻開始讀：Safari 在 input 被移除後，已選的檔案就讀不到了
  input.addEventListener("change", () => { const f = input.files?.[0]; if (f) useFontFile(baseFont, label, f.arrayBuffer()); });
  pickBtn.append(input);
  extra.append(pickBtn, h("span", { class: "hint small" }, t.fontPrivacy));
  // 免費字型建議（中文字）：依原字型的風格
  if (han) {
    const list = h("span", { class: "hint small alt-fonts" }, t.altFontsIntro + " ");
    (locale === "zh-CN" ? FREE_ALTERNATIVES_SC : FREE_ALTERNATIVES)[kind ?? "sans"].forEach(([zh, en, url], k) => {
      if (k) list.append("、");
      list.append(h("a", { href: url, target: "_blank", rel: "noopener" }, /^zh/.test(locale) ? zh : en));
    });
    extra.append(list);
  }
  note.append(extra);
}

/** 列出電腦上已安裝的字型讓使用者挑（同風格的排前面），選了就用它補字（名稱不同，標示與原字型不同） */
async function chooseOtherLocalFont(extra: HTMLElement, btn: HTMLElement, baseFont: string, label: string, kind?: FontKind) {
  let fonts: LocalFontData[];
  try { fonts = await localFontApi!(); }
  catch { localFontTried.set(baseFont, "denied"); await updatePlan(); return; }
  if (!fonts.length) { localFontTried.set(baseFont, "denied"); await updatePlan(); return; }
  const byName = new Map<string, LocalFontData>();
  for (const f of fonts) if (!byName.has(f.fullName)) byName.set(f.fullName, f);
  const names = [...byName.keys()];
  const sameKind = (n: string) => (kind && fontKindOf([n]) === kind ? 0 : 1);
  names.sort((a, b) => sameKind(a) - sameKind(b) || a.localeCompare(b));
  const select = h("select", { class: "field", id: "otherLocalFont" }) as HTMLSelectElement;
  for (const n of names) select.append(h("option", { value: n }, n));
  const use = h("button", { type: "button", class: "btn small primary", id: "otherLocalUse" }, t.otherLocalUse);
  use.addEventListener("click", async () => {
    const f = byName.get(select.value);
    if (!f) return;
    try {
      await withBusy(t.readingLocal, async () => {
        const bytes = new Uint8Array(await (await f.blob()).arrayBuffer());
        await engine.registerFont(baseFont, bytes, { matchName: label });
        registeredFrom.set(baseFont, "local");
        status(t.otherLocalLoaded(f.fullName), "ok");
      });
    } catch (err) {
      status(t.localFailed(errText(err)), "error");
    }
    await updatePlan();
  });
  const box = h("span", { class: "other-local" });
  box.append(select, use);
  btn.replaceWith(box);
  void extra;
}

async function useFontFile(baseFont: string, label: string, data: Promise<ArrayBuffer>) {
  try {
    await withBusy(t.readingFile, async () => {
      const r = await engine.registerFont(baseFont, new Uint8Array(await data), { matchName: label });
      registeredFrom.set(baseFont, "file");
      status(r.exact ? t.fileExact(r.name) : t.fileMismatch(r.name, label), r.exact ? "ok" : "error");
    });
  } catch (err) {
    status(t.fileFailed(errText(err)), "error");
  }
  await updatePlan();
}

async function useLocalFont(baseFont: string, label: string) {
  try {
    await withBusy(t.readingLocal, async () => {
      let fonts: LocalFontData[];
      try { fonts = await localFontApi!(); }
      catch { localFontTried.set(baseFont, "denied"); return; }
      if (!fonts.length) { localFontTried.set(baseFont, "denied"); return; }
      const match = matchLocalFont(label, fonts);
      if (!match) { localFontTried.set(baseFont, "missing"); return; }
      const bytes = new Uint8Array(await (await match.blob()).arrayBuffer());
      await engine.registerFont(baseFont, bytes, { trustName: true, matchName: label });
      registeredFrom.set(baseFont, "local");
      status(t.localLoaded(match.fullName), "ok");
    });
  } catch (err) {
    status(t.localFailed(errText(err)), "error");
  }
  await updatePlan();
}

// ---------------- 套用 ----------------
async function apply(ev: Event): Promise<boolean> {
  ev.preventDefault();
  hidePreview();
  if (!selected) return false;
  if (isScan(selected)) return applyScanEdit(selected);
  const errEl = $("#editError");
  errEl.textContent = "";
  const { text, skipped: emoji } = stripEmoji($<HTMLTextAreaElement>("#eText").value);
  const size = parseFloat($<HTMLInputElement>("#eSize").value);
  const color = fromHex($<HTMLInputElement>("#eColor").value);
  const bg = fromHex($<HTMLInputElement>("#eBg").value);
  const bbox = readRange();
  if (!text.trim()) { errEl.textContent = t.errEmpty; return false; }
  if (!(size > 0)) { errEl.textContent = t.errSize; return false; }
  if (!color || !bg) { errEl.textContent = t.errColor; return false; }
  if (!bbox) { errEl.textContent = t.errRange; return false; }
  // 段落：改字後可能多出幾行，一律照「往下推」的設定處理
  const multi = /\n/.test(text) || isPara(selected);
  try {
    await withBusy(t.applying, async () => {
      await updatePlan();
      const lreq = { text, bg, bbox, pushDown: multi && pushDown, ...(sizeTouched ? { size } : {}), ...(colorTouched ? { color } : {}) };
      const used = blockMode()
        ? await engine.applyBlockEdit(pageIndex, selected!.id, lreq)
        : lineMode
        ? await engine.applyLineEdit(pageIndex, selected!.id, lreq)
        : await engine.applyEdit(pageIndex, selected!.id, { text, size, color, bg, bbox, pushDown: multi && pushDown });
      const keep = { origin: selected!.origin };
      selected = null;
      await loadPage();
      // 套用後重新選回同一位置的新區塊，方便繼續微調
      const again = spans.find(s => Math.abs(s.origin[0] - keep.origin[0]) < 1 && Math.abs(s.origin[1] - keep.origin[1]) < 1);
      closeInline();
      if (again) await select(again);
      // 重新選回的這一行已經是寫好的新字，右邊的字型說明會變成「完全一致」；
      // 剛才有字用了替代字型時改說這件事，和下方的提示一致（再改字時會重新說明）
      if (again && !used.exact) { const note = $("#planNote"); note.className = "plan warn"; note.textContent = "ⓘ " + t.appliedFallback; note.dataset.key = ""; }
      status(used.exact ? t.applied : t.appliedFallback, "ok");
      if (emoji) status(a.skippedChars.replace("{chars}", emoji), "info");
      findDirty = true;
    });
    return true;
  } catch (err) {
    errEl.textContent = err instanceof EngineCallError ? errText(err) : t.errApply(errText(err));
    showPushToggleFor(err);
    // 同一句話不要同時出現在側邊和頁面下方：在頁面上直接改、或側邊面板不在畫面上（手機）時才用下方提示
    if (!panelInUse()) { status(errEl.textContent, "error"); errEl.textContent = ""; } else { status(""); errEl.scrollIntoView({ block: "nearest" }); }
    offerFit(err);
    return false;
  }
}

// ---------------- 復原 / 下載 ----------------
async function refreshState() {
  const st = await engine.state();
  dirty = st.dirty;
  // 上一步／下一步可能還原了頁面管理（頁數改變）：重建頁碼選單與縮圖
  if (st.pages !== pageCount) {
    pageCount = st.pages;
    const sel = $<HTMLSelectElement>("#page");
    sel.innerHTML = "";
    for (let k = 0; k < pageCount; k++) sel.append(h("option", { value: String(k) }, `${k + 1} / ${pageCount}`));
    if (pageIndex >= pageCount) { pageIndex = pageCount - 1; await loadPage(); }
    sel.value = String(pageIndex);
    buildThumbs();
    syncThumb();
  }
  $<HTMLButtonElement>("#undo").disabled = !st.canUndo;
  $<HTMLButtonElement>("#redo").disabled = !st.canRedo;
}
async function undoRedo(which: "undo" | "redo") {
  await settle();
  closeInline(false);
  await withBusy(which === "undo" ? t.undoing : t.redoing, async () => {
    await engine[which]();
    findDirty = true;
    selected = null;
    // 還原的是刪頁／插頁時，目前頁碼可能超出範圍
    const st = await engine.state();
    if (pageIndex >= st.pages) pageIndex = st.pages - 1;
    await loadPage();
    status("");
  });
}
/**
 * 存檔時一起加上看不見的文字層：這次辨識過、沒改的行（圖片裡的字整份都能搜尋、複製；改過的行本來就寫了文字）。
 * 頁面管理過（旋轉、搬移）的頁辨識結果已作廢，不加。
 */
async function searchLayers(): Promise<{ page: number; lines: LinesLayer }[]> {
  const st = await engine.state();
  const out: { page: number; lines: LinesLayer }[] = [];
  for (const [page, e] of scanPages) {
    if (!e.lang || e.ops !== st.pageOps) continue;
    const edits = await engine.scanEdits(page);
    const lines = e.lines.filter(l => l.text.trim() && !edits.some(x => overlapRatio(l.bbox, x.line) > 0.5));
    if (!lines.length) continue;
    const size = await engine.pageSize(page);
    out.push({ page, lines: { width: size.width, height: size.height, lines: lines.map(l => ({ text: l.text, box: l.bbox })) } });
  }
  return out;
}
const saveAll = async () => engine.save(await searchLayers());
/** 下載檔名：塗黑工具存成 _redacted、簽署工具存成 _signed，其他用 _edited */
const outFileName = () => fileName.replace(/\.pdf$/i, "") + ({ "redact-pdf": "_redacted", "sign-pdf": signedOnce ? "_signed" : "_edited" }[app.dataset.tool ?? ""] ?? "_edited") + ".pdf";
async function download() {
  if (!await okToLeaveUnapplied()) return;
  if (app.dataset.tool === "sign-pdf" && !signedOnce && !confirm(a.noSignatureYet)) return;
  await withBusy(t.generating, async () => {
    const bytes = await saveAll();
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
    const a = h("a", { href: URL.createObjectURL(blob), download: outFileName() }) as HTMLAnchorElement;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    await refreshState();
    status(justApplied ? `${t.appliedFirst} ${t.downloaded}` : t.downloaded, "ok");
    justApplied = false;
    showNextBar();
  });
}

/**
 * 下載後的「接著處理」：和其他工具的結果畫面一樣，點了就把目前的 PDF 帶到下一個工具（不必重新選檔）。
 * 點的當下重新存一次，下載之後又改過的內容也會帶過去。
 */
function showNextBar() {
  const bar = $("#nextBar");
  const tpl = document.getElementById("next-tools") as HTMLTemplateElement | null;
  const cards = tpl ? [...tpl.content.querySelectorAll<HTMLAnchorElement>("a.tool-card")] : [];
  if (!cards.length) return;
  bar.innerHTML = "";
  bar.append(h("span", { class: "next-bar-label" }, tpl!.content.querySelector("h3")?.textContent ?? ""));
  for (const c of cards) {
    const cat = [...c.classList].find(x => x.startsWith("cat-")) ?? "";
    const chip = h("a", { class: `next-chip ${cat}`, href: c.href }) as HTMLAnchorElement;
    const ico = c.querySelector(".tool-ico");
    if (ico) chip.append(ico.cloneNode(true));
    chip.append(h("span", {}, c.querySelector(".tool-name")?.textContent ?? ""));
    chip.addEventListener("click", async (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      if (!await okToLeaveUnapplied()) return;
      const bytes = await withBusy(t.generating, saveAll);
      dirty = false; // 檔案已帶到下一個工具，離開時不再提醒未存
      const name = outFileName();
      goWithFiles(chip.href, [new File([bytes as Uint8Array<ArrayBuffer>], name, { type: "application/pdf" })]);
    });
    bar.append(chip);
  }
  const close = h("button", { type: "button", class: "next-close", "aria-label": "×", title: "×" }, "×");
  close.addEventListener("click", () => { bar.hidden = true; });
  bar.append(close);
  bar.hidden = false;
}


// ---------------- 新增物件：文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑 ----------------
const a = ANNOT_UI[locale];
let mode: Mode = "edit";
const modePanel = $("#modePanel");
const layer = $("#drawLayer");

/** 目前模式的選項（切換模式時保留） */
const opts = {
  textSize: 14, textColor: "#000000", textBold: false,
  hlColor: "#ffe14d", penColor: "#d32f2f", penWidth: 2, sigColor: "#1a237e",
  textFont: "", textFontTouched: false,
  shapeKind: "rect" as ShapeKind, shapeColor: "#d32f2f", shapeWidth: 2,
  sigTab: "draw" as "draw" | "type" | "upload" | "saved", sigName: "", sigRemember: false, /* 簽名預設不記住：共用電腦上別人看得到 */ sigSavedPick: -1,
};
let image: { bytes: Uint8Array; width: number; height: number; url: string } | null = null;
let upload: { bytes: Uint8Array; width: number; height: number; url: string } | null = null;
let sigPad: HTMLCanvasElement | null = null;

const rgb = (hex: string): RGB => fromHex(hex) ?? [0, 0, 0];
/** 畫面座標 → 頁面座標 */
function toPage(e: PointerEvent): [number, number] {
  const r = layer.getBoundingClientRect(), s = displayScale();
  return [Math.max(0, Math.min(pageW, (e.clientX - r.left) / s)), Math.max(0, Math.min(pageH, (e.clientY - r.top) / s))];
}

async function addObj(obj: NewObject) {
  try {
    await withBusy(t.applying, async () => {
      selectedObj = await engine.addObject(pageIndex, obj);
      await loadPage();
      status(a.added, "ok");
    });
    return true;
  } catch (err) {
    status(errText(err), "error");
    return false;
  }
}

async function setMode(m: Mode) {
  if (m === mode) return;
  await settle();
  closeInline(false);
  await commitText();
  mode = m;
  selected = null;
  showEditor(null);
  $("#pageBox").dataset.mode = m;
  layer.hidden = m === "edit";
  renderObjects();
  for (const b of document.querySelectorAll<HTMLButtonElement>("#modebar [data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === m));
  $("#editTitle").textContent = m === "edit" ? t.editTitle : a.modes[m];
  $("#editHint").hidden = m !== "edit";
  updateScanBox();
  modePanel.hidden = m === "edit";
  renderModePanel();
  // 這一頁沒有文字（掃描檔、空白頁）：不說「點任何文字就能修改」（點不到），掃描檔由辨識提示框說明
  status(m === "edit" && !spans.some(sp => sp.text.trim()) ? (scanPending ? "" : t.noTextHint) : a.hints[m]);
  if (m === "text") loadDocFonts();
}

function colorField(label: string, value: string, onInput: (v: string) => void, id: string) {
  const input = h("input", { type: "color", id, value }) as HTMLInputElement;
  input.addEventListener("input", () => onInput(input.value));
  const l = h("label", { class: "lbl" });
  l.append(label, input);
  return l;
}

function renderModePanel() {
  modePanel.innerHTML = "";
  modePanel.append(h("p", { class: "hint" }, a.hints[mode]));
  if (mode === "text") {
    const size = h("input", { type: "number", class: "field", id: "tbSize", min: "4", max: "200", step: "any", value: String(opts.textSize) }) as HTMLInputElement;
    size.addEventListener("input", () => { opts.textSize = Math.max(4, Math.min(200, parseFloat(size.value) || 14)); styleTextBox(); });
    const sl = h("label", { class: "lbl" }); sl.append(a.size, size);
    const bold = h("input", { type: "checkbox", id: "tbBold" }) as HTMLInputElement;
    bold.checked = opts.textBold;
    bold.addEventListener("change", () => { opts.textBold = bold.checked; styleTextBox(); });
    const bl = h("label", { class: "toggle" }); bl.append(bold, ` ${a.bold}`);
    // 字型：預設用這一頁最常用的文件字型（和原文一致）；也可以選標準字型
    const font = h("select", { class: "field", id: "tbFont" }) as HTMLSelectElement;
    font.append(h("option", { value: "" }, a.fontAuto));
    if (docFontList?.length) {
      const grp = h("optgroup", { label: a.fontDoc });
      for (const f of docFontList) grp.append(h("option", { value: f.name }, f.sample ? `${f.label} — ${f.sample}` : f.label));
      font.append(grp);
    }
    font.value = opts.textFont;
    font.addEventListener("change", () => { opts.textFont = font.value; opts.textFontTouched = true; bl.hidden = !!opts.textFont; styleTextBox(); updateTextFontNote(); });
    const fl = h("label", { class: "lbl" }); fl.append(a.font, font);
    bl.hidden = !!opts.textFont;
    modePanel.append(fl, h("div", { class: "row" }), sl, colorField(a.color, opts.textColor, v => { opts.textColor = v; styleTextBox(); }, "tbColor"), bl,
      h("p", { class: "plan", id: "tbFontNote", "aria-live": "polite" }));
    updateTextFontNote();
  } else if (mode === "image") {
    const input = h("input", { type: "file", id: "annotImage", accept: "image/*", class: "file-in" }) as HTMLInputElement;
    const btn = h("label", { class: "btn wide" }, image ? a.changeImage : a.pickImage); btn.append(input);
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const img = await readImage(f);
        if (image) URL.revokeObjectURL(image.url);
        image = { ...img, url: URL.createObjectURL(new Blob([img.bytes as Uint8Array<ArrayBuffer>])) };
        status(a.sigReady);
      } catch { status(a.errImage, "error"); }
      renderModePanel();
    });
    modePanel.append(btn);
    if (image) modePanel.append(h("img", { class: "annot-preview", src: image.url, alt: "" }));
  } else if (mode === "sign") {
    renderSignPanel();
  } else if (mode === "highlight") {
    modePanel.append(colorField(a.color, opts.hlColor, v => (opts.hlColor = v), "hlColor"));
  } else if (mode === "draw") {
    modePanel.append(colorField(a.color, opts.penColor, v => (opts.penColor = v), "penColor"));
    const w = h("input", { type: "range", id: "penWidth", min: "0.5", max: "12", step: "0.5", value: String(opts.penWidth) }) as HTMLInputElement;
    w.addEventListener("input", () => (opts.penWidth = Number(w.value)));
    const wl = h("label", { class: "lbl" }); wl.append(a.width, w);
    modePanel.append(wl);
  } else if (mode === "shape") {
    const seg = h("div", { class: "seg shape-seg", role: "group" });
    for (const k of ["line", "arrow", "rect", "ellipse"] as const) {
      const b = h("button", { type: "button", class: "seg-btn", id: `shape-${k}`, "aria-pressed": String(opts.shapeKind === k), title: a.shapes[k] });
      b.innerHTML = SHAPE_ICONS[k];
      b.append(h("span", {}, a.shapes[k]));
      b.addEventListener("click", () => { opts.shapeKind = k; renderModePanel(); });
      seg.append(b);
    }
    modePanel.append(seg, colorField(a.color, opts.shapeColor, v => (opts.shapeColor = v), "shapeColor"));
    const w = h("input", { type: "range", id: "shapeWidth", min: "0.5", max: "12", step: "0.5", value: String(opts.shapeWidth) }) as HTMLInputElement;
    w.addEventListener("input", () => (opts.shapeWidth = Number(w.value)));
    const wl = h("label", { class: "lbl" }); wl.append(a.width, w);
    modePanel.append(wl, h("p", { class: "hint small" }, a.shapeTip));
  } else if (mode === "whiteout") {
    modePanel.append(h("p", { class: "plan warn" }, a.whiteoutNote));
  } else if (mode === "redact") {
    modePanel.append(h("p", { class: "plan info" }, a.redactNote));
  }
}

const SHAPE_ICONS: Record<ShapeKind, string> = {
  line: ico('<path d="M5 19L19 5"/>'),
  arrow: ico('<path d="M5 19L19 5M10 5h9v9"/>'),
  rect: ico('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
  ellipse: ico('<ellipse cx="12" cy="12" rx="9" ry="7"/>'),
};
/** 按住 Shift：線條鎖定 45° 的倍數；方框、橢圓變成正方形、正圓 */
function constrainShape(kind: ShapeKind, a0: [number, number], b0: [number, number], shift: boolean): [number, number] {
  if (!shift) return b0;
  const dx = b0[0] - a0[0], dy = b0[1] - a0[1];
  if (kind === "line" || kind === "arrow") {
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
    return [a0[0] + Math.cos(ang) * len, a0[1] + Math.sin(ang) * len];
  }
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return [a0[0] + Math.sign(dx || 1) * m, a0[1] + Math.sign(dy || 1) * m];
}
/** 拖拉時的形狀預覽（SVG，畫面座標） */
function shapePreviewSvg(kind: ShapeKind, a0: [number, number], b0: [number, number], s: number): string {
  const [ax, ay] = [a0[0] * s, a0[1] * s], [bx, by] = [b0[0] * s, b0[1] * s];
  const st = `fill="none" stroke="${opts.shapeColor}" stroke-width="${opts.shapeWidth * s}"`;
  if (kind === "rect") return `<rect x="${Math.min(ax, bx)}" y="${Math.min(ay, by)}" width="${Math.abs(bx - ax)}" height="${Math.abs(by - ay)}" ${st}/>`;
  if (kind === "ellipse") return `<ellipse cx="${(ax + bx) / 2}" cy="${(ay + by) / 2}" rx="${Math.abs(bx - ax) / 2}" ry="${Math.abs(by - ay) / 2}" ${st}/>`;
  let out = `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" ${st} stroke-linecap="round"/>`;
  if (kind === "arrow") {
    const len = Math.hypot(bx - ax, by - ay) || 0.01, ux = (bx - ax) / len, uy = (by - ay) / len;
    const hl = Math.min(Math.max(8, opts.shapeWidth * 4) * s, len), hw = hl * 0.45, cx = bx - ux * hl, cy = by - uy * hl;
    out += `<polygon points="${bx},${by} ${cx - uy * hw},${cy + ux * hw} ${cx + uy * hw},${cy - ux * hw}" fill="${opts.shapeColor}"/>`;
  }
  return out;
}

// ----- 簽名板 -----
function renderSignPanel() {
  const tabs = h("div", { class: "seg", role: "tablist" });
  const SIG_TABS = ["draw", "type", "upload", "saved"] as const;
  for (const k of SIG_TABS) {
    const b = h("button", { type: "button", class: "seg-btn", role: "tab", "aria-selected": String(opts.sigTab === k), id: `sig-${k}`, tabindex: opts.sigTab === k ? "0" : "-1" },
      k === "draw" ? a.sigDraw : k === "type" ? a.sigType : k === "upload" ? a.sigUpload : a.sigSaved);
    b.addEventListener("click", () => { opts.sigTab = k; renderModePanel(); });
    tabs.append(b);
  }
  // 分頁用方向鍵切換（Tab 鍵只停在選到的那一個）
  tabs.addEventListener("keydown", (e) => {
    const at = SIG_TABS.indexOf(opts.sigTab as typeof SIG_TABS[number]);
    const to = e.key === "ArrowRight" ? (at + 1) % SIG_TABS.length : e.key === "ArrowLeft" ? (at + SIG_TABS.length - 1) % SIG_TABS.length
      : e.key === "Home" ? 0 : e.key === "End" ? SIG_TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault(); e.stopPropagation();
    opts.sigTab = SIG_TABS[to];
    renderModePanel();
    document.getElementById(`sig-${SIG_TABS[to]}`)?.focus();
  });
  modePanel.append(tabs);
  if (opts.sigTab === "draw") {
    // 簽名板：保留上一次畫的內容
    if (!sigPad) {
      sigPad = h("canvas", { class: "sig-pad", id: "sigPad", width: "720", height: "260" }) as HTMLCanvasElement;
      let last: [number, number] | null = null;
      const pos = (e: PointerEvent): [number, number] => { const r = sigPad!.getBoundingClientRect(); return [(e.clientX - r.left) * sigPad!.width / r.width, (e.clientY - r.top) * sigPad!.height / r.height]; };
      sigPad.addEventListener("pointerdown", (e) => { sigPad!.setPointerCapture(e.pointerId); last = pos(e); const c = sigPad!.getContext("2d")!; c.fillStyle = opts.sigColor; c.beginPath(); c.arc(last[0], last[1], 2.5, 0, 7); c.fill(); });
      sigPad.addEventListener("pointermove", (e) => {
        if (!last) return;
        const p = pos(e), c = sigPad!.getContext("2d")!;
        c.strokeStyle = opts.sigColor; c.lineWidth = 5; c.lineCap = "round"; c.lineJoin = "round";
        c.beginPath(); c.moveTo(last[0], last[1]); c.lineTo(p[0], p[1]); c.stroke();
        last = p;
      });
      const end = () => { last = null; };
      sigPad.addEventListener("pointerup", end); sigPad.addEventListener("pointercancel", end);
    }
    const clear = h("button", { type: "button", class: "btn small", id: "sigClear" }, a.sigClear);
    clear.addEventListener("click", () => sigPad!.getContext("2d")!.clearRect(0, 0, sigPad!.width, sigPad!.height));
    modePanel.append(sigPad, h("div", { class: "row" }), colorField(a.color, opts.sigColor, v => (opts.sigColor = v), "sigColor"), clear);
  } else if (opts.sigTab === "type") {
    const name = h("input", { type: "text", class: "field", id: "sigName", value: opts.sigName, placeholder: a.sigName }) as HTMLInputElement;
    const preview = h("div", { class: "sig-typed" });
    preview.style.color = opts.sigColor;
    // 還沒輸入：小一點的灰色提示（34 px 的手寫字體放不下「Type your name」，會被截成「Type your n…」）；
    // 名字太長：字級縮小到放得下為止
    const show = () => {
      preview.textContent = opts.sigName || a.sigName;
      preview.classList.toggle("empty", !opts.sigName);
      preview.style.fontSize = "";
      if (!opts.sigName || !preview.clientWidth) return;
      for (let size = 32; preview.scrollWidth > preview.clientWidth && size >= 16; size -= 2) preview.style.fontSize = `${size}px`;
    };
    show();
    requestAnimationFrame(show); // 面板顯示出來之後才量得到寬度
    name.addEventListener("input", () => { opts.sigName = name.value; show(); });
    modePanel.append(name, preview, colorField(a.color, opts.sigColor, v => { opts.sigColor = v; preview.style.color = v; }, "sigColor"));
  } else if (opts.sigTab === "saved") {
    // 已儲存的簽名：點一下選用，× 刪除
    const list = loadSavedSigs();
    if (!list.length) modePanel.append(h("p", { class: "hint small" }, a.sigNoneSaved));
    const grid = h("div", { class: "sig-saved", id: "sigSaved" });
    list.forEach((sg, k) => {
      const cell = h("div", { class: "sig-saved-item" + (opts.sigSavedPick === k ? " on" : "") });
      const pick = h("button", { type: "button", class: "sig-saved-pick", title: a.sigUse, "aria-label": a.sigUse, "aria-pressed": String(opts.sigSavedPick === k) });
      pick.append(h("img", { src: `data:image/png;base64,${sg.png}`, alt: "" }));
      pick.addEventListener("click", () => { opts.sigSavedPick = k; status(a.sigReady); renderModePanel(); });
      const del = h("button", { type: "button", class: "sig-saved-del", title: a.sigForget, "aria-label": a.sigForget }, "×");
      del.addEventListener("click", () => { const next = loadSavedSigs(); next.splice(k, 1); storeSavedSigs(next); opts.sigSavedPick = -1; renderModePanel(); });
      cell.append(pick, del);
      grid.append(cell);
    });
    modePanel.append(grid);
  } else {
    const input = h("input", { type: "file", id: "sigUpload", accept: "image/*", class: "file-in" }) as HTMLInputElement;
    const btn = h("label", { class: "btn wide" }, upload ? a.changeImage : a.pickImage); btn.append(input);
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const img = await readImage(f);
        if (upload) URL.revokeObjectURL(upload.url);
        upload = { ...img, url: URL.createObjectURL(new Blob([img.bytes as Uint8Array<ArrayBuffer>])) };
        status(a.sigReady);
      } catch { status(a.errImage, "error"); }
      renderModePanel();
    });
    modePanel.append(btn);
    if (upload) modePanel.append(h("img", { class: "annot-preview", src: upload.url, alt: "" }));
  }
  // 記住簽名（手寫、打字、上傳都可以；已儲存的不必再存）
  if (opts.sigTab !== "saved") {
    const box = h("input", { type: "checkbox", id: "sigRemember" }) as HTMLInputElement;
    box.checked = opts.sigRemember;
    box.addEventListener("change", () => { opts.sigRemember = box.checked; });
    const lbl = h("label", { class: "check small" });
    lbl.append(box, " " + a.sigRemember);
    modePanel.append(lbl);
  }
  // 不用滑鼠也能放簽名：放到目前這一頁的右下角，選取後可以用方向鍵移動
  // 括號裡的說明（之後可用方向鍵移動）放在按鈕下面一行：整句放在按鈕上，韓、葡、法文會超出面板
  const pm = a.sigPlaceHere.match(/^(.*?)\s*[（(](.*)[）)]\s*$/);
  const place = h("button", { type: "button", class: "btn wide", id: "sigPlace", ...(pm ? { "aria-describedby": "sigPlaceHint" } : {}) }, pm ? pm[1] : a.sigPlaceHere);
  place.addEventListener("click", async () => {
    const img = await signatureImage();
    if (!img) { status(a.needSignature, "error"); return; }
    const ar = img.height / img.width;
    const w = Math.min(120, pageW * 0.6, 45 / ar), hh = w * ar, m = Math.min(36, pageW * 0.06);
    if (!await addObj({ kind: "image", rect: [pageW - m - w, pageH - m - hh, pageW - m, pageH - m], bytes: img.bytes })) return;
    signedOnce = true;
    if (opts.sigRemember && opts.sigTab !== "saved") rememberSignature(img);
    document.querySelector<HTMLElement>(".obj-box.selected")?.focus();
  });
  modePanel.append(place);
  if (pm) modePanel.append(h("p", { class: "hint small", id: "sigPlaceHint" }, pm[2]));
}

// ----- 已儲存的簽名：只存在這個瀏覽器（localStorage），不會上傳 -----
const SIG_KEY = "sfp-signatures";
type SavedSig = { png: string; w: number; h: number };
function loadSavedSigs(): SavedSig[] {
  try { const v = JSON.parse(localStorage.getItem(SIG_KEY) ?? "[]"); return Array.isArray(v) ? v.filter(x => x && typeof x.png === "string") : []; } catch { return []; }
}
function storeSavedSigs(list: SavedSig[]) {
  try { localStorage.setItem(SIG_KEY, JSON.stringify(list.slice(0, 8))); } catch { /* 空間不夠、無痕模式：不存 */ }
}
const toB64 = (u: Uint8Array) => { let s2 = ""; for (let k = 0; k < u.length; k += 0x8000) s2 += String.fromCharCode(...u.subarray(k, k + 0x8000)); return btoa(s2); };
const fromB64 = (b: string) => Uint8Array.from(atob(b), c => c.charCodeAt(0));
function rememberSignature(img: { bytes: Uint8Array; width: number; height: number }) {
  const png = toB64(img.bytes);
  const list = loadSavedSigs().filter(x => x.png !== png);
  storeSavedSigs([{ png, w: img.width, h: img.height }, ...list]);
}
const SIG_FONT = `"Segoe Script", "Brush Script MT", "Snell Roundhand", "Apple Chancery", "Lucida Handwriting", "Kaiti TC", "KaiTi", cursive`;
/** 目前的簽名圖（透明背景 PNG） */
async function signatureImage(): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  if (opts.sigTab === "draw") return sigPad ? trimCanvas(sigPad) : null;
  if (opts.sigTab === "upload") return upload;
  if (opts.sigTab === "saved") { const sg = loadSavedSigs()[opts.sigSavedPick]; return sg ? { bytes: fromB64(sg.png), width: sg.w, height: sg.h } : null; }
  const text = opts.sigName.trim();
  if (!text) return null;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = `120px ${SIG_FONT}`;
  c.width = Math.ceil(ctx.measureText(text).width) + 40; c.height = 200;
  ctx.font = `120px ${SIG_FONT}`;
  ctx.fillStyle = opts.sigColor; ctx.textBaseline = "middle";
  ctx.fillText(text, 20, 100);
  return trimCanvas(c);
}

// ----- 新增文字方塊 -----
let textBox: { el: HTMLTextAreaElement; x: number; y: number } | null = null;
// ----- 加文字的字型：文件裡的字型 -----
type DocFont = Awaited<ReturnType<typeof engine.docFonts>>[number];
let docFontList: DocFont[] | null = null;
/** 進入加文字模式時讀文件字型；使用者沒選過就預設這一頁最常用的那一套 */
async function loadDocFonts() {
  try { docFontList = await engine.docFonts(); } catch { docFontList = []; }
  if (!opts.textFontTouched || !docFontList.some(f => f.name === opts.textFont)) {
    opts.textFont = (docFontList.find(f => f.pages.includes(pageIndex)) ?? docFontList[0])?.name ?? "";
  }
  if (mode === "text") renderModePanel();
}
const currentDocFont = () => docFontList?.find(f => f.name === opts.textFont) ?? null;
/**
 * 這段文字實際要用哪一套字型。使用者選過就照選的；沒選過（預設）時：
 * 文件裡有整段都寫得出來的字型 → 用它（目前預設的那套優先）；
 * 都缺字 → 缺得最少、而且缺不到一半的那套（缺的字用風格最接近的替代字型）；否則用標準字型。
 */
async function pickTextFont(text: string): Promise<DocFont | null> {
  const cur = currentDocFont();
  if (opts.textFontTouched || !docFontList?.length || !text.trim()) return cur;
  const distinct = new Set([...text.replace(/\s/g, "")]).size || 1;
  let best: { f: DocFont; miss: number } | null = null;
  for (const f of [...(cur ? [cur] : []), ...docFontList.filter(x => x !== cur)]) {
    const p = await engine.planTextBox(text, false, f.name, pageIndex);
    if (p.unsupported) return cur;
    if (p.exact) return f;
    const miss = new Set([...(p.substitute?.missing ?? p.missing ?? "")]).size;
    if (!best || miss < best.miss) best = { f, miss };
  }
  return best && best.miss / distinct <= 0.5 ? best.f : null;
}
let fontNoteTimer = 0;
function updateTextFontNote() {
  clearTimeout(fontNoteTimer);
  fontNoteTimer = window.setTimeout(async () => {
    const note = document.getElementById("tbFontNote");
    if (!note) return;
    const { text: typed, skipped: emoji } = stripEmoji(textBox?.el.value.trim() ?? "");
    const f = typed.trim() ? await pickTextFont(typed) : currentDocFont();
    const text = typed.trim() || f?.sample || "";
    // 表情符號會略過：另起一行（不和「✓ 完全一致」混在同一句）
    const addSkip = () => { if (emoji) note.append(h("span", { class: "plan-skip" }, a.willSkip.replace("{chars}", emoji))); };
    if (!f || !text) { note.textContent = ""; note.className = "plan"; addSkip(); return; }
    const p = await engine.planTextBox(text, false, f.name, pageIndex);
    if (p.exact) { note.className = "plan ok"; note.textContent = a.fontExact.replace("{font}", f.label); }
    else if (p.substitute || p.missing) {
      note.className = "plan warn";
      note.textContent = a.fontSubst.replace("{font}", f.label).replace("{missing}", p.substitute?.missing ?? p.missing ?? "")
        .replace("{sub}", fallbackDisplayName(p.substitute?.name || "Noto Sans"));
    } else { note.textContent = ""; note.className = "plan"; }
    addSkip();
  }, 250);
}
function styleTextBox() {
  if (!textBox) return;
  const s = displayScale(), size = opts.textSize;
  const f = currentDocFont();
  Object.assign(textBox.el.style, {
    left: `${textBox.x * s}px`, top: `${(textBox.y - size * 0.06) * s}px`,
    fontSize: `${size * s}px`, lineHeight: `${size * 1.25 * s}px`, color: opts.textColor,
    fontWeight: f ? (f.bold || (f.weight ?? 400) >= 600 ? "700" : "400") : opts.textBold ? "700" : "400",
    fontStyle: f?.italic ? "italic" : "normal",
    fontFamily: f ? cssFamilies({ realName: f.label, baseFont: f.name } as Span) : "Helvetica, Arial, 'Noto Sans', 'Microsoft JhengHei', sans-serif",
  });
  textBox.el.style.width = "0px";
  textBox.el.style.width = `${Math.max(40, textBox.el.scrollWidth + 6)}px`;
  textBox.el.style.height = `${textBox.el.value.split("\n").length * size * 1.25 * s}px`;
}
function openTextBox(x: number, y: number) {
  const el = h("textarea", { class: "inline-edit text-new", id: "newText", "aria-label": a.modes.text, spellcheck: "false", wrap: "off" }) as HTMLTextAreaElement;
  textBox = { el, x, y };
  layer.append(el);
  styleTextBox();
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", inline: "nearest" }); // 頁面下緣的輸入框不被浮動換頁列擋住
  el.addEventListener("input", () => { styleTextBox(); updateTextFontNote(); });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); el.remove(); textBox = null; }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText(); }
  });
}
let textCommitting: Promise<void> | null = null;
function commitText(): Promise<void> {
  if (!textBox) return Promise.resolve();
  if (textCommitting) return textCommitting;
  const { el, x, y } = textBox;
  // 表情符號先拿掉再挑字型：留著的話挑字型會失準，英文介面連旁邊的字也一起被略過（「job 😀 team」→「tea」）
  const typed = el.value.replace(/\s+$/, "");
  const stripped = stripEmoji(typed);
  let text = stripped.text.replace(/\s+$/, "");
  if (!typed.trim()) { el.remove(); textBox = null; return Promise.resolve(); }
  if (!text.trim()) { status(a.skippedChars.replace("{chars}", stripped.skipped), "error"); el.classList.add("error"); el.focus(); return Promise.resolve(); }
  textCommitting = (async () => {
    const f = await pickTextFont(text);
    let p = await engine.planTextBox(text, opts.textBold, f?.name, pageIndex);
    if (p.unsupported) { status(t.errScript, "error"); el.classList.add("error"); el.focus(); return; }
    // 缺字：依文件字型的風格與粗細下載替代字型（和改字一樣）
    const want: FallbackWant = f ? { bold: f.bold, kind: f.kind, weight: f.weight } : { bold: opts.textBold };
    if (p.missing || (p.substitute && !fallbackDone.has(fallbackSpec(text, want).file))) {
      await ensureFallbackFont(text, want);
      p = await engine.planTextBox(text, opts.textBold, f?.name, pageIndex);
      const alt = p.missing ? otherHan(want, text) : null;
      if (alt && (await ensureFallbackFont(text, alt))) p = await engine.planTextBox(text, opts.textBold, f?.name, pageIndex);
    }
    // 還是有寫不出來的字（例如表情符號 😀，沒有字型能寫成 PDF 文字）：只略過那幾個字，其他字照常加上，並說明略過了哪些
    let skipped = stripped.skipped;
    if (p.missing) {
      const miss = new Set([...p.missing]);
      const kept = [...text].filter(ch => !miss.has(ch));
      skipped += [...miss].join("");
      // 表情符號的組合字元（變體選擇符、零寬連接、膚色）留著也寫不出來
      const rest = kept.join("").replace(/[\u200d\ufe0e\ufe0f]|\u{1f3fb}|\u{1f3fc}|\u{1f3fd}|\u{1f3fe}|\u{1f3ff}/gu, "");
      if (rest.trim()) {
        text = rest;
        p = await engine.planTextBox(text, opts.textBold, f?.name, pageIndex);
      }
    }
    const ok = await addObj({ kind: "text", x, y, text, size: opts.textSize, color: rgb(opts.textColor), bold: f ? false : opts.textBold, ...(f ? { font: f.name } : {}) });
    if (ok) {
      el.remove(); textBox = null;
      if (skipped) status(a.skippedChars.replace("{chars}", skipped), "info");
      else if (f && p.substitute) status(a.fontSubst.replace("{font}", f.label).replace("{missing}", p.substitute.missing).replace("{sub}", fallbackDisplayName(p.substitute.name || "Noto Sans")), "info");
    } else { el.classList.add("error"); el.focus(); }
  })().finally(() => { textCommitting = null; });
  return textCommitting;
}
// 點文字方塊以外的地方 = 完成
document.addEventListener("pointerdown", (e) => {
  const target = e.target as HTMLElement;
  if (!textBox || textBox.el.contains(target) || modePanel.contains(target)) return;
  commitText();
}, true);

// ----- 在頁面上拖拉 -----
let drag: { start: [number, number]; box?: HTMLElement; path?: [number, number][]; svg?: SVGPolylineElement; shapeSvg?: SVGSVGElement } | null = null;
layer.addEventListener("pointerdown", (e) => {
  if (mode === "edit" || e.button > 0 || textBox || textCommitting) return;
  e.preventDefault();
  layer.setPointerCapture(e.pointerId);
  const start = toPage(e);
  drag = { start };
  const s = displayScale();
  if (mode === "draw") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ink-preview");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("fill", "none"); line.setAttribute("stroke", opts.penColor);
    line.setAttribute("stroke-width", String(opts.penWidth * s)); line.setAttribute("stroke-linecap", "round"); line.setAttribute("stroke-linejoin", "round");
    svg.append(line); layer.append(svg);
    drag.path = [start]; drag.svg = line;
    line.setAttribute("points", `${start[0] * s},${start[1] * s}`);
  } else if (mode === "shape") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "ink-preview shape-preview");
    layer.append(svg);
    drag.shapeSvg = svg;
  } else if (mode !== "text") {
    drag.box = h("div", { class: `drag-rect ${mode}` });
    layer.append(drag.box);
  }
});
layer.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const p = toPage(e), s = displayScale();
  if (drag.path && drag.svg) {
    const last = drag.path[drag.path.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.8) return;
    drag.path.push(p);
    drag.svg.setAttribute("points", drag.path.map(q => `${q[0] * s},${q[1] * s}`).join(" "));
  } else if (drag.shapeSvg) {
    drag.shapeSvg.innerHTML = shapePreviewSvg(opts.shapeKind, drag.start, constrainShape(opts.shapeKind, drag.start, p, e.shiftKey), s);
  } else if (drag.box) {
    const [x0, y0] = drag.start;
    Object.assign(drag.box.style, { left: `${Math.min(x0, p[0]) * s}px`, top: `${Math.min(y0, p[1]) * s}px`, width: `${Math.abs(p[0] - x0) * s}px`, height: `${Math.abs(p[1] - y0) * s}px` });
  }
});
layer.addEventListener("pointercancel", () => { drag?.box?.remove(); drag?.svg?.parentElement?.remove(); drag?.shapeSvg?.remove(); drag = null; });
layer.addEventListener("pointerup", async (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  const end = toPage(e);
  const rect: Rect = [Math.min(d.start[0], end[0]), Math.min(d.start[1], end[1]), Math.max(d.start[0], end[0]), Math.max(d.start[1], end[1])];
  const isClick = rect[2] - rect[0] < 4 && rect[3] - rect[1] < 4;
  const cleanup = () => { d.box?.remove(); d.svg?.parentElement?.remove(); d.shapeSvg?.remove(); };
  if (mode === "text") { openTextBox(d.start[0], d.start[1]); return; }
  if (mode === "draw") { await addObj({ kind: "ink", paths: [d.path!], color: rgb(opts.penColor), width: opts.penWidth }); cleanup(); return; }
  if (mode === "image" || mode === "sign") {
    const img = mode === "image" ? image : await signatureImage();
    if (!img) { cleanup(); status(mode === "image" ? a.needImage : a.needSignature, "error"); return; }
    const ar = img.height / img.width;
    let r: Rect;
    if (isClick) {
      // 點一下：預設大小（簽名寬約 120 pt、最高 45 pt，約一般表格簽名欄的大小），以點的位置為中心
      let w = Math.min(mode === "sign" ? 120 : 220, pageW * 0.6);
      w = Math.min(w, (mode === "sign" ? 45 : pageH * 0.4) / ar);
      const hh = w * ar;
      r = [d.start[0] - w / 2, d.start[1] - hh / 2, d.start[0] + w / 2, d.start[1] + hh / 2];
    } else {
      // 拖出來的框裡等比例放入；框很扁（只往旁邊拖）時改照寬度放，不會小到看不見
      const bw = rect[2] - rect[0], bh = rect[3] - rect[1];
      const w = bh < 16 ? bw : Math.min(bw, bh / ar), hh = w * ar;
      r = [rect[0], rect[1], rect[0] + w, rect[1] + hh];
    }
    // 整個放在頁面裡（點在邊緣附近時不會有一半跑到頁面外、看起來貼在邊上）
    const dx = Math.max(0, -r[0]) - Math.max(0, r[2] - pageW), dy = Math.max(0, -r[1]) - Math.max(0, r[3] - pageH);
    r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
    await addObj({ kind: "image", rect: r, bytes: img.bytes });
    if (mode === "sign") signedOnce = true;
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
  if (rect[3] - rect[1] < 6) { const cy = (rect[1] + rect[3]) / 2; rect[1] = Math.max(0, cy - 7); rect[3] = Math.min(pageH, cy + 7); }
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

// ---------------- 加入的物件：選取、移動、縮放、刪除 ----------------
type ObjInfo = { oid: number; kind: NewObject["kind"]; rect: Rect; multiply?: boolean };
let objects: ObjInfo[] = [];
let selectedObj: number | null = null;
/** 每種物件在哪些模式下可以選取（改文字模式全部都可以） */
const objModes = (o: ObjInfo): Mode[] => o.kind === "image" ? ["image", "sign"] : o.kind === "text" ? ["text"] : o.kind === "ink" ? ["draw"] : o.kind === "shape" ? ["shape"]
  : o.kind === "redact" ? ["redact"] : o.multiply ? ["highlight"] : ["whiteout"];
function renderObjects() {
  const lay = $("#objLayer");
  lay.innerHTML = "";
  const s = displayScale();
  for (const o of objects) {
    if (mode !== "edit" && !objModes(o).includes(mode)) continue;
    const sel = o.oid === selectedObj;
    const el = h("div", { class: "obj-box" + (sel ? " selected" : ""), "data-oid": String(o.oid), "data-kind": o.kind, tabindex: "0", title: a.objHint, role: "button", "aria-label": a.objHint });
    Object.assign(el.style, { left: `${o.rect[0] * s}px`, top: `${o.rect[1] * s}px`, width: `${(o.rect[2] - o.rect[0]) * s}px`, height: `${(o.rect[3] - o.rect[1]) * s}px` });
    if (sel) {
      for (const c of ["nw", "ne", "sw", "se"]) el.append(h("span", { class: `obj-handle ${c}`, "data-corner": c }));
      const del = h("button", { type: "button", class: "obj-del", title: a.deleteObj, "aria-label": a.deleteObj }, "🗑");
      del.addEventListener("pointerdown", (e) => e.stopPropagation());
      del.addEventListener("click", (e) => { e.stopPropagation(); deleteSelected(); });
      el.append(del);
    }
    el.addEventListener("pointerdown", (e) => startObjDrag(e, o, el));
    el.addEventListener("keydown", (e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); selectedObj = o.oid; deleteSelected(); } });
    lay.append(el);
  }
}
async function deleteSelected() {
  if (selectedObj === null) return;
  const oid = selectedObj;
  selectedObj = null;
  await settle();
  await withBusy(t.applying, async () => { await engine.deleteObject(oid); await loadPage(); });
  status("");
}
function startObjDrag(e: PointerEvent, o: ObjInfo, el: HTMLElement) {
  if (e.button > 0) return;
  e.preventDefault(); e.stopPropagation();
  const corner = (e.target as HTMLElement).dataset.corner;
  if (selectedObj !== o.oid && !corner) { selectedObj = o.oid; renderObjects(); }
  const target = $("#objLayer").querySelector<HTMLElement>(`.obj-box[data-oid="${o.oid}"]`) ?? el;
  target.setPointerCapture(e.pointerId);
  const s = displayScale();
  const start = [e.clientX, e.clientY];
  const r0 = [...o.rect] as Rect;
  // 圖片、簽名、文字等比例縮放；其他（螢光筆、白底、塗黑、畫筆）可自由拉
  const keepRatio = o.kind === "image" || o.kind === "text";
  let next = r0;
  const move = (ev: PointerEvent) => {
    const dx = (ev.clientX - start[0]) / s, dy = (ev.clientY - start[1]) / s;
    if (!corner) next = [r0[0] + dx, r0[1] + dy, r0[2] + dx, r0[3] + dy];
    else {
      let [x0, y0, x1, y1] = r0;
      if (corner.includes("w")) x0 += dx; else x1 += dx;
      if (corner.includes("n")) y0 += dy; else y1 += dy;
      if (keepRatio) {
        const ratio = (r0[3] - r0[1]) / (r0[2] - r0[0]);
        const w = Math.max(6, Math.abs(x1 - x0)), hh = w * ratio;
        if (corner.includes("w")) x0 = x1 - w; else x1 = x0 + w;
        if (corner.includes("n")) y0 = y1 - hh; else y1 = y0 + hh;
      }
      next = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1, Math.min(x0, x1) + 4), Math.max(y0, y1, Math.min(y0, y1) + 4)];
    }
    Object.assign(target.style, { left: `${next[0] * s}px`, top: `${next[1] * s}px`, width: `${(next[2] - next[0]) * s}px`, height: `${(next[3] - next[1]) * s}px` });
  };
  const up = async () => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", up);
    if (next.every((v, k) => Math.abs(v - r0[k]) < 0.5)) { target.focus(); return; }
    await settle();
    try {
      await withBusy(t.applying, async () => { await engine.moveObject(o.oid, next); await loadPage(); });
      status("");
    } catch (err) { status(errText(err), "error"); await loadPage(); }
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", up);
}
/**
 * 方向鍵移動選取的物件：畫面上的框立刻跟著動，連按時停下來一會兒才真的寫進 PDF
 * （每按一下就重畫整頁太慢）
 */
let nudge: { oid: number; dx: number; dy: number; timer: number } | null = null;
function nudgeSelected(dx: number, dy: number) {
  const o = objects.find(x => x.oid === selectedObj);
  if (!o) return;
  if (!nudge || nudge.oid !== o.oid) nudge = { oid: o.oid, dx: 0, dy: 0, timer: 0 };
  nudge.dx += dx; nudge.dy += dy;
  const n = nudge, s = displayScale();
  const el = $("#objLayer").querySelector<HTMLElement>(`.obj-box[data-oid="${o.oid}"]`);
  if (el) Object.assign(el.style, { left: `${(o.rect[0] + n.dx) * s}px`, top: `${(o.rect[1] + n.dy) * s}px` });
  clearTimeout(n.timer);
  n.timer = window.setTimeout(async () => {
    if (nudge === n) nudge = null;
    const next: Rect = [o.rect[0] + n.dx, o.rect[1] + n.dy, o.rect[2] + n.dx, o.rect[3] + n.dy];
    await settle();
    try {
      await withBusy(t.applying, async () => { await engine.moveObject(o.oid, next); await loadPage(); });
      status("");
    } catch (err) { status(errText(err), "error"); await loadPage(); }
    // 重畫後框是新的元素：焦點放回去，可以繼續按方向鍵
    if (selectedObj === o.oid) $("#objLayer").querySelector<HTMLElement>(`.obj-box[data-oid="${o.oid}"]`)?.focus();
  }, 350);
}
// 點頁面其他地方：取消選取
document.addEventListener("pointerdown", (e) => {
  if (selectedObj === null || (e.target as HTMLElement).closest(".obj-box")) return;
  selectedObj = null;
  renderObjects();
}, true);
window.addEventListener("keydown", (e) => {
  if (selectedObj === null || (e.key !== "Delete" && e.key !== "Backspace")) return;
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
const CARRY_DIRTY = "sfp-carry-dirty";
if (arrivedWithHandoff()) takeHandoff().then(async files => {
  const f = files?.find(x => /\.pdf$/i.test(x.name) || x.type === "application/pdf");
  let wasDirty = false;
  try { wasDirty = sessionStorage.getItem(CARRY_DIRTY) === "1"; sessionStorage.removeItem(CARRY_DIRTY); } catch { /* 無痕模式等 */ }
  if (!f) return;
  await openFile(f);
  // 換語言帶過來、還沒下載的修改：離開前照樣提醒
  if (wasDirty && fileName === f.name) dirty = true;
});
window.addEventListener("sfp-carried", () => { dirty = false; }); // 檔案帶走了，離開時不再提醒
// 換語言：把目前的 PDF（含還沒下載的修改）帶到新語言的編輯器，檔名不變
carryOnLanguageSwitch(() => {
  if ($("#editor").hidden) return null;
  return (async () => {
    await settle();
    const bytes = await withBusy(t.generating, saveAll);
    try { sessionStorage.setItem(CARRY_DIRTY, dirty ? "1" : "0"); } catch { /* 無痕模式等 */ }
    return [new File([bytes as Uint8Array<ArrayBuffer>], fileName, { type: "application/pdf" })];
  })();
});
for (const ev of ["dragover", "drop"]) window.addEventListener(ev, (e) => e.preventDefault());
// 拖進來的檔案：PDF → 開啟；圖片 → 放到頁面上（滑鼠放開的位置）；其他 → 提示
window.addEventListener("drop", async (e) => {
  const ev = e as DragEvent;
  const f = ev.dataTransfer?.files[0];
  if (!f) return;
  const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  if (isPdf || !pageCount) { openFile(f); return; }
  const isImage = f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i.test(f.name);
  if (!isImage) { status(t.errNotPdf, "error"); return; }
  try {
    const img = await readImage(f);
    if (image) URL.revokeObjectURL(image.url);
    image = { ...img, url: URL.createObjectURL(new Blob([img.bytes as Uint8Array<ArrayBuffer>])) };
  } catch { status(a.errImage, "error"); return; }
  await settle();
  if (mode !== "image") await setMode("image"); else renderModePanel();
  // 放開的位置換成頁面座標；不在頁面上就放在頁面中央
  const box = $("#pageBox").getBoundingClientRect(), s = displayScale();
  const inside = ev.clientX >= box.left && ev.clientX <= box.right && ev.clientY >= box.top && ev.clientY <= box.bottom;
  const [cx, cy] = inside ? [(ev.clientX - box.left) / s, (ev.clientY - box.top) / s] : [pageW / 2, pageH / 2];
  const w = Math.min(220, pageW * 0.6), hh = w * image.height / image.width;
  const x0 = Math.max(0, Math.min(pageW - w, cx - w / 2)), y0 = Math.max(0, Math.min(pageH - hh, cy - hh / 2));
  await addObj({ kind: "image", rect: [x0, y0, x0 + w, y0 + hh], bytes: image.bytes });
});
const drop = $("#drop");
drop.addEventListener("dragenter", () => drop.classList.add("over"));
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", () => drop.classList.remove("over"));

const reload = (msg: string) => settle().then(() => withBusy(msg, loadPage)).then(() => status(""));
setSideTab((() => { try { return localStorage.getItem(SIDE_KEY) === "text" ? "text" : "pages"; } catch { return "pages"; } })());
$("#tabPages").addEventListener("click", () => setSideTab("pages"));
$("#tabText").addEventListener("click", () => setSideTab("text"));
$("#page").addEventListener("change", (e) => { pageIndex = Number((e.target as HTMLSelectElement).value); selected = null; reload(t.loadingPage); });
$("#prev").addEventListener("click", () => { if (pageIndex > 0) { pageIndex--; selected = null; reload(t.loadingPage); } });
$("#next").addEventListener("click", () => { if (pageIndex < pageCount - 1) { pageIndex++; selected = null; reload(t.loadingPage); } });
$("#zoomIn").addEventListener("click", () => { zoom = Math.min(3, zoom * 1.25); reload(t.zooming); });
$("#zoomOut").addEventListener("click", () => { zoom = Math.max(0.5, zoom / 1.25); reload(t.zooming); });
$("#fitWidth").addEventListener("click", () => { zoom = 1; reload(t.zooming); });
$("#undo").addEventListener("click", () => undoRedo("undo"));
$("#redo").addEventListener("click", () => undoRedo("redo"));
$("#download").addEventListener("click", download);
$("#filter").addEventListener("input", renderList);
$("#editForm").addEventListener("submit", apply);
$("#resetRange").addEventListener("click", () => { if (selected) { setRange(selected.bbox); fitLines(); renderOverlay(); } });

let planTimer = 0;
// 側邊文字框按 Esc：放棄還沒套用的修改（文字、字級回到原本的樣子）
$("#eText").addEventListener("keydown", (e) => {
  const k = e as KeyboardEvent;
  // Ctrl+Enter：和頁面上的編輯框一樣直接套用
  if (k.key === "Enter" && (k.ctrlKey || k.metaKey) && selected) { e.preventDefault(); $<HTMLFormElement>("#editForm").requestSubmit(); return; }
  if (k.key !== "Escape" || !selected) return;
  e.preventDefault();
  if (sizeTouched) { $<HTMLInputElement>("#eSize").value = String(round1(selected.size)); sizeTouched = false; }
  $("#editError").textContent = "";
  const panel = $<HTMLTextAreaElement>("#eText");
  panel.value = panelOriginal;
  panel.dispatchEvent(new Event("input")); // 頁面上的編輯框也跟著回去
  closeInline();
  status("");
});
$("#eText").addEventListener("input", () => { hidePreview(); if (inlineEl && inlineEl.value !== $<HTMLTextAreaElement>("#eText").value) { inlineEl.value = $<HTMLTextAreaElement>("#eText").value; autosizeInline(); } fitLines(); renderOverlay(); clearTimeout(planTimer); planTimer = window.setTimeout(updatePlan, 250); schedulePreview(); });
for (const id of ["eSize", "eColor", "eColorPick", "eBg", "eBgPick"]) $(`#${id}`).addEventListener("input", () => { styleInline(); schedulePreview(); });
for (const id of ["eSize", "eX0", "eY0", "eX1", "eY1"]) $(`#${id}`).addEventListener("input", () => { if (id === "eSize") fitLines(); else checkOverlap(); renderOverlay(); });
// 面板改了範圍右緣：直接編輯的框跟著變寬／變窄（自動換行）
$("#eX1").addEventListener("input", () => {
  const x1 = parseFloat($<HTMLInputElement>("#eX1").value);
  if (!inlineEl || !inlineFor || !(x1 > boxLeft(inlineFor))) return;
  inlineW = x1 - boxLeft(inlineFor);
  autosizeInline();
});

/** 多行時把範圍的「下」自動延伸到放得下所有行（只延伸、不縮小），再檢查會不會蓋到其他文字 */
let pushSeq = 0;
function fitLines() {
  if (!selected) return;
  if (isScan(selected)) { $("#pushWrap").hidden = true; $("#overlapNote").textContent = ""; return; }
  const para = isPara(selected);
  // 段落重排後行數由引擎決定：一律當成可能多行
  const lines = para ? 2 : $<HTMLTextAreaElement>("#eText").value.split(/\r?\n/).length;
  const size = parseFloat($<HTMLInputElement>("#eSize").value) || selected.size;
  const r = readRange();
  // 訊息提過這個選項（頁面上直接改、自動換行成多行）：面板的文字只有一行也留著，不然使用者找不到
  $("#pushWrap").hidden = lines < 2 && !pushOffered;
  if (para && !pushDown) { $("#overlapNote").textContent = ""; return; }
  if (lines > 1 && pushDown) {
    // 往下推：新行放進騰出來的空間，範圍不延伸（延伸會把下一行刪掉）
    if (r && r[3] > selected.bbox[3]) $<HTMLInputElement>("#eY1").value = String(round1(selected.bbox[3]));
    $("#overlapNote").className = "plan info";
    $("#overlapNote").textContent = para ? "" : t.pushInfo(round1((lines - 1) * size * LINE_HEIGHT));
    // 下方有空位就不推：問引擎實際要推多少
    const sel = selected, text = $<HTMLTextAreaElement>("#eText").value, seq = ++pushSeq;
    engine.pushPreview(pageIndex, sel.id, text, { line: lineMode, block: blockMode(), size: lineMode && !sizeTouched ? undefined : size, ...(r ? { bbox: r } : {}) })
      .then(n => { if (seq === pushSeq && selected === sel) $("#overlapNote").textContent = n > 0 ? t.pushInfo(round1(n)) : para ? "" : t.pushNone; })
      .catch(() => { /* 字型還沒準備好等：維持預估 */ });
    return;
  }
  $("#overlapNote").className = "plan warn";
  if (r && lines > 1 && selected.dir[0] > 0.99) {
    const need = selected.origin[1] + (lines - 1) * size * LINE_HEIGHT + size * 0.25;
    if (need > r[3]) $<HTMLInputElement>("#eY1").value = String(Math.ceil(need * 2) / 2);
  }
  checkOverlap();
}
/**
 * 範圍裡有其他文字區塊 → 警告那些字會被刪除。和引擎實際刪的一致（clearOfNeighbours）：
 * 上下別行的字只是字框碰到範圍時，刪除範圍會收回去、不會刪；只有基線落在要改的這幾行之間的字才會被刪
 * （引擎的行距照文件實際行距，可能比這裡估的大：最後一行再往下放寬半個字級）。
 * 斜著排的字（Canva 貼紙）每個字只刪自己的字形，旁邊的字不會被刪
 */
function checkOverlap() {
  const note = $("#overlapNote");
  const r = readRange();
  if (!selected || !r) { note.textContent = ""; return; }
  const sel = selected;
  if (Math.abs(sel.dir[1]) > 0.01 || sel.dir[0] < 0) { note.textContent = ""; return; }
  const nLines = $<HTMLTextAreaElement>("#eText").value.split("\n").length;
  const size = Number($<HTMLInputElement>("#eSize").value) || sel.size;
  const firstBase = sel.origin[1], lastBase = sel.origin[1] + (nLines - 1) * size * LINE_HEIGHT;
  const hit = spans.filter(s => s.id !== sel.id &&
    Math.min(r[2], s.bbox[2]) - Math.max(r[0], s.bbox[0]) > 1 && Math.min(r[3], s.bbox[3]) - Math.max(r[1], s.bbox[1]) > 1 &&
    s.origin[1] >= firstBase - 0.5 && s.origin[1] <= lastBase + size * 0.5);
  const names = hit.map(s => s.text.trim()).join("、");
  note.textContent = hit.length ? t.overlapWarn(names.length > 30 ? names.slice(0, 30) + "…" : names) : "";
}
$("#eSize").addEventListener("input", () => { sizeTouched = true; });
for (const id of ["eColor", "eColorPick"]) $(`#${id}`).addEventListener("input", () => { colorTouched = true; });
const pushToggle = $<HTMLInputElement>("#pushDown");
pushToggle.checked = pushDown;
pushToggle.addEventListener("change", () => {
  pushDown = pushToggle.checked;
  try { localStorage.setItem(PUSH_KEY, pushDown ? "1" : "0"); } catch { /* 無痕模式等 */ }
  fitLines(); renderOverlay(); schedulePreview();
});
const lineToggle = $<HTMLInputElement>("#lineMode");
const paraToggle = $<HTMLInputElement>("#paraMode");
lineToggle.checked = lineMode;
paraToggle.checked = paraMode;
paraToggle.disabled = !lineMode;
/** 側邊面板改了還沒按套用 */
function sidePanelChanged() {
  return !!selected && !isScan(selected) && ($<HTMLTextAreaElement>("#eText").value !== selected.text || sizeTouched || colorTouched);
}
/**
 * 下載、帶到下一個工具之前：還有沒套用的修改（側邊面板、或頁面上套用不了的編輯框）就先問，
 * 不然下載的檔案裡沒有這個修改，使用者卻以為改好了。回傳 true＝照常繼續
 */
/** 下載前剛自動套用了頁面上編輯框的修改：下載完成的訊息補一句 */
let justApplied = false;
async function okToLeaveUnapplied(): Promise<boolean> {
  // 頁面上的編輯框：按下載、接著處理時（點框外）就會套用。套用成功就說一聲，使用者知道下載的檔案裡有這個修改
  const wasInline = !!committing || (!!inlineEl && inlineEl.value !== inlineOriginal);
  if (inlineEl && !committing) await commitInline();
  await settle();
  justApplied = wasInline && !inlineEl;
  return !(inlineEl || sidePanelChanged()) || confirm(t.unappliedLeave);
}
/** 還有沒套用的修改（側邊面板改了、頁面上的編輯框改了）或已套用但沒下載：離開前要問 */
const hasPendingWork = () => dirty || sidePanelChanged() || (!!inlineEl && inlineEl.value !== inlineOriginal);
/**
 * 換「整行編輯」「整段自動重排」會重新載入、取消選取。頁面上的編輯框開著時，點核取方塊就像點別的地方，
 * 修改已經在套用：先等它做完。套用不了（例如放不下）、或只在側邊面板改了還沒套用時，先問要不要捨棄
 */
async function keepUnapplied(toggle: HTMLInputElement): Promise<boolean> {
  await settle();
  if (!sidePanelChanged() || confirm(t.discardUnapplied)) return false;
  toggle.checked = !toggle.checked;
  return true;
}
lineToggle.addEventListener("change", async () => {
  if (await keepUnapplied(lineToggle)) return;
  lineMode = lineToggle.checked;
  paraToggle.disabled = !lineMode;
  try { localStorage.setItem(LINE_MODE_KEY, lineMode ? "1" : "0"); } catch { /* 無痕模式等 */ }
  selected = null;
  if (pageCount) reload(t.loadingPage);
});
paraToggle.addEventListener("change", async () => {
  if (await keepUnapplied(paraToggle)) return;
  paraMode = paraToggle.checked;
  try { localStorage.setItem(PARA_MODE_KEY, paraMode ? "1" : "0"); } catch { /* 無痕模式等 */ }
  selected = null;
  if (pageCount) reload(t.loadingPage);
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
window.addEventListener("resize", () => { if (!pageCount) return; clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => loadPage(), 300); });
// ---------------- 快捷鍵 ----------------
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const goPage = (i: number) => { if (i >= 0 && i < pageCount && i !== pageIndex) { pageIndex = i; selected = null; reload(t.loadingPage); } };
window.addEventListener("keydown", (e) => {
  if (!pageCount || $("#editor").hidden || e.defaultPrevented) return;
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
  if (arrow && selectedObj !== null) { e.preventDefault(); nudgeSelected(arrow[0] * (e.shiftKey ? 10 : 1), arrow[1] * (e.shiftKey ? 10 : 1)); return; }
  if (e.key === "PageDown") { e.preventDefault(); goPage(pageIndex + 1); }
  else if (e.key === "PageUp") { e.preventDefault(); goPage(pageIndex - 1); }
  else if (e.key === "Home") { e.preventDefault(); goPage(0); }
  else if (e.key === "End") { e.preventDefault(); goPage(pageCount - 1); }
  else if (/^[1-9]$/.test(e.key) && MODE_ORDER[Number(e.key) - 1]) { e.preventDefault(); setMode(MODE_ORDER[Number(e.key) - 1]); }
  else if (e.key === "Escape") {
    if (selectedObj !== null) { selectedObj = null; renderObjects(); }
    else if (mode !== "edit" && !textBox) setMode("edit");
  }
  else if (e.key === "?") { e.preventDefault(); showKeys(); }
});
let keysDlg: HTMLDialogElement | null = null;
function showKeys() {
  if (!keysDlg) {
    const c = IS_MAC ? "⌘" : "Ctrl";
    const rows: [string, keyof typeof t.keyDesc][] = [
      [`${c}+Z`, "undo"], [`${c}+Y · ${c}+Shift+Z`, "redo"], [`${c}+F`, "find"], [`${c}+H`, "replace"],
      [`${c}+＋ · ${c}+−`, "zoom"], [`${c}+0`, "fit"], ["PageUp · PageDown", "page"], ["Home · End", "pageEnds"],
      ["1 – 9", "tools"], ["Delete", "delete"], ["← ↑ → ↓", "nudge"], ["Esc", "escape"], ["?", "help"],
    ];
    keysDlg = h("dialog", { class: "fb-dialog keys-dialog", id: "keysDialog", "aria-labelledby": "keysTitle" }) as HTMLDialogElement;
    const body = h("div", { class: "fb-body" });
    const close = h("button", { type: "button", class: "fb-close", "aria-label": t.findClose }, "×");
    close.addEventListener("click", () => keysDlg!.close());
    const table = h("table", { class: "keys-table" });
    for (const [k, d] of rows) {
      const tr = h("tr");
      const th = h("th");
      th.append(...k.split(" · ").flatMap((part, n) => [...(n ? [" "] : []), h("kbd", {}, part)]));
      tr.append(th, h("td", {}, t.keyDesc[d]));
      table.append(tr);
    }
    body.append(close, h("h2", { id: "keysTitle" }, t.keys.replace(/\s*[（(]\?[)）]$/, "")), table);
    keysDlg.append(body);
    keysDlg.addEventListener("click", (e) => { if (e.target === keysDlg) keysDlg!.close(); });
    document.body.append(keysDlg);
  }
  keysDlg.showModal();
}
$("#keysBtn").addEventListener("click", showKeys);


// ---------------- 尋找與取代（Ctrl+F）----------------
// 頁面是畫出來的圖，瀏覽器內建的尋找讀不到：攔下 Ctrl+F，在整份文件（每一頁的文字區塊）裡找。
// 取代走一般改字的流程（開編輯框、套用），所以同樣會盡量沿用原字型、缺字時下載替代字型、放不下時提示。
/** start：在 text 裡的位置（UTF-16）；match：實際對到的字（字距拉開的字中間有補的空白）；rect：反白範圍 */
interface FindHit {
  page: number; id: number; text: string; origin: [number, number]; bbox: Rect; start: number; match: string; rect: Rect | null;
  /** 跨好幾行的結果（字距拉開、每個字各自一行的標題）：每一行各一段 */
  parts?: FindPart[];
}
interface FindPart { id: number; text: string; origin: [number, number]; bbox: Rect; start: number; match: string }
/**
 * 同一條基線上、彼此距離不遠的好幾行（Canva 字距拉開的標題「早 鳥 票」每個字各自一行）。
 * 只回傳兩行以上的組；照左到右排。
 */
function baselineRows(list: Span[]): Span[][] {
  const flat = list.filter(s => s.text.trim() && Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0).sort((a, b) => a.origin[1] - b.origin[1] || a.origin[0] - b.origin[0]);
  const rows: Span[][] = [];
  for (const s of flat) {
    const row = rows.find(r => Math.abs(r[0].origin[1] - s.origin[1]) < 1 && Math.abs(r[0].size - s.size) < 0.5);
    if (row) row.push(s); else rows.push([s]);
  }
  const out: Span[][] = [];
  for (const r of rows) {
    r.sort((a, b) => a.origin[0] - b.origin[0]);
    // 中間空太遠（另一欄）就斷開
    let cur: Span[] = [r[0]];
    for (let k = 1; k < r.length; k++) {
      if (r[k].bbox[0] - cur[cur.length - 1].bbox[2] > r[k].size * 4) { if (cur.length > 1) out.push(cur); cur = []; }
      cur.push(r[k]);
    }
    if (cur.length > 1) out.push(cur);
  }
  return out;
}
/** 跨行的結果：把一組同基線的行接起來找，只留至少跨兩行的 */
function rowHits(page: number, row: Span[], q: string): FindHit[] {
  const starts: number[] = [];
  let joined = "";
  for (const s of row) { starts.push(joined.length); joined += s.text; }
  const out: FindHit[] = [];
  for (const [start, match] of matchesIn(joined, q)) {
    const end = start + match.length;
    const parts: FindPart[] = [];
    row.forEach((s, k) => {
      const a = Math.max(start, starts[k]), b = Math.min(end, starts[k] + s.text.length);
      if (b <= a) return;
      const sub = s.text.slice(a - starts[k], b - starts[k]);
      if (sub.trim()) parts.push({ id: s.id, text: s.text, origin: s.origin, bbox: s.bbox, start: a - starts[k], match: sub });
    });
    if (parts.length < 2) continue;
    const bbox: Rect = [Math.min(...parts.map(p => p.bbox[0])), Math.min(...parts.map(p => p.bbox[1])), Math.max(...parts.map(p => p.bbox[2])), Math.max(...parts.map(p => p.bbox[3]))];
    const p0 = parts[0];
    out.push({ page, id: p0.id, text: p0.text, origin: p0.origin, bbox, start: p0.start, match, rect: null, parts });
  }
  return out;
}
let hits: FindHit[] = [];
let hitIndex = -1;
let findQuery = "";
let findDirty = true; // 文件改過（套用、復原）之後要重新搜尋
const findBar = $("#findBar"), findInput = $<HTMLInputElement>("#findInput"), replaceInput = $<HTMLInputElement>("#replaceInput");
const norm = (x: string) => x.toLowerCase();

let searchSeq = 0;
async function runSearch(): Promise<void> {
  const q = findInput.value;
  // 每次搜尋用自己的清單，只有最新的一次寫回 hits：
  // 打字後的延遲搜尋還沒跑完又按「全部取代」（會再搜一次）時，兩次的結果不會加在一起（同一處被算兩次）
  const seq = ++searchSeq;
  findQuery = q;
  hits = []; hitIndex = -1;
  const out: FindHit[] = [];
  if (!q) { updateFindCount(); renderHits(); return; }
  for (let p = 0; p < pageCount; p++) {
    if (pageCount > 20 && p % 10 === 0) status(t.searching(p + 1, pageCount));
    const list: Span[] = lineMode ? await engine.getLines(p) : await engine.getSpans(p);
    const found: FindHit[] = [];
    for (const it of list) {
      for (const [start, match] of matchesIn(it.text, q)) {
        found.push({ page: p, id: it.id, text: it.text, origin: it.origin, bbox: it.bbox, start, match, rect: null });
      }
    }
    for (const row of baselineRows(list)) found.push(...rowHits(p, row, q));
    found.sort((a, b) => a.origin[1] - b.origin[1] || a.bbox[0] - b.bbox[0]);
    // 反白照每個字實際的位置（全形、半形混排時依字數比例估會偏一格）；跨行的結果每一段各量一次再合起來
    if (found.length) {
      const cp = (s: string) => [...s].length;
      const queries = found.flatMap(f => (f.parts ?? [f]).map(x => ({ id: x.id, start: cp(x.text.slice(0, x.start)), len: cp(x.match) })));
      const rects = await engine.textRanges(p, queries, lineMode);
      let k = 0;
      for (const f of found) {
        const rs = (f.parts ?? [f]).map(() => rects[k++]);
        f.rect = rs.every(Boolean) ? [Math.min(...rs.map(r => r![0])), Math.min(...rs.map(r => r![1])), Math.max(...rs.map(r => r![2])), Math.max(...rs.map(r => r![3]))] : null;
      }
      out.push(...found);
    }
    if (seq !== searchSeq) return; // 使用者又改了搜尋字、或有更新的搜尋
  }
  if (seq !== searchSeq) return;
  hits = out;
  if (pageCount > 20) status("");
  findDirty = false;
  // 從目前這一頁開始
  hitIndex = hits.findIndex(h => h.page >= pageIndex);
  if (hitIndex < 0 && hits.length) hitIndex = 0;
  updateFindCount();
  if (hitIndex >= 0) await showHit();
  else renderHits(); // 沒找到（例如全部取代完）：清掉舊的反白
}
/**
 * 一段文字裡所有找到的位置（不分大小寫）。搜尋字沒有空白時，也比對拿掉空白的版本：
 * 字距拉開的標題（Canva 常見）讀出來是「S A L E」，搜「SALE」也要找得到
 */
function matchesIn(text: string, q: string): [number, string][] {
  const out = new Map<number, string>();
  const hay = norm(text), nq = norm(q);
  if (!nq) return [];
  for (let k = hay.indexOf(nq); k >= 0; k = hay.indexOf(nq, k + Math.max(1, q.length))) out.set(k, text.slice(k, k + q.length));
  if (!/\s/u.test(q) && /\S\s+\S/u.test(text)) {
    // 每個非空白字在原文中的位置（UTF-16），以及在拿掉空白後字串中的位置
    const at: number[] = [], cat: number[] = [];
    let pos = 0, compact = "";
    for (const ch of text) {
      if (!/\s/u.test(ch)) { at.push(pos); cat.push(compact.length); compact += ch; }
      pos += ch.length;
    }
    const ch = norm(compact);
    for (let k = ch.indexOf(nq); k >= 0; k = ch.indexOf(nq, k + Math.max(1, q.length))) {
      const a = cat.indexOf(k), b = cat.findIndex(v => v >= k + nq.length);
      if (a < 0) continue;
      const start = at[a], end = b < 0 ? text.length : at[b];
      // 結尾不要帶到下一個字前面的空白
      const match = text.slice(start, end).replace(/\s+$/u, "");
      if (![...out].some(([s, m]) => start < s + m.length && s < start + match.length)) out.set(start, match);
    }
  }
  return [...out].sort((x, y) => x[0] - y[0]);
}
/** 換檔：搜尋字、結果、反白都清掉（不帶到下一個檔） */
function resetFind() {
  findTimer && clearTimeout(findTimer);
  findInput.value = ""; replaceInput.value = "";
  findQuery = ""; hits = []; hitIndex = -1; findDirty = true;
  findBar.hidden = true;
  updateFindCount();
  renderHits();
}
function updateFindCount() {
  const el = $("#findCount");
  el.textContent = !findInput.value ? "" : hits.length ? t.findCount(hitIndex + 1, hits.length) : t.findNone;
  el.classList.toggle("none", !!findInput.value && !hits.length);
  for (const id of ["findPrev", "findNext", "replaceOne", "replaceAll"]) $<HTMLButtonElement>(`#${id}`).disabled = !hits.length;
}
/** 在頁面上標出這一頁的搜尋結果（字的位置依字數比例估算），目前這一個用不同顏色 */
function renderHits() {
  document.querySelectorAll("#pageBox .find-hit").forEach(e => e.remove());
  if (findBar.hidden || !findQuery) return;
  const scale = displayScale();
  hits.forEach((hh, k) => {
    if (hh.page !== pageIndex) return;
    let [x0, y0, x1, y1] = hh.bbox;
    if (hh.rect) [x0, y0, x1, y1] = hh.rect;
    else {
      // 找不到每個字的位置：依字數比例估算
      const n = [...hh.text].length || 1, s = [...hh.text.slice(0, hh.start)].length, len = [...hh.match].length;
      [x0, x1] = [x0 + (x1 - x0) * (s / n), x0 + (x1 - x0) * Math.min(1, (s + len) / n)];
    }
    const el = h("div", { class: "find-hit" + (k === hitIndex ? " current" : "") });
    Object.assign(el.style, { left: `${x0 * scale - 1}px`, top: `${y0 * scale - 1}px`, width: `${(x1 - x0) * scale + 2}px`, height: `${(y1 - y0) * scale + 2}px` });
    $("#pageBox").append(el);
  });
}
async function showHit() {
  const hh = hits[hitIndex];
  if (!hh) return;
  if (hh.page !== pageIndex) { await settle(); pageIndex = hh.page; selected = null; await loadPage(); }
  updateFindCount();
  renderHits();
  const scale = displayScale(), wrap = $("#canvasWrap");
  const top = hh.bbox[1] * scale, left = hh.bbox[0] * scale;
  if (top < wrap.scrollTop + 40 || top > wrap.scrollTop + wrap.clientHeight - 80) wrap.scrollTo({ top: Math.max(0, top - wrap.clientHeight / 3), behavior: "smooth" });
  if (left < wrap.scrollLeft || left > wrap.scrollLeft + wrap.clientWidth - 40) wrap.scrollTo({ left: Math.max(0, left - 40), behavior: "smooth" });
}
async function stepHit(d: number) {
  if (findDirty || findInput.value !== findQuery) { await runSearch(); return; }
  if (!hits.length) return;
  hitIndex = (hitIndex + d + hits.length) % hits.length;
  await showHit();
}
function openFind(focusReplace = false) {
  findBar.hidden = false;
  // Ctrl+H：還沒有要找的字時先停在「尋找」，填好了才跳到「取代為」
  const el = focusReplace && findInput.value ? replaceInput : findInput;
  el.focus(); el.select();
  if (findInput.value && (findDirty || findInput.value !== findQuery)) runSearch();
  else renderHits();
}
function closeFind() { findBar.hidden = true; renderHits(); }

/** 把一筆搜尋結果所在的那一行換成新文字（走一般改字流程）；成功回傳 true */
async function replaceHit(hh: FindHit | FindPart & { page: number }, from: string, to: string, count = 1): Promise<boolean> {
  await settle();
  if (hh.page !== pageIndex) { pageIndex = hh.page; selected = null; await loadPage(); }
  // 套用後行的編號可能改變：用文字與位置找回同一行
  const near = (x: Span) => x.text === hh.text && Math.abs(x.origin[0] - hh.origin[0]) < 1 && Math.abs(x.origin[1] - hh.origin[1]) < 1;
  let s: Span | undefined, base = 0;
  if (blockMode()) {
    // 整段模式：搜尋是一行一行找的，取代時改那一行所在的段落（從那一行在段落裡的位置開始找）
    const ls = await engine.getLines(pageIndex);
    const line = ls.find(x => x.id === hh.id && x.text === hh.text) ?? ls.find(near);
    const b = line && (spans as TextBlock[]).find(x => x.lineIds.includes(line.id));
    if (b && line) {
      s = b;
      if (b.para) base = [...b.text].slice(0, b.para.starts[b.lineIds.indexOf(line.id)]).join("").length;
    }
  } else s = spans.find(x => x.id === hh.id && x.text === hh.text) ?? spans.find(near);
  if (!s) return false;
  // 從這一筆的位置開始換 count 處（全部取代時同一行的幾處一次換完：換了一處，這一行的文字就變了，其他幾筆找不回來）
  const all = matchesIn(s.text, from);
  const from0 = base + (hh.start > 0 ? Math.max(0, hh.start - 2) : 0);
  let picked = all.filter(([st]) => st >= from0).slice(0, count);
  if (!picked.length) picked = all.slice(0, count);
  if (!picked.length) return false;
  let next = s.text;
  for (const [st, m] of [...picked].reverse()) next = next.slice(0, st) + to + next.slice(st + m.length);
  await select(s);
  openInline(s);
  if (!inlineEl) return false;
  inlineEl.value = next;
  inlineEl.dispatchEvent(new Event("input"));
  await commitInline();
  if (inlineEl) { cancelInline(); return false; } // 套用失敗（放不下、缺字）：維持原樣
  findDirty = true;
  return true;
}

/** 取代完成：已經套用了，不要留著選取（側邊的「套用修改」會讓人以為還沒完成） */
function deselectAfterReplace() {
  selected = null;
  showEditor(null);
  renderOverlay();
}

findInput.addEventListener("input", () => { findDirty = true; clearTimeout(findTimer); findTimer = window.setTimeout(() => runSearch(), 250); });
let findTimer = 0;
findInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); }
  else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
});
replaceInput.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closeFind(); } else if (e.key === "Enter") { e.preventDefault(); $("#replaceOne").click(); } });
$("#findPrev").addEventListener("click", () => stepHit(-1));
$("#findNext").addEventListener("click", () => stepHit(1));
$("#findClose").addEventListener("click", closeFind);
$("#findBtn").addEventListener("click", () => (findBar.hidden ? openFind() : closeFind()));
/**
 * 跨行的結果（字距拉開、每個字各自一行）：新字和原字一樣多時，一個字換一個字，各自留在原位；
 * 字數不同時沒辦法排，不換（回傳 "count"，說明原因）
 */
async function replaceParts(hh: FindHit, to: string): Promise<true | false | "count"> {
  const isText = (ch: string) => !/\s/u.test(ch);
  const want = [...to].filter(isText);
  const have = hh.parts!.reduce((n, p) => n + [...p.match].filter(isText).length, 0);
  if (want.length !== have) return "count";
  let k = 0;
  const plan = hh.parts!.map(p => ({ p, to: [...p.match].map(ch => (isText(ch) ? want[k++] : ch)).join("") }));
  let ok = true;
  // 由右往左換：每一行各自獨立，順序不影響位置
  for (const { p, to: t2 } of plan.reverse()) if (t2 !== p.match && !(await replaceHit({ ...p, page: hh.page }, p.match, t2))) ok = false;
  return ok;
}
$("#replaceOne").addEventListener("click", async () => {
  clearTimeout(findTimer); // 打字後還沒跑的延遲搜尋不要在取代途中才跑
  if (findDirty || findInput.value !== findQuery) await runSearch();
  const hh = hits[hitIndex];
  if (!hh) return;
  const r = hh.parts ? await replaceParts(hh, replaceInput.value) : await replaceHit(hh, hh.match, replaceInput.value);
  if (r === true) deselectAfterReplace();
  await runSearch();
  if (r === "count") status(t.spacedSameCount, "error");
  else if (!r) status(t.replacedAll(0, 1), "error");
});
$("#replaceAll").addEventListener("click", async () => {
  clearTimeout(findTimer); // 打字後還沒跑的延遲搜尋不要在取代途中才跑
  if (findDirty || findInput.value !== findQuery) await runSearch();
  const todo = [...hits];
  if (!todo.length) return;
  const from = findQuery, to = replaceInput.value;
  let ok = 0, failed = 0, spaced = false;
  // 同一行的幾處一次換完（換了一處，這一行的文字就變了，同一行的其他筆會找不回來）；由後往前做，前面的位置不受影響
  const groups: FindHit[][] = [];
  for (const hh of todo) {
    const last = groups[groups.length - 1];
    if (!hh.parts && last && !last[0].parts && last[0].page === hh.page && last[0].id === hh.id && last[0].text === hh.text) last.push(hh);
    else groups.push([hh]);
  }
  let done = 0;
  for (let k = groups.length - 1; k >= 0; k--) {
    const g = groups[k];
    done += g.length;
    status(t.replacing(done, todo.length));
    if (g[0].parts) {
      const r = await replaceParts(g[0], to);
      if (r === true) ok++; else { failed++; if (r === "count") spaced = true; }
    } else if (await replaceHit(g[0], g[0].match || from, to, g.length)) ok += g.length; else failed += g.length;
  }
  if (ok) deselectAfterReplace();
  await runSearch();
  status(t.replacedAll(ok, failed) + (spaced ? " " + t.spacedSameCount : ""), failed ? "error" : "ok");
});
// Ctrl+F／Cmd+F：編輯器開著時開自己的尋找列；Ctrl+H：直接到「取代為」
document.addEventListener("keydown", (e) => {
  if (!pageCount || $("#editor").hidden) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === "f" || k === "h")) { e.preventDefault(); openFind(k === "h"); }
});

// ---------------- 拖曳移動文字（參考線、對齊、距離） ----------------
// 改文字模式下按住文字框拖曳（滑鼠、觸控筆），或拖編輯框左上角的把手（觸控也可以）。
// 放開後：原位置刪掉並補底色，用同一個字型寫到新位置（引擎 EditRequest.offset），可以上一步還原。
// 拖曳時顯示參考線：對齊其他文字的左緣、右緣、中線、基線會吸附；標出與上下行的基線距離（行距）、左右的間距，
// 行距和上面（或下面）兩行一樣時也會吸附並標成「=」。Shift：只水平或垂直移動；Alt：不吸附。
let moveJustEnded = false;
function guideLayer(): HTMLElement {
  let g = document.getElementById("guideLayer");
  if (!g) { g = h("div", { id: "guideLayer", class: "guide-layer" }); $("#pageBox").append(g); }
  return g;
}
/** 拖曳中的位置：吸附後的位移與要畫的參考線、距離 */
function snapMove(s: Span, raw: [number, number], free: boolean) {
  const T = 6 / displayScale();
  const others = spans.filter(o => o.id !== s.id && o.text.trim());
  const [b0, b1, b2, b3] = s.bbox;
  let [dx, dy] = raw;
  const guidesX: number[] = [], guidesY: number[] = [];
  if (!free) {
    // 水平：左緣、右緣、中線對齊
    let best = T, pick: { d: number; x: number } | null = null;
    for (const o of others) {
      for (const [mine, theirs] of [[b0, o.bbox[0]], [b2, o.bbox[2]], [(b0 + b2) / 2, (o.bbox[0] + o.bbox[2]) / 2]]) {
        const d = theirs - mine;
        if (Math.abs(d - raw[0]) < best) { best = Math.abs(d - raw[0]); pick = { d, x: theirs }; }
      }
    }
    if (pick) { dx = pick.d; guidesX.push(pick.x); }
  }
  const ny = () => s.origin[1] + dy;
  const nb = (): Rect => [b0 + dx, b1 + dy, b2 + dx, b3 + dy];
  // 同一欄（左右有重疊）的上下鄰居
  const col = (r: Rect, list: Span[]) => list.filter(o => Math.min(r[2], o.bbox[2]) - Math.max(r[0], o.bbox[0]) > 0.5);
  const above = (y: number, r: Rect) => col(r, others).filter(o => o.origin[1] < y - 0.5).sort((p, q) => q.origin[1] - p.origin[1])[0];
  const below = (y: number, r: Rect) => col(r, others).filter(o => o.origin[1] > y + 0.5).sort((p, q) => p.origin[1] - q.origin[1])[0];
  let eq: "above" | "below" | null = null;
  if (!free) {
    let best = T, pick: { d: number; y?: number; eq?: "above" | "below" } | null = null;
    // 基線對齊
    for (const o of others) {
      const d = o.origin[1] - s.origin[1];
      if (Math.abs(d - raw[1]) < best) { best = Math.abs(d - raw[1]); pick = { d, y: o.origin[1] }; }
    }
    // 行距相同：和上面兩行（或下面兩行）的距離一樣
    const r0 = nb(), y0 = s.origin[1] + raw[1];
    const a = above(y0, r0), aa = a && above(a.origin[1], a.bbox);
    if (a && aa) {
      const d = a.origin[1] + (a.origin[1] - aa.origin[1]) - s.origin[1];
      if (Math.abs(d - raw[1]) < best) { best = Math.abs(d - raw[1]); pick = { d, eq: "above" }; }
    }
    const b = below(y0, r0), bb = b && below(b.origin[1], b.bbox);
    if (b && bb) {
      const d = b.origin[1] - (bb.origin[1] - b.origin[1]) - s.origin[1];
      if (Math.abs(d - raw[1]) < best) { best = Math.abs(d - raw[1]); pick = { d, eq: "below" }; }
    }
    if (pick) { dy = pick.d; if (pick.y !== undefined) guidesY.push(pick.y); eq = pick.eq ?? null; }
  }
  // 距離：上、下一行的基線距離；同一行左右的間距
  const r = nb(), y = ny();
  const a = above(y, r), b = below(y, r);
  const aa = a && above(a.origin[1], a.bbox), bb = b && below(b.origin[1], b.bbox);
  const same = (p: number, q: number) => Math.abs(p - q) < 0.15;
  const row = others.filter(o => Math.min(r[3], o.bbox[3]) - Math.max(r[1], o.bbox[1]) > (r[3] - r[1]) * 0.3);
  const left = row.filter(o => o.bbox[2] <= r[0] + 0.5).sort((p, q) => q.bbox[2] - p.bbox[2])[0];
  const right = row.filter(o => o.bbox[0] >= r[2] - 0.5).sort((p, q) => p.bbox[0] - q.bbox[0])[0];
  return {
    d: [dx, dy] as [number, number], rect: r, baseline: y, guidesX, guidesY,
    up: a ? { from: a.origin[1], eq: eq === "above" || (!!aa && same(y - a.origin[1], a.origin[1] - aa.origin[1])) } : null,
    down: b ? { to: b.origin[1], eq: eq === "below" || (!!bb && same(b.origin[1] - y, bb.origin[1] - b.origin[1])) } : null,
    left: left ? left.bbox[2] : null, right: right ? right.bbox[0] : null,
  };
}
/** 參考線與距離（畫在分身上面，標籤才不會被蓋住） */
function drawGuides(m: ReturnType<typeof snapMove>) {
  const g = guideLayer(), sc = displayScale();
  const px = (v: number) => `${v * sc}px`;
  for (const x of m.guidesX) { const l = h("div", { class: "guide v" }); l.style.left = px(x); g.append(l); }
  for (const y of m.guidesY) { const l = h("div", { class: "guide h" }); l.style.top = px(y); g.append(l); }
  const cx = (m.rect[0] + m.rect[2]) / 2, cy = (m.rect[1] + m.rect[3]) / 2;
  const measure = (vertical: boolean, a: number, b: number, at: number, eq = false) => {
    if (b - a < 0.5) return;
    const el = h("div", { class: `measure ${vertical ? "v" : "h"}${eq ? " eq" : ""}` });
    Object.assign(el.style, vertical ? { left: px(at), top: px(a), height: px(b - a) } : { top: px(at), left: px(a), width: px(b - a) });
    el.append(h("span", { class: "measure-label" }, `${eq ? "= " : ""}${round1(b - a)} pt`));
    g.append(el);
  };
  if (m.up) measure(true, m.up.from, m.baseline, cx, m.up.eq);
  if (m.down) measure(true, m.baseline, m.down.to, cx + 14 / sc, m.down.eq);
  if (m.left !== null) measure(false, m.left, m.rect[0], cy);
  if (m.right !== null) measure(false, m.rect[2], m.right, cy);
}
function startMove(s: Span, e: PointerEvent, handle: HTMLElement) {
  const sc = displayScale();
  const start = [e.clientX, e.clientY];
  const editing = !!inlineEl && inlineFor?.id === s.id;
  const text = editing ? inlineEl!.value : s.text;
  const range = editing ? readRange() : null;
  // 分身：從頁面畫面裁出這段文字
  const pad = 2, src = $<HTMLCanvasElement>("#canvas"), k = src.width / (pageW * sc);
  const [x0, y0, x1, y1] = [s.bbox[0] - pad, s.bbox[1] - pad, s.bbox[2] + pad, s.bbox[3] + pad];
  const ghost = h("canvas", { class: "move-ghost" }) as HTMLCanvasElement;
  ghost.width = Math.max(1, Math.round((x1 - x0) * sc * k)); ghost.height = Math.max(1, Math.round((y1 - y0) * sc * k));
  ghost.getContext("2d")?.drawImage(src, x0 * sc * k, y0 * sc * k, ghost.width, ghost.height, 0, 0, ghost.width, ghost.height);
  Object.assign(ghost.style, { left: `${x0 * sc}px`, top: `${y0 * sc}px`, width: `${(x1 - x0) * sc}px`, height: `${(y1 - y0) * sc}px` });
  guideLayer().append(ghost);
  const from = h("div", { class: "move-from" });
  Object.assign(from.style, { left: `${s.bbox[0] * sc}px`, top: `${s.bbox[1] * sc}px`, width: `${(s.bbox[2] - s.bbox[0]) * sc}px`, height: `${(s.bbox[3] - s.bbox[1]) * sc}px` });
  document.body.classList.add("moving-text");
  inlineEl?.classList.add("dimmed");
  let last: ReturnType<typeof snapMove> | null = null;
  handle.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent) => {
    let raw: [number, number] = [(ev.clientX - start[0]) / sc, (ev.clientY - start[1]) / sc];
    if (ev.shiftKey) raw = Math.abs(raw[0]) >= Math.abs(raw[1]) ? [raw[0], 0] : [0, raw[1]];
    last = snapMove(s, raw, ev.altKey);
    if (ev.shiftKey) last.d = Math.abs(raw[0]) >= Math.abs(raw[1]) ? [last.d[0], 0] : [0, last.d[1]];
    const gl = guideLayer();
    gl.innerHTML = "";
    gl.append(from, ghost);
    drawGuides(last);
    Object.assign(ghost.style, { left: `${(x0 + last.d[0]) * sc}px`, top: `${(y0 + last.d[1]) * sc}px` });
  };
  const end = async (ev: PointerEvent) => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    document.body.classList.remove("moving-text");
    inlineEl?.classList.remove("dimmed");
    guideLayer().innerHTML = "";
    moveJustEnded = true;
    setTimeout(() => { moveJustEnded = false; }, 0);
    if (ev.type === "pointercancel" || !last || Math.hypot(...last.d) < 0.3) return;
    await moveText(s, text, last.d, range);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}
async function moveText(s: Span, text: string, off: [number, number], range: Rect | null) {
  await settle();
  closeInline(false);
  const target = [s.origin[0] + off[0], s.origin[1] + off[1]];
  try {
    await withBusy(t.moving, async () => {
      const req = { text, offset: off, ...(range ? { bbox: range } : {}) };
      if (blockMode()) await engine.applyBlockEdit(pageIndex, s.id, req);
      else if (lineMode) await engine.applyLineEdit(pageIndex, s.id, req);
      else await engine.applyEdit(pageIndex, s.id, req);
      selected = null;
      await loadPage();
      const again = spans.find(x => Math.abs(x.origin[0] - target[0]) < 1.5 && Math.abs(x.origin[1] - target[1]) < 1.5);
      if (again) await select(again);
      status(t.moved, "ok");
      findDirty = true;
    });
  } catch (err) {
    status(err instanceof EngineCallError ? errText(err) : t.errApply(errText(err)), "error");
  }
}
/** 文字框：按住拖曳超過 4 px 才算移動（否則是一般的點一下編輯）；觸控交給捲動，用編輯框的把手移動 */
function enableBoxMove(el: HTMLElement, s: Span) {
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.pointerType === "touch" || busy || (inlineEl && inlineFor?.id !== s.id)) return;
    const sx = e.clientX, sy = e.clientY;
    const watch = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      cleanup();
      startMove(s, e, el);
      el.dispatchEvent(new PointerEvent("pointermove", ev));
    };
    const cleanup = () => { el.removeEventListener("pointermove", watch); el.removeEventListener("pointerup", cleanup); };
    el.addEventListener("pointermove", watch);
    el.addEventListener("pointerup", cleanup);
  });
}
