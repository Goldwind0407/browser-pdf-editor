/**
 * 「✓ 完全一致」的說明是哪一句：原字型、檔案裡另一份同名字型、網站提供的同一套、使用者電腦上的同名字型…
 * 同一種補字要用同一句話：以前打字當下說「使用同名字型」，套用後說「取自本文件裡另一份同名字型」（那一份其實是剛才網站補進去的），
 * 換一份檔又說「網站提供的同一套開源字型」，看起來像三種不同的結果（第十四輪）。
 */
import type { EditPlan } from "../../core/engine";
import { fallbackDisplayName, registeredFrom } from "./fonts";
import { t } from "./ui";

/** 整套同名字型：網站提供的說出名稱；使用者電腦上的、自己選的檔就說「同名字型」。site：網站替代字型的名稱 */
function sameFont(baseFont: string, label: string, site?: string): string {
  if (registeredFrom.get(baseFont) === "catalog") return t.okCatalog(label);
  return site ? t.okCatalog(fallbackDisplayName(site)) : t.okSame;
}

export function exactNote(p: EditPlan, baseFont: string, label: string): string {
  if (p.nearby) return t.okNearby(p.nearby);
  if (p.source === "standard") return t.okStandard;
  if (p.source !== "original") return sameFont(baseFont, label, p.fallbackName);
  if (p.kept) return t.okKept(p.kept.chars, p.kept.name);
  if (!p.fromOtherSubset) return t.okOriginal;
  // 那一份是這次開檔後補字寫進去的：說法和補字的當下一樣
  return p.added !== undefined ? sameFont(baseFont, label, p.added) : t.okOriginalOther;
}
