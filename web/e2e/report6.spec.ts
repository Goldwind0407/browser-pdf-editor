// 2026-12-13 兩份外部測試報告第四階段：要原檔才能重現的問題（測試檔都在這裡產生，不用測試者的檔案）
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const fontBytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", f)));

/** 第一行中文夾英文數字（全形、半形混排）；第二行是字距拉開的「SALE」（每個字母分開畫、中間沒有空白字元） */
function findPdf(): Buffer {
  const tc = new mupdf.Font("F", fontBytes("NotoSansTC-Regular.ttf"));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(tc);
  const helv = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); fonts.put("F2", helv); res.put("Font", fonts);
  const hex = (s: string) => [...s].map(ch => tc.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const sale = [..."SALE"].map((ch, k) => `BT /F2 28 Tf ${60 + k * 34} 680 Td (${ch}) Tj ET`).join("\n");
  const body = `BT /F1 16 Tf 50 760 Td <${hex("價格合計：")}> Tj ET\nBT /F1 16 Tf 130 760 Td <${hex("NT$1,280")}> Tj ET\n${sale}`;
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, body));
  doc.subsetFonts();
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("尋找：中文夾英文時反白對到真正的位置；字距拉開的字也找得到；全部取代後不留舊反白；換檔不帶搜尋字", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "find.pdf", mimeType: "application/pdf", buffer: findPdf() });
  await expect(page.locator("#editor")).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.fill("#findInput", "NT$");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  const hit = page.locator("#pageBox .find-hit.current");
  await expect(hit).toHaveCount(1);
  // 頁寬 595 pt：換算成 pt 比對。「NT$」從 x = 130 開始（依字數比例估會落在全形冒號附近）
  const box = (await page.locator("#pageBox").boundingBox())!;
  const hb = (await hit.boundingBox())!;
  const pt = (px: number) => (px / box.width) * 595;
  expect(Math.abs(pt(hb.x - box.x) - 130)).toBeLessThan(3);
  expect(pt(hb.width)).toBeLessThan(40);
  // 字距拉開的「SALE」
  await page.fill("#findInput", "sale");
  // S 到 E 跨了 4 個字母（等新的搜尋結果出來）
  await expect.poll(async () => pt((await page.locator("#pageBox .find-hit.current").boundingBox())?.width ?? 0)).toBeGreaterThan(110);
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  // 全部取代：改好後舊反白不留在頁面上
  await page.fill("#findInput", "NT$");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await page.fill("#replaceInput", "US$");
  await page.click("#replaceAll");
  await expect(page.locator("#status")).toContainText("已取代 1 處", { timeout: 60_000 });
  await expect(page.locator("#findCount")).toHaveText("找不到");
  await expect(page.locator("#pageBox .find-hit")).toHaveCount(0);
  // 換另一個檔：尋找列關掉、搜尋字清空
  page.on("dialog", d => void d.accept());
  await page.setInputFiles("#file", { name: "other.pdf", mimeType: "application/pdf", buffer: findPdf() });
  await expect(page.locator("#docName")).toHaveText("other.pdf");
  await expect(page.locator("#findBar")).toBeHidden();
  await expect(page.locator("#findInput")).toHaveValue("");
});

test("加文字打了表情符號：只略過表情符號，其他字照常加上並說明（B13）", async ({ page }, info) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "find.pdf", mimeType: "application/pdf", buffer: findPdf() });
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.click('#modebar [data-mode="text"]');
  await expect(page.locator('#modebar [data-mode="text"]')).toHaveAttribute("aria-pressed", "true");
  const b = (await page.locator("#pageBox").boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.3); // 字的下方、畫面內
  await page.locator("#newText").fill("Great job 😀 team");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("已略過無法寫成 PDF 文字的字", { timeout: 30_000 });
  await expect(page.locator("#status")).toContainText("😀");
  await expect(page.locator("#newText")).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = path.join(info.outputDir, "emoji.pdf");
  await dl.saveAs(file);
  const text = mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf").loadPage(0).toStructuredText("").asText();
  expect(text.replace(/\s+/g, " ")).toContain("Great job team");
});

