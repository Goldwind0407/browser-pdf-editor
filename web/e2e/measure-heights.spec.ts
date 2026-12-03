// 量每個工具頁「操作區」載入後的高度（電腦 1280px、手機 375px），寫進 scripts/i18n/app-heights.json。
// 建置時用這個高度先佔住位置，程式載入後下方說明不會被往下推。
// 介面文字改過、版面改過後重新量：MEASURE=1 npx playwright test e2e/measure-heights.spec.ts --project=chromium
import { test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../scripts/i18n/app-heights.json");
const LOCS = ["", "zh-tw/", "zh-cn/", "ja/", "ko/", "es/", "pt-br/", "de/", "fr/"];

test.skip(!process.env.MEASURE, "只在 MEASURE=1 時執行");
test("量操作區高度", async ({ browser }) => {
  test.setTimeout(1_800_000);
  const slugs: string[] = JSON.parse(fs.readFileSync(OUT, "utf8")).slugs;
  const heights: Record<string, [number, number]> = {};
  for (const [k, vp] of [{ width: 1280, height: 900 }, { width: 375, height: 780 }].entries()) {
    const ctx = await browser.newContext({ viewport: vp });
    for (const loc of LOCS) for (const s of slugs) {
      const p = await ctx.newPage();
      await p.goto(`/${loc}${s}/`);
      await p.waitForFunction(() => !document.querySelector("#app .app-loading"));
      const hgt = await p.locator("#app").evaluate(el => Math.round(el.getBoundingClientRect().height));
      await p.close();
      const key = `${loc.replace("/", "") || "en"}/${s}`;
      (heights[key] ??= [0, 0])[k] = hgt;
    }
    await ctx.close();
  }
  fs.writeFileSync(OUT, JSON.stringify({ slugs, heights }, null, 0).replace(/\],"/g, '],\n"') + "\n");
});
