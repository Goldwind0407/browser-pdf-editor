// 2026-12-14 Duet／Muse 複查報告的修正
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
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("改了字級套用後，重新選回的那一行不再蓋預覽（字級欄四捨五入不算改過；以前會蓋住陰影等實際結果）", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "zh.pdf", mimeType: "application/pdf", buffer: textPdf(["今天天氣晴朗。"]) });
  await page.locator(".span-item", { hasText: "今天天氣" }).click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.locator("#eSize").fill("13.37");
  await page.locator("#apply").click();
  await expect(page.locator("#status")).toContainText("已套用");
  await expect(page.locator("#eSize")).toHaveValue("13.4");
  await expect(page.locator(".preview .preview-text")).toHaveCount(0);
  await expect(page.locator(".preview canvas")).toHaveCount(0);
});
