import type { PdfEditorEngine } from "../engine";

/**
 * 一個詞在這一行裡實際的寬度：一種字型寫的那幾個字一起量，再加起來；有一段量不到就回傳 null。
 * 以前整個詞都用第一個字的字型量：「Une」的 U 是替代字型（存檔後子集裡只有 U）、ne 是原字型，量不到就改用估的，
 * 估得太窄，排滿的行被當成沒排滿，段落下載後重開就分成兩塊（第十三輪，Duet 法文）
 */
export function wordWidth(e: PdfEditorEngine, i: number, chars: { ch: string; span: number }[], size: number): number | null {
  let w = 0;
  for (let k = 0; k < chars.length;) {
    let j = k;
    while (j < chars.length && chars[j].span === chars[k].span) j++;
    const { runs } = e.resolveLine(i, chars[k].span, chars.slice(k, j).map(c => c.ch).join(""), size);
    if (!runs.length) return null;
    w += runs.reduce((a, x) => a + x.width, 0);
    k = j;
  }
  return chars.length ? w : null;
}
