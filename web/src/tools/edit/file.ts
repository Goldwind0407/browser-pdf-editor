/** 編輯器：開檔、載入頁面 */
import { EngineCallError } from "../../core/client";
import { hanRegionOf } from "../../core/script-hint";
import { whenSlow } from "../../early-view";
import { goWithFiles } from "../../handoff";
import { mode, opts, setMode } from "./annot";
import { refreshState } from "./apply";
import { renderHits, resetFind } from "./find";
import { prefetchFallbackFont } from "./fonts";
import { closeInline, settle, styleInline } from "./inline";
import { renderObjects } from "./objects";
import { showEditor } from "./panel";
import { hidePreview, schedulePreview } from "./preview";
import { autoTurned, hideScanAsk, recognizePage, scanAware, scanPages, scanRunning, showScanAsk, updateScanBox } from "./scan";
import { buildThumbs, renderList, renderOverlay, syncThumb } from "./side";
import { blockMode, engine, S } from "./state";
import { $, app, errText, h, MAX_BYTES, MAX_MB, mb, panelBelow, status, t, tools, withBusy } from "./ui";

// ---------------- 開檔 ----------------
let unsavedDeclined = 0;
/** now＝不等就先切到「開啟中」的畫面（從首頁或別的工具帶檔案過來） */
export async function openFile(file: File, now = false) {
  await settle();
  closeInline(false);
  // 有未下載的修改：先確認新檔案打得開（有密碼、壞掉的檔），打不開就直接說原因，不先問要不要捨棄
  // （以前先問、按了捨棄才說有密碼，修改也沒有因此不見，但多問了一次而且讓人以為已經丟掉了）
  if (S.dirty && file.size <= MAX_BYTES) {
    try { await engine.ready; await engine.check(new Uint8Array(await file.arrayBuffer())); }
    catch (err) { showOpenError(err, file); return; }
  }
  // 有些環境（App 內建瀏覽器、自動化工具）會擋掉確認對話框、直接當成「取消」：
  // 取消後在頁面上說明，一分鐘內再選一次檔案就直接開（使用者已經看過說明）
  if (S.dirty && Date.now() - unsavedDeclined > 60_000 && !confirm(t.unsaved)) {
    unsavedDeclined = Date.now();
    status(t.unsavedKept, "info");
    return;
  }
  unsavedDeclined = 0;
  // 上一份檔案還沒放上去的文字框：丟掉（不能寫進新檔案）
  if (S.textBox) { S.textBox.el.remove(); S.textBox = null; }
  S.docFontList = null; opts.textFont = ""; opts.textFontTouched = false;
  scanPages.clear(); autoTurned.clear(); S.scanAuto = false; S.scanAutoMixed = false; S.scanPending = false; S.scanMixed = false;
  S.scanAsked = false; hideScanAsk();
  if (file.size > MAX_BYTES) { status(t.tooLarge(mb(file.size), MAX_MB), "error"); return; }
  // 開檔途中（編輯器已經顯示、頁面還在載入）使用者自己選了工具：開完不要把它切回「改文字」
  const modeBefore = mode;
  // 第一次開檔開得慢：先切到編輯器的版面（轉圈），不要等開好了整個畫面才跳上來。已經開著一份時版面不會變，不用
  const opened = $("#editor").hidden ? whenSlow(showOpening, now) : () => {};
  try {
    await withBusy(t.opening(file.name), async () => {
      await engine.ready;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await engine.open(bytes);
      const first = await engine.pageSize(0);
      // 中日韓 CID 字型沒有 ToUnicode（排版軟體輸出的書籍、講義常見）：下載 Adobe 標準字集表，才能沿用原字型改字
      if (info.cmaps?.length) await Promise.all(info.cmaps.map(async (n) => {
        try { const r = await fetch(`/cmaps/${n}.json`); if (r.ok) await engine.addOrderingMap(n, await r.json()); } catch { /* 沒有就退回備援字型 */ }
      }));
      S.fileName = file.name;
      S.pageCount = info.pageCount;
      S.pageIndex = 0; S.zoom = 1; S.dirty = false; S.signedOnce = false;
      resetFind();
      $<HTMLInputElement>("#filter").value = ""; // 左側清單的搜尋字是上一份檔案的，留著新檔案會只剩幾項或整個空白
      const sel = $<HTMLSelectElement>("#page");
      sel.innerHTML = "";
      for (let i = 0; i < S.pageCount; i++) sel.append(h("option", { value: String(i) }, `${i + 1} / ${S.pageCount}`));
      opened();
      $("#opening").hidden = true;
      $("#drop").hidden = true;
      $("#editor").hidden = false;
      // 編輯中：收起工具標題區，編輯器佔滿畫面（像文件編輯器）
      document.body.classList.add("editing");
      // 頁面還沒畫好就先照它的大小留位置：手機上右邊的面板排在頁面下面，不會等頁面畫好才被往下推
      S.pageW = first.width; S.pageH = first.height;
      sizePageBox();
      $("#nextBar").hidden = true;
      window.scrollTo({ top: 0 });
      $("#docName").textContent = file.name;
      $("#docName").title = file.name;
      buildThumbs();
      await loadPage();
      // 新檔從第一頁的最上面開始看（頁面在自己的捲動區裡，不會跟著 window 捲回去；以前沿用上一份的位置，開在頁尾）
      $("#canvasWrap").scrollTo({ top: 0, left: 0 });
      // 沒有文字：有掃描圖片才叫人按面板的「辨識」；空白頁（或內容遺失的頁）面板沒有那個按鈕
      const noText = S.scanPending ? t.scanned(panelBelow()) : t.noEditable;
      status(info.hasText ? t.opened(file.name, S.pageCount) : noText, info.hasText ? "ok" : "info");
      // 掃描檔的說明：右邊面板已經有「辨識這一頁的文字」，提示幾秒後收起，不一直蓋住畫面下方
      if (!info.hasText) { const st = $("#status"); setTimeout(() => { if (st.textContent === noText) st.classList.remove("show"); }, 8000); }
      prefetchFallbackFont();
      // 換了檔案：回到「改文字」，不沿用上一份的塗黑、畫筆等工具（避免一點就塗黑新檔案）
      const picked = mode !== modeBefore;
      if (mode !== "edit" && !picked) await setMode("edit");
      // 「簽署 PDF」「塗黑 PDF」頁：開檔後直接進對應的模式
      if (app.dataset.tool === "sign-pdf" && mode === "edit") await setMode("sign");
      if (app.dataset.tool === "redact-pdf" && mode === "edit") await setMode("redact");
    });
  } catch (err) {
    opened();
    hideOpening();
    showOpenError(err, file);
  }
}
/** 「開啟中」的畫面：收起標題和選檔區，留出編輯器的高度 */
function showOpening() {
  $("#drop").hidden = true;
  $("#opening").hidden = false;
  document.body.classList.add("editing");
  window.scrollTo({ top: 0 });
}
/** 開不了：回到選檔的畫面（編輯器已經出現就不動） */
function hideOpening() {
  if ($("#opening").hidden) return;
  $("#opening").hidden = true;
  $("#drop").hidden = false;
  document.body.classList.remove("editing");
}
/** 開不了檔：說原因；壞掉的檔指引到修復、有密碼的檔指引到解除密碼 */
function showOpenError(err: unknown, file: File) {
  status(err instanceof EngineCallError ? errText(err) : t.errOpen(errText(err)), "error");
  // 打不開的 PDF（損壞）：指引到「修復 PDF」
  if (err instanceof EngineCallError && (err.code === "not-pdf" || err.code === "no-pages") && /\.pdf$/i.test(file.name)) {
    statusExtra(h("a", { href: location.pathname.replace(/[^/]+\/?$/, "repair-pdf/"), id: "tryRepair" }, t.tryRepair));
  }
  // 有密碼的 PDF：附「前往解除密碼」，把這個檔帶到解除密碼工具（解除後再回來編輯）
  if (err instanceof EngineCallError && err.code === "encrypted") {
    const b = h("button", { type: "button", class: "btn small status-act", id: "goUnlock" }, tools.goUnlock);
    b.addEventListener("click", () => goWithFiles(location.pathname.replace(/[^/]+\/?$/, "unlock-pdf/"), [file]));
    statusExtra(b);
  }
}
/** 提示後面接的連結或按鈕：放在「×」前面 */
export function statusExtra(node: HTMLElement) {
  const el = $("#status"), x = el.querySelector(".status-close");
  if (x) x.before(" ", node); else el.append(" ", node);
}

