/**
 * 字型說明在等字型下載時：超過一下下還沒好，先改成「正在準備字型…」。
 * 以前下載期間一直留著上一次的說明，例如韓文標題加了原字型沒有的字，下載明朝體的 1～2 秒裡還寫著「✓ 完全一致」，
 * 下載完才變成替代字型的警告（第九輪補測）。很快就好的（字型已經在快取裡）不改，免得每打一個字就閃一下。
 */
import { t } from "./ui";

export const PENDING_DELAY = 150;

export function showPlanPending() {
  const note = document.getElementById("planNote");
  if (!note) return;
  note.className = "plan";
  note.textContent = t.planPending;
  note.dataset.key = ""; // 下載完一定重畫成真正的說明
}

/** 等 job 完成；超過 PENDING_DELAY 毫秒、而且這次檢查還是最新的（current），字型說明先改成「正在準備字型…」 */
export async function whileFontLoads<T>(job: Promise<T>, current: () => boolean): Promise<T> {
  const timer = setTimeout(() => { if (current()) showPlanPending(); }, PENDING_DELAY);
  try { return await job; } finally { clearTimeout(timer); }
}
