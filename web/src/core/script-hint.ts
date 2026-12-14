/**
 * 這份文件的漢字是哪一區的寫法（繁中、簡中、日文、韓文）：原字型缺字時，補字的備援字型要跟文件一致，
 * 不能看網站介面的語言（英文介面編輯日文文件，缺的漢字用簡中字型補，字形會不一樣，例如「直」「骨」「角」）。
 * 依序看：假名 → 日文；韓文字母 → 韓文；原字型的名稱；常用字的繁簡寫法。都看不出來就回傳 null（由介面語言決定）。
 */
export type HanRegion = "TC" | "SC" | "JP" | "KR";

const KANA = /[぀-ヿㇰ-ㇿ]/g;
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/g;
const HAN = /[㐀-鿿豈-﫿]/g;

/** 字型名稱（去掉子集前綴、空白、連字號，小寫）裡常見的地區字型 */
const FONT_HINTS: [HanRegion, RegExp][] = [
  ["JP", /mincho|msgothic|mspgothic|msuigothic|yugoth|yumin|meiryo|hiragino(kaku|maru)?(gothic|mincho)|ipa(ex|p)?(gothic|mincho)|notosans(cjk)?jp|notoserif(cjk)?jp|sourcehan(sans|serif)jp|koz(go|min)|ryumin|takao|ゴシック|明朝/],
  ["KR", /malgun|batang|gulim|dotum|gungsuh|nanum|notosans(cjk)?kr|notoserif(cjk)?kr|sourcehan(sans|serif)kr|applesdgothic|hcrbatang|hcrdotum|맑은|바탕|굴림|돋움|함초롬/],
  ["TC", /mingliu|jhenghei|dfkai|kaiu|biaukai|notosans(cjk)?tc|notoserif(cjk)?tc|notosans(cjk)?hk|sourcehan(sans|serif)(tc|tw|hk)|twkai|lihei|lisong|pingfang(tc|hk)|heititc|細明|新細明|正黑|標楷|華康|蘋方繁/],
  ["SC", /simsun|simhei|yahei|kaiti|fangsong|dengxian|stsong|stheiti|stkaiti|stfangsong|stxihei|notosans(cjk)?sc|notoserif(cjk)?sc|sourcehan(sans|serif)(sc|cn)|pingfangsc|heitisc|^fz[a-z]|宋体|黑体|雅黑|楷体|仿宋|等线|方正/],
];

/** 常用字的簡體與繁體寫法（成對；只放兩邊不會混用的字） */
const SIMP = "这们说时会来对国个为发学过还没开关见现长门问间东车与业从书买卖号单货价报编码务产电话经济应该写读让认识质实际动种总结设计项资员头体点网页线级处统场区县";
const TRAD = "這們說時會來對國個為發學過還沒開關見現長門問間東車與業從書買賣號單貨價報編碼務產電話經濟應該寫讀讓認識質實際動種總結設計項資員頭體點網頁線級處統場區縣";

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

/** 只看字型名稱判斷地區（例如 Noto Serif CJK TC → 繁中）；名稱看不出來就回傳 null */
export function fontRegion(fontNames: string[]): HanRegion | null {
  const key = (n: string) => n.replace(/^[A-Z]{6}\+/, "").toLowerCase().replace(/[\s_\-,.]/g, "");
  const votes = new Map<HanRegion, number>();
  for (const n of fontNames) {
    if (!n) continue;
    const k = key(n);
    const hit = FONT_HINTS.find(([, re]) => re.test(k));
    if (hit) votes.set(hit[0], (votes.get(hit[0]) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function hanRegionOf(texts: string[], fontNames: string[]): HanRegion | null {
  const all = texts.join("");
  const han = count(all, HAN), kana = count(all, KANA), hangul = count(all, HANGUL);
  // 少數假名（例如一個「ー」）可能只是引用的片語：至少 3 個且占漢字的 5% 以上才算日文
  if (kana >= 3 && kana >= han * 0.05) return "JP";
  if (hangul >= 3 && hangul >= kana) return "KR";
  const byFont = fontRegion(fontNames);
  if (byFont) return byFont;
  let simp = 0, trad = 0;
  for (const ch of all) { if (SIMP.includes(ch)) simp++; else if (TRAD.includes(ch)) trad++; }
  if (simp >= 2 && simp >= trad * 2) return "SC";
  if (trad >= 2 && trad >= simp * 2) return "TC";
  return null;
}
