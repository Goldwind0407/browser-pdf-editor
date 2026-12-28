// 產生各語言的靜態頁面：
//   /{語言}/                首頁（工具總覽）
//   /{語言}/{工具}/          每個已完成工具的頁面（例：/zh-tw/edit-pdf/）
//   /{語言}/privacy/、terms/
//   /{語言}/edit-pdf-text-same-font/  說明頁：改字為什麼會換字型、怎樣沿用原字型（scripts/i18n/guide.mjs）
// 英文在根目錄（/、/edit-pdf/ …）。設定 SITE_URL 時另外輸出 hreflang、canonical、sitemap.xml、robots.txt。
// 執行：node scripts/gen-pages.mjs（npm run dev / build 會自動執行）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LOCALES, CONTENT } from "./i18n/content.mjs";
import { TOOLS, CATEGORIES, SHELL, icon, toolText, NEXT } from "./i18n/tools.mjs";
import { TOOL_CONTENT } from "./i18n/tool-content.mjs";
import { GUIDE, GUIDE_SLUG } from "./i18n/guide.mjs";
import { ADS } from "./i18n/ads.mjs";
import { ADSENSE_CLIENT, ADSENSE_SLOT } from "./ads.config.mjs";
import { frenchUnits } from "../src/core/fr-units.mjs";
import { NOT_FOUND, NOT_FOUND_TOOLS } from "./i18n/not-found.mjs";
import { siteHeaders } from "./site-headers.mjs";
import { RELOAD_SCRIPT } from "./reload-script.mjs";

