/** 文字判斷（中日韓、標點、清單）、ToUnicode／WinAnsi 對照、連字、字型規劃合併 */
import { type EditPlan, EngineError, type Run } from "./types";

export const stripSubset = (name: string) =>
  name.length > 7 && name[6] === "+" && /^[A-Z]{6}$/.test(name.slice(0, 6)) ? name.slice(7) : name;

export const isCJK = (ch: string) => /[぀-ヿ㐀-䶿一-鿿가-힣＀-￯　-〿]/.test(ch);
/** 不放行首的標點（中日韓：前一個字一起帶到下一行） */
export const NO_START = /^[，。、；：！？）」』》〉】〕…‧·,.;:!?)\]}%]$/;
/** 不放行尾的開括號 */
export const NO_END = /^[（「『《〈【〔(\[{]$/;
/** 項目符號、編號開頭的行：是新的一項，不和上一行合成一段 */
export const LIST_START = /^\s*(?:[•●○◦▪■□◆◇◎※・►▶✓✔☐☑]|[-–—*+]\s|\(?\d{1,3}[.)、．](?!\d)|\(?[a-zA-Z][.)]\s|[①-⑳⑴-⒇]|[一二三四五六七八九十]+[、．.]|[（(][一二三四五六七八九十\d]{1,3}[）)]|第[一二三四五六七八九十\d]+[條章節項款])/;

export const isLatin1 = (text: string) => [...text].every(ch => { const c = ch.codePointAt(0)!; return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff); });

/** WinAnsi（cp1252）編碼表：文字 → 字碼 hex（大寫） */
export let winAnsiCache: Map<string, string> | null = null;
export function winAnsiMap(): Map<string, string> {
  if (winAnsiCache) return new Map(winAnsiCache);
  const m = new Map<string, string>();
  const dec = new TextDecoder("windows-1252");
  for (let b = 0x20; b <= 0xff; b++) {
    if (b === 0x7f || b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d) continue;
    const ch = dec.decode(new Uint8Array([b]));
    if (!m.has(ch)) m.set(ch, b.toString(16).toUpperCase().padStart(2, "0"));
  }
  winAnsiCache = m;
  return new Map(m);
}

/** 解析 ToUnicode CMap：文字 → 字碼 hex（大寫） */
/** 拉丁連字：抽出來的文字 → Unicode 連字字元（長的在前，比對時先試） */
export const LIGATURES: Record<string, string> = { ffi: "\uFB03", ffl: "\uFB04", ff: "\uFB00", fi: "\uFB01", fl: "\uFB02" };
/**
 * 原字型缺單獨的字（例如子集裡只有 ff 連字、沒有 f）時，把這幾個字換成連字字元；
 * 寫出去的是連字字形，ToUnicode 仍對應回原本的字，抽出來的文字不變。有單獨的字就不換。
 */
export function useLigatures(chars: string[], has: (ch: string) => boolean): string[] {
  if (!chars.includes("f")) return chars;
  const out: string[] = [];
  for (let k = 0; k < chars.length;) {
    let hit = "";
    if (chars[k] === "f") for (const seq of Object.keys(LIGATURES)) {
      const part = chars.slice(k, k + seq.length);
      if (part.join("") !== seq || part.every(has) || !has(LIGATURES[seq])) continue;
      hit = seq; break;
    }
    if (hit) { out.push(LIGATURES[hit]); k += hit.length; } else out.push(chars[k++]);
  }
  return out;
}
export function parseToUnicode(txt: string): Map<string, string> {
  const map = new Map<string, string>();
  const uni = (h: string) => {
    const units = h.match(/.{4}/g)?.map(x => parseInt(x, 16)) ?? [];
    return String.fromCharCode(...units);
  };
  const put = (text: string, code: string) => { if ([...text].length === 1 && !map.has(text)) map.set(text, code.toUpperCase()); };
  for (const [, body] of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) put(uni(dst), src);
  for (const [, raw] of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    // 陣列形式 <lo> <hi> [<u1> <u2> …]（Word 常用）先處理，再從內容移除：
    // 否則陣列裡連續三個 <…> 會被誤認成「連續範圍」，產生上萬筆錯誤對應
    const arrayRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]*)\]/g;
    for (const [, a, b, list] of raw.matchAll(arrayRe)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16);
      const dsts = [...list.matchAll(/<([0-9a-fA-F]+)>/g)].map(m => m[1]);
      for (let k = 0; k <= hi - lo && k < dsts.length; k++) put(uni(dsts[k]), (lo + k).toString(16).padStart(a.length, "0"));
    }
    const body = raw.replace(arrayRe, " ");
    for (const [, a, b, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16), d = parseInt(dst, 16);
      for (let k = 0; k <= hi - lo && k < 65536; k++) put(String.fromCodePoint(d + k), (lo + k).toString(16).padStart(a.length, "0"));
    }
  }
  // 連字（Word 匯出的英文常用）：ToUnicode 把一個字形對應成「ff」「fi」…，子集裡可能根本沒有單獨的 f。
  // 用對應的 Unicode 連字字元（ﬀ ﬁ ﬂ ﬃ ﬄ）當索引，寫字時才找得到（見 useLigatures）
  const ligOf = new Map(Object.entries(LIGATURES));
  for (const [, body] of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) { const lig = ligOf.get(uni(dst)); if (lig) put(lig, src); }
  // Word 匯出的日文／中文 PDF 常把 人 力 自 這類字對應成康熙部首（⼈ U+2F08）或相容表意字；
  // 抽出來的文字是一般的字，所以也用一般的字當索引，否則會誤判原字型缺字
  for (const [text, code] of [...map]) {
    if (!/[⺀-⿟豈-﫿]/.test(text)) continue;
    const plain = text.normalize("NFKC");
    if (plain !== text && [...plain].length === 1) put(plain, code);
  }
  // Word 的項目符號（Symbol 字型）對應到私用區 U+F0B7：文字清單和編輯框顯示成「•」，打「•」也找得到原本的字形
  for (const [text, code] of [...map]) if (text === PUA_BULLET && !map.has("•")) put("•", code);
  return map;
}

