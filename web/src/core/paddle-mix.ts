/**
 * 韓文和中文／日文一起選（精準模式）：每一框用兩個辨識模型各認一次，合成一行
 * （第八輪：以前這種組合改用 Tesseract，拍照、掃描的韓文幾乎認不出來）。
 * 多語模型（PP-OCRv6）的字典沒有韓文字母，韓文模型的字典沒有漢字和假名：韓文的行，多語模型只認出標點；
 * 中文、日文的行，韓文模型只認出數字。所以：
 * 1. 認出比較多字（字母、數字的個數 × 信心）的那個當主體；
 * 2. 另一個模型認出、主體的字典裡根本沒有的字（韓文夾漢字的行：「大韓民國 서울特別市」），照在圖上的位置插進去。
 *    只插信心夠的字。
 */
export interface RecRead {
  text: string; score: number;
  /** 每個字（以字計）在第幾步、信心；steps：這個模型總共幾步（換算成在圖上的位置） */
  at: number[]; ps: number[]; steps: number;
}

const LETTER = /[\p{L}\p{N}]/u;
/** 插進去的字最低信心（和整行的最低信心一樣；「서울」的「울」是 0.57） */
const MIN_P = 0.5;

const value = (r: RecRead) => [...r.text].filter(c => LETTER.test(c)).length * r.score;

/** a、b：同一框兩個模型的結果；aDict、bDict：兩個模型認得的字 */
export function mergeReads(a: RecRead, aDict: ReadonlySet<string>, b: RecRead, bDict: ReadonlySet<string>): RecRead {
  const [w, l, wDict] = value(b) > value(a) ? [b, a, bDict] : [a, b, aDict];
  const x = (t: number, r: RecRead) => (t + 0.5) / r.steps; // 在圖上的位置（0–1）
  const items = [...w.text].map((ch, k) => ({ ch, x: x(w.at[k] ?? 0, w), p: w.ps[k] ?? w.score }));
  const lc = [...l.text];
  let added = 0;
  lc.forEach((ch, k) => {
    if (!LETTER.test(ch) || wDict.has(ch) || (l.ps[k] ?? 0) < MIN_P) return;
    items.push({ ch, x: x(l.at[k] ?? 0, l), p: l.ps[k] });
    added++;
  });
  if (!added) return w;
  items.sort((p, q) => p.x - q.x);
  return {
    text: items.map(i => i.ch).join(""),
    score: items.reduce((s, i) => s + i.p, 0) / items.length,
    at: items.map(i => Math.max(0, Math.min(w.steps - 1, Math.round(i.x * w.steps - 0.5)))),
    ps: items.map(i => i.p),
    steps: w.steps,
  };
}
