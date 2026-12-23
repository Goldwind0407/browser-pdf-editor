import { test, expect, type Request } from "./test";
import { isAnalytics } from "./analytics";
/** 測試目標網站（本機預覽或 BASE_URL 指定的正式網站）：只允許對它發出 GET 請求 */
const SITE = process.env.BASE_URL ?? "http://localhost:4173";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

// 編輯器左側預設是「頁面」縮圖；這裡的測試會點文字清單，所以先記成「文字區塊」分頁
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("pdfedit-side-tab", "text"); } catch { /* ignore */ } }); });

const FIX = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "../tests/fixtures");
const textOf = (file: string) =>
  mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf").loadPage(0).toStructuredText("preserve-whitespace").asText();

/** 每個字實際用的字型名稱 */
function fontOfChars(file: string, chars: string) {
  const out: Record<string, string> = {};
  mupdf.Document.openDocument(fs.readFileSync(file), "application/pdf").loadPage(0).toStructuredText("").walk({
    onChar(c, _o, font) { if (chars.includes(c) && !out[c]) out[c] = font.getName(); },
  });
  return out;
}

test("開檔 → 改字（原字型 + 缺字備援）→ 下載，全程沒有上傳", async ({ page }, info) => {
  const requests: Request[] = [];
  page.on("request", r => requests.push(r));
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));

  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator(".span-item")).toHaveCount(6);

  // 1. 原字型有的字
  await page.locator(".span-item", { hasText: "報價單" }).click();
  await page.fill("#eText", "報價單 編號 A321");
  await expect(page.locator("#planNote")).toContainText("完全一致");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "A321" })).toHaveCount(1);

  // 2. 原字型缺「八」→ 下載備援字型並提示不一致
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await expect(page.locator("#eBg")).not.toHaveValue("#ffffff");
  const bg = (await page.locator("#eBg").inputValue()).slice(1).match(/../g)!.map(x => parseInt(x, 16));
  [217, 235, 255].forEach((v, k) => expect(Math.abs(bg[k] - v)).toBeLessThanOrEqual(2));
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("思源黑體", { timeout: 30_000 });
  // 只缺一個字：只有「八」換，其他字仍是原字型
  await expect(page.locator("#planNote")).toContainText("只有這幾個字");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);

  // 3. 太長 → 錯誤訊息
  await page.locator(".span-item", { hasText: "Total" }).click();
  await page.fill("#eText", "Total: 1,200,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000,000 USD");
  await page.click("#apply");
  await expect(page.locator("#editError")).toContainText(/比範圍長了約|這一行放不下/);

  // 4. 復原 / 重做
  await page.click("#undo");
  await expect(page.locator(".span-item", { hasText: "十二月五日" })).toHaveCount(1);
  await page.click("#redo");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);

  // 5. 下載並驗證內容
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
  expect(download.suggestedFilename()).toBe("basic_edited.pdf");
  const out = info.outputPath("out.pdf");
  await download.saveAs(out);
  const t = textOf(out);
  expect(t).toContain("A321");
  expect(t).toContain("十二月八日");
  expect(t).not.toContain("A123");
  const fonts = fontOfChars(out, "交八日");
  expect(fonts["交"]).toBe(fonts["日"]);
  expect(fonts["八"]).not.toBe(fonts["交"]);
  expect(fs.statSync(out).size).toBeLessThan(300_000);

  await page.screenshot({ path: info.outputPath("editor.png"), fullPage: true });

  // 隱私：沒有任何送出資料的請求，也沒有連到其他網站
  const leaks = requests.filter(r => !isAnalytics(r, SITE) && (r.method() !== "GET" || !r.url().startsWith(SITE)));
  expect(leaks.map(r => `${r.method()} ${r.url()}`)).toEqual([]);
  expect(errors).toEqual([]);
});

test("缺字時可改用本機同名字型補字，結果完全一致", async ({ page }) => {
  test.skip(!fs.existsSync("C:/Windows/Fonts/msjh.ttc"), "需要 Windows 的微軟正黑體");
  // 模擬 Local Font Access API：回傳本機的微軟正黑體（真實瀏覽器會先跳出授權詢問）
  await page.route("**/__local_font__/msjh.ttc", r => r.fulfill({ body: fs.readFileSync("C:/Windows/Fonts/msjh.ttc") }));
  await page.addInitScript(() => {
    (window as unknown as { queryLocalFonts: unknown }).queryLocalFonts = async () => [
      { postscriptName: "MicrosoftJhengHeiRegular", fullName: "Microsoft JhengHei", family: "Microsoft JhengHei", style: "Regular",
        blob: async () => (await fetch("/__local_font__/msjh.ttc")).blob() },
    ];
  });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  const btn = page.getByRole("button", { name: /用我電腦上的同名字型/ });
  await expect(btn).toBeVisible({ timeout: 30_000 });
  await btn.click();
  await expect(page.locator("#planNote")).toContainText("同名字型，完全一致", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);
});

