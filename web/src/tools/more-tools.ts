// 第三批工具：裁切、調整頁面尺寸、擷取頁面、文件資訊與隱藏資訊、修復。
import { mostlyNoise, tessLines, tessText, type OcrBlocks } from "../core/tess-lines";
import { grayImage, recognizeTurned, TESS_LOW } from "../core/tess-orient";
import { fileSize, app, c as convertText, drawThumb, dropZone, errMessage, h, loadFiles, locale, MAX_MB, mb, ops, outName, pageGrid, revealAtEnd, run, showResult, singleFile, status, t, ui, workspace, type Loaded, type Output } from "./framework";
import { MORE_UI } from "../i18n/more-ui";
import { EngineCallError } from "../core/client";
import { needsFormFont } from "../core/form-text";
import { impossibleDate, validDate } from "../core/date-format";
import { hanRegionOf } from "../core/script-hint";
import { HAN_FALLBACK } from "../i18n/ui";
import { paddleModelFor, startPaddle } from "../core/paddle-client";
import { linesToText } from "../core/paddle-text";
import type { OcrLayer } from "../core/ocr";

const m = MORE_UI[locale];
const MM = 72 / 25.4;
const toMm = (pt: number) => Math.round(pt / MM * 10) / 10;

const field = (label: string, ...control: (Node | string)[]) => h("label", { class: "lbl" }, label, ...control);
const numInput = (id: string, value: number, min = 0, max = 2000) =>
  h("input", { type: "number", class: "field", id, value: String(value), min: String(min), max: String(max), step: "any", inputmode: "decimal" }) as HTMLInputElement;
function radios(name: string, options: [string, string][], value: string) {
  const box = h("div", { class: "choices", role: "radiogroup" });
  for (const [v, label] of options) {
    const input = h("input", { type: "radio", name, value: v }) as HTMLInputElement;
    input.checked = v === value;
    box.append(h("label", { class: "choice" }, input, label));
  }
  return { el: box, get value() { return (box.querySelector("input:checked") as HTMLInputElement).value; } };
}
function check(id: string, label: string, checked: boolean) {
  const input = h("input", { type: "checkbox", id }) as HTMLInputElement;
  input.checked = checked;
  return { input, el: h("label", { class: "check" }, input, label) };
}
async function pagesFrom(text: string, file: Loaded): Promise<number[] | undefined> {
  if (!text.trim()) return undefined;
  return [...new Set((await ops.parseRanges(text, file.pages)).flat())].sort((a, b) => a - b);
}
const pagesField = (file: Loaded) => h("input", { type: "text", class: "field", id: "pages", placeholder: t.rangesHint(file.pages) }) as HTMLInputElement;
/** 工具專屬的錯誤訊息（其他交給共用的 errMessage） */
function moreErr(err: unknown) {
  if (err instanceof EngineCallError && err.code === "bad-input") {
    if (err.detail?.field === "crop-too-small") return m.errCropTooSmall;
    if (err.detail?.field === "nothing-to-crop") return m.errNothingToCrop;
  }
  return errMessage(err);
}
const runMore = (btn: HTMLButtonElement, fn: () => Promise<void>) =>
  // 頁面範圍打錯交給共用的處理（錯誤放在欄位下方）
  run(btn, fn, (e) => { if (e instanceof EngineCallError && e.code === "bad-range") return false; status(moreErr(e), "error"); return true; });
/** 「頁面（留白＝全部）」欄位名稱沿用轉檔工具的文字 */
const pagesLabel = () => convertText.pagesLabel;

// ---------- 裁切 ----------
export function cropTool() {
  singleFile((file, restart) => {
    const mode = radios("cropMode", [["margins", m.cropModeMargins], ["auto", m.cropModeAuto]], "margins");
    const mi = { top: numInput("mTop", 10), right: numInput("mRight", 10), bottom: numInput("mBottom", 10), left: numInput("mLeft", 10) };
    const marginBox = h("div", { class: "margin-grid" },
      field(`${m.top} (${m.unitMm})`, mi.top), field(`${m.bottom} (${m.unitMm})`, mi.bottom), field(`${m.left} (${m.unitMm})`, mi.left), field(`${m.right} (${m.unitMm})`, mi.right));
    const detectBtn = h("button", { type: "button", class: "btn", id: "detect" }, m.detect) as HTMLButtonElement;
    const pad = numInput("pad", 3, 0, 100);
    const padBox = field(m.padding, pad); padBox.hidden = true;
    const pagesIn = pagesField(file);
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runCrop) as HTMLButtonElement;

    // 預覽：選的頁面＋虛線框（框外變暗）
    let pageNo = 0;
    const pageSel = h("select", { class: "field", id: "previewPage" }) as HTMLSelectElement;
    for (let i = 0; i < file.pages; i++) pageSel.append(h("option", { value: String(i) }, `${i + 1} / ${file.pages}`));
    const canvas = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    const boxEl = h("div", { class: "crop-box", id: "cropBox" });
    const loadingEl = h("div", { class: "preview-loading", id: "previewLoading", role: "status" }, h("span", { class: "spinner", "aria-hidden": "true" }), m.previewLoading);
    const wrap = h("div", { class: "crop-preview" }, canvas, boxEl, loadingEl);
    let autoMargins: { top: number; right: number; bottom: number; left: number } | null = null;
    const current = () => {
      if (mode.value === "auto") {
        if (!autoMargins) return null;
        const p = (Number(pad.value) || 0) * MM;
        return { top: Math.max(0, autoMargins.top - p), right: Math.max(0, autoMargins.right - p), bottom: Math.max(0, autoMargins.bottom - p), left: Math.max(0, autoMargins.left - p) };
      }
      return { top: Number(mi.top.value) * MM || 0, right: Number(mi.right.value) * MM || 0, bottom: Number(mi.bottom.value) * MM || 0, left: Number(mi.left.value) * MM || 0 };
    };
    const paintBox = () => {
      const sz = file.sizes[pageNo];
      const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
      const k = cw / sz.width;
      const c = current();
      boxEl.hidden = !c;
      if (!c) return;
      boxEl.style.left = `${c.left * k}px`; boxEl.style.top = `${c.top * k}px`;
      boxEl.style.width = `${Math.max(0, cw - (c.left + c.right) * k)}px`; boxEl.style.height = `${Math.max(0, ch - (c.top + c.bottom) * k)}px`;
    };
    // 預覽（含自動偵測）完成前：顯示「預覽載入中」，裁切與偵測按鈕先停用，免得對著還沒出現的框按下去
    let loads = 0;
    const setLoading = (on: boolean) => {
      loads += on ? 1 : -1;
      const busy = loads > 0;
      loadingEl.hidden = !busy;
      wrap.setAttribute("aria-busy", String(busy));
      runBtn.disabled = busy; detectBtn.disabled = busy;
    };
    const loadPreview = async () => {
      setLoading(true);
      try {
        const [th] = await ops.thumbnails(file.key, 480, [pageNo]);
        drawThumb(canvas, th);
        if (mode.value === "auto") autoMargins = await ops.detectMargins(file.key, pageNo);
        requestAnimationFrame(paintBox);
      } finally { setLoading(false); }
    };
    pageSel.addEventListener("change", () => { pageNo = Number(pageSel.value); loadPreview().catch(() => {}); });
    for (const el of Object.values(mi)) el.addEventListener("input", paintBox);
    pad.addEventListener("input", paintBox);
    mode.el.addEventListener("change", () => {
      const auto = mode.value === "auto";
      marginBox.hidden = auto; detectBtn.hidden = auto; padBox.hidden = !auto;
      if (auto && !autoMargins) loadPreview().catch(() => {}); else paintBox();
    });
    window.addEventListener("resize", paintBox);
    detectBtn.addEventListener("click", async () => {
      const d = await ops.detectMargins(file.key, pageNo).catch(() => null);
      if (!d) { status(m.errNothingToCrop, "error"); return; }
      mi.top.value = String(toMm(d.top)); mi.right.value = String(toMm(d.right)); mi.bottom.value = String(toMm(d.bottom)); mi.left.value = String(toMm(d.left));
      paintBox();
    });
    loadPreview().catch(() => {});

    runBtn.addEventListener("click", () => runMore(runBtn, async () => {
      const pages = await pagesFrom(pagesIn.value, file);
      const auto = mode.value === "auto";
      const bytes = await ops.crop(file.key, auto ? { mode: "auto", padding: (Number(pad.value) || 0) * MM, pages } : { mode: "margins", margins: current()!, pages });
      showResult([{ name: outName(file.name, "_cropped"), bytes }], m.resultCropped(pages?.length ?? file.pages), restart);
    }));
    return {
      main: h("div", {}, field(m.previewPage, pageSel), h("div", { class: "crop-preview-wrap" }, wrap)),
      side: [h("h2", {}, m.runCrop), mode.el, marginBox, detectBtn, padBox, field(pagesLabel(), pagesIn),
        h("p", { class: "hint small" }, m.cropNote), runBtn],
    };
  });
}
// ---------- 調整頁面尺寸 ----------
const PAPERS: [string, number, number][] = [["A4", 210, 297], ["A3", 297, 420], ["A5", 148, 210], ["B5", 176, 250], ["Letter", 215.9, 279.4], ["Legal", 215.9, 355.6], ["Tabloid", 279.4, 431.8]];

