// 2026-12-15 Duet／Muse 再複查報告的第二階段：編輯器的使用體驗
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
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

test("頁面上直接改、沒點框外就按下載：先套用再下載，並說明已先套用", async ({ page }, info) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.locator(".inline-edit").fill("今天天氣");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  await expect(page.locator("#status")).toContainText("已先套用剛才的修改");
  const file = path.join(info.outputDir, "applied-first.pdf");
  await dl.saveAs(file);
  const text = mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf").loadPage(0).toStructuredText("").asText();
  expect(text).toContain("今天天氣");
  expect(text).not.toContain("晴朗");
});

test("側邊面板打了字還沒套用，點站名離開：先問（以前只看已套用的修改）", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await page.locator("#eText").fill("改過的字");
  let asked = "";
  page.once("dialog", d => { asked = d.message(); void d.dismiss(); });
  await page.locator("a.brand").click();
  await expect.poll(() => asked).not.toBe("");
  await expect(page).toHaveURL(/edit-pdf/);
  await expect(page.locator("#eText")).toHaveValue("改過的字");
});

test("Ctrl+H：還沒有要找的字時，游標停在「尋找」", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.locator("#pageBox").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+h");
  await expect(page.locator("#findInput")).toBeFocused();
});

test("選了「加文字」再點清單裡的一行：切回編輯文字，不會疊出兩個面板", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.click('#modebar [data-mode="text"]');
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await expect(page.locator('#modebar [data-mode="edit"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#newText")).toBeHidden();
  await expect(page.locator("#eText")).toHaveValue("今天天氣晴朗。");
});
