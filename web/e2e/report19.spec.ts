// 12/21 第十輪報告（Duet、Muse）：側邊改大字級，頁面上的編輯框還是折成兩行；下載字型的提示條出現時，字型說明還寫著「完全一致」；縮小字級後在編輯框按 Ctrl+Enter 沒反應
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
  const one = await ed.evaluate(el => (el as HTMLElement).offsetHeight / parseFloat(getComputedStyle(el).lineHeight));
  expect(one).toBeLessThan(1.6);
  // 回到頁面上的編輯框打字：照舊自動換行
  await ed.click();
  await ed.press("End");
  await ed.pressSequentially("预算", { delay: 20 });
  await expect(ed).toHaveClass(/wrapping/);
});

test("韓文標題加原字型沒有的字：下載字型的提示一出現，字型說明就是「글꼴 준비 중」，不會同時寫著「완전히 동일」", async ({ page }) => {
  // 字型檔晚 3 秒才回來（第一次下載、網路慢）
  await page.route(/\/fonts\/.*\.(ttf|otf|woff2?)$/, async route => { await new Promise(r => setTimeout(r, 3000)); await route.continue(); });
  await page.goto("/ko/edit-pdf/");
  await page.setInputFiles("#file", { name: "ko.pdf", mimeType: "application/pdf", buffer: onePage([["분기 운영 보고서", 775, 22], ["가격: 개당 1,280 원", 740, 12]], "NotoSerifKR-Bold.ttf") });
  await page.locator(".span-item", { hasText: "분기 운영 보고서" }).click();
  const note = page.locator("#planNote");
  await expect(note).toContainText("완전히 동일");
  await page.locator("#eText").fill("하반기 분기 운영 보고서");
  // 提示條出現的那一刻（每一個畫面都檢查）字型說明是什麼
  const atStart = await page.waitForFunction(() => {
    const s = document.querySelector("#status")?.textContent ?? "";
    return s.includes("다운로드") ? document.querySelector("#planNote")?.textContent ?? "" : null;
  }, null, { polling: "raf", timeout: 15000 });
  const text = await atStart.jsonValue();
  expect(text).toContain("글꼴 준비 중");
  expect(text).not.toContain("완전히 동일");
  // 下載完換成真正的結果
  await expect(note).not.toContainText("글꼴 준비 중", { timeout: 20000 });
});

test("側邊按「縮小到 X pt」後，在頁面上的編輯框按 Ctrl+Enter：照縮小後的字級套用（以前文字沒變就直接關掉，看起來沒反應）", async ({ page }) => {
  const line = "이번 분기 매출은 꾸준히 성장했습니다. 다음 주에 예산과 채용 계획, 고객 의견을 검토합니다.";
  await page.goto("/ko/edit-pdf/");
  await page.setInputFiles("#file", { name: "ko.pdf", mimeType: "application/pdf", buffer: onePage([["분기 운영 보고서", 775, 22], [line, 742, 12], ["가격: 개당 1,280 원", 700, 14]], "NotoSerifKR-Regular.ttf") });
  await page.locator(`.box[title^="이번"]`).click({ position: { x: 20, y: 4 } });
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await page.fill("#eSize", "14");
  const fit = page.locator("#editError .fit-size");
  await expect(fit).toBeVisible();
  await fit.click();
  const size = parseFloat(await page.inputValue("#eSize"));
  expect(size).toBeGreaterThan(12);
  expect(size).toBeLessThan(14);
  await ed.click();
  await ed.press("Control+Enter");
  await expect(page.locator("#status")).toHaveClass(/ok/);
  await expect(page.locator("#status")).toContainText("적용했습니다");
  // 套用後重新選回同一行：字級是縮小後的大小
  await expect.poll(async () => parseFloat(await page.inputValue("#eSize"))).toBeCloseTo(size, 0);
});