export function resizeTool() {
  singleFile((file, restart) => {
    const paper = h("select", { class: "field", id: "paper" }) as HTMLSelectElement;
    for (const [name, w, hh] of PAPERS) paper.append(h("option", { value: name }, `${name} (${w} × ${hh} mm)`));
    paper.append(h("option", { value: "custom" }, m.custom));
    // 預設：英文頁面且瀏覽器是美國、加拿大英文時用 Letter，其他用 A4
    paper.value = locale === "en" && /^en-(US|CA)$/i.test(navigator.language) ? "Letter" : "A4";
    const cw = numInput("customW", 210, 25, 5000), chh = numInput("customH", 297, 25, 5000);
    const customBox = h("div", { class: "row" }, field(m.width, cw), field(m.height, chh));
    customBox.hidden = true;
    paper.addEventListener("change", () => { customBox.hidden = paper.value !== "custom"; });
    const ori = radios("ori", [["auto", m.oriAuto], ["portrait", m.portrait], ["landscape", m.landscape]], "auto");
    const fit = check("scaleFit", m.scaleFit, true);
    // 不縮放：超出新紙張的內容會被切掉，取消勾選時說一聲
    const noScale = h("p", { class: "field-note", id: "noScaleNote", hidden: "" }, m.noScaleNote);
    fit.input.addEventListener("change", () => { noScale.hidden = fit.input.checked; });
    const pagesIn = pagesField(file);
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runResize) as HTMLButtonElement;
    runBtn.addEventListener("click", () => runMore(runBtn, async () => {
      const p = PAPERS.find(x => x[0] === paper.value);
      const [wmm, hmm] = p ? [p[1], p[2]] : [Number(cw.value), Number(chh.value)];
      const pages = await pagesFrom(pagesIn.value, file);
      const bytes = await ops.resize(file.key, { width: wmm * MM, height: hmm * MM, orientation: ori.value as "auto", scale: fit.input.checked ? "fit" : "none", pages });
      // 選了直式／橫式就照實際寫出的方向顯示（自訂 100 × 150 選橫式 → 150 × 100 mm）
      const [sm, lg] = [Math.min(wmm, hmm), Math.max(wmm, hmm)];
      const [lw, lh] = ori.value === "portrait" ? [sm, lg] : ori.value === "landscape" ? [lg, sm] : [wmm, hmm];
      const label = p ? p[0] : `${lw} × ${lh} mm`;
      showResult([{ name: outName(file.name, `_${p ? p[0] : "resized"}`), bytes }], m.resultResized(pages?.length ?? file.pages, label), restart);
    }));
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    ops.thumbnails(file.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
    const sz = file.sizes[0];
    return {
      main: h("div", { class: "preview-box" }, first),
      side: [h("h2", {}, m.runResize), h("p", { class: "doc-facts" }, `${toMm(sz.width)} × ${toMm(sz.height)} mm`),
        field(m.paper, paper), customBox, h("div", { class: "lbl" }, m.orientation, ori.el), fit.el, noScale, field(pagesLabel(), pagesIn), runBtn],
    };
  });
}

// ---------- 擷取頁面 ----------
export function extractTool() {
  singleFile((file, restart) => {
    const info = h("p", { class: "hint", id: "pageInfo" });
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runExtract) as HTMLButtonElement;
    const picked = () => grid.ordered().filter(s => s.deleted).map(s => s.page).sort((a, b) => a - b);
    const update = () => {
      const n = picked().length;
      info.textContent = n ? m.selected(n, file.pages) : ""; // 沒選時說明已在上方，不再重複一次
      runBtn.disabled = !n;
    };
    // 沿用「刪除頁面」的點選格（狀態 deleted＝已選取），外觀改成勾選
    const grid = pageGrid(file, { toggleDelete: true }, update);
    grid.el.classList.add("select");
    const all = h("button", { type: "button", class: "btn", id: "selAll" }, m.selectAll);
    const none = h("button", { type: "button", class: "btn", id: "selNone" }, m.selectNone);
    all.addEventListener("click", () => grid.setDeleted(new Set(Array.from({ length: file.pages }, (_, i) => i))));
    none.addEventListener("click", () => grid.setDeleted(new Set()));
    const sep = check("separate", m.separate, false);
    runBtn.addEventListener("click", () => runMore(runBtn, async () => {
      const pages = picked();
      if (!pages.length) { status(m.errPickPages, "error"); return; }
      let outputs: Output[];
      if (sep.input.checked) {
        const parts = await ops.split(file.key, pages.map(p => [p]));
        outputs = parts.map((bytes, i) => ({ name: outName(file.name, `_p${pages[i] + 1}`), bytes }));
      } else {
        const bytes = await ops.organize(file.key, pages, pages.map(() => 0));
        outputs = [{ name: outName(file.name, "_extracted"), bytes }];
      }
      showResult(outputs, outputs.length > 1 ? t.resultFiles(outputs.length) : t.resultPages(pages.length), restart, file.name.replace(/\.pdf$/i, "") + "_pages.zip");
    }));
    update();
    return { main: grid.el, side: [h("h2", {}, m.runExtract), h("p", { class: "hint small" }, m.extractHint), h("div", { class: "row" }, all, none), info, sep.el, runBtn], grid };
  });
}

// ---------- 文件資訊與隱藏資訊 ----------
const KEYS = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer"] as const;

