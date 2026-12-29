// 2026-12 第四輪外部測試報告的修正
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const fontBytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", f)));

/** 幾行字（子集字型、每行一個區塊） */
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

const LONG = "今天天氣晴朗，我們一起去公園散步，順便買咖啡和點心，下午再去河邊騎腳踏車，晚上一起吃晚餐看電影，然後回家休息準備明天上班。";

test("頁面上改了字就切換「整段自動重排」：修改先套用好，再切換（不會不見）", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。", "價格是一百元。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  // 在頁面上的編輯框改（編輯框要等背景色量好才開）
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.locator(".inline-edit").fill("明天會下雨。");
  let asked = false;
  page.on("dialog", d => { asked = true; void d.dismiss(); });
  await page.locator("#paraMode").click();
  await expect(page.locator("#paraMode")).not.toBeChecked();
  await expect(page.locator(".span-item", { hasText: "明天會下雨" })).toHaveCount(1, { timeout: 15_000 });
  expect(asked).toBe(false);
});

test("改的字套用不了（往下推會超出頁面）就切換「整段自動重排」：先問；取消就保留修改", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  // 19 行排到頁面底部：最後一行加長換成好幾行，往下推會超出頁面，套用不了
  // （用英文：MuPDF 產生測試檔時會把「行」記成相容字 U+FA08，清單文字對不上）
  const rows = Array.from({ length: 18 }, (_, k) => `Line ${k + 1}.`).concat("The last line.");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(rows) });
  await page.locator(".span-item", { hasText: "The last line" }).click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.locator(".inline-edit").fill(LONG + LONG + LONG);
  // 等字型準備好：準備好才會先自動換行、再發現放不下（太早按就測不到側邊的文字被插入換行）
  await expect(page.locator("#planNote")).toHaveClass(/plan (ok|warn)/);
  const messages: string[] = [];
  page.once("dialog", d => { messages.push(d.message()); void d.dismiss(); });
  await page.locator("#paraMode").click();
  await expect.poll(() => messages.length, { timeout: 15_000 }).toBe(1);
  expect(messages[0]).toContain("還沒套用");
  await expect(page.locator("#paraMode")).toBeChecked();
  await expect(page.locator("#eText")).toHaveValue(LONG + LONG + LONG);
});

test("沒有改字時切換「整段自動重排」不會多問", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  let asked = false;
  page.on("dialog", d => { asked = true; void d.dismiss(); });
  await page.locator("#paraMode").click();
  await expect(page.locator("#paraMode")).not.toBeChecked();
  expect(asked).toBe(false);
});
