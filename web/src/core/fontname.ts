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

export interface LocalFontLike { postscriptName: string; fullName: string; family: string; style: string }

/** 從本機字型清單找出與 PDF 字型同一套的字型 */
export function matchLocalFont<T extends LocalFontLike>(pdfFontName: string, fonts: T[]): T | null {
  const target = fontKey(pdfFontName);
  if (!target) return null;
  const keys = (f: T) => [f.postscriptName, f.fullName, `${f.family} ${f.style}`, f.style.toLowerCase() === "regular" ? f.family : ""].filter(Boolean).map(fontKey);
  return fonts.find(f => keys(f).includes(target)) ?? null;
}
