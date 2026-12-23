// 編輯中預覽實際結果：停下來不打字時，頁面上畫的是套用後的樣子（原字型），編輯框的字變透明、只留游標
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });

test("直接編輯：停下來就顯示實際結果（原字型），再打字立刻切回編輯；套用後和預覽一樣", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator(".box").first()).toBeVisible({ timeout: 20_000 });
  await page.locator('.box[title*="Total"]').click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  // 沒改字：不預覽
  await page.waitForTimeout(700);
  await expect(page.locator(".true-preview")).toHaveCount(0);
  await ed.press("End");
  await ed.pressSequentially("!");
  // 停下來：出現實際結果的圖，編輯框字變透明、游標還看得到
  await expect(page.locator(".true-preview")).toHaveCount(1, { timeout: 10_000 });
  await expect(ed).toHaveClass(/previewing/);
  const style = await ed.evaluate(el => { const cs = getComputedStyle(el); return { color: cs.color, caret: cs.caretColor }; });
  expect(style.color).toBe("rgba(0, 0, 0, 0)");
  expect(style.caret).not.toBe("rgba(0, 0, 0, 0)");
  // 預覽的圖有畫出字（不是空白）
  const ink = await page.locator(".true-preview").evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] < 600) n++; return n;
  });
  expect(ink).toBeGreaterThan(50);
  // 再打字：立刻切回瀏覽器字型編輯
  await ed.pressSequentially("!");
  await expect(page.locator(".true-preview")).toHaveCount(0);
  await expect(ed).not.toHaveClass(/previewing/);
  await expect(page.locator(".true-preview")).toHaveCount(1, { timeout: 10_000 });
  // 套用：文件改了，預覽拿掉
  await ed.press("Control+Enter");
  await expect(page.locator('.box[title*="USD!!"]')).toBeVisible();
  await expect(page.locator(".true-preview")).toHaveCount(0);
  // 預覽不會留下修改：只有一步可以復原
  await page.click("#undo");
  await expect(page.locator('.box[title*="USD!!"]')).toHaveCount(0);
  await expect(page.locator("#undo")).toBeDisabled();
  expect(errors).toEqual([]);
});

/** 「Total: 100」後面緊接「kg」，右邊遠處另一欄「Note」 */
function pushPdf() {
  const lato = new mupdf.Font("Lato", fs.readFileSync(path.join(FIX, "../../public/fonts/Lato-Regular.ttf")));
  const w = (t: string, s: number) => [...t].reduce((a, ch) => a + lato.advanceGlyph(lato.encodeCharacter(ch.codePointAt(0)!)) * s, 0);
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(lato, "Latin");
  const cx = 72 + w("Total: 100", 12) + 4;
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F1: font } }),
    `BT /F1 12 Tf 72 700 Td (Total: 100) Tj ET BT /F1 10 Tf ${cx} 700 Td (kg) Tj ET BT /F1 12 Tf 400 700 Td (Note) Tj ET`));
  return { name: "push.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) };
}

test("預覽看得到後面的字被往右推；推到碰到右邊的欄位時，預覽就標紅並說明，改短就恢復", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pushPdf());
  const line = page.locator('.box[title^="Total"]');
  await expect(line).toHaveAttribute("title", "Total: 100 kg", { timeout: 20_000 });
  const orig = (await line.boundingBox())!;
  const note = (await page.locator('.box[title="Note"]').boundingBox())!;
  await line.click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await ed.press("End");
  for (let k = 0; k < 3; k++) await ed.press("ArrowLeft"); // 游標移到「100」後面
  await ed.pressSequentially("000");
  const pv = page.locator(".true-preview");
  await expect(pv).toHaveCount(1, { timeout: 10_000 });
  const pb = (await pv.boundingBox())!;
  expect(pb.x + pb.width).toBeGreaterThan(orig.x + orig.width + 15); // kg 推過去之後也在預覽範圍裡
  // 一直加：碰到右邊的 Note → 預覽時就標紅並說明
  await ed.pressSequentially("0".repeat(40));
  await expect(ed).toHaveClass(/error/, { timeout: 10_000 });
  await expect(page.locator("#status")).toContainText("這一行放不下");
  await expect(pv).toHaveCount(0);
  for (let k = 0; k < 40; k++) await ed.press("Backspace");
  await expect(ed).not.toHaveClass(/error/);
  await expect(pv).toHaveCount(1, { timeout: 10_000 });
  // 套用：kg 真的往右移了（整行變寬）、Note 沒動
  await ed.press("Control+Enter");
  const after = page.locator('.box[title="Total: 100000 kg"]');
  await expect(after).toBeVisible();
  // 套用後框會重畫：重試到量得到為止
  await expect.poll(async () => { const b = await after.boundingBox(); return b ? b.x + b.width : 0; }).toBeGreaterThan(orig.x + orig.width + 15);
  await expect.poll(async () => (await page.locator('.box[title="Note"]').boundingBox())?.x ?? -1).toBeCloseTo(note.x, 0);
});
test("右邊那一欄的金額多一位數：不會被換行（右邊界照整頁的邊距算，不是照這一欄的位置）", async ({ page }) => {
  const lato = new mupdf.Font("Lato", fs.readFileSync(path.join(FIX, "../../public/fonts/Lato-Regular.ttf")));
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(lato, "Latin");
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F1: font } }),
    "BT /F1 11 Tf 56 700 Td (Website illustration) Tj ET BT /F1 11 Tf 500 700 Td (NT$9,150) Tj ET"));
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "amount.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) });
  const box = page.locator('.box[title="NT$9,150"]');
  await expect(box).toBeVisible({ timeout: 20_000 });
  await box.click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await ed.press("Control+a");
  await ed.pressSequentially("NT$10,150");
  await expect(ed).not.toHaveClass(/wrapping/);
  await ed.press("Control+Enter");
  await expect(page.locator('.box[title="NT$10,150"]')).toBeVisible();
});

