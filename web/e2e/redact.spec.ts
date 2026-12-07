// 白底遮蓋 vs 塗黑：在網站編輯器實際拖拉操作，下載後直接檢查檔案內容（不只看畫面）
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import * as mupdf from "mupdf";

test.use({ viewport: { width: 1400, height: 1800 } });

/** A4：上面一行要白底遮蓋，下面一行要塗黑；塗黑那行底下還有一張紅色圖片與一條藍線 */
function makePdf() {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary(), xo = doc.newDictionary();
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin"));
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 100, 40], false);
  pix.clear(0);
  const px = pix.getPixels();
  for (let i = 0; i < px.length; i += 3) { px[i] = 230; px[i + 1] = 20; px[i + 2] = 20; } // 紅色
  xo.put("Im1", doc.addImage(new mupdf.Image(pix)));
  res.put("Font", fonts); res.put("XObject", xo);
  // PDF 座標（左下原點）：白底那行 y=742（頁面座標約 100），塗黑那行 y=642（約 200）
  const ops = [
    "BT /F1 14 Tf 72 742 Td (WHITE-SECRET 111-222-333) Tj ET",
    "q 300 0 0 40 300 630 cm /Im1 Do Q",
    "0 0 1 RG 2 w 72 636 m 520 636 l S",
    "BT /F1 14 Tf 72 642 Td (BLACK-SECRET 444-555-666) Tj ET",
    "BT /F1 14 Tf 72 500 Td (Untouched line stays) Tj ET",
  ].join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

async function at(page: Page, x: number, y: number) {
  const b = (await page.locator("#pageBox").boundingBox())!;
  return { x: b.x + x * b.width / 595, y: b.y + y * b.height / 842 };
}
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.up();
}
/** 檔案裡所有串流（解壓後）的原始內容合在一起：不靠閱讀器，直接看檔案裡有沒有這些字 */
function rawStreams(b: Buffer) {
  const doc = mupdf.Document.openDocument(b, "application/pdf") as mupdf.PDFDocument;
  let all = "";
  for (let n = 1; n < doc.countObjects(); n++) {
    const o = doc.newIndirect(n);
    try { if (o.isStream()) all += o.readStream().asString() + "\n"; } catch { /* 圖片等二進位 */ }
  }
  return all;
}

test("白底遮蓋只是蓋住（文字還在檔案裡）；塗黑真的刪除文字、框內圖片像素、碰到的線條", async ({ page }, info) => {
  const src = makePdf();
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "secret.pdf", mimeType: "application/pdf", buffer: src });
  await expect(page.locator("#editor")).toBeVisible();

  // 白底遮蓋：蓋住上面那行
  await page.click('#modebar [data-mode="whiteout"]');
  await drag(page, [66, 84], [330, 106]);
  await expect(page.locator("#status")).toContainText("已加入", { timeout: 30_000 });
  // 塗黑：蓋住下面那行（連同底下的紅色圖片左半部與藍線）
  await page.click('#modebar [data-mode="redact"]');
  await drag(page, [66, 184], [460, 216]);
  await expect(page.locator("#status")).toContainText("已加入", { timeout: 30_000 });

  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = info.outputPath("edited.pdf");
  await dl.saveAs(file);
  const out = fs.readFileSync(file);

  const doc = mupdf.Document.openDocument(out, "application/pdf");
  const text = doc.loadPage(0).toStructuredText().asText();
  const raw = rawStreams(out);
  // 圖片：找出檔案裡的圖片，看左半部（被塗黑的範圍）是否還是紅色
  const imgs: { w: number; h: number; redLeft: number; redRight: number }[] = [];
  doc.loadPage(0).run(new mupdf.Device({
    fillImage(image: mupdf.Image) {
      const p = image.toPixmap(); const w = p.getWidth(), h = p.getHeight(), n = p.getNumberOfComponents(), d = p.getPixels();
      let l = 0, r = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const o = (y * w + x) * n; const red = d[o] > 180 && d[o + 1] < 80;
        if (red) { if (x < w * 0.45) l++; else if (x > w * 0.6) r++; }
      }
      imgs.push({ w, h, redLeft: l, redRight: r });
    },
  }), mupdf.Matrix.identity);

  // 藍線一半在黑框內、一半在框外：碰到黑框就整條刪掉（不能被蓋住的那段還留在檔案裡）
  let blue = 0;
  doc.loadPage(0).run(new mupdf.Device({
    strokePath(_p: mupdf.Path, _s: mupdf.StrokeState, _ctm: mupdf.Matrix, _cs: mupdf.ColorSpace, color: number[]) { if (color.length === 3 && color[2] > 0.9 && color[0] < 0.1) blue++; },
  }), mupdf.Matrix.identity);

  expect(text).toContain("WHITE-SECRET 111-222-333"); // 白底遮蓋：複製得到
  expect(raw).toContain("WHITE-SECRET 111-222-333"); // 檔案裡還在
  expect(text).not.toMatch(/BLACK-SECRET|444-555-666/); // 塗黑：複製不到
  expect(raw).not.toMatch(/BLACK-SECRET|444-555-666/); // 檔案裡也沒有
  expect(text).toContain("Untouched line stays");
  expect(blue).toBe(0);
  // 圖片：黑框只蓋到圖片下面約 70%，左半部框內的紅色像素清掉，最上面沒蓋到的一條（約 45×12）與右半部保留
  expect(imgs).toHaveLength(1);
  expect(imgs[0].redLeft).toBeLessThan(600);
  expect(imgs[0].redRight).toBeGreaterThan(1400);
});
