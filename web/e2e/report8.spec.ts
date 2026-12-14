// 2026-12-14 複查報告（Claude Duet〈QA round3〉、Muse〈複查與深入測試〉）第三組：表單、無障礙、流程
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FIX, name)) });

/** 有開啟密碼的 basic.pdf */
function locked(pw: string) {
  const doc = mupdf.Document.openDocument(fs.readFileSync(path.join(FIX, "basic.pdf")), "application/pdf") as mupdf.PDFDocument;
  const buf = doc.saveToBuffer(`encrypt=aes-256,user-password=${pw},owner-password=${pw}`).asUint8Array().slice();
  return { name: "locked.pdf", mimeType: "application/pdf", buffer: Buffer.from(buf) };
}

test("選擇檔案：只用鍵盤 Tab 選得到，按 Enter 會開選檔視窗", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit 預設 Tab 不停在按鈕上（系統設定），另外由 aria 檢查");
  await page.goto("/zh-tw/compress-pdf/");
  const input = page.locator("#file");
  for (let i = 0; i < 40 && !(await input.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(input).toBeFocused();
  // 看得到焦點框（框在按鈕上）
  const outline = await page.locator(".drop label.btn").evaluate(el => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(pdf("basic.pdf"));
  await expect(page.locator(".file-head")).toContainText("basic.pdf");
});

test("合併：加入有密碼的檔案，在同一頁輸入密碼解除，已加的檔案都還在", async ({ page }) => {
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), locked("pw123")]);
  await expect(page.locator("#unlockDialog")).toBeVisible();
  await expect(page.locator("#unlockTitle")).toContainText("locked.pdf");
  await page.fill("#unlockPw", "nope");
  await page.press("#unlockPw", "Enter");
  await expect(page.locator("#unlockPwError")).toContainText("密碼不正確");
  await page.fill("#unlockPw", "pw123");
  await page.click("#unlockOk");
  await expect(page.locator("#unlockDialog")).toHaveCount(0);
  await expect(page.locator(".file-card")).toHaveCount(2);
  await expect(page.locator("#run")).toBeEnabled();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#run").then(() => page.click("#downloadResult"))]);
  const bytes = fs.readFileSync(await dl.path());
  const out = mupdf.Document.openDocument(bytes, "application/pdf");
  expect(out.needsPassword()).toBe(false);
  expect(out.countPages()).toBe(2 * mupdf.Document.openDocument(fs.readFileSync(path.join(FIX, "basic.pdf")), "application/pdf").countPages());
});


/**
 * 仿 Muse 的問卷：表單設 NeedAppearances（要閱讀器自己畫）、欄位都沒有外觀；
 * 姓名、沒寫格式的日期欄、可複選的中韓文清單
 */
function surveyPdf(): Buffer {
  const doc = new mupdf.PDFDocument();
  const helv = doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("Helv", helv); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 400, 400], 0, res, "BT /Helv 12 Tf 20 360 Td (Survey) Tj ET"));
  const page = doc.findPage(0);
  const annots = doc.newArray(); const fields = doc.newArray();
  const arr = (vs: number[]) => { const a = doc.newArray(); for (const v of vs) a.push(v); return a; };
  const add = (props: (d: mupdf.PDFObject) => void) => {
    const d = doc.newDictionary();
    d.put("Type", doc.newName("Annot")); d.put("Subtype", doc.newName("Widget")); d.put("P", page); d.put("F", 4);
    d.put("DA", doc.newString("/Helv 12 Tf 0 g"));
    props(d);
    const r = doc.addObject(d); annots.push(r); fields.push(r);
  };
  add(d => { d.put("FT", doc.newName("Tx")); d.put("T", doc.newString("name")); d.put("Rect", arr([100, 320, 360, 344])); });
  add(d => { d.put("FT", doc.newName("Tx")); d.put("T", doc.newString("date")); d.put("Rect", arr([100, 280, 300, 304])); });
  add(d => {
    d.put("FT", doc.newName("Ch")); d.put("T", doc.newString("interests")); d.put("Ff", 2097152); d.put("Rect", arr([100, 120, 360, 220]));
    const opt = doc.newArray(); for (const o of ["음악 音樂", "운동 運動", "여행 旅行", "영화 電影"]) opt.push(doc.newString(o));
    d.put("Opt", opt);
  });
  page.put("Annots", annots);
  const form = doc.newDictionary(); form.put("Fields", fields); form.put("NeedAppearances", true);
  form.put("DA", doc.newString("/Helv 12 Tf 0 g"));
  const dr = doc.newDictionary(); const drf = doc.newDictionary(); drf.put("Helv", helv); dr.put("Font", drf); form.put("DR", dr);
  doc.getTrailer().get("Root").put("AcroForm", doc.addObject(form));
  return Buffer.from(doc.saveToBuffer("").asUint8Array());
}

