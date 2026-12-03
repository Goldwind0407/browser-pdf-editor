import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

// 編輯器左側預設是「頁面」縮圖；這裡的測試會點文字清單，所以先記成「文字區塊」分頁
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } }); });

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const BASIC = fs.readFileSync(path.join(FIX, "basic.pdf"));
// 整頁都要在畫面內（滑鼠才點得到頁面下半部）
test.use({ viewport: { width: 1400, height: 1800 } });
const PAGE = (() => { const b = mupdf.Document.openDocument(BASIC, "application/pdf").loadPage(0).getBounds(); return { w: b[2] - b[0], h: b[3] - b[1] }; })();

async function openEditor(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "basic.pdf", mimeType: "application/pdf", buffer: BASIC });
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator(".span-item").first()).toBeVisible();
  return errors;
}
/** 頁面座標 → 螢幕座標 */
async function at(page: Page, x: number, y: number) {
  const b = (await page.locator("#pageBox").boundingBox())!;
  return { x: b.x + x * b.width / PAGE.w, y: b.y + y * b.height / PAGE.h };
}
async function dragOnPage(page: Page, from: [number, number], to: [number, number], steps = 8) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}
async function mode(page: Page, m: string) {
  await page.click(`#modebar [data-mode="${m}"]`);
  await expect(page.locator(`#modebar [data-mode="${m}"]`)).toHaveAttribute("aria-pressed", "true");
}
const added = (page: Page) => expect(page.locator("#status")).toContainText("已加入", { timeout: 30_000 });
async function save(page: Page, out: string) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = path.join(out, "annot.pdf");
  await dl.saveAs(file);
  return fs.readFileSync(file);
}
function colorAt(b: Buffer, x: number, y: number) {
  const pix = mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const o = (Math.floor(y) * pix.getWidth() + Math.floor(x)) * 3, px = pix.getPixels();
  return [px[o], px[o + 1], px[o + 2]];
}
const textOf = (b: Buffer) => mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText().asText();

test("加文字（英文與中文）、畫筆、螢光筆、白底、塗黑，復原後再下載", async ({ page }, info) => {
  const errors = await openEditor(page);

  await mode(page, "text");
  const p = await at(page, 300, 500);
  await page.mouse.click(p.x, p.y);
  await page.locator("#newText").fill("Approved by QA");
  await page.keyboard.press("Control+Enter");
  await added(page);
  await expect(page.locator("#newText")).toHaveCount(0);

  const p2 = await at(page, 300, 560);
  await page.mouse.click(p2.x, p2.y);
  await page.locator("#newText").fill("已核准");
  await page.locator("#tbSize").fill("18");
  // 點旁邊 = 完成（第一次會下載中文備援字型）
  const outside = await at(page, 50, 800);
  await page.mouse.click(outside.x, outside.y);
  await added(page);

  await mode(page, "draw");
  await dragOnPage(page, [100, 650], [250, 660], 15);
  await added(page);

  await mode(page, "highlight");
  await dragOnPage(page, [300, 640], [450, 670]);
  await added(page);

  await mode(page, "whiteout");
  await expect(page.locator("#modePanel")).toContainText("仍可被複製");
  await dragOnPage(page, [400, 700], [500, 740]);
  await added(page);

  await mode(page, "redact");
  await dragOnPage(page, [60, 60], [400, 110]); // 蓋住「報價單 編號 A123」
  await added(page);

  // 復原最後一步（塗黑）再重做
  await page.click("#undo");
  await expect(page.locator("#redo")).toBeEnabled();
  await page.click("#redo");
  await expect(page.locator("#redo")).toBeDisabled();

  const out = await save(page, info.outputDir);
  const text = textOf(out);
  expect(text).toContain("Approved by QA");
  expect(text).toContain("已核准");
  expect(text).not.toContain("報價單"); // 塗黑真的刪掉
  expect(colorAt(out, 440, 720)).toEqual([255, 255, 255]);
  // 畫筆的線：在 x=175 附近一小段直欄裡找最紅的點
  const ink = Array.from({ length: 24 }, (_, k) => colorAt(out, 175, 643 + k)).sort((p, q) => (q[0] - q[1]) - (p[0] - p[1]))[0];
  expect(ink[0]).toBeGreaterThan(150); expect(ink[1]).toBeLessThan(120);
  const hl = colorAt(out, 375, 655);
  expect(hl[0]).toBeGreaterThan(200); expect(hl[2]).toBeLessThan(200);
  expect(errors).toEqual([]);
});

test("插入圖片與手寫／打字簽名", async ({ page }, info) => {
  const errors = await openEditor(page);
  // 圖片：上半紅、下半藍
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 40], false);
  const px = pix.getPixels();
  for (let i = 0; i < 1600; i++) { const top = i < 800; px[i * 3] = top ? 255 : 0; px[i * 3 + 1] = 0; px[i * 3 + 2] = top ? 0 : 255; }
  const png = Buffer.from(pix.asPNG());

  await mode(page, "image");
  // 還沒選圖就點頁面 → 提示
  const c = await at(page, 300, 300);
  await page.mouse.click(c.x, c.y);
  await expect(page.locator("#status")).toContainText("請先選擇圖片");
  await page.setInputFiles("#annotImage", { name: "a.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".annot-preview")).toBeVisible();
  await dragOnPage(page, [100, 300], [200, 400]);
  await added(page);

  await mode(page, "sign");
  const pad = (await page.locator("#sigPad").boundingBox())!;
  await page.mouse.move(pad.x + 20, pad.y + pad.height * 0.6);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(pad.x + 20 + k * 20, pad.y + pad.height * (0.6 + 0.2 * Math.sin(k)));
  await page.mouse.up();
  const s = await at(page, 400, 750);
  await page.mouse.click(s.x, s.y);
  await added(page);

  await page.click("#sig-type");
  await page.fill("#sigName", "Alex Chen");
  await dragOnPage(page, [350, 200], [550, 260]);
  await added(page);

  const out = await save(page, info.outputDir);
  expect(colorAt(out, 150, 320)).toEqual([255, 0, 0]);
  expect(colorAt(out, 150, 380)).toEqual([0, 0, 255]);
  const doc = mupdf.Document.openDocument(out, "application/pdf") as mupdf.PDFDocument;
  const xo: string[] = [];
  (doc.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("XObject").forEach((_v: unknown, k: string | number) => xo.push(String(k)));
  expect(xo.filter(k => k.startsWith("EdImg")).length).toBe(3);
  // 簽名區域有深藍色筆畫
  const sig = mupdf.Document.openDocument(out, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const W = sig.getWidth(), spx = sig.getPixels();
  let dark = 0;
  for (let y = 715; y < 785; y++) for (let x = 315; x < 485; x++) { const o = (y * W + x) * 3; if (spx[o + 2] > spx[o] + 40 && spx[o] < 120) dark++; }
  expect(dark).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test("切換回改文字模式：點文字可直接編輯", async ({ page }) => {
  await openEditor(page);
  await mode(page, "draw");
  await expect(page.locator("#drawLayer")).toBeVisible();
  await mode(page, "edit");
  await expect(page.locator("#drawLayer")).toBeHidden();
  await page.locator(".box").first().click();
  await expect(page.locator(".inline-edit")).toBeVisible();
});
