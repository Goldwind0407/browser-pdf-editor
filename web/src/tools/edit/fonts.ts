/** 編輯器：字型（網站提供的開源字型、備援字型、本機字型、自選字型檔） */
import { type CatalogFace, type FontKind, fontKindOf, type LocalFontLike, matchCatalog, matchLocalFont } from "../../core/fontname";
import type { HanRegion } from "../../core/script-hint";
import { HAN_FALLBACK } from "../../i18n";
import type { LocaleCode } from "../../i18n/types";
import { updatePlan } from "./panel";
import { fontDownloadStarted } from "./plan-pending";
import { engine, S } from "./state";
import { errText, FONT_BASE, h, locale, mb, status, t, withBusy } from "./ui";

// ---------------- 網站提供的開源字型（方法 4） ----------------
export const registeredFrom = new Map<string, "catalog" | "local" | "file">();
let catalogPromise: Promise<CatalogFace[]> | null = null;
// 目錄抓不到（網路斷掉等）不要記住空清單，下次再抓
export const getCatalog = () => (catalogPromise ??= fetch(`${FONT_BASE}catalog.json`)
  .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
  .catch(() => { catalogPromise = null; return []; }));
/** 每個字型只下載一次；下載中再被問到（例如選取時與打字後的排版檢查同時跑）就等同一個下載，不要當成「沒有」而改用備援字型 */
const catalogLoads = new Map<string, Promise<boolean>>();
/** 原字型在目錄裡有同一套 → 下載並註冊，回傳是否已載入 */
export function loadCatalogFont(baseFont: string, label: string): Promise<boolean> {
  let p = catalogLoads.get(baseFont);
  if (!p) {
    p = fetchCatalogFont(baseFont, label).then(r => {
      if (r === "retry") catalogLoads.delete(baseFont); // 下載失敗或目錄暫時抓不到 → 之後可以再試
      return r === "loaded";
    });
    catalogLoads.set(baseFont, p);
  }
  return p;
}
async function fetchCatalogFont(baseFont: string, label: string): Promise<"loaded" | "none" | "retry"> {
  const catalog = await getCatalog();
  const face = matchCatalog(label, catalog) ?? matchCatalog(baseFont, catalog);
  if (!face) return catalog.length ? "none" : "retry";
  try {
    fontDownloadStarted();
    await withBusy(t.downloadingFont(`${face.family} ${face.style}`, mb(face.bytes)), async () => {
      const res = await fetch(`${FONT_BASE}${face.file}`);
      if (!res.ok) throw new Error(t.fontFailed(res.status));
      await engine.registerFont(baseFont, new Uint8Array(await res.arrayBuffer()), { trustName: true, matchName: label });
      registeredFrom.set(baseFont, "catalog");
      status("");
    });
    return "loaded";
  } catch (err) {
    status((err as Error).message, "error");
    return "none"; // 下載失敗只試一次，免得每打一個字就重下載、重報錯
  }
}

