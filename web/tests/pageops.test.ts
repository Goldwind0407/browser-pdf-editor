import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";

const SRC = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures/multipage.pdf"))); // 20 頁，每頁 "Page N heading"
const headings = (b: Uint8Array) => {
  const d = mupdf.Document.openDocument(b, "application/pdf");
  return Array.from({ length: d.countPages() }, (_, i) => (/Page \d+ \w+/.exec(d.loadPage(i).toStructuredText("").asText()) ?? [""])[0]);
};
const rot = (b: Uint8Array, i: number) => {
  const r = (mupdf.Document.openDocument(b, "application/pdf") as mupdf.PDFDocument).loadPage(i) as mupdf.PDFPage;
  const v = r.getObject().getInheritable("Rotate");
  return v.isNumber() ? v.asNumber() : 0;
};

describe("編輯器裡的頁面管理", () => {
  it("旋轉、刪除、插入空白頁、搬移；上一步逐一還原、下一步再做", () => {
    const e = new PdfEditorEngine();
    e.open(SRC);
    e.pageOp({ type: "rotate", page: 0, deg: 90 });
    e.pageOp({ type: "delete", page: 1 }); // 刪掉第 2 頁
    e.pageOp({ type: "insert", at: 1 }); // 第 1 頁後面插空白頁
    e.pageOp({ type: "move", from: 19, to: 0 }); // 最後一頁（第 20 頁）搬到最前面
    expect(e.pageCount).toBe(20);
    let out = e.save();
    const hs = headings(out);
    expect(hs[0]).toBe("Page 20 heading");
    expect(hs[1]).toBe("Page 1 heading");
    expect(hs[2]).toBe(""); // 空白頁
    expect(hs[3]).toBe("Page 3 heading");
    expect(hs).not.toContain("Page 2 heading");
    expect(rot(out, 1)).toBe(90);
    e.undo(); e.undo(); // 取消搬移、插入
    out = e.save();
    expect(headings(out).slice(0, 2)).toEqual(["Page 1 heading", "Page 3 heading"]);
    expect(e.pageCount).toBe(19);
    e.redo();
    expect(e.pageCount).toBe(20);
  });

  it("改字、加物件之後再搬頁：改過的字跟著頁面走；物件清單換算成新的頁碼", () => {
    const e = new PdfEditorEngine();
    e.open(SRC);
    const line = e.getLines(4).find(l => l.text.includes("Page 5 heading"))!;
    e.applyLineEdit(4, line.id, { text: "Page 5 changed" });
    const oid = e.addObject(4, { kind: "rect", rect: [100, 100, 200, 140], color: [1, 0, 0] });
    e.pageOp({ type: "move", from: 4, to: 0 });
    e.pageOp({ type: "delete", page: 1 });
    const hs = headings(e.save());
    expect(hs[0]).toBe("Page 5 changed");
    expect(e.listObjects(0).map(o => o.oid)).toEqual([oid]);
    expect(e.listObjects(4)).toEqual([]);
    // 物件仍可移動，之後上一步也能還原
    e.moveObject(oid, [300, 300, 400, 340]);
    expect(e.listObjects(0)[0].rect).toEqual([300, 300, 400, 340]);
    e.undo();
    expect(e.listObjects(0)[0].rect).toEqual([100, 100, 200, 140]);
  });

  it("只剩一頁時不能刪", () => {
    const doc = new mupdf.PDFDocument();
    doc.insertPage(-1, doc.addPage([0, 0, 200, 200], 0, doc.newDictionary(), ""));
    const e = new PdfEditorEngine();
    e.open(doc.saveToBuffer("").asUint8Array().slice());
    expect(() => e.pageOp({ type: "delete", page: 0 })).toThrow();
  });
});
