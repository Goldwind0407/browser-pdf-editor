import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, fauxBoldFor } from "../src/core/engine";
import { fontKindOf, weightFromName, weightFromStemV } from "../src/core/fontname";

// tests/make_style.py：四行分別用改名成華康字型名稱的明體、楷書、圓體、黑體
const SRC = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures/style.pdf")));
const FONTS = path.join(__dirname, "../public/fonts");
const font = (f: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, f)));
type Inner = { loadSpans(i: number): { spans: { id: number; text: string; kind?: string; weight?: number; size: number }[] }; sizeMatch(i: number, id: number, f: mupdf.Font): number };

describe("從字型名稱判斷風格與粗細", () => {
  it("風格", () => {
    expect(fontKindOf(["DFHei-Md-HK-BF"])).toBe("sans");
    expect(fontKindOf(["MingLiU"])).toBe("serif");
    expect(fontKindOf(["PMingLiU-ExtB"])).toBe("serif");
    expect(fontKindOf(["SimSun"])).toBe("serif");
    expect(fontKindOf(["DFKai-SB"])).toBe("kai");
    expect(fontKindOf(["BiauKai"])).toBe("kai");
    expect(fontKindOf(["DFYuanStd-W5"])).toBe("rounded");
    expect(fontKindOf(["ARYuanB5-Medium"])).toBe("rounded");
    expect(fontKindOf(["Microsoft JhengHei"])).toBe("sans");
    expect(fontKindOf(["微軟正黑體"])).toBe("sans");
    expect(fontKindOf(["TimesNewRomanPSMT"])).toBe("serif");
    expect(fontKindOf(["CIDFont+F2"])).toBeNull();
    expect(fontKindOf(["CIDFont+F2"], true)).toBe("serif"); // 只有 Serif 旗標
    expect(fontKindOf([undefined, "ABCDEF+DFMingStd-W3"])).toBe("serif");
  });
  it("粗細", () => {
    expect(weightFromName("DFHei-Md-HK-BF")).toBe(500);
    expect(weightFromName("DFMingStd-W3")).toBe(300);
    expect(weightFromName("DFHeiStd-W7")).toBe(700);
    expect(weightFromName("ARYuanB5-Medium")).toBe(500);
    expect(weightFromName("Microsoft JhengHei Bold")).toBe(700);
    expect(weightFromName("NotoSansTC-Light")).toBe(300);
    expect(weightFromName("華康中黑體")).toBe(500);
    expect(weightFromName("新細明體")).toBeNull(); // 「細明」是一般粗細，不是細體
    expect(weightFromName("DFKai-SB")).toBeNull();
    expect(weightFromName("ArialMT")).toBeNull();
    expect(weightFromStemV(80)).toBe(400);
    expect(weightFromStemV(140)).toBe(700);
  });
});

