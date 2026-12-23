// 九種語言的彙總表：只給測試用（檢查缺漏）。頁面程式不要引用，否則每一頁都會載入九種語言。
import en from "./strings/en";
import zhTW from "./strings/zh-TW";
import zhCN from "./strings/zh-CN";
import ja from "./strings/ja";
import ko from "./strings/ko";
import es from "./strings/es";
import ptBR from "./strings/pt-BR";
import de from "./strings/de";
import fr from "./strings/fr";
import type { LocaleCode, Strings } from "./types";

export const ALL: Record<LocaleCode, Strings> = { en, "zh-TW": zhTW, "zh-CN": zhCN, ja, ko, es, "pt-BR": ptBR, de, fr };
const table = <K extends keyof Strings>(k: K) => Object.fromEntries(Object.entries(ALL).map(([code, s]) => [code, s[k]])) as Record<LocaleCode, Strings[K]>;
export const UI = table("ui");
export const ANNOT_UI = table("annot");
export const TOOLS_UI = table("tools");
export const CONVERT_UI = table("convert");
export const PROCESS_UI = table("process");
export const MORE_UI = table("more");
