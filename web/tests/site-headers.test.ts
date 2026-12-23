// 部署設定（public/_headers、404 頁）：設錯不會有錯誤訊息，只會變慢或看到空白頁，所以用測試守著
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { assetHeaders } from "../scripts/asset-headers.mjs";
import { headerRules, HEADERS_FILE, siteHeaders } from "../scripts/site-headers.mjs";
import { NOT_FOUND, NOT_FOUND_TOOLS } from "../scripts/i18n/not-found.mjs";
import { LOCALES } from "../scripts/i18n/content.mjs";
import { TOOLS } from "../scripts/i18n/tools.mjs";
import { pageFiles, PAGES, renderPage } from "../scripts/gen-pages.mjs";

describe("_headers", () => {
  it("沒有 no-transform（有的話 Cloudflare 不壓縮，第一次開編輯器要多下載 6 MB）", () => {
    expect(headerRules().length).toBeGreaterThan(4);
    for (const r of headerRules()) expect(r.headers["Cache-Control"] ?? "", r.path).not.toContain("no-transform");
    expect(headerRules().find((r: { path: string }) => r.path === "/assets/*").headers["Cache-Control"]).toContain("immutable");
  });
  it("建置後每個 assets 檔案各一條快取一年：不存在的檔案（404）只套用「每次確認」，瀏覽器不會記住", () => {
    const src = fs.readFileSync(HEADERS_FILE, "utf8");
    const rules = headerRules(assetHeaders(src, ["main-abc.js", "style-def.css"])) as { path: string; headers: Record<string, string> }[];
    const cache = (p: string) => rules.find(r => r.path === p)?.headers["Cache-Control"];
    expect(rules.some(r => r.path === "/assets/*")).toBe(false);
    expect(cache("/assets/main-abc.js")).toBe("public, max-age=31536000, immutable");
    expect(cache("/assets/style-def.css")).toBe("public, max-age=31536000, immutable");
    expect(cache("/*")).toBe("public, max-age=0, must-revalidate");
    // 其他規則都還在，也照樣先移除「/*」的快取設定
    expect(rules.length).toBe(headerRules(src).length + 1);
    expect(assetHeaders(src, ["a.js"])).toMatch(/\/assets\/a\.js\r?\n {2}! Cache-Control\r?\n {2}Cache-Control: public, max-age=31536000/);
    expect(() => assetHeaders(src, Array.from({ length: 100 }, (_, k) => `f${k}.js`))).toThrow(/上限/);
    expect(() => assetHeaders(src, [])).toThrow();
  });
  it("頁面裡的內嵌程式都在安全政策的雜湊值裡", () => {
    for (const page of [...PAGES.slice(0, 3), "edit-pdf", "404"]) {
      const inline = [...renderPage(LOCALES[1], page).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
      expect(inline.length, page).toBe(2);
      for (const s of inline) expect(siteHeaders()["Content-Security-Policy"], page).toContain(`'sha256-${crypto.createHash("sha256").update(s).digest("base64")}'`);
    }
  });
  it("內容安全政策直接生效，不是只有警告", () => {
    const h = siteHeaders();
    expect(h["Content-Security-Policy"]).toMatch(/default-src 'self'.*frame-ancestors 'self'/);
    expect(h["Content-Security-Policy-Report-Only"]).toBeUndefined();
  });
  it("設定了廣告、但安全政策沒有允許 Google：產生頁面直接失敗，不會悄悄上線卻沒有廣告", () => {
    const run = () => execFileSync(process.execPath, [path.join("scripts", "gen-pages.mjs")], { env: { ...process.env, ADSENSE_CLIENT: "ca-pub-0000000000000000" }, stdio: "pipe" });
    expect(run).toThrow(/Content-Security-Policy/);
    expect(fs.existsSync(path.join("public", "ads.txt"))).toBe(false);
  });
});

describe("404 頁", () => {
  it("每種語言都有文字和檔案，不在 sitemap 的頁面清單裡", () => {
    for (const loc of LOCALES) {
      for (const k of ["title", "text", "home", "tools"]) expect(NOT_FOUND[loc.code]?.[k], `${loc.code} ${k}`).toBeTruthy();
      expect(pageFiles()).toContain(`${loc.dir}404.html`);
      expect(renderPage(loc, "404")).toContain('content="noindex"');
    }
    expect(PAGES).not.toContain("404");
    for (const s of NOT_FOUND_TOOLS) expect(TOOLS.find((t: { slug: string }) => t.slug === s)?.ready, s).toBe(true);
  });
});
