// 字型名稱比對（不依賴 mupdf，主執行緒與 Worker 都能用）

/** 去掉子集前綴（ABCDEF+），統一大小寫與符號 */
export function normalizeFontName(name: string): string {
  if (!name) return "";
  if (name.length > 7 && name[6] === "+" && /^[A-Z]{6}$/.test(name.slice(0, 6))) name = name.slice(7);
  return name.toLowerCase().replace(/[\s\-,_]/g, "");
}

/** 比對「同一套字型」用的鍵：再去掉 Regular / MT / PSMT 這類不影響字形的字尾 */
export function fontKey(name: string): string {
  return normalizeFontName(name).replace(/(regular|roman|book|normal)$/, "").replace(/(psmt|mt)$/, "");
}

/** 網站提供的思源黑體 Regular，與這些 PDF 字型名稱是同一套字形 */
export const FALLBACK_ALIASES = [
  "Noto Sans TC", "NotoSansTC-Regular", "Noto Sans CJK TC", "NotoSansCJKtc-Regular",
  "Source Han Sans TC", "SourceHanSansTC-Regular", "思源黑體", "源ノ角ゴシック",
];

export interface FontFaceNames { index: number; family: string; subfamily: string; full: string; postscript: string }

/**
 * 讀字型檔內部的 name 表（TTF / OTF / TTC 集合）。
 * mupdf 的 Font.getName() 會回傳呼叫端傳入的名稱，不能用來判斷字型檔「實際」是哪一套。
 */
export function readFontNames(bytes: Uint8Array): FontFaceNames[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  const offsets: number[] = [];
  if (bytes.length < 12) return [];
  // 只處理 sfnt（TrueType / OpenType / 集合）；純 CFF、Type1 沒有 name 表
  const sfnt = (o: number) => dv.getUint32(o) === 0x00010000 || ["OTTO", "true", "typ1"].includes(tag(o));
  if (tag(0) !== "ttcf" && !sfnt(0)) return [];
  if (tag(0) === "ttcf") {
    const n = dv.getUint32(8);
    for (let k = 0; k < n && k < 64; k++) offsets.push(dv.getUint32(12 + 4 * k));
  } else offsets.push(0);
  return offsets.map((off, index) => {
    const out: FontFaceNames = { index, family: "", subfamily: "", full: "", postscript: "" };
    try {
      const numTables = dv.getUint16(off + 4);
      let nameOff = -1;
      for (let t = 0; t < numTables; t++) {
        const rec = off + 12 + 16 * t;
        if (tag(rec) === "name") { nameOff = dv.getUint32(rec + 8); break; }
      }
      if (nameOff < 0) return out;
      const count = dv.getUint16(nameOff + 2), strBase = nameOff + dv.getUint16(nameOff + 4);
      const best = new Map<number, { score: number; text: string }>();
      for (let r = 0; r < count; r++) {
        const rec = nameOff + 6 + 12 * r;
        const platform = dv.getUint16(rec), encoding = dv.getUint16(rec + 2), lang = dv.getUint16(rec + 4);
        const nameId = dv.getUint16(rec + 6), len = dv.getUint16(rec + 8), so = strBase + dv.getUint16(rec + 10);
        if (![1, 2, 4, 6, 16, 17].includes(nameId)) continue;
        let text = "", score = 0;
        if (platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0)) {
          for (let k = 0; k + 1 < len; k += 2) text += String.fromCharCode(dv.getUint16(so + k));
          score = lang === 0x409 ? 3 : 2;
        } else if (platform === 1 && encoding === 0) {
          for (let k = 0; k < len; k++) text += String.fromCharCode(bytes[so + k]);
          score = 1;
        } else continue;
        if ((best.get(nameId)?.score ?? -1) < score) best.set(nameId, { score, text });
      }
      const get = (id: number) => best.get(id)?.text ?? "";
      out.family = get(16) || get(1);
      out.subfamily = get(17) || get(2);
      out.full = get(4);
      out.postscript = get(6);
    } catch { /* 格式不完整：回傳空名稱 */ }
    return out;
  });
}

/** 字型檔裡哪一套（face）與 PDF 字型名稱是同一套；找不到回 null */
export function matchFontFace(pdfFontName: string, faces: FontFaceNames[]): FontFaceNames | null {
  const target = fontKey(pdfFontName);
  if (!target) return null;
  const keys = (f: FontFaceNames) => [f.postscript, f.full, `${f.family} ${f.subfamily}`, /^regular$/i.test(f.subfamily) ? f.family : ""]
    .filter(Boolean).map(fontKey);
  return faces.find(f => keys(f).includes(target)) ?? null;
}

/** 網站提供的開源字型目錄（public/fonts/catalog.json，由 scripts/build_fonts.py 產生） */
export interface CatalogFace {
  file: string; family: string; style: string; aliases: string[]; bytes: number;
  /** 繁中替代字型的風格與粗細（依原字型挑最像的替代字型用） */
  kind?: FontKind; weight?: number;
}

