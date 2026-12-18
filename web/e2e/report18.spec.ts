// 12/18 Muse 第九輪補測：简中單行文字改大字級，預覽照頁面上的編輯框換成兩行，按側邊的「套用」卻照一行算、說放不下；
// 下載字型的那一兩秒，字型說明還寫著上一次的「完全一致」
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

/** 一頁文字（每行 [文字, y, 字級]），字型子集化（預設思源黑體簡中） */
function scPdf(lines: [string, number, number][], font = "NotoSansSC-Regular.ttf"): Buffer {
  const fo = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", font))));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(fo);
  const hex = (s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, lines.map(([t, y, s]) => `BT /F1 ${s} Tf 57 ${y} Td <${hex(t)}> Tj ET`).join("\n")));
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}
// 第九輪 doc-zh-cn.pdf 的樣子：一整行、幾乎排滿頁寬的 12pt 內文
const LINE = "本季度营收稳定成长。团队下周将检讨预算、招募计划与客户反馈，确认后再正式核准。";
const DOC: [string, number, number][] = [["季度运营报告", 775, 22], [LINE, 742, 12], ["价格：每单位 1,280 元", 700, 14]];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

test("单行文字在侧边改大字级：预览和侧边的「套用」一样照一行算，放不下时预览就先说、给缩小按钮（以前预览换成两行、套用才说放不下）", async ({ page }) => {
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: scPdf(DOC) });
  const box = page.locator(`.box[title^="本季度"]`);
  const h0 = (await box.boundingBox())!.height;
  await box.click({ position: { x: 20, y: 4 } });
  await expect(page.locator(".inline-edit")).toBeFocused();
  await page.fill("#eSize", "16");
  // 還沒按套用，預覽就說放不下（和套用的結果一樣），後面有縮小按鈕
  await expect(page.locator("#editError")).toContainText("放不下");
  await expect(page.locator("#editError .fit-size")).toBeVisible();
  await page.click("#apply");
  await expect(page.locator("#editError")).toContainText("放不下");
  // 照縮小按鈕套用：還是一行
  await page.locator("#editError .fit-size").click();
  await page.click("#apply");
  await expect(page.locator("#status")).toHaveClass(/ok/);
  await expect.poll(async () => (await page.locator(`.box[title^="本季度"]`).first().boundingBox())?.height ?? 0).toBeGreaterThan(0);
  expect((await page.locator(`.box[title^="本季度"]`).first().boundingBox())!.height).toBeLessThan(h0 * 1.6);
});

test("在頁面上的編輯框打字、文字太長：照舊自動換行（預覽不報錯，直接套用換成兩行）", async ({ page }) => {
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: scPdf(DOC) });
  await page.locator(`.box[title^="本季度"]`).click({ position: { x: 20, y: 4 } });
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  const longer = LINE + "预算、招募计划与客户";
  await ed.fill(longer);
  await expect(ed).toHaveClass(/wrapping/);
  await page.waitForTimeout(600); // 預覽跑過
  await expect(page.locator("#editError")).toHaveText("");
  await ed.press("Control+Enter"); // 直接在頁面上套用
  await expect(page.locator("#status")).toContainText("2 行");
  // 新的文字全部寫上去了（分成兩行，清單裡可能是一項或兩項）
  await expect.poll(async () => (await page.locator(".span-item").allTextContents()).join("").replace(/\s/g, "")).toContain(longer);
});

test("下載字型的時候，字型說明先寫「正在準備字型」，不會還寫著上一次的「完全一致」", async ({ page }) => {
  // 字型檔晚 3 秒才回來（第一次下載、網路慢）
  await page.route(/\/fonts\/.*\.(ttf|otf|woff2?)$/, async route => { await new Promise(r => setTimeout(r, 3000)); await route.continue(); });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "tc.pdf", mimeType: "application/pdf", buffer: scPdf([["季度營運報告", 775, 22], ["價格：每份 1,280 元", 740, 12]], "NotoSansTC-Regular.ttf") });
  await page.locator(".span-item", { hasText: "季度營運報告" }).click();
  const note = page.locator("#planNote");
  await expect(note).toContainText("完全一致");
  // 加原字型（子集）沒有的字
  await page.locator("#eText").fill("第三季度營運報告");
  await expect(note).toContainText("正在準備字型");
  await expect(note).not.toContainText("完全一致");
  // 下載完：換成真正的結果（這份檔的字型網站有同一套開源字型，下載後補得上，所以是完全一致）
  await expect(note).toHaveClass(/plan (ok|warn)/, { timeout: 15000 });
  await expect(note).toContainText("開源字型");
  await expect(note).not.toContainText("正在準備字型");
});

test("完成頁的「下一步」卡片：法文不自動斷字（以前窄的時候斷成「allé-geant」）；德文照舊自動斷字", async ({ page }) => {
  const doc = scPdf([["季度营运报告", 775, 22]]);
  for (const [loc, want] of [["fr", "manual"], ["de", "auto"]] as const) {
    await page.goto(`/${loc}/rotate-pdf/`);
    await page.setInputFiles("#file", { name: "a.pdf", mimeType: "application/pdf", buffer: doc });
    await page.click("#rotAllR");
    await page.click("#run");
    const desc = page.locator(".result .next-tools .tool-desc").first();
    await expect(desc).toBeVisible();
    expect(await desc.evaluate(el => getComputedStyle(el).hyphens || (getComputedStyle(el) as unknown as { webkitHyphens: string }).webkitHyphens)).toBe(want);
  }
});
