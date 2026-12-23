import { test, expect, type Page } from "./test";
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
const textOf = (b: Buffer) => mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText("").asText();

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

test("簽名庫：放過的簽名記在這個瀏覽器，重新開檔後從「已儲存」直接選用、可刪除", async ({ page }) => {
  await openEditor(page);
  await mode(page, "sign");
  const pad = (await page.locator("#sigPad").boundingBox())!;
  await page.mouse.move(pad.x + 20, pad.y + pad.height * 0.6);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(pad.x + 20 + k * 20, pad.y + pad.height * (0.6 + 0.2 * Math.sin(k)));
  await page.mouse.up();
  // 預設不記住（共用電腦上別人看得到），要自己勾
  await expect(page.locator("#sigRemember")).not.toBeChecked();
  await page.check("#sigRemember");
  const s = await at(page, 400, 750);
  await page.mouse.click(s.x, s.y);
  await added(page);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("sfp-signatures") ?? "[]").length)).toBe(1);

  // 重新開檔：已儲存的簽名還在
  await openEditor(page);
  await mode(page, "sign");
  await page.click("#sig-saved");
  await expect(page.locator(".sig-saved-item")).toHaveCount(1);
  await page.locator(".sig-saved-pick").click();
  await expect(page.locator(".sig-saved-item.on")).toHaveCount(1);
  const s2 = await at(page, 300, 500);
  await page.mouse.click(s2.x, s2.y);
  await added(page);
  // 用已儲存的簽名不會重複存
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("sfp-signatures") ?? "[]").length)).toBe(1);
  await page.locator(".sig-saved-del").click();
  await expect(page.locator(".sig-saved-item")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("sfp-signatures"))).toBe("[]");
});

test("形狀：選箭頭、方框拖拉畫出來，存檔後在對的位置；Shift 畫正方形", async ({ page }, info) => {
  const errors = await openEditor(page);
  await mode(page, "shape");
  await page.click("#shape-rect");
  await expect(page.locator("#shape-rect")).toHaveAttribute("aria-pressed", "true");
  await page.fill("#shapeColor", "#ff0000");
  await dragOnPage(page, [100, 300], [200, 360]);
  await added(page);
  await page.click("#shape-arrow");
  await dragOnPage(page, [300, 500], [450, 500]);
  await added(page);
  // Shift：方框變正方形（往右下拖 100×40 → 100×100）
  await page.click("#shape-rect");
  await page.keyboard.down("Shift");
  await dragOnPage(page, [100, 600], [200, 640]);
  await page.keyboard.up("Shift");
  await added(page);
  await expect(page.locator('.obj-box[data-kind="shape"]')).toHaveCount(3);
  const out = await save(page, info.outputDir);
  const red = (c: number[]) => c[0] > 200 && c[1] < 80 && c[2] < 80;
  // 滑鼠座標換成頁面座標可能差零點幾 pt（各瀏覽器不同）：在附近 ±3 pt 找紅色筆畫
  const redNear = (x: number, y: number) => {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (red(colorAt(out, x + dx, y + dy))) return true;
    return false;
  };
  expect(redNear(100, 330)).toBe(true);
  expect(colorAt(out, 150, 330)).toEqual([255, 255, 255]);
  expect(redNear(150, 700)).toBe(true); // 正方形的下邊在 y=700
  expect(colorAt(out, 150, 650)).toEqual([255, 255, 255]);
  const arrowPx = colorAt(out, 375, 500);
  expect(arrowPx[0]).toBeGreaterThan(150);
  expect(errors).toEqual([]);
});

test("快捷鍵：數字鍵切換工具、Esc 回改文字、Ctrl+加減縮放、Ctrl+0 符合寬度、? 顯示列表", async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("7");
  await expect(page.locator('#modebar [data-mode="shape"]')).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator('#modebar [data-mode="edit"]')).toHaveAttribute("aria-pressed", "true");
  const label = page.locator("#zoomLabel");
  await expect(label).toHaveText("100%");
  await page.keyboard.press("Control+Equal");
  await expect(label).toHaveText("125%");
  await page.keyboard.press("Control+Minus");
  await page.keyboard.press("Control+Minus");
  await expect(label).toHaveText("80%");
  await page.keyboard.press("Control+Digit0");
  await expect(label).toHaveText("100%");
  await page.keyboard.press("?");
  await expect(page.locator("#keysDialog")).toBeVisible();
  await expect(page.locator("#keysDialog kbd").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#keysDialog")).toBeHidden();
  await page.click("#keysBtn");
  await expect(page.locator("#keysDialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("加文字選字型：預設用這份 PDF 裡的字型；選了「Total」那套，寫出來的字型和原文相同；缺字會說明改用哪套", async ({ page }, info) => {
  const errors = await openEditor(page);
  await mode(page, "text");
  const sel = page.locator("#tbFont");
  await expect(sel).not.toHaveValue("");
  await expect(sel.locator("optgroup option")).not.toHaveCount(0);
  const opt = sel.locator("option", { hasText: "Total" });
  await sel.selectOption(await opt.getAttribute("value"));
  await expect(page.locator("#tbBold")).toBeHidden();
  const p = await at(page, 300, 500);
  await page.mouse.click(p.x, p.y);
  await page.locator("#newText").pressSequentially("Total 1,200");
  await expect(page.locator("#tbFontNote")).toContainText("完全一致");
  await page.keyboard.press("Control+Enter");
  await added(page);
  // 缺字：中文字不在這套英文字型裡 → 說明改用哪一套
  const p2 = await at(page, 300, 560);
  await page.mouse.click(p2.x, p2.y);
  await page.locator("#newText").pressSequentially("Total 你好");
  await expect(page.locator("#tbFontNote")).toContainText("沒有這些字");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("沒有這些字", { timeout: 30_000 });
  const out = await save(page, info.outputDir);
  const lines = (b: Buffer) => JSON.parse(mupdf.Document.openDocument(b, "application/pdf").loadPage(0).toStructuredText("").asJSON())
    .blocks.flatMap((x: { lines?: { text: string; font: { name: string } }[] }) => x.lines ?? []) as { text: string; font: { name: string } }[];
  const orig = lines(BASIC).find(l => l.text.includes("Total"))!.font.name;
  const added1 = lines(out).find(l => l.text.trim() === "Total 1,200")!;
  expect(added1.font.name).toBe(orig);
  expect(textOf(out)).toContain("你好");
  expect(errors).toEqual([]);
});
