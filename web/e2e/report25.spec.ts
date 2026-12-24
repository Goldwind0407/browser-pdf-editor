// 12/24 第十二輪報告（Muse）：底色欄不被晚到的偵測蓋掉、有韓文的頁面也能打簡體字、Esc 後不留往下推的說明、換檔案清掉清單的搜尋字、補字字型的說明和實際一致
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./test";

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/fonts");
/** 拿掉字型檔裡的名稱表：留著的話，網站會認出是同一套開源字型、直接用它，不會走到替代字型 */
const nameless = (ttf: string) => {
  const b = new Uint8Array(fs.readFileSync(path.join(FONTS, ttf)));
  for (let k = 12; k < 12 + 16 * ((b[4] << 8) | b[5]); k += 16) if (String.fromCharCode(...b.subarray(k, k + 4)) === "name") b[k] = 0x78;
  return b;
};
type Row = { font: string; text: string; y: number; size?: number };
/** 每一行指定字型：「名稱=字型檔」內嵌並改名（網站目錄裡找不到同名的，才會用替代字型），其他是標準字型 */
const file = (rows: Row[], name = "a.pdf") => {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  const made = new Map<string, { key: string; font: mupdf.Font; embedded: boolean }>();
  for (const { font } of rows) {
    if (made.has(font)) continue;
    const [fam, ttf] = font.split("="), key = `F${made.size + 1}`;
    const f = ttf ? new mupdf.Font(fam, nameless(ttf)) : new mupdf.Font(fam);
    fonts.put(key, ttf ? doc.addFont(f) : doc.addSimpleFont(f, "Latin"));
    made.set(font, { key, font: f, embedded: !!ttf });
  }
  res.put("Font", fonts);
  const ops = rows.map(({ font, text, y, size = 12 }) => {
    const m = made.get(font)!;
    const str = m.embedded ? `<${[...text].map(ch => m.font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("")}>` : `(${text})`;
    return `BT /${m.key} ${size} Tf 60 ${y} Td ${str} Tj ET`;
  });
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, ops.join("\n")));
  doc.subsetFonts();
  return { name, mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) };
};
const helv = (rows: [string, number][], name?: string) => file(rows.map(([text, y]) => ({ font: "Helvetica", text, y })), name);

test("點選後馬上選底色：晚到的偵測結果不蓋掉；套用後再點，底色欄還是選的顏色", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", helv([["Total price", 740], ["Another line of text", 700]]));
  const box = page.locator('.box[title*="Total"]');
  await box.waitFor();
  // 點選和選顏色在同一瞬間：偵測底色的結果一定比較晚到
  await box.evaluate(el => {
    (el as HTMLElement).click();
    const bg = document.querySelector<HTMLInputElement>("#eBg")!;
    bg.value = "#fff2cc";
    bg.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator("#eBg")).toHaveValue("#fff2cc");
  await page.click("#apply");
  await expect(page.locator("#undo")).toBeEnabled();
  await page.locator('.box[title*="Another"]').click();
  await expect(page.locator("#eBg")).toHaveValue("#ffffff");
  await page.locator('.box[title*="Total"]').click();
  await expect(page.locator("#eBg")).toHaveValue("#fff2cc");
});

test("同一頁有韓文：簡中文件打原檔沒有的簡體字也寫得出來", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", file([
    { font: "DemoSong=NotoSansSC-Regular.ttf", text: "一、研究背景", y: 740 }, { font: "DemoSong=NotoSansSC-Regular.ttf", text: "二、研究方法", y: 700 },
    { font: "DemoGothic=NotoSansKR-Regular.ttf", text: "대한민국 서울 회의 자료", y: 640 },
  ]));
  await page.locator('.box[title*="研究背景"]').click();
  const ed = page.locator(".inline-edit");
  await ed.fill("一、研究背景与说明内容");
  await expect(page.locator("#planNote")).toContainText("思源黑体", { timeout: 60_000 });
  await expect(page.locator("#planNote")).not.toHaveClass(/error/);
  await ed.press("Escape");
  await page.locator('.box[title*="研究背景"]').click();
  await ed.fill("一、研究背景与说明内容");
  await ed.press("Control+Enter");
  await expect(page.locator('.box[title*="研究背景与说明内容"]')).toHaveCount(1, { timeout: 30_000 });
});