export function metadataTool() {
  singleFile((file, restart) => {
    const labels: Record<typeof KEYS[number], string> = { Title: m.fTitle, Author: m.fAuthor, Subject: m.fSubject, Keywords: m.fKeywords, Creator: m.fCreator, Producer: m.fProducer };
    const inputs = Object.fromEntries(KEYS.map(k => [k, h("input", { type: "text", class: "field", id: `meta${k}`, autocomplete: "off" }) as HTMLInputElement])) as Record<typeof KEYS[number], HTMLInputElement>;
    const form = h("div", { class: "panel meta-form" }, ...KEYS.map(k => field(labels[k], inputs[k])));
    const facts = h("p", { class: "doc-facts", id: "metaDates" });
    const hiddenList = h("ul", { class: "hidden-list", id: "hiddenList" });
    const rm = {
      metadata: check("rmMetadata", m.rmMetadata, false), attachments: check("rmAttachments", m.rmAttachments, false),
      scripts: check("rmScripts", m.rmScripts, false), private: check("rmPrivate", m.rmPrivate, false), comments: check("rmComments", m.rmComments, false),
    };
    rm.metadata.input.addEventListener("change", () => { for (const k of KEYS) inputs[k].disabled = rm.metadata.input.checked; });
    let original: Record<string, string> = {};
    ops.inspect(file.key).then(r => {
      original = r.info;
      for (const k of KEYS) inputs[k].value = r.info[k];
      facts.textContent = [r.created && `${m.created}: ${r.created}`, r.modified && `${m.modified}: ${r.modified}`].filter(Boolean).join(" · ");
      const items: string[] = [];
      if (r.hidden.xmp) items.push(m.hidXmp);
      if (r.hidden.attachments) items.push(m.hidAttachments(r.hidden.attachments));
      if (r.hidden.scripts) items.push(m.hidScripts);
      if (r.hidden.privateData || r.hidden.thumbnails) items.push(m.hidPrivate);
      if (r.hidden.comments) items.push(m.hidComments(r.hidden.comments));
      hiddenList.replaceChildren(...(items.length ? items.map(x => h("li", {}, x)) : [h("li", {}, m.hidNone)]));
      // 找到的隱藏資訊預設勾選移除
      rm.attachments.input.checked = r.hidden.attachments > 0;
      rm.scripts.input.checked = r.hidden.scripts;
      rm.private.input.checked = r.hidden.privateData || r.hidden.thumbnails;
    }).catch(e => status(errMessage(e), "error"));
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runMeta) as HTMLButtonElement;
    runBtn.addEventListener("click", () => runMore(runBtn, async () => {
      const info: Record<string, string> = {};
      for (const k of KEYS) if (inputs[k].value !== (original[k] ?? "")) info[k] = inputs[k].value;
      const bytes = await ops.clean(file.key, {
        info, removeMetadata: rm.metadata.input.checked, removeAttachments: rm.attachments.input.checked,
        removeScripts: rm.scripts.input.checked, removePrivate: rm.private.input.checked, removeComments: rm.comments.input.checked,
      });
      showResult([{ name: file.name, bytes }], m.resultMeta, restart);
    }));
    return {
      main: h("div", {}, form, facts),
      side: [h("h2", {}, m.hiddenTitle), hiddenList, h("h3", {}, m.removeTitle), rm.metadata.el, rm.attachments.el, rm.scripts.el, rm.private.el, rm.comments.el,
        h("p", { class: "hint small" }, m.metaNote), runBtn],
    };
  });
}

// ---------- 修復 ----------
/** 損壞的檔可能過不了一般開檔檢查，所以自己讀檔、直接交給修復 */
/** 明顯是別的格式（JPEG、PNG、GIF、WebP、ZIP／Office、BMP、TIFF），而且前 1 KB 沒有 %PDF */
function otherFormat(b: Uint8Array): boolean {
  const head = String.fromCharCode(...b.subarray(0, 1024));
  if (head.includes("%PDF")) return false;
  const sig = (...xs: number[]) => xs.every((x, i) => b[i] === x);
  return sig(0xff, 0xd8, 0xff) || sig(0x89, 0x50, 0x4e, 0x47) || head.startsWith("GIF8") || (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP")
    || sig(0x50, 0x4b, 0x03, 0x04) || head.startsWith("BM") || sig(0x49, 0x49, 0x2a, 0x00) || sig(0x4d, 0x4d, 0x00, 0x2a) || sig(0xd0, 0xcf, 0x11, 0xe0);
}

export function repairTool() {
  const start = () => {
    app.replaceChildren(dropZone({
      multiple: false, note: m.repairIntro, onFiles: async ([f]) => {
        if (f.size > MAX_MB * 1048576) { status(ui.tooLarge(mb(f.size), MAX_MB), "error"); return; }
        const bytes = new Uint8Array(await f.arrayBuffer());
        // 一看就知道是圖片、Office 檔等其他格式（開頭沒有 %PDF）：選檔時就說，不用按了「修復」才知道
        if (otherFormat(bytes)) { status(t.errNotPdf(f.name), "error"); return; }
        const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runRepair) as HTMLButtonElement;
        runBtn.addEventListener("click", () => run(runBtn, async () => {
          let r;
          try { r = await ops.repair(bytes.slice(), f.name); }
          catch (e) {
            const code = e instanceof EngineCallError ? e.code : "";
            // 修不好：錯誤固定顯示在面板上（不用畫面下方會消失的提示），可以換一個檔案
            failed.textContent = code === "encrypted" ? errMessage(e) : m.errRepair;
            failed.hidden = false;
            again.hidden = false;
            return;
          }
          // 內容已經不在檔案裡的頁：不說「救回」、不打綠勾
          let summary = r.lost.length ? m.lostPages(r.lost.map(p => p + 1).join(", ")) : r.repaired ? m.resultRepaired(r.pages) : m.resultHealthy(r.pages);
          if (r.badPages.length) summary += " " + m.badPages(r.badPages.map(p => p + 1).join(", "));
          showResult([{ name: outName(f.name, "_repaired"), bytes: r.bytes }], summary, start, undefined, r.lost.length ? { title: m.repairLostTitle } : undefined);
        }));
        const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, ` ${fileSize(f.size)}`));
        const again = h("button", { type: "button", class: "btn wide", id: "startOver", hidden: "" }, t.startOver);
        const failed = h("p", { class: "callout error", id: "repairError", role: "alert", hidden: "" });
        again.addEventListener("click", () => { status(""); start(); });
        app.replaceChildren(workspace(h("div", {}, head, h("p", { class: "hint" }, m.repairIntro)), [h("h2", {}, m.runRepair), failed, runBtn, again]));
      },
    }));
  };
  start();
}

// ---------- 填寫表單 ----------
interface Field { id: string; page: number; name: string; label: string; type: string; value: string; checked?: boolean; choice?: string; date?: string; options?: string[]; list?: boolean; multi?: boolean; values?: string[]; multiline?: boolean; readOnly: boolean; maxLen?: number; rect: [number, number, number, number] }

/** 欄位名稱或標籤像日期（沒寫格式的表單用）：date、日期、날짜、日付、fecha、data、datum… */
const looksLikeDate = (name: string, label: string) => /(^|[^a-z])(date|datum|fecha|data)([^a-z]|$)|日期|날짜|日付|生年月日/i.test(`${name} ${label}`);