// ---------------- 備援字型：依書寫系統挑選 ----------------
const FALLBACKS = {
  TC: { family: "Noto Sans TC", file: "NotoSansTC", aliases: ["Noto Sans CJK TC", "Source Han Sans TC", "思源黑體"] },
  SC: { family: "Noto Sans SC", file: "NotoSansSC", aliases: ["Noto Sans CJK SC", "Source Han Sans SC", "Source Han Sans CN", "思源黑体"] },
  JP: { family: "Noto Sans JP", file: "NotoSansJP", aliases: ["Noto Sans CJK JP", "Source Han Sans JP", "Source Han Sans"] },
  KR: { family: "Noto Sans KR", file: "NotoSansKR", aliases: ["Noto Sans CJK KR", "Source Han Sans KR"] },
  LATIN: { family: "Noto Sans", file: "NotoSans", aliases: [] as string[] },
} as const;
type FallbackKey = keyof typeof FALLBACKS;
/** 備援字型在中日文介面用當地通稱，例如「思源黑體（Noto Sans TC）」 */
const LOCAL_FONT_NAMES: Partial<Record<LocaleCode, Record<string, string>>> = {
  "zh-TW": { "Noto Sans TC": "思源黑體", "Noto Serif TC": "思源宋體", "TW-Kai": "全字庫正楷體", "jf open huninn": "jf open 粉圓", "Noto Sans SC": "思源黑體簡體", "Noto Sans JP": "思源黑體日文", "Noto Serif JP": "思源宋體日文", "Noto Sans KR": "思源黑體韓文", "Noto Serif KR": "思源宋體韓文" },
  "zh-CN": { "Noto Sans TC": "思源黑体繁体", "Noto Serif TC": "思源宋体繁体", "TW-Kai": "全字库正楷体", "jf open huninn": "jf open 粉圆", "Noto Sans SC": "思源黑体", "Noto Sans JP": "思源黑体日文", "Noto Serif JP": "思源宋体日文", "Noto Sans KR": "思源黑体韩文", "Noto Serif KR": "思源宋体韩文" },
  ja: { "Noto Sans JP": "源ノ角ゴシック", "Noto Serif JP": "源ノ明朝" },
  ko: { "Noto Sans KR": "본고딕", "Noto Serif KR": "본명조" },
};
export function fallbackDisplayName(name: string): string {
  const family = name.replace(/ (Light|Medium|Bold)$/, "");
  const local = LOCAL_FONT_NAMES[locale]?.[family];
  // 韓文用半形括號、前面不空格（본명조(Noto Serif KR)）；中日文用全形括號
  return local ? (locale === "ko" ? `${local}(${name})` : `${local}（${name}）`) : name;
}
/** 這段文字該用哪一套備援字型 */
function fallbackFor(text: string): FallbackKey {
  if (/[ᄀ-ᇿ㄰-㆏가-힣]/.test(text)) return "KR";
  if (/[぀-ヿㇰ-ㇿ]/.test(text)) return "JP";
  if (/[㐀-鿿豈-﫿　-〿＀-￯]/.test(text)) return S.pageHan ?? HAN_FALLBACK[locale];
  return "LATIN";
}
/**
 * 繁中替代字型依原字型的風格挑（原字型是商用字型、電腦也沒有時）：
 * 黑體 → 思源黑體、明體／宋體／仿宋 → 思源宋體、楷書 → 全字庫正楷體、圓體 → jf open 粉圓；再挑最接近的字重。
 */
