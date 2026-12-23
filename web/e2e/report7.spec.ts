// 2026-12-14 Duet／Muse 複查報告的修正
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const fontBytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", f)));

function textPdf(lines: string[], size = 16): Buffer {
  const f = new mupdf.Font("F", fontBytes("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = lines.map((l, i) => `BT /F1 ${size} Tf 56.8 ${760 - i * 40} Td <${hex(l)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("改了字級套用後，重新選回的那一行不再蓋預覽（字級欄四捨五入不算改過；以前會蓋住陰影等實際結果）", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.locator("#eSize").fill("13.37");
  await page.locator("#apply").click();
  await expect(page.locator("#status")).toContainText("已套用");
  await expect(page.locator("#eSize")).toHaveValue("13.4");
  await expect(page.locator(".preview .preview-text")).toHaveCount(0);
  await expect(page.locator(".preview canvas")).toHaveCount(0);
});

test("英文介面加文字打了表情符號：只略過表情符號，旁邊的字不會一起不見；事先就說明會略過", async ({ page }, info) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/edit-pdf/");
  // 文件裡只有中文子集字型（沒有 j、o、b、m）：英文字要另外找字型
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.click('#modebar [data-mode="text"]');
  const b = (await page.locator("#pageBox").boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.3);
  await page.locator("#newText").fill("Great job 😀 team");
  await expect(page.locator("#tbFontNote")).toContainText("will be left out", { timeout: 15_000 });
  await page.keyboard.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("Skipped", { timeout: 30_000 });
  await expect(page.locator("#status")).toContainText("😀");
  // 最後的字和前面用不換行空格連起來（noWidow），\s 兩種空格都算
  await expect(page.locator("#status")).toHaveText(/:\s😀$/);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = path.join(info.outputDir, "emoji-en.pdf");
  await dl.saveAs(file);
  const text = mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf").loadPage(0).toStructuredText("").asText();
  expect(text).toContain("Great job team");
});

test("改文字打了表情符號：只略過表情符號，其他字照常改（以前整段被擋）", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.locator(".inline-edit").fill("今天 😀 天氣");
  await expect(page.locator("#planNote")).toContainText("會略過", { timeout: 15_000 });
  await expect(page.locator("#planNote")).not.toContainText("找不到");
  await page.locator("#apply").click();
  await expect(page.locator("#status")).toContainText("已略過無法寫成 PDF 文字的字", { timeout: 30_000 });
  await expect(page.locator(".span-item", { hasText: "晴朗" })).toHaveCount(0);
  await expect(page.locator(".span-item").first()).toHaveText(/^今天\s?天氣$/);
});

/** 一行裡有三個 NT$、第二行一個；另有一行字距拉開、每個字各自一行的「早 鳥 票」 */
function findPdf(): Buffer {
  const f = new mupdf.Font("F", fontBytes("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  let body = `BT /F1 14 Tf 60 760 Td <${hex("價格 NT$1,280，運費 NT$60，總計 NT$1,340")}> Tj ET\n`;
  body += `BT /F1 14 Tf 60 720 Td <${hex("這是第二行，價格 NT$2,560")}> Tj ET\n`;
  [..."早鳥票開賣"].forEach((ch, k) => { body += `BT /F1 16 Tf ${150 + k * 47} 600 Td <${hex(ch)}> Tj ET\n`; });
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("全部取代：同一行有好幾處也一次換完（以前一次只換每行第一處）", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "find.pdf", mimeType: "application/pdf", buffer: findPdf() });
  await expect(page.locator("#editor")).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.fill("#findInput", "NT$");
  await expect(page.locator("#findCount")).toHaveText("1 / 4");
  await page.fill("#replaceInput", "$");
  await page.click("#replaceAll");
  await expect(page.locator("#status")).toContainText("已取代 4 處", { timeout: 60_000 });
  await expect(page.locator("#status")).not.toContainText("無法取代");
  await expect(page.locator("#findCount")).toHaveText("找不到");
});

test("字距拉開、每個字各自一行的標題：搜得到，同樣字數可以取代，字數不同時說明原因", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "find.pdf", mimeType: "application/pdf", buffer: findPdf() });
  await expect(page.locator("#editor")).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.fill("#findInput", "早鳥票");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  // 反白從「早」跨到「票」（約 3 個字的間距）
  const box = (await page.locator("#pageBox").boundingBox())!;
  const pt = (px: number) => (px / box.width) * 595.3;
  await expect.poll(async () => pt((await page.locator("#pageBox .find-hit.current").boundingBox())?.width ?? 0)).toBeGreaterThan(100);
  await page.fill("#replaceInput", "晚鳥");
  await page.click("#replaceOne");
  await expect(page.locator("#status")).toContainText("只能換成同樣字數", { timeout: 30_000 });
  await page.fill("#replaceInput", "票鳥早");
  await page.click("#replaceAll");
  await expect(page.locator("#status")).toContainText("已取代 1 處", { timeout: 60_000 });
  await page.fill("#findInput", "票鳥早開");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
});

test("開另一個檔：從第一頁最上面開始看（不沿用上一份的捲動位置）", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "a.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await expect(page.locator("#docName")).toHaveText("a.pdf");
  await expect(page.locator("#pageBox canvas")).toBeVisible();
  const wrap = page.locator("#canvasWrap");
  await wrap.evaluate(el => el.scrollTo({ top: el.scrollHeight }));
  await expect.poll(() => wrap.evaluate(el => el.scrollTop)).toBeGreaterThan(100);
  await page.setInputFiles("#file", { name: "b.pdf", mimeType: "application/pdf", buffer: textPdf(["明天會下雨。"]) });
  await expect(page.locator("#docName")).toHaveText("b.pdf");
  await expect.poll(() => wrap.evaluate(el => el.scrollTop)).toBe(0);
});

test("編輯器開有密碼的檔：附「前往解除密碼」，點了把檔案帶到解除密碼工具", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  const enc = fs.readFileSync(path.join(ROOT, "tests/fixtures/encrypted.pdf"));
  await page.setInputFiles("#file", { name: "encrypted.pdf", mimeType: "application/pdf", buffer: enc });
  await expect(page.locator("#status")).toContainText("密碼");
  await page.locator("#status #goUnlock").click();
  await expect(page).toHaveURL(/\/zh-tw\/unlock-pdf\/$/);
  await expect(page.locator("#app")).toContainText("encrypted.pdf");
});
