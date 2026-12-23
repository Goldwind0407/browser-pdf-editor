import { test, expect, type Page, type Request } from "./test";
import { isAnalytics } from "./analytics";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { unzipSync } from "fflate";

/** 測試目標網站（本機預覽或 BASE_URL 指定的正式網站）：只允許對它發出 GET 請求 */
const SITE = process.env.BASE_URL ?? "http://localhost:4173";
const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });
const open = (b: Buffer | Uint8Array) => mupdf.Document.openDocument(b, "application/pdf").asPDF()!;
const sizes = (b: Buffer | Uint8Array) => { const d = open(b); return Array.from({ length: d.countPages() }, (_, i) => { const r = d.loadPage(i).getBounds(); return [Math.round(r[2] - r[0]), Math.round(r[3] - r[1])]; }); };
const textOf = (b: Buffer | Uint8Array) => { const d = open(b); return Array.from({ length: d.countPages() }, (_, i) => d.loadPage(i).toStructuredText("").asText()).join("\n"); };

async function download(page: Page, out: string, button = "#downloadResult") {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  const file = path.join(out, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}
/** 監看：JS 錯誤與「上傳」（對目標網站以外、或非 GET 的請求） */
function watch(page: Page) {
  const errors: string[] = [], leaks: string[] = [];
  // 測試中途換頁時，正在下載的 PDF 引擎會被中斷（WebKit 會記成 Aborted(NetworkError)）；使用者看不到，不算錯誤
  page.on("pageerror", e => { if (!/^Aborted\(NetworkError/.test(e.message)) errors.push(e.message); });
  // blob:／data: 是瀏覽器記憶體裡的資料（例如圖片預覽），不是網路請求
  page.on("request", (r: Request) => { if (!isAnalytics(r, SITE) && (r.method() !== "GET" || !(r.url().startsWith(SITE) || /^(blob|data):/.test(r.url())))) leaks.push(`${r.method()} ${r.url()}`); });
  return () => { expect(leaks).toEqual([]); expect(errors).toEqual([]); };
}

/** A4、內容在左上 (100,100)–(300,140) 的一頁 PDF */
function boxPdf(pages = 1) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", font); res.put("Font", fonts);
  for (let i = 0; i < pages; i++)
    doc.insertPage(-1, doc.addPage([0, 0, 595.28, 841.89], 0, res, `0 g 100 701.89 200 40 re f BT /F1 12 Tf 1 g 110 715 Td (PAGE${i + 1}) Tj ET`));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("裁切：相同邊距；自動裁白邊", async ({ page }, info) => {
  const done = watch(page);
  await page.goto("/zh-tw/crop-pdf/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await expect(page.locator("#cropBox")).toBeVisible();
  await page.fill("#mTop", "20"); await page.fill("#mBottom", "20"); await page.fill("#mLeft", "10"); await page.fill("#mRight", "10");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已裁切 1 頁");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("box_cropped.pdf");
  const mm = 72 / 25.4;
  expect(sizes(out.bytes)[0]).toEqual([Math.round(595.28 - 20 * mm), Math.round(841.89 - 40 * mm)]);

  // 自動裁白邊
  await page.click("text=重新開始");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await page.locator("label.choice", { hasText: "自動裁掉" }).click();
  await page.fill("#pad", "0");
  await page.click("#run");
  const auto = await download(page, info.outputDir);
  const [w, h] = sizes(auto.bytes)[0];
  expect(w).toBeGreaterThan(195); expect(w).toBeLessThan(210);
  expect(h).toBeGreaterThan(35); expect(h).toBeLessThan(50);
  done();
});

test("裁切：「從這一頁偵測」把邊距填進欄位", async ({ page }) => {
  await page.goto("/crop-pdf/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await page.click("#detect");
  // 內容左邊在 100pt ≈ 35 mm
  await expect.poll(async () => Number(await page.inputValue("#mLeft"))).toBeGreaterThan(33);
  expect(Number(await page.inputValue("#mLeft"))).toBeLessThan(37);
});

test("調整頁面尺寸：A4 → Letter", async ({ page }, info) => {
  const done = watch(page);
  await page.goto("/zh-tw/resize-pdf/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf(2) });
  await page.selectOption("#paper", "Letter");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("Letter");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("box_Letter.pdf");
  expect(sizes(out.bytes)).toEqual([[612, 792], [612, 792]]);
  expect(textOf(out.bytes)).toContain("PAGE2");
  done();
});

test("調整頁面尺寸：自訂大小", async ({ page }, info) => {
  await page.goto("/resize-pdf/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await page.selectOption("#paper", "custom");
  await page.fill("#customW", "100"); await page.fill("#customH", "150");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  const mm = 72 / 25.4;
  expect(sizes(out.bytes)[0]).toEqual([Math.round(100 * mm), Math.round(150 * mm)]);
  // 選橫式：完成訊息寫實際的 150 × 100 mm
  await page.getByRole("button", { name: "Start over" }).click();
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await page.selectOption("#paper", "custom");
  await page.fill("#customW", "100"); await page.fill("#customH", "150");
  await page.check('input[name="ori"][value="landscape"]');
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("150 × 100 mm");
  const land = await download(page, info.outputDir);
  expect(sizes(land.bytes)[0]).toEqual([Math.round(150 * mm), Math.round(100 * mm)]);
});

test("擷取頁面：點選頁面合成一份；或各存一個檔（ZIP）", async ({ page }, info) => {
  const done = watch(page);
  await page.goto("/zh-tw/extract-pages/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf(5) });
  await expect(page.locator("#run")).toBeDisabled();
  await expect(page.getByText("點選要放進新 PDF 的頁面。")).toHaveCount(1); // 說明只出現一次
  await page.click('.page-card[data-page="1"]');
  await page.click('.page-card[data-page="3"]');
  await expect(page.locator("#pageInfo")).toContainText("已選 2 頁");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("box_extracted.pdf");
  const t = textOf(out.bytes);
  expect(open(out.bytes).countPages()).toBe(2);
  expect(t).toContain("PAGE2"); expect(t).toContain("PAGE4"); expect(t).not.toContain("PAGE1");

  await page.click("text=重新開始");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf(5) });
  await page.click('.page-card[data-page="0"]');
  await page.click('.page-card[data-page="4"]');
  await page.check("#separate");
  await page.click("#run");
  const zip = await download(page, info.outputDir);
  const files = Object.keys(unzipSync(new Uint8Array(zip.bytes))).sort();
  expect(files).toEqual(["box_p1.pdf", "box_p5.pdf"]);
  done();
});

test("文件資訊：讀出標題、修改後存檔；全部移除", async ({ page }, info) => {
  const done = watch(page);
  const doc = open(boxPdf());
  doc.setMetaData("info:Title", "Old title"); doc.setMetaData("info:Author", "Secret Person");
  const src = Buffer.from(doc.saveToBuffer("").asUint8Array());
  await page.goto("/zh-tw/pdf-metadata/");
  await page.setInputFiles("#file", { name: "meta.pdf", mimeType: "application/pdf", buffer: src });
  await expect(page.locator("#metaTitle")).toHaveValue("Old title");
  await expect(page.locator("#metaAuthor")).toHaveValue("Secret Person");
  await page.fill("#metaTitle", "新標題");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("meta.pdf");
  const d = open(out.bytes);
  expect(d.getMetaData("info:Title")).toBe("新標題");
  expect(d.getMetaData("info:Author")).toBe("Secret Person");

  await page.click("text=重新開始");
  await page.setInputFiles("#file", { name: "meta.pdf", mimeType: "application/pdf", buffer: src });
  await expect(page.locator("#metaTitle")).toHaveValue("Old title");
  await page.check("#rmMetadata");
  await page.click("#run");
  const clean = await download(page, info.outputDir);
  expect(Buffer.from(clean.bytes).toString("latin1")).not.toContain("Secret Person");
  expect(open(clean.bytes).getMetaData("info:Title") ?? "").toBe("");
  done();
});

test("修復：損壞的檔案修好；正常檔案顯示沒有損壞", async ({ page }, info) => {
  const done = watch(page);
  const broken = Buffer.from(boxPdf().toString("latin1").replace(/startxref\s+\d+/, "startxref\n999999"), "latin1");
  await page.goto("/zh-tw/repair-pdf/");
  await page.setInputFiles("#file", { name: "broken.pdf", mimeType: "application/pdf", buffer: broken });
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已修復", { timeout: 20_000 });
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("broken_repaired.pdf");
  expect(textOf(out.bytes)).toContain("PAGE1");

  await page.click("text=重新開始");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("沒有發現損壞");

  await page.click("text=重新開始");
  await page.setInputFiles("#file", { name: "junk.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") });
  await page.click("#run");
  await expect(page.locator("#repairError")).toContainText("無法修復"); // 固定在面板上
  done();
});

test("塗黑 PDF：開檔直接進塗黑模式，存檔後文字真的被刪掉", async ({ page }, info) => {
  const done = watch(page);
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/redact-pdf/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await expect(page.locator('#modebar [data-mode="redact"]')).toHaveAttribute("aria-pressed", "true");
  const b = (await page.locator("#pageBox").boundingBox())!;
  const k = b.width / 595.28;
  await page.mouse.move(b.x + 90 * k, b.y + 90 * k);
  await page.mouse.down();
  await page.mouse.move(b.x + 320 * k, b.y + 150 * k, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("#status")).toContainText("已加入", { timeout: 30_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(dl.suggestedFilename()).toBe("box_redacted.pdf");
  const file = path.join(info.outputDir, "redacted.pdf");
  await dl.saveAs(file);
  expect(textOf(fs.readFileSync(file))).not.toContain("PAGE1");
  done();
});

test("批次壓縮：一次加入兩個檔，下載 ZIP", async ({ page }, info) => {
  const done = watch(page);
  await page.goto("/zh-tw/compress-pdf/");
  await page.setInputFiles("#file", [pdf("multipage.pdf"), pdf("basic.pdf")]);
  await expect(page.locator(".file-card")).toHaveCount(2);
  await expect(page.locator("#run")).toHaveText("壓縮 2 個 PDF");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已壓縮 2 個檔案");
  const zip = await download(page, info.outputDir);
  expect(zip.name).toBe("compressed.zip");
  const files = Object.keys(unzipSync(new Uint8Array(zip.bytes))).sort();
  expect(files).toEqual(["basic_compressed.pdf", "multipage_compressed.pdf"]);
  done();
});

test("填寫表單：在頁面上的欄位輸入、勾選、選擇，存檔後值都在", async ({ page }, info) => {
  const done = watch(page);
  await page.goto("/zh-tw/fill-pdf-form/");
  await page.setInputFiles("#file", pdf("form.pdf"));
  // name、address、agree、plan（兩個單選按鈕算一個欄位）、country、id、notes
  await expect(page.locator("#fieldCount")).toContainText("7 個可填欄位");
  await page.fill('[data-name="name"]', "王小明");
  await page.fill('[data-name="address"]', "台北市\n信義路 1 號");
  await page.check('[data-name="agree"]');
  await page.locator('[data-name="plan"]').nth(1).check();
  await page.selectOption('[data-name="country"]', "Japan");
  await expect(page.locator('[data-name="id"]')).toBeDisabled();
  await page.fill('[data-name="notes"]', "page two");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("form_filled.pdf");
  const d = open(out.bytes);
  const v: Record<string, string> = {};
  for (let p = 0; p < d.countPages(); p++) for (const w of (d.loadPage(p) as mupdf.PDFPage).getWidgets()) {
    const on = w.getObject().get("AS");
    v[w.getName() + (w.getFieldType() === "radiobutton" ? `#${Object.keys(v).filter(k => k.startsWith("plan")).length}` : "")] = w.getFieldType() === "text" || w.getFieldType() === "combobox" ? w.getValue() : (on.isNull() ? "Off" : on.asName());
  }
  expect(v).toMatchObject({ name: "王小明", address: "台北市\n信義路 1 號", agree: "Yes", "plan#0": "Off", "plan#1": "Yes", country: "Japan", id: "A-001", notes: "page two" });
  // 中文欄位的外觀用嵌入的字型（不是沒嵌入的 Mincho，其他閱讀器才看得到）
  const apFonts: string[] = [];
  for (const w of (d.loadPage(0) as mupdf.PDFPage).getWidgets()) {
    if (w.getFieldType() !== "text") continue;
    w.getObject().get("AP").get("N").get("Resources").get("Font").forEach(f => apFonts.push(f.resolve().get("BaseFont").asName()));
  }
  expect(apFonts.join(",")).toMatch(/[A-Z]{6}[+]FormFont0/);
  expect(apFonts).not.toContain("Mincho");
  done();
});

test("填寫表單：平面化後沒有欄位；沒有表單的 PDF 顯示說明", async ({ page }, info) => {
  await page.goto("/fill-pdf-form/");
  await page.setInputFiles("#file", pdf("form.pdf"));
  await page.fill('[data-name="name"]', "Alice");
  await page.check("#flatten");
  await page.click("#run");
  const out = await download(page, info.outputDir);
  const d = open(out.bytes);
  expect((d.loadPage(0) as mupdf.PDFPage).getWidgets().length).toBe(0);
  expect(textOf(out.bytes)).toContain("Alice");

  await page.click("text=Start over");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator(".empty-form")).toContainText("no fillable form fields");
  await expect(page.locator(".empty-form a")).toHaveAttribute("href", "/edit-pdf/");
  await expect(page.locator("#run")).toBeDisabled();
});

function linesPdf(lines: string[][]) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", font); res.put("Font", fonts);
  for (const page of lines) doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, page.map((l, i) => `BT /F1 14 Tf 72 ${780 - i * 24} Td (${l}) Tj ET`).join("\n")));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("比較 PDF：標出差異、點清單跳到位置、下載加標記的檔案", async ({ page }, info) => {
  const done = watch(page);
  await page.goto("/zh-tw/compare-pdf/");
  await page.setInputFiles("#fileA", { name: "v1.pdf", mimeType: "application/pdf", buffer: linesPdf([["Price: 100 dollars", "Delivery in 5 days", "Thank you"], ["Page two"]]) });
  await page.setInputFiles("#fileB", { name: "v2.pdf", mimeType: "application/pdf", buffer: linesPdf([["Price: 120 dollars", "Thank you"], ["Page two", "Signed by Bob"]]) });
  await expect(page.locator("#cmpSummary")).toContainText("新增 1 處、刪除 1 處、修改 1 處");
  await expect(page.locator(".cmp-item")).toHaveCount(3);
  await expect(page.locator(".cmp-a .cmp-mark.del")).not.toHaveCount(0);
  await expect(page.locator(".cmp-b .cmp-mark.add")).not.toHaveCount(0);
  await page.locator(".cmp-item", { hasText: "Signed by Bob" }).click();
  await expect(page.locator(".cmp-mark.flash").first()).toBeInViewport();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#run")]);
  const file = path.join(info.outputDir, "compare.zip");
  await dl.saveAs(file);
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  expect(Object.keys(files).sort()).toEqual(["v1_old_marked.pdf", "v2_new_marked.pdf"]);
  const marked = open(files["v2_new_marked.pdf"]);
  expect((marked.loadPage(1) as mupdf.PDFPage).getAnnotations().map(a => a.getType())).toEqual(["Highlight"]);
  done();
});

test("比較 PDF：相同的檔案；掃描檔沒有文字", async ({ page }) => {
  await page.goto("/compare-pdf/");
  const same = linesPdf([["Hello world"]]);
  await page.setInputFiles("#fileA", { name: "a.pdf", mimeType: "application/pdf", buffer: same });
  await page.setInputFiles("#fileB", { name: "b.pdf", mimeType: "application/pdf", buffer: same });
  await expect(page.locator("#cmpSummary")).toContainText("No differences");
  await page.click("#again");
  await page.setInputFiles("#fileA", { name: "a.pdf", mimeType: "application/pdf", buffer: same });
  await page.setInputFiles("#fileB", pdf("scanned.pdf"));
  await expect(page.locator(".empty-form")).toContainText("no text");
});

test("OCR：掃描檔辨識後可以搜尋（英文＋繁中），引擎與語言資料都從本站載入", async ({ page }, info) => {
  test.setTimeout(180_000);
  const done = watch(page);
  await page.goto("/zh-tw/ocr-pdf/");
  await page.setInputFiles("#file", pdf("ocr.pdf"));
  // 繁中頁面預設勾選繁中＋英文
  await expect(page.locator("#lang-chi_tra")).toBeChecked();
  await expect(page.locator("#lang-eng")).toBeChecked();
  await page.check("#saveText");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已辨識 2 頁", { timeout: 150_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(info.outputDir, "ocr.zip");
  await dl.saveAs(file);
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  expect(Object.keys(files).sort()).toEqual(["ocr_ocr.pdf", "ocr_ocr.txt"]);
  const t = textOf(files["ocr_ocr.pdf"]);
  expect(t).toContain("Invoice number 2024-117");
  expect(t).toMatch(/台北市信義區/);
  const txt = new TextDecoder().decode(files["ocr_ocr.txt"]);
  expect(txt).toContain("3,480");
  // 中文字之間不插空白（文字檔才搜尋得到）
  expect(txt).toContain("台北市信義區");
  done();
});

test("OCR：辨識中可以取消（載入中、辨識到一半都能停），不產生檔案，之後可以重新執行", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/zh-tw/ocr-pdf/");
  await page.setInputFiles("#file", pdf("ocr.pdf"));
  await expect(page.locator("#ocrCancel")).toBeHidden();
  // 1. 一按執行就取消（還在載入辨識引擎）
  await page.click("#run");
  await page.click("#ocrCancel");
  await expect(page.locator("#status")).toContainText("已取消", { timeout: 60_000 });
  await expect(page.locator("#ocrCancel")).toBeHidden();
  await expect(page.locator("#run")).toBeEnabled();
  // 2. 辨識到一半取消
  await page.click("#run");
  await expect(page.locator("#status")).toContainText("第 1", { timeout: 120_000 });
  await page.click("#ocrCancel");
  await expect(page.locator("#status")).toContainText("已取消", { timeout: 30_000 });
  await expect(page.locator(".result-sub")).toHaveCount(0);
  await expect(page.locator("#run")).toBeEnabled();
  expect(errors).toEqual([]);
});

test("OCR：已經有文字的頁面略過；沒選語言會提示", async ({ page }) => {
  await page.goto("/ocr-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.uncheck("#lang-eng");
  await page.click("#run");
  await expect(page.locator("#status")).toContainText("at least one language");
  await page.check("#lang-eng");
  await page.click("#run");
  await expect(page.locator("#status")).toContainText("already has text");
});

test("編輯器版面：縮圖點了換頁、左側分頁記住選擇、浮動換頁列、編輯中收起標題區", async ({ page }) => {
  const done = watch(page);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator(".thumb-item")).toHaveCount(20);
  await expect(page.locator(".thumb-item.current")).toHaveAttribute("data-page", "0");
  await expect(page.locator(".page-nav")).toBeInViewport();
  await expect(page.locator(".tool-hero")).toBeHidden(); // 編輯中收起標題區
  await page.locator('.thumb-item[data-page="2"]').click();
  await expect(page.locator("#page")).toHaveValue("2");
  await expect(page.locator(".thumb-item.current")).toHaveAttribute("data-page", "2");
  await expect(page.locator('.box[title*="Page 3 heading"]')).toBeVisible();
  // 換到「文字區塊」分頁，重新整理後還記得
  await page.click("#tabText");
  await expect(page.locator("#spanList")).toBeVisible();
  await expect(page.locator("#thumbs")).toBeHidden();
  await page.reload();
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator("#tabText")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".span-item").first()).toBeVisible();
  done();
});

