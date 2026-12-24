/** 編輯器：新增文字方塊 */
import { stripEmoji } from "../../core/emoji";
import type { Span } from "../../core/engine";
import { addObj, layer, mode, opts, renderModePanel, rgb } from "./annot";
import { displayScale } from "./file";
import { ensureFallbackFont, fallbackDisplayName, fallbackDone, fallbackSpec, type FallbackWant, otherHans } from "./fonts";
import { cssFamilies } from "./inline";
import { engine, S } from "./state";
import { a, h, status, t } from "./ui";

// ----- 新增文字方塊 -----

// ----- 加文字的字型：文件裡的字型 -----
export type DocFont = Awaited<ReturnType<typeof engine.docFonts>>[number];

/** 進入加文字模式時讀文件字型；使用者沒選過就預設這一頁最常用的那一套 */
export async function loadDocFonts() {
  try { S.docFontList = await engine.docFonts(); } catch { S.docFontList = []; }
  if (!opts.textFontTouched || !S.docFontList.some(f => f.name === opts.textFont)) {
    opts.textFont = (S.docFontList.find(f => f.pages.includes(S.pageIndex)) ?? S.docFontList[0])?.name ?? "";
  }
  if (mode === "text") renderModePanel();
}
const currentDocFont = () => S.docFontList?.find(f => f.name === opts.textFont) ?? null;
/**
 * 這段文字實際要用哪一套字型。使用者選過就照選的；沒選過（預設）時：
 * 文件裡有整段都寫得出來的字型 → 用它（目前預設的那套優先）；
 * 都缺字 → 缺得最少、而且缺不到一半的那套（缺的字用風格最接近的替代字型）；否則用標準字型。
 */
async function pickTextFont(text: string): Promise<DocFont | null> {
  const cur = currentDocFont();
  if (opts.textFontTouched || !S.docFontList?.length || !text.trim()) return cur;
  const distinct = new Set([...text.replace(/\s/g, "")]).size || 1;
  let best: { f: DocFont; miss: number } | null = null;
  for (const f of [...(cur ? [cur] : []), ...S.docFontList.filter(x => x !== cur)]) {
    const p = await engine.planTextBox(text, false, f.name, S.pageIndex);
    if (p.unsupported) return cur;
    if (p.exact) return f;
    const miss = new Set([...(p.substitute?.missing ?? p.missing ?? "")]).size;
    if (!best || miss < best.miss) best = { f, miss };
  }
  return best && best.miss / distinct <= 0.5 ? best.f : null;
}
/** 缺的字要用什麼樣的替代字型：和文件裡那個字型同風格、同粗細 */
const wantFor = (f: DocFont | null): FallbackWant =>
  f ? { bold: f.bold, kind: f.kind, weight: f.weight } : { bold: opts.textBold };
/**
 * 說明要寫哪個替代字型：同風格的那套還沒下載時，放上去之前會先下載（見 commitText），寫的就是它，
 * 不是現在剛好載好的別套（第十二輪，Muse：說會用黑體補，實際寫的是明體）
 */
