// 程式碼審查（12/18）：放太久、沒被取走的暫存檔案（「接著處理」帶到下一頁用的）在下一次開任何一頁時清掉
import { test, expect, type Page } from "./test";

const TTL = 10 * 60 * 1000;

/** 直接在 IndexedDB 放一份暫存（at：放進去的時間） */
const putStored = (page: Page, at: number) => page.evaluate(at => new Promise<void>((resolve, reject) => {
  const req = indexedDB.open("samefontpdf", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("handoff");
  req.onsuccess = () => {
    const db = req.result;
    const t = db.transaction("handoff", "readwrite");
    t.objectStore("handoff").put({ at, files: [{ name: "secret.pdf", type: "application/pdf", data: new Uint8Array([37, 80, 68, 70]).buffer }] }, "pending");
    t.oncomplete = () => { db.close(); resolve(); };
    t.onerror = () => reject(t.error);
  };
  req.onerror = () => reject(req.error);
}), at);

const hasStored = (page: Page) => page.evaluate(() => new Promise<boolean>(resolve => {
  const req = indexedDB.open("samefontpdf", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("handoff");
  req.onsuccess = () => {
    const db = req.result;
    const g = db.transaction("handoff").objectStore("handoff").get("pending");
    g.onsuccess = () => { db.close(); resolve(!!g.result); };
  };
}));

test("過期的暫存：開任何一頁就清掉；剛放的不動", async ({ page }) => {
  await page.goto("/zh-tw/");
  await putStored(page, Date.now() - TTL - 60_000);
  await page.goto("/zh-tw/merge-pdf/");
  await expect.poll(() => hasStored(page)).toBe(false);

  await putStored(page, Date.now());
  await page.goto("/zh-tw/split-pdf/");
  await page.waitForTimeout(500);
  expect(await hasStored(page)).toBe(true);
});

test("沒暫存過：開頁面不會為了檢查而建立資料庫", async ({ page }) => {
  await page.goto("/zh-tw/merge-pdf/");
  await page.waitForTimeout(500);
  const names = await page.evaluate(async () => (indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : []));
  expect(names).not.toContain("samefontpdf");
});

// Muse 第八輪：切換語言後「上一步」紀錄不見，也沒有提示
test("換語言：有可以「上一步」的修改時，到了新語言說明之前的步驟不能復原；沒改過就不說", async ({ page }) => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
  const basic = { name: "basic.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, "basic.pdf")) };
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/edit-pdf/");
  await page.setInputFiles("#file", basic);
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 999 USD");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "999" })).toHaveCount(1);
  await page.locator("details.lang-menu summary").click();
  await page.locator('.langs a[hreflang="zh-Hant-TW"]').click();
  await page.waitForURL(/\/zh-tw\/edit-pdf\/$/);
  await expect(page.locator(".span-item", { hasText: "Total: 999 USD" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator("#status")).toContainText("不能用「上一步」復原");
  await expect(page.locator("#undo")).toBeDisabled();

  // 新語言這邊沒再改過：再換一次語言就不說
  await page.locator("details.lang-menu summary").click();
  await page.locator('.langs a[hreflang="ja"]').click();
  await page.waitForURL(/\/ja\/edit-pdf\/$/);
  await expect(page.locator(".span-item", { hasText: "Total: 999 USD" })).toHaveCount(1, { timeout: 15_000 });
  await page.waitForTimeout(300);
  await expect(page.locator("#status")).not.toContainText("元に戻す");
});

// Muse 第八輪：日、韓、繁中段落裡跨兩行的詞找不到
test("尋找：段落裡跨兩行的詞找得到、兩行各反白一塊；整段模式可以取代，逐行模式說明要開整段重排", async ({ page }) => {
  test.setTimeout(90_000);
  const fs = await import("node:fs");
  const path = await import("node:path");
  const mupdf = await import("mupdf");
  const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const fo = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts/NotoSansTC-Regular.ttf"))));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(fo);
  const hex = (s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const lines: [string, number, number][] = [["季度營運報告", 770, 20], ["本公司營運穩定成長，預計在明年第三", 740, 14], ["季推出新產品，並擴大海外市場與客服人", 722, 14], ["力，以維持服務品質。", 704, 14], ["價格調整：標準方案", 660, 14]];
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, lines.map(([t, y, s]) => `BT /F1 ${s} Tf 60 ${y} Td <${hex(t)}> Tj ET`).join("\n")));
  doc.subsetFonts();
  const file = { name: "zh.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) };

  // 先用逐行模式（關掉整段重排）；後面自己改設定再重新整理，這裡不要蓋回去
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); if (localStorage.getItem("pdfedit-para-mode") === null) localStorage.setItem("pdfedit-para-mode", "0"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file);
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.fill("#findInput", "第三季");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await expect(page.locator("#pageBox .find-hit")).toHaveCount(2);
  // 逐行模式：跨行的不能改，說明原因
  await page.fill("#replaceInput", "營運季度");
  await page.click("#replaceOne");
  await expect(page.locator("#status")).toContainText("整段自動重排");

  // 整段模式：取代成功
  await page.evaluate(() => localStorage.setItem("pdfedit-para-mode", "1"));
  await page.reload();
  await page.setInputFiles("#file", file);
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.keyboard.press("Control+f");
  await page.fill("#findInput", "第三季");
  await expect(page.locator("#findCount")).toHaveText("1 / 1");
  await page.fill("#replaceInput", "營運季度");
  await page.click("#replaceAll");
  await expect(page.locator("#status")).toContainText("已取代 1 處", { timeout: 60_000 });
  await expect(page.locator(".span-item", { hasText: "明年營運季度" })).toHaveCount(1);
  await expect(page.locator("#findCount")).toHaveText("找不到");
});
