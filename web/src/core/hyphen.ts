/**
 * 行尾的連字號：是把一個詞斷開的（transduc-／tion），還是詞本來就有的（sequence-／aligned）？
 * 以前改字時一律當成斷字拿掉，英文論文的「sequence-aligned」變成「sequencealigned」；轉 Word 則一律留著，
 * 「transduction」變成「transduc-tion」（第十四輪，Muse）。兩邊共用這裡的判斷：看文件別處怎麼寫這個詞。
 */
import type * as mupdf from "mupdf";

export interface WordList {
  /** 出現過的詞（小寫）；有連字號的詞，每一段也各算一個 */
  words: Set<string>;
  /** 寫在同一行裡、有連字號的相鄰兩段：「self-attention」 */
  hyphenated: Set<string>;
}

const HALF_END = /\p{L}-\s*$/u;

/** 收集文件裡的詞。行尾帶連字號的半個詞、下一行開頭接著的半個詞不算（不知道是不是完整的詞） */
export function collectWords(lines: Iterable<string>, into: WordList = { words: new Set(), hyphenated: new Set() }): WordList {
  let broken = false;
  for (const raw of lines) {
    let line = raw.toLowerCase();
    if (broken) line = line.replace(/^\s*[\p{L}\p{M}]+/u, "");
    broken = HALF_END.test(raw);
    if (broken) line = line.replace(/[\p{L}\p{M}]+-\s*$/u, "");
    for (const m of line.matchAll(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu)) {
      const parts = m[0].split("-");
      parts.forEach((p, k) => { into.words.add(p); if (k) into.hyphenated.add(`${parts[k - 1]}-${p}`); });
    }
  }
  return into;
}

/** 常和後面的詞連成一個字的開頭（without、output、however、become）：兩邊都是詞也不能當成複合詞 */
const JOINS = new Set("a al any be can down every for here how in into more never no on out over some there through to under up what when where who with".split(" "));
/** 幾乎只用在複合詞的開頭（well-known、self-contained） */
const COMPOUND = new Set("self well ex half cross quasi all".split(" "));
/** 複合詞中間的虛詞：後面又接連字號時，前面那個也是詞的一部分（English-to-German、state-of-the-art） */
const LINKS = new Set("to of in and the by on for or up de".split(" "));
/** 懸掛的連字號（Haupt- und Nebenwirkungen、short- and long-term）：連字號後面要有空白 */
const CONJUNCTIONS = new Set("and or und oder bzw sowie et ou y e o".split(" "));

/** 英文連寫複合詞常見的後半（framework、background、baseline）：前半是詞也當成斷字 */
const CLOSED_ENDS = new Set("work works ground grounds ware base bases line lines side sides book books board boards shop shops room rooms house land light way ways point points stream streams load loads word words mark marks".split(" "));
/** 英文的詞尾（model-ing、develop-ment）：前半是詞也是斷字 */
const SUFFIX = /^(ings?|[a-z]?ing|[a-z]?ed|ers?|ly|ness|ments?|[st]ions?|ations?|[ai]bl[ey]|ful(ly)?|less|al(ly)?|ical(ly)?|it(y|ies)|ive(ly)?|ous(ly)?|[ae]nc(e|es|y)|[ae]nt|ary|ory|is[mt]s?|ship|hood|wards?|iz(e|es|ed|ing|ation))$/;
/** 複合詞一律連寫的語言（德文、荷蘭文、北歐語言）：下一行小寫開頭就是斷字，真的有連字號時後半是大寫（Online-Handel） */
const compoundsAreClosed = (w: Set<string>) => !w.has("the") && ["und", "het", "och", "og"].some(x => w.has(x));

export type HyphenJoin = "join" | "keep" | "space";

