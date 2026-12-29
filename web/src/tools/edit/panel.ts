/** 編輯器：右側編輯面板（字級、顏色、範圍、字型說明、往下推） */
import { stripEmoji } from "../../core/emoji";
import type { Rect, RGB, Span } from "../../core/engine";
import { mode } from "./annot";
import { ensureFallbackFont, fallbackDisplayName, fallbackDone, fallbackSpec, type FallbackWant, loadCatalogFont, localFontTried, offerFontOptions, otherHans, regionOfFont, registeredFrom } from "./fonts";
import { commitInline, committing, inlineEl, inlineOriginal, settle } from "./inline";
import { schedulePreview, truePreview } from "./preview";
import { isScan, updateScanBox, updateScanPlan } from "./scan";
import { renderList, renderOverlay } from "./side";
import { blockMode, engine, isPara, S } from "./state";
import { $, a, h, LINE_HEIGHT, round1, t, toHex } from "./ui";
import { exactNote } from "./exact-note";
import { hasUnchecked, planChecked, QUICK_DELAY, whileFontLoads } from "./plan-pending";

export function setColor(id: string, c: RGB) {
  $<HTMLInputElement>(`#${id}`).value = toHex(c);
  $<HTMLInputElement>(`#${id}Pick`).value = toHex(c);
}

export function showEditor(s: Span | null) {
  $("#editForm").hidden = !s;
  $("#editHint").hidden = !!s || mode !== "edit";
  // 空白頁（例如剛插入的）：沒有虛線框可以點，改說要用「加文字」
  $("#editHint").textContent = S.spans.some(sp => sp.text.trim()) ? t.editHint : t.noTextHint;
  $("#editError").textContent = "";
  if (!s) { renderOverlay(); renderList(); updateScanBox(); return; }
  $<HTMLTextAreaElement>("#eText").value = S.panelOriginal = s.text;
  $<HTMLInputElement>("#eSize").value = String(round1(s.size));
  setColor("eColor", s.color);
  setRange(s.bbox);
  clearPushNote();
  $("#pushWrap").hidden = true;
  S.pushOffered = false;
  S.sizeTouched = S.colorTouched = S.bgTouched = false;
  // 掃描行：沒有背景色、範圍可調（擦的是原字的像素），改成選字型風格
  const scan = isScan(s);
  $("#scanStyleWrap").hidden = !scan;
  $("#bgWrap").hidden = scan;
  $("#rangeBox").hidden = scan;
  S.scanStyle = "";
  $<HTMLSelectElement>("#scanStyle").value = "";
  document.getElementById("scanLocalBox")?.remove();
  updateScanBox();
}
const rangeIds = ["eX0", "eY0", "eX1", "eY1"];
export function setRange(r: Rect) { rangeIds.forEach((id, k) => ($<HTMLInputElement>(`#${id}`).value = String(round1(r[k])))); }
export function readRange(): Rect | null {
  const v = rangeIds.map(id => parseFloat($<HTMLInputElement>(`#${id}`).value));
  if (v.some(Number.isNaN) || v[2] <= v[0] || v[3] <= v[1]) return null;
  return v as Rect;
}

export let planSeq = 0;
let planTimer = 0;
/**
 * 打字後更新字型說明：停一下才查。打了還沒查過的字就馬上查，這時留著的「✓ 完全一致」不包含那個字；
 * 電腦慢、等太久時先改成「正在準備字型…」（第十四輪）。輸入法還在組字（composing）時照舊等停下來：注音、拼音不是最後的字
 */