test("首頁：丟一個 PDF → 只顯示適合的工具 → 點了直接帶著檔案開啟（壓縮、編輯器）", async ({ page }) => {
  const done = watch(page);
  await page.goto("/zh-tw/");
  await page.setInputFiles("#homeFile", pdf("multipage.pdf"));
  await expect(page.locator("#homePick")).toBeVisible();
  await expect(page.locator("#homeFiles")).toHaveText("multipage.pdf");
  await expect(page.locator('#homeTools [data-slug="edit-pdf"]')).toBeVisible();
  await expect(page.locator('#homeTools [data-slug="merge-pdf"]')).toHaveCount(0);
  await expect(page.locator('#homeTools [data-slug="jpg-to-pdf"]')).toHaveCount(0);
  await page.locator('#homeTools [data-slug="compress-pdf"]').click();
  await expect(page).toHaveURL(/\/zh-tw\/compress-pdf\/$/); // 網址上的標記已拿掉
  await expect(page.locator(".file-head")).toContainText("multipage.pdf");
  await expect(page.locator("#run")).toBeVisible();
  await expect(page.locator('.preview-box canvas[data-loaded="1"]')).toBeVisible(); // 等引擎載完再重新整理（中途離開會被記成錯誤）
  // 重新整理不會再帶一次（已取出刪除）
  await page.reload();
  await expect(page.locator(".drop")).toBeVisible();
  await page.waitForLoadState("networkidle"); // 等這頁的程式載完再離開

  await page.goto("/zh-tw/");
  await page.setInputFiles("#homeFile", pdf("basic.pdf"));
  await page.locator('#homeTools [data-slug="edit-pdf"]').click();
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator("#docName")).toHaveText("basic.pdf");
  done();
});

