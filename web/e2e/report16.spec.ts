// 12/18 Muse 第七輪報告：法文段落一點就重新斷行、簽名預設太大、韓文明朝體的標題補字變成黑體
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const fontBytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(ROOT, "public/fonts", f)));

/** 一頁文字（字型 f，每行 [文字, y, 字級]），字型子集化（和一般 PDF 一樣只有用到的字） */
function textPdf(f: string, lines: [string, number, number][], rename?: string): Buffer {
  const fo = new mupdf.Font("F", fontBytes(f));
  const doc = new mupdf.PDFDocument();
  const ref = doc.addFont(fo);
  const hex = (s: string) => [...s].map(ch => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  const body = lines.map(([t, y, size]) => `BT /F1 ${size} Tf 60 ${y} Td <${hex(t)}> Tj ET`).join("\n");
  doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
  doc.subsetFonts();
  if (rename) {
    // 字型名稱換掉（Muse 的韓文檔：韓文明朝體的名稱是 NotoSerifCJKsc，網站的字型清單裡沒有同名的）
    const set = (o: mupdf.PDFObject, key: string) => { const v = o.get(key); if (v.isName()) o.put(key, doc.newName((v.asName().match(/^[A-Z]{6}\+/)?.[0] ?? "") + rename)); };
    const fo2 = doc.findPage(0).get("Resources").get("Font").get("F1").resolve();
    set(fo2, "BaseFont");
    const kid = fo2.get("DescendantFonts").get(0).resolve();
    set(kid, "BaseFont");
    set(kid.get("FontDescriptor").resolve(), "FontName");
  }
  return Buffer.from(doc.saveToBuffer("compress=yes").asUint8Array());
}
const FR: [string, number, number][] = [
  ["Rapport trimestriel des opérations", 770, 20],
  ["Les revenus ont augmenté régulièrement ce trimestre.", 730, 12],
  ["L’équipe examinera le budget, le plan de recrutement et", 712, 12],
  ["les retours clients la semaine prochaine.", 694, 12],
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } });
});

test("法文段落：點下去不改字，編輯框裡的斷行和原檔一樣（「et」不會被擠到下一行）", async ({ page }) => {
  await page.goto("/fr/edit-pdf/");
  await page.setInputFiles("#file", { name: "fr.pdf", mimeType: "application/pdf", buffer: textPdf("NotoSans-Regular.ttf", FR) });
  await expect(page.locator("#paraMode")).toBeChecked();
  const box = page.locator('.box[title^="Les revenus"]');
  const b = (await box.boundingBox())!;
  await box.click({ position: { x: b.width * 0.5, y: 4 } });
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  // 用一個同樣樣式的 div 量瀏覽器把每個字排在第幾行
  const lines = await ed.evaluate((ta: HTMLTextAreaElement) => {
    const cs = getComputedStyle(ta);
    const d = document.createElement("div");
    for (const k of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textIndent", "paddingLeft", "boxSizing", "whiteSpace", "overflowWrap", "textAlign", "fontKerning", "width"] as const) d.style[k] = cs[k];
    d.style.position = "absolute"; d.style.left = "0"; d.style.top = "0";
    d.textContent = ta.value; document.body.append(d);
    const t = d.firstChild!, out: string[] = [];
    let top = -1, start = 0;
    for (let k = 0; k < ta.value.length; k++) {
      const r = document.createRange(); r.setStart(t, k); r.setEnd(t, k + 1);
      const y = r.getClientRects()[0]?.top ?? top;
      if (top >= 0 && y > top + 2) { out.push(ta.value.slice(start, k).trim()); start = k; }
      top = y;
    }
    out.push(ta.value.slice(start).trim());
    // 最長的那一行（L’équipe…et）在編輯框裡要留一點空間：剛好等寬時，換一套字型或縮放比例，瀏覽器的小數取整就會把「et」擠下去
    // （Muse 的檔是 DejaVu Sans）
    const s = document.createElement("span");
    s.style.whiteSpace = "pre"; s.textContent = out[1];
    d.textContent = ""; d.style.width = "auto"; d.style.textIndent = "0"; d.style.paddingLeft = "0"; d.append(s);
    const room = parseFloat(cs.width) - parseFloat(cs.paddingLeft) - s.getBoundingClientRect().width;
    d.remove();
    return { out, room };
  });
  expect(lines.out).toEqual(FR.slice(1).map(l => l[0]));
  expect(lines.room).toBeGreaterThan(0.5);
});

test("打字簽名「放到右下角」：字高跟著內文字級（約內文的 2 倍以內），名字變長只變寬、不變矮", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", { name: "doc.pdf", mimeType: "application/pdf", buffer: textPdf("NotoSans-Regular.ttf", FR) });
  await expect(page.locator(".span-item").first()).toBeVisible();
  await page.click('#modebar [data-mode="sign"]');
  await page.click("#sig-type");
  const sizeOf = async (name: string) => {
    await page.fill("#sigName", name);
    await page.click("#sigPlace");
    const sel = page.locator(".obj-box.selected");
    await expect(sel).toBeVisible();
    const s = (await sel.boundingBox())!, p = (await page.locator("#pageBox").boundingBox())!;
    const k = 595.3 / p.width;
    return { w: s.width * k, h: s.height * k };
  };
  const short = await sizeOf("Kim");
  // 內文 12 pt：簽名高約 21.6 pt（以前 45 pt）
  expect(short.h).toBeGreaterThan(15);
  expect(short.h).toBeLessThan(26);
  const long = await sizeOf("Alexandra Montgomery");
  expect(Math.abs(long.h - short.h)).toBeLessThan(3);
  expect(long.w).toBeGreaterThan(short.w * 2);
});

test("韓文明朝體的標題補字：用韓文明朝體（Noto Serif KR），不是黑體", async ({ page }) => {
  test.setTimeout(120_000);
  // 網站字型清單拿掉 Noto Serif KR：原字型（Muse 的檔是 Noto Serif CJK SC）在清單裡找不到同名的，走「替代字型」這條路
  await page.route("**/fonts/catalog.json", async route => {
    const res = await route.fetch();
    const list = (await res.json()) as { family: string }[];
    await route.fulfill({ response: res, json: list.filter(c => c.family !== "Noto Serif KR") });
  });
  await page.goto("/ko/edit-pdf/");
  await page.setInputFiles("#file", { name: "ko.pdf", mimeType: "application/pdf", buffer: textPdf("NotoSerifKR-Bold.ttf", [["분기 운영 보고서", 770, 20], ["이번 분기 매출은 꾸준히 성장했습니다.", 730, 12]], "NotoSerifCJKsc-Bold") });
  await expect(page.locator("#paraMode")).toBeChecked();
  const box = page.locator('.box[title^="분기"]');
  await box.click();
  const ed = page.locator(".inline-edit");
  await expect(ed).toBeFocused();
  await ed.fill("분기 운영 결과 보고서");
  // 「이 글자만 ○○을(를) 쓰고」：補字用的那一套（訊息後面還會提到原字型的名稱，不能只找字型名稱）
  await expect(page.locator("#planNote")).toContainText("이 글자만 본명조(Noto Serif KR Bold)", { timeout: 90_000 });
  await expect(page.locator("#planNote")).not.toContainText("Noto Sans KR");
});