describe("原字型不能用時，依風格與粗細挑替代字型", () => {
  function engine(all = true) {
    const e = new PdfEditorEngine();
    e.open(SRC);
    e.addFallbackFont("Noto Sans TC", font("NotoSansTC-Regular.ttf"), [], { kind: "sans", weight: 400 });
    if (all) {
      e.addFallbackFont("Noto Sans TC Light", font("NotoSansTC-Light.ttf"), [], { kind: "sans", weight: 300 });
      e.addFallbackFont("Noto Serif TC Medium", font("NotoSerifTC-Medium.ttf"), [], { kind: "serif", weight: 500 });
      e.addFallbackFont("Noto Serif TC", font("NotoSerifTC-Regular.ttf"), [], { kind: "serif", weight: 400 });
      e.addFallbackFont("TW-Kai", font("TWKai-Regular.ttf"), [], { kind: "kai", weight: 400 });
      e.addFallbackFont("jf open huninn", font("JfOpenHuninn-Regular.ttf"), [], { kind: "rounded", weight: 400 });
    }
    return e;
  }
  it("讀出每一行原字型的風格與粗細", () => {
    const spans = (engine() as unknown as Inner).loadSpans(0).spans;
    const of = (t: string) => spans.find(s => s.text.startsWith(t))!;
    expect(of("明體")).toMatchObject({ kind: "serif", weight: 500 });
    expect(of("楷書")).toMatchObject({ kind: "kai" });
    expect(of("圓體")).toMatchObject({ kind: "rounded", weight: 500 });
    expect(of("黑體")).toMatchObject({ kind: "sans", weight: 300 });
  });
  it("打原字型沒有的字：明體→思源宋體 Medium、楷書→全字庫正楷體、圓體→粉圓、黑體 W3→思源黑體 Light", () => {
    const e = engine();
    const lines = e.getLines(0);
    const pick = (t: string) => { const l = lines.find(x => x.text.startsWith(t))!; return e.planLineEdit(0, l.id, l.text.replace("文字", "文件")); };
    expect(pick("明體")).toMatchObject({ source: "fallback", fallbackName: "Noto Serif TC Medium", missing: ["件"] });
    expect(pick("楷書").fallbackName).toBe("TW-Kai");
    expect(pick("圓體").fallbackName).toBe("jf open huninn");
    expect(pick("黑體").fallbackName).toBe("Noto Sans TC Light");
  });
  it("只有黑體可用時仍然寫得出來；字級依實際字高微調（0.9–1.1 倍），寫進檔案的字級跟著變", () => {
    const e = engine(false);
    const inner = e as unknown as Inner;
    const s = inner.loadSpans(0).spans.find(x => x.text.startsWith("楷書"))!;
    const k = inner.sizeMatch(0, s.id, new mupdf.Font("Noto Sans TC", font("NotoSansTC-Regular.ttf")));
    expect(k).toBeGreaterThanOrEqual(0.9);
    expect(k).toBeLessThanOrEqual(1.1);
    const plan = e.planEdit(0, s.id, "楷書測試文件");
    expect(plan.fallbackName).toBe("Noto Sans TC");
    const bb = (s as unknown as { bbox: [number, number, number, number] }).bbox;
    e.applyEdit(0, s.id, { text: "楷書測試文件", bbox: [bb[0], bb[1], bb[2] + 40, bb[3]] });
    let newSize = 0;
    mupdf.Document.openDocument(e.save(), "application/pdf").loadPage(0).toStructuredText("").walk({
      onChar(c, _o, _f, size) { if (c === "件") newSize = size; },
    });
    expect(newSize).toBeCloseTo(s.size * k, 1);
  });

  it("粗楷（W7）、粗圓（W9）：替代字型只有一種粗細，用描邊仿粗體補粗細；一般粗細不加", () => {
    expect(fauxBoldFor(500, 400)).toBe(0);
    expect(fauxBoldFor(700, 400)).toBeCloseTo(0.03, 3);
    expect(fauxBoldFor(900, 400)).toBeCloseTo(0.045, 3);
    const e = engine();
    const lines = e.getLines(0);
    const plan = (t: string) => { const l = lines.find(x => x.text.startsWith(t))!; return e.planLineEdit(0, l.id, l.text.replace("文字", "文件")); };
    expect(plan("粗楷")).toMatchObject({ fallbackName: "TW-Kai", fauxBold: true });
    expect(plan("粗圓")).toMatchObject({ fallbackName: "jf open huninn", fauxBold: true });
    expect(plan("楷書").fauxBold).toBeUndefined();
    expect(plan("圓體").fauxBold).toBeUndefined(); // W5 對一般粗細差不多
    // 寫進檔案：填色＋描邊（2 Tr），寫完換回 0 Tr
    const l = lines.find(x => x.text.startsWith("粗楷"))!;
    e.applyLineEdit(0, l.id, { text: l.text.replace("文字", "文件"), bbox: [l.bbox[0], l.bbox[1], l.bbox[2] + 40, l.bbox[3]] });
    const doc = mupdf.Document.openDocument(e.save(), "application/pdf") as mupdf.PDFDocument;
    let ops = "";
    const c = (doc.loadPage(0) as mupdf.PDFPage).getObject().get("Contents");
    if (c.isArray()) c.forEach(v => { ops += v.readStream().asString(); }); else ops = c.readStream().asString();
    expect(ops).toMatch(/RG [\d.]+ w 2 Tr \/\w+ [\d.]+ Tf .* 0 Tr/);
    expect(doc.loadPage(0).toStructuredText("").asText()).toContain("粗楷測試文件");
  });
});