/** 首頁比較圖（e2e/before-after.spec.ts 產生，2 倍解析度）的顯示高度：讀 WebP 檔頭（VP8X）的實際大小 */
function figHeight(code) {
  const b = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "img", `before-after-${code.toLowerCase()}.webp`));
  if (b.toString("latin1", 12, 16) !== "VP8X") throw new Error(`before-after-${code}：不是預期的 WebP 格式，讀不到大小`);
  return Math.round((b.readUIntLE(27, 3) + 1) * 692 / (b.readUIntLE(24, 3) + 1));
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Cloudflare 建置時（Pages: CF_PAGES、Workers: WORKERS_CI）預設用正式網址；本機不設就不輸出 sitemap
const SITE = (process.env.SITE_URL || (process.env.CF_PAGES || process.env.WORKERS_CI ? "https://samefontpdf.com" : "")).replace(/\/$/, "");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// 去掉 HTML 標籤；區塊結尾補空白，避免標題和內文黏在一起
const strip = (s) => s.replace(/<\/(h\d|p|li)>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
/**
 * 隱私權、使用條款頁的頁面描述：取第一段內文（不含小標題），太長就在詞或標點處截斷加「…」，不從單字中間切開
 */
function docDesc(body, max = 155) {
  const t = strip(/<p[^>]*>([\s\S]*?)<\/p>/.exec(body)?.[1] ?? body);
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  const cut = Math.max(head.lastIndexOf(" "), ...["。", "，", "、", "；", ".", ",", ";"].map(c => head.lastIndexOf(c) + 1));
  return (cut > max * 0.6 ? head.slice(0, cut) : head).replace(/[\s,，、;；]+$/, "") + "…";
}
const READY = TOOLS.filter(t => t.ready);
// AdSense（scripts/ads.config.mjs）：沒設定發布商 ID 時完全不輸出任何廣告相關內容
if (ADSENSE_CLIENT && !/^ca-pub-\d{16}$/.test(ADSENSE_CLIENT)) throw new Error(`ADSENSE_CLIENT 格式不對：${ADSENSE_CLIENT}（應為 ca-pub- 加 16 位數字）`);
if (ADSENSE_SLOT && !/^\d+$/.test(ADSENSE_SLOT)) throw new Error(`ADSENSE_SLOT 應該只有數字：${ADSENSE_SLOT}`);
if (ADSENSE_CLIENT && !siteHeaders()["Content-Security-Policy"].includes("googlesyndication.com")) throw new Error("ADSENSE_CLIENT 已設定，但 public/_headers 的 Content-Security-Policy 沒有允許 Google 的來源：廣告會被擋掉，要先加上");
const adsHead = ADSENSE_CLIENT ? `    <meta name="google-adsense-account" content="${ADSENSE_CLIENT}" />
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>
` : "";
/** 廣告位置（有發布商 ID 和廣告單元才輸出）；放在說明內容之後，不在編輯畫面裡 */
const adSlot = (loc) => ADSENSE_CLIENT && ADSENSE_SLOT ? `      <aside class="wrap ad-slot" aria-label="${esc(ADS[loc.code].label)}"><p class="ad-label">${ADS[loc.code].label}</p><ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT}" data-ad-format="auto" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></aside>
` : "";
/** 隱私權政策：有廣告時把「本網站沒有廣告…」換成廣告說明 */
const privacyText = (loc, body) => body.replace(/<!--noads-->([\s\S]*?)<!--\/noads-->/, (_, noAds) => ADSENSE_CLIENT ? ADS[loc.code].privacy : noAds);
// 每個工具頁操作區載入後的實測高度（電腦、手機），用來先佔位置；由 e2e/measure-heights.spec.ts 產生
const APP_HEIGHTS = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/i18n/app-heights.json"), "utf8")).heights;
const appHeight = (loc, slug) => {
  const h = APP_HEIGHTS[`${loc.dir.replace("/", "") || "en"}/${slug}`];
  return h ? `--ph-d:${h[0]}px;--ph-m:${h[1]}px` : "";
};

/** 找不到網頁時的頁面（wrangler.jsonc 的 not_found_handling）：不放進 sitemap、不讓搜尋引擎收錄 */
const NOT_FOUND_PAGE = "404";

/** 頁面代號 → 網址：index（首頁）、privacy、terms、或工具 slug；404 頁換語言時到那個語言的首頁 */
function url(loc, page) {
  if (page === "index" || page === NOT_FOUND_PAGE) return `/${loc.dir}`;
  return `/${loc.dir}${page}/`;
}
/** 頁面代號 → 輸出檔案路徑 */
function file(loc, page) {
  if (page === "index") return path.join(ROOT, loc.dir, "index.html");
  if (page === NOT_FOUND_PAGE) return path.join(ROOT, loc.dir, "404.html");
  return path.join(ROOT, loc.dir, page, "index.html");
}

function alternates(page) {
  if (!SITE || page === NOT_FOUND_PAGE) return "";
  const links = LOCALES.map(l => `    <link rel="alternate" hreflang="${l.html}" href="${SITE}${url(l, page)}" />`);
  links.push(`    <link rel="alternate" hreflang="x-default" href="${SITE}${url(LOCALES[0], page)}" />`);
  return links.join("\n") + "\n";
}

function head(loc, page, title, desc, extra = "") {
  return `<!doctype html>
<html lang="${loc.html}" data-locale="${loc.code}" data-base="/${loc.dir}">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/icon-512.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}" />
${page === NOT_FOUND_PAGE ? `    <meta name="robots" content="noindex" />\n` : SITE ? `    <link rel="canonical" href="${SITE}${url(loc, page)}" />\n` : ""}${alternates(page)}    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:locale" content="${loc.og}" />
${LOCALES.filter(l => l !== loc).map(l => `    <meta property="og:locale:alternate" content="${l.og}" />`).join("\n")}
    <meta name="theme-color" content="#4f46e5" />
    <script>try{var t=localStorage.getItem("sfp-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>
    <script>${RELOAD_SCRIPT}</script>
${adsHead}${extra}  </head>`;
}

const LOGO = `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--primary)"/><path d="M10 8h8l5 5v11a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z" fill="#fff"/><path d="M18 8v5h5" fill="none" stroke="var(--primary)" stroke-width="1.6"/><path d="M11.5 19.5l3 3 6-6" fill="none" stroke="var(--primary)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const GLOBE = `<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`;
const SHIELD = `<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>`;

// 外觀選單圖示：跟隨系統／淺色／深色（頁首依目前設定只顯示其中一個）
const THEME_ICONS = {
  system: `<svg class="ico th-system" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>`,
  light: `<svg class="ico th-light" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  dark: `<svg class="ico th-dark" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`,
};