/** Symbol 字型的項目符號對應到私用區 U+F0B7，畫面上顯示成方框，使用者會當成亂碼刪掉 */
export const PUA_BULLET = String.fromCharCode(0xf0b7);
/** 抽出來的字給使用者看的樣子：私用區的項目符號 → • */
export function shownChar(c: string): string {
  return c === PUA_BULLET ? "•" : c;
}

/** 拉丁文字旁邊的引號、撇號（中日韓字型裡是全形，一個字寬）：要收緊成筆畫的寬度 */
export const TIGHT_QUOTE = /^[‘’“”′″]$/;
export const LATIN_NEAR = /[A-Za-z0-9À-ɏ]/;

/**
 * 需要複雜排版（字形依前後文變形、重排或疊加）的文字：希伯來文、阿拉伯文、敘利亞文、印度系文字、
 * 泰文、寮文、藏文、緬甸文、高棉文、阿拉伯文表現形式。沒有排版引擎時改字會畫錯，所以明確拒絕。
 */
export const COMPLEX_SCRIPT = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u0f00-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufefc]/;
export const unsupportedPlan = (): EditPlan => ({ source: null, exact: false, missing: [], unsupported: "script" });
export const scriptError = () => new EngineError("unsupported-script", "這種文字需要複雜排版，目前不支援修改");
/** 新文字有複雜排版文字、而且和原文不同時才拒絕（原樣不改沒有風險） */
export const needsShaping = (text: string, original: string) => COMPLEX_SCRIPT.test(text) && text !== original;

/** 不佔寬度的格式字元（零寬空白、零寬連接符、BOM；軟連字號常畫成行尾的連字號，不算）：原字型通常沒有，直接略過不算缺字 */
export const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/;

/** 一段文字的顯示指令 */
export const showOp = (r: Run) => (r.tj ? `[${r.tj}] TJ` : `<${r.hex}> Tj`);
/**
 * 一段文字由好幾段（各自的字型邏輯）組成時，合成一個給介面看的結果：以最不一致的那段為主；
 * 一樣一致時以字最多的那段為主（weights：每段的字母、數字數），否則一行「• 內文」會拿項目符號的 Symbol 字型當整行的字型，
 * 頁面上的即時編輯框用 Symbol 顯示英文就變成希臘字母。
 * 用已登記的字型而且完全一致的段（例如上次補「E」寫進去的 Noto Serif）和原字型一樣算一致：
 * 不然整行的字型標籤會變成那一個字的字型（「同一套免費字型 NotoSerif-Regular」），看起來像整行都換掉了
 */
