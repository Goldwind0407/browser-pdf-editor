/**
 * 法文排版：數字和後面的單位（Mo、Ko、Go、%、pt、€）之間用不換行空格，換行時單位不會單獨落到下一行
 * （第八輪：說明頁、常見問題「… fichiers jusqu’à 200 Mo.」最後一行只剩「Mo.」）。
 * 頁面產生器（scripts/gen-pages.mjs，產生的整頁 HTML）和介面文字（src/i18n/more-ui.ts）共用這一份。
 * 寫成 .mjs：頁面產生器是直接用 Node 跑的，不能 import .ts。
 */
const UNIT = /(\d) (Mo|Ko|Go|%|pt|€)(?![\p{L}\p{N}])/gu;

/** @param {string} s */
export function frenchUnits(s) {
  return s.replace(UNIT, "$1\u00a0$2");
}

/** 整份介面文字：字串照 frenchUnits 換；產生訊息的函式，回傳的字串也換 */
export function frenchUnitsDeep(o) {
  if (typeof o === "string") return frenchUnits(o);
  if (typeof o === "function") return (...a) => frenchUnitsDeep(o(...a));
  if (Array.isArray(o)) return o.map(frenchUnitsDeep);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, frenchUnitsDeep(v)]));
  return o;
}