function header(loc, page) {
  const s = SHELL[loc.code];
  const menu = CATEGORIES.map(cat => {
    const items = READY.filter(t => t.cat === cat);
    if (!items.length) return "";
    return `<div class="menu-col"><p class="menu-cat">${s.cats[cat]}</p>${items.map(t => {
      const tt = toolText(loc.code, t.slug);
      return `<a href="${url(loc, t.slug)}"${t.slug === page ? ' aria-current="page"' : ""}>${icon(t.icon, 18)}<span>${tt.name}</span></a>`;
    }).join("")}</div>`;
  }).join("");
  const langs = LOCALES.map(l => l === loc
    ? `<li><span aria-current="true">${l.name}</span></li>`
    : `<li><a href="${url(l, page)}" hreflang="${l.html}" lang="${l.html}">${l.name}</a></li>`).join("");
  return `    <header class="site-header">
      <div class="wrap header-in">
        <a class="brand" href="${url(loc, "index")}">${LOGO}<span>${s.site}</span></a>
        <details class="dropdown tools-menu"><summary>${s.allTools}<span class="caret"></span></summary><div class="dropdown-panel menu-panel">${menu}</div></details>
        <span class="privacy-pill">${SHIELD}${s.badges[0]}</span>
        <details class="dropdown theme-menu"><summary aria-label="${s.theme}" title="${s.theme}">${THEME_ICONS.system}${THEME_ICONS.light}${THEME_ICONS.dark}<span class="caret"></span></summary><ul class="dropdown-panel themes">${["system", "light", "dark"].map(k => `<li><button type="button" data-theme-choice="${k}">${THEME_ICONS[k]}<span>${s["theme" + k[0].toUpperCase() + k.slice(1)]}</span></button></li>`).join("")}</ul></details>
        <details class="dropdown lang-menu"><summary>${GLOBE}<span class="lang-name">${loc.name}</span><span class="caret"></span></summary><ul class="dropdown-panel langs">${langs}</ul></details>
      </div>
    </header>`;
}

function footer(loc, page) {
  const c = CONTENT[loc.code];
  const s = SHELL[loc.code];
  const langs = LOCALES.map(l => l === loc
    ? `<span aria-current="true">${l.name}</span>`
    : `<a href="${url(l, page)}" hreflang="${l.html}" lang="${l.html}">${l.name}</a>`).join("");
  return `    <footer class="site-footer">
      <div class="wrap">
        <div class="footer-brand">${LOGO}<span>${s.site}</span></div>
        <nav aria-label="links">
          <a href="${url(loc, "privacy")}">${c.privacy}</a>
          <a href="${url(loc, "terms")}">${c.terms}</a>
          <a href="/source.zip">${c.source}</a>
          <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF" data-feedback>${c.feedback}</a>
        </nav>
        <nav class="footer-langs" aria-label="${esc(c.langLabel)}">${langs}</nav>
        <p class="credits">${c.credits}</p>
      </div>
    </footer>`;
}

/** 頁面的程式：這個語言的介面文字＋入口（只下載自己語言的那一份，見 src/i18n/index.ts） */
const pageScripts = (loc, entry) =>
  `<script type="module" src="/src/i18n/strings/${loc.code}.ts"></script>\n    <script type="module" src="/src/${entry}.ts"></script>`;

function toolCard(loc, t) {
  const tt = toolText(loc.code, t.slug);
  return `<a class="tool-card cat-${t.cat}" data-slug="${t.slug}" href="${url(loc, t.slug)}"><span class="tool-ico">${icon(t.icon)}</span><span class="tool-name">${tt.name}</span><span class="tool-desc">${tt.desc}</span></a>`;
}

// 搜尋引擎網站管理工具的擁有權驗證（只看首頁）
const SITE_VERIFY = [
  '<meta name="naver-site-verification" content="82627f60e64f36ae379ff020f438651a4c295358" />', // Naver Search Advisor
];