/** 頁面圖片上直接放輸入框：位置用百分比，字級跟著頁面縮放（--k ＝ 畫面寬 ÷ 頁寬） */
export function fillFormTool() {
  singleFile((file, restart) => {
    const pagesBox = h("div", { class: "form-pages", id: "formPages" });
    const count = h("p", { class: "hint", id: "fieldCount" });
    const flat = check("flatten", m.flatten, false);
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runFill) as HTMLButtonElement;
    const side = [h("h2", {}, m.runFill), count, flat.el, runBtn];
    // 沒有欄位時可以直接換一個檔案（不必重新整理頁面）
    const restartBtn = () => { const b = h("button", { type: "button", class: "btn", id: "startOver" }, t.startOver); b.addEventListener("click", restart); return b; };
    const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
    /** bad：值不對時回傳要說明的格式，對（或看不出來）回傳 undefined；block：不對就不產生檔案（只有表單寫了格式的欄位） */
    type DateField = { label: string; fmt: string; err: HTMLElement; bad: (v: string) => string | undefined; block: boolean };
    const dates = new Map<HTMLInputElement, DateField>();
    const multiHint = h("p", { class: "hint small", id: "multiHint" }, m.multiHint);
    multiHint.hidden = true;
    side.splice(2, 0, multiHint);
    /** 日期錯誤：固定在欄位正下方（不用畫面下方會自己消失、還會蓋住欄位的提示） */
    const showDateError = (inp: HTMLInputElement, d: DateField) => {
      const fmt = inp.hasAttribute("disabled") ? undefined : d.bad(inp.value), bad = fmt !== undefined;
      inp.classList.toggle("invalid", bad);
      if (bad) { inp.setAttribute("aria-invalid", "true"); inp.setAttribute("aria-describedby", d.err.id); }
      else { inp.removeAttribute("aria-invalid"); inp.removeAttribute("aria-describedby"); }
      d.err.textContent = bad ? m.badDate(d.label, fmt) : "";
      d.err.hidden = !bad;
      return bad;
    };
    /** 日期欄：離開欄位時檢查、標紅並在欄位下方說明格式；改對了馬上拿掉 */
    const watchDate = (inp: HTMLInputElement, d: Omit<DateField, "err">, left: number, top: number) => {
      const err = h("p", { class: "form-error", id: `dateError-${(inp.dataset.field ?? String(dates.size)).replace(/\W/g, "-")}`, role: "alert", style: `left:${left}%;top:${top}%` });
      err.hidden = true;
      const full = { ...d, err };
      inp.addEventListener("change", () => showDateError(inp, full));
      inp.addEventListener("input", () => { if (inp.classList.contains("invalid") && d.bad(inp.value) === undefined) showDateError(inp, full); });
      dates.set(inp, full);
      return err;
    };

    ops.listFields(file.key).then((fields: Field[]) => {
      const usable = fields.filter(f => f.type !== "button");
      if (!usable.length) {
        const edit = location.pathname.replace(/[^/]+\/?$/, "edit-pdf/");
        pagesBox.replaceChildren(h("div", { class: "panel empty-form" }, h("p", {}, h("strong", {}, m.noFields)), h("p", { class: "hint" }, m.noFieldsHint),
          h("div", { class: "result-actions" }, h("a", { class: "btn", href: edit }, m.noFieldsLink), restartBtn())));
        runBtn.disabled = true;
        count.textContent = "";
        return;
      }
      // 一組單選按鈕（同一個欄位名稱、好幾個選項）算一個欄位
      count.textContent = m.formCount(new Set(usable.filter(f => f.type !== "signature").map(f => f.name || f.id)).size);
      const pagesWithFields = [...new Set(usable.map(f => f.page))].sort((a, b) => a - b);
      const io = new IntersectionObserver(entries => {
        for (const en of entries) if (en.isIntersecting) {
          const p = Number((en.target as HTMLElement).dataset.page);
          io.unobserve(en.target);
          const canvas = en.target.querySelector("canvas") as HTMLCanvasElement;
          // 依畫面寬度與螢幕密度畫（最多 2 倍），不畫表單欄位本身的外觀，避免和輸入框重疊
          const px = Math.min(2000, Math.round((en.target as HTMLElement).clientWidth * Math.min(2, devicePixelRatio || 1)));
          ops.thumbnails(file.key, px, [p], { widgets: false, maxScale: 3 }).then(([th]) => drawThumb(canvas, th)).catch(() => {});
        }
      }, { rootMargin: "600px" });
      const ro = new ResizeObserver(entries => { for (const en of entries) (en.target as HTMLElement).style.setProperty("--k", String(en.contentRect.width / file.sizes[Number((en.target as HTMLElement).dataset.page)].width)); });
      for (const p of pagesWithFields) {
        const sz = file.sizes[p];
        const canvas = h("canvas", { class: "form-page-img", "aria-hidden": "true" }) as HTMLCanvasElement;
        const sheet = h("div", { class: "form-page", "data-page": String(p), style: `aspect-ratio: ${sz.width} / ${sz.height}` }, canvas);
        for (const f of usable.filter(x => x.page === p)) {
          const [x0, y0, x1, y1] = f.rect;
          const pos = `left:${x0 / sz.width * 100}%;top:${y0 / sz.height * 100}%;width:${(x1 - x0) / sz.width * 100}%;height:${(y1 - y0) / sz.height * 100}%;--fh:${y1 - y0}`;
          let el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
          if (f.type === "signature") {
            sheet.append(h("div", { class: "form-field sig", style: pos, title: m.sigField }, m.sigField));
            continue;
          } else if (f.type === "checkbox" || f.type === "radio") {
            // 單選按鈕：同一組每個按鈕的名稱都一樣（例如三個都叫 satisfaction），報讀時加上這一個選項的名稱
            const label = f.type === "radio" && f.choice && f.choice !== f.label ? `${f.label}: ${f.choice}` : f.label;
            const inp = h("input", { type: f.type, class: "form-field box", style: pos, "aria-label": label }) as HTMLInputElement;
            if (f.type === "radio") inp.name = `radio-${f.name}`;
            inp.checked = !!f.checked;
            el = inp;
            el.title = label;
          } else if (f.type === "choice") {
            const sel = h("select", { class: f.list ? "form-field form-list" : "form-field", style: pos, "aria-label": f.label }) as HTMLSelectElement;
            for (const o of f.options ?? []) sel.append(h("option", { value: o }, o));
            if (f.value && !(f.options ?? []).includes(f.value)) sel.append(h("option", { value: f.value }, f.value));
            // 清單（listbox）：直接列出選項（原本畫成很高的下拉選單、沒選的時候一片空白，看起來像沒有選項）；可複選的照樣可以複選
            if (f.list) { sel.size = Math.max(2, (f.options ?? []).length); sel.multiple = !!f.multi; }
            if (f.list && f.multi) { multiHint.hidden = false; sel.setAttribute("aria-describedby", "multiHint"); }
            if (f.multi) for (const o of sel.options) o.selected = (f.values ?? []).includes(o.value);
            else sel.value = f.value;
            el = sel;
          } else if (f.multiline) {
            el = h("textarea", { class: "form-field", style: pos, "aria-label": f.label }) as HTMLTextAreaElement;
            el.value = f.value;
          } else {
            el = h("input", { type: "text", class: "form-field", style: pos, "aria-label": f.label }) as HTMLInputElement;
            el.value = f.value;
            // 日期欄（2026/13/45 不是日期）：表單寫了格式就照格式檢查
            const at = [x0 / sz.width * 100, y1 / sz.height * 100] as const;
            el.dataset.field = f.id;
            if (f.date) {
              const fmt = f.date;
              el.placeholder = fmt.toUpperCase();
              sheet.append(watchDate(el, { label: f.label, fmt, bad: v => validDate(v, fmt) ? undefined : fmt, block: true }, ...at));
            } else if (looksLikeDate(f.name, f.label)) {
              // 欄位名稱像日期、但表單沒寫格式：只給範例；各種寫法都接受，照哪種寫法都不可能是日期的數字（2026-13-40）標紅說明，
              // 但不擋（只是從名稱猜的，例如英文的 data 欄位不一定是日期）
              if (!f.value) el.placeholder = m.dateExample(new Date().toISOString().slice(0, 10));
              sheet.append(watchDate(el, { label: f.label, fmt: "", bad: v => impossibleDate(v, locale !== "en"), block: false }, ...at));
            }
          }
          if (f.maxLen && "maxLength" in el) (el as HTMLInputElement).maxLength = f.maxLen;
          el.dataset.field = f.id;
          el.dataset.name = f.name;
          el.title ||= f.label;
          if (f.readOnly) el.setAttribute("disabled", "");
          inputs.set(f.id, el);
          sheet.append(el);
        }
        pagesBox.append(h("div", { class: "form-page-label hint small" }, `${p + 1} / ${file.pages}`), sheet);
        io.observe(sheet); ro.observe(sheet);
      }
    }).catch(e => status(errMessage(e), "error"));

    runBtn.addEventListener("click", () => runMore(runBtn, async () => {
      // 日期欄填了不存在的日期：先不產生檔案，跳到那一欄
      let badDate: HTMLInputElement | null = null;
      for (const [inp, d] of dates) if (showDateError(inp, d) && d.block) badDate ??= inp;
      if (badDate) { badDate.focus(); return; }
      const values: Record<string, string | boolean | string[]> = {};
      for (const [id, el] of inputs) {
        if (el.hasAttribute("disabled")) continue;
        values[id] = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? el.checked
          : el instanceof HTMLSelectElement && el.multiple ? [...el.selectedOptions].map(o => o.value) : el.value;
      }
      // 清單的外觀會列出全部選項：選項的字也要有字型
      const listed = [...inputs.values()].flatMap(el => el instanceof HTMLSelectElement && el.size > 1 ? [[...el.options].map(o => o.value).join(" ")] : []);
      const fonts = await formFonts([...Object.values(values).flatMap(v => (typeof v === "string" ? [v] : Array.isArray(v) ? [v.join(" ")] : [])), ...listed]);
      const bytes = await ops.fillForm(file.key, { values, flatten: flat.input.checked, fonts });
      showResult([{ name: outName(file.name, "_filled"), bytes }], m.resultFilled, restart);
    }));
    return { main: pagesBox, side };
  });
}

