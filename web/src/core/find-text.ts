/** 尋找與取代的文字比對（不碰畫面，單元測試直接用） */

/**
 * 比對用的寫法：不分大小寫；拉丁字母不分重音（orcamento 找得到 orçamento、e 找得到 é）。
 * 只折疊拉丁字母：日文的濁音（が＝か＋゛）、韓文（拆開是字母）折疊了會找到不同的字。
 * from／to：折疊後每個 UTF-16 單位來自原文哪一個字（開始、結束位置），找到的位置換回原文用
 */
export function fold(text: string): { s: string; from: number[]; to: number[] } {
  let s = "", pos = 0;
  const from: number[] = [], to: number[] = [];
  for (const ch of text) {
    let f = ch.toLowerCase();
    if (/[\u00c0-\u024f\u1e00-\u1eff]/.test(ch)) f = f.normalize("NFD").replace(/\p{M}/gu, "") || f;
    for (let k = 0; k < f.length; k++) { from.push(pos); to.push(pos + ch.length); }
    s += f; pos += ch.length;
  }
  return { s, from, to };
}
/**
 * 一段文字裡所有找到的位置（不分大小寫、拉丁字母不分重音）。搜尋字沒有空白時，也比對拿掉空白的版本：
 * 字距拉開的標題（Canva 常見）讀出來是「S A L E」，搜「SALE」也要找得到
 */
export function matchesIn(text: string, q: string): [number, string][] {
  const out = new Map<number, string>();
  const nq = fold(q).s;
  if (!nq) return [];
  const H = fold(text);
  for (let k = H.s.indexOf(nq); k >= 0; k = H.s.indexOf(nq, k + nq.length)) {
    const start = H.from[k];
    out.set(start, text.slice(start, H.to[k + nq.length - 1]));
  }
  if (!/\s/u.test(q) && /\S\s+\S/u.test(text)) {
    // 拿掉空白的版本；orig：每個 UTF-16 單位在原文中的位置
    let pos = 0, compact = "";
    const orig: number[] = [];
    for (const ch of text) {
      if (!/\s/u.test(ch)) { for (let u = 0; u < ch.length; u++) orig.push(pos + u); compact += ch; }
      pos += ch.length;
    }
    const C = fold(compact);
    for (let k = C.s.indexOf(nq); k >= 0; k = C.s.indexOf(nq, k + nq.length)) {
      const start = orig[C.from[k]], end = orig[C.to[k + nq.length - 1] - 1] + 1;
      const match = text.slice(start, end);
      if (![...out].some(([s, m]) => start < s + m.length && s < start + match.length)) out.set(start, match);
    }
  }
  return [...out].sort((x, y) => x[0] - y[0]);
}
/**
 * 取代時保留原文的大小寫：取代字全是小寫（使用者沒有特別指定大小寫）時，
 * 原文全大寫（BUDGET）就換成全大寫、開頭大寫（Budget）就把開頭改大寫；其他照打的字
 */
export function keepCase(found: string, to: string): string {
  if (to !== to.toLowerCase() || !/\p{L}/u.test(found)) return to;
  const letters = found.replace(/[^\p{L}]/gu, "");
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return to.toUpperCase();
  const first = letters[0];
  if (first && first !== first.toLowerCase() && first === first.toUpperCase()) {
    const k = to.search(/\p{L}/u);
    return k < 0 ? to : to.slice(0, k) + to[k].toUpperCase() + to.slice(k + 1);
  }
  return to;
}
