// 2026-12-17 Duet／Muse 第五輪報告的第一階段：編輯器（直書的編輯框、縮小、簽名字型、OCR 重新辨識、自動換行的說明）
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { fixFontToUnicode } from "../src/core/tounicode";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const FIX = path.join(ROOT, "tests/fixtures");
const FONTS = path.join(ROOT, "public/fonts");
const save = (doc: mupdf.PDFDocument) => Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array().slice());

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

/** LibreOffice 匯出的直書：每個字各自定位、由上往下疊（兩欄） */
function vertical() {
  const doc = new mupdf.PDFDocument();
  const f = new mupdf.Font("NotoSansJP", fs.readFileSync(path.join(FONTS, "NotoSansJP-Regular.ttf")));
  const ref = doc.addFont(f);
  fixFontToUnicode(doc, ref);
  const res = doc.newDictionary(), fonts = doc.newDictionary(); res.put("Font", fonts); fonts.put("F0", ref);
  const hex = (ch: string) => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0");
  let ops = "";
  const column = (x: number, top: number, text: string) => {
    let y = top;
    for (const ch of text) { ops += `BT /F0 12 Tf 1 0 0 1 ${x} ${792 - y - 12 * 0.88} Tm <${hex(ch)}> Tj ET\n`; y += 12; }
  };
  column(300, 100, "本年の忘年会は、十二月二十日に開催します。");
  column(270, 100, "出欠のご連絡は、総務部へ");
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  doc.subsetFonts();
  return { name: "vertical.pdf", mimeType: "application/pdf", buffer: save(doc) };
}

test("直書：頁面上的編輯框直著寫；太長時「縮小到 X pt」按一次就放得下，預覽也是直的", async ({ page }) => {
  await page.goto("/ja/edit-pdf/");
  await page.setInputFiles("#file", vertical());
  await page.locator(".span-item", { hasText: "出欠" }).click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeVisible();
  expect(await ed.evaluate(e => getComputedStyle(e).writingMode)).toBe("vertical-rl");
  const b0 = (await ed.boundingBox())!;
  expect(b0.height).toBeGreaterThan(b0.width * 5);
  // 加長到放不下 → 提議縮小；按一次就沒有錯誤，預覽是直的一長條
  await ed.fill((await ed.inputValue()) + "ご不明な点は、メールでもお問い合わせいただけます。");
  const fit = page.locator(".fit-size").first();
  await expect(fit).toBeVisible({ timeout: 10_000 });
  await fit.click();
  await expect(page.locator(".true-preview")).toBeVisible({ timeout: 10_000 });
  await expect(ed).not.toHaveClass(/error/);
  const p = (await page.locator(".true-preview").boundingBox())!;
  expect(p.height).toBeGreaterThan(p.width * 3);
  // 編輯框也跟著直的、沒有橫向長出去
  const b1 = (await ed.boundingBox())!;
  expect(b1.width).toBeLessThan(b0.width * 1.5);
});

test("打字簽名：預覽框和放到頁面上的簽名用同一份字型清單（沒有手寫字型的電腦兩邊才會一樣）", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await page.click('#modebar [data-mode="sign"]');
  await page.click("#sig-type");
  await page.fill("#sigName", "QA Test");
  const family = await page.locator(".sig-typed").evaluate(e => getComputedStyle(e).fontFamily);
  expect(family).toContain("Segoe Script");
  expect(family).toContain("KaiTi");
});

/** 沒有字的掃描頁（只有紙的底色和一點雜點） */
function blankScan() {
  const w = 400, h = 520;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  pix.clear(240);
  const px = pix.getPixels();
  for (let k = 0; k < px.length; k += 97) px[k] = 200;
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), xo = doc.newDictionary();
  xo.put("Im0", doc.addImage(new mupdf.Image(pix)));
  res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, 288, 374], 0, res, "q 288 0 0 374 0 0 cm /Im0 Do Q"));
  return { name: "blank-scan.pdf", mimeType: "application/pdf", buffer: save(doc) };
}

test("掃描頁認不到字（或認不好）：語言選單和「重新辨識」留著，照提示可以換語言再試", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/edit-pdf/");
  await page.setInputFiles("#file", blankScan());
  await page.locator("#scanAskNo").click({ timeout: 10_000 }).catch(() => {});
  await page.click("#scanRun");
  await expect(page.locator("#status")).toContainText("No text was found", { timeout: 140_000 });
  await expect(page.locator("#scanBox")).toBeVisible();
  await expect(page.locator("#scanLang")).toBeVisible();
  await expect(page.locator("#scanRun")).toHaveText("Recognize again");
  await expect(page.locator("#scanPrompt")).toContainText("choose it here");
});

/** 一行拉丁文字（Lato 子集） */
function oneLine(text: string) {
  const doc = new mupdf.PDFDocument();
  const f = new mupdf.Font("Lato", fs.readFileSync(path.join(FONTS, "Lato-Regular.ttf")));
  const ref = doc.addFont(f);
  const hex = [...text].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, `BT /F1 12 Tf 90 700 Td <${hex}> Tj ET`));
  doc.subsetFonts();
  return { name: "line.pdf", mimeType: "application/pdf", buffer: save(doc) };
}

test("頁面上打的字比頁面寬、自動換成兩行：套用後的訊息說明換了幾行、怎麼維持一行", async ({ page }) => {
  await page.goto("/de/edit-pdf/");
  const text = "Verantwortlich: Jürgen Größmann";
  await page.setInputFiles("#file", oneLine(text));
  await page.locator(".span-item", { hasText: "Verantwortlich" }).click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeVisible();
  await ed.fill(text.replace("Jürgen Größmann", "Hans-Jürgen Weißenbäcker (Leitung Vertrieb Süd, Niederlassung München-Schwabing und Augsburg)"));
  // 等字型載好、預覽畫出來（字型還在下載時套用，量不到字寬就不會換行）
  await expect(page.locator(".true-preview")).toBeVisible({ timeout: 20_000 });
  await expect(ed).toHaveClass(/wrapping/);
  await ed.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("auf 2 Zeilen umbrochen", { timeout: 10_000 });
});