const substituteFor = (text: string, want: FallbackWant, loaded?: string): string => {
  const { file, name } = fallbackSpec(text, want);
  return fallbackDone.has(file) && loaded ? loaded : name;
};
let fontNoteTimer = 0;
export function updateTextFontNote() {
  clearTimeout(fontNoteTimer);
  fontNoteTimer = window.setTimeout(async () => {
    const note = document.getElementById("tbFontNote");
    if (!note) return;
    const { text: typed, skipped: emoji } = stripEmoji(S.textBox?.el.value.trim() ?? "");
    const f = typed.trim() ? await pickTextFont(typed) : currentDocFont();
    const text = typed.trim() || f?.sample || "";
    // 表情符號會略過：另起一行（不和「✓ 完全一致」混在同一句）
    const addSkip = () => { if (emoji) note.append(h("span", { class: "plan-skip" }, a.willSkip.replace("{chars}", emoji))); };
    if (!f || !text) { note.textContent = ""; note.className = "plan"; addSkip(); return; }
    const p = await engine.planTextBox(text, false, f.name, S.pageIndex);
    if (p.exact) { note.className = "plan ok"; note.textContent = a.fontExact.replace("{font}", f.label); }
    else if (p.substitute || p.missing) {
      note.className = "plan warn";
      note.textContent = a.fontSubst.replace("{font}", f.label).replace("{missing}", p.substitute?.missing ?? p.missing ?? "")
        .replace("{sub}", fallbackDisplayName(substituteFor(text, wantFor(f), p.substitute?.name)));
    } else { note.textContent = ""; note.className = "plan"; }
    addSkip();
  }, 250);
}
export function styleTextBox() {
  if (!S.textBox) return;
  const s = displayScale(), size = opts.textSize;
  const f = currentDocFont();
  Object.assign(S.textBox.el.style, {
    left: `${S.textBox.x * s}px`, top: `${(S.textBox.y - size * 0.06) * s}px`,
    fontSize: `${size * s}px`, lineHeight: `${size * 1.25 * s}px`, color: opts.textColor,
    fontWeight: f ? (f.bold || (f.weight ?? 400) >= 600 ? "700" : "400") : opts.textBold ? "700" : "400",
    fontStyle: f?.italic ? "italic" : "normal",
    fontFamily: f ? cssFamilies({ realName: f.label, baseFont: f.name, kind: f.kind, text: S.textBox.el.value } as Span) : "Helvetica, Arial, 'Noto Sans', 'Microsoft JhengHei', sans-serif",
  });
  S.textBox.el.style.width = "0px";
  S.textBox.el.style.width = `${Math.max(40, S.textBox.el.scrollWidth + 6)}px`;
  S.textBox.el.style.height = `${S.textBox.el.value.split("\n").length * size * 1.25 * s}px`;
}
export function openTextBox(x: number, y: number) {
  const el = h("textarea", { class: "inline-edit text-new", id: "newText", "aria-label": a.modes.text, spellcheck: "false", wrap: "off" }) as HTMLTextAreaElement;
  S.textBox = { el, x, y };
  layer.append(el);
  styleTextBox();
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", inline: "nearest" }); // 頁面下緣的輸入框不被浮動換頁列擋住
  el.addEventListener("input", () => { styleTextBox(); updateTextFontNote(); });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); el.remove(); S.textBox = null; }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText(); }
  });
}
export let textCommitting: Promise<void> | null = null;
export function commitText(): Promise<void> {
  if (!S.textBox) return Promise.resolve();
  if (textCommitting) return textCommitting;
  const { el, x, y } = S.textBox;
  // 表情符號先拿掉再挑字型：留著的話挑字型會失準，英文介面連旁邊的字也一起被略過（「job 😀 team」→「tea」）
  const typed = el.value.replace(/\s+$/, "");
  const stripped = stripEmoji(typed);
  let text = stripped.text.replace(/\s+$/, "");
  if (!typed.trim()) { el.remove(); S.textBox = null; return Promise.resolve(); }
  if (!text.trim()) { status(a.skippedChars.replace("{chars}", stripped.skipped), "error"); el.classList.add("error"); el.focus(); return Promise.resolve(); }
  textCommitting = (async () => {
    const f = await pickTextFont(text);
    let p = await engine.planTextBox(text, opts.textBold, f?.name, S.pageIndex);
    if (p.unsupported) { status(t.errScript, "error"); el.classList.add("error"); el.focus(); return; }
    // 缺字：依文件字型的風格與粗細下載替代字型（和改字一樣）
    const want = wantFor(f);
    if (p.missing || (p.substitute && !fallbackDone.has(fallbackSpec(text, want).file))) {
      await ensureFallbackFont(text, want);
      p = await engine.planTextBox(text, opts.textBold, f?.name, S.pageIndex);
      for (const alt of otherHans(want, text)) {
        if (!p.missing || !(await ensureFallbackFont(text, alt))) break;
        p = await engine.planTextBox(text, opts.textBold, f?.name, S.pageIndex);
      }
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
        p = await engine.planTextBox(text, opts.textBold, f?.name, S.pageIndex);
      }
    }
    const ok = await addObj({ kind: "text", x, y, text, size: opts.textSize, color: rgb(opts.textColor), bold: f ? false : opts.textBold, ...(f ? { font: f.name } : {}) });
    if (ok) {
      el.remove(); S.textBox = null;
      if (skipped) status(a.skippedChars.replace("{chars}", skipped), "info");
      else if (f && p.substitute) status(a.fontSubst.replace("{font}", f.label).replace("{missing}", p.substitute.missing).replace("{sub}", fallbackDisplayName(p.substitute.name || "Noto Sans")), "info");
    } else { el.classList.add("error"); el.focus(); }
  })().finally(() => { textCommitting = null; });
  return textCommitting;
}
