// 2026-12 第三輪外部測試報告的修正
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { unzipSync } from "fflate";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const FIX = path.join(ROOT, "tests/fixtures");
const fontBytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", f)));

/** 幾行字（子集字型、每行一個區塊），像 LibreOffice 匯出的檔 */
function textPdf(fontFile: string, lines: string[], size = 16): Buffer {
  const f = new mupdf.Font("F", fontBytes(fontFile));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = lines.map((l, i) => `BT /F1 ${size} Tf 56.8 ${760 - i * 40} Td <${hex(l)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

/** 只有圖片的掃描檔：先用字型寫好、轉成 150 dpi 的圖，再放進新的 PDF */
function scanPdf(fontFile: string, lines: string[], size: number): Buffer {
  const src = mupdf.Document.openDocument(textPdf(fontFile, lines, size), "application/pdf");
  const s = 150 / 72;
  const pix = src.loadPage(0).toPixmap([s, 0, 0, s, 0, 0], mupdf.ColorSpace.DeviceGray, false);
  const doc = new mupdf.PDFDocument();
  const img = doc.addImage(new mupdf.Image(pix));
  const res = doc.newDictionary(); const xo = doc.newDictionary(); xo.put("Im0", img); res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, "q 595.3 0 0 841.9 0 0 cm /Im0 Do Q"));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

const LONG = "今天天氣晴朗，我們一起去公園散步，順便買咖啡和點心，下午再去河邊騎腳踏車，晚上一起吃晚餐看電影。";

test("右邊空著的一行加長：說明只出現一處；照「縮小到 X pt」套用就成功，不會再被原本的範圍擋", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf("NotoSansTC-Regular.ttf", ["今天天氣晴朗，我們一起去公園散步。", "價格是一百元。"]) });
  await page.locator(".span-item", { hasText: "公園散步" }).click();
  await page.fill("#eText", LONG);
  await page.click("#apply");
  // 用側邊面板套用：說明寫在面板上，頁面下方不再重複一次
  await expect(page.locator("#editError")).toContainText("這一行放不下");
  await expect(page.locator("#status")).not.toContainText("放不下");
  await page.locator("#editError .fit-size").click();
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "晚上一起吃晚餐" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("#editError")).toBeEmpty();
});

test("Esc：還沒套用的修改取消，文字回到原本的樣子", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf("NotoSansTC-Regular.ttf", ["今天天氣晴朗。", "價格是一百元。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await expect(page.locator("#eText")).toHaveValue("今天天氣晴朗。");
  await page.fill("#eText", "明天會下雨");
  await page.locator("#eText").press("Escape");
  await expect(page.locator("#eText")).toHaveValue("今天天氣晴朗。");
  // 點另一行也不會把取消掉的修改套用上去
  await page.locator(".span-item", { hasText: "價格" }).click();
  await expect(page.locator(".span-item", { hasText: "明天會下雨" })).toHaveCount(0);
  await expect(page.locator(".span-item", { hasText: "今天天氣晴朗" })).toHaveCount(1);
});

test("有還沒下載的修改：點站名離開前先在頁面上問，取消就留下", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf("NotoSansTC-Regular.ttf", ["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await page.fill("#eText", "今天天氣很好。");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "很好" })).toHaveCount(1);
  const messages: string[] = [];
  page.once("dialog", d => { messages.push(d.message()); void d.dismiss(); });
  await page.locator("header a[href='/zh-tw/']").first().click();
  await expect.poll(() => messages.length).toBe(1);
  expect(messages[0]).toContain("離開這一頁");
  await expect(page).toHaveURL(/\/zh-tw\/edit-pdf\//);
  await expect(page.locator(".span-item", { hasText: "很好" })).toHaveCount(1);
});

for (const [w, hgt] of [[1920, 975], [1280, 650]]) {
  test(`OCR：執行按鈕不用捲動就看得到（${w}×${hgt}）`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: hgt });
    await page.goto("/zh-tw/ocr-pdf/");
    await page.setInputFiles("#file", { name: "ocr.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "ocr.pdf")) });
    await expect(page.locator("#run")).toBeVisible();
    await expect.poll(async () => {
      const b = await page.locator("#run").boundingBox();
      return b ? b.y + b.height <= hgt : false;
    }).toBe(true);
  });
}

test("韓文 OCR：Tesseract 拆開的詞照圖上的空白接回去，文字檔和 PDF 文字層都是「오늘은 날씨가 좋습니다」", async ({ page }, info) => {
  test.setTimeout(150_000);
  await page.goto("/ko/ocr-pdf/");
  const lines = ["오늘은 날씨가 좋습니다.", "회의는 오후 3시에 시작합니다.", "주소: 서울특별시 강남구 테헤란로 123"];
  await page.setInputFiles("#file", { name: "ko.pdf", mimeType: "application/pdf", buffer: scanPdf("NotoSansKR-Regular.ttf", lines, 10.5) });
  await page.check("#saveText");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 140_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(info.outputDir, "ko.zip");
  await dl.saveAs(file);
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  const txt = new TextDecoder().decode(files["ko_ocr.txt"]);
  for (const l of lines) expect(txt).toContain(l);
  const layer = mupdf.Document.openDocument(files["ko_ocr.pdf"], "application/pdf").loadPage(0).toStructuredText("").asText();
  expect(layer).toContain("오늘은 날씨가 좋습니다");
  expect(layer).toContain("서울특별시");
});
