// 12/24 第十二輪報告（Duet）：預覽不變黑體、窄畫面的工具列不被下載按鈕蓋住、掃描提示說對位置、補字的字型只抓一次
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./test";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("黑體已經預載、補字用的是宋體：套用後重新選取，不會再下載一次，也認得出是檔案裡的字型", async ({ page }) => {
  // 一行思源黑體（開檔後會預載黑體）＋一行 Times（補中文字要用宋體）
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  const sans = new mupdf.Font("NotoSansTC-Regular", new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts/NotoSansTC-Regular.ttf"))));
  fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Times-Roman"), "Latin")); fonts.put("F2", doc.addFont(sans)); res.put("Font", fonts);
  const hex = [..."本季度營收穩定成長"].map(ch => sans.encodeCharacter(ch).toString(16).padStart(4, "0")).join("");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, `BT /F2 12 Tf 60 740 Td <${hex}> Tj ET BT /F1 12 Tf 60 700 Td (Price per unit) Tj ET`));
  doc.subsetFonts();
  const loaded: string[] = [];
  page.on("requestfinished", r => { const m = /fonts\/([^/]+\.ttf)/.exec(r.url()); if (m) loaded.push(m[1]); });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) });
  await expect.poll(() => loaded, { timeout: 30_000 }).toContain("NotoSansTC-Regular.ttf");
  await page.locator('.box[title*="Price"]').click();
  const ed = page.locator(".inline-edit");
  await ed.fill("Price per unit 單價");
  await expect(page.locator("#planNote")).toContainText("Noto Serif TC", { timeout: 30_000 });
  // 從這裡開始記下每一則狀態訊息
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] }, st = document.querySelector("#status")!;
    w.said = [];
    new MutationObserver(() => w.said.push(st.textContent ?? "")).observe(st, { childList: true, subtree: true, characterData: true });
  });
  await ed.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("已套用");
  await page.locator('.box[title*="單價"]').click();
  await expect(page.locator("#planNote")).toHaveClass(/ok/, { timeout: 30_000 });
  await expect(page.locator("#planNote")).toContainText("原");
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said.filter(s => s.includes("下載"))).toEqual([]);
});