const PARA: [string, number][] = [
  ["Revenue grew steadily this quarter. The team will review the budget,", 740], ["the hiring plan and the feedback from every customer during the next", 722],
  ["week before the final approval of the plan.", 704], ["Price per unit", 680],
];
test("改字級的第一下就說明下方內容會往下移", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", helv(PARA));
  await page.locator('.box[title*="Revenue"]').first().click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.fill("#eSize", "16"); // 只有一次 input 事件
  await expect(page.locator("#overlapNote")).toContainText("往下");
});

test("改字級後按 Esc：不留「下方內容會往下移」的說明", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", helv(PARA));
  const note = page.locator("#overlapNote"), ed = page.locator(".inline-edit");
  await page.locator('.box[title*="Revenue"]').first().click();
  await expect(ed).toBeVisible();
  for (const v of ["15", "16"]) await page.fill("#eSize", v);
  await expect(note).toContainText("往下");
  await ed.press("Escape");
  await expect(ed).toHaveCount(0);
  await page.waitForTimeout(800); // 引擎晚到的結果也過了
  await expect(note).toHaveText("");
  await expect(page.locator("#eSize")).toHaveValue("12");
});

test("換一份檔案：左側清單的搜尋字清掉，新檔案每一行都列出來", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", helv([["Alpha report", 740], ["Price per unit", 700]]));
  await page.click("#tabText");
  await expect(page.locator("#spanList li")).toHaveCount(2);
  await page.fill("#filter", "Alpha");
  await expect(page.locator("#spanList li")).toHaveCount(1);
  await page.setInputFiles("#file2", helv([["Second file", 740], ["Another line", 700], ["Alpha again", 660]], "b.pdf"));
  await expect(page.locator('.box[title*="Second"]')).toHaveCount(1);
  await expect(page.locator("#filter")).toHaveValue("");
  await expect(page.locator("#spanList li")).toHaveCount(3);
});

const GOTHIC = "DemoGothic=NotoSansKR-Regular.ttf", BATANG = "DemoBatang=NotoSerifKR-Regular.ttf";
test("加文字、選明體而黑體已經載好：說明寫的替代字型就是放上去後用的那套", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/ko/edit-pdf/");
  const sans = page.waitForResponse(/NotoSansKR-Regular\.ttf/, { timeout: 60_000 });
  await page.setInputFiles("#file", file([
    { font: GOTHIC, text: "대한민국 서울 자료 정리", y: 740 }, { font: GOTHIC, text: "서울 자료 정리 대한민국", y: 700 }, { font: BATANG, text: "대한민국 서울", y: 640 },
  ]));
  await (await sans).finished();
  await page.waitForTimeout(500);
  await page.click('#modebar [data-mode="text"]');
  const font = page.locator("#tbFont");
  await font.selectOption(await font.locator("option", { hasText: "Batang" }).getAttribute("value"));
  await page.locator("#pageBox").click({ position: { x: 200, y: 420 } });
  await page.locator("#newText").pressSequentially("서울 회의");
  await expect(page.locator("#tbFontNote")).toContainText("본명조");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator("#status")).toContainText("본명조", { timeout: 60_000 });
});

test("韓文明體的文件：背景預載明體，不下載用不到的黑體", async ({ page }) => {
  await page.goto("/ko/edit-pdf/");
  const asked: string[] = [];
  page.on("request", r => { const m = /\/(Noto[^/]*\.ttf)/.exec(r.url()); if (m) asked.push(m[1]); });
  await page.setInputFiles("#file", file([{ font: BATANG, text: "대한민국 서울 자료 정리", y: 740 }, { font: BATANG, text: "서울 자료 정리", y: 700 }]));
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(asked).toEqual(["NotoSerifKR-Regular.ttf"]);
});