test("原文是網站有提供的開源字型（Roboto）→ 自動下載同一套補字，完全一致（方法 4）", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "roboto.pdf"));
  await page.locator(".span-item", { hasText: "Invoice" }).click();
  await page.fill("#eText", "Invoice 2099");
  await expect(page.locator("#planNote")).toContainText("網站提供的同一套開源字型", { timeout: 30_000 });
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "2099" })).toHaveCount(1);
});

test("開源字型下載中又打字 → 等同一個下載，不會半路改用備援字型", async ({ page }) => {
  // 下載拖慢 1.5 秒：第二次排版檢查一定落在下載途中
  await page.route(/\/fonts\/(?!catalog\.json).*Roboto/i, async route => {
    await new Promise(r => setTimeout(r, 1500));
    await route.continue();
  });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "roboto.pdf"));
  await page.locator(".span-item", { hasText: "Invoice" }).click();
  await page.fill("#eText", "Invoice 9");
  await page.waitForTimeout(500);
  await page.fill("#eText", "Invoice 2099");
  await expect(page.locator("#planNote")).toContainText("網站提供的同一套開源字型", { timeout: 30_000 });
});

test("缺的字在同份 PDF 其他頁 → 沿用原字型（方法 2）", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "multisubset.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("另一份同名字型");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "十二月八日" })).toHaveCount(1);
});

test("自選字型檔：同名 → 完全一致；不同名 → 標示不一致（方法 3）", async ({ page }) => {
  test.skip(!fs.existsSync("C:/Windows/Fonts/kaiu.ttf") || !fs.existsSync("C:/Windows/Fonts/msjh.ttc"), "需要 Windows 字型");
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  // 等字型提示穩定（輸入後 0.25 秒會重新產生提示區），再選字型檔
  await expect(page.locator("#planNote")).toContainText("思源黑體", { timeout: 30_000 });
  await expect(page.locator("input[data-font-file]")).toHaveCount(1);
  // 用記憶體中的檔案內容：Playwright 的 Windows 版 WebKit 直接讀系統字型資料夾的檔案偶爾會失敗（實際 Safari 不受影響）
  const asFile = (p: string) => ({ name: path.basename(p), mimeType: "font/ttf", buffer: fs.readFileSync(p) });
  await page.setInputFiles("input[data-font-file]", asFile("C:/Windows/Fonts/kaiu.ttf"));
  await expect(page.locator("#planNote")).toContainText("你選的字型檔", { timeout: 30_000 });
  await page.setInputFiles("input[data-font-file]", asFile("C:/Windows/Fonts/msjh.ttc"));
  await expect(page.locator("#planNote")).toContainText("完全一致", { timeout: 30_000 });
});

test("使用者回報的情境：在「實施目的：」下面加一行 → 範圍自動延伸、警告會蓋到下一行、字型顯示真實名稱", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "generic.pdf"));
  await page.locator(".span-item", { hasText: "實施目的" }).click();
  const y1Before = Number(await page.inputValue("#eY1"));
  await page.fill("#eText", "實施目的：\n你好呀");
  await page.locator("#pushDown").uncheck(); // 這個情境測「覆蓋」模式
  // 換行不是缺字；「你好呀」原字型沒有 → 提示提供原字型，名稱是真實名稱而不是 CIDFont+F2
  await expect(page.locator("#planNote")).toContainText("Microsoft JhengHei", { timeout: 30_000 });
  await expect(page.locator("#planNote")).not.toContainText("「\n」");
  expect(Number(await page.inputValue("#eY1"))).toBeGreaterThan(y1Before + 10);
  await expect(page.locator("#overlapNote")).toContainText("激勵雙向對話溝通");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "你好呀" })).toHaveCount(1);
  await expect(page.locator(".span-item", { hasText: "實施目的" })).toHaveCount(1);
});

