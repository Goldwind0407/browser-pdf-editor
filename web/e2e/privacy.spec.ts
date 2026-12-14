// 隱私稽核：「檔案不上傳」不只靠說明，逐一操作工具並記錄整個瀏覽器（含 Worker）送出的每個請求，
// 以及處理完後留在瀏覽器裡的資料（localStorage、sessionStorage、IndexedDB、Cache Storage）。
// 檔名、PDF 內容、密碼、憑證密碼各用一個獨特的記號，任何請求的網址或內容出現記號就算外洩。
import { test, expect } from "./test";
import type { BrowserContext, Page } from "@playwright/test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";
import { isAnalytics } from "./analytics";

const SITE = process.env.BASE_URL ?? "http://localhost:4173";
const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const NAME = "PRIVMARKq7z", BODY = "PRIVBODYx9k", PW = "PRIVPWq3z", CERT_PW = "test1234";
/** OCR 的掃描檔沒有文字記號：用辨識出來的內容當記號 */
const OCR_TEXT = "2024-117";
const MARKERS = [NAME, BODY, PW, CERT_PW, OCR_TEXT];

/** 每頁有內容記號的 3 頁 PDF */
function marked(name = `${NAME}.pdf`) {
  const doc = new mupdf.PDFDocument();
  const font = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", font); res.put("Font", fonts);
  for (let i = 0; i < 3; i++) doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, `BT /F1 14 Tf 72 760 Td (${BODY} page ${i + 1}) Tj ET`));
  return { name, mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array().slice()) };
}
const fixture = (file: string, name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, file)) });

/** 記錄整個瀏覽器環境（頁面與 Worker）送出的請求，回傳檢查函式 */
function audit(context: BrowserContext) {
  const bad: string[] = [], seen = new Set<string>();
  context.on("request", r => {
    const u = r.url();
    if (/^(blob|data):/.test(u)) return; // 瀏覽器記憶體裡的資料，不是網路請求
    seen.add(`${r.method()} ${u.split("?")[0]}`);
    let url = u;
    try { url = decodeURIComponent(u); } catch { /* 照原樣比 */ }
    const text = url + (r.postDataBuffer()?.toString("latin1") ?? "") + JSON.stringify(r.headers());
    const hit = MARKERS.find(m => text.includes(m));
    if (hit) bad.push(`記號 ${hit}：${r.method()} ${u}`);
    else if (!isAnalytics(r, SITE) && (r.method() !== "GET" || !u.startsWith(SITE))) bad.push(`${r.method()} ${u}`);
  });
  return { check: () => expect(bad).toEqual([]), seen };
}

/** 瀏覽器裡留下的資料（這個網站的所有儲存空間）全部倒出來 */
async function storage(page: Page): Promise<{ local: Record<string, string>; session: Record<string, string>; idb: string[]; caches: string[] }> {
  return page.evaluate(async () => {
    const dump = (s: Storage) => Object.fromEntries(Array.from({ length: s.length }, (_, i) => [s.key(i)!, s.getItem(s.key(i)!) ?? ""]));
    const idb: string[] = [];
    const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: "samefontpdf" }];
    for (const { name } of dbs) {
      if (!name) continue;
      const db = await new Promise<IDBDatabase>((ok, fail) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
      for (const store of Array.from(db.objectStoreNames)) {
        const all = await new Promise<unknown[]>((ok, fail) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
        for (const v of all) idb.push(`${name}/${store}: ${JSON.stringify(v, (_k, x) => x instanceof ArrayBuffer ? `<${x.byteLength} bytes>` : x)}`);
      }
      db.close();
    }
    const cacheNames = "caches" in self ? await caches.keys() : [];
    return { local: dump(localStorage), session: dump(sessionStorage), idb, caches: cacheNames };
  });
}
/** 儲存空間裡沒有任何記號、沒有暫存的檔案、沒有記住的簽名 */
async function expectNoTraces(page: Page) {
  const s = await storage(page);
  const all = JSON.stringify(s);
  for (const m of MARKERS) expect(all, `儲存空間出現記號 ${m}`).not.toContain(m);
  expect(s.idb).toEqual([]);
  expect(s.caches).toEqual([]);
  expect(Object.keys(s.local)).not.toContain("sfp-signatures");
}

async function download(page: Page, button = "#downloadResult") {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  return dl.suggestedFilename();
}

// 用預設值就能跑的工具：開檔 → 執行 → 下載
const SIMPLE = ["add-page-numbers", "compress-pdf", "crop-pdf", "merge-pdf", "organize-pdf", "pdf-metadata", "pdf-to-excel",
  "pdf-to-jpg", "pdf-to-word", "repair-pdf", "resize-pdf", "split-pdf", "watermark-pdf"];