test("首頁：兩個 PDF → 合併、比較；比較的兩個欄位自動填好；圖片只顯示轉 PDF", async ({ page }) => {
  await page.goto("/");
  await page.setInputFiles("#homeFile", [pdf("multipage.pdf"), pdf("basic.pdf")]);
  await expect(page.locator("#homeFiles")).toHaveText("2 files");
  const slugs = await page.locator("#homeTools .tool-card").evaluateAll(els => els.map(e => (e as HTMLElement).dataset.slug));
  expect(slugs).toEqual(["merge-pdf", "compress-pdf", "compare-pdf"]);
  await page.locator('#homeTools [data-slug="compare-pdf"]').click();
  await expect(page.locator("#cmpSummary")).toBeVisible();
  await expect(page.locator(".cmp-heads")).toContainText("multipage.pdf");
  await expect(page.locator(".cmp-heads")).toContainText("basic.pdf");

  await page.goto("/");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles("#homeFile", { name: "photo.png", mimeType: "image/png", buffer: png });
  const only = await page.locator("#homeTools .tool-card").evaluateAll(els => els.map(e => (e as HTMLElement).dataset.slug));
  expect(only).toEqual(["jpg-to-pdf"]);
});

test("接著處理：合併完點「壓縮 PDF」，合併結果直接帶過去", async ({ page }) => {
  const done = watch(page);
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("multipage.pdf"), pdf("basic.pdf")]);
  await page.click("#run");
  await expect(page.locator(".result")).toBeVisible();
  await page.locator('.result .next-tools a[href$="/compress-pdf/"]').click();
  await expect(page).toHaveURL(/\/zh-tw\/compress-pdf\/$/);
  await expect(page.locator(".file-head")).toContainText("multipage_merged.pdf");
  done();
});