test("整行編輯：中英混排的一行合在一起改，英文保留原樣式；可切回逐區塊", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "mixed.pdf"));
  await expect(page.locator("#lineMode")).toBeChecked();
  await expect(page.locator(".span-item")).toHaveText(["保密 CONFIDENTIAL", "被考評人姓名:李金峰", "開始日期"]);
  await page.locator(".span-item", { hasText: "CONFIDENTIAL" }).click();
  await page.fill("#eText", "密保 CONFIDENTIAL");
  await expect(page.locator("#planNote")).toContainText("完全一致");
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "密保 CONFIDENTIAL" })).toHaveCount(1);
  // 切回逐區塊：同一行又拆回好幾塊，而且選擇會被記住
  await page.locator("#lineMode").uncheck();
  await expect(page.locator(".span-item")).toHaveCount(6);
  await page.reload();
  await expect(page.locator("#lineMode")).not.toBeChecked();
});

test("多行預設往下推：下一行保留並往下移，不會被刪", async ({ page }) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "generic.pdf"));
  const nextLine = page.locator(".span-item", { hasText: "激勵雙向對話溝通" });
  await page.locator(".span-item", { hasText: "實施目的" }).click();
  const y1 = await page.inputValue("#eY1");
  await page.fill("#eText", "實施目的：\n實施目的");
  await expect(page.locator("#pushDown")).toBeChecked();
  await expect(page.locator("#overlapNote")).toContainText("往下移");
  expect(await page.inputValue("#eY1")).toBe(y1); // 範圍不延伸
  await page.click("#apply");
  await expect(page.locator(".span-item", { hasText: "實施目的" })).toHaveCount(2);
  await expect(nextLine).toHaveCount(1);
});

