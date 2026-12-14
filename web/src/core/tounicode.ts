/**
 * 字型 ToUnicode 的修正（引擎改字、頁碼、表單共用）。
 * MuPDF 加入完整字型時，依字型的 cmap 反查「字形 → 字」；同一個字形也被相容表意字共用時（思源黑體的「行」也是 U+FA08），
 * 會記成相容字，複製、搜尋出來就不是一般的「行」。
 */
import * as mupdf from "mupdf";

const RADICAL = /^[⺀-⿟豈-﫿]$/;
/**
 * 把 ToUnicode 裡對應到康熙部首／相容表意字的目標換成一般的字（⼈ → 人）。
 * 原文件靠 ActualText 讓複製出來是一般的字；我們改寫的文字沒有 ActualText，不修正的話複製、搜尋會變成部首。
 * 沒有要改的時候回傳 null。
 */
export function normalizeRadicalCMap(txt: string): string | null {
  let changed = false;
  const fix = (hex: string) => {
    if (hex.length !== 4) return hex;
    const ch = String.fromCharCode(parseInt(hex, 16));
    if (!RADICAL.test(ch)) return hex;
    const plain = ch.normalize("NFKC");
    if (plain === ch || [...plain].length !== 1) return hex;
    changed = true;
    return plain.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
  };
  let out = txt.replace(/beginbfchar([\s\S]*?)endbfchar/g, (_all, body: string) =>
    "beginbfchar" + body.replace(/(<[0-9a-fA-F]+>\s*)<([0-9a-fA-F]+)>/g, (_m, src: string, dst: string) => `${src}<${fix(dst)}>`) + "endbfchar");
  out = out.replace(/beginbfrange([\s\S]*?)endbfrange/g, (_all, body: string) =>
    "beginbfrange" + body.replace(/<([0-9a-fA-F]+)>(\s*)<([0-9a-fA-F]+)>(\s*)(?:\[([^\]]*)\]|<([0-9a-fA-F]+)>)/g,
      (m, lo: string, s1: string, hi: string, s2: string, list: string | undefined, d: string | undefined) => {
        // 陣列形式：每一個目標各自換
        if (list !== undefined) return `<${lo}>${s1}<${hi}>${s2}[${list.replace(/<([0-9a-fA-F]+)>/g, (_x, v: string) => `<${fix(v)}>`)}]`;
        // 連續範圍只換單一字碼的（lo = hi），多個字碼的範圍換了會讓後面的字全部位移
        return parseInt(lo, 16) === parseInt(hi, 16) ? `<${lo}>${s1}<${hi}>${s2}<${fix(d!)}>` : m;
      }) + "endbfrange");
  return changed ? out : null;
}

/** 把字型物件的 ToUnicode 裡的康熙部首、相容表意字換成一般的字（沒有要改就不動） */
export function fixFontToUnicode(doc: mupdf.PDFDocument, fontRef: mupdf.PDFObject): void {
  const fo = fontRef.resolve();
  const tu = fo.get("ToUnicode");
  if (!tu.isStream()) return;
  const b = tu.readStream();
  let txt: string;
  try { txt = b.asString(); } finally { b.destroy(); }
  const fixed = normalizeRadicalCMap(txt);
  if (fixed) fo.put("ToUnicode", doc.addStream(fixed, {}));
}