test("編輯器：下載後出現「接著處理」，點了把改好的 PDF 帶到下一個工具", async ({ page }) => {
  const done = watch(page);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator(".box").first()).toBeVisible();
  await expect(page.locator("#nextBar")).toBeHidden();
  // 改一個字
  await page.locator('.box[title*="Total"]').click();
  await page.locator(".inline-edit").press("Control+a");
  await page.locator(".inline-edit").pressSequentially("Total: 9,999 USD");
  await page.locator(".inline-edit").press("Control+Enter");
  await expect(page.locator('.box[title*="9,999"]')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(dl.suggestedFilename()).toBe("basic_edited.pdf");
  await expect(page.locator("#nextBar")).toBeVisible();
  await expect(page.locator("#nextBar .next-chip")).toHaveCount(4);
  await page.locator('#nextBar .next-chip[href$="/compress-pdf/"]').click();
  await expect(page).toHaveURL(/\/zh-tw\/compress-pdf\/$/);
  await expect(page.locator(".file-head")).toContainText("basic_edited.pdf");
  await page.click("#run");
  const out = await download(page, test.info().outputDir);
  expect(textOf(out.bytes)).toContain("9,999");
  done();
});

/** 排版軟體輸出的中文：CID 字型（Adobe-CNS1、Identity-H）沒有 ToUnicode（同 tests/cidorder.test.ts） */
function cnsNoToUnicodePdf() {
  const CNS1: number[] = JSON.parse(fs.readFileSync(path.join(FIX, "../../public/cmaps/Adobe-CNS1.json"), "utf8"));
  const cidOf = (ch: string) => { const u = ch.codePointAt(0)!; for (let k = 0; k < CNS1.length; k += 3) if (u >= CNS1[k] && u <= CNS1[k + 1]) return CNS1[k + 2] + (u - CNS1[k]); throw new Error(ch); };
  const SUBSET = "四、坐標與函數";
  const font = new mupdf.Font("NotoSansTC", fs.readFileSync(path.join(FIX, "../../public/fonts/NotoSansTC-Regular.ttf")));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(font);
  const t0 = ref.resolve();
  t0.delete("ToUnicode"); t0.put("BaseFont", doc.newName("NotoSansTC-Regular"));
  const desc = t0.get("DescendantFonts").get(0).resolve();
  const si = doc.newDictionary(); si.put("Registry", doc.newString("Adobe")); si.put("Ordering", doc.newString("CNS1")); si.put("Supplement", 7);
  desc.put("CIDSystemInfo", si); desc.delete("W"); desc.put("DW", 1000);
  const cids = [...SUBSET].map(cidOf);
  const map = new Uint8Array((Math.max(...cids) + 1) * 2);
  [...SUBSET].forEach((ch, k) => { const g = font.encodeCharacter(ch); map[cids[k] * 2] = g >> 8; map[cids[k] * 2 + 1] = g & 255; });
  desc.put("CIDToGIDMap", doc.addStream(map, doc.newDictionary()));
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, `BT /F1 14 Tf 72 700 Td <${cids.map(c => c.toString(16).padStart(4, "0")).join("")}> Tj ET`));
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

test("編輯器：沒有 ToUnicode 的中文 CID 字型，載入 Adobe 字集表後沿用原字型（完全一致）", async ({ page }, info) => {
  const done = watch(page);
  const cmapReq: string[] = [];
  page.on("request", r => { if (r.url().includes("/cmaps/")) cmapReq.push(new URL(r.url()).pathname); });
  // 測試檔的字型剛好是思源黑體（網站字型目錄也有同名字型）：不載入目錄，確認走的是「原字型」這條路
  await page.route("**/fonts/catalog.json", r => r.fulfill({ status: 404, body: "" }));
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "book.pdf", mimeType: "application/pdf", buffer: cnsNoToUnicodePdf() });
  await expect(page.locator('.box[title*="坐標"]')).toBeVisible();
  expect(cmapReq).toEqual(["/cmaps/Adobe-CNS1.json"]);
  await page.locator('.box[title*="坐標"]').click();
  await page.locator(".inline-edit").press("Control+a");
  await page.locator(".inline-edit").pressSequentially("四、函數與坐標");
  await expect(page.locator("#planNote")).toContainText("使用原本的字型");
  await page.locator(".inline-edit").press("Control+Enter");
  await expect(page.locator('.box[title*="函數與坐標"]')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = path.join(info.outputDir, "book.pdf");
  await dl.saveAs(file);
  const out = fs.readFileSync(file);
  expect(textOf(out)).toContain("四、函數與坐標");
  // 用的是原本的字型（字集是 Adobe-CNS1），不是網站的備援字型（Identity）
  const d = open(out);
  const orderings: string[] = [];
  (d.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("Font").forEach((v: mupdf.PDFObject) =>
    orderings.push(v.resolve().get("DescendantFonts").get(0).resolve().get("CIDSystemInfo").resolve().get("Ordering").asString()));
  expect(orderings).toEqual(["CNS1"]);
  done();
});