test.describe("直接在頁面上編輯", () => {
  const openBasic = async (page: import("@playwright/test").Page) => {
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
    await expect(page.locator(".box").first()).toBeVisible();
  };
  const boxFor = (page: import("@playwright/test").Page, text: string) => page.locator(`.box[title*="${text}"]`);

  test("點頁面上的文字 → 原位置出現編輯框，大小位置對齊；Ctrl+Enter 套用", async ({ page }) => {
    await openBasic(page);
    const box = boxFor(page, "Total");
    const b = (await box.boundingBox())!;
    await box.click();
    const ed = page.locator(".inline-edit");
    await expect(ed).toBeFocused();
    await expect(ed).toHaveValue("Total: 1,200 USD");
    const e = (await ed.boundingBox())!;
    expect(Math.abs(e.x - b.x)).toBeLessThan(3);          // 左緣對齊
    expect(e.y).toBeLessThan(b.y + b.height / 2);          // 編輯框蓋住原文
    expect(e.y + e.height).toBeGreaterThan(b.y + b.height / 2);
    await ed.press("Control+a");
    await ed.pressSequentially("Total: 2,100 USD");
    await ed.press("Control+Enter");
    await expect(page.locator(".inline-edit")).toHaveCount(0);
    await expect(page.locator(".span-item", { hasText: "2,100" })).toHaveCount(1);
  });

  test("點框外 = 套用；Esc = 取消；點另一段文字會先套用目前這段", async ({ page }) => {
    await openBasic(page);
    // Esc 取消
    await boxFor(page, "Total").click();
    await page.locator(".inline-edit").press("End");
    await page.locator(".inline-edit").pressSequentially("!!!");
    await page.locator(".inline-edit").press("Escape");
    await expect(page.locator(".inline-edit")).toHaveCount(0);
    await expect(page.locator(".span-item", { hasText: "Total: 1,200 USD" })).toHaveCount(1);
    // 點框外套用
    await boxFor(page, "Total").click();
    await page.locator(".inline-edit").press("End");
    await page.locator(".inline-edit").pressSequentially(" net");
    await page.locator("#docName").click(); // 編輯框外（編輯中工具標題區會收起，改點上方的檔名）
    await expect(page.locator(".span-item", { hasText: "USD net" })).toHaveCount(1);
    // 編輯中點另一段：先套用再打開新的
    await boxFor(page, "報價單").click();
    await page.locator(".inline-edit").press("Control+a");
    await page.locator(".inline-edit").pressSequentially("報價單 編號 A321");
    await boxFor(page, "USD net").click();
    await expect(page.locator(".span-item", { hasText: "A321" })).toHaveCount(1);
    await expect(page.locator(".inline-edit")).toHaveValue(/USD net/);
  });

  test("文字變長，範圍自動跟著編輯框變寬（不會出現放不下的錯誤）", async ({ page }) => {
    await openBasic(page);
    await boxFor(page, "Total").click();
    const ed = page.locator(".inline-edit");
    await ed.press("End");
    await ed.pressSequentially(" (tax included, paid in full)");
    await ed.press("Control+Enter");
    await expect(page.locator(".span-item", { hasText: "paid in full" })).toHaveCount(1);
  });

  test("編輯框可以伸縮：拖右邊的拉桿變窄，文字自動換行，套用後變成多行", async ({ page }) => {
    await openBasic(page);
    const h0 = (await boxFor(page, "Total").boundingBox())!.height;
    await boxFor(page, "Total").click();
    const ed = page.locator(".inline-edit");
    await ed.press("End");
    await ed.pressSequentially(" tax included");
    const grip = page.locator("#inlineGrip");
    await expect(grip).toBeVisible();
    const e0 = (await ed.boundingBox())!, g = (await grip.boundingBox())!;
    // 拉桿往左拉到大約一半寬
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(e0.x + e0.width * 0.5, g.y + g.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(ed).toHaveClass(/wrapping/);
    await expect(ed).toBeFocused();
    const e1 = (await ed.boundingBox())!;
    expect(e1.width).toBeLessThan(e0.width * 0.7);
    expect(e1.height).toBeGreaterThan(e0.height * 1.5);
    await ed.press("Control+Enter");
    await expect(page.locator(".inline-edit")).toHaveCount(0);
    // 套用後是兩行以上：頁面上這些字佔的高度超過原本一行的兩倍。
    // 不看側邊清單：窄寬度換出來的行每一行都排滿，整段模式會把它們當成一個段落（第十一輪：
    // 以前會被下面 16 pt 那行的寬度當成「沒排滿」而拆開，見 column-edge.ts）
    await expect(page.locator(".span-item", { hasText: "included" })).toHaveCount(1);
    // 套用後文字框會重畫，重畫的瞬間量不到：等到量得到為止
    await expect.poll(() => page.locator(`.box[title*="Total"], .box[title*="included"]`).evaluateAll(els => {
      const rs = els.map(e => e.getBoundingClientRect());
      return rs.length ? Math.max(...rs.map(r => r.bottom)) - Math.min(...rs.map(r => r.top)) : 0;
    })).toBeGreaterThan(h0 * 2);
  });

  test("拖曳移動文字：拖曳中顯示距離與參考線，放開後移到新位置；上一步還原；編輯框把手也能拖", async ({ page }) => {
    await openBasic(page);
    const box = boxFor(page, "Total");
    const b0 = (await box.boundingBox())!;
    await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2);
    await page.mouse.down();
    await page.mouse.move(b0.x + b0.width / 2 + 30, b0.y + b0.height / 2 + 20, { steps: 4 });
    await page.mouse.move(b0.x + b0.width / 2 + 60, b0.y + b0.height / 2 + 45, { steps: 4 });
    await expect(page.locator(".move-ghost")).toBeVisible();
    await expect(page.locator(".measure-label").first()).toContainText("pt");
    await page.mouse.up();
    await expect(page.locator("#status")).toContainText("已移動");
    await expect(page.locator(".inline-edit")).toHaveCount(0);
    const b1 = (await boxFor(page, "Total").boundingBox())!;
    // 會吸附到附近的對齊線，位置大約是拖到的地方
    expect(Math.abs(b1.x - b0.x - 60)).toBeLessThan(12);
    expect(Math.abs(b1.y - b0.y - 45)).toBeLessThan(12);
    await page.click("#undo");
    await expect(async () => {
      const b2 = (await boxFor(page, "Total").boundingBox())!;
      expect(Math.abs(b2.x - b0.x)).toBeLessThan(1.5);
      expect(Math.abs(b2.y - b0.y)).toBeLessThan(1.5);
    }).toPass();
    // 編輯中：用左上角的把手拖（改過的字一起移過去）
    await boxFor(page, "Total").click();
    const ed = page.locator(".inline-edit");
    await ed.press("End");
    await ed.pressSequentially("!");
    const mv = (await page.locator("#inlineMove").boundingBox())!;
    await page.mouse.move(mv.x + mv.width / 2, mv.y + mv.height / 2);
    await page.mouse.down();
    await page.mouse.move(mv.x + mv.width / 2, mv.y + mv.height / 2 + 70, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator("#status")).toContainText("已移動");
    await expect(page.locator('.box[title*="Total"][title*="!"]')).toHaveCount(1);
    const b3 = (await page.locator('.box[title*="Total"][title*="!"]').boundingBox())!;
    expect(Math.abs(b3.y - b0.y - 70)).toBeLessThan(12);
  });

  test("打了原字型沒有的半形標點：提議改用原字型有的全形標點，按了就完全一致", async ({ page }) => {
    await openBasic(page);
    await boxFor(page, "交貨日期").click();
    const ed = page.locator(".inline-edit");
    await ed.press("End");
    await ed.pressSequentially(":");
    const offer = page.locator("#useFullWidth");
    await expect(offer).toBeVisible();
    await expect(offer).toContainText("：");
    await offer.click();
    await expect(ed).toHaveValue(/十二月五日：$/);
    await expect(page.locator("#planNote")).toHaveClass(/ok/);
  });

  test("整段自動重排：點段落整段一起改，在中間加字後面的行跟著重排；下載後文字正確；可切回整行", async ({ page }, info) => {
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", path.join(FIX, "para.pdf"));
    await expect(page.locator("#paraMode")).toBeChecked();
    const box = page.locator('.box[title^="本計畫"]');
    await expect(box).toHaveCount(1);
    const b = (await box.boundingBox())!;
    await box.click({ position: { x: b.width * 0.5, y: 4 } });
    const ed = page.locator(".inline-edit");
    await expect(ed).toBeFocused();
    const original = await ed.inputValue();
    expect(original.startsWith("本計畫")).toBe(true);
    expect(original).not.toContain("\n");
    await expect(page.locator("#status")).toContainText("整段編輯");
    // 編輯框和段落一樣寬、蓋住整段（四行）
    const e = (await ed.boundingBox())!;
    expect(Math.abs(e.width - b.width)).toBeLessThan(8);
    expect(e.height).toBeGreaterThan(b.height * 0.8);
    // 在「提升學生的」後面插入「學習」
    const at = original.indexOf("提升學生的") + 5;
    await ed.evaluate((el, k) => (el as HTMLTextAreaElement).setSelectionRange(k, k), at);
    await ed.pressSequentially("學習");
    await expect(page.locator("#planNote")).toContainText("完全一致");
    await ed.press("Control+Enter");
    await expect(page.locator(".inline-edit")).toHaveCount(0);
    const want = original.slice(0, at) + "學習" + original.slice(at);
    await expect(page.locator(".span-item", { hasText: "本計畫" })).toHaveText(want);
    // 下一段沒有被推動、也沒有被蓋到
    await expect(page.locator(".span-item", { hasText: "第二段" })).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const out = info.outputPath("para.pdf");
    await download.saveAs(out);
    expect(textOf(out).replace(/\s+/g, "")).toContain(want);
    // 切回整行：段落又拆回一行一行
    await page.locator("#paraMode").uncheck();
    await expect(page.locator(".span-item", { hasText: "本計畫" })).not.toHaveText(want);
    expect(await page.locator(".span-item").count()).toBeGreaterThan(12);
  });

  test("一直打字超過頁面右邊界：自動換行，不會跑出頁面", async ({ page }) => {
    await openBasic(page);
    await boxFor(page, "Total").click();
    const ed = page.locator(".inline-edit");
    await ed.press("End");
    await ed.pressSequentially(" and this sentence keeps going on and on so that it would run off the right edge of the page");
    await expect(ed).toHaveClass(/wrapping/);
    const pb = (await page.locator("#pageBox").boundingBox())!, e = (await ed.boundingBox())!;
    expect(e.x + e.width).toBeLessThanOrEqual(pb.x + pb.width);
  });
});

