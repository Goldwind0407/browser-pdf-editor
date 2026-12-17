/** 編輯器：編輯中預覽實際結果（原字型） */
import { EngineCallError } from "../../core/client";
import { stripEmoji } from "../../core/emoji";
import type { EditPreview, EditRequest, Rect, Span } from "../../core/engine";
import { mode } from "./annot";
import { displayScale } from "./file";
import { autosizeInline, committing, inlineEl, inlineFor, offerFit, panelInUse } from "./inline";
import { readRange } from "./panel";
import { isScan } from "./scan";
import { renderOverlay } from "./side";
import { blockMode, engine, isPara, S, vertOf } from "./state";
import { $, errText, fromHex, round1, showPushToggleFor, status, t, toHex } from "./ui";

// ---------------- 編輯中預覽實際結果（原字型） ----------------
// 打字時編輯框用瀏覽器字型（游標、輸入法才正常）；停下來 0.35 秒就請引擎照套用的流程寫一次、畫出改到的範圍再還原，
// 把那張圖蓋在頁面上、編輯框的字變透明（只留游標）：看到的就是套用後的樣子，包括往右推、往下推、段落重排。
export let truePreview: HTMLCanvasElement | null = null;
let previewTimer = 0, previewSeq = 0, previewLs = "", previewErr = false;
/** 停止打字後多久預覽：一般 0.18 秒；上一次預覽算得久（大頁、整段重排）就等久一點，免得打字中一直重算 */
let previewDelay = 180;
export function hidePreview() {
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
export function schedulePreview() {
  hidePreview();
  if (!S.selected || isScan(S.selected) || mode !== "edit") return;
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
  const changed = text !== sel.text || Math.abs(size - round1(sel.size)) > 0.01 || toHex(color) !== toHex(sel.color) || S.bgTouched;
  if (!changed) return null;
  let bbox: Rect = r;
  if (inline && !isPara(sel) && !vertOf(sel)) {
    const scale = displayScale();
    if (inline.classList.contains("wrapping")) {
      const w = inline.offsetWidth / scale;
      try { text = await engine.wrapText(S.pageIndex, sel.id, text, w, { line: S.lineMode, block: blockMode(), size: S.lineMode && !S.sizeTouched ? undefined : size }); } catch { /* 照原文字 */ }
      bbox = [r[0], r[1], Math.ceil((sel.origin[0] + w) * 2) / 2, r[3]];
    } else {
      const right = (parseFloat(inline.style.left) + inline.offsetWidth) / scale + 1;
      if (right > r[2]) bbox = [r[0], r[1], Math.ceil(right * 2) / 2, r[3]];
    }
  }
  const multi = /\n/.test(text) || isPara(sel);
  const base = { text, bg, bgChosen: S.bgTouched, bbox, pushDown: multi && S.pushDown };
  return blockMode() || S.lineMode
    ? { ...base, ...(S.sizeTouched ? { size } : {}), ...(S.colorTouched ? { color } : {}) }
    : { ...base, size, color };
}
async function runPreview() {
  const sel = S.selected;
  if (!sel || S.busy || committing) return;
  const seq = ++previewSeq;
  const req = await previewRequest(sel);
  if (!req || seq !== previewSeq || S.selected !== sel) return;
  const scale = displayScale(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  let p: EditPreview;
  const t0 = performance.now();
  try {
    p = await engine.previewEdit(S.pageIndex, sel.id, req, { line: S.lineMode, block: blockMode() }, scale * dpr);
    previewDelay = performance.now() - t0 > 250 ? 350 : 180;
  } catch (err) {
    // 放不下之類：先標出來（套用時會說明原因）；缺字型等由字型提示處理
    if (seq === previewSeq && S.selected === sel && err instanceof EngineCallError && /^(overflow|overflow-height|push-overflow|push-unsupported)$/.test(err.code)) {
      inlineEl?.classList.add("error");
      // 側邊面板看得到時只寫在面板上，不在頁面下方重複一次
      const errEl = $("#editError");
      if (panelInUse()) { errEl.textContent = errText(err); status(""); } else status(errText(err), "error");
      offerFit(err);
      // 訊息叫使用者關掉「往下推」時，面板上要看得到這個勾選框
      showPushToggleFor(err);
      previewErr = true;
    }
    return;
  }
  if (seq !== previewSeq || S.selected !== sel) return;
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
    if (vertOf(sel)) { /* 直書：字距已照原本的字距設好 */ }
    else if (!isPara(sel) && p.widths.length === 1 && !value.includes("\n")) {
      const ctx = document.createElement("canvas").getContext("2d");
      const cs = getComputedStyle(ta);
      if (ctx && value) {
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const n = [...value].length;
        const ls = (p.widths[0] * scale - ctx.measureText(value).width) / n;
        if (Math.abs(ls) < parseFloat(cs.fontSize) * 0.3) {
          ta.style.letterSpacing = `${ls.toFixed(2)}px`;
          // 編輯框照實際寫出的寬度重新量：瀏覽器字型較寬時原本被斷成兩行，畫出來的其實是一行
          if (ta.classList.contains("wrapping")) autosizeInline();
        }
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