/**
 * 填入中日韓等文字時要嵌入的字型（本站提供的思源黑體／Noto Sans）：沒有這種字就不下載。
 * 不嵌入的話，外觀用的是沒嵌入的 Mincho，很多閱讀器（Chrome 以外）顯示空白。
 */
async function formFonts(texts: string[]): Promise<Uint8Array[]> {
  const odd = texts.filter(needsFormFont);
  if (!odd.length) return [];
  const all = odd.join("");
  const files: string[] = [];
  if (/[぀-ヿ㐀-鿿가-힯ᄀ-ᇿ㄰-㆏豈-﫿　-〿＀-￯]/.test(all)) {
    const region = hanRegionOf(odd, []) ?? HAN_FALLBACK[locale];
    files.push(`NotoSans${region}-Regular.ttf`);
    // 例如繁中為主、夾幾個韓文字：中文字型沒有諺文／假名，另外加韓文、日文字型（各欄依序挑寫得出來的）
    if (region !== "KR" && /[가-힯ᄀ-ᇿ㄰-㆏]/.test(all)) files.push("NotoSansKR-Regular.ttf");
    if (region !== "JP" && /[぀-ヿ]/.test(all)) files.push("NotoSansJP-Regular.ttf");
  }
  files.push("NotoSans-Regular.ttf");
  const out: Uint8Array[] = [];
  for (const f of files) {
    try { const r = await fetch(`/fonts/${f}`); if (r.ok) out.push(new Uint8Array(await r.arrayBuffer())); } catch { /* 下載不到就照 MuPDF 原本的做法 */ }
  }
  return out;
}

// ---------- 比較 PDF ----------
type Quad8 = [number, number, number, number, number, number, number, number];
type Mark = { page: number; quads: Quad8[] };
interface CmpChange { type: "added" | "removed" | "changed"; a: string; b: string; aMarks: Mark[]; bMarks: Mark[] }

/** 一欄頁面（捲到才畫），標記用百分比放在頁面上 */
function markedPages(file: Loaded, marks: { change: number; mark: Mark; kind: string }[], side: "a" | "b") {
  const col = h("div", { class: `cmp-col cmp-${side}` });
  const sheets: HTMLElement[] = [];
  const io = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) {
      io.unobserve(en.target);
      const p = Number((en.target as HTMLElement).dataset.page);
      const canvas = en.target.querySelector("canvas") as HTMLCanvasElement;
      const px = Math.min(1600, Math.round((en.target as HTMLElement).clientWidth * Math.min(2, devicePixelRatio || 1)));
      ops.thumbnails(file.key, px, [p], { maxScale: 3 }).then(([th]) => drawThumb(canvas, th)).catch(() => {});
    }
  }, { rootMargin: "800px" });
  for (let p = 0; p < file.pages; p++) {
    const sz = file.sizes[p];
    const sheet = h("div", { class: "cmp-page", "data-page": String(p), style: `aspect-ratio: ${sz.width} / ${sz.height}` }, h("canvas", { "aria-hidden": "true" }));
    for (const m of marks.filter(x => x.mark.page === p)) for (const q of m.mark.quads) {
      const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      sheet.append(h("span", { class: `cmp-mark ${m.kind}`, "data-change": String(m.change),
        style: `left:${x0 / sz.width * 100}%;top:${y0 / sz.height * 100}%;width:${(x1 - x0) / sz.width * 100}%;height:${(y1 - y0) / sz.height * 100}%` }));
    }
    sheets.push(sheet);
    col.append(h("div", { class: "hint small cmp-pnum" }, `${p + 1} / ${file.pages}`), sheet);
    io.observe(sheet);
  }
  return col;
}