function homePage(loc) {
  const s = SHELL[loc.code];
  const ld = { "@context": "https://schema.org", "@type": "WebSite", name: s.site, description: s.metaDesc, inLanguage: loc.html };
  const groups = CATEGORIES.map(cat => {
    const items = READY.filter(t => t.cat === cat);
    if (!items.length) return "";
    return `      <section class="tool-group"><h2>${s.cats[cat]}</h2><div class="tool-grid">${items.map(t => toolCard(loc, t)).join("")}</div></section>`;
  }).join("\n");
  return `${head(loc, "index", s.metaTitle, s.metaDesc, `${SITE_VERIFY.map(m => `    ${m}\n`).join("")}    <script type="application/ld+json">${JSON.stringify(ld)}</script>\n`)}
  <body class="page-home">
${header(loc, "index")}
    <main>
      <section class="hero">
        <div class="wrap">
          <h1>${s.homeTitle}</h1>
          <p class="hero-sub">${s.homeSub}</p>
          <ul class="badges">${s.badges.map(b => `<li>${SHIELD}${b}</li>`).join("")}</ul>
          <div class="home-drop" id="homeDrop" data-nfiles="${esc(s.nFiles)}">
            <div class="home-zone" id="homeZone">
              <span class="home-zone-ico" aria-hidden="true">${icon("doc", 44)}</span>
              <label class="btn primary big">${s.dropBtn}<input type="file" id="homeFile" multiple accept="application/pdf,.pdf,image/*" hidden></label>
              <p class="drop-title">${s.dropTitle}</p>
              <p class="drop-note">${s.dropNote}</p>
            </div>
            <div class="home-pick" id="homePick" hidden>
              <p class="home-pick-head"><strong id="homeFiles"></strong> <button type="button" class="link" id="homeAnother">${s.another}</button></p>
              <h2>${s.pickTool}</h2>
              <div class="tool-grid" id="homeTools"></div>
            </div>
          </div>
        </div>
      </section>
      <section class="feature-edit">
        <div class="wrap feature-in">
          <div class="feature-text">
            <h2>${s.featTitle}</h2>
            <p>${s.featText}</p>
            <ul class="feature-points">${s.featPoints.map(x => `<li>${x}</li>`).join("")}</ul>
            <a class="btn primary big" href="${url(loc, "edit-pdf")}">${icon("edit", 20)}${s.featCta}</a>
            <p class="guide-link"><a href="${url(loc, GUIDE_SLUG)}">${GUIDE[loc.code].link} →</a></p>
          </div>
          <figure class="feature-figure"><img src="/img/before-after-${loc.code.toLowerCase()}.webp" width="692" height="${figHeight(loc.code)}" alt="${esc(s.featAlt)}" loading="lazy"><figcaption>${s.featAlt}</figcaption></figure>
        </div>
      </section>
      <div class="wrap tools-wrap">
${groups}
      </div>
${adSlot(loc)}    </main>
${footer(loc, "index")}
    ${pageScripts(loc, "home")}
  </body>
</html>
`;
}

/** 工具頁的說明內容：編輯器沿用原本的長版內容，其他工具用 tool-content.mjs */
function toolArticle(loc, slug) {
  const c = CONTENT[loc.code];
  if (slug === "edit-pdf") {
    return {
      title: c.metaTitle, desc: c.metaDesc,
      stepsTitle: c.stepsTitle, steps: c.steps, featuresTitle: c.featuresTitle, features: c.features,
      faqTitle: c.faqTitle, faq: c.faq, notice: { title: c.noticeTitle, body: c.notice.replace("{terms}", url(loc, "terms")) },
    };
  }
  const lc = TOOL_CONTENT[loc.code];
  const tc = lc?.tools?.[slug];
  const tt = toolText(loc.code, slug);
  return {
    title: tc ? `${tc.title} | ${SHELL[loc.code].site}` : `${tt.name} – ${SHELL[loc.code].site}`, desc: tc?.desc ?? tt.desc,
    stepsTitle: lc?.stepsTitle?.(tt.name), steps: tc?.steps ?? [], featuresTitle: null, features: [],
    // 個別工具另外寫的說明段落（[小標題, HTML]）；{url:頁面} 換成同語言那一頁的網址
    more: (tc?.more ?? []).map(([h, body]) => [h, body.replace(/\{url:([\w-]+)\}/g, (_, p) => url(loc, p))]),
    faqTitle: c.faqTitle, faq: tc ? [...tc.faq, ...(lc.common ?? [])] : [], notice: null,
  };
}