test("編輯器：把圖片拖到頁面上 → 放在放開的位置（不會當成要開新 PDF）", async ({ page }, info) => {
  const done = watch(page);
  page.on("dialog", d => { throw new Error("不應該跳出確認框：" + d.message()); });
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator(".box").first()).toBeVisible({ timeout: 20_000 });
  // 先改一個字（有未下載的修改），確認拖圖片不會跳「開新檔」確認框
  await page.locator('.box[title*="Total"]').click();
  await page.locator(".inline-edit").press("End");
  await page.locator(".inline-edit").pressSequentially("!");
  await page.locator(".inline-edit").press("Control+Enter");
  await expect(page.locator('.box[title*="USD!"]')).toBeVisible();
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 40], false); pix.clear(40);
  const png = [...Buffer.from(pix.asPNG())];
  const box = (await page.locator("#pageBox").boundingBox())!;
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.6;
  // 模擬從檔案總管拖一張圖片進來
  await page.evaluate(({ png, x, y }) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(png)], "photo.png", { type: "image/png" }));
    const target = document.elementFromPoint(x, y)!;
    target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  }, { png, x, y });
  await expect(page.locator("#status")).toContainText("已加入");
  await expect(page.locator('#modebar [data-mode="image"]')).toHaveAttribute("aria-pressed", "true");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = path.join(info.outputDir, "dropped.pdf");
  await dl.saveAs(file);
  const out = fs.readFileSync(file);
  expect(textOf(out)).toContain("USD!"); // 先前的修改還在（沒有被當成開新檔）
  // 圖片畫在放開的位置附近：頁面 50%、60% 的地方是深灰色
  const d = open(out);
  const b = d.loadPage(0).getBounds();
  const pg = d.loadPage(0).toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false);
  const px = pg.getPixels(), o = (Math.floor(b[3] * 0.6) * pg.getWidth() + Math.floor(b[2] * 0.5)) * 3;
  expect(px[o]).toBeLessThan(80);
  done();
});

test("編輯器：加入的圖片可以拖曳移動、拉角落縮放、刪除，上一步可還原", async ({ page }, info) => {
  const done = watch(page);
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator(".box").first()).toBeVisible();
  await page.click('#modebar [data-mode="image"]');
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 40], false); pix.clear(30);
  await page.setInputFiles("#annotImage", { name: "a.png", mimeType: "image/png", buffer: Buffer.from(pix.asPNG()) });
  const pb = (await page.locator("#pageBox").boundingBox())!;
  await page.mouse.click(pb.x + pb.width * 0.3, pb.y + pb.height * 0.6);
  await expect(page.locator("#status")).toContainText("已加入");
  // 新加入的物件自動選取，有四個角與刪除鈕
  const obj = page.locator(".obj-box.selected");
  await expect(obj).toBeVisible();
  await expect(obj.locator(".obj-handle")).toHaveCount(4);
  const b0 = (await obj.boundingBox())!;
  // 拖曳移動
  await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
  await page.mouse.down();
  await page.mouse.move(b0.x + b0.width / 2 + 200, b0.y + b0.height / 2 + 100, { steps: 6 });
  await page.mouse.up();
  // 重畫期間框會短暫消失，所以用可為空的方式讀位置
  await expect.poll(async () => Math.round(((await page.locator(".obj-box").boundingBox())?.x ?? b0.x) - b0.x)).toBeGreaterThan(190);
  // 拉右下角放大
  await expect(page.locator("#status")).not.toHaveClass(/show/);
  const b1 = (await page.locator(".obj-box").boundingBox())!;
  await page.locator(".obj-box").click({ position: { x: 5, y: 5 } });
  const h = (await page.locator(".obj-handle.se").boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 100, h.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await page.locator(".obj-box").boundingBox())?.width ?? 0).toBeGreaterThan(b1.width + 60);
  // 下載：圖片在新位置
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  const file = path.join(info.outputDir, "moved.pdf");
  await dl.saveAs(file);
  const d = open(fs.readFileSync(file));
  const imgs = (d.loadPage(0) as mupdf.PDFPage).getObject().get("Resources").get("XObject");
  let n = 0; imgs.forEach(() => n++);
  expect(n).toBe(1);
  // 刪除（垃圾桶），再上一步還原
  await page.locator(".obj-box").click({ position: { x: 5, y: 5 } });
  await page.locator(".obj-del").click();
  await expect(page.locator(".obj-box")).toHaveCount(0);
  await page.click("#undo");
  await expect(page.locator(".obj-box")).toHaveCount(1);
  done();
});

test("編輯器：選取的物件可以用方向鍵微調（1 pt，Shift 10 pt），快捷鍵清單有列出", async ({ page }) => {
  const done = watch(page);
  await page.setViewportSize({ width: 1400, height: 1800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator(".box").first()).toBeVisible();
  await page.click('#modebar [data-mode="image"]');
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 40, 40], false); pix.clear(30);
  await page.setInputFiles("#annotImage", { name: "a.png", mimeType: "image/png", buffer: Buffer.from(pix.asPNG()) });
  const pb = (await page.locator("#pageBox").boundingBox())!;
  await page.mouse.click(pb.x + pb.width * 0.3, pb.y + pb.height * 0.6);
  await expect(page.locator("#status")).toContainText("已加入");
  const b0 = (await page.locator(".obj-box.selected").boundingBox())!;
  const scale = pb.width / 612; // basic.pdf 是 Letter 寬 612 pt
  // 右 3 次（1 pt）＋ Shift+下 2 次（10 pt）
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect.poll(async () => {
    const b = await page.locator(".obj-box.selected").boundingBox();
    // 框線與頁面邊框讓換算有一點誤差：容許 ±1.5 pt
    return b ? Math.abs((b.x - b0.x) / scale - 3) < 1.5 && Math.abs((b.y - b0.y) / scale - 20) < 1.5 : null;
  }, { timeout: 10_000 }).toBe(true);
  // 寫進 PDF 之後還是選取著，可以繼續按
  await expect(page.locator("#status")).not.toContainText("套用中");
  const b1 = (await page.locator(".obj-box.selected").boundingBox())!;
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => {
    const b = await page.locator(".obj-box.selected").boundingBox();
    return b ? Math.abs((b.x - b1.x) / scale + 1) < 0.4 : null;
  }, { timeout: 10_000 }).toBe(true);
  // 頁面沒有跟著捲動
  expect(await page.locator("#canvasWrap").evaluate(el => el.scrollTop)).toBe(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("?");
  await expect(page.locator("#keysDialog")).toContainText("移動選取的物件");
  done();
});

test("OCR：橫躺的掃描先轉正再辨識，存出的檔是正的", async ({ page }, info) => {
  test.setTimeout(180_000);
  const done = watch(page);
  // 把測試掃描檔整份轉 90°：畫面上的字是橫躺的
  const doc = open(fs.readFileSync(path.join(FIX, "ocr.pdf")));
  for (let i = 0; i < doc.countPages(); i++) (doc.loadPage(i) as mupdf.PDFPage).getObject().put("Rotate", 90);
  const sideways = Buffer.from(doc.saveToBuffer("").asUint8Array());
  await page.goto("/zh-tw/ocr-pdf/");
  await page.setInputFiles("#file", { name: "side.pdf", mimeType: "application/pdf", buffer: sideways });
  await page.uncheck("#lang-chi_tra");
  await page.fill("#pages", "1");
  await page.selectOption("#ocrRotate", "270");
  await expect(page.locator(".ocr-preview canvas")).toHaveAttribute("style", /rotate\(270deg\)/);
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已辨識 1 頁", { timeout: 150_000 });
  const out = await download(page, info.outputDir);
  expect(textOf(out.bytes)).toContain("Invoice number 2024-117");
  const p = open(out.bytes).loadPage(0) as mupdf.PDFPage;
  expect(p.getObject().get("Rotate").asNumber() % 360).toBe(0);
  done();
});

