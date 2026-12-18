// 每一頁都會載入的共用行為：頂部下拉選單、語言建議提示條。
import { UI, type LocaleCode } from "./i18n/ui";
import { HANDOFF_PARAM, languageCarry, putHandoff, sweepStaleHandoff } from "./handoff";

const locale = ((document.documentElement.dataset.locale as LocaleCode) in UI ? document.documentElement.dataset.locale : "en") as LocaleCode;
const t = UI[locale];

// ---------- 下拉選單：點外面或按 Esc 關閉，同時只開一個 ----------
const dropdowns = [...document.querySelectorAll<HTMLDetailsElement>("details.dropdown")];
dropdowns.forEach(d => d.addEventListener("toggle", () => {
  if (!d.open) return;
  dropdowns.forEach(o => { if (o !== d) o.open = false; });
  // 展開的選單不要超出畫面右邊（葡文等較長的語言在 800–900 px 寬會多出橫向捲軸）
  const panel = d.querySelector<HTMLElement>(".dropdown-panel");
  if (!panel || getComputedStyle(panel).position === "fixed") return;
  panel.style.marginLeft = "";
  const over = panel.getBoundingClientRect().right - (document.documentElement.clientWidth - 12);
  if (over > 0) panel.style.marginLeft = `${-over}px`;
}));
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
    yes.hreflang = want;
    yes.textContent = t.suggestYes;
    const no = document.createElement("button");
    no.type = "button";
    no.className = "btn small";
    no.textContent = t.suggestNo;
    yes.addEventListener("click", (e) => { store.set(want); keepWork(e, yes); });
    no.addEventListener("click", () => { store.set(current); bar.remove(); window.dispatchEvent(new Event("sfp-layout")); });
    bar.append(msg, yes, no);
    document.body.append(bar);
    window.dispatchEvent(new Event("sfp-layout")); // 工具頁的側欄讓出位置給提示
    return;
  }
}
/** 換語言時，編輯中的檔案（含還沒下載的修改）一起帶到新語言的同一頁，不會不見 */
function keepWork(e: MouseEvent, a: HTMLAnchorElement) {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  const files = languageCarry();
  if (!files) return;
  e.preventDefault();
  files.then(putHandoff, () => false).then(ok => {
    const u = new URL(a.href, location.href);
    // 存不了（例如部分私密模式）就照常換頁：編輯器離開前的提醒仍然有效
    if (ok) { u.searchParams.set(HANDOFF_PARAM, "1"); window.dispatchEvent(new Event("sfp-carried")); }
    location.href = u.pathname + u.search + u.hash;
  });
}
document.querySelectorAll<HTMLAnchorElement>(".langs a[hreflang], .footer-langs a[hreflang]").forEach(a => a.addEventListener("click", (e) => { store.set(a.hreflang); keepWork(e, a); }));
suggestLanguage();
// 清掉放太久、沒被取走的暫存檔案（見 handoff.ts）
void sweepStaleHandoff();

// ---------- 意見回饋：網站沒有後端，用 email（＋GitHub）收意見 ----------
// 不送出任何東西：按「寫信」只是打開使用者自己的郵件程式，內容預先填好、使用者看過才寄。
// 預填的只有工具名稱、語言、瀏覽器、最後一個錯誤訊息；不含檔案內容。
export const FEEDBACK_EMAIL = "feedback@samefontpdf.com";
const GITHUB_ISSUES = "https://github.com/Goldwind0407/browser-pdf-editor/issues/new";
let lastError = "";
// 兩種狀態提示（工具頁、編輯器）都寫在 #status；看到錯誤就記下來，回饋時附上
new MutationObserver(() => {
  const el = document.getElementById("status");
  if (el?.classList.contains("error") && el.textContent?.trim()) lastError = el.textContent.trim();
}).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });

function browserName(): string {
  const ua = navigator.userAgent;
  const m = /(Edg|OPR|Firefox|SamsungBrowser|Chrome|CriOS|FxiOS|Version)\/([\d.]+)/.exec(ua);
  const name = !m ? "?" : m[1] === "Edg" ? "Edge" : m[1] === "OPR" ? "Opera" : m[1] === "Version" ? "Safari" : m[1] === "CriOS" ? "Chrome iOS" : m[1] === "FxiOS" ? "Firefox iOS" : m[1];
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "?";
  return `${name} ${m?.[2]?.split(".")[0] ?? ""} / ${os}`.trim();
}
function feedbackContext(): string[] {
  const tool = document.getElementById("app")?.dataset.tool ?? (location.pathname.replace(/\/$/, "").split("/").pop() || "home");
  const plan = document.getElementById("planNote")?.textContent?.trim();
  return [
    `Tool: ${tool}`,
    `Page: ${location.pathname}`,
    `Language: ${locale}`,
    `Browser: ${browserName()}`,
    `Screen: ${window.innerWidth}×${window.innerHeight}`,
    ...(lastError ? [`Last error: ${lastError}`] : []),
    ...(plan ? [`Font note: ${plan}`] : []),
  ];
}
function openFeedback() {
  const ctx = feedbackContext();
  const tool = ctx[0].slice(6);
  const subject = `SameFontPDF: ${tool}`;
  const body = `${t.fbAsk}\n\n\n\n----\n${t.fbInfo}\n${ctx.join("\n")}\n`;
  const mailto = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  // GitHub 的回報是公開的：不帶錯誤訊息與字型提示（可能含文件裡的字或檔名），只帶工具與瀏覽器
  const pub = ctx.filter(l => !/^(Last error|Font note):/.test(l));
  const ghBody = `${t.fbAsk}\n\n\n\n----\n${pub.join("\n")}\n`;
  const gh = `${GITHUB_ISSUES}?title=${encodeURIComponent(subject + " — ")}&body=${encodeURIComponent(ghBody)}`;

  const dlg = document.createElement("dialog");
  dlg.className = "fb-dialog";
  dlg.id = "feedbackDialog";
  dlg.setAttribute("aria-labelledby", "fbTitle");
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string>, ...kids: (Node | string)[]) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  const addr = el("code", { class: "fb-addr", id: "fbAddr" }, FEEDBACK_EMAIL);
  const copy = el("button", { type: "button", class: "btn small", id: "fbCopy" }, t.fbCopy);
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(FEEDBACK_EMAIL); copy.textContent = t.fbCopied; }
    catch { getSelection()?.selectAllChildren(addr); }
  });
  const close = el("button", { type: "button", class: "fb-close", "aria-label": t.fbClose }, "×");
  close.addEventListener("click", () => dlg.close());
  const inner = el("div", { class: "fb-body" });
  dlg.append(inner);
  inner.append(
    close,
    el("h2", { id: "fbTitle" }, t.fbTitle),
    el("p", {}, t.fbIntro),
    el("div", { class: "fb-row" }, addr, copy),
    el("a", { class: "btn primary", id: "fbWrite", href: mailto }, t.fbWrite),
    el("a", { class: "fb-gh", id: "fbGithub", href: gh, target: "_blank", rel: "noopener" }, t.fbGithub),
    el("p", { class: "hint small" }, t.fbNote),
  );
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // 點背景關閉
  document.body.append(dlg);
  dlg.showModal();
}
// 頁尾的連結本身就是 mailto（沒有 JavaScript 也能用）；有 JavaScript 時改開視窗
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest?.("[data-feedback]");
  if (!a || typeof HTMLDialogElement !== "function") return;
  e.preventDefault();
  openFeedback();
});

// ---------- 外觀：跟隨系統／淺色／深色（頁首選單；<head> 的小段程式在畫面出來前就套用，不會先閃一下） ----------
const THEME_KEY = "sfp-theme";
function applyTheme(choice: string) {
  if (choice === "light" || choice === "dark") document.documentElement.dataset.theme = choice;
  else delete document.documentElement.dataset.theme;
  document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.themeChoice === (choice || "system"))));
}
applyTheme(document.documentElement.dataset.theme ?? "system");
document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach(b => b.addEventListener("click", () => {
  const choice = b.dataset.themeChoice!;
  try { if (choice === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, choice); } catch { /* 無痕模式：只套用這一頁 */ }
  applyTheme(choice);
  b.closest("details")?.removeAttribute("open");
}));
