import { test, expect, type Page } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });
const open = (b: Buffer) => mupdf.Document.openDocument(b, "application/pdf");
async function download(page: Page, out: string) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(out, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

/** 照片般的大圖做成 PDF（PNG 無損，壓縮空間大） */
function photoPdf() {
  const w = 1600, h = 1000;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false);
  const px = pix.getPixels();
  let seed = 3;
  for (let i = 0; i < w * h; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    px[i * 3] = (i % w) / w * 200 + (seed & 31); px[i * 3 + 1] = (i / w) / h * 200 + ((seed >> 5) & 31); px[i * 3 + 2] = 128 + ((seed >> 10) & 31);
  }
  const doc = new mupdf.PDFDocument();
  const img = new mupdf.Image(pix);
  const res = doc.newDictionary(); const xo = doc.newDictionary();
  xo.put("Im0", doc.addImage(img)); res.put("XObject", xo);
  doc.insertPage(-1, doc.addPage([0, 0, 800, 500], 0, res, "q 800 0 0 500 0 0 cm /Im0 Do Q"));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("壓縮：檔案變小並顯示縮小比例", async ({ page }, info) => {
  await page.goto("/zh-tw/compress-pdf/");
  const src = photoPdf();
  await page.setInputFiles("#file", { name: "photo.pdf", mimeType: "application/pdf", buffer: src });
  await page.locator("label.choice", { hasText: "強力" }).click();
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("縮小到");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("photo_compressed.pdf");
  expect(out.bytes.length).toBeLessThan(src.length * 0.5);
  expect(open(out.bytes).countPages()).toBe(1);
});

test("浮水印：文字、預覽、只加在指定頁", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/zh-tw/watermark-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator('#wmPreview[data-loaded="1"]')).toBeVisible();
  await page.fill("#wmText", "草稿 DRAFT");
  await page.check("#wmTile");
  await expect(page.locator("#wmGapX")).toBeVisible();
  await expect(page.locator("#wmPos")).toBeHidden();
  await page.fill("#pages", "2-3");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("multipage_watermarked.pdf");
  const doc = open(out.bytes) as mupdf.PDFDocument;
  const hasWm = (i: number) => { let f = false; (doc.loadPage(i) as mupdf.PDFPage).getObject().getInheritable("Resources").get("XObject").forEach((_v: unknown, k: string | number) => { if (String(k).startsWith("Wm")) f = true; }); return f; };
  expect([0, 1, 2, 3].map(hasWm)).toEqual([false, true, true, false]);
  expect(doc.loadPage(1).toStructuredText("").asText()).toContain("Page 2 heading");
  expect(errors).toEqual([]);
});

test("浮水印：多行文字、字型字級、九宮格、在預覽上拖曳到任意位置", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/zh-tw/watermark-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  const preview = page.locator('#wmPreview[data-loaded="1"]');
  await expect(preview).toBeVisible();
  await page.fill("#wmText", "內部文件\nINTERNAL");
  await page.selectOption("#wmFont", "serif");
  await page.uncheck("#wmBold");
  await page.locator("#wmFontSize").fill("30");
  await page.locator("#wmAngle").fill("0");
  await page.locator("#wmOpacity").fill("100");
  // 九宮格：右下
  await page.click('#wmPos [data-pos="bottom-right"]');
  await expect(page.locator('#wmPos [data-pos="bottom-right"]')).toHaveAttribute("aria-pressed", "true");
  // 從中間拖到左上 25%、25% 的位置
  const box = (await preview.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.35, { steps: 5 });
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25, { steps: 5 });
  await page.mouse.up();
  // 拖曳後九宮格沒有選中的格子（自訂位置）
  await expect(page.locator('#wmPos [aria-pressed="true"]')).toHaveCount(0);
  // 方向鍵微調：往右 1%
  await preview.focus();
  await page.keyboard.press("ArrowRight");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  const doc = open(out.bytes);
  const pix = doc.loadPage(0).toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false); // 2 倍解析度：細筆畫才畫得出來
  const w = pix.getWidth(), h = pix.getHeight(), px = pix.getPixels();
  /** 某個範圍裡最暗的紅色通道值（浮水印是紅字） */
  const redInk = (fx0: number, fy0: number, fx1: number, fy1: number) => {
    let n = 0;
    for (let y = Math.round(fy0 * h); y < fy1 * h; y++) for (let x = Math.round(fx0 * w); x < fx1 * w; x++) {
      const o = (y * w + x) * 3;
      if (px[o] > 150 && px[o] - px[o + 1] > 60 && px[o] - px[o + 2] > 60) n++; // 細的明體（Firefox）邊緣反鋸齒偏粉紅，也算紅字
    }
    return n;
  };
  // 左上（中心約 26%、25%）有紅字，右下沒有
  expect(redInk(0.1, 0.18, 0.42, 0.32)).toBeGreaterThan(50);
  expect(redInk(0.6, 0.7, 1, 1)).toBe(0);
  expect(errors).toEqual([]);
});

test("浮水印：沒有文字也沒圖片 → 錯誤", async ({ page }) => {
  await page.goto("/watermark-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.fill("#wmText", "");
  await page.click("#run");
  await expect(page.locator("#status")).toContainText("Enter text or choose an image");
});

test("加頁碼：格式、跳過封面、起始號碼", async ({ page }, info) => {
  await page.goto("/zh-tw/add-page-numbers/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await page.selectOption("#pnFormat", "Page {n} of {total}");
  await page.selectOption("#pnPos", "top-right");
  await page.check("#pnSkip");
  await page.click("#run");
  const doc = open((await download(page, info.outputDir)).bytes);
  expect(doc.loadPage(0).toStructuredText("").asText()).not.toContain("of 19");
  expect(doc.loadPage(1).toStructuredText("").asText()).toContain("Page 1 of 19");
  expect(doc.loadPage(19).toStructuredText("").asText()).toContain("Page 19 of 19");
});

test("加密後解除：密碼不一致不能送出、錯誤密碼、正確密碼", async ({ page }, info) => {
  await page.goto("/zh-tw/protect-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.fill("#pw", "s3cret!");
  await page.fill("#pw2", "s3cret?");
  await expect(page.locator("#pwError")).toContainText("不一樣");
  await expect(page.locator("#run")).toBeDisabled();
  await page.fill("#pw2", "s3cret!");
  await page.uncheck("#allowCopy");
  await page.click("#run");
  const locked = await download(page, info.outputDir);
  expect(locked.name).toBe("basic_protected.pdf");
  const d = open(locked.bytes);
  expect(d.needsPassword()).toBe(true);
  expect(d.authenticatePassword("s3cret!")).not.toBe(0);
  expect(d.hasPermission("copy")).toBe(false);

  await page.goto("/zh-tw/unlock-pdf/");
  await page.setInputFiles("#file", { name: "basic_protected.pdf", mimeType: "application/pdf", buffer: locked.bytes });
  await page.fill("#pw", "wrong");
  await page.click("#run");
  await expect(page.locator("#status")).toContainText("密碼不正確");
  await page.fill("#pw", "s3cret!");
  await page.press("#pw", "Enter");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("basic_protected_unlocked.pdf");
  const u = open(out.bytes);
  expect(u.needsPassword()).toBe(false);
  expect(u.loadPage(0).toStructuredText("").asText()).toContain("報價單");
});

test("解除密碼：沒加密的檔顯示提示", async ({ page }) => {
  await page.goto("/zh-tw/unlock-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#status")).toContainText("沒有密碼保護");
});