const TC_STYLES: Record<FontKind, { family: string; file: string; weights: Record<number, string>; aliases: string[] }> = {
  sans: { family: "Noto Sans TC", file: "NotoSansTC", weights: { 300: "Light", 400: "Regular", 500: "Medium", 700: "Bold" }, aliases: [...FALLBACKS.TC.aliases] },
  serif: { family: "Noto Serif TC", file: "NotoSerifTC", weights: { 300: "Light", 400: "Regular", 500: "Medium", 700: "Bold" }, aliases: ["Noto Serif CJK TC", "Source Han Serif TC", "思源宋體"] },
  kai: { family: "TW-Kai", file: "TWKai", weights: { 400: "Regular" }, aliases: ["全字庫正楷體", "TW-Kai-98_1"] },
  rounded: { family: "jf open huninn", file: "JfOpenHuninn", weights: { 400: "Regular" }, aliases: ["jf open 粉圓", "jf-openhuninn-2.1"] },
};
/** 日文明體（源ノ明朝）：日文講義、日文書的內文 */
const JP_SERIF = { family: "Noto Serif JP", file: "NotoSerifJP", weights: { 400: "Regular", 500: "Medium", 700: "Bold" } as Record<number, string>, aliases: ["Noto Serif CJK JP", "Source Han Serif JP", "Source Han Serif", "源ノ明朝"] };
/** 韓文明朝體（본명조）：韓文明朝體的標題、內文改字時用，不用的話會變成黑體 */
const KR_SERIF = { family: "Noto Serif KR", file: "NotoSerifKR", weights: { 400: "Regular", 700: "Bold" } as Record<number, string>, aliases: ["Noto Serif CJK KR", "Source Han Serif KR", "Source Han Serif K", "본명조"] };
const LATIN_SERIF = { family: "Noto Serif", file: "NotoSerif", weights: { 400: "Regular", 700: "Bold" } as Record<number, string>, aliases: [] as string[] };
/** 想要的替代字型：粗體、原字型風格、原字型粗細；region：漢字用哪個地區的字形（掃描行由介面決定，省略＝看文字） */
export interface FallbackWant { bold: boolean; kind?: FontKind; weight?: number; region?: HanRegion }
/** 這段文字、這種風格該用哪一個備援字型檔 */
export function fallbackSpec(text: string, want: FallbackWant) {
  const key: FallbackKey = want.region ?? fallbackFor(text);
  // 漢字地區：引擎有好幾套都寫得出來時（例如先預載了繁中、又為假名下載了日文），用它挑對的那套
  const region = key === "LATIN" ? undefined : key;
  const weight = want.weight ?? (want.bold ? 700 : 400);
  const nearest = (weights: Record<number, string>) =>
    Object.keys(weights).map(Number).sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight) || b - a)[0];
  const st = key === "TC" ? TC_STYLES[want.kind ?? "sans"]
    : key === "JP" && (want.kind === "serif" || want.kind === "kai") ? JP_SERIF
    : key === "KR" && (want.kind === "serif" || want.kind === "kai") ? KR_SERIF
    : key === "LATIN" && want.kind === "serif" ? LATIN_SERIF : null;
  if (st) {
    const w = nearest(st.weights);
    const style = st.weights[w];
    return { file: `${st.file}-${style}.ttf`, name: style === "Regular" ? st.family : `${st.family} ${style}`,
      aliases: style === "Regular" ? st.aliases : [], meta: { kind: key === "TC" ? (want.kind ?? "sans") : "serif" as FontKind, weight: w, region } };
  }
  const fb = FALLBACKS[key];
  const bold = weight >= 600;
  return { file: `${fb.file}-${bold ? "Bold" : "Regular"}.ttf`, name: `${fb.family}${bold ? " Bold" : ""}`,
    aliases: bold ? [] : [...fb.aliases], meta: { kind: "sans" as FontKind, weight: bold ? 700 : 400, region } };
}
/**
 * 挑好的備援字型缺漢字時，依序改試哪幾套（沒有漢字就是空的）。
 * 繁中 ↔ 簡中互換；日文、韓文字型只收自己用的漢字（簡體字缺四成），先試介面語言那套，再試簡中（繁、簡、日的常用字都有）。
 * 以前日文、韓文沒有別套可試：同一頁有韓文時打簡體字會被擋，還建議裝韓文字型（第十二輪，Muse）
 */
export function otherHans(want: FallbackWant, text: string): FallbackWant[] {
  if (!/[㐀-鿿]/.test(text)) return [];
  const region = fallbackSpec(text, want).meta.region;
  const next: HanRegion[] = region === "TC" ? ["SC"] : region === "SC" ? ["TC"] : [HAN_FALLBACK[locale], "SC"];
  return [...new Set(next)].filter(r => r !== region).map(r => ({ ...want, region: r }));
}
/**
 * 補字實際用的那一套是哪一區的（「Noto Sans SC」→ 簡中）：建議安裝的免費字型要和它同一區。
 * 同一頁有韓文時打簡體字，補字已經改用簡中那套，卻還建議安裝 Noto Sans KR（第十三輪，Muse）
 */
export const regionOfFont = (name?: string) => (/\b(TC|SC|JP|KR)\b/.exec(name ?? "")?.[1] ?? null) as HanRegion | null;
/** 備援字型下載工作（同一個檔只下載一次；背景預載與使用者觸發共用） */
const fallbackJobs = new Map<string, Promise<void>>();
export const fallbackDone = new Set<string>();
function loadFallback(text: string, want: FallbackWant) {
  const { file, name, aliases, meta } = fallbackSpec(text, want);
  let job = fallbackJobs.get(file);
  if (!job) {
    job = (async () => {
      const res = await fetch(`${FONT_BASE}${file}`);
      if (!res.ok) throw new Error(t.fontFailed(res.status));
      await engine.addFallbackFont(name, new Uint8Array(await res.arrayBuffer()), aliases, meta);
      fallbackDone.add(file);
    })();
    // 失敗就移除，下次需要時重新下載
    job.catch(() => fallbackJobs.delete(file));
    fallbackJobs.set(file, job);
  }
  return { job, file, name };
}
/** 需要備援字型時：已下載好就直接用；還在下載（例如背景預載中）就顯示進度等它完成 */
export async function ensureFallbackFont(text: string, want: FallbackWant): Promise<boolean> {
  const { job, file, name } = loadFallback(text, want);
  if (fallbackDone.has(file)) return true;
  try {
    const size = (await getCatalog()).find((c: CatalogFace) => c.file === file)?.bytes ?? 0;
    fontDownloadStarted();
    await withBusy(t.downloadingFont(name, mb(size)), () => job);
    status("");
    return true;
  } catch (err) {
    status((err as Error).message, "error");
    return false;
  }
}
/**
 * 開檔後在背景預先下載這份文件文字對應的備援字型（中文常常要打原檔沒有的字）。
 * 省流量模式或 2G 連線不預載；失敗不提示，之後需要時照常下載。
 */