// ---------------- 頁面 ----------------
export function displayScale() {
  const wrap = $("#canvasWrap");
  const fit = Math.max(200, wrap.clientWidth - 32) / S.pageW;
  // 「100%」＝符合寬度；寬螢幕上限 2 倍（A4 約 1190 px 寬），免得字大到要一直捲
  return Math.min(fit, 2) * S.zoom;
}

/** 依目前的頁面大小和縮放，設定頁面框的大小 */
function sizePageBox() {
  const scale = displayScale(), box = $("#pageBox");
  box.style.width = `${S.pageW * scale}px`; box.style.height = `${S.pageH * scale}px`;
}

export async function loadPage() {
  hidePreview();
  const size = await engine.pageSize(S.pageIndex);
  S.pageW = size.width; S.pageH = size.height;
  const scale = displayScale();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const img = await engine.render(S.pageIndex, scale * dpr);
  const canvas = $<HTMLCanvasElement>("#canvas");
  canvas.width = img.width; canvas.height = img.height;
  canvas.style.width = `${S.pageW * scale}px`;
  canvas.style.height = `${S.pageH * scale}px`;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  sizePageBox();
  const raw = blockMode() ? await engine.getBlocks(S.pageIndex) : S.lineMode ? await engine.getLines(S.pageIndex) : await engine.getSpans(S.pageIndex);
  S.spans = await scanAware(raw);
  S.pageHan = hanRegionOf(S.spans.map(s => s.text), S.spans.flatMap(s => [s.baseFont, s.realName ?? ""]));
  if (S.selected) S.selected = S.spans.find(s => s.id === S.selected!.id && s.text === S.selected!.text) ?? null;
  $<HTMLSelectElement>("#page").value = String(S.pageIndex);
  $("#zoomLabel").textContent = `${Math.round(S.zoom * 100)}%`;
  renderOverlay();
  renderList();
  renderHits(); // 尋找結果的標示（換頁、縮放後重畫）
  if (!S.selected) { closeInline(false); showEditor(null); }
  else styleInline();
  syncThumb();
  S.objects = await engine.listObjects(S.pageIndex);
  if (S.selectedObj !== null && !S.objects.some(o => o.oid === S.selectedObj)) S.selectedObj = null;
  renderObjects();
  await refreshState();
  updateScanBox();
  // 還有沒套用的修改（改了視窗大小、縮放）：照新的比例重畫預覽。上面把舊的拿掉了，不重畫的話頁面上只剩沒有換行的字，
  // 長的行會一路畫到頁面外面（第十三輪，Duet）；沒有修改就不會畫
  if (S.selected) schedulePreview();
  // 這一頁有圖片裡的字、還沒決定要不要辨識：問一次（先讓使用者看到頁面）
  if (S.scanPending && !S.scanAsked && !(S.scanMixed ? S.scanAutoMixed : S.scanAuto) && mode === "edit") showScanAsk();
  // 辨識過一頁之後，換到其他還沒辨識的掃描頁就自動辨識
  // 自動轉正過、又被使用者復原的頁：不再自動辨識（否則又轉回去）；要辨識就自己按
  if (S.scanPending && (S.scanMixed ? S.scanAutoMixed : S.scanAuto) && !scanRunning && mode === "edit" && !autoTurned.has(S.pageIndex)) void recognizePage();
}

export const reload = (msg: string) => settle().then(() => withBusy(msg, loadPage)).then(() => status(""));