test("裁切：預覽載入完成前顯示提示、停用按鈕；完成後可以裁切", async ({ page }) => {
  await page.goto("/zh-tw/crop-pdf/");
  await page.setInputFiles("#file", { name: "box.pdf", mimeType: "application/pdf", buffer: boxPdf() });
  await expect(page.locator("#previewLoading")).toBeHidden();
  await expect(page.locator("#run")).toBeEnabled();
  await expect(page.locator("#detect")).toBeEnabled();
  // 換成自動裁白邊：偵測完成後框出現、按鈕可按
  await page.locator("label.choice", { hasText: "自動裁掉" }).click();
  await expect(page.locator("#previewLoading")).toBeHidden();
  await expect(page.locator("#cropBox")).toBeVisible();
  await expect(page.locator("#run")).toBeEnabled();
});

test("編輯器工具列：手機寬度放不下時，顯示還有更多按鈕的箭頭，點了往右捲", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  const wrap = page.locator("#modebarWrap");
  await expect(wrap).toHaveClass(/more-right/);
  await expect(wrap).not.toHaveClass(/more-left/);
  await page.click(".mb-more.right");
  await expect.poll(() => page.locator("#modebar").evaluate(el => el.scrollLeft)).toBeGreaterThan(50);
  await expect(wrap).toHaveClass(/more-left/);
  // 選最後一個模式：按鈕被捲到看得見
  await page.click('#modebar [data-mode="redact"]');
  await expect(page.locator('#modebar [data-mode="redact"]')).toHaveAttribute("aria-pressed", "true");
  // 寬螢幕放得下：不顯示箭頭
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(wrap).not.toHaveClass(/more-right|more-left/);
});

test("PDF 轉 Word：開始前醒目說明會重新排版", async ({ page }) => {
  await page.goto("/zh-tw/pdf-to-word/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#wordNote.callout")).toContainText("有框線的表格");
});

test("工具頁：程式載入前先佔住操作區，載入後下方說明不會被往下推", async ({ browser }) => {
  test.setTimeout(180_000);
  for (const vp of [{ width: 1280, height: 900 }, { width: 375, height: 780 }]) {
    const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: vp });
    const js = await browser.newContext({ viewport: vp });
    for (const slug of ["merge-pdf", "compress-pdf", "edit-pdf", "jpg-to-pdf", "compare-pdf", "zh-tw/repair-pdf", "zh-tw/compare-pdf", "de/repair-pdf", "ja/merge-pdf", "es/ocr-pdf"]) {
      const top = async (ctx: typeof js, wait: boolean) => {
        const p = await ctx.newPage();
        await p.goto(`/${slug}/`);
        if (wait) await expect(p.locator("#app .app-loading")).toHaveCount(0);
        const y = await p.locator("article.content").evaluate(el => el.getBoundingClientRect().top + window.scrollY);
        await p.close();
        return y;
      };
      const before = await top(noJs, false), after = await top(js, true);
      // 高度是用 Chromium 量的；其他瀏覽器字型換行略有不同（手機版德文 WebKit 少一行約 22px），沒有佔位時會跳 250px 以上
      expect(Math.abs(after - before), `${slug} @${vp.width}px：${before} → ${after}`).toBeLessThan(32);
    }
    await noJs.close(); await js.close();
  }
});

test("意見回饋：頁尾開視窗；信件預填工具、瀏覽器與最後的錯誤；公開的 GitHub 回報不帶錯誤內容", async ({ page }) => {
  const done = watch(page);
  await page.goto("/zh-tw/merge-pdf/");
  // 製造一個錯誤：放一個不是 PDF 的檔
  await page.setInputFiles("#file", { name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.locator("#status.error")).toBeVisible();
  const err = (await page.locator("#status").textContent())!.trim();
  await page.click(".site-footer [data-feedback]");
  const dlg = page.locator("#feedbackDialog");
  await expect(dlg).toBeVisible();
  await expect(dlg.locator("#fbAddr")).toHaveText("feedback@samefontpdf.com");
  const mail = decodeURIComponent((await dlg.locator("#fbWrite").getAttribute("href"))!);
  expect(mail).toMatch(/^mailto:feedback@samefontpdf\.com\?subject=SameFontPDF: merge-pdf&body=/);
  expect(mail).toContain("Tool: merge-pdf");
  expect(mail).toContain("Language: zh-TW");
  expect(mail).toContain(`Last error: ${err}`);
  const gh = decodeURIComponent((await dlg.locator("#fbGithub").getAttribute("href"))!);
  expect(gh).toContain("github.com/Goldwind0407/browser-pdf-editor/issues/new");
  expect(gh).toContain("Tool: merge-pdf");
  expect(gh).not.toContain("Last error");
  await page.keyboard.press("Escape");
  await expect(page.locator("#feedbackDialog")).toHaveCount(0);
  // 隱私權政策有寫回饋信的處理方式
  await page.goto("/zh-tw/privacy/");
  await expect(page.locator("main")).toContainText("意見回饋信");
  done();
});

test("外觀：頁首可選淺色／深色／跟隨系統，重新整理後仍記得，換頁也套用", async ({ page }) => {
  const done = watch(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/zh-tw/");
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();
  await page.click(".theme-menu summary");
  await page.click('[data-theme-choice="dark"]');
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await bg()).not.toBe(light);
  await expect(page.locator('[data-theme-choice="dark"]')).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/zh-tw/merge-pdf/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // 系統是深色、使用者選淺色 → 淺色
  await page.emulateMedia({ colorScheme: "dark" });
  await page.click(".theme-menu summary");
  await page.click('[data-theme-choice="light"]');
  expect(await bg()).toBe(light);
  // 跟隨系統：拿掉設定，系統深色就是深色
  await page.click(".theme-menu summary");
  await page.click('[data-theme-choice="system"]');
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  expect(await bg()).not.toBe(light);
  done();
});

test("替代字型依原字型風格：明體缺字改用思源宋體 Medium，並建議可安裝的免費字型；字型檔從本站載入", async ({ page }, info) => {
  test.setTimeout(120_000);
  const done = watch(page);
  const fonts: string[] = [];
  page.on("request", r => { if (/\/fonts\/.*\.ttf$/.test(r.url())) fonts.push(r.url().split("/").pop()!); });
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("style.pdf"));
  await page.locator(".span-item", { hasText: "明體測試" }).click();
  await page.fill("#eText", "明體測試文件");
  await expect(page.locator("#planNote")).toContainText("思源宋體", { timeout: 60_000 });
  await expect(page.locator("#planNote")).toContainText("Noto Serif TC Medium");
  await expect(page.locator("#planNote")).toContainText("風格與粗細");
  await expect(page.locator("#planNote .alt-fonts a", { hasText: "源樣明體" })).toHaveAttribute("href", /genyo-font/);
  expect(fonts).toContain("NotoSerifTC-Medium.ttf");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "明體測試文件" })).toHaveCount(1);
  const out = await download(page, info.outputDir, "#download");
  const names = new Set<string>();
  open(out.bytes).loadPage(0).toStructuredText("").walk({ onChar(c, _o, f) { if (c === "件") names.add(f.getName()); } });
  expect([...names].join()).toMatch(/Noto ?Serif ?TC/i);
  done();
});