test("一般工具：處理與下載的過程沒有送出檔名、內容，只連到本站；處理完瀏覽器裡沒留下檔案", async ({ page, context }) => {
  test.setTimeout(300_000);
  const { check, seen } = audit(context);
  for (const slug of SIMPLE) {
    await page.goto(`/zh-tw/${slug}/`);
    const multi = (await page.locator("#file").getAttribute("multiple")) !== null;
    await page.setInputFiles("#file", multi ? [marked(), marked(`${NAME}-2.pdf`)] : [marked()]);
    await page.click("#run");
    await expect(page.locator(".result-sub"), slug).toBeVisible({ timeout: 60_000 });
    await download(page);
    await expectNoTraces(page);
  }
  check();
  // 稽核本身有效：確實看到了請求（頁面、程式、PDF 引擎）
  expect([...seen].some(s => s.includes("/assets/"))).toBe(true);
});

test("編輯器：改字、下載、「接著處理」帶到壓縮；暫存的檔案取出後就刪掉", async ({ page, context }) => {
  test.setTimeout(150_000);
  const { check } = audit(context);
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", marked());
  await page.locator(`.box[title*="${BODY} page 1"]`).click();
  await page.locator(".inline-edit").press("Control+a");
  await page.locator(".inline-edit").pressSequentially(`${BODY} edited`);
  await page.locator(".inline-edit").press("Control+Enter");
  await expect(page.locator(`.box[title*="${BODY} edited"]`)).toBeVisible();
  expect(await download(page, "#download")).toContain(NAME);
  await page.locator('#nextBar .next-chip[href$="/compress-pdf/"]').click();
  await expect(page).toHaveURL(/\/zh-tw\/compress-pdf\/$/);
  await expect(page.locator(".file-head")).toContainText(NAME);
  await expectNoTraces(page); // 帶過來的檔案已經從 IndexedDB 刪掉
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 60_000 });
  await download(page);
  check();
});

test("簽署（沒勾記住簽名）、加密、數位簽章、填表單、比較：密碼與憑證密碼不外流，簽名不留在瀏覽器", async ({ page, context }) => {
  test.setTimeout(200_000);
  const { check } = audit(context);
  // 簽署：預設不記住簽名
  await page.goto("/zh-tw/sign-pdf/");
  await page.setInputFiles("#file", marked());
  await expect(page.locator("#editor")).toBeVisible();
  await page.click("#sig-type");
  await page.fill("#sigName", "Wang");
  await page.click("#sigPlace");
  await expect(page.locator(".obj-box.selected")).toBeFocused();
  expect(await download(page, "#download")).toContain("_signed");
  await expectNoTraces(page);
  // 加密
  await page.goto("/zh-tw/protect-pdf/");
  await page.setInputFiles("#file", marked());
  await page.fill("#pw", PW);
  await page.fill("#pw2", PW);
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 60_000 });
  await download(page);
  // 數位簽章（憑證與密碼只在瀏覽器裡用）
  await page.goto("/zh-tw/digital-sign-pdf/");
  await page.setInputFiles("#file", marked());
  await page.setInputFiles("#certFile", { name: `${NAME}.p12`, mimeType: "application/x-pkcs12", buffer: fs.readFileSync(path.join(FIX, "certs", "aes.p12")) });
  await page.fill("#certPassword", CERT_PW);
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 60_000 });
  await download(page);
  // 填表單
  await page.goto("/zh-tw/fill-pdf-form/");
  await page.setInputFiles("#file", fixture("form.pdf", `${NAME}-form.pdf`));
  await page.fill('[data-name="name"]', BODY);
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 60_000 });
  // 比較
  await page.goto("/zh-tw/compare-pdf/");
  await page.setInputFiles("#fileA", marked());
  await page.setInputFiles("#fileB", marked(`${NAME}-b.pdf`));
  await expect(page.locator("#cmpSummary")).toBeVisible({ timeout: 60_000 });
  await expectNoTraces(page);
  check();
});

test("OCR：辨識引擎與語言資料只從本站下載，辨識出的文字不外流", async ({ page, context }) => {
  test.setTimeout(150_000);
  const { check, seen } = audit(context);
  await page.goto("/zh-tw/ocr-pdf/");
  await page.setInputFiles("#file", fixture("ocr.pdf", `${NAME}-scan.pdf`));
  await page.click("#run");
  await expect(page.locator(".result-sub")).toBeVisible({ timeout: 140_000 });
  await download(page);
  await expectNoTraces(page);
  check();
  // OCR 確實跑了（語言資料是 Worker 下載的，也有記到）
  expect([...seen].some(s => s.includes("/ocr/lang/"))).toBe(true);
});
