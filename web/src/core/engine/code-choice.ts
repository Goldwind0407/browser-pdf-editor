/**
 * 同一個字有好幾個字碼時，用哪一個寫。
 * LaTeX（pdfTeX）的字型，ToUnicode 把 2D 和 AD 都對應成「-」，字型裡卻只有 2D 有字形。以前拿到哪個就用哪個，寫成 AD：
 * 文字抽得出來，畫面上卻是空的。改過的段落、往下推時搬動的段落，連字號都不見了（第十四輪，Muse：「連字號消失」）。
 */
import type * as mupdf from "mupdf";

/** /Encoding 的 /Differences：字碼 → 字形名稱（沒有就是空的） */
export function differencesOf(font: mupdf.PDFObject): Map<number, string> {
  const out = new Map<number, string>();
  const diff = font.get("Encoding").get("Differences");
  if (!diff.isArray()) return out;
  let code = 0;
  for (let k = 0; k < diff.length; k++) {
    const v = diff.get(k);
    if (v.isNumber()) code = v.asNumber();
    else if (v.isName()) out.set(code++, v.asName());
  }
  return out;
}

export interface CodeFacts {
  /** 字碼 → 字形名稱 */
  names: Map<number, string>;
  /** 子集裡有的字形名稱；字型沒有寫就是 undefined */
  charSet?: Set<string>;
  /** 字碼 → 字寬 */
  widths?: Map<number, number>;
}

/** 這個字碼畫得出來的把握：0＝確定沒有字形 */
function sure(code: number, ch: string, f: CodeFacts): number {
  if (f.widths && !f.widths.get(code)) return 0;
  const name = f.names.get(code);
  if (name === ".notdef") return 0;
  if (name && f.charSet) return f.charSet.has(name) ? 4 : 0;
  // 不知道子集裡有哪些字形：字碼就是這個字的 ASCII 碼時最可靠，其次是 Differences 有列名稱的
  return code === ch.codePointAt(0) ? 3 : name ? 2 : 1;
}

/** 每個字除了選中的以外還有哪些字碼；簡單字型的字碼統一寫成 1 個位元組 */
export function otherCodes(map: Map<string, string>, codes: Map<string, string[]>, type0: boolean): Map<string, string[]> | undefined {
  const out = new Map<string, string[]>();
  for (const [ch, list] of codes) {
    if (list.length < 2 || !map.has(ch)) continue;
    const rest = list.map(c => (type0 ? c : parseInt(c, 16).toString(16).toUpperCase().padStart(2, "0"))).filter(c => c !== map.get(ch) && (type0 || c.length === 2));
    if (rest.length) out.set(ch, rest);
  }
  return out.size ? out : undefined;
}

/** 簡單字型（字碼 1 個位元組）：有好幾個字碼的字，換成最有把握的那個；一樣有把握就不換。codes：每個字的所有字碼（十六進位，ToUnicode 的順序） */
export function preferDrawnCodes(map: Map<string, string>, codes: Map<string, string[]>, f: CodeFacts): Map<string, string> {
  for (const [ch, list] of codes) {
    if (list.length < 2 || !map.has(ch)) continue;
    let best = map.get(ch)!, top = sure(parseInt(best, 16), ch, f);
    for (const c of list) {
      const n = parseInt(c, 16), s = n > 0xff ? 0 : sure(n, ch, f);
      if (s > top) { best = n.toString(16).toUpperCase().padStart(2, "0"); top = s; }
    }
    map.set(ch, best);
  }
  return map;
}
