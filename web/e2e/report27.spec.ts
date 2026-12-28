// 12/28 第十三輪報告（Duet、Muse）：置中標題套用後面板不關、側邊每一欄都能按 Esc、視窗變窄時預覽跟著縮小、字型說明和建議安裝的字型
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect } from "./test";

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/fonts");
/** 拿掉字型檔裡的名稱表：網站認不出是同一套開源字型，才會走到替代字型 */
const nameless = (ttf: string) => {
  const b = new Uint8Array(fs.readFileSync(path.join(FONTS, ttf)));
  for (let k = 12; k < 12 + 16 * ((b[4] << 8) | b[5]); k += 16) if (String.fromCharCode(...b.subarray(k, k + 4)) === "name") b[k] = 0x78;
  return b;
};
type Row = { font?: string; text: string; y: number; size?: number; center?: number };
/** 每一行指定字型：「名稱=字型檔」內嵌並改名，省略是 Helvetica（不內嵌）；center：以這個 x 為中心，省略從 60 開始 */
const file = (rows: Row[]) => {
  const doc = new mupdf.PDFDocument(), res = doc.newDictionary(), fonts = doc.newDictionary();
  const made = new Map<string, { key: string; font: mupdf.Font; embedded: boolean }>();
  const ops = rows.map(({ font = "Helvetica", text, y, size = 12, center }) => {
    let m = made.get(font);
    if (!m) {
      const [fam, ttf] = font.split("=");
      m = { key: `F${made.size + 1}`, font: ttf ? new mupdf.Font(fam, nameless(ttf)) : new mupdf.Font(fam), embedded: !!ttf };
      fonts.put(m.key, ttf ? doc.addFont(m.font) : doc.addSimpleFont(m.font, "Latin"));
      made.set(font, m);
    }
    const gids = [...text].map(ch => m.font.encodeCharacter(ch.codePointAt(0)!));
    const x = center === undefined ? 60 : center - gids.reduce((a, g) => a + m.font.advanceGlyph(g, 0), 0) * size / 2;
    return `BT /${m.key} ${size} Tf ${x} ${y} Td ${m.embedded ? `<${gids.map(g => g.toString(16).padStart(4, "0")).join("")}>` : `(${text})`} Tj ET`;
  });
  res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, ops.join("\n")));
  doc.subsetFonts();
  return { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array()) };
};
const BODY: Row[] = [
  { text: "Revenue grew steadily this quarter. The team will review the budget, the hiring", y: 640 },
  { text: "plan and the feedback from every customer during the next week before the final", y: 622 },
  { text: "approval of the plan.", y: 604 },
];
const MID = 297.6;

test("置中的標題改短、套用後，側邊面板還開著、選的是新的標題", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file([{ text: "Quarterly sales report for the board", y: 740, size: 18, center: MID }, { text: "Prepared by the finance team", y: 716, center: MID }, ...BODY]));
  await page.locator('.box[title*="Quarterly"]').click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.fill("#eText", "Sales report");
  await page.click("#apply");
  await expect(page.locator("#undo")).toBeEnabled();
  await expect(page.locator('.box[title="Sales report"]')).toHaveCount(1);
  await expect(page.locator("#editForm")).toBeVisible();
  await expect(page.locator("#eText")).toHaveValue("Sales report");
});

test("改長一段、接著點下面那一段：編輯框開在它往下移之後的位置", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file([...BODY, { text: "Price per unit", y: 582 }, { text: "Delivery date", y: 560 }]));
  const price = page.locator('.box[title*="Price"]');
  await price.waitFor();
  // 量相對於頁面的位置：點清單時頁面可能會自動捲到那一段
  const top = (sel: string) => page.evaluate(q => {
    const r = document.querySelector(q)!.getBoundingClientRect();
    return r.top + r.height / 2 - document.querySelector("#canvas")!.getBoundingClientRect().top;
  }, sel);
  const before = await top('.box[title*="Price"]');
  await page.locator('.box[title*="Revenue"]').click();
  const ed = page.locator(".inline-edit");
  await ed.fill(`${await ed.inputValue()} The next review is planned for the spring and will cover every regional office and the new warehouse in the north.`);
  // 從左側清單點（頁面上的那一行這時被變長的編輯框蓋住）
  await page.click("#tabText");
  await page.locator("#spanList li", { hasText: "Price" }).click({ timeout: 10_000 });
  await expect(ed).toHaveValue("Price per unit", { timeout: 15_000 });
  const after = await top('.box[title*="Price"]');
  expect(after).toBeGreaterThan(before + 10);
  expect(Math.abs(await top(".inline-edit") - after)).toBeLessThan(6);
});

