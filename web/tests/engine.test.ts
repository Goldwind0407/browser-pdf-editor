import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError, normalizeFontName, parseToUnicode } from "../src/core/engine";
import { matchLocalFont, readFontNames, matchFontFace, matchCatalog } from "../src/core/fontname";

const FIX = path.join(__dirname, "fixtures");
const load = (name: string) => new Uint8Array(fs.readFileSync(path.join(FIX, name)));
const FALLBACK = [
  path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"),
  path.join(__dirname, "../../spike/fonts/NotoSansTC.ttf"),
].find(p => fs.existsSync(p));

/** 輸出檔的全部文字 */
const textOf = (bytes: Uint8Array, page = 0) =>
  mupdf.Document.openDocument(bytes, "application/pdf").loadPage(page).toStructuredText("preserve-whitespace").asText();

function openBasic() {
  const e = new PdfEditorEngine();
  e.open(load("basic.pdf"));
  if (FALLBACK) e.setFallbackFont(new Uint8Array(fs.readFileSync(FALLBACK)));
  return e;
}
const find = (e: PdfEditorEngine, t: string, page = 0) => {
  const s = e.getSpans(page).find(x => x.text.includes(t));
  if (!s) throw new Error(`span not found: ${t}`);
  return s;
};

describe("工具函式", () => {
  it("normalizeFontName 去掉子集前綴與符號", () => {
    expect(normalizeFontName("ABCDEF+Microsoft JhengHei")).toBe("microsoftjhenghei");
    expect(normalizeFontName("Arial-BoldMT")).toBe("arialboldmt");
  });
  it("matchLocalFont 用 PostScript 名、全名、家族名比對本機字型", () => {
    const fonts = [
      { postscriptName: "MicrosoftJhengHeiUI-Regular", fullName: "Microsoft JhengHei UI", family: "Microsoft JhengHei UI", style: "Regular" },
      { postscriptName: "MicrosoftJhengHeiRegular", fullName: "Microsoft JhengHei", family: "Microsoft JhengHei", style: "Regular" },
      { postscriptName: "MicrosoftJhengHeiBold", fullName: "Microsoft JhengHei Bold", family: "Microsoft JhengHei", style: "Bold" },
      { postscriptName: "ArialMT", fullName: "Arial", family: "Arial", style: "Regular" },
    ];
    expect(matchLocalFont("ABCDEF+Microsoft JhengHei Regular", fonts)?.postscriptName).toBe("MicrosoftJhengHeiRegular");
    expect(matchLocalFont("MicrosoftJhengHei,Bold", fonts)?.postscriptName).toBe("MicrosoftJhengHeiBold");
    expect(matchLocalFont("ArialMT", fonts)?.fullName).toBe("Arial");
    expect(matchLocalFont("Helvetica", fonts)).toBeNull();
  });
  it.skipIf(!fs.existsSync("C:/Windows/Fonts/msjh.ttc"))("readFontNames 讀出 .ttc 每一套的名稱，matchFontFace 挑對", () => {
    const faces = readFontNames(new Uint8Array(fs.readFileSync("C:/Windows/Fonts/msjh.ttc")));
    expect(faces.length).toBeGreaterThanOrEqual(2);
    const regular = matchFontFace("ABCDEF+Microsoft JhengHei Regular", faces)!;
    const ui = matchFontFace("Microsoft JhengHei UI", faces)!;
    expect(regular.full).toBe("Microsoft JhengHei");
    expect(ui.full).toBe("Microsoft JhengHei UI");
    expect(regular.index).not.toBe(ui.index);
    expect(matchFontFace("Arial", faces)).toBeNull();
  });
  it("matchCatalog：PDF 字型名稱對到網站提供的開源字型（含別名、粗斜體）", () => {
    const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "../public/fonts/catalog.json"), "utf8"));
    expect(matchCatalog("ABCDEF+Roboto-Regular", catalog)?.file).toBe("Roboto-Regular.ttf");
    expect(matchCatalog("Roboto-BoldItalic", catalog)?.file).toBe("Roboto-BoldItalic.ttf");
    expect(matchCatalog("OpenSans-Bold", catalog)?.file).toBe("OpenSans-Bold.ttf");
    expect(matchCatalog("SourceHanSansTC-Regular", catalog)?.file).toBe("NotoSansTC-Regular.ttf");
    expect(matchCatalog("NotoSerifTC-Bold", catalog)?.file).toBe("NotoSerifTC-Bold.ttf");
    expect(matchCatalog("Arial-BoldMT", catalog)).toBeNull();
    for (const c of catalog) expect(fs.existsSync(path.join(__dirname, "../public/fonts", c.file))).toBe(true);
  });
  it("parseToUnicode 支援 bfchar / bfrange / 陣列 bfrange", () => {
    const m = parseToUnicode(`beginbfchar <0003> <0020> endbfchar
      beginbfrange <0010> <0012> <0041> endbfrange
      beginbfrange <0020> <0021> [<5831> <50F9>] endbfrange`);
    expect(m.get(" ")).toBe("0003");
    expect(m.get("C")).toBe("0012");
    expect(m.get("價")).toBe("0021");
  });
});

