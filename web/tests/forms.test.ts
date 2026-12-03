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
    expect(d.loadPage(0).toStructuredText().asText()).toContain("王小明");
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
    expect(d.loadPage(0).getWidgets().length).toBe(0);
    expect(listFields(out)).toEqual([]);
    const text = d.loadPage(0).toStructuredText().asText();
    expect(text).toContain("Alice");
    expect(text).toContain("Application form");
  });

  it("沒有表單的 PDF：沒有欄位", () => {
    expect(listFields(new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", "basic.pdf"))))).toEqual([]);
  });
});