/**
 * 行尾連字號前後的兩段怎麼接：join＝拿掉連字號；keep＝留著、不加空白；space＝留著、後面加空白。
 * before：連字號之前的文字；after：下一行的文字。依序看：
 * 1. 後面是連接詞 → 懸掛的連字號。
 * 2. 文件別處有連起來的寫法 → 斷字；別處有帶連字號的寫法 → 詞本來就有。
 * 3. 後面是「to-German」這種又帶連字號的虛詞、前面是 self- 這類開頭 → 詞本來就有。
 * 4. 兩邊在文件別處都是獨立的詞 → 複合詞。英文：前半是詞、後半不像詞尾也算（sequence-aligned 的 aligned 只出現在這裡）。
 * 5. 其他當成斷字（行尾的連字號大多是）。
 * 看不出來時留著比拿掉好：留錯了和原本的畫面一樣，拿錯了字就變了。
 */
export function joinHyphen(before: string, after: string, list: WordList): HyphenJoin {
  const l = before.toLowerCase().match(/[\p{L}\p{M}]+$/u)?.[0] ?? "";
  const m = after.toLowerCase().match(/^([\p{L}\p{M}]+)(-[\p{L}\p{M}])?/u);
  const r = m?.[1] ?? "";
  if (!l || !r) return "keep";
  if (CONJUNCTIONS.has(r) && !m![2]) return "space";
  if (list.words.has(l + r)) return "join";
  if (list.hyphenated.has(`${l}-${r}`)) return "keep";
  if ((m![2] && LINKS.has(r)) || COMPOUND.has(l)) return "keep";
  if (JOINS.has(l) || compoundsAreClosed(list.words) || !list.words.has(l)) return "join";
  const english = list.words.has("the");
  if (english && (CLOSED_ENDS.has(r) || SUFFIX.test(r))) return "join";
  return list.words.has(r) || (english && l.length >= 4 && r.length >= 4) ? "keep" : "join";
}

/**
 * 上一行（before，含最後的連字號）和下一行（after）怎麼接；上一行不是以「字＋連字號」結尾、或下一行不是字開頭時回傳 null。
 * 數字、下一行大寫開頭的（COVID-19、E-Mail）不會是斷字，除非整個詞都是大寫（TRANSDUC-／TION）。words 要看文件別處的寫法時才會呼叫
 */
export function hyphenBetween(before: string, after: string, words: () => WordList): HyphenJoin | null {
  if (!/[\p{L}\p{N}]-$/u.test(before) || !/^[\p{L}\p{N}]/u.test(after)) return null;
  if (!/\p{L}-$/u.test(before) || !/^\p{L}/u.test(after) || (/^\p{Lu}/u.test(after) && !(/\p{Lu}-$/u.test(before) && /^\p{Lu}+(?!\p{L})/u.test(after)))) return "keep";
  return joinHyphen(before.slice(0, -1), after, words());
}

/** 一份文件最多看幾頁來收集詞（離要看的那一頁最近的幾頁）：頁數很多的檔不能為了連字號把整份讀完 */
const PAGES = 12;
const lists = new WeakMap<object, Map<number, WordList>>();

/** 這一頁附近的詞。第一次用到才讀，之後都用同一份（改字之後判斷也不會變） */
export function wordsNear(doc: mupdf.Document, page: number, owner: object = doc): WordList {
  let byPage = lists.get(owner);
  if (!byPage) lists.set(owner, byPage = new Map());
  const cached = byPage.get(page);
  if (cached) return cached;
  const n = doc.countPages();
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => Math.abs(a - page) - Math.abs(b - page) || a - b).slice(0, PAGES);
  const list: WordList = { words: new Set(), hyphenated: new Set() };
  for (const k of order) {
    const st = doc.loadPage(k).toStructuredText("preserve-whitespace");
    try { collectWords(st.asText().split("\n"), list); } finally { st.destroy(); }
  }
  byPage.set(page, list);
  return list;
}
/** 換檔、重開檔案時清掉 */
export const forgetWords = (owner: object) => { lists.delete(owner); };
