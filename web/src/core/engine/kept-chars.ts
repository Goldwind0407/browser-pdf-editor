/**
 * 介面的「其中『…』是之前用 X 補上的，維持不變」：哪幾個字是之前用網站的替代字型補的。
 * 只算替代字型寫的字。這次新打的字也可能用另一個字型檔寫（原字型的完整版），但那和主要字型是同一套，
 * 不是「之前補的」（第十一、十二輪：简中、繁中、日文打字當下就說「之前用 NotoSansCJKsc 補上的」）。
 *
 * 段落要看整段沒改到的字：重排只算從改到的那一行開始，補過的字在上面幾行時，說明會變成「完全一致」，
 * 頁面上卻看得到替代字型（第十三輪，Duet：西文第 4、5 次加長）。
 */
import { fontKey } from "../fontname";
import type { EditPlan } from "./types";

/**
 * 同一套字形的鍵：思源黑體／宋體在不同軟體裡的名稱不同
 * （NotoSansCJKsc、NotoSansSC、Noto Sans CJK SC、Source Han Sans SC 都是同一套）
 */
export function faceKey(name: string): string {
  return fontKey(name)
    .replace(/^sourcehan(sans|serif)/, "noto$1")
    .replace(/^(noto(?:sans|serif))cjk(?=sc|tc|jp|kr|hk)/, "$1")
    .replace(/^(noto(?:sans|serif))cn/, "$1sc").replace(/^(noto(?:sans|serif))tw/, "$1tc");
}

/** main：整行的主要字型；segs：每一段（plans 同順序）的文字 */
export function keptChars(main: EditPlan, plans: EditPlan[], segs?: string[]): { kept?: { chars: string; name: string } } {
  if (!segs || main.source === "registered" || main.ours || !main.font) return {};
  const face = faceKey(main.font.baseFont);
  // ours：這一段的字型是網站的替代字型（之前寫進去的）
  const patched = (p: EditPlan) => p.exact && !!p.ours && !!p.font && faceKey(p.font.baseFont) !== face;
  const f = plans.find(patched)?.font;
  if (!f) return {};
  const chars = [...new Set(plans.flatMap((p, j) => (patched(p) && p.font?.baseFont === f.baseFont ? [...(segs[j] ?? "")] : [])))].filter(ch => /\S/u.test(ch)).join("");
  const name = (f.realName ?? f.baseFont).replace(/^[A-Z]{6}\+/, "").replace(/-Regular$/, "");
  return chars ? { kept: { chars, name } } : {};
}

/** 段落裡的一個字：字、屬於哪個字型（ours：網站的替代字型） */
export interface BlockChar { ch: string; font: { baseFont: string; realName?: string }; ours: boolean }
/** 整段沒改到的字（新舊文字前後相同的部分）裡，哪些是替代字型寫的；plan 是這次修改的結果 */
export function keptInBlock(plan: EditPlan, chars: BlockChar[], text: string): EditPlan {
  if (!plan.exact || plan.source !== "original") return plan;
  const now = [...text];
  let p = 0, s = 0;
  while (p < chars.length && p < now.length && chars[p].ch === now[p]) p++;
  while (s < chars.length - p && s < now.length - p && chars[chars.length - 1 - s].ch === now[now.length - 1 - s]) s++;
  const kept = [...chars.slice(0, p), ...chars.slice(chars.length - s)];
  const { kept: all } = keptChars(plan, kept.map(c => ({ source: "original", exact: true, missing: [], font: c.font, ...(c.ours ? { ours: true as const } : {}) })), kept.map(c => c.ch));
  return all ? { ...plan, kept: { ...all, chars: [...new Set(all.chars + (plan.kept?.name === all.name ? plan.kept.chars : ""))].join("") } } : plan;
}