export function compareTool() {
  let a: Loaded | null = null, b: Loaded | null = null;
  const slot = (title: string, label: string, set: (f: Loaded) => void) => {
    const box = h("div", { class: "cmp-slot" }, h("h3", {}, title));
    const zone = dropZone({ multiple: false, label, onFiles: async picked => {
      const [f] = await loadFiles(picked);
      if (!f) return;
      set(f);
      zone.replaceWith(h("div", { class: "file-head cmp-picked" }, h("strong", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, ` ${t.pages(f.pages)} · ${fileSize(f.size)}`)));
      if (a && b) go();
    } });
    zone.querySelector("input")!.id = title === m.cmpOld ? "fileA" : "fileB";
    box.append(zone);
    return box;
  };
  const start = () => {
    for (const f of [a, b]) if (f) ops.drop(f.key);
    a = b = null;
    app.replaceChildren(h("div", { class: "cmp-start" },
      slot(m.cmpOld, m.cmpChooseOld, f => { a = f; }), slot(m.cmpNew, m.cmpChooseNew, f => { b = f; })),
      h("p", { class: "hint small cmp-note" }, m.cmpNote));
  };
  const go = async () => {
    const A = a!, B = b!;
    status(m.cmpWorking);
    document.body.classList.add("busy");
    let r: { changes: CmpChange[]; aWords: number; bWords: number; identical: boolean };
    try { r = await ops.compare(A.key, B.key); }
    catch (e) { status(errMessage(e), "error"); document.body.classList.remove("busy"); return; }
    document.body.classList.remove("busy");
    status("");
    const again = h("button", { type: "button", class: "btn", id: "again" }, m.cmpAgain);
    again.addEventListener("click", start);
    if (!r.aWords || !r.bWords) {
      app.replaceChildren(h("div", { class: "panel empty-form" }, h("p", {}, m.cmpNoText), again));
      return;
    }
    const kindA = (c: CmpChange) => c.type === "changed" ? "chg" : "del";
    const kindB = (c: CmpChange) => c.type === "changed" ? "chg" : "add";
    const colA = markedPages(A, r.changes.flatMap((c, i) => c.aMarks.map(mark => ({ change: i, mark, kind: kindA(c) }))), "a");
    const colB = markedPages(B, r.changes.flatMap((c, i) => c.bMarks.map(mark => ({ change: i, mark, kind: kindB(c) }))), "b");
    const added = r.changes.filter(c => c.type === "added").length, removed = r.changes.filter(c => c.type === "removed").length;
    const summary = h("p", { class: "cmp-summary", id: "cmpSummary" }, r.identical ? m.cmpIdentical : m.cmpSummary(added, removed, r.changes.length - added - removed));
    const list = h("ol", { class: "cmp-list", id: "cmpList" });
    r.changes.forEach((c, i) => {
      const label = c.type === "added" ? m.cmpAdded : c.type === "removed" ? m.cmpRemoved : m.cmpChanged;
      const body = h("span", { class: "cmp-text" });
      if (c.a) body.append(h("del", {}, c.a.length > 120 ? c.a.slice(0, 120) + "…" : c.a));
      if (c.a && c.b) body.append(" → ");
      if (c.b) body.append(h("ins", {}, c.b.length > 120 ? c.b.slice(0, 120) + "…" : c.b));
      const item = h("li", { class: `cmp-item ${c.type}`, tabindex: "0", "data-change": String(i) }, h("span", { class: "cmp-tag" }, label), body);
      const show = () => {
        document.querySelectorAll(".cmp-mark.flash, .cmp-item.on").forEach(e => e.classList.remove("flash", "on"));
        item.classList.add("on");
        const marks = [...document.querySelectorAll<HTMLElement>(`.cmp-mark[data-change="${i}"]`)];
        marks.forEach(e => e.classList.add("flash"));
        const first = marks[0];
        if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
      };
      item.addEventListener("click", show);
      item.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(); } });
      list.append(item);
    });
    const dl = h("button", { type: "button", class: "btn primary wide", id: "run" }, m.cmpDownload) as HTMLButtonElement;
    dl.hidden = r.identical;
    dl.addEventListener("click", () => run(dl, async () => {
      const [ma, mbk] = await Promise.all([
        ops.markup(A.key, r.changes.flatMap(c => c.aMarks), [0.95, 0.35, 0.35]),
        ops.markup(B.key, r.changes.flatMap(c => c.bMarks), [0.35, 0.85, 0.45]),
      ]);
      const outs: Output[] = [{ name: outName(A.name, "_old_marked"), bytes: ma }, { name: outName(B.name, "_new_marked"), bytes: mbk }];
      const { zipSync } = await import("fflate");
      const zip = zipSync(Object.fromEntries(outs.map(o => [o.name, o.bytes])), { level: 0 });
      const url = URL.createObjectURL(new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
      const link = h("a", { href: url, download: "compare.zip" }); document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }));
    const legend = h("p", { class: "cmp-legend hint small" }, h("span", { class: "sw del" }), m.cmpRemoved, " ", h("span", { class: "sw add" }), m.cmpAdded, " ", h("span", { class: "sw chg" }), m.cmpChanged);
    const heads = h("div", { class: "cmp-heads" }, h("strong", { title: A.name }, `${m.cmpOld}: ${A.name}`), h("strong", { title: B.name }, `${m.cmpNew}: ${B.name}`));
    app.replaceChildren(workspace(h("div", {}, heads, h("div", { class: "cmp-cols" }, colA, colB)),
      [h("h2", {}, toolName()), summary, legend, list, dl, again, h("p", { class: "hint small" }, m.cmpNote)]));
  };
  const toolName = () => document.querySelector("h1")?.textContent ?? "";
  start();
}

// ---------- OCR ----------
/** 語言用各自的名稱顯示，任何介面語言都看得懂 */
const OCR_LANGS: [string, string][] = [["eng", "English"], ["chi_tra", "繁體中文"], ["chi_sim", "简体中文"], ["jpn", "日本語"], ["kor", "한국어"],
  ["spa", "Español"], ["por", "Português"], ["deu", "Deutsch"], ["fra", "Français"]];
const OCR_DEFAULT: Record<string, string[]> = { en: ["eng"], "zh-TW": ["chi_tra", "eng"], "zh-CN": ["chi_sim", "eng"], ja: ["jpn", "eng"], ko: ["kor", "eng"],
  es: ["spa"], "pt-BR": ["por"], de: ["deu"], fr: ["fra"] };
// 轉成圖片的解析度：精準模式 300 dpi（掃描檔多半是 300 dpi，用 200 會先縮小再辨識；實測藍底送貨單錯字從 27 個降到 13 個，400 反而變差）；
// 快速模式的模型提高解析度沒有幫助，維持 200 比較快
const OCR_DPI = { fast: 200, best: 300 } as const;
/** 中日文：字與字之間不插空白（Tesseract 預設把每個字當一個詞、中間補空白，存出的文字檔就搜尋不到「公司」這種詞） */
const OCR_NO_SPACE = ["chi_tra", "chi_sim", "jpn"];
const HANGUL_TEXT = /[가-힯]/;
/**
 * 精準模式改用 PaddleOCR：PP-OCRv6 small 一套認得中（繁簡）、英、日、歐洲語言（實測送貨單掃描檔準確 98%，Tesseract 精準 89%）；
 * 韓文（可加英文）用 PP-OCRv5 韓文模型（韓文收據照片 99–100%，Tesseract 約 60–80%）。
 * 韓文混中文或日文：兩個模型一起用，每一框各認一次再合起來（paddle-mix.ts；以前改用 Tesseract，拍照、掃描的韓文幾乎認不出來）。
 */
const PADDLE_DPI = 300;
/** 精準模式每個字的平均信心低於這個：結果多半不可靠（照片、字太小），完成時提醒 */
const PADDLE_LOW = 0.8;

