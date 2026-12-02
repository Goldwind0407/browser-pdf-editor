// 每一頁都會載入的共用行為：頂部下拉選單、語言建議提示條。
import { UI, type LocaleCode } from "./i18n/ui";

const locale = ((document.documentElement.dataset.locale as LocaleCode) in UI ? document.documentElement.dataset.locale : "en") as LocaleCode;
const t = UI[locale];

// ---------- 下拉選單：點外面或按 Esc 關閉，同時只開一個 ----------
const dropdowns = [...document.querySelectorAll<HTMLDetailsElement>("details.dropdown")];
dropdowns.forEach(d => d.addEventListener("toggle", () => { if (d.open) dropdowns.forEach(o => { if (o !== d) o.open = false; }); }));
document.addEventListener("click", (e) => {
  for (const d of dropdowns) if (d.open && !d.contains(e.target as Node)) d.open = false;
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") dropdowns.forEach(d => (d.open = false)); });

// ---------- 語言建議（不自動轉址，對 SEO 友善） ----------
const LANG_KEY = "pdfedit-lang-choice";
const store = {
  get: () => { try { return localStorage.getItem(LANG_KEY); } catch { return null; } },
  set: (v: string) => { try { localStorage.setItem(LANG_KEY, v); } catch { /* 無痕模式等 */ } },
};
/** 瀏覽器語言 → 本站頁面的 html lang */
function siteLangFor(nav: string): string | null {
  const n = nav.toLowerCase();
  if (/^zh-(tw|hk|mo|hant)/.test(n)) return "zh-Hant-TW";
  if (n.startsWith("zh")) return "zh-Hans-CN";
  for (const p of ["ja", "ko", "es", "de", "fr", "en"]) if (n === p || n.startsWith(p + "-")) return p;
  if (n.startsWith("pt")) return "pt-BR";
  return null;
}
function suggestLanguage() {
  if (store.get()) return;
  const current = document.documentElement.lang;
  for (const nav of navigator.languages ?? [navigator.language]) {
    const want = siteLangFor(nav);
    if (!want) continue;
    if (want === current) return;
    const link = document.querySelector<HTMLAnchorElement>(`.langs a[hreflang="${want}"]`);
    if (!link) return;
    const bar = document.createElement("div");
    bar.id = "langSuggest";
    bar.className = "lang-suggest";
    const msg = document.createElement("span");
    msg.lang = want;
    msg.textContent = t.suggest(link.textContent ?? want);
    const yes = document.createElement("a");
    yes.href = link.getAttribute("href")!;
    yes.className = "btn small primary";
    yes.lang = want;
    yes.textContent = t.suggestYes;
    const no = document.createElement("button");
    no.type = "button";
    no.className = "btn small";
    no.textContent = t.suggestNo;
    yes.addEventListener("click", () => store.set(want));
    no.addEventListener("click", () => { store.set(current); bar.remove(); });
    bar.append(msg, yes, no);
    document.body.prepend(bar);
    return;
  }
}
document.querySelectorAll<HTMLAnchorElement>(".langs a[hreflang], .footer-langs a[hreflang]").forEach(a => a.addEventListener("click", () => store.set(a.hreflang)));
suggestLanguage();