test("填表單（NeedAppearances 的表單）：中韓文嵌入、清單標出選了哪些、拿掉 NeedAppearances；沒寫格式的日期欄給範例", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto("/zh-tw/fill-pdf-form/");
  await page.setInputFiles("#file", { name: "survey.pdf", mimeType: "application/pdf", buffer: surveyPdf() });
  const date = page.locator('input[data-name="date"]');
  await expect(date).toHaveAttribute("placeholder", /^例如 \d{4}-\d{2}-\d{2}$/);
  await expect(page.locator("#multiHint")).toBeVisible();
  await expect(page.locator("#multiHint")).toContainText("Ctrl");
  await page.fill('input[data-name="name"]', "김민준 王小明");
  await date.fill("2026/13/45"); // 沒寫格式：不擋
  await page.locator('select[data-name="interests"]').selectOption(["음악 音樂", "여행 旅行"]);
  await page.click("#run");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#downloadResult")]);
  const file = path.join(info.outputDir, "survey_filled.pdf");
  await dl.saveAs(file);
  const doc = mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf") as mupdf.PDFDocument;
  const acro = doc.getTrailer().get("Root").get("AcroForm");
  expect(acro.get("NeedAppearances").isNull()).toBe(true);
  const ws = (doc.loadPage(0) as mupdf.PDFPage).getWidgets();
  const ap = (k: number) => ws[k].getObject().get("AP").get("N");
  // 每個欄位都有外觀，字型都有嵌入
  for (const k of [0, 1, 2]) {
    expect(ap(k).isStream()).toBe(true);
    ap(k).get("Resources").get("Font").forEach(f => {
      const fo = f.resolve();
      if (fo.get("Subtype").asName() !== "Type0") return;
      expect(fo.get("DescendantFonts").get(0).get("FontDescriptor").get("FontFile2").isNull()).toBe(false);
    });
  }
  // 清單：選到的兩列有底色
  const hl = /0\.6 0\.757 0\.855 rg (.*?) f Q/.exec(ap(2).readStream().asString());
  expect(hl && hl[1].match(/ re/g)?.length).toBe(2);
  const v = ws[2].getObject().get("V");
  expect(v.isArray() && v.length).toBe(2);
  // 檔案不會變得很大（只嵌入用到的字）
  expect(fs.statSync(file).size).toBeLessThan(400_000);
});

test("合併、整理頁面：只用鍵盤也能用「往前移／往後移」調整順序", async ({ page }) => {
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("basic.pdf"), pdf("multipage.pdf")]);
  await expect(page.locator(".file-card")).toHaveCount(2);
  const later = page.getByRole("button", { name: "往後移 basic.pdf" });
  await later.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".file-card .file-name").first()).toHaveText("multipage.pdf");
  await expect(later).toBeFocused();
  await expect(page.locator("#srLive")).toHaveText("移到第 2 個（共 2 個）。");

  await page.goto("/zh-tw/organize-pdf/");
  await page.setInputFiles("#file", pdf("multipage.pdf"));
  const first = page.locator(".page-card").first();
  await expect(first).toHaveAttribute("data-page", "0");
  await page.getByRole("button", { name: "往後移 1", exact: true }).click();
  await expect(page.locator(".page-card").first()).toHaveAttribute("data-page", "1");
  await expect(page.locator(".page-card").nth(1).locator(".pg-num")).toHaveText("2（原第 1 頁）");
});

test("分割：預設範圍後半只有一頁時寫「3」不寫「3-3」", async ({ page }) => {
  await page.goto("/zh-tw/split-pdf/");
  const doc = new mupdf.PDFDocument();
  for (let i = 0; i < 3; i++) doc.insertPage(-1, doc.addPage([0, 0, 200, 200], 0, doc.newDictionary(), ""));
  await page.setInputFiles("#file", { name: "three.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) });
  await expect(page.locator("#ranges")).toHaveValue("1-2, 3");
});

test("簽署：沒放簽名就下載會先確認；取消就不下載，確定的話檔名不叫 _signed", async ({ page }) => {
  await page.goto("/zh-tw/sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  let msg = "";
  page.once("dialog", d => { msg = d.message(); d.dismiss(); });
  let downloaded = false;
  page.on("download", () => { downloaded = true; });
  await page.click("#download");
  await expect.poll(() => msg).toContain("還沒有把簽名放到頁面上");
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
  page.once("dialog", d => d.accept());
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(dl.suggestedFilename()).toBe("basic_edited.pdf");
});

test("編輯器：側邊面板改了字級還沒套用就下載，先確認；取消就不下載、修改還在", async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await page.locator(".span-item", { hasText: "報價單" }).click();
  await page.fill("#eSize", "30");
  let msg = "";
  page.once("dialog", d => { msg = d.message(); d.dismiss(); });
  let downloaded = false;
  page.on("download", () => { downloaded = true; });
  await page.click("#download");
  await expect.poll(() => msg).toContain("還沒套用");
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
  await expect(page.locator("#eSize")).toHaveValue("30");
});

test("錯誤提示可以按「×」關掉", async ({ page }) => {
  await page.goto("/zh-tw/split-pdf/");
  await page.setInputFiles("#file", { name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.locator("#status.error.show")).toBeVisible();
  await page.getByRole("button", { name: "關閉" }).click();
  await expect(page.locator("#status")).not.toHaveClass(/show/);
});

test("頁首：葡文在 820 px 寬沒有橫向捲軸（打開「所有工具」也一樣）", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 800 });
  await page.goto("/pt-br/");
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await over()).toBe(0);
  await page.click(".tools-menu > summary");
  await expect(page.locator(".menu-panel")).toBeVisible();
  await expect.poll(over).toBe(0);
});

test("簽署：不用滑鼠也能放簽名（放到這一頁右下角，方向鍵移動），下載檔名是 _signed", async ({ page }) => {
  await page.goto("/zh-tw/sign-pdf/");
  await page.setInputFiles("#file", pdf("basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await page.click("#sig-type");
  await page.fill("#sigName", "Wang");
  await page.click("#sigPlace");
  const box = page.locator(".obj-box.selected");
  await expect(box).toBeFocused();
  const before = (await box.boundingBox())!;
  await page.keyboard.press("Shift+ArrowLeft");
  await expect.poll(async () => (await box.boundingBox())!.x).toBeLessThan(before.x - 3);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(dl.suggestedFilename()).toBe("basic_signed.pdf");
});