test("用電腦上名稱不同的字型補字：列出已安裝字型（同風格排前面），選了就用它，並標示與原字型不同", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/__local_font__/genyo.ttf", async r => r.fulfill({ body: fs.readFileSync(path.join(FIX, "../../public/fonts/NotoSerifTC-Regular.ttf")) }));
  await page.addInitScript(() => {
    try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ }
    (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts = async () => [
      { postscriptName: "Arial", fullName: "Arial", family: "Arial", style: "Regular", blob: async () => new Blob([]) },
      { postscriptName: "GenYoMinTW-R", fullName: "源樣明體 TW R", family: "源樣明體 TW", style: "R",
        blob: async () => (await fetch("/__local_font__/genyo.ttf")).blob() },
    ];
  });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("style.pdf"));
  await page.locator(".span-item", { hasText: "明體測試" }).click();
  await page.fill("#eText", "明體測試文件");
  await page.click("#useOtherLocal", { timeout: 60_000 });
  const sel = page.locator("#otherLocalFont");
  await expect(sel).toBeVisible();
  // 明體排在 Arial 前面
  await expect(sel.locator("option").first()).toHaveText("源樣明體 TW R");
  await page.click("#otherLocalUse");
  await expect(page.locator("#status")).toContainText("源樣明體 TW R");
  await expect(page.locator("#planNote")).not.toContainText("Noto Serif TC Medium");
});

test("OCR 精準模式（PaddleOCR）：模型從本站載入，可以取消，中英文都搜尋得到，文字檔每列一行", async ({ page }, info) => {
  test.setTimeout(240_000);
  const done = watch(page);
  const got: string[] = [];
  page.on("request", r => { if (/traineddata|onnx|ort-wasm/.test(r.url())) got.push(new URL(r.url()).pathname); });
  await page.goto("/zh-tw/ocr-pdf/");
  await page.setInputFiles("#file", pdf("ocr.pdf"));
  await page.locator("label.choice", { hasText: "精準" }).click();
  await page.check("#saveText");
  // 載入模型時取消：不產生檔案，之後可以重新執行
  await page.click("#run");
  await page.click("#ocrCancel");
  await expect(page.locator("#status")).toContainText("已取消辨識");
  await expect(page.locator("#ocrCancel")).toBeHidden();
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("已辨識 2 頁", { timeout: 200_000 });
  expect(got).toContain("/ocr/paddle/PP-OCRv6_det_small.onnx.gz");
  expect(got).toContain("/ocr/paddle/PP-OCRv6_rec_small.onnx.gz");
  expect(got.some(u => /^\/assets\/ort-wasm-simd-threaded-.*\.wasm$/.test(u))).toBe(true);
  expect(got.some(u => /traineddata/.test(u))).toBe(false);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(info.outputDir, "ocr.zip");
  await dl.saveAs(file);
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  const t = textOf(files["ocr_ocr.pdf"]);
  expect(t).toContain("Invoice number 2024-117");
  expect(t).toMatch(/台北市信義區/);
  const txt = new TextDecoder().decode(files["ocr_ocr.txt"]);
  expect(txt).toContain("Invoice number 2024-117");
  expect(txt).toContain("台北市信義區");
  expect(txt).toContain("3,480");
  done();
});

test("OCR 精準模式選了韓文（＋英文）：用 PaddleOCR 韓文模型，偵測模型和其他語言共用", async ({ page }) => {
  test.setTimeout(240_000);
  const done = watch(page);
  const got: string[] = [];
  page.on("request", r => { if (/traineddata|onnx/.test(r.url())) got.push(new URL(r.url()).pathname); });
  await page.goto("/ko/ocr-pdf/");
  await page.setInputFiles("#file", pdf("ocr.pdf"));
  await expect(page.locator("#lang-kor")).toBeChecked();
  await expect(page.locator("#lang-eng")).toBeChecked();
  await page.fill("#pages", "1");
  await page.locator("label.choice", { hasText: "정확" }).click();
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("1페이지", { timeout: 200_000 });
  expect(got).toContain("/ocr/paddle/PP-OCRv6_det_small.onnx.gz");
  expect(got).toContain("/ocr/paddle/korean_PP-OCRv5_mobile_rec.onnx.gz");
  expect(got).not.toContain("/ocr/paddle/PP-OCRv6_rec_small.onnx.gz");
  expect(got.some(u => /traineddata/.test(u))).toBe(false);
  const out = await download(page, test.info().outputDir);
  expect(textOf(out.bytes)).toContain("Invoice number 2024-117");
  done();
});

test("OCR 精準模式選了韓文和中文：兩個 PaddleOCR 辨識模型一起用（每一框各認一次再合起來），不用 Tesseract", async ({ page }) => {
  test.setTimeout(240_000);
  const done = watch(page);
  const got: string[] = [];
  page.on("request", r => { if (/traineddata|onnx/.test(r.url())) got.push(new URL(r.url()).pathname); });
  await page.goto("/ko/ocr-pdf/");
  await page.setInputFiles("#file", pdf("ocr.pdf"));
  await page.check("#lang-chi_tra");
  await page.fill("#pages", "1");
  await page.locator("label.choice", { hasText: "정확" }).click();
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("1페이지", { timeout: 200_000 });
  expect(got).toContain("/ocr/paddle/PP-OCRv6_det_small.onnx.gz");
  expect(got).toContain("/ocr/paddle/PP-OCRv6_rec_small.onnx.gz");
  expect(got).toContain("/ocr/paddle/korean_PP-OCRv5_mobile_rec.onnx.gz");
  expect(got.some(u => /traineddata/.test(u))).toBe(false);
  const out = await download(page, test.info().outputDir);
  expect(textOf(out.bytes)).toContain("Invoice number 2024-117");
  done();
});

test("OCR 精準模式選了韓文和西文：PaddleOCR 沒有這種組合，改從本站載入 tessdata_best", async ({ page }) => {
  test.setTimeout(240_000);
  const done = watch(page);
  const got: string[] = [];
  page.on("request", r => { if (/traineddata|onnx/.test(r.url())) got.push(new URL(r.url()).pathname); });
  await page.goto("/ko/ocr-pdf/");
  await page.setInputFiles("#file", pdf("ocr.pdf"));
  await page.check("#lang-spa");
  await page.fill("#pages", "1");
  await page.locator("label.choice", { hasText: "정확" }).click();
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("1페이지", { timeout: 200_000 });
  expect(got).toContain("/ocr/lang-best/kor.traineddata.gz");
  expect(got).toContain("/ocr/lang-best/spa.traineddata.gz");
  expect(got.some(u => /onnx/.test(u))).toBe(false);
  const out = await download(page, test.info().outputDir);
  expect(textOf(out.bytes)).toContain("Invoice number 2024-117");
  done();
});

test("數位憑證簽章：選憑證、輸入密碼、顯示在頁面上；下載後簽章有效、涵蓋整份檔案；密碼錯誤有提示", async ({ page }, info) => {
  test.setTimeout(180_000);
  const done = watch(page);
  const forge = (await import("node-forge")).default;
  const { verifySignature } = await import("../src/core/digisign");
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey; cert.serialNumber = "03";
  cert.validity.notBefore = new Date(Date.now() - 86400000); cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
  const attrs = [{ name: "commonName", value: forge.util.encodeUtf8("陳測試") }];
  cert.setSubject(attrs); cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const der = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "pw1234", { algorithm: "3des" })).getBytes();
  const p12 = Buffer.from(der, "binary");

  await page.goto("/zh-tw/digital-sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.setInputFiles("#certFile", { name: "me.p12", mimeType: "application/x-pkcs12", buffer: p12 });
  await page.fill("#certPassword", "wrong");
  await page.click("#run");
  await expect(page.locator("#status")).toContainText("憑證密碼錯誤", { timeout: 60_000 });
  await page.fill("#certPassword", "pw1234");
  await page.fill("#signReason", "同意");
  await page.check("#signVisible");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("陳測試", { timeout: 60_000 });
  await expect(page.locator(".result-sub")).toContainText("自簽憑證");
  const out = await download(page, info.outputDir);
  expect(out.name).toBe("basic_signed.pdf");
  expect(await verifySignature(new Uint8Array(out.bytes))).toEqual({ ok: true, coversWholeFile: true, signer: "陳測試", algorithm: "RSA SHA-256" });
  // 簽章外觀圖在最後一頁右下角
  const pg = open(out.bytes).loadPage(0) as mupdf.PDFPage;
  const w = pg.getObject().get("Annots").get(0).resolve();
  expect(w.get("FT").asName()).toBe("Sig");
  expect(w.get("Rect").get(2).asNumber()).toBeGreaterThan(450);
  done();
});

