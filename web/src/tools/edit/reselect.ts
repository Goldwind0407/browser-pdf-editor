/**
 * 套用後頁面重新載入，區塊的編號、位置都可能變：用原本的位置和文字找回同一段。純函式。
 */
type Box = readonly [number, number, number, number];
interface Placed { origin: readonly number[]; bbox: readonly number[]; text: string }

const flat = (t: string) => t.replace(/\s+/g, "");
const close = (a: number, b: number) => Math.abs(a - b) < 1;

/**
 * 剛套用的那一段：先找起點沒變的；找不到時（置中、靠右的字改長改短，起點會左右移）找同一條基線、
 * 和原本範圍重疊的那一段，字和剛寫進去的一樣的優先。以前只看起點：改置中的標題，套用後側邊面板就關掉了
 * （第十二、十三輪「面板關閉不一致」）。清空文字（text 是空的）時那一段已經刪掉，不找旁邊的來代替
 */
export function findApplied<T extends Placed>(spans: readonly T[], was: { origin: readonly number[]; bbox: Box | readonly number[] }, text: string): T | undefined {
  const same = spans.find(s => close(s.origin[0], was.origin[0]) && close(s.origin[1], was.origin[1]));
  if (same || !text.trim()) return same;
  const overlap = (s: T) => Math.min(s.bbox[2], was.bbox[2]) - Math.max(s.bbox[0], was.bbox[0]);
  const row = spans.filter(s => close(s.origin[1], was.origin[1]) && s.text.trim() && overlap(s) > 0);
  const want = flat(text);
  return row.find(s => flat(s.text) === want)
    // 段落、自動換行：讀回來的字可能只是開頭那一塊。至少要蓋住原本或新的範圍一半，免得選到隔壁欄
    ?? row.filter(s => overlap(s) > 0.5 * Math.min(s.bbox[2] - s.bbox[0], was.bbox[2] - was.bbox[0])).sort((a, b) => overlap(b) - overlap(a))[0];
}

/**
 * 正在編輯一段、又點了另一段：先套用前一段，下方內容可能往下推，被點的那一段跟著往下移。
 * 起點沒變的優先；不然找文字一樣、左右位置一樣、離原本最近的那一段
 */
export function findMoved<T extends Placed>(spans: readonly T[], was: { origin: readonly number[]; text: string }): T | undefined {
  const twins = spans.filter(s => s.text === was.text && close(s.origin[0], was.origin[0]));
  return twins.sort((a, b) => Math.abs(a.origin[1] - was.origin[1]) - Math.abs(b.origin[1] - was.origin[1]))[0];
}
