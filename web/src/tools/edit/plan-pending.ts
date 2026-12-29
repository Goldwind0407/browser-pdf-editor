/**
 * 字型說明在等字型下載時：超過一下下還沒好，先改成「正在準備字型…」。
 * 以前下載期間一直留著上一次的說明，例如韓文標題加了原字型沒有的字，下載明朝體的 1～2 秒裡還寫著「✓ 完全一致」，
 * 下載完才變成替代字型的警告（第九輪補測）。很快就好的（字型已經在快取裡）不改，免得每打一個字就閃一下。
 * 真的開始下載（下方出現「正在下載字型」）時馬上改，不等那一下下：以前提示條先出現、說明晚 0.3 秒才改，
 * 這段時間兩者同時在畫面上，看起來像下載中還寫著「完全一致」（第十輪）。
 */
import type { Span } from "../../core/engine";
import { t } from "./ui";

export const PENDING_DELAY = 150;
/** 打了還沒查過的字：過這麼久就查（毫秒）。連續打字時只查最後一次 */
export const QUICK_DELAY = 40;

/** 目前這一段，字型說明已經算進去的字 */
let checkedSpan: Span | null = null;
const checked = new Set<string>();
/** 字型檢查做完了：這些字的結果已經寫在說明裡 */
export function planChecked(span: Span, text: string) {
  if (checkedSpan !== span) { checkedSpan = span; checked.clear(); }
  for (const ch of text) checked.add(ch);
}
/** 有沒有說明還沒算進去的字（原文就有的字不算） */
export const hasUnchecked = (span: Span, text: string) =>
  [...text].some(ch => /\S/u.test(ch) && !span.text.includes(ch) && !(checkedSpan === span && checked.has(ch)));

export function showPlanPending() {
  const note = document.getElementById("planNote");
  if (!note) return;
  note.className = "plan";
  note.textContent = t.planPending;
  note.dataset.key = ""; // 下載完一定重畫成真正的說明
}

/** 正在等字型的字型檢查（各自的「還是不是最新的」） */
const waiting = new Set<() => boolean>();

/** 字型真的開始下載（fonts.ts 顯示下載提示的同時呼叫）：有字型檢查在等、而且是最新的，馬上改成「正在準備字型…」 */
export function fontDownloadStarted() {
  for (const current of waiting) if (current()) { showPlanPending(); return; }
}

/** 等 job 完成；開始下載、或超過 PENDING_DELAY 毫秒，而且這次檢查還是最新的（current），字型說明先改成「正在準備字型…」 */
export async function whileFontLoads<T>(job: Promise<T>, current: () => boolean): Promise<T> {
  waiting.add(current);
  const timer = setTimeout(() => { if (current()) showPlanPending(); }, PENDING_DELAY);
  try { return await job; } finally { clearTimeout(timer); waiting.delete(current); }
}
