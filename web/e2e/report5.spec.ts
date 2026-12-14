// 2026-12-13 兩份外部測試報告（Muse〈全功能 × 全語系〉、Claude Duet〈QA round2〉）第三階段：流程一致性
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });

test("分割：範圍錯誤固定在欄位下方、改了就消失；倒序範圍有說明；按 Enter 直接分割", async ({ page }) => {
  await page.goto("/zh-tw/split-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  await page.fill("#ranges", "5-3, 99");
  await expect(page.locator("#rangesNote")).toContainText("「5-3」會把第 5 到 3 頁倒過來排");
  await page.locator("#ranges").press("Enter");
  await expect(page.locator("#rangesError")).toContainText("超出頁數");
  await expect(page.locator("#ranges")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#status")).not.toHaveClass(/error/);
  await page.fill("#ranges", "5-3, 9");
  await expect(page.locator("#rangesError")).toBeHidden();
  await page.locator("#ranges").press("Enter");
  await expect(page.locator(".result-files li")).toHaveCount(2);
});

test("合併：加入有密碼的檔案、問密碼時按取消，提示附「前往解除密碼」，點了把那個檔帶過去", async ({ page }) => {
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), pdf("encrypted.pdf")]);
  await expect(page.locator("#unlockDialog")).toBeVisible();
  await page.click("#unlockCancel");
  await expect(page.locator(".file-card")).toHaveCount(1);
  // 錯誤不會被下一個檔的「讀取中」蓋掉
  await expect(page.locator("#status.error")).toContainText("有密碼保護");
  await page.locator("#status .status-act", { hasText: "前往解除密碼" }).click();
  await expect(page).toHaveURL(/\/zh-tw\/unlock-pdf\/$/);
  await expect(page.locator("#app")).toContainText("encrypted.pdf");
});

test("掃描檔轉 Excel：不打綠勾、不說完成，主要按鈕是「先用 OCR 辨識文字」並帶著同一個 PDF 過去", async ({ page }) => {
  await page.goto("/zh-tw/pdf-to-excel/");
  await page.setInputFiles("#file", pdf("scanned.pdf"));
  await page.click("#run");
  await expect(page.locator(".result.warn h2")).toHaveText("找不到文字");
  await expect(page.locator("#downloadResult")).toHaveText("仍要下載");
  await expect(page.locator("#status")).not.toContainText("完成");
  await page.locator("#resultAction").click();
  await expect(page).toHaveURL(/\/zh-tw\/ocr-pdf\/$/);
  await expect(page.locator(".file-head")).toContainText("scanned.pdf");
});

test("「接著處理」一律帶檔：PDF 轉 JPG → 圖片轉 PDF 帶圖片；PDF 轉 Excel → 其他工具帶原本的 PDF", async ({ page }) => {
  await page.goto("/zh-tw/pdf-to-jpg/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.click("#run");
  await page.locator('.result .next-tools a[href$="/jpg-to-pdf/"]').click();
  await expect(page).toHaveURL(/\/zh-tw\/jpg-to-pdf\/$/);
  await expect(page.locator(".file-card")).toHaveCount(1);

  await page.goto("/zh-tw/pdf-to-excel/");
  await page.setInputFiles("#file", pdf("ledger.pdf"));
  await page.click("#run");
  await expect(page.locator(".result:not(.warn)")).toBeVisible();
  await page.locator('.result .next-tools a[href$="/split-pdf/"]').click();
  await expect(page).toHaveURL(/\/zh-tw\/split-pdf\/$/);
  await expect(page.locator(".file-head")).toContainText("ledger.pdf");
});

test("帶檔失敗（暫存不見了）：說一聲請重新選檔，不是只留空的選檔區", async ({ page }) => {
  await page.goto("/zh-tw/compress-pdf/?handoff=1");
  await expect(page.locator("#status.error")).toContainText("請重新選擇檔案");
});

test("修復失敗：錯誤固定在面板上", async ({ page }) => {
  await page.goto("/fr/repair-pdf/");
  await page.setInputFiles("#file", { name: "cut.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog") });
  await page.click("#run");
  await expect(page.locator("#repairError")).toBeVisible();
  await expect(page.locator("#startOver")).toBeVisible();
});

test("頁面整理：長語言的「全部向左／向右」不會撐出側欄（沒有水平捲軸）", async ({ page }) => {
  for (const loc of ["es", "de", "fr"]) {
    await page.goto(`/${loc}/organize-pdf/`);
    await page.setInputFiles("#file", pdf("multipage.pdf"));
    await expect(page.locator("#rotAllR")).toBeVisible();
    const over = await page.locator(".tool-side").evaluate(el => el.scrollWidth - el.clientWidth);
    expect(over, loc).toBeLessThanOrEqual(1);
    const btn = await page.locator("#rotAllR").evaluate(el => el.scrollWidth - el.clientWidth);
    expect(btn, loc).toBeLessThanOrEqual(1);
  }
});

test("圖片轉 PDF「與圖片相同」：方向欄變灰時有說明；調整尺寸取消縮放時說超出會被切掉", async ({ page }) => {
  await page.goto("/zh-tw/jpg-to-pdf/");
  await page.setInputFiles("#file", [{ name: "a.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") }]);
  await expect(page.locator("#orient")).toBeDisabled();
  await expect(page.locator("#orientNote")).toBeVisible();
  await page.selectOption("#pageSize", "a4");
  await expect(page.locator("#orientNote")).toBeHidden();

  await page.goto("/zh-tw/resize-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#noScaleNote")).toBeHidden();
  await page.locator("#scaleFit").uncheck();
  await expect(page.locator("#noScaleNote")).toContainText("切掉");
});