function toolPage(loc, t) {
  const s = SHELL[loc.code];
  const tt = toolText(loc.code, t.slug);
  const a = toolArticle(loc, t.slug);
  const ld = [{ "@context": "https://schema.org", "@type": "WebApplication", name: tt.name, applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any (Web browser)", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, description: a.desc, inLanguage: loc.html }];
  if (a.faq.length) ld.push({ "@context": "https://schema.org", "@type": "FAQPage", inLanguage: loc.html,
    mainEntity: a.faq.map(([q, ans]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: strip(ans) } })) });
  const next = (NEXT[t.slug] ?? []).map(sl => READY.find(x => x.slug === sl)).filter(Boolean);
  const related = [...next, ...READY.filter(x => x.slug !== t.slug && !next.includes(x))].slice(0, 8);
  // 結果畫面「接著處理」用的卡片（前端複製這個 template）
  const nextTpl = next.length ? `<template id="next-tools"><section class="next-tools"><h3>${s.next}</h3><div class="next-grid">${next.map(x => toolCard(loc, x)).join("")}</div></section></template>` : "";
  const sections = [
    a.steps.length ? `<section><h2>${a.stepsTitle}</h2><ol class="steps">${a.steps.map(x => `<li>${x}</li>`).join("")}</ol></section>` : "",
    ...(a.more ?? []).map(([h, body]) => `<section><h2>${h}</h2>${body}</section>`),
    a.features.length ? `<section><h2>${a.featuresTitle}</h2><ul class="features">${a.features.map(x => `<li>${x}</li>`).join("")}</ul></section>` : "",
    a.faq.length ? `<section><h2>${a.faqTitle}</h2>${a.faq.map(([q, ans]) => `<details><summary>${q}</summary><p>${ans}</p></details>`).join("")}</section>` : "",
    t.slug === "edit-pdf" ? `<p class="guide-link"><a href="${url(loc, GUIDE_SLUG)}">${GUIDE[loc.code].link} →</a></p>` : "",
    a.notice ? `<section class="notice"><h2>${a.notice.title}</h2><p>${a.notice.body}</p></section>` : "",
  ].filter(Boolean).join("\n        ");
  return `${head(loc, t.slug, a.title, a.desc, ld.map(o => `    <script type="application/ld+json">${JSON.stringify(o)}</script>\n`).join(""))}
  <body class="page-tool tool-${t.slug}">
${header(loc, t.slug)}
    <main>
      <section class="tool-hero">
        <div class="wrap">
          <span class="tool-hero-ico cat-${t.cat}">${icon(t.icon, 28)}</span>
          <div><h1>${tt.name}</h1><p>${tt.desc}</p></div>
        </div>
      </section>
      <div class="wrap workspace-wrap"><div id="app" data-tool="${t.slug}"><div class="drop app-loading" style="${appHeight(loc, t.slug)}" aria-busy="true"><span class="spinner" aria-hidden="true"></span></div></div>${nextTpl}</div>
      <article class="wrap content">
        ${sections}
      </article>
${adSlot(loc)}      ${related.length ? `<section class="wrap related"><h2>${s.related}</h2><div class="tool-grid">${related.map(x => toolCard(loc, x)).join("")}</div></section>` : ""}
    </main>
${footer(loc, t.slug)}
    ${pageScripts(loc, "main")}
  </body>
</html>
`;
}

function docPage(loc, page) {
  const c = CONTENT[loc.code];
  const title = page === "privacy" ? c.privacy : c.terms;
  const body = page === "privacy" ? privacyText(loc, c.privacyBody) : c.termsBody;
  return `${head(loc, page, `${title} – ${SHELL[loc.code].site}`, docDesc(body))}
  <body class="page-doc">
${header(loc, page)}
    <main class="wrap doc">
      <h1>${title}</h1>
      <p class="meta">${c.updated}</p>
      ${body}
    </main>
${footer(loc, page)}
    ${pageScripts(loc, "home")}
  </body>
</html>
`;
}

/** 說明頁：為什麼改字會換字型、SameFontPDF 怎麼沿用原字型（附首頁的比較圖） */
function guidePage(loc) {
  const g = GUIDE[loc.code];
  const s = SHELL[loc.code];
  const ld = { "@context": "https://schema.org", "@type": "Article", headline: g.h1, description: g.metaDesc, inLanguage: loc.html,
    author: { "@type": "Organization", name: s.site }, publisher: { "@type": "Organization", name: s.site } };
  return `${head(loc, GUIDE_SLUG, g.metaTitle, g.metaDesc, `    <script type="application/ld+json">${JSON.stringify(ld)}</script>\n`)}
  <body class="page-doc page-guide">
${header(loc, GUIDE_SLUG)}
    <main class="wrap doc">
      <h1>${g.h1}</h1>
      <p class="lead">${g.intro}</p>
      <figure class="guide-figure"><img src="/img/before-after-${loc.code.toLowerCase()}.webp" width="692" height="${figHeight(loc.code)}" alt="${esc(s.featAlt)}"><figcaption>${s.featAlt}</figcaption></figure>
${g.sections.map(([h, body]) => `      <h2>${h}</h2>\n      ${body}`).join("\n")}
      <p class="guide-cta"><a class="btn primary big" href="${url(loc, "edit-pdf")}">${icon("edit", 20)}${g.cta}</a></p>
      <h2>${g.noticeTitle}</h2>
      <p>${g.notice.replace("{terms}", url(loc, "terms"))}</p>
    </main>
${adSlot(loc)}${footer(loc, GUIDE_SLUG)}
    ${pageScripts(loc, "home")}
  </body>
</html>
`;
}