test("密碼保護與掃描檔顯示提示，不當機", async ({ page }) => {  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "encrypted.pdf"));
  await expect(page.locator("#status")).toContainText("密碼");
  await page.setInputFiles("#file", path.join(FIX, "scanned.pdf"));
  await expect(page.locator("#status")).toContainText("掃描檔");
});

test("頁尾連結：隱私權、條款、原始碼都能開啟", async ({ page, request }, info) => {
  await page.goto("/zh-tw/edit-pdf/");
  await page.screenshot({ path: info.outputPath("home.png"), fullPage: true });
  await expect(page.locator(".content details")).toHaveCount(7);
  await page.click("footer >> text=隱私權政策");
  await expect(page.locator("h1")).toHaveText("隱私權政策");
  await page.goto("/zh-tw/edit-pdf/");
  await page.click("footer >> text=使用條款");
  await expect(page.locator("h1")).toHaveText("使用條款");
  const zip = await request.get("/source.zip");
  expect(zip.status()).toBe(200);
  expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");
});

test("20 頁、約 10 MB 的檔案 5 秒內顯示第一頁（驗收第 7 項）", async ({ page }) => {
  const big = path.join(FIX, "big.pdf");
  test.skip(!fs.existsSync(big), "先執行 python tests/make_fixtures.py 產生 big.pdf");
  await page.goto("/zh-tw/edit-pdf/");
  await page.waitForLoadState("networkidle");
  const t0 = Date.now();
  await page.setInputFiles("#file", big);
  await expect(page.locator(".span-item", { hasText: "Report page 1" })).toBeVisible({ timeout: 10_000 });
  const ms = Date.now() - t0;
  console.log(`big.pdf (${(fs.statSync(big).size / 1048576).toFixed(1)} MB) first page in ${ms} ms`);
  expect(ms).toBeLessThan(5000);
});