function radioPdf(): Buffer {
  const doc = new mupdf.PDFDocument();
  const helvRef = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", helvRef); res.put("Font", fonts);
  const labels = ["Very good", "Okay", "Poor"];
  const body = labels.map((l, k) => `BT /F1 10 Tf 72 ${700 - k * 20} Td (${l}) Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 300, 800], 0, res, body));
  const page = doc.findPage(0);
  const annots = doc.newArray(); const fields = doc.newArray();
  const arr = (vs: number[]) => { const a = doc.newArray(); for (const v of vs) a.push(v); return a; };
  const parent = doc.newDictionary();
  parent.put("FT", doc.newName("Btn")); parent.put("T", doc.newString("satisfaction")); parent.put("Ff", 32768);
  const pref = doc.addObject(parent);
  const kids = doc.newArray();
  labels.forEach((_l, k) => {
    const w = doc.newDictionary();
    w.put("Type", doc.newName("Annot")); w.put("Subtype", doc.newName("Widget"));
    w.put("Rect", arr([56, 697 - k * 20, 68, 709 - k * 20])); w.put("P", page); w.put("F", 4); w.put("Parent", pref);
    const n = doc.newDictionary(); n.put("Off", doc.addStream("", {})); n.put("None", doc.addStream("0 g 2 2 8 8 re f", {}));
    const ap = doc.newDictionary(); ap.put("N", n); w.put("AP", ap); w.put("AS", doc.newName("Off"));
    const ref = doc.addObject(w); kids.push(ref); annots.push(ref);
  });
  parent.put("Kids", kids); fields.push(pref);
  const d = doc.newDictionary();
  d.put("Type", doc.newName("Annot")); d.put("Subtype", doc.newName("Widget")); d.put("FT", doc.newName("Tx"));
  d.put("T", doc.newString("date")); d.put("TU", doc.newString("Date (YYYY-MM-DD)"));
  d.put("Rect", arr([56, 600, 200, 620])); d.put("P", page); d.put("F", 4); d.put("DA", doc.newString("/Helv 10 Tf 0 g"));
  const dref = doc.addObject(d); annots.push(dref); fields.push(dref);
  page.put("Annots", annots);
  const form = doc.newDictionary(); form.put("Fields", fields);
  doc.getTrailer().get("Root").put("AcroForm", doc.addObject(form));
  return Buffer.from(doc.saveToBuffer("").asUint8Array());
}

test("填表單：單選按鈕報讀時有各自的選項名稱；日期填了不存在的日期會標出來、不產生檔案（B14）", async ({ page }) => {
  await page.goto("/zh-tw/fill-pdf-form/");
  await page.setInputFiles("#file", { name: "form.pdf", mimeType: "application/pdf", buffer: radioPdf() });
  await expect(page.getByRole("radio", { name: "satisfaction: Very good" })).toHaveCount(1);
  await expect(page.getByRole("radio", { name: "satisfaction: Poor" })).toHaveCount(1);
  const date = page.locator('input[data-name="date"]');
  await expect(date).toHaveAttribute("placeholder", "YYYY-MM-DD");
  await date.fill("2026/13/45");
  await date.blur();
  await expect(date).toHaveAttribute("aria-invalid", "true");
  // 錯誤固定在欄位正下方（不是畫面下方會自己消失的提示）
  const err = page.locator(".form-error");
  await expect(err).toContainText("不是有效的日期");
  const [eb, db] = [await err.boundingBox(), await date.boundingBox()];
  expect(eb!.y).toBeGreaterThanOrEqual(db!.y + db!.height - 1);
  expect(eb!.y).toBeLessThan(db!.y + db!.height + 12);
  await page.click("#run");
  await expect(page.locator(".result")).toHaveCount(0);
  await expect(date).toBeFocused();
  await date.fill("2026-12-14"); // 一改對就拿掉
  await expect(err).toBeHidden();
  await date.blur();
  await expect(date).not.toHaveAttribute("aria-invalid", "true");
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible();
});