export function planSoon(composing = false) {
  clearTimeout(planTimer);
  const quick = !composing && !!S.selected && hasUnchecked(S.selected, $<HTMLTextAreaElement>("#eText").value);
  planTimer = window.setTimeout(() => {
    const job = updatePlan(), seq = planSeq;
    if (quick) void whileFontLoads(job, () => seq === planSeq && !!S.selected);
  }, quick ? QUICK_DELAY : 250);
}
export async function updatePlan() {
  if (!S.selected) return;
  const seq = ++planSeq;
  // 表情符號寫不成 PDF 文字：套用時會略過，字型說明只看其他字（以前整段說「找不到字型」）
  const { text, skipped: emoji } = stripEmoji($<HTMLTextAreaElement>("#eText").value);
  if (isScan(S.selected)) { await updateScanPlan(S.selected, text, seq); return; }
  const plan = (txt: string) => (blockMode() ? engine.planBlockEdit(S.pageIndex, S.selected!.id, txt) : S.lineMode ? engine.planLineEdit(S.pageIndex, S.selected!.id, txt) : engine.planEdit(S.pageIndex, S.selected!.id, txt));
  const bold = S.selected.bold;
  let p = await plan(text);
  let loaded = false;
  // 等字型下載時字型說明先改成「正在準備字型…」（見 plan-pending.ts）
  const current = () => seq === planSeq && !!S.selected;
  // 字型提示用「結果最不一致的那一段」原本的字型（整行編輯時可能不是第一段）
  const baseFont = p.font?.baseFont ?? S.selected.baseFont;
  // 比對本機字型、開源字型時用真實名稱（BaseFont 可能只是 CIDFont+F2 這種代號）
  const label = p.font?.realName ?? (p.font ? p.font.baseFont : S.selected.realName ?? baseFont);
  if (!p.exact && registeredFrom.get(baseFont) !== "catalog" && (await whileFontLoads(loadCatalogFont(baseFont, label), current))) {
    // 原文用的是網站有提供的開源字型 → 自動下載同一套來補字
    p = await plan(text);
    loaded = true;
  }
  // 原字型缺字 → 依原字型的風格與粗細挑替代字型；已經在用的備援字型風格不合（例如原文是明體、卻用了先載好的黑體），也改下載對的那套
  const want: FallbackWant = { bold, kind: p.font?.kind ?? S.selected.kind, weight: p.font?.weight ?? S.selected.weight };
  // 漢字用哪一區的字形：和引擎補字的規則相同（文字有假名、韓文就是日文、韓文；原字型名稱看得出繁中或簡中就跟這一行，
  // 但那套字型在這一頁也寫假名、韓文時名稱不算；都沒有就看整頁）。下載的字型和實際補上的才會是同一套
  const region = await engine.hanRegionFor(text, S.pageIndex, [p.font?.baseFont ?? S.selected?.baseFont ?? "", p.font?.realName ?? S.selected?.realName ?? ""]);
  if (region) want.region = region;
  const needBetter = p.source === "fallback" && !fallbackDone.has(fallbackSpec(text, want).file);
  if (((!p.source && p.needFontFor) || needBetter) && (await whileFontLoads(ensureFallbackFont(text, want), current))) {
    // 原字型缺字 → 依文字的書寫系統下載對應的備援字型（第一次較久）
    p = await plan(text);
    loaded = true;
  }
  // 依文件挑的字型沒有這些漢字（例如簡體文件用了繁中字型名稱，或同一頁有韓文而挑了韓文字型）：改用別套再試
  for (const alt of otherHans(want, text)) {
    if (p.source || !p.needFontFor || !(await whileFontLoads(ensureFallbackFont(text, alt), current))) break;
    p = await plan(text);
    loaded = true;
  }
  if (seq !== planSeq || !S.selected) return;
  planChecked(S.selected, text);
  // 剛下載好字型：預覽可能剛才因為缺字型做不出來，現在重做（不然要再打一個字才會出現）
  if (loaded && !truePreview) schedulePreview();
  // 「會不會往下推」也重算：字型還沒到時寬度是估的，多幾行可能估錯
  if (loaded) fitLines();
  const note = $("#planNote");
  if (!text.trim()) {
    // 清空：套用後會刪掉這段文字（先說，免得以為按套用沒反應或會報錯）
    const del = !$<HTMLTextAreaElement>("#eText").value.trim();
    note.className = del ? "plan info" : "plan"; note.textContent = del ? t.willDelete : ""; note.dataset.key = "";
    return;
  }
  const missing = p.missing.join("");
  let cls: string, msg: string;
  if (p.unsupported) {
    cls = "plan error"; msg = "✕ " + t.errScript;
  } else if (p.exact) {
    cls = "plan ok";
    msg = exactNote(p, baseFont, label);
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
  if (S.selected.symbol && p.exact && !p.nearby) msg = "ⓘ " + t.symbolBox;
  // 表情符號會略過：另起一行、用警告色，不和「✓ 完全一致」混在同一句（字型本身沒問題）
  const skipLine = emoji ? a.willSkip.replace("{chars}", emoji) : "";
  // 半形標點、英數字原字型沒有，但有全形的（中文字型的子集常見，例如原文是「！」、使用者打了「!」）→ 提議改用全形
  let fw: { text: string; chars: string } | null = null;
  const halves = p.missing.filter(ch => /^[\x21-\x7e]$/.test(ch));
  if (!p.exact && halves.length) {
    const full = (ch: string) => String.fromCodePoint(ch.codePointAt(0)! + 0xfee0);
    const q = await plan([...text].map(ch => (halves.includes(ch) ? full(ch) : ch)).join(""));
    if (seq !== planSeq || !S.selected) return;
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
  if (!p.exact) offerFontOptions(note, baseFont, label, want.kind, /[㐀-鿿]/.test(text), regionOfFont(p.fallbackName) ?? want.region ?? null);
}

/**
 * 往下推會怎樣：推多少，或「下方有空位，不會移動」。段落多了行卻不用推時也要說，
 * 不然看起來像勾了往下推卻沒作用（第十一輪補充報告，Muse）；沒有多行就不說
 */
export const pushNote = (p: { added: number; by: number }) => (p.by > 0 ? t.pushInfo(round1(p.by)) : p.added > 0 ? t.pushNone : "");

/** 多行時把範圍的「下」自動延伸到放得下所有行（只延伸、不縮小），再檢查會不會蓋到其他文字 */
let pushSeq = 0;
/** 清掉「下方內容會往下移」，還在算的結果也作廢：按 Esc 放棄後，晚到的結果會把說明又寫回去（第十二輪） */
function clearPushNote() { pushSeq++; $("#overlapNote").textContent = ""; }
export function fitLines() {
  if (!S.selected) return;
  pushSeq++; // 重新算：前一次還在算的結果作廢
  if (isScan(S.selected)) { $("#pushWrap").hidden = true; $("#overlapNote").textContent = ""; return; }
  const para = isPara(S.selected);
  // 段落重排後行數由引擎決定：一律當成可能多行
  const lines = para ? 2 : $<HTMLTextAreaElement>("#eText").value.split(/\r?\n/).length;
  const size = parseFloat($<HTMLInputElement>("#eSize").value) || S.selected.size;
  const r = readRange();
  // 訊息提過這個選項（頁面上直接改、自動換行成多行）：面板的文字只有一行也留著，不然使用者找不到
  $("#pushWrap").hidden = lines < 2 && !S.pushOffered;
  if (para && !S.pushDown) { $("#overlapNote").textContent = ""; return; }
  if (lines > 1 && S.pushDown) {
    // 往下推：新行放進騰出來的空間，範圍不延伸（延伸會把下一行刪掉）
    if (r && r[3] > S.selected.bbox[3]) $<HTMLInputElement>("#eY1").value = String(round1(S.selected.bbox[3]));
    $("#overlapNote").className = "plan info";
    $("#overlapNote").textContent = para ? "" : t.pushInfo(round1((lines - 1) * size * LINE_HEIGHT));
    // 下方有空位就不推：問引擎實際要推多少
    const sel = S.selected, text = $<HTMLTextAreaElement>("#eText").value, seq = pushSeq;
    engine.pushPreview(S.pageIndex, sel.id, text, { line: S.lineMode, block: blockMode(), size: S.lineMode && !S.sizeTouched ? undefined : size, ...(r ? { bbox: r } : {}) })
      .then(p => { if (seq === pushSeq && S.selected === sel) $("#overlapNote").textContent = pushNote(p); })
      .catch(() => { /* 字型還沒準備好等：維持預估 */ });
    return;
  }
  $("#overlapNote").className = "plan warn";
  if (r && lines > 1 && S.selected.dir[0] > 0.99) {
    const need = S.selected.origin[1] + (lines - 1) * size * LINE_HEIGHT + size * 0.25;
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
export function checkOverlap() {
  const note = $("#overlapNote");
  const r = readRange();
  if (!S.selected || !r) { note.textContent = ""; return; }
  const sel = S.selected;
  if (Math.abs(sel.dir[1]) > 0.01 || sel.dir[0] < 0) { note.textContent = ""; return; }
  const nLines = $<HTMLTextAreaElement>("#eText").value.split("\n").length;
  const size = Number($<HTMLInputElement>("#eSize").value) || sel.size;
  const firstBase = sel.origin[1], lastBase = sel.origin[1] + (nLines - 1) * size * LINE_HEIGHT;
  const hit = S.spans.filter(s => s.id !== sel.id &&
    Math.min(r[2], s.bbox[2]) - Math.max(r[0], s.bbox[0]) > 1 && Math.min(r[3], s.bbox[3]) - Math.max(r[1], s.bbox[1]) > 1 &&
    s.origin[1] >= firstBase - 0.5 && s.origin[1] <= lastBase + size * 0.5);
  const names = hit.map(s => s.text.trim()).join("、");
  note.textContent = hit.length ? t.overlapWarn(names.length > 30 ? names.slice(0, 30) + "…" : names) : "";
}
export const pushToggle = $<HTMLInputElement>("#pushDown");
export const lineToggle = $<HTMLInputElement>("#lineMode");
export const paraToggle = $<HTMLInputElement>("#paraMode");
/** 側邊面板改了還沒按套用 */
/** 選取文字後偵測到的底色（放棄修改時還原用） */
let detectedBg: RGB | null = null;
/** 偵測要一點時間：使用者已經先選了底色就不蓋掉 */
export function setDetectedBg(c: RGB) { detectedBg = c; if (!S.bgTouched) setColor("eBg", c); }
/** 又點了同一段、而側邊有還沒套用的修改：留著，不要重設（以前剛打的字級默默變回原本的，第十一輪） */
export const keepsPanelChanges = (s: Span) => !!S.selected && S.selected.id === s.id && S.selected.text === s.text && sidePanelChanged();
/** 放棄側邊還沒套用的修改（按 Esc）：文字、字級、顏色、範圍都回到原本的樣子 */
export function discardPanelChanges() {
  const s = S.selected;
  if (!s || isScan(s) || !sidePanelChanged()) return;
  showEditor(s);
  if (detectedBg) setColor("eBg", detectedBg);
}
function sidePanelChanged() {
  return !!S.selected && !isScan(S.selected) && ($<HTMLTextAreaElement>("#eText").value !== S.selected.text || S.sizeTouched || S.colorTouched || S.bgTouched);
}
/**
 * 下載、帶到下一個工具之前：還有沒套用的修改（側邊面板、或頁面上套用不了的編輯框）就先問，
 * 不然下載的檔案裡沒有這個修改，使用者卻以為改好了。回傳 true＝照常繼續
 */

export async function okToLeaveUnapplied(): Promise<boolean> {
  // 頁面上的編輯框：按下載、接著處理時（點框外）就會套用。套用成功就說一聲，使用者知道下載的檔案裡有這個修改
  const wasInline = !!committing || (!!inlineEl && inlineEl.value !== inlineOriginal);
  if (inlineEl && !committing) await commitInline();
  await settle();
  S.justApplied = wasInline && !inlineEl;
  return !(inlineEl || sidePanelChanged()) || confirm(t.unappliedLeave);
}
/** 還有沒套用的修改（側邊面板改了、頁面上的編輯框改了）或已套用但沒下載：離開前要問 */
export const hasPendingWork = () => S.dirty || sidePanelChanged() || (!!inlineEl && inlineEl.value !== inlineOriginal);
/**
 * 換「整行編輯」「整段自動重排」會重新載入、取消選取。頁面上的編輯框開著時，點核取方塊就像點別的地方，
 * 修改已經在套用：先等它做完。套用不了（例如放不下）、或只在側邊面板改了還沒套用時，先問要不要捨棄
 */
export async function keepUnapplied(toggle: HTMLInputElement): Promise<boolean> {
  await settle();
  if (!sidePanelChanged() || confirm(t.discardUnapplied)) return false;
  toggle.checked = !toggle.checked;
  // 剛才套用不了的那次，已經把自動換行寫進側邊的文字框：還原成使用者打的
  const box = $<HTMLTextAreaElement>("#eText");
  if (inlineEl && box.value !== inlineEl.value) { box.value = inlineEl.value; fitLines(); }
  return true;
}
