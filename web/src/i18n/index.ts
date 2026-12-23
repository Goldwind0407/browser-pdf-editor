/**
 * 這一頁的介面文字。每個語言一個檔（strings/ko.ts…），載入時用 define 登記；
 * 頁面只載入自己語言的那一份（scripts/gen-pages.mjs 的 pageScripts），不會下載其他八種語言。
 * 打包後語言檔和程式哪個先執行不一定，所以要用到文字的程式一律從 whenStrings 開始。
 */
import type { LocaleCode, Strings } from "./types";

const loaded = new Map<LocaleCode, Strings>();
const waiting: (() => void)[] = [];
export function define(code: LocaleCode, s: Strings): Strings {
  loaded.set(code, s);
  for (const run of waiting.splice(0)) run();
  return s;
}
/** 文字登記好了才執行（已經好了就馬上執行） */
export function whenStrings(run: () => void) {
  if (loaded.size) run(); else waiting.push(run);
}

/** 這一頁的語言與文字。只能在 whenStrings 之後用（工具頁的程式由 main.ts 等文字好了才載入） */
export function pageStrings(): Strings & { locale: LocaleCode } {
  const code = document.documentElement.dataset.locale as LocaleCode;
  const s = loaded.get(code);
  if (!s) throw new Error(`介面文字沒有載入：${code}`);
  return { ...s, locale: code };
}

/** 缺字時優先用哪一套中日韓備援字型（依頁面語言） */
export const HAN_FALLBACK: Record<LocaleCode, "TC" | "SC" | "JP" | "KR"> = {
  en: "SC", "zh-TW": "TC", "zh-CN": "SC", ja: "JP", ko: "KR", es: "SC", "pt-BR": "SC", de: "SC", fr: "SC",
};
