/** 編輯器：套用、復原／重做、下載 */
import { EngineCallError } from "../../core/client";
import { stripEmoji } from "../../core/emoji";
import type { LinesLayer } from "../../core/ocr";
import { goWithFiles } from "../../handoff";
import { loadPage } from "./file";
import { closeInline, offerFit, panelInUse, select, settle } from "./inline";
import { okToLeaveUnapplied, readRange, updatePlan } from "./panel";
import { signatureForgotten } from "./sign-check";
import { refreshFind } from "./find";
import { hidePreview } from "./preview";
import { findApplied } from "./reselect";
import { applyScanEdit, isScan, overlapRatio, scanPages } from "./scan";
import { buildThumbs, syncThumb } from "./side";
import { blockMode, engine, isPara, S } from "./state";
import { $, a, app, errText, fromHex, h, locale, showPushToggleFor, status, t, withBusy } from "./ui";

// ---------------- 套用 ----------------
export async function apply(ev: Event): Promise<boolean> {
  ev.preventDefault();
  hidePreview();
  if (!S.selected) return false;
  if (isScan(S.selected)) return applyScanEdit(S.selected);
  const errEl = $("#editError");
  errEl.textContent = "";
  const { text, skipped: emoji } = stripEmoji($<HTMLTextAreaElement>("#eText").value);
  const size = parseFloat($<HTMLInputElement>("#eSize").value);
  const color = fromHex($<HTMLInputElement>("#eColor").value);
  const bg = fromHex($<HTMLInputElement>("#eBg").value);
  const bbox = readRange();
  // 清空＝刪掉這段文字（引擎寫空字串就是只刪不寫）；只有表情符號（寫不成 PDF 文字、會被略過）才算沒有內容
  if (!text.trim() && $<HTMLTextAreaElement>("#eText").value.trim()) { errEl.textContent = t.errEmpty; return false; }
  if (!(size > 0)) { errEl.textContent = t.errSize; return false; }
  if (!color || !bg) { errEl.textContent = t.errColor; return false; }
  if (!bbox) { errEl.textContent = t.errRange; return false; }
  const write = text.trim() ? text : "";
  // 段落：改字後可能多出幾行，一律照「往下推」的設定處理
  const multi = /\n/.test(text) || isPara(S.selected);
  try {
    await withBusy(t.applying, async () => {
      await updatePlan();
      const lreq = { text: write, bg, bgChosen: S.bgTouched, bbox, pushDown: multi && S.pushDown, ...(S.sizeTouched ? { size } : {}), ...(S.colorTouched ? { color } : {}) };
      const used = blockMode()
        ? await engine.applyBlockEdit(S.pageIndex, S.selected!.id, lreq)
        : S.lineMode
        ? await engine.applyLineEdit(S.pageIndex, S.selected!.id, lreq)
        : await engine.applyEdit(S.pageIndex, S.selected!.id, { text: write, size, color, bg, bgChosen: S.bgTouched, bbox, pushDown: multi && S.pushDown });
      const keep = { origin: S.selected!.origin, bbox: S.selected!.bbox };
      S.selected = null;
      await loadPage();
      // 套用後重新選回同一位置的新區塊，方便繼續微調
      const again = findApplied(S.spans, keep, write);
      closeInline();
      if (again) await select(again);
      // 重新選回的這一行已經是寫好的新字，右邊的字型說明會變成「完全一致」；
      // 剛才有字用了替代字型時改說這件事，和下方的提示一致（再改字時會重新說明）
      if (again && !used.exact) { const note = $("#planNote"); note.className = "plan warn"; note.textContent = "ⓘ " + t.appliedFallback; note.dataset.key = ""; }
      const done = used.exact ? t.applied : t.appliedFallback;
      status(S.wrapLines > 1 ? `${done}${/^(zh|ja)/.test(locale) ? "。" : ". "}${t.appliedWrapped(S.wrapLines)}` : done, "ok");
      if (emoji) status(a.skippedChars.replace("{chars}", emoji), "info");
      S.findDirty = true;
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
/** 縮圖畫的是第幾次頁面管理之後的樣子：上一步還原了排序、旋轉（頁數沒變）也要重畫 */
let thumbOps = -1, thumbsFresh = false;
/** 縮圖剛照引擎目前的樣子重畫過（開檔、頁面管理）：下一次 refreshState 不要再重畫（會把正要拖的那一格換掉） */
export function markThumbsFresh() { thumbsFresh = true; }
export async function refreshState() {
  const st = await engine.state();
  S.dirty = st.dirty;
  const opsChanged = !thumbsFresh && thumbOps >= 0 && st.pageOps !== thumbOps;
  thumbOps = st.pageOps;
  // 上一步／下一步可能還原了頁面管理（頁數改變、順序、方向）：重建頁碼選單與縮圖
  if (st.pages !== S.pageCount || opsChanged) {
    S.pageCount = st.pages;
    const sel = $<HTMLSelectElement>("#page");
    sel.innerHTML = "";
    for (let k = 0; k < S.pageCount; k++) sel.append(h("option", { value: String(k) }, `${k + 1} / ${S.pageCount}`));
    if (S.pageIndex >= S.pageCount) { S.pageIndex = S.pageCount - 1; await loadPage(); }
    sel.value = String(S.pageIndex);
    buildThumbs();
    syncThumb();
  }
  thumbsFresh = false;
  $<HTMLButtonElement>("#undo").disabled = !st.canUndo;
  $<HTMLButtonElement>("#redo").disabled = !st.canRedo;
}
export async function undoRedo(which: "undo" | "redo") {
  await settle();
  closeInline(false);
  await withBusy(which === "undo" ? t.undoing : t.redoing, async () => {
    await engine[which]();
    S.findDirty = true;
    S.selected = null;
    // 還原的是刪頁／插頁時，目前頁碼可能超出範圍
    const st = await engine.state();
    if (S.pageIndex >= st.pages) S.pageIndex = st.pages - 1;
    await loadPage();
    status("");
  });
  await refreshFind();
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
export const saveAll = async () => engine.save(await searchLayers());
/** 下載檔名：塗黑工具存成 _redacted、簽署工具存成 _signed，其他用 _edited */
const outFileName = () => S.fileName.replace(/\.pdf$/i, "") + ({ "redact-pdf": "_redacted", "sign-pdf": S.signedOnce ? "_signed" : "_edited" }[app.dataset.tool ?? ""] ?? "_edited") + ".pdf";
export async function download() {
  if (!await okToLeaveUnapplied()) return;
  if (app.dataset.tool === "sign-pdf" && await signatureForgotten() && !confirm(a.noSignatureYet)) return;
  await withBusy(t.generating, async () => {
    const bytes = await saveAll();
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
    const a = h("a", { href: URL.createObjectURL(blob), download: outFileName() }) as HTMLAnchorElement;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    await refreshState();
    status(S.justApplied ? `${t.appliedFirst} ${t.downloaded}` : t.downloaded, "ok");
    S.justApplied = false;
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
      S.dirty = false; // 檔案已帶到下一個工具，離開時不再提醒未存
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