for (const [id, value, back] of [["eSize", "20", "12"], ["eColor", "#ff0000", "#000000"], ["eBg", "#fff2cc", "#ffffff"], ["eX1", "400", null]] as const) {
  test(`側邊的欄位按 Esc 放棄修改：${id}`, async ({ page }) => {
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", file([{ text: "Quarterly report", y: 740 }, { text: "Price per unit", y: 700 }]));
    await page.locator('.box[title*="Quarterly"]').click();
    await expect(page.locator(".inline-edit")).toBeVisible();
    const field = page.locator(`#${id}`);
    if (id === "eX1") await page.locator("#rangeBox").evaluate(el => { for (let p: HTMLElement | null = el as HTMLElement; p; p = p.parentElement) if (p instanceof HTMLDetailsElement) p.open = true; });
    const was = back ?? await field.inputValue();
    await expect(field).toHaveValue(was);
    await field.fill(value);
    if (back) await expect(page.locator(".true-preview")).toHaveCount(1);
    await field.press("Escape");
    await expect(field).toHaveValue(was);
    await expect(page.locator(".inline-edit")).toHaveCount(0);
    await page.waitForTimeout(600); // 預覽最慢 0.35 秒後才畫
    await expect(page.locator(".true-preview")).toHaveCount(0);
    // 沒有沒套用的修改了：下載不再詢問
    let asked = false;
    page.on("dialog", d => { asked = true; void d.dismiss(); });
    const down = page.waitForEvent("download");
    await page.click("#download");
    await down;
    expect(asked).toBe(false);
  });
}

test("改字級還沒套用就把視窗變窄：預覽照新的大小重畫，不會畫到頁面外面", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file(BODY));
  await page.locator('.box[title*="Revenue"]').click();
  await expect(page.locator(".inline-edit")).toBeVisible();
  await page.fill("#eSize", "16");
  const preview = page.locator(".true-preview");
  await expect(preview).toHaveCount(1);
  // 關掉編輯框，只留側邊還沒套用的字級（和下載時按取消之後一樣）
  page.once("dialog", d => d.dismiss());
  await page.click("#download");
  await expect(page.locator(".inline-edit")).toHaveCount(0);
  const wide = (await page.locator("#pageBox").boundingBox())!.width;
  await page.setViewportSize({ width: 560, height: 900 });
  await expect.poll(async () => (await page.locator("#pageBox").boundingBox())!.width).toBeLessThan(wide * 0.8);
  await expect(preview).toHaveCount(1);
  const p = (await page.locator("#pageBox").boundingBox())!, v = (await preview.boundingBox())!;
  expect(v.x + v.width).toBeLessThanOrEqual(p.x + p.width + 2);
  await expect(page.locator(".preview-text")).toHaveCount(0); // 沒有換行的近似文字已經換掉
});

test("同一頁有韓文、打簡體字：建議安裝的是簡中字型，不是韓文字型", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", file([
    { font: "DemoSong=NotoSansSC-Regular.ttf", text: "一、研究背景", y: 740 }, { font: "DemoGothic=NotoSansKR-Regular.ttf", text: "대한민국 서울 회의 자료", y: 640 },
  ]));
  await page.locator('.box[title*="研究背景"]').click();
  await page.locator(".inline-edit").fill("一、研究背景与说明内容");
  const alt = page.locator("#planNote .alt-fonts");
  await expect(alt).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("#planNote")).toContainText("思源黑体");
  await expect(alt).not.toContainText("KR");
  await expect(alt).toContainText("思源宋体"); // DemoSong 是宋體
});

test("段落裡有之前補的字：再改別處時說明哪個字是補的，不說「完全一致」", async ({ page }) => {
  test.setTimeout(120_000);
  const font = "DemoText=Lato-Regular.ttf";
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file(BODY.map(r => ({ ...r, font }))));
  const box = page.locator('.box[title*="Revenue"]'), ed = page.locator(".inline-edit"), note = page.locator("#planNote");
  await box.click();
  const text = await ed.inputValue();
  await ed.fill(text.replace("steadily", "steadily Ö"));
  await expect(note).toHaveClass(/warn/, { timeout: 60_000 });
  await ed.press("Control+Enter");
  await expect(page.locator('.box[title*="steadily Ö"]')).toHaveCount(1, { timeout: 30_000 });
  await box.click();
  await ed.fill(`${await ed.inputValue()} The team will review the plan.`);
  await expect(note).toContainText("「Ö」是用");
  await expect(note).not.toContainText("完全一致");
});
