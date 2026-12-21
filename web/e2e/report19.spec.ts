// 12/21 第十輪報告（Duet、Muse）：側邊改大字級，頁面上的編輯框還是折成兩行
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

/** 一頁文字（每行 [文字, y, 字級]），字型子集化 */
function onePage(lines: [string, number, number][], font: string): Buffer {
  const fo = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", font))));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(fo);
  const hex = (s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, lines.map(([t, y, s]) => `BT /F1 ${s} Tf 57 ${y} Td <${hex(t)}> Tj ET`).join("\n")));
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

const LINE = "本季度营收稳定成长。团队下周将检讨预算、招募计划与客户反馈，确认后再正式核准。";

test("单行文字在侧边改大字级：页面上的编辑框维持一行（以前编辑框自己折成两行，第二行盖到下一段）", async ({ page }) => {
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: onePage([["季度运营报告", 775, 22], [LINE, 742, 12], ["价格：每单位 1,280 元", 700, 14]], "NotoSansSC-Regular.ttf") });
  await page.locator(`.box[title^="本季度"]`).click({ position: { x: 20, y: 4 } });
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await page.fill("#eSize", "16");
  await expect(page.locator("#editError .fit-size")).toBeVisible();
  await expect(ed).not.toHaveClass(/wrapping/);
  const one = await ed.evaluate(el => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight));
  expect(one).toBeLessThan(1.6);
  // 回到頁面上的編輯框打字：照舊自動換行
  await ed.click();
  await ed.press("End");
  await ed.pressSequentially("预算", { delay: 20 });
  await expect(ed).toHaveClass(/wrapping/);
});