/** 找不到網頁：說明＋回首頁＋常用工具（以前是全白的空頁） */
function notFoundPage(loc) {
  const n = NOT_FOUND[loc.code];
  const tools = NOT_FOUND_TOOLS.map(sl => READY.find(t => t.slug === sl)).filter(Boolean);
  return `${head(loc, NOT_FOUND_PAGE, `${n.title} – ${SHELL[loc.code].site}`, n.text)}
  <body class="page-doc page-404">
${header(loc, NOT_FOUND_PAGE)}
    <main>
      <section class="wrap doc">
        <h1>${n.title}</h1>
        <p class="lead">${n.text}</p>
        <p><a class="btn primary big" href="${url(loc, "index")}">${n.home}</a></p>
      </section>
      <section class="wrap related"><h2>${n.tools}</h2><div class="tool-grid">${tools.map(t => toolCard(loc, t)).join("")}</div></section>
    </main>
${footer(loc, NOT_FOUND_PAGE)}
    ${pageScripts(loc, "home")}
  </body>
</html>
`;
}

/** 所有要產生的頁面代號（Vite 也用這份清單決定打包入口） */
export const PAGES = ["index", "privacy", "terms", GUIDE_SLUG, ...READY.map(t => t.slug)];
export const pageFiles = () => LOCALES.flatMap(loc => [...PAGES, NOT_FOUND_PAGE].map(p => path.relative(ROOT, file(loc, p)).replace(/\\/g, "/")));

/** 一頁的完整 HTML（法文：數字和單位之間不換行，見 src/core/fr-units.mjs） */
export function renderPage(loc, page) {
  const html = page === "index" ? homePage(loc)
    : page === "privacy" || page === "terms" ? docPage(loc, page)
    : page === GUIDE_SLUG ? guidePage(loc)
    : page === NOT_FOUND_PAGE ? notFoundPage(loc)
    : toolPage(loc, TOOLS.find(t => t.slug === page));
  return loc.code === "fr" ? frenchUnits(html) : html;
}

function main() {
  const written = [];
  for (const loc of LOCALES) {
    for (const page of [...PAGES, NOT_FOUND_PAGE]) {
      const html = renderPage(loc, page);
      const f = file(loc, page);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, html);
      written.push(f);
    }
  }
  // ads.txt：Google 用來確認廣告是這個網站授權的（f08c47fec0942fa0 是 Google 的固定識別碼）
  const adsTxt = path.join(ROOT, "public/ads.txt");
  if (ADSENSE_CLIENT) fs.writeFileSync(adsTxt, `google.com, ${ADSENSE_CLIENT.replace("ca-", "")}, DIRECT, f08c47fec0942fa0\n`);
  else fs.rmSync(adsTxt, { force: true });
  if (SITE) {
    const entries = PAGES.flatMap(page => LOCALES.map(loc => `  <url>
    <loc>${SITE}${url(loc, page)}</loc>
${LOCALES.map(l => `    <xhtml:link rel="alternate" hreflang="${l.html}" href="${SITE}${url(l, page)}"/>`).join("\n")}
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${url(LOCALES[0], page)}"/>
  </url>`));
    fs.writeFileSync(path.join(ROOT, "public/sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join("\n")}
</urlset>
`);
    fs.writeFileSync(path.join(ROOT, "public/robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
  }
  console.log(`generated ${written.length} pages${SITE ? ` + sitemap for ${SITE}` : " (set SITE_URL to add hreflang/canonical/sitemap)"}`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
