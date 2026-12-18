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