/** 字型風格：黑體／明體（宋體、仿宋）／楷書／圓體 */
export type FontKind = "sans" | "serif" | "kai" | "rounded";
const KIND_RULES: [FontKind, RegExp][] = [
  // 先比對較特殊的風格：楷書、圓體（名稱常同時含 Hei／Ming 以外的字）
  ["kai", /kai|楷|biau|kaiti|kaiu|xingkai|行書|行书/i],
  ["rounded", /yuan|round|圓|圆|maru|huninn|粉圓|rounded/i],
  ["serif", /ming|song|simsun|serif|宋|明|fangsong|仿宋|mincho|明朝|batang|myeongjo|times|georgia|garamond|cambria|palatino|minion|baskerville/i],
  ["sans", /hei|黑|gothic|ゴシック|sans|jhenghei|yahei|arial|helvetica|meiryo|malgun|dotum|gulim|roboto|verdana|tahoma|segoe|calibri|inter(?![a-z])|lato|open ?sans/i],
];
/**
 * 從字型名稱（BaseFont 或嵌入字型檔的真實名稱）判斷風格；名稱看不出來時用 FontDescriptor 的 Serif 旗標。
 * 例：DFHei-Md-HK-BF → 黑體、MingLiU → 明體、DFKai-SB → 楷書、DFYuan → 圓體。
 */
export function fontKindOf(names: (string | undefined)[], serifFlag = false): FontKind | null {
  for (const n of names) {
    if (!n) continue;
    const clean = n.replace(/^[A-Z]{6}\+/, "");
    for (const [kind, re] of KIND_RULES) if (re.test(clean)) return kind;
  }
  return serifFlag ? "serif" : null;
}

/**
 * 從字型名稱判斷粗細（100–900）。華康、文鼎常用 W3／W5／W7、Lt／Md／Bd 標示。看不出來時回傳 null。
 */
export function weightFromName(name: string | undefined): number | null {
  if (!name) return null;
  const n = name.replace(/^[A-Z]{6}\+/, "");
  const w = /(?:^|[^a-z0-9])w(\d{1,2})(?:[^0-9]|$)/i.exec(n);
  if (w) { const v = +w[1]; return v <= 2 ? 200 : v === 3 ? 300 : v === 4 ? 400 : v <= 6 ? 500 : v <= 8 ? 700 : 900; }
  const t = (re: RegExp) => re.test(n);
  if (t(/thin|hairline|extra ?light|ultra ?light|(?:^|[^a-z])(xl|el|ul)(?:[^a-z]|$)/i)) return 200;
  // 「細黑」是細體，但「細明體」是一般粗細
  if (t(/light|(?:^|[^a-z])(lt|l)(?:[^a-z]|$)|細(?!明)/i)) return 300;
  if (t(/black|heavy|ultra ?bold|extra ?bold|(?:^|[^a-z])(xb|eb|ub|xbd|ubd|hv|bk)(?:[^a-z]|$)|特粗|超粗/i)) return 900;
  // 不認 SB：華康的 DFKai-SB、DFMing-SB 等的 SB 不是半粗
  if (t(/semi ?bold|demi ?bold|smbd/i)) return 600;
  if (t(/bold|(?:^|[^a-z])(bd|b)(?:[^a-z]|$)|粗/i)) return 700;
  if (t(/medium|(?:^|[^a-z])(md|m)(?:[^a-z]|$)|中/i)) return 500;
  if (t(/regular|book|normal|roman|(?:^|[^a-z])(rg|r)(?:[^a-z]|$)/i)) return 400;
  return null;
}
/** FontDescriptor 的 StemV（直筆粗細）換算成粗細 */
export function weightFromStemV(stemV: number | undefined): number | null {
  if (!stemV || stemV <= 0) return null;
  return stemV < 60 ? 300 : stemV < 100 ? 400 : stemV < 130 ? 500 : 700;
}
/** 在同一套替代字型的各個字重裡挑最接近的 */
export function nearestWeight<T extends { weight?: number }>(faces: T[], weight: number): T | undefined {
  return [...faces].sort((a, b) => Math.abs((a.weight ?? 400) - weight) - Math.abs((b.weight ?? 400) - weight))[0];
}

/** PDF 字型名稱對應到目錄裡同一套字型（含別名，例如 Source Han Sans TC = Noto Sans TC） */
export function matchCatalog(pdfFontName: string, catalog: CatalogFace[]): CatalogFace | null {
  const target = fontKey(pdfFontName);
  if (!target) return null;
  return catalog.find(c => [`${c.family} ${c.style}`, ...c.aliases].map(fontKey).includes(target)) ?? null;
}

export interface LocalFontLike { postscriptName: string; fullName: string; family: string; style: string }

/** 從本機字型清單找出與 PDF 字型同一套的字型 */
export function matchLocalFont<T extends LocalFontLike>(pdfFontName: string, fonts: T[]): T | null {
  const target = fontKey(pdfFontName);
  if (!target) return null;
  const keys = (f: T) => [f.postscriptName, f.fullName, `${f.family} ${f.style}`, f.style.toLowerCase() === "regular" ? f.family : ""].filter(Boolean).map(fontKey);
  return fonts.find(f => keys(f).includes(target)) ?? null;
}
