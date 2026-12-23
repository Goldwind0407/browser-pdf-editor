// 每一頁只下載自己語言的介面文字（strings/ko.ts…），不下載其他八種語言
import { expect, test } from "./test";

for (const [path, own, others] of [
  ["/ko/", "변경", ["切換", "切换", "切り替え", "Changer"]],
  ["/ko/edit-pdf/", "PDF 선택", ["選擇 PDF", "选择 PDF", "Choisir un PDF"]],
  ["/zh-tw/watermark-pdf/", "選擇 PDF", ["选择 PDF", "PDF 선택", "Choisir un PDF"]],
] as [string, string, string[]][]) {
  test(`${path} 只載入自己語言的文字`, async ({ page }) => {
    const scripts: Promise<string>[] = [];
    page.on("response", r => { if (/\/assets\/.*\.js$/.test(r.url()) && r.ok()) scripts.push(r.text()); });
    await page.goto(path, { waitUntil: "networkidle" });
    const code = (await Promise.all(scripts)).join("\n");
    expect(code).toContain(own);
    for (const o of others) expect(code, o).not.toContain(o);
  });
}
