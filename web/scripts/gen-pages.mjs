// 產生各語言的靜態頁面：/index.html（英文，預設）、/zh-tw/index.html …，以及各自的 privacy.html、terms.html。
// 設定環境變數 SITE_URL（例如 https://example.com）時，另外輸出 hreflang、canonical、sitemap.xml、robots.txt。
// 執行：node scripts/gen-pages.mjs（npm run dev / build 會自動執行）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LOCALES, CONTENT } from "./i18n/content.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// 去掉 HTML 標籤；區塊結尾補空白，避免標題和內文黏在一起
const strip = (s) => s.replace(/<\/(h\d|p|li)>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const PAGES = { index: "", privacy: "privacy.html", terms: "terms.html" };
const url = (loc, page) => `/${loc.dir}${PAGES[page]}`;

function alternates(page) {
  if (!SITE) return "";
  const links = LOCALES.map(l => `    <link rel="alternate" hreflang="${l.html}" href="${SITE}${url(l, page)}" />`);
  links.push(`    <link rel="alternate" hreflang="x-default" href="${SITE}${url(LOCALES[0], page)}" />`);
  return links.join("\n") + "\n";
}

function head(loc, page, title, desc, extra = "") {
  const c = CONTENT[loc.code];
  return `<!doctype html>
<html lang="${loc.html}" data-locale="${loc.code}" data-base="/${loc.dir}">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}" />
${SITE ? `    <link rel="canonical" href="${SITE}${url(loc, page)}" />\n` : ""}${alternates(page)}    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(page === "index" ? c.ogDesc : desc)}" />
    <meta property="og:locale" content="${loc.og}" />
${LOCALES.filter(l => l !== loc).map(l => `    <meta property="og:locale:alternate" content="${l.og}" />`).join("\n")}
    <meta name="theme-color" content="#2563eb" />
${extra}  </head>`;
}

function footer(loc, page) {
  const c = CONTENT[loc.code];
  const langs = LOCALES.map(l => l === loc
    ? `<span aria-current="true">${l.name}</span>`
    : `<a href="${url(l, page)}" hreflang="${l.html}" lang="${l.html}">${l.name}</a>`).join("");
  return `    <footer class="site-footer">
      <nav aria-label="links">
        <a href="${url(loc, "privacy")}">${c.privacy}</a>
        <a href="${url(loc, "terms")}">${c.terms}</a>
        <a href="/source.zip">${c.source}</a>
      </nav>
      <nav class="langs" aria-label="${esc(c.langLabel)}">${langs}</nav>
      <p>${c.credits}</p>
    </footer>`;
}

function indexPage(loc) {
  const c = CONTENT[loc.code];
  const ld = [
    { "@context": "https://schema.org", "@type": "WebApplication", name: strip(c.metaTitle.split(" – ")[0]), applicationCategory: "UtilitiesApplication",
      operatingSystem: "Any (Web browser)", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" }, description: c.metaDesc, inLanguage: loc.html },
    { "@context": "https://schema.org", "@type": "FAQPage", inLanguage: loc.html,
      mainEntity: c.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: strip(a) } })) },
  ];
  const extra = ld.map(o => `    <script type="application/ld+json">${JSON.stringify(o)}</script>\n`).join("");
  return `${head(loc, "index", c.metaTitle, c.metaDesc, extra)}
  <body>
    <div id="app"></div>

    <article class="content">
      <section>
        <h2>${c.stepsTitle}</h2>
        <ol class="steps">${c.steps.map(s => `<li>${s}</li>`).join("")}</ol>
      </section>
      <section>
        <h2>${c.featuresTitle}</h2>
        <ul class="features">${c.features.map(s => `<li>${s}</li>`).join("")}</ul>
      </section>
      <section>
        <h2>${c.faqTitle}</h2>
${c.faq.map(([q, a]) => `        <details><summary>${q}</summary><p>${a}</p></details>`).join("\n")}
      </section>
      <section class="notice">
        <h2>${c.noticeTitle}</h2>
        <p>${c.notice.replace("{terms}", url(loc, "terms"))}</p>
      </section>
    </article>

${footer(loc, "index")}
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`;
}

function docPage(loc, page) {
  const c = CONTENT[loc.code];
  const title = page === "privacy" ? c.privacy : c.terms;
  const body = page === "privacy" ? c.privacyBody : c.termsBody;
  return `${head(loc, page, `${title} – ${strip(c.metaTitle.split(" – ")[0])}`, strip(body).slice(0, 150).replace(/\s+/g, " ").trim(),
    `    <link rel="stylesheet" href="/src/pages.css" />\n`)}
  <body>
    <main class="doc">
      <p><a href="${url(loc, "index")}">${c.back}</a></p>
      <h1>${title}</h1>
      <p class="meta">${c.updated}</p>
      ${body}
    </main>
${footer(loc, page)}
  </body>
</html>
`;
}

const written = [];
for (const loc of LOCALES) {
  const dir = path.join(ROOT, loc.dir);
  fs.mkdirSync(dir, { recursive: true });
  for (const [page, html] of [["index.html", indexPage(loc)], ["privacy.html", docPage(loc, "privacy")], ["terms.html", docPage(loc, "terms")]]) {
    fs.writeFileSync(path.join(dir, page), html);
    written.push(path.join(loc.dir, page).replace(/\\/g, "/"));
  }
}

if (SITE) {
  const entries = Object.keys(PAGES).flatMap(page => LOCALES.map(loc => `  <url>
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
export { written };