export function ocrTool() {
  singleFile((file, restart) => {
    const langBox = h("div", { class: "ocr-langs", id: "ocrLangs" });
    const defaults = OCR_DEFAULT[locale] ?? ["eng"];
    for (const [code, name] of OCR_LANGS) {
      const c = check(`lang-${code}`, name, defaults.includes(code));
      c.input.value = code;
      langBox.append(c.el);
    }
    // 辨識品質：快速（tessdata_fast，預設）／精準（tessdata_best，中日韓與品質差的掃描錯字少很多，但大、慢）
    const quality = radios("ocrQuality", [["fast", m.ocrFast], ["best", m.ocrBest]], "fast");
    const skip = check("skipText", m.ocrSkipText, true);
    const saveTxt = check("saveText", m.ocrSaveText, false);
    const pagesIn = pagesField(file);
    // 掃描時放橫的頁面：Tesseract 只認得正的字（自動判斷方向需要額外的大型資料），讓使用者先轉正
    const rotate = h("select", { class: "field", id: "ocrRotate" }, ...([[0, m.rotNone], [90, m.rotRight], [180, m.rot180], [270, m.rotLeft]] as [number, string][])
      .map(([v, label]) => h("option", { value: String(v) }, label))) as HTMLSelectElement;
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.runOcr) as HTMLButtonElement;
    // 取消：長文件要辨識好幾分鐘，執行中可以停下來（停掉辨識引擎，不產生結果）
    const cancelBtn = h("button", { type: "button", class: "btn wide", id: "ocrCancel", hidden: "" }, m.ocrCancel) as HTMLButtonElement;
    let cancelled = false;
    let stop: (() => void) | null = null;
    cancelBtn.addEventListener("click", () => { cancelled = true; cancelBtn.disabled = true; stop?.(); });
    runBtn.addEventListener("click", () => runMore(runBtn, async () => {
      cancelled = false; stop = null;
      cancelBtn.disabled = false; cancelBtn.hidden = false;
      revealAtEnd(cancelBtn);
      try {
      const langs = [...langBox.querySelectorAll<HTMLInputElement>("input:checked")].map(i => i.value);
      if (!langs.length) { status(m.ocrNoLang, "error"); return; }
      let pages = await pagesFrom(pagesIn.value, file) ?? Array.from({ length: file.pages }, (_, i) => i);
      // 要轉正：先產生旋轉後的副本（所有頁面一起轉，存出的檔也是轉正後的方向），之後都在副本上處理
      const angle = Number(rotate.value);
      let key = file.key, tempKey: number | null = null;
      if (angle) {
        const turned = await ops.organize(file.key, Array.from({ length: file.pages }, (_, i) => i), Array(file.pages).fill(angle));
        tempKey = key = (await ops.put(turned, file.name)).key;
      }
      try {
      if (skip.input.checked) {
        const has = await ops.textPages(key);
        pages = pages.filter(p => !has[p]);
      }
      if (!pages.length) { status(m.ocrNothing, "error"); return; }
      status(m.ocrLoading);
      const layers: OcrLayer[] = [];
      const texts: string[] = [];
      // 自動轉正的頁、辨識信心低的頁（照片、字太小）：完成時說明，不打綠勾
      const turnedPages: number[] = [], lowPages: number[] = [];
      const model = quality.value === "best" ? paddleModelFor(langs) : null;
      if (model) {
        // 精準模式：PaddleOCR（另一個 Worker；取消就直接停掉它）
        const paddle = startPaddle(model);
        stop = () => paddle.stop();
        if (cancelled) paddle.stop();
        let loaded = false;
        // 選了繁體中文或日文、沒選簡體：只在簡體出現的字（题、东）改回繁體／日文寫法
        const traditional = langs.some(l => l === "chi_tra" || l === "jpn") && !langs.includes("chi_sim");
        try {
          await paddle.init();
          loaded = true;
          for (const [k, p] of pages.entries()) {
            if (cancelled) break;
            status(m.ocrProgress(k + 1, pages.length, 0));
            const sz = file.sizes[p];
            const dpi = Math.min(PADDLE_DPI, Math.floor(3500 / Math.max(sz.width, sz.height) * 72));
            const img = await ops.renderPixels(key, p, dpi);
            if (cancelled) break;
            // 方向不對的頁會轉過來再辨識一次：進度只往前走，不從 70% 跳回 0%
            let shown = 0;
            const r = await paddle.recognize({ ...img, channels: 3 }, f => { shown = Math.max(shown, Math.round(f * 100)); if (!cancelled) status(m.ocrProgress(k + 1, pages.length, shown)); }, { traditional });
            if (r.turn) turnedPages.push(p);
            if (r.quality < PADDLE_LOW || mostlyNoise(r.lines)) lowPages.push(p);
            if (r.lines.length) { layers.push({ page: p, turn: r.turn, lines: { width: r.width, height: r.height, lines: r.lines } }); texts.push(linesToText(r.lines)); }
          }
        } catch (e) {
          if (!cancelled) { if (!loaded) { status(m.ocrFailed, "error"); return; } throw e; }
        } finally { stop = null; paddle.stop(); }
      } else {
        // 引擎與語言資料都由本站提供（public/ocr/），不連外部 CDN；不存進 IndexedDB，靠瀏覽器 HTTP 快取
        const { createWorker, OEM } = await import("tesseract.js");
        let current = 0, shown = 0;
        // 取消時立即結束等待（停掉引擎不保證讓進行中的辨識失敗，不能只靠它）
        let abort: () => void = () => {};
        const cancelP = new Promise<never>((_, reject) => { abort = () => reject(new Error("cancelled")); });
        cancelP.catch(() => {});
        stop = abort;
        if (cancelled) abort();
        let worker: Awaited<ReturnType<typeof createWorker>>;
        // 精準模式（tessdata_best 浮點數模型）要用一般完整版核心：精簡版與 SIMD 版缺浮點運算函式（DotProductSSE）會中止
        const creating = createWorker(langs, OEM.LSTM_ONLY, {
            workerPath: "/ocr/worker.min.js", corePath: quality.value === "best" ? "/ocr/core/tesseract-core.wasm.js" : "/ocr/core", langPath: quality.value === "best" ? "/ocr/lang-best" : "/ocr/lang", gzip: true, cacheMethod: "none", workerBlobURL: false,
            logger: (msg: { status: string; progress: number }) => {
              // 方向不對的頁會轉過來再辨識一次：進度只往前走（以前從 70% 跳回 33%）
              if (msg.status === "recognizing text" && current) { shown = Math.max(shown, Math.round(msg.progress * 100)); status(m.ocrProgress(current, pages.length, shown)); }
            },
          });
        try {
          worker = await Promise.race([creating, cancelP]);
        } catch {
          // 載入中取消：載好之後再停掉
          if (cancelled) { creating.then(async w => { try { await w.terminate(); } catch { /* 已經停了 */ } }).catch(() => {}); status(m.ocrCancelled); return; }
          status(m.ocrFailed, "error"); return;
        }
        // 引擎只停一次：tesseract.js 停過之後再呼叫 terminate 會同步丟錯（內部 worker 已是 null），.catch 接不到
        let ended = false;
        const end = async () => { if (ended) return; ended = true; try { await worker.terminate(); } catch { /* 已經停了 */ } };
        stop = () => { abort(); void end(); };
        try {
          const baseDpi = OCR_DPI[quality.value === "best" ? "best" : "fast"];
          // 每次送工作給引擎前都先看有沒有按取消：停掉的引擎再收到工作會對 null 送訊息、丟出未處理的錯誤
          if (cancelled) throw new Error("cancelled");
          await worker.setParameters({ user_defined_dpi: String(baseDpi), preserve_interword_spaces: langs.some(l => OCR_NO_SPACE.includes(l)) ? "1" : "0" });
          for (const [k, p] of pages.entries()) {
            if (cancelled) break;
            current = k + 1; shown = 0;
            status(m.ocrProgress(current, pages.length, 0));
            // 長邊最多約 3500 像素（A3 以上的大頁面降低解析度，避免手機記憶體不夠）
            const sz = file.sizes[p];
            const dpi = Math.min(baseDpi, Math.floor(3500 / Math.max(sz.width, sz.height) * 72));
            const [img] = await ops.renderImages(key, [p], { format: "png", dpi });
            // 畫圖時按了取消：引擎已經停了，不能再送工作給它（tesseract.js 會對 null 送訊息而丟出未處理的錯誤）
            if (cancelled) break;
            if (dpi !== baseDpi) await worker.setParameters({ user_defined_dpi: String(dpi) });
            if (cancelled) break;
            const rec = (png: Uint8Array) => {
              if (cancelled) return Promise.reject(new Error("cancelled"));
              const job = worker.recognize(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }), {}, { blocks: true, text: true });
              job.catch(() => {}); // 取消時輸給 cancelP、之後才失敗的那一頁：不要變成未處理的錯誤
              return Promise.race([job, cancelP]);
            };
            // 方向不對（倒著、橫躺）的頁：信心很低，轉過來再試（tess-orient.ts）
            const { result: r, turn, png } = await recognizeTurned(img.bytes, rec, () => cancelled);
            if (cancelled) break;
            if (turn) turnedPages.push(p);
            if (r.data.confidence < TESS_LOW && r.data.text.trim()) lowPages.push(p);
            if (dpi !== baseDpi) await worker.setParameters({ user_defined_dpi: String(baseDpi) });
            // 文字層一行寫成一段（和精準模式一樣）：Tesseract 自己的 PDF 每個詞各放一處，
            // 別的閱讀器抽文字時中文字之間會多出空白、順序亂掉，整句搜尋不到
            // 韓文：照圖上真正的空白把 Tesseract 拆開的詞接回去（要看圖的像素）
            const gray = HANGUL_TEXT.test(r.data.text) ? await grayImage(png) : undefined;
            if (cancelled) break;
            const lines = tessLines(r.data as unknown as OcrBlocks, gray);
            if (!lowPages.includes(p) && mostlyNoise(lines)) lowPages.push(p);
            if (r.data.text.trim() && lines.length) {
              const dv = new DataView(png.buffer, png.byteOffset); // PNG 的 IHDR：寬、高
              layers.push({ page: p, turn, lines: { width: dv.getUint32(16), height: dv.getUint32(20), lines } });
              texts.push(tessText(r.data as unknown as OcrBlocks, gray));
            }
          }
        } catch (e) {
          // 按了取消：引擎被停掉，辨識中的那一頁會失敗
          if (!cancelled) throw e;
        } finally { stop = null; await end(); }
      }
      if (cancelled) { status(m.ocrCancelled); return; }
      if (!layers.length) { status(m.ocrNoTextFound, "error"); return; }
      const bytes = await ops.ocrApply(key, layers);
      const outputs: Output[] = [{ name: outName(file.name, "_ocr"), bytes }];
      if (saveTxt.input.checked) outputs.push({ name: file.name.replace(/\.pdf$/i, "") + "_ocr.txt", bytes: new TextEncoder().encode(texts.join("\n\n\f")), type: "text/plain" });
      const cjk = /^(zh|ja)/.test(locale);
      const pageList = (ps: number[]) => ps.map(p => p + 1).join(cjk ? "、" : ", ");
      const notes = [m.ocrDone(layers.length)];
      if (turnedPages.length) notes.push(m.ocrTurned(pageList(turnedPages), turnedPages.length));
      if (lowPages.length) notes.push(m.ocrLowQuality(pageList(lowPages), lowPages.length));
      if (lowPages.length && quality.value === "fast") notes.push(m.ocrTryBest);
      // 中日文句子之間不加空格
      showResult(outputs, notes.join(cjk ? "" : " "), restart, file.name.replace(/\.pdf$/i, "") + "_ocr.zip", lowPages.length ? { title: m.ocrLowTitle } : undefined);
      } finally { if (tempKey !== null) ops.drop(tempKey); }
      } finally { cancelBtn.hidden = true; stop = null; }
    }));
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    ops.thumbnails(file.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
    // 預覽跟著選的方向轉，使用者一眼看得出字是不是正的
    const preview = h("div", { class: "preview-box ocr-preview" }, first);
    rotate.addEventListener("change", () => {
      first.style.transform = rotate.value === "0" ? "" : `rotate(${rotate.value}deg)`;
      preview.classList.toggle("turned", rotate.value === "90" || rotate.value === "270");
    });
    return {
      main: preview,
      side: [h("h2", {}, m.runOcr), h("div", { class: "lbl" }, m.ocrLangs, langBox), h("p", { class: "hint small" }, m.ocrLangHint),
        h("div", { class: "lbl" }, m.ocrQuality, quality.el), h("p", { class: "hint small" }, m.ocrQualityHint), skip.el, saveTxt.el,
        field(pagesLabel(), pagesIn), field(m.ocrRotate, rotate), h("p", { class: "hint small" }, m.ocrRotateHint), h("p", { class: "hint small" }, m.ocrNote), runBtn, cancelBtn],
    };
  });
}