test("手機寬度沒有水平捲動", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("開檔後在背景預載文件用得到的備援字型；之後打缺字不再重複下載", async ({ page }) => {
  const fontRequests: string[] = [];
  page.on("request", r => { if (/\/fonts\/Noto/.test(r.url())) fontRequests.push(r.url()); });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  // 還沒改任何字，就已經在背景下載繁中備援字型
  await expect.poll(() => fontRequests.filter(u => u.includes("NotoSansTC-Regular")).length, { timeout: 15_000 }).toBe(1);
  await page.locator(".span-item", { hasText: "交貨" }).click();
  await page.fill("#eText", "交貨日期：十二月八日");
  await expect(page.locator("#planNote")).toContainText("思源黑體", { timeout: 30_000 });
  expect(fontRequests.filter(u => u.includes("NotoSansTC-Regular"))).toHaveLength(1);
});

test("省流量模式不預載字型", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true, effectiveType: "4g" } }));
  const fontRequests: string[] = [];
  page.on("request", r => { if (/\/fonts\/Noto/.test(r.url())) fontRequests.push(r.url()); });
  await page.goto("/zh-tw/edit-pdf/");
  await page.setInputFiles("#file", path.join(FIX, "basic.pdf"));
  await expect(page.locator("#editor")).toBeVisible();
  await page.waitForTimeout(3500);
  expect(fontRequests).toHaveLength(0);
});