export const letterCount = (t: string) => t.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
export function mergePlans(plans: EditPlan[], weights?: number[], segs?: string[]): EditPlan {
  if (!plans.length) return { source: "original", exact: true, missing: [] };
  const rank = (p: EditPlan) => (p.source === null ? 4 : p.source === "fallback" ? 3 : p.source === "registered" ? (p.exact ? 0 : 2) : 0);
  const w = (k: number) => weights?.[k] ?? 0;
  const worst = plans[plans.reduce((a, b, k) => (rank(b) > rank(plans[a]) || (rank(b) === rank(plans[a]) && w(k) > w(a)) ? k : a), 0)];
  return {
    ...worst,
    exact: plans.every(p => p.exact),
    missing: [...new Set(plans.filter(p => p.source !== "original" && p.source !== "standard").flatMap(p => p.missing))],
    fromOtherSubset: plans.some(p => p.fromOtherSubset) || undefined,
    nearby: plans.find(p => p.nearby)?.nearby,
    fallbackName: plans.find(p => p.fallbackName)?.fallbackName,
    mixed: allMixed(plans),
    ...keptChars(worst, plans, segs),
  };
}
/** 主要是別的字型、其中幾段是之前用替代字型寫的字（已登記、完全一致）：說是哪幾個字，介面才不會只說「完全一致」 */
function keptChars(main: EditPlan, plans: EditPlan[], segs?: string[]): { kept?: { chars: string; name: string } } {
  if (!segs || main.source === "registered" || main.ours) return {};
  // 已登記的字型寫的，或之前用替代字型寫進去、存檔重開後成了「原字型」的段（和整行的主要字型不同）
  const patched = (p: EditPlan) => p.exact && !!p.font && (p.source === "registered" || (!!p.ours && p.font.baseFont !== main.font?.baseFont));
  const k = plans.findIndex(patched);
  if (k < 0) return {};
  const f = plans[k].font!;
  const chars = [...new Set(plans.flatMap((p, j) => (patched(p) && p.font?.baseFont === f.baseFont ? [...(segs[j] ?? "")] : [])))].filter(ch => /\S/u.test(ch)).join("");
  const name = (f.realName ?? f.baseFont).replace(/^[A-Z]{6}\+/, "").replace(/-Regular$/, "");
  return chars ? { kept: { chars, name } } : {};
}
/** 用到備援字型的每一段都只有缺的字換掉（其他字仍是原字型） */
export function allMixed(plans: EditPlan[]): true | undefined {
  const fb = plans.filter(p => p.source === "fallback");
  return fb.length && fb.every(p => p.mixed) ? true : undefined;
}
/** 子集字型沒有空白字形時（Word、「Microsoft Print to PDF」很常見），空白改用位移表示 */
export const GAP = Symbol("gap");


/** 有真正的英文單字（3 個字母以上、至少 3 種不同字母）：用來分辨「被標成 Symbolic 的一般文字字型」與真正的符號字型 */
/** 寫過中日韓文字的字型是一般文字字型（符號字型的 ToUnicode 不會對到漢字、假名、韓文） */
export const cjk = (t: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(t);
/** 數字（兩位以上，可帶小數點、千分位、%、貨幣符號、日期分隔）：被標成 Symbolic 的字型寫數字，是一般文字字型 */
export const numeric = (t: string) => /\d\D*\d/.test(t) && /^[\d\s.,%$€£¥+\-−()\/:]+$/.test(t.trim());
export const wordy = (t: string) => (t.match(/[A-Za-z]{3,}/g) ?? []).some(w => new Set(w.toLowerCase()).size >= 3);


/** 估計空白寬度（em）：中日韓字型的空白通常是半形寬 0.5em，其他字型約 0.25em */

export function spaceEm(fontName: string): number {
  return /sun|song|ming|hei|kai|gothic|mincho|yahei|jhenghei|batang|gulim|dotum|malgun|meiryo|yu |cjk|han/i.test(fontName) ? 0.5 : 0.25;
}
