/**
 * 換語言時帶過去的編輯狀態（存在 sessionStorage，新語言的編輯器讀一次就刪；檔案本身走 handoff.ts）：
 * - dirty：還沒下載的修改：到了新語言，離開前照樣提醒。
 * - history：有可以「上一步」的步驟。檔案（含修改）帶得過去，步驟紀錄帶不過去（新頁面是重新開檔）：
 *   到了新語言要說一聲（第八輪：切換語言後「上一步」紀錄不見，也沒有提示）。
 */
const DIRTY = "sfp-carry-dirty", HISTORY = "sfp-carry-history";

export interface CarryState { dirty: boolean; history: boolean }

/** 換語言前記下來 */
export function rememberCarry(s: CarryState) {
  try {
    sessionStorage.setItem(DIRTY, s.dirty ? "1" : "0");
    sessionStorage.setItem(HISTORY, s.history ? "1" : "0");
  } catch { /* 無痕模式等 */ }
}

/** 到了新語言讀出來（只能讀一次） */
export function takeCarry(): CarryState {
  const out = { dirty: false, history: false };
  try {
    out.dirty = sessionStorage.getItem(DIRTY) === "1";
    out.history = sessionStorage.getItem(HISTORY) === "1";
    sessionStorage.removeItem(DIRTY);
    sessionStorage.removeItem(HISTORY);
  } catch { /* 無痕模式等 */ }
  return out;
}