export function prefetchFallbackFont() {
  const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || /2g/.test(conn?.effectiveType ?? "")) return;
  const text = S.spans.map(s => s.text).join("");
  if (!text.trim()) return;
  // 預載這份文件最常見的風格與粗細（例如整份是明體，就預載思源宋體）。假名、韓文字也要算：
  // 以前只看漢字，韓文明體的文件會預載用不到的黑體，「加文字」的說明也跟著寫成黑體（第十二輪，Muse）
  const count = new Map<string, number>();
  for (const s of S.spans) if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/.test(s.text)) { const k = `${s.kind ?? "sans"}|${s.weight ?? 400}`; count.set(k, (count.get(k) ?? 0) + s.text.length); }
  const top = [...count].sort((a, b) => b[1] - a[1])[0]?.[0].split("|");
  const want: FallbackWant = { bold: false, kind: (top?.[0] as FontKind) ?? undefined, weight: top ? Number(top[1]) : undefined };
  const run = () => { loadFallback(text, want).job.catch(() => {}); };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(run, { timeout: 3000 }); else setTimeout(run, 1500);
}

// ---------------- 本機同名字型 / 自選字型檔 ----------------
export type LocalFontData = LocalFontLike & { blob(): Promise<Blob> };
export const localFontApi = (window as unknown as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;
export const localFontTried = new Map<string, "missing" | "denied">();

/** 各風格可以自己安裝的免費字型（都可商用）：裝好後用「用我電腦上的其他字型」選它 */
const FREE_ALTERNATIVES: Record<FontKind, [string, string, string][]> = {
  sans: [["思源黑體", "Noto Sans TC", "https://fonts.google.com/noto/specimen/Noto+Sans+TC"], ["台北黑體", "Taipei Sans TC", "https://github.com/max32002/TaipeiSansTCBeta"]],
  serif: [["思源宋體", "Noto Serif TC", "https://fonts.google.com/noto/specimen/Noto+Serif+TC"], ["源樣明體", "GenYoMin", "https://github.com/ButTaiwan/genyo-font"]],
  kai: [["全字庫正楷體", "TW-Kai", "https://www.cns11643.gov.tw/"], ["霞鶩文楷 TC", "LXGW WenKai TC", "https://github.com/lxgw/LxgwWenkaiTC"]],
  rounded: [["jf open 粉圓", "jf open huninn", "https://github.com/justfont/open-huninn-font"], ["源泉圓體", "GenSen Rounded", "https://github.com/ButTaiwan/gensen-font"]],
};
/** 簡中介面：簡體字型與簡體名稱 */
const FREE_ALTERNATIVES_SC: Record<FontKind, [string, string, string][]> = {
  sans: [["思源黑体", "Noto Sans SC", "https://fonts.google.com/noto/specimen/Noto+Sans+SC"]],
  serif: [["思源宋体", "Noto Serif SC", "https://fonts.google.com/noto/specimen/Noto+Serif+SC"]],
  kai: [["霞鹜文楷", "LXGW WenKai", "https://github.com/lxgw/LxgwWenKai"]],
  rounded: [["思源黑体", "Noto Sans SC", "https://fonts.google.com/noto/specimen/Noto+Sans+SC"]],
};
/** 日文、韓文文件：建議同一地區的字型（日文明朝體的標題不該建議繁中的思源宋體） */
const FREE_ALTERNATIVES_JP: Record<FontKind, [string, string, string][]> = {
  sans: [["源ノ角ゴシック", "Noto Sans JP", "https://fonts.google.com/noto/specimen/Noto+Sans+JP"]],
  serif: [["源ノ明朝", "Noto Serif JP", "https://fonts.google.com/noto/specimen/Noto+Serif+JP"]],
  kai: [["源ノ明朝", "Noto Serif JP", "https://fonts.google.com/noto/specimen/Noto+Serif+JP"]],
  rounded: [["M PLUS Rounded 1c", "M PLUS Rounded 1c", "https://fonts.google.com/specimen/M+PLUS+Rounded+1c"]],
};
const FREE_ALTERNATIVES_KR: Record<FontKind, [string, string, string][]> = {
  sans: [["본고딕", "Noto Sans KR", "https://fonts.google.com/noto/specimen/Noto+Sans+KR"]],
  serif: [["본명조", "Noto Serif KR", "https://fonts.google.com/noto/specimen/Noto+Serif+KR"]],
  kai: [["본명조", "Noto Serif KR", "https://fonts.google.com/noto/specimen/Noto+Serif+KR"]],
  rounded: [["본고딕", "Noto Sans KR", "https://fonts.google.com/noto/specimen/Noto+Sans+KR"]],
};
/**
 * han：這段有沒有漢字（建議免費字型）；region：漢字的地區（看得出來時），日文、韓文文件建議日文、韓文字型，
 * 繁中、簡中照地區；看不出來就照介面語言
 */
export function offerFontOptions(note: HTMLElement, baseFont: string, label: string, kind?: FontKind, han = false, region: HanRegion | null = null) {
  const tried = localFontTried.get(baseFont);
  const extra = h("div", { class: "plan-extra" });
  extra.append(h("span", {}, t.offerIntro(label)));
  // 方法 1：本機同名字型（Chrome / Edge）
  if (localFontApi && !tried) {
    const btn = h("button", { type: "button", class: "btn small" }, t.useLocal);
    btn.addEventListener("click", () => useLocalFont(baseFont, label));
    extra.append(btn);
  } else if (tried === "missing") {
    extra.append(h("span", { class: "hint small" }, t.localMissing));
  } else if (tried === "denied") {
    extra.append(h("span", { class: "hint small" }, t.localDenied));
  }
  // 電腦上名稱不同的字型（例如自己裝了源樣明體）：列出全部讓使用者挑
  if (localFontApi) {
    const other = h("button", { type: "button", class: "btn small", id: "useOtherLocal" }, t.useOtherLocal);
    other.addEventListener("click", () => chooseOtherLocalFont(extra, other, baseFont, label, kind));
    extra.append(other);
  }
  // 方法 3：自己選字型檔（所有瀏覽器）
  const pickBtn = h("label", { class: "btn small" }, t.pickFile);
  const input = h("input", { type: "file", accept: ".ttf,.otf,.ttc,.otc,font/ttf,font/otf,font/collection", class: "file-in" }) as HTMLInputElement;
  input.setAttribute("data-font-file", "");
  // 選到檔案就立刻開始讀：Safari 在 input 被移除後，已選的檔案就讀不到了
  input.addEventListener("change", () => { const f = input.files?.[0]; if (f) useFontFile(baseFont, label, f.arrayBuffer()); });
  pickBtn.append(input);
  extra.append(pickBtn, h("span", { class: "hint small" }, t.fontPrivacy));
  // 免費字型建議（中文字）：依原字型的風格
  if (han) {
    const list = h("span", { class: "hint small alt-fonts" }, t.altFontsIntro + " ");
    const r = region ?? (locale === "zh-CN" ? "SC" : "TC");
    const table = r === "JP" ? FREE_ALTERNATIVES_JP : r === "KR" ? FREE_ALTERNATIVES_KR : r === "SC" ? FREE_ALTERNATIVES_SC : FREE_ALTERNATIVES;
    // 當地名稱只在同一個語言的介面用（日文介面寫「源ノ明朝」、韓文介面寫「본명조」、中文介面寫「思源宋體」）
    const local = r === "JP" ? locale === "ja" : r === "KR" ? locale === "ko" : /^zh/.test(locale);
    table[kind ?? "sans"].forEach(([name, en, url], k) => {
      if (k) list.append("、");
      list.append(h("a", { href: url, target: "_blank", rel: "noopener" }, local ? name : en));
    });
    extra.append(list);
  }
  note.append(extra);
}

/**
 * 還沒允許讀取本機字型：瀏覽器會跳出詢問，等回答的這段時間說「請允許」，
 * 不要只寫「讀取中」（使用者沒看到詢問、或還沒回答時看起來像卡住）
 */
async function localFontsAsking(): Promise<boolean> {
  try { return (await navigator.permissions.query({ name: "local-fonts" as PermissionName })).state === "prompt"; } catch { return false; }
}
/** 列出電腦上已安裝的字型讓使用者挑（同風格的排前面），選了就用它補字（名稱不同，標示與原字型不同） */
async function chooseOtherLocalFont(extra: HTMLElement, btn: HTMLElement, baseFont: string, label: string, kind?: FontKind) {
  let fonts: LocalFontData[];
  const asking = await localFontsAsking();
  if (asking) status(t.localAsk, "info", true);
  try { fonts = await localFontApi!(); }
  catch { localFontTried.set(baseFont, "denied"); status(""); await updatePlan(); return; }
  if (asking) status("");
  if (!fonts.length) { localFontTried.set(baseFont, "denied"); await updatePlan(); return; }
  const byName = new Map<string, LocalFontData>();
  for (const f of fonts) if (!byName.has(f.fullName)) byName.set(f.fullName, f);
  const names = [...byName.keys()];
  const sameKind = (n: string) => (kind && fontKindOf([n]) === kind ? 0 : 1);
  names.sort((a, b) => sameKind(a) - sameKind(b) || a.localeCompare(b));
  const select = h("select", { class: "field", id: "otherLocalFont" }) as HTMLSelectElement;
  for (const n of names) select.append(h("option", { value: n }, n));
  const use = h("button", { type: "button", class: "btn small primary", id: "otherLocalUse" }, t.otherLocalUse);
  use.addEventListener("click", async () => {
    const f = byName.get(select.value);
    if (!f) return;
    try {
      await withBusy(t.readingLocal, async () => {
        const bytes = new Uint8Array(await (await f.blob()).arrayBuffer());
        await engine.registerFont(baseFont, bytes, { matchName: label });
        registeredFrom.set(baseFont, "local");
        status(t.otherLocalLoaded(f.fullName), "ok");
      });
    } catch (err) {
      status(t.localFailed(errText(err)), "error");
    }
    await updatePlan();
  });
  const box = h("span", { class: "other-local" });
  box.append(select, use);
  btn.replaceWith(box);
  void extra;
}

async function useFontFile(baseFont: string, label: string, data: Promise<ArrayBuffer>) {
  try {
    await withBusy(t.readingFile, async () => {
      const r = await engine.registerFont(baseFont, new Uint8Array(await data), { matchName: label });
      registeredFrom.set(baseFont, "file");
      status(r.exact ? t.fileExact(r.name) : t.fileMismatch(r.name, label), r.exact ? "ok" : "error");
    });
  } catch (err) {
    status(t.fileFailed(errText(err)), "error");
  }
  await updatePlan();
}

async function useLocalFont(baseFont: string, label: string) {
  try {
    await withBusy(t.readingLocal, async () => {
      let fonts: LocalFontData[];
      if (await localFontsAsking()) status(t.localAsk, "info", true);
      try { fonts = await localFontApi!(); }
      catch { localFontTried.set(baseFont, "denied"); return; }
      status(t.readingLocal);
      if (!fonts.length) { localFontTried.set(baseFont, "denied"); return; }
      const match = matchLocalFont(label, fonts);
      if (!match) { localFontTried.set(baseFont, "missing"); return; }
      const bytes = new Uint8Array(await (await match.blob()).arrayBuffer());
      await engine.registerFont(baseFont, bytes, { trustName: true, matchName: label });
      registeredFrom.set(baseFont, "local");
      status(t.localLoaded(match.fullName), "ok");
    });
  } catch (err) {
    status(t.localFailed(errText(err)), "error");
  }
  await updatePlan();
}