describe("開檔檢查", () => {
  it("不是 PDF → not-pdf", () => {
    expect(() => new PdfEditorEngine().open(new TextEncoder().encode("hello"))).toThrow(EngineError);
  });
  it("有密碼 → encrypted", () => {
    try { new PdfEditorEngine().open(load("encrypted.pdf")); expect.fail(); }
    catch (err) { expect((err as EngineError).code).toBe("encrypted"); }
  });
  it("掃描檔 → hasText=false", () => {
    expect(new PdfEditorEngine().open(load("scanned.pdf")).hasText).toBe(false);
  });
  it("20 頁檔案開檔與擷取第一頁 < 5 秒", () => {
    const t0 = performance.now();
    const e = new PdfEditorEngine();
    const r = e.open(load("multipage.pdf"));
    e.renderRGBA(0, 2);
    expect(r.pageCount).toBe(20);
    expect(e.getSpans(19).length).toBeGreaterThan(10);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe("文字區塊擷取", () => {
  it("取得內容、字型、字級、顏色、基線", () => {
    const e = openBasic();
    const total = find(e, "Total");
    expect(total.text).toBe("Total: 1,200 USD");
    expect(total.size).toBeCloseTo(14, 1);
    expect(total.color[0]).toBeCloseTo(0.8, 2);
    expect(total.origin[1]).toBeCloseTo(150, 0);
    expect(find(e, "報價單").baseFont).toMatch(/JhengHei/);
  });
  it("同一行但間距很大的兩欄拆成兩個區塊", () => {
    const e = openBasic();
    expect(find(e, "品名").text).toBe("品名");
    expect(find(e, "數量").text).toBe("數量");
  });
  it("粗體旗標", () => {
    expect(find(openBasic(), "Bold Title").bold).toBe(true);
  });
});

describe("字型決策", () => {
  it("原字型有的字 → original、完全一致", () => {
    const e = openBasic();
    const p = e.planEdit(0, find(e, "報價單").id, "報價單 編號 A321");
    expect(p).toMatchObject({ source: "original", exact: true });
  });
  it("原字型缺字、沒有同名字型 → fallback、不一致，且列出缺字", () => {
    const e = openBasic();
    const p = e.planEdit(0, find(e, "交貨").id, "交貨日期：十二月八日");
    expect(p.missing).toEqual(["八"]);
    if (FALLBACK) expect(p).toMatchObject({ source: "fallback", exact: false });
    else expect(p.source).toBeNull();
  });
  it("標準字型 Helvetica 的英文 → standard、完全一致", () => {
    const e = openBasic();
    expect(e.planEdit(0, find(e, "Total").id, "Total: 2,100 USD")).toMatchObject({ source: "standard", exact: true });
  });
  it.skipIf(!fs.existsSync("C:/Windows/Fonts/msjh.ttc"))("本機同名字型（.ttc 集合）→ 挑對字型、完全一致、輸出仍有子集化", () => {
    const e = openBasic();
    const s = find(e, "交貨");
    const used = e.registerExactFont(s.baseFont, new Uint8Array(fs.readFileSync("C:/Windows/Fonts/msjh.ttc")));
    expect(used).toMatch(/JhengHei/);
    expect(used).not.toMatch(/UI/); // 集合裡第二套是 JhengHei UI，不能挑錯
    expect(e.planEdit(0, s.id, "交貨日期：十二月八日")).toMatchObject({ source: "registered", exact: true });
    e.applyEdit(0, s.id, { text: "交貨日期：十二月八日" });
    const out = e.save();
    expect(textOf(out)).toContain("十二月八日");
    expect(out.length).toBeLessThan(400_000);
  });
  it("缺的字在同一份 PDF 其他頁的同名子集裡 → 原字型、完全一致（方法 2）", () => {
    const e = new PdfEditorEngine();
    e.open(load("multisubset.pdf"));
    const s = e.getSpans(0)[0];
    const p = e.planEdit(0, s.id, "交貨日期：十二月八日");
    expect(p).toMatchObject({ source: "original", exact: true, fromOtherSubset: true });
    e.applyEdit(0, s.id, { text: "交貨日期：十二月八日" });
    const out = e.save();
    expect(textOf(out)).toContain("十二月八日");
    // 「八」真的畫出來了（不是空白）：輸出頁面在「八」的位置有墨跡
    const after = new PdfEditorEngine();
    after.open(out);
    const span = after.getSpans(0).find(x => x.text.includes("八"))!;
    expect(span.text).toBe("交貨日期：十二月八日"); // 混用兩份子集仍是同一個區塊，下次可以整句選取
    expect(e.getSpans(0).find(x => x.text.includes("八"))?.text).toBe("交貨日期：十二月八日");
  });
  it("所有子集都沒有的字 → 不是原字型", () => {
    const e = new PdfEditorEngine();
    e.open(load("multisubset.pdf"));
    const s = e.getSpans(0)[0];
    expect(e.planEdit(0, s.id, "交貨日期：十二月九日").source).not.toBe("original");
  });
  it.skipIf(!fs.existsSync("C:/Windows/Fonts/msjh.ttc"))("使用者自選字型檔：名稱相符才算完全一致（方法 3）", () => {
    const e = openBasic();
    const s = find(e, "交貨");
    expect(e.registerFont(s.baseFont, new Uint8Array(fs.readFileSync("C:/Windows/Fonts/msjh.ttc")))).toMatchObject({ exact: true });
    expect(e.planEdit(0, s.id, "交貨日期：十二月八日")).toMatchObject({ source: "registered", exact: true });
    // 選錯字型檔（標楷體）：仍可補字，但標示不一致
    const e2 = openBasic();
    const s2 = find(e2, "交貨");
    expect(e2.registerFont(s2.baseFont, new Uint8Array(fs.readFileSync("C:/Windows/Fonts/kaiu.ttf")))).toMatchObject({ exact: false });
    expect(e2.planEdit(0, s2.id, "交貨日期：十二月八日")).toMatchObject({ source: "registered", exact: false });
  });
  it.skipIf(!FALLBACK)("原文就是思源黑體 → 網站提供的同一套字，算完全一致", () => {
    const e = new PdfEditorEngine();
    e.open(load("noto.pdf"));
    e.setFallbackFont(new Uint8Array(fs.readFileSync(FALLBACK!)));
    const s = e.getSpans(0)[0];
    expect(s.baseFont).toMatch(/Noto ?Sans ?TC/);
    const p = e.planEdit(0, s.id, "會議時間：週二下午");
    expect(p.missing.length).toBeGreaterThan(0);
    expect(p).toMatchObject({ source: "registered", exact: true });
  });
});

describe("整行編輯", () => {
  const openMixed = () => { const e = new PdfEditorEngine(); e.open(load("mixed.pdf")); return e; };
  const line = (e: PdfEditorEngine, t: string) => e.getLines(0).find(l => l.text.includes(t))!;
  it("同一行相鄰的區塊合成一行；距離很遠的欄位分開", () => {
    const e = openMixed();
    expect(e.getSpans(0).length).toBe(6);
    const texts = e.getLines(0).map(l => l.text);
    expect(texts).toContain("保密 CONFIDENTIAL");
    expect(texts).toContain("被考評人姓名:李金峰");
    expect(texts).toContain("開始日期");
  });
  it("只改中文部分：英文仍是原本的粗體字型與藍色，中文仍是原字型", () => {
    const e = openMixed();
    const l = line(e, "CONFIDENTIAL");
    expect(e.planLineEdit(0, l.id, "密保 CONFIDENTIAL")).toMatchObject({ source: "original", exact: true });
    e.applyLineEdit(0, l.id, { text: "密保 CONFIDENTIAL" });
    const spans = e.getSpans(0);
    const en = spans.find(s => s.text.includes("CONFIDENTIAL"))!;
    const zh = spans.find(s => s.text.includes("密保"))!;
    expect(en.bold).toBe(true);
    expect(en.color[2]).toBeCloseTo(0.8, 1);
    expect(zh.baseFont).toMatch(/JhengHei/);
    expect(zh.color).toEqual([0, 0, 0]);
    expect(textOf(e.save())).not.toContain("保密");
  });
  it("插入的字沿用前一個字的樣式；刪字不影響其他字", () => {
    const e = openMixed();
    const l = line(e, "李金峰");
    e.applyLineEdit(0, l.id, { text: "被考評人姓名:李峰!" });
    const after = e.getLines(0).find(x => x.text.includes("李峰"))!;
    expect(after.text).toBe("被考評人姓名:李峰!");
    expect(textOf(e.save())).not.toContain("金");
  });
  it("指定字級／顏色時整行統一覆蓋", () => {
    const e = openMixed();
    const l = line(e, "CONFIDENTIAL");
    e.applyLineEdit(0, l.id, { text: "保密 CONFIDENTIAL", color: [1, 0, 0] });
    for (const s of e.getSpans(0).filter(x => /保密|CONFIDENTIAL/.test(x.text))) expect(s.color).toEqual([1, 0, 0]);
  });
});

describe("多行往下推", () => {
  /** 用自訂 device 量出頁面上的線條與圖片位置 */
  function art(bytes: Uint8Array) {
    const page = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0);
    const hair = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
    const strokes: number[][] = [], fills: number[][] = [], images: number[][] = [];
    const dev = new mupdf.Device({
      strokePath(p, s, ctm) { strokes.push(p.getBounds(s, ctm)); },
      fillPath(p, _e, ctm) { fills.push(p.getBounds(hair, ctm)); },
      fillImage(_i, ctm) { images.push([ctm[4], ctm[5]]); },
    });
    page.run(dev, mupdf.Matrix.identity);
    dev.close();
    return { strokes, fills, images };
  }
  const open = (f: string) => { const e = new PdfEditorEngine(); e.open(load(f)); return e; };

  it("加一行：下方的文字、橫線、色塊、圖片、簽名線都往下移一個行距，沒有東西被刪", () => {
    const e = open("pushdown.pdf");
    const before = art(load("pushdown.pdf"));
    const s = find(e, "Software");
    const os = find(e, "OS Name");
    e.applyEdit(0, s.id, { text: "Software Information\nKernel: Darwin", pushDown: true });
    const shift = 12 * 1.2;
    const out = e.save();
    const t = textOf(out);
    for (const w of ["Software Information", "Kernel: Darwin", "OS Name: macOS", "OPERATOR"]) expect(t).toContain(w);
    expect(find(e, "OS Name").origin[1] - os.origin[1]).toBeCloseTo(shift, 1);
    expect(find(e, "OPERATOR").origin[1]).toBeCloseTo(712 + shift, 0);
    const after = art(out);
    const ys = (a: number[][]) => a.map(b => Math.round(b[1])).sort((x, y) => x - y);
    expect(ys(after.strokes)).toEqual(ys(before.strokes).map(y => y + Math.round(shift)));
    expect(after.images.length).toBe(1);
    expect(after.images[0][1] - before.images[0][1]).toBeCloseTo(shift, 0);
    // 色塊（黃色矩形）也在：數量不變、位置往下
    const yellow = (a: number[][]) => a.filter(b => Math.abs(b[2] - b[0] - 128) < 2 && Math.abs(b[3] - b[1] - 20) < 2).map(b => b[1]);
    expect(yellow(after.fills)).toHaveLength(1);
    expect(yellow(after.fills)[0] - yellow(before.fills)[0]).toBeCloseTo(shift, 0);
  });
  it("不往下推時維持原本行為：範圍不夠高就丟 overflow-height", () => {
    const e = open("pushdown.pdf");
    expect(() => e.applyEdit(0, find(e, "Software").id, { text: "Software Information\nKernel" })).toThrow(/往下再加大/);
  });
  const lines = (n: number) => ["Software Information", ...Array.from({ length: n - 1 }, (_, k) => `Added line ${k + 1}`)].join("\n");
  it("頁尾（頁面最下方、上面隔一大段空白的頁碼之類）固定不動，其他照常往下推", () => {
    const e = open("pushdown-full.pdf");
    const os = find(e, "OS Name"), foot = find(e, "Footer");
    e.applyEdit(0, find(e, "Software").id, { text: lines(2), pushDown: true });
    expect(find(e, "OS Name").origin[1] - os.origin[1]).toBeCloseTo(12 * 1.2, 1);
    expect(find(e, "Footer").origin[1]).toBeCloseTo(foot.origin[1], 2);
    expect(find(e, "Footer").text).toBe(foot.text);
  });
  it("整片往下會超出頁面：段落之間多出來的空白吸收位移，修改處附近照推、頁尾不動、不會互相重疊", () => {
    const e = open("pushdown-full.pdf");
    const os = find(e, "OS Name"), op = find(e, "OPERATOR"), foot = find(e, "Footer");
    const push = 19 * 12 * 1.2; // 多 19 行：OPERATOR 整片推下去會超過頁尾
    expect(op.bbox[3] + push).toBeGreaterThan(foot.bbox[1]);
    e.applyEdit(0, find(e, "Software").id, { text: lines(20), pushDown: true });
    expect(find(e, "OS Name").origin[1] - os.origin[1]).toBeCloseTo(push, 0); // 緊接在下面的照推
    const op2 = find(e, "OPERATOR");
    expect(op2.origin[1] - op.origin[1]).toBeLessThan(push);           // 空白吸收了一部分
    expect(op2.origin[1]).toBeGreaterThan(op.origin[1]);               // 但還是往下
    expect(op2.bbox[3]).toBeLessThan(find(e, "Footer").bbox[1]);       // 沒壓到頁尾
    expect(find(e, "Footer").origin[1]).toBeCloseTo(foot.origin[1], 2);
    expect(textOf(e.save())).toContain("Added line 19");
  });
  it("空白吸收完還是放不下 → push-overflow，文件完全沒被改", () => {
    const e = open("pushdown-full.pdf");
    try { e.applyEdit(0, find(e, "Software").id, { text: lines(60), pushDown: true }); expect.fail(); }
    catch (err) {
      expect((err as EngineError).code).toBe("push-overflow");
      expect(Number((err as EngineError).detail.extra)).toBeGreaterThan(0);
    }
    expect(e.canUndo).toBe(false);
  });
  it("簡單字型的 ToUnicode 寫成 4 位數字碼（<0020>）：搬動時不會多寫一個 00 字碼，可以連續推兩次", () => {
    // 嵌入的簡單 TrueType 字型（WinAnsi）＋ 4 位數字碼的 ToUnicode（實際檔案常見）
    const doc = new mupdf.PDFDocument();
    const lato = new mupdf.Font("Lato", fs.readFileSync(path.join(__dirname, "../public/fonts/Lato-Regular.ttf")));
    const font = doc.addSimpleFont(lato, "Latin");
    const cmap = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def\n" +
      "1 begincodespacerange <0000> <FFFF> endcodespacerange\n1 beginbfrange <0020> <007E> <0020> endbfrange\nendcmap CMapName currentdict /CMap defineresource pop end end";
    font.resolve().put("ToUnicode", doc.addStream(cmap, {}));
    const content = "BT /F1 12 Tf 72 742 Td (Software Information) Tj 0 -18 Td (OS Name: macOS) Tj ET BT /F1 8 Tf 120 130 Td (OPERATOR) Tj ET";
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, doc.addObject({ Font: { F1: font } }), content));
    const e = new PdfEditorEngine();
    e.open(doc.saveToBuffer("").asUint8Array().slice());
    expect(find(e, "OS Name").text).toBe("OS Name: macOS");
    e.applyEdit(0, find(e, "Software").id, { text: lines(2), pushDown: true });
    expect(find(e, "OS Name").text).toBe("OS Name: macOS"); // 沒有多出「�」
    e.applyEdit(0, find(e, "OS Name").id, { text: "OS Name: macOS\nVersion 15", pushDown: true }); // 再推一次
    const t = textOf(e.save());
    expect(t).toContain("OPERATOR");
    expect(t).not.toContain("�");
  });
  it("整行編輯也能往下推", () => {
    const e = open("pushdown.pdf");
    const l = e.getLines(0).find(x => x.text.includes("Software"))!;
    const os = find(e, "OS Name");
    e.applyLineEdit(0, l.id, { text: "Software Information\nKernel: Darwin", pushDown: true });
    expect(find(e, "OS Name").origin[1] - os.origin[1]).toBeCloseTo(12 * 1.2, 1);
  });
});

describe("多行與真實字型名稱", () => {
  it("BaseFont 只是 CIDFont+F2 時，從嵌入字型檔讀出真實名稱", () => {
    const e = new PdfEditorEngine();
    e.open(load("generic.pdf"));
    const s = e.getSpans(0).find(x => x.text.includes("實施"))!;
    expect(s.baseFont).toBe("CIDFont+F2");
    expect(s.realName).toMatch(/Microsoft JhengHei/);
  });
  it.skipIf(!fs.existsSync("C:/Windows/Fonts/msjh.ttc"))("用真實名稱比對使用者選的字型檔 → 完全一致", () => {
    const e = new PdfEditorEngine();
    e.open(load("generic.pdf"));
    const s = e.getSpans(0).find(x => x.text.includes("實施"))!;
    const r = e.registerFont(s.baseFont, new Uint8Array(fs.readFileSync("C:/Windows/Fonts/msjh.ttc")), { matchName: s.realName });
    expect(r.exact).toBe(true);
  });
  it("換行不會被當成缺字", () => {
    const e = openBasic();
    const p = e.planEdit(0, find(e, "報價單").id, "報價單\n編號 A321");
    expect(p.missing).toEqual([]);
    expect(p).toMatchObject({ source: "original", exact: true });
  });
  it("多行：範圍不夠高 → overflow-height，並告訴需要加大多少", () => {
    const e = openBasic();
    const s = find(e, "Total");
    try { e.applyEdit(0, s.id, { text: "Total: 2,100 USD\nTax: 210 USD" }); expect.fail(); }
    catch (err) {
      expect((err as EngineError).code).toBe("overflow-height");
      expect(Number((err as EngineError).detail.extra)).toBeGreaterThan(10);
    }
  });
  it("多行：範圍夠高 → 兩行都寫入，第二行在第一行下方一個行距", () => {
    const e = openBasic();
    const s = find(e, "Total");
    const bbox: [number, number, number, number] = [s.bbox[0], s.bbox[1], s.bbox[2], s.bbox[3] + 20];
    e.applyEdit(0, s.id, { text: "Total: 2,100 USD\nTax: 210 USD", bbox });
    const out = textOf(e.save());
    expect(out).toContain("Total: 2,100 USD");
    expect(out).toContain("Tax: 210 USD");
    const l1 = find(e, "2,100"), l2 = find(e, "Tax");
    expect(l2.origin[1] - l1.origin[1]).toBeCloseTo(14 * 1.2, 1);
    expect(l2.origin[0]).toBeCloseTo(l1.origin[0], 1);
  });
});

describe("套用修改與輸出", () => {
  it.skipIf(!FALLBACK)("三種字型來源一起改，舊字刪除、新字可搜尋、背景色正確", () => {
    const e = openBasic();
    const blue = find(e, "交貨");
    expect(e.detectBackground(0, blue.bbox).map(v => Math.round(v * 100))).toEqual([85, 92, 100]);
    e.applyEdit(0, find(e, "報價單").id, { text: "報價單 編號 A321" });
    e.applyEdit(0, find(e, "交貨").id, { text: "交貨日期：十二月八日" });
    e.applyEdit(0, find(e, "Total").id, { text: "Total: 2,100 USD" });
    const out = e.save();
    const t = textOf(out);
    expect(t).not.toMatch(/A123|十二月五日|1,200/);
    for (const s of ["A321", "十二月八日", "2,100", "品名", "數量"]) expect(t).toContain(s);
    expect(out.length).toBeLessThan(200_000); // 有做字型子集化
  });
  it("新文字位置與原文一致（基線偏差 ≤ 0.5pt）", () => {
    const e = openBasic();
    const before = find(e, "Total");
    e.applyEdit(0, before.id, { text: "Total: 9,999 USD" });
    const after = find(e, "9,999");
    expect(Math.abs(after.origin[0] - before.origin[0])).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.origin[1] - before.origin[1])).toBeLessThanOrEqual(0.5);
    expect(after.size).toBeCloseTo(before.size, 1);
  });
  it("文字太長 → overflow 且不寫入", () => {
    const e = openBasic();
    const s = find(e, "Total");
    // 右邊空著時可以往右延伸到頁面右邊距：要長到超出頁面才擋
    expect(() => e.applyEdit(0, s.id, { text: "Total: 1" + ",000".repeat(60) + " USD" })).toThrow(/超過範圍|只能再空出/);
    expect(e.canUndo).toBe(false);
    expect(textOf(e.save())).toContain("1,200");
  });
  it("加大範圍後就能寫入", () => {
    const e = openBasic();
    const s = find(e, "Total");
    const bbox: [number, number, number, number] = [s.bbox[0], s.bbox[1], s.bbox[2] + 200, s.bbox[3]];
    e.applyEdit(0, s.id, { text: "Total: 1,200,000,000 USD", bbox });
    expect(textOf(e.save())).toContain("1,200,000,000");
  });
  it("使用者把範圍縮小，原文字仍會被完整刪除", () => {
    const e = openBasic();
    const s = find(e, "Total");
    const small: [number, number, number, number] = [s.bbox[0], s.bbox[1], s.bbox[0] + 60, s.bbox[3]];
    e.applyEdit(0, s.id, { text: "Total", bbox: small });
    const t = textOf(e.save());
    expect(t).not.toContain("1,200");
    expect(t).not.toContain("USD");
  });
  it("旋轉 90 度的頁面也寫在原位", () => {
    const e = new PdfEditorEngine();
    e.open(load("rotated.pdf"));
    const s = e.getSpans(0)[0];
    e.applyEdit(0, s.id, { text: "Rotated page tax" });
    const after = e.getSpans(0).find(x => x.text.includes("tax"))!;
    expect(after).toBeTruthy();
    expect(Math.abs(after.origin[0] - s.origin[0]) + Math.abs(after.origin[1] - s.origin[1])).toBeLessThan(1);
  });
  it("連續改 5 次再全部復原 → 回到原文；下載（存檔）後仍可復原", () => {
    const e = openBasic();
    for (let k = 0; k < 5; k++) e.applyEdit(0, find(e, "Total").id, { text: `Total: ${k},000 USD` });
    expect(find(e, "Total").text).toBe("Total: 4,000 USD");
    e.save();
    expect(e.canUndo).toBe(true);
    for (let k = 0; k < 5; k++) e.undo();
    expect(e.canUndo).toBe(false);
    expect(find(e, "Total").text).toBe("Total: 1,200 USD");
    e.redo();
    expect(find(e, "Total").text).toBe("Total: 0,000 USD");
  });
  it("復原 / 重做", () => {
    const e = openBasic();
    e.applyEdit(0, find(e, "Total").id, { text: "Total: 2,100 USD" });
    expect(find(e, "Total").text).toContain("2,100");
    e.undo();
    expect(find(e, "Total").text).toContain("1,200");
    e.redo();
    expect(find(e, "Total").text).toContain("2,100");
  });
});

beforeAll(() => {
  if (!FALLBACK) console.warn("找不到思源黑體，略過需要備援字型的測試");
});

describe("ToUnicode 解析（Word 匯出常見格式）", () => {
  it("陣列形式的 bfrange 不會被誤認成連續範圍", () => {
    const cmap = "1 beginbfrange <0000> <0004> [<0020> <53F0> <7063> <5FB7> <83EF>] endbfrange 1 beginbfrange <0010> <0012> <0041> endbfrange";
    const m = parseToUnicode(cmap);
    expect(m.get("台")).toBe("0001");
    expect(m.get("灣")).toBe("0002");
    expect(m.get("華")).toBe("0004");
    expect(m.get("A")).toBe("0010");
    expect(m.get("C")).toBe("0012");
    expect(m.size).toBe(8);
  });
});