test("數位憑證簽章：不支援的金鑰、只能加密、沒有私鑰、過期的憑證各有清楚的提示；OpenSSL 3 的 AES 憑證鏈、ECC 憑證鏈都能簽", async ({ page }, info) => {
  test.setTimeout(120_000);
  const done = watch(page);
  const { verifySignature } = await import("../src/core/digisign");
  const cert = (f: string) => ({ name: f, mimeType: "application/x-pkcs12", buffer: fs.readFileSync(path.join(FIX, "certs", f)) });
  await page.goto("/zh-tw/digital-sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.fill("#certPassword", "test1234");
  for (const [f, msg] of [["ec-secp256k1.p12", "金鑰類型還不支援"], ["encrypt-only.p12", "不能用來簽章"], ["nokey.p12", "沒有私鑰"], ["expired.p12", "有效期間"]]) {
    await page.setInputFiles("#certFile", cert(f));
    await page.click("#run");
    await expect(page.locator("#status"), f).toContainText(msg, { timeout: 30_000 });
  }
  await page.setInputFiles("#certFile", cert("aes.p12"));
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("Test Signer", { timeout: 60_000 });
  await expect(page.locator(".result-sub")).not.toContainText("自簽憑證");
  const out = await download(page, info.outputDir);
  expect(await verifySignature(new Uint8Array(out.bytes))).toEqual({ ok: true, coversWholeFile: true, signer: "Test Signer", algorithm: "RSA SHA-256" });

  // ECC（P-256，ECC 根憑證簽發、中文名字）：簽章用瀏覽器內建的 WebCrypto，每種瀏覽器都要簽得出來
  await page.goto("/zh-tw/digital-sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.fill("#certPassword", "test1234");
  await page.setInputFiles("#certFile", cert("ec-chain.p12"));
  await page.check("#signVisible");
  await page.click("#run");
  await expect(page.locator(".result-sub")).toContainText("王小明", { timeout: 60_000 });
  await expect(page.locator(".result-sub")).not.toContainText("自簽憑證");
  const ec = await download(page, info.outputDir);
  expect(await verifySignature(new Uint8Array(ec.bytes))).toEqual({ ok: true, coversWholeFile: true, signer: "王小明", algorithm: "ECDSA P-256 SHA-256" });
  done();
});

test("尋找與取代：Ctrl+F 搜尋整份文件、跳到結果所在頁；取代一處、全部取代，下載後文字正確", async ({ page }, info) => {
  test.setTimeout(180_000);
  const done = watch(page);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await page.keyboard.press("Control+f");
  await expect(page.locator("#findBar")).toBeVisible();
  await expect(page.locator("#findInput")).toBeFocused();
  await page.fill("#findInput", "Page 15 heading");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await expect(page.locator("#page")).toHaveValue("14"); // 跳到第 15 頁
  await expect(page.locator("#pageBox .find-hit.current")).toHaveCount(1);
  // 取代一處
  await page.fill("#replaceInput", "Page 15 title");
  await page.click("#replaceOne");
  await expect(page.locator("#findCount")).toHaveText("找不到", { timeout: 60_000 });
  // 取代完就是改好了：不留著選取，側邊不會再出現「套用修改」
  await expect(page.locator("#apply")).toBeHidden();
  // 全部取代：每頁的 heading（剩 19 個）
  await page.fill("#findInput", "heading");
  await expect(page.locator("#findCount")).toHaveText(/\/ 19$/);
  await page.fill("#replaceInput", "title");
  await page.click("#replaceAll");
  await expect(page.locator("#status")).toContainText("已取代 19 處", { timeout: 150_000 });
  await expect(page.locator("#findCount")).toHaveText("找不到");
  await expect(page.locator("#apply")).toBeHidden();
  const out = await download(page, info.outputDir, "#download");
  const text = textOf(out.bytes);
  expect(text).not.toContain("heading");
  expect(text).toContain("Page 15 title");
  expect(text).toContain("Page 20 title");
  // 搜尋不分大小寫；Esc 關閉
  await page.fill("#findInput", "LOREM");
  await expect(page.locator("#findCount")).toHaveText(/^1 \/ \d+$/); // 文件裡是小寫 lorem
  await page.press("#findInput", "Escape");
  await expect(page.locator("#findBar")).toBeHidden();
  done();
});

test("編輯器頁面管理：縮圖旋轉、插入空白頁、刪除、拖曳排序，上一步可還原，下載結果正確", async ({ page }, info) => {
  test.setTimeout(180_000);
  const done = watch(page);
  await page.setViewportSize({ width: 1400, height: 1800 }); // 前幾張縮圖都在畫面內（拖曳要看得到）
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "pages"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  const cell = (i: number) => page.locator(`.thumb-cell[data-cell="${i}"]`);
  await cell(0).hover();
  await cell(0).getByRole("button", { name: /向右旋轉/ }).click();
  await expect(page.locator("#page option")).toHaveCount(20);
  await cell(1).hover();
  await cell(1).getByRole("button", { name: /刪除這一頁/ }).click(); // 刪第 2 頁
  await expect(page.locator("#page option")).toHaveCount(19);
  await cell(0).hover();
  await cell(0).getByRole("button", { name: /插入空白頁/ }).click(); // 第 1 頁後面插空白頁
  await expect(page.locator("#page option")).toHaveCount(20);
  // 把第 3 格（原第 3 頁）拖到最前面
  const from = (await cell(2).boundingBox())!, to = (await cell(0).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator("#undo")).toBeEnabled();
  let out = await download(page, info.outputDir, "#download");
  const heads = (b: Buffer) => { const d = open(b); return Array.from({ length: d.countPages() }, (_, i) => (/Page \d+ heading/.exec(d.loadPage(i).toStructuredText("").asText()) ?? [""])[0]); };
  let hs = heads(out.bytes);
  expect(hs.slice(0, 3)).toEqual(["Page 3 heading", "Page 1 heading", ""]);
  expect(hs).not.toContain("Page 2 heading");
  expect((open(out.bytes).loadPage(1) as mupdf.PDFPage).getObject().getInheritable("Rotate").asNumber()).toBe(90);
  // 上一步兩次：取消拖曳與插入
  await page.click("#undo");
  await page.click("#undo");
  await expect(page.locator("#page option")).toHaveCount(19);
  out = await download(page, info.outputDir, "#download");
  hs = heads(out.bytes);
  expect(hs.slice(0, 2)).toEqual(["Page 1 heading", "Page 3 heading"]);
  done();
});