test.describe("掃描檔改字", () => {
  test("辨識這一頁 → 點一行直接改（英文、中文）→ 舊字擦掉、新字寫上 → 上一步 → 下載", async ({ page }, info) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    const got: string[] = [];
    page.on("request", r => got.push(new URL(r.url()).pathname));
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", path.join(FIX, "scan.pdf"));
    await expect(page.locator("#status")).toContainText("掃描檔");
    await expect(page.locator("#scanBox")).toBeVisible();
    await expect(page.locator("#scanLang")).toHaveValue("chi_tra+eng");
    // 開檔後先顯示頁面，問一次要不要讓圖片裡的字也能改（第一次要下載的大小也講清楚）
    await expect(page.locator("#scanAsk")).toContainText("這份檔案有些字是圖片");
    await expect(page.locator("#scanAsk")).toContainText("30 MB");
    await page.click("#scanAskYes");
    await expect(page.locator("#status")).toContainText("辨識到", { timeout: 180_000 });
    await expect(page.locator("#scanBox")).toBeHidden();
    await expect(page.locator("#scanAsk")).toHaveCount(0);
    expect(await page.locator("#overlay .box").count()).toBeGreaterThanOrEqual(7);
    // 中文、英文用 PaddleOCR 辨識（模型從本站載入），不用 tesseract
    expect(got).toContain("/ocr/paddle/PP-OCRv6_rec_small.onnx.gz");
    expect(got.some(p => p.includes("chi_tra.traineddata"))).toBe(false);

    // 英文：內建 Helvetica，大小照原字
    await page.locator(".span-item", { hasText: "Invoice" }).click();
    await expect(page.locator("#scanStyleWrap")).toBeVisible();
    await expect(page.locator("#rangeBox")).toBeHidden();
    // 沒改的時候：照原圖的字畫，看起來和原本一樣（不講字型名稱這些技術名詞）
    await expect(page.locator("#planNote")).toContainText("和原本的字一樣", { timeout: 30_000 });
    expect(Math.abs(parseFloat(await page.locator("#eSize").inputValue()) - 12)).toBeLessThan(1);
    // 3、6 這一頁哪裡都沒有：只有它們用相近的字型寫
    await page.fill("#eText", "Invoice number 2026-342");
    await expect(page.locator("#planNote")).toContainText("「63」會用相近的字型寫", { timeout: 30_000 });
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1);

    // 中文明體：原稿裡沒有的字用思源宋體寫（下載）
    await page.locator(".span-item", { hasText: "合約" }).click();
    await expect(page.locator("#planNote")).toContainText("和原本的字一樣", { timeout: 60_000 });
    const before = await page.locator("#eText").inputValue();
    await page.fill("#eText", before.replace(/退款/, "換貨"));
    await expect(page.locator("#planNote")).toContainText("「換貨」會用相近的字型寫", { timeout: 60_000 });
    await expect.poll(() => got.some(p => /NotoSerifTC/.test(p)), { timeout: 60_000 }).toBe(true);
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "換貨" })).toHaveCount(1);
    await page.locator("#canvasWrap").screenshot({ path: info.outputPath("scan-edited.png") });

    // 同一行再改一次 → 換掉，不疊上去；上一步回到第一次改的內容
    await page.locator(".span-item", { hasText: "2026-342" }).click();
    await page.fill("#eText", "Invoice number 2026-999");
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "2026-999" })).toHaveCount(1);
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(0);
    await page.click("#undo");
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1);

    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const out = info.outputPath("scan_edited.pdf");
    await download.saveAs(out);
    const text = textOf(out);
    expect(text).toContain("Invoice number 2026-342");
    expect(text.split("2026-342")).toHaveLength(2); // 改過的行只有一份文字（沒有再加進文字層）
    expect(text).not.toContain("2026-999");
    expect(text).toContain("換貨");
    // 沒改的行也搜尋得到（存檔時加了看不見的文字層）
    expect(text).toContain("申請人姓名");
    expect(text).toContain("核准日期");
    expect(errors).toEqual([]);
  });

  test("已經 OCR 過的掃描檔：不必辨識，直接點行改；搜尋到的是新內容", async ({ page }, info) => {
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", path.join(FIX, "scan_ocr.pdf"));
    await expect(page.locator(".span-item", { hasText: "Invoice" })).toHaveCount(1);
    await expect(page.locator("#scanBox")).toBeHidden();
    await page.locator(".span-item", { hasText: "Invoice" }).click();
    await page.fill("#eText", "Invoice number 2026-342");
    await expect(page.locator("#planNote")).toContainText("會用相近的字型寫", { timeout: 30_000 });
    await expect(page.locator("#scanAsk")).toHaveCount(0);
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const out = info.outputPath("scan_ocr_edited.pdf");
    await download.saveAs(out);
    expect(textOf(out)).toContain("2026-342");
    expect(textOf(out)).not.toContain("2024-117");
  });

  test("掃描的一行可以改用電腦上的字型（Chrome、Edge 電腦版）；選過的字型留在選單裡", async ({ page }, info) => {
    // 假裝電腦上裝了思源宋體（測試環境沒有本機字型清單）
    await page.addInitScript(() => {
      (window as unknown as { queryLocalFonts: () => Promise<unknown[]> }).queryLocalFonts = async () => [
        { fullName: "Noto Serif TC", family: "Noto Serif TC", style: "Regular", postscriptName: "NotoSerifTC-Regular", blob: async () => (await fetch("/fonts/NotoSerifTC-Regular.ttf")).blob() },
      ];
    });
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", path.join(FIX, "scan_ocr.pdf"));
    await page.locator(".span-item", { hasText: "Invoice" }).click();
    await page.selectOption("#scanStyle", "local");
    await page.selectOption("#scanLocalFont", "Noto Serif TC");
    await page.click("#scanLocalUse");
    await expect(page.locator("#scanStyle")).toHaveValue("font:Noto Serif TC");
    await expect(page.locator("#planNote")).toContainText("你電腦上的「Noto Serif TC」", { timeout: 30_000 });
    await page.fill("#eText", "Invoice number 2026-342");
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1);
    await expect(page.locator('#scanStyle option[value="font:Noto Serif TC"]')).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const out = info.outputPath("scan_local_font.pdf");
    await download.saveAs(out);
    // 整行用選的字型寫（不混原圖的字形）：新字的字型是思源宋體，不是自動挑的 Helvetica
    const names = new Set<string>();
    mupdf.Document.openDocument(fs.readFileSync(out), "application/pdf").loadPage(0).toStructuredText("").walk({ onChar(c, _o, f) { if ("2026-342".includes(c)) names.add(f.getName()); } });
    expect([...names].join(",")).toMatch(/Noto ?Serif/i);
    expect([...names].join(",")).not.toContain("local:"); // 內部代號不寫進 PDF
    expect(textOf(out)).toContain("Invoice number 2026-342");
  });

  test("有文字也有大張圖片的頁（Canva、表格做成圖片）：文字照常改，圖片裡的字辨識後也能改", async ({ page }, info) => {
    test.setTimeout(240_000);
    // 掃描圖（整頁）上面加一行真的文字
    const doc = mupdf.Document.openDocument(fs.readFileSync(path.join(FIX, "scan.pdf")), "application/pdf") as mupdf.PDFDocument;
    const pg = doc.loadPage(0) as mupdf.PDFPage;
    const h = pg.getBounds()[3];
    const obj = pg.getObject();
    const res = obj.get("Resources");
    if (res.get("Font").isNull()) res.put("Font", doc.newDictionary());
    res.get("Font").put("FHelv", doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin"));
    const contents = doc.newArray();
    contents.push(doc.addStream("q", {}));
    const old = obj.get("Contents");
    if (old.isArray()) for (let k = 0; k < old.length; k++) contents.push(old.get(k)); else contents.push(old);
    contents.push(doc.addStream(`Q BT /FHelv 16 Tf 72 ${h - 50} Td (Quarterly Report) Tj ET`, {}));
    obj.put("Contents", contents);
    const file = info.outputPath("mixed.pdf");
    fs.writeFileSync(file, doc.saveToBuffer("").asUint8Array());

    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", file);
    await expect(page.locator("#scanBox")).toBeVisible();
    await expect(page.locator("#scanRun")).toHaveText("辨識圖片裡的文字");
    await expect(page.locator("#editHint")).toBeVisible();
    // 開檔後問一次；按「先不用」就不再問，點到圖片裡才再問
    await expect(page.locator("#scanAsk")).toBeVisible();
    await page.click("#scanAskNo");
    await expect(page.locator("#scanAsk")).toHaveCount(0);
    await page.click("#tabText");
    await expect(page.locator(".span-item", { hasText: "Quarterly Report" })).toHaveCount(1);
    const pb = (await page.locator("#pageBox").boundingBox())!;
    await page.mouse.click(pb.x + pb.width / 2, pb.y + pb.height * 0.3); // 圖片上、真的文字下方（畫面內）
    await expect(page.locator("#scanAsk")).toBeVisible();
    await page.click("#scanAskYes");
    await expect(page.locator("#status")).toContainText("辨識到", { timeout: 180_000 });
    await expect(page.locator("#scanBox")).toBeHidden();
    // 真的文字只出現一次（辨識結果裡蓋到它的那一行不要）；圖片裡的字變成可以點的行
    await expect(page.locator(".span-item", { hasText: "Quarterly Report" })).toHaveCount(1);
    await expect(page.locator(".span-item", { hasText: "Invoice" })).toHaveCount(1);
    await page.locator(".span-item", { hasText: "Invoice" }).click();
    await expect(page.locator("#scanStyleWrap")).toBeVisible();
    await page.fill("#eText", "Invoice number 2026-342");
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1);
    // 真的文字照常改
    await page.locator(".span-item", { hasText: "Quarterly Report" }).click();
    await expect(page.locator("#scanStyleWrap")).toBeHidden();
    await page.fill("#eText", "Annual Report");
    await page.click("#apply");
    await expect(page.locator(".span-item", { hasText: "Annual Report" })).toHaveCount(1);
    await expect(page.locator(".span-item", { hasText: "2026-342" })).toHaveCount(1);
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const out = info.outputPath("mixed_edited.pdf");
    await download.saveAs(out);
    expect(textOf(out)).toContain("Annual Report");
    expect(textOf(out)).toContain("Invoice number 2026-342");
    expect(textOf(out)).not.toContain("Quarterly");
    expect(textOf(out)).toContain("申請人姓名");

    // 存出來的檔案再打開：圖片裡的字（看不見的文字層）不必再辨識就能點來改，也不會再問
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", out);
    await page.click("#tabText");
    await expect(page.locator(".span-item", { hasText: "申請人姓名" })).toHaveCount(1);
    await expect(page.locator(".span-item", { hasText: "Annual Report" })).toHaveCount(1);
    await expect(page.locator("#scanAsk")).toHaveCount(0);
    await page.locator(".span-item", { hasText: "申請人姓名" }).click();
    await expect(page.locator("#scanStyleWrap")).toBeVisible();
  });
});
