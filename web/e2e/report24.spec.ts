// 12/24 第十二輪報告（Duet）：預覽不變黑體、窄畫面的工具列不被下載按鈕蓋住、掃描提示說對位置、補字的字型只抓一次
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./test";

/** 兩行 Times（明體類，不內嵌） */
const times = () => {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Times-Roman"), "Latin")); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, "BT /F1 12 Tf 60 740 Td (Quarterly revenue grew steadily) Tj ET BT /F1 12 Tf 60 700 Td (Price per unit) Tj ET"));
  return { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) };
};
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = ["", "zh-tw/", "zh-cn/", "ja/", "ko/", "es/", "pt-br/", "de/", "fr/"];

test("側邊改字級、下載時按取消：頁面上的預覽是原字型的結果；還沒算好時的近似文字也是襯線字", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", times());
  await page.locator('.box[title*="Quarterly"]').click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  const inlineFont = await page.locator(".inline-edit").evaluate(el => getComputedStyle(el).fontFamily);
  // 記下近似文字出現時用的字型（真正的預覽算好就換掉，時間很短）
  await page.evaluate(() => {
    const w = window as unknown as { approx: string[] };
    w.approx = [];
    new MutationObserver(() => document.querySelectorAll(".preview-text").forEach(el => w.approx.push(getComputedStyle(el).fontFamily))).observe(document.body, { childList: true, subtree: true });
  });
  await page.fill("#eSize", "16");
  await expect(page.locator(".true-preview")).toHaveCount(1);
  page.once("dialog", d => d.dismiss());
  await page.click("#download");
  await expect(page.locator(".inline-edit")).toHaveCount(0);
  await expect(page.locator("#eSize")).toHaveValue("16");
  await expect(page.locator(".true-preview")).toHaveCount(1);
  await expect(page.locator(".preview-text")).toHaveCount(0);
  const approx = await page.evaluate(() => (window as unknown as { approx: string[] }).approx);
  expect(approx.filter(f => f !== inlineFont)).toEqual([]);
});

for (const [part, locales] of [LOCALES.slice(0, 5), LOCALES.slice(5)].entries()) {
  test(`窄畫面的工具列：「下載」不蓋住其他按鈕，按鈕的完整名稱還在（${part + 1}）`, async ({ page }) => {
    test.setTimeout(90_000);
    const file = times();
    for (const loc of locales) {
      await page.setViewportSize({ width: 1200, height: 800 });
      await page.goto(`/${loc}edit-pdf/`);
      await page.setInputFiles("#file", file);
      await expect(page.locator(".box").first()).toBeVisible();
      const names = await page.evaluate(() => ({ open: document.querySelector("#file2")!.closest("label")!.textContent!.trim(), download: (document.querySelector("#download .full") ?? document.querySelector("#download")!).textContent! }));
      for (const width of [320, 360, 390, 430, 480, 500, 600, 640, 720, 820]) {
        await page.setViewportSize({ width, height: 800 });
        const covered = await page.evaluate(() => {
          const left = document.querySelector("#download")!.getBoundingClientRect().left;
          return [...document.querySelectorAll<HTMLElement>(".toolbar .btn:not(#download)")]
            .filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.right > left + 0.5; }).map(b => b.id || "open");
        });
        expect(covered, `${loc || "en"} ${width}px`).toEqual([]);
        await expect(page.getByRole("button", { name: names.download, exact: true })).toBeVisible();
        await expect(page.locator("#file2")).toHaveAccessibleName(names.open);
      }
    }
  });
}

test("掃描檔的提示：面板在右邊說右邊，窄畫面排在下面就說頁面下方", async ({ page }) => {
  const scan = path.join(ROOT, "tests/fixtures/scanned.pdf");
  for (const [loc, width, has, not] of [["zh-tw/", 1280, "右邊", "下方"], ["zh-tw/", 820, "頁面下方", "右邊"], ["", 1280, "on the right", "below"], ["", 820, "below the page", "right"]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${loc}edit-pdf/`);
    await page.setInputFiles("#file", scan);
    await expect(page.locator("#status")).toContainText(has);
    await expect(page.locator("#status")).not.toContainText(not);
  }
});

test("黑體已經預載、補字用的是宋體：套用後重新選取，不會再下載一次，也認得出是檔案裡的字型", async ({ page }) => {
  // 一行思源黑體（開檔後會預載黑體）＋一行 Times（補中文字要用宋體）
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  const sans = new mupdf.Font("NotoSansTC-Regular", new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts/NotoSansTC-Regular.ttf"))));
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Times-Roman"), "Latin")); fonts.put("F2", doc.addFont(sans)); res.put("Font", fonts);
  const hex = [..."本季度營收穩定成長"].map(ch => sans.encodeCharacter(ch).toString(16).padStart(4, "0")).join("");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, `BT /F2 12 Tf 60 740 Td <${hex}> Tj ET BT /F1 12 Tf 60 700 Td (Price per unit) Tj ET`));
  doc.subsetFonts();
  const loaded: string[] = [];
  page.on("requestfinished", r => { const m = /fonts\/([^/]+\.ttf)/.exec(r.url()); if (m) loaded.push(m[1]); });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) });
  await expect.poll(() => loaded, { timeout: 30_000 }).toContain("NotoSansTC-Regular.ttf");
  await page.locator('.box[title*="Price"]').click();
  const ed = page.locator(".inline-edit");
  await ed.fill("Price per unit 單價");
  await expect(page.locator("#planNote")).toContainText("Noto Serif TC", { timeout: 30_000 });
  // 從這裡開始記下每一則狀態訊息
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] }, st = document.querySelector("#status")!;
    w.said = [];
    new MutationObserver(() => w.said.push(st.textContent ?? "")).observe(st, { childList: true, subtree: true, characterData: true });
  });
  await ed.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("已套用");
  await page.locator('.box[title*="單價"]').click();
  await expect(page.locator("#planNote")).toHaveClass(/ok/, { timeout: 30_000 });
  await expect(page.locator("#planNote")).toContainText("原");
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said.filter(s => s.includes("下載"))).toEqual([]);
});
