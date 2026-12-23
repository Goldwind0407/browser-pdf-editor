import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

/**
 * 原字型缺字時，補字的備援字型要跟「文件」的語言一致，不是跟網站介面的語言。
 * 全部在英文介面測：日文文件缺漢字用日文字型、簡中用簡中、繁中用繁中（明體文件用思源宋體）、韓文用韓文、
 * 拉丁字母依原字型風格（明體 → Noto Serif、黑體 → Noto Sans）。
 * 字型目錄拿掉原字型那一套（否則會直接下載同一套來補，測不到備援字型的挑選）。
 */
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } }); });

const FONTS = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../public/fonts");

/** 子集字型、名稱 CIDFont+F1、標成 Symbolic（和 tests/fonts-i18n.test.ts 相同的產生器樣子） */
function makeDoc(fontFile: string, lines: string[]): Buffer {
  const font = new mupdf.Font("F", fs.readFileSync(path.join(FONTS, fontFile)));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(font);
  const hex = (ch: string) => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0");
  const ops = lines.map((l, k) => `BT /F1 14 Tf 72 ${760 - k * 28} Td [${[...l].map(ch => `<${hex(ch)}>`).join(" ")}] TJ ET`).join("\n");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res, ops));
  doc.subsetFonts();
  const t0 = ref.resolve();
  t0.put("BaseFont", doc.newName("CIDFont+F1"));
  const desc = t0.get("DescendantFonts").get(0).resolve();
  desc.put("BaseFont", doc.newName("CIDFont+F1"));
  desc.get("FontDescriptor").resolve().put("Flags", 4);
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}

const CASES = [
  { lang: "ja", font: "NotoSansJP-Regular.ttf", family: "Noto Sans JP", lines: ["見積書番号 A123", "納品日は十二月五日です"], from: "十二月五日です", to: "十二月五日（金曜）です", want: "NotoSansJP-Regular.ttf", got: /Noto Sans JP$/ },
  { lang: "zh-CN", font: "NotoSansSC-Regular.ttf", family: "Noto Sans SC", lines: ["报价单编号 A123", "交货日期：十二月五日"], from: "十二月五日", to: "十二月五日星期五", want: "NotoSansSC-Regular.ttf", got: /Noto Sans SC$/ },
  { lang: "zh-TW", font: "NotoSerifTC-Regular.ttf", family: "Noto Serif TC", lines: ["報價單編號 A123", "交貨日期：十二月五日"], from: "十二月五日", to: "十二月五日週五", want: "NotoSerifTC-Regular.ttf", got: /Noto Serif TC$/ },
  { lang: "ko", font: "NotoSansKR-Regular.ttf", family: "Noto Sans KR", lines: ["견적서 번호 A123", "납품 날짜 십이월 오일"], from: "오일", to: "오일 금요일", want: "NotoSansKR-Regular.ttf", got: /Noto Sans KR$/ },
  { lang: "fr", font: "NotoSerif-Regular.ttf", family: "Noto Serif", lines: ["Événement à l'école", "Rapport annuel"], from: "Rapport annuel", to: "Rapport annuel déjà prêt", want: "NotoSerif-Regular.ttf", got: /Noto Serif$/ },
  // 「ä」「ö」是組合字形，子集裡會留下 a、o 的字形（引擎會沿用，結果一致），所以新加的字挑 f、ü、K、l
  { lang: "de", font: "Roboto-Regular.ttf", family: "Roboto", lines: ["Größenänderung", "Bericht"], from: "Bericht", to: "Bericht für Köln", want: "NotoSans-Regular.ttf", got: /Noto Sans$/ },
];

for (const c of CASES) {
  test(`英文介面編輯${c.lang}文件：缺的字用${c.want.replace(".ttf", "")}補`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const fontReqs: string[] = [];
    page.on("request", r => { const m = /\/fonts\/([^/?]+\.ttf)/.exec(r.url()); if (m) fontReqs.push(m[1]); });
    // 字型目錄拿掉原字型那一套
    await page.route("**/fonts/catalog.json", async route => {
      const res = await route.fetch();
      const list = (await res.json()) as { family: string }[];
      await route.fulfill({ response: res, json: list.filter(f => f.family !== c.family) });
    });
    await page.goto("/edit-pdf/");
    await page.setInputFiles("#file", { name: `${c.lang}.pdf`, mimeType: "application/pdf", buffer: makeDoc(c.font, c.lines) });
    await expect(page.locator("#editor")).toBeVisible();
    await page.locator(".span-item", { hasText: c.from }).first().click();
    const old = await page.locator("#eText").inputValue();
    // 新文字比較長：塗改範圍往右拉寬（頁面右邊還是空的）
    await page.fill("#eX1", "500");
    await page.fill("#eText", old.replace(c.from, c.to));
    await expect(page.locator("#planNote")).toContainText(/Noto|PaddleOCR|font/i, { timeout: 60_000 });
    await expect.poll(() => fontReqs.includes(c.want), { timeout: 60_000 }).toBe(true);
    await page.click("#apply");
    // 套用完成（原字型與備援字型的字會分成不同區塊，清單裡不一定是整句）
    await expect(page.locator("#undo")).toBeEnabled({ timeout: 30_000 });
    // 不該下載別的語言的備援字型
    for (const other of ["NotoSansJP", "NotoSansSC", "NotoSansTC", "NotoSerifTC", "NotoSansKR"]) {
      if (!c.want.startsWith(other)) expect(fontReqs.filter(f => f.startsWith(other))).toEqual([]);
    }
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const out = path.join(info.outputDir, "out.pdf");
    await dl.saveAs(out);
    // 新加的字用的字型
    const added = [...c.to].filter(ch => !c.lines.join("").includes(ch) && ch.trim());
    const used = new Map<string, string>();
    mupdf.Document.openDocument(fs.readFileSync(out), "application/pdf").loadPage(0).toStructuredText("").walk({ onChar(ch, _o, f) { if (added.includes(ch)) used.set(ch, f.getName()); } });
    expect(used.size).toBeGreaterThan(0);
    for (const [, name] of used) expect(name).toMatch(c.got);
  });
}
