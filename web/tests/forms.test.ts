import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { listFields, fill } from "../src/core/forms";

const FORM = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "form.pdf")));
const open = (b: Uint8Array) => mupdf.Document.openDocument(b, "application/pdf").asPDF()!;
const values = (b: Uint8Array) => Object.fromEntries(listFields(b).map(f => [f.id, f.type === "checkbox" || f.type === "radio" ? f.checked : f.value]));

describe("表單", () => {
  it("列出欄位：類型、值、選項、唯讀、位置", () => {
    const f = listFields(FORM);
    expect(f.map(x => `${x.page}:${x.name}:${x.type}`)).toEqual([
      "0:name:text", "0:address:text", "0:agree:checkbox", "0:plan:radio", "0:plan:radio", "0:country:choice", "0:id:text", "1:notes:text",
    ]);
    expect(f[1].multiline).toBe(true);
    expect(f[5].options).toEqual(["Taiwan", "Japan", "United States"]);
    expect(f[5].value).toBe("Taiwan");
    expect(f[6].readOnly).toBe(true);
    expect(f[0].rect.map(Math.round)).toEqual([160, 115, 420, 137]);
  });

  it("填入文字（含中文）、勾選、單選、下拉選單", () => {
    const out = fill(FORM, { values: { "0:0": "王小明 Wang", "0:1": "台北市\n信義路 1 號", "0:2": true, "0:4": true, "0:5": "Japan", "1:0": "第二頁" } });
    const v = values(out);
    expect(v["0:0"]).toBe("王小明 Wang");
    expect(v["0:1"]).toBe("台北市\n信義路 1 號");
    expect(v["0:2"]).toBe(true);
    expect([v["0:3"], v["0:4"]]).toEqual([false, true]);
    expect(v["0:5"]).toBe("Japan");
    expect(v["1:0"]).toBe("第二頁");
    // 外觀也更新了：畫出來的頁面看得到文字
    const d = open(out); d.bake(false, true);
    expect(d.loadPage(0).toStructuredText("").asText()).toContain("王小明");
  });

  it("取消勾選；唯讀欄位不會被改", () => {
    const checked = fill(FORM, { values: { "0:2": true } });
    const un = fill(checked, { values: { "0:2": false, "0:6": "HACK" } });
    const v = values(un);
    expect(v["0:2"]).toBe(false);
    expect(v["0:6"]).toBe("A-001");
  });

  it("平面化：欄位變成頁面內容，不能再修改；其他內容保留", () => {
    const out = fill(FORM, { values: { "0:0": "Alice" }, flatten: true });
    const d = open(out);
    expect((d.loadPage(0) as mupdf.PDFPage).getWidgets().length).toBe(0);
    expect(listFields(out)).toEqual([]);
    const text = d.loadPage(0).toStructuredText("").asText();
    expect(text).toContain("Alice");
    expect(text).toContain("Application form");
  });

  it("沒有表單的 PDF：沒有欄位", () => {
    expect(listFields(new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "basic.pdf"))))).toEqual([]);
  });
});

describe("中文填入表單：外觀用嵌入的字型（其他閱讀器才看得到）", () => {
  const TC = new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf")));
  const nameField = () => listFields(FORM).find(f => f.type === "text")!;
  const appearanceFonts = (b: Uint8Array) => {
    const doc = open(b);
    const page = doc.loadPage(0) as mupdf.PDFPage;
    const w = page.getWidgets().find(x => x.getFieldType() === "text")!;
    const out: { name: string; embedded: boolean }[] = [];
    w.getObject().get("AP").get("N").get("Resources").get("Font").forEach((v) => {
      const f = v.resolve();
      const d = (f.get("Subtype").asName() === "Type0" ? f.get("DescendantFonts").get(0) : f).get("FontDescriptor");
      out.push({ name: f.get("BaseFont").asName(), embedded: !d.isNull() && (!d.get("FontFile2").isNull() || !d.get("FontFile3").isNull() || !d.get("FontFile").isNull()) });
    });
    return out;
  };
  it("沒給字型：維持 MuPDF 原本的做法（沒嵌入的 Mincho）", () => {
    const out = fill(FORM, { values: { [nameField().id]: "王小明" } });
    expect(appearanceFonts(out).some(f => f.name === "Mincho" && !f.embedded)).toBe(true);
  });
  it("給了思源黑體：換成嵌入（子集）的字型，文字照樣抽得出來，檔案不會大好幾 MB", () => {
    const out = fill(FORM, { values: { [nameField().id]: "王小明 Ünï" }, fonts: [TC] });
    const fonts = appearanceFonts(out);
    expect(fonts.some(f => f.name === "Mincho")).toBe(false);
    expect(fonts.every(f => f.embedded || f.name === "Helvetica")).toBe(true);
    expect(out.length).toBeLessThan(FORM.length + 200_000);
    expect(values(out)[nameField().id]).toBe("王小明 Ünï");
    // 平面化後頁面文字抽得出來
    const flat = fill(FORM, { values: { [nameField().id]: "王小明" }, fonts: [TC], flatten: true });
    const text = (open(flat).loadPage(0) as mupdf.PDFPage).toStructuredText("").asText();
    expect(text).toContain("王小明");
  });
  it("「行」抽出來是一般的字，不是相容表意字 U+FA08", () => {
    const flat = fill(FORM, { values: { [nameField().id]: "銀行" }, fonts: [TC], flatten: true });
    const text = (open(flat).loadPage(0) as mupdf.PDFPage).toStructuredText("").asText();
    expect(text).toContain("銀行");
    expect(text).not.toContain("\uFA08");
  });
});
