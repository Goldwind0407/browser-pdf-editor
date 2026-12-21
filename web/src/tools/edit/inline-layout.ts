/**
 * 頁面上的編輯框打開時，照它的樣子排這段文字（單行文字，不是段落、直書、掃描行）：
 * - 編輯框自動換行了：用引擎依實際字型寬度斷行（編輯框裡的換行只是瀏覽器字型的近似），範圍右緣＝編輯框右緣。
 * - 沒換行但變寬了：範圍右緣延伸到編輯框右緣。
 * 直接在頁面上套用（commitInline）照這樣排；側邊面板的「套用」不照編輯框（照一行、範圍不變，放不下就提供「縮小到 X pt」）。
 * 預覽要和接下來會按的那個套用一樣，見 previewLayout。
 */
import type { Rect, Span } from "../../core/engine";
import { displayScale } from "./file";
import { inlineEl, inlineFor } from "./inline";
import { isScan } from "./scan";
import { blockMode, engine, isPara, S, vertOf } from "./state";

export type InlineLayout = { text: string; bbox: Rect; wrapped: boolean };

/**
 * 預覽照哪一種套用排：最後是在側邊面板操作（打字、改字級）就照側邊的「套用」（不照編輯框，放不下時預覽就先說、給縮小按鈕），
 * 否則照頁面上的編輯框。以前一律照編輯框：简中單行文字在側邊改大字級，預覽換成兩行，按套用卻說放不下（第九輪補測）。
 */
export function previewLayout(sel: Span, text: string, size: number, r: Rect): Promise<InlineLayout> {
  return S.lastInPanel ? Promise.resolve({ text, bbox: r, wrapped: false }) : layoutLikeInline(sel, text, size, r);
}

/**
 * 頁面上的編輯框文字太寬時可不可以自動換行：最後是在側邊面板操作（改字級、打字）時，單行文字不換行，
 * 編輯框照一行往右延伸，和側邊的「套用」（照一行算、放不下給縮小按鈕）一致。
 * 以前編輯框照樣折成兩行，第二行蓋到下一段，看起來像預覽成兩行（第十輪：简中、繁中、日、韓改大字級）。
 * 段落（本來就換行）、使用者拉過寬度（自己要換行）照舊。
 */
export function inlineMayWrap(sel: Span): boolean {
  return !S.lastInPanel || isPara(sel) || S.inlineW !== null;
}

/**
 * 在頁面上的編輯框套用時有沒有東西要套用：文字改了；在編輯框按 Ctrl+Enter（panel）時，在側邊面板改過的字級、文字顏色、底色也算。
 * 以前只看文字：側邊按「縮小到 X pt」再到編輯框按 Ctrl+Enter，文字沒變就直接關掉，改過的字級被丟掉、看起來沒反應（第十輪：韓文）。
 * 點框外、按下載不算側邊的修改：只在側邊改了還沒套用時，下載前照舊先問（report8）。
 */
export function hasPendingEdit(value: string, original: string, panel: boolean): boolean {
  return value !== original || (panel && (S.sizeTouched || S.colorTouched || S.bgTouched));
}

/** 自動換行多出幾行要在套用訊息裡說明（回傳行數；沒多出、或使用者拉過寬度＝自己要換行，回傳 0） */
export function wrappedLines(laid: InlineLayout, typed: string): number {
  const n = laid.text.split("\n").length;
  return laid.wrapped && S.inlineW === null && n > typed.split("\n").length ? n : 0;
}

export async function layoutLikeInline(sel: Span, text: string, size: number, r: Rect): Promise<InlineLayout> {
  const ta = inlineEl && inlineFor === sel ? inlineEl : null;
  if (!ta || isPara(sel) || isScan(sel) || vertOf(sel)) return { text, bbox: r, wrapped: false };
  const scale = displayScale();
  if (ta.classList.contains("wrapping")) {
    const w = ta.offsetWidth / scale;
    try {
      text = await engine.wrapText(S.pageIndex, sel.id, text, w, { line: S.lineMode, block: blockMode(), size: S.lineMode && !S.sizeTouched ? undefined : size });
    } catch { /* 量不到（例如缺字型）：照原文字，由套用流程顯示原因 */ }
    return { text, bbox: [r[0], r[1], Math.ceil((sel.origin[0] + w) * 2) / 2, r[3]], wrapped: true };
  }
  const right = (parseFloat(ta.style.left) + ta.offsetWidth) / scale + 1;
  return { text, bbox: right > r[2] ? [r[0], r[1], Math.ceil(right * 2) / 2, r[3]] : r, wrapped: false };
}