// ---------- 數位憑證簽章 ----------
/** 簽章外觀圖（顯示在頁面上時）：瀏覽器畫成 PNG，任何語言的名字都能顯示 */
async function stampPng(lines: string[], w: number, h: number): Promise<Uint8Array> {
  const k = 3;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  const g = canvas.getContext("2d")!;
  g.scale(k, k);
  g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(0, 0, w, h);
  g.strokeStyle = "#1d4ed8"; g.lineWidth = 1.2; g.strokeRect(0.6, 0.6, w - 1.2, h - 1.2);
  const fs = Math.min(11, (h - 8) / lines.length / 1.25);
  lines.forEach((t, i) => {
    g.fillStyle = i === 0 ? "#1d4ed8" : "#111827";
    g.font = `${i === 0 ? "bold " : ""}${fs}px system-ui, "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif`;
    g.fillText(t, 6, 4 + fs * (i + 1) * 1.2, w - 12);
  });
  const blob = await new Promise<Blob>(r => canvas.toBlob(b => r(b!), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

export function digitalSignTool() {
  singleFile((file, restart) => {
    const certIn = h("input", { type: "file", class: "field", id: "certFile", accept: ".p12,.pfx,application/x-pkcs12" }) as HTMLInputElement;
    const pw = h("input", { type: "password", class: "field", id: "certPassword", autocomplete: "off" }) as HTMLInputElement;
    const reason = h("input", { type: "text", class: "field", id: "signReason", maxlength: "120" }) as HTMLInputElement;
    const place = h("input", { type: "text", class: "field", id: "signLocation", maxlength: "120" }) as HTMLInputElement;
    const visible = check("signVisible", m.dsVisible, false);
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, m.dsRun) as HTMLButtonElement;
    // 選到檔案就先讀進記憶體（Safari 在 input 被移除後讀不到檔案）
    let cert: Uint8Array | null = null;
    certIn.addEventListener("change", async () => { const f = certIn.files?.[0]; cert = f ? new Uint8Array(await f.arrayBuffer()) : null; });
    const fmt = (d: Date) => new Date(d).toLocaleDateString(locale);
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      if (!cert) { status(m.dsNeedCert, "error"); return; }
      try {
        const info = await ops.certInfo(cert.slice(), pw.value);
        const now = Date.now();
        if (now < new Date(info.notBefore).getTime() || now > new Date(info.notAfter).getTime()) { status(m.dsExpired(fmt(info.notBefore), fmt(info.notAfter)), "error"); return; }
        let appearance: { page: number; rect: [number, number, number, number]; png: Uint8Array } | undefined;
        if (visible.input.checked) {
          // 最後一頁右下角，距離邊緣 36 pt
          const last = file.pages - 1, sz = file.sizes[last];
          // sizes 已經是畫面上看到的大小（含旋轉），與簽章欄位用的頁面座標一致
          const pw2 = sz.width, ph = sz.height;
          const w = 210, hh = reason.value.trim() ? 64 : 52;
          const lines = [m.dsStampTitle, m.dsStampBy(info.name || "—"), m.dsStampDate(new Date().toLocaleString(locale)), ...(reason.value.trim() ? [m.dsStampReason(reason.value.trim())] : [])];
          appearance = { page: last, rect: [pw2 - 36 - w, ph - 36 - hh, pw2 - 36, ph - 36], png: await stampPng(lines, w, hh) };
        }
        const r = await ops.digitalSign(file.key, { p12: cert.slice(), password: pw.value, reason: reason.value.trim() || undefined, location: place.value.trim() || undefined, appearance });
        showResult([{ name: outName(file.name, "_signed"), bytes: r.bytes }], m.dsDone(info.name || "—") + (info.selfSigned ? " " + m.dsSelfSigned : ""), restart);
      } catch (e) {
        const code = e instanceof EngineCallError ? e.code : "";
        const msg = code === "bad-password" ? m.dsBadPassword : code === "bad-certificate" ? m.dsBadCert : code === "no-key" ? m.dsNoKey
          : code === "unsupported-key" ? m.dsUnsupportedKey : code === "not-for-signing" ? m.dsNotForSigning
          : code === "already-signed" ? m.dsAlready : code === "too-big" ? m.dsTooBig : moreErr(e);
        status(msg, "error");
      }
    }));
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    ops.thumbnails(file.key, 360, [file.pages - 1]).then(([th]) => drawThumb(first, th)).catch(() => {});
    return {
      main: h("div", { class: "preview-box" }, first),
      side: [h("h2", {}, m.dsRun), field(m.dsCert, certIn), field(m.dsPassword, pw), field(m.dsReason, reason), field(m.dsLocation, place), visible.el,
        h("p", { class: "callout" }, m.dsNote), runBtn],
    };
  });
}
