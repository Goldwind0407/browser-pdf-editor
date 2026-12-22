// 12/22 第十一輪補充報告（Muse）：段落多了行、下方有空位時側邊要說明不會移動；沒有原字型時，襯線字的編輯框不能變成黑體
import * as mupdf from "mupdf";
import { test, expect } from "./test";

/** name：字型名稱。DemoSongti 是網站和電腦上都沒有的宋體，才會用到備用字型 */
const file = (name = "Times-Roman") => {
  const doc = new mupdf.PDFDocument();
  const res = doc.newDictionary(), fonts = doc.newDictionary();
  const f = doc.addSimpleFont(new mupdf.Font("Times-Roman"), "Latin");
  f.resolve().put("BaseFont", doc.newName(name));
  fonts.put("F1", f); res.put("Font", fonts);
  const rows: [string, number][] = [
    ["Revenue grew steadily this quarter. The team will review the budget,", 740],
    ["the hiring plan and the feedback from every customer during the next", 722],
    ["week before the final approval of the plan.", 704],
    ["Price per unit", 665.5],
  ];
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, rows.map(([s, y]) => `BT /F1 12 Tf 60 ${y} Td (${s}) Tj ET`).join("\n")));
  return { name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) };
};

test("段落多了一行、下方有空位：側邊說明不會移動；行數沒變時不說", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file());
  await page.locator('.box[title*="Revenue"]').first().click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeVisible();
  const text = await ed.inputValue();
  expect(text).toContain("final approval"); // 整段是一個編輯框
  await expect(page.locator("#pushDown")).toBeChecked();
  await ed.fill(text + " The team will review the plan.");
  await expect(page.locator("#overlapNote")).toHaveText("下方有空位，新的行直接寫進去，下方內容不會移動。");
  await ed.fill(text.replace("steadily", "steady"));
  await page.waitForTimeout(600); // 說明先清空、引擎算完才寫上去：等算完再看
  await expect(page.locator("#overlapNote")).toHaveText("");
});

test("替代字型下載完：「會不會往下推」用真正的字寬重算，不留下載前估的", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", file());
  let release = () => {};
  const gate = new Promise<void>(r => { release = r; });
  await page.route("**/fonts/*.ttf", async r => { await gate; await r.continue(); });
  await page.locator('.box[title*="Revenue"]').first().click();
  const ed = page.locator(".inline-edit");
  // 西里爾字母 і 很窄、原字型沒有：字型還沒到時每個字估半個字寬，以為多一行；實際放得進最後一行
  await ed.fill(`${await ed.inputValue()} ${Array(2).fill("і".repeat(12)).join(" ")}`);
  const none = "下方有空位，新的行直接寫進去，下方內容不會移動。";
  await expect(page.locator("#overlapNote")).toHaveText(none);
  release();
  await expect(page.locator("#overlapNote")).toHaveText("", { timeout: 30_000 });
  await page.waitForTimeout(600);
  await expect(page.locator("#overlapNote")).toHaveText("");
});

test("電腦沒有原字型：襯線字的編輯框用襯線字型顯示，不退到介面的黑體", async ({ page }) => {
  await page.goto("/zh-cn/edit-pdf/");
  await page.setInputFiles("#file", file("DemoSongti"));
  await page.locator('.box[title*="Price"]').first().click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeVisible();
  const families = (await ed.evaluate(el => getComputedStyle(el).fontFamily)).split(",").map(s => s.trim().replace(/"/g, ""));
  expect(families).toContain("SimSun");
  expect(families.indexOf("serif")).toBeGreaterThan(-1);
  expect(families.indexOf("serif")).toBeLessThan(families.indexOf("system-ui"));
});