test("放不下：提示後面有「縮小到 X pt」，按了就改字級、重新預覽，套用成功", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pushPdf());
  const line = page.locator('.box[title^="Total"]');
  await expect(line).toHaveAttribute("title", "Total: 100 kg", { timeout: 20_000 });
  await line.click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await ed.press("End");
  for (let k = 0; k < 3; k++) await ed.press("ArrowLeft");
  await ed.pressSequentially("0".repeat(40));
  await expect(ed).toHaveClass(/error/, { timeout: 10_000 });
  const fit = page.locator("#status .fit-size");
  await expect(fit).toContainText(/縮小到 [\d.]+ pt 放得下/);
  const want = Number((await fit.textContent())!.match(/[\d.]+/)![0]);
  expect(want).toBeLessThan(12);
  await fit.click();
  // 字級改了、錯誤拿掉、編輯框仍在編輯中，重新預覽
  await expect(page.locator("#eSize")).toHaveValue(String(want));
  await expect(ed).not.toHaveClass(/error/);
  await expect(ed).toBeFocused();
  await expect(page.locator(".true-preview")).toHaveCount(1, { timeout: 10_000 });
  await ed.press("Control+Enter");
  // kg 推到 Note 旁邊（間距變小，合成同一行），Note 還在
  await expect(page.locator(`.box[title^="Total: 100${"0".repeat(40)} kg"]`)).toHaveAttribute("title", /Note$/);
});

test("側邊面板套用時放不下：錯誤訊息後面也有縮小按鈕", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 1,200,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000 USD");
  await page.click("#apply");
  await expect(page.locator("#editError")).toContainText(/比範圍長了約|這一行放不下/);
  await page.locator("#editError .fit-size").click();
  await expect(page.locator("#editError")).toBeEmpty();
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "000,000 USD" })).toHaveCount(1);
});

test("整段編輯：預覽後編輯框的行數和實際寫出的一樣（字距照實際寬度校正）", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("para.pdf"));
  const box = page.locator('.box[title^="本計畫"]');
  await expect(box).toHaveCount(1, { timeout: 20_000 });
  const b = (await box.boundingBox())!;
  await box.click({ position: { x: b.width * 0.5, y: 4 } });
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  const original = await ed.inputValue();
  const at = original.indexOf("提升學生的") + 5;
  await ed.evaluate((el, k) => (el as HTMLTextAreaElement).setSelectionRange(k, k), at);
  await ed.pressSequentially("學習與思考");
  const pv = page.locator(".true-preview");
  // 打的字要用備援字型：線上測試時字型從網路下載，偶爾超過 10 秒
  await expect(pv).toHaveCount(1, { timeout: 30_000 });
  await expect(ed).toHaveClass(/previewing/);
  // 編輯框的行數（瀏覽器斷行）＝ 套用後的行數
  const rows = await ed.evaluate((el: HTMLTextAreaElement) => {
    const cs = getComputedStyle(el);
    const prev = el.style.height; el.style.height = "0px";
    const h = el.scrollHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    el.style.height = prev;
    return Math.round(h / parseFloat(cs.lineHeight));
  });
  await ed.press("Control+Enter");
  await expect(ed).toHaveCount(0);
  const after = page.locator('.box[title^="本計畫"]');
  await expect(after).toHaveCount(1);
  // 套用後框會重畫（WebKit 偶爾量到 null）：重試到量得到為止
  let ab: { x: number; y: number; width: number; height: number } | null = null;
  await expect.poll(async () => (ab = await after.boundingBox()) !== null).toBe(true);
  // 切回整行：數這一段實際寫成幾行
  await page.locator("#paraMode").uncheck();
  await expect.poll(() => page.locator(".box").evaluateAll((els, r) => r && els.filter(e => {
    const q = e.getBoundingClientRect(), cy = q.y + q.height / 2;
    return cy > r.y && cy < r.y + r.height && q.x < r.x + r.width && q.x + q.width > r.x;
  }).length, ab)).toBe(rows);
});
