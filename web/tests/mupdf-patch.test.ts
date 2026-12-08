// MuPDF.js 的小修正（src/core/mupdf-patch.ts）：Null 的鏈式讀取、文件關閉時一併釋放頁面、記憶體不足的判斷
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { isOutOfMemory } from "../src/core/mupdf-patch";
import * as ops from "../src/core/ops";

const FIX = path.join(__dirname, "fixtures");
const load = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));

describe("MuPDF.js 修正", () => {
  it("Null 再 get／resolve 還是 Null，不會丟 TypeError", () => {
    const doc = mupdf.Document.openDocument(load("basic.pdf"), "application/pdf").asPDF()!;
    const missing = doc.getTrailer().get("NoSuchKey");
    expect(missing.isNull()).toBe(true);
    expect(missing.get("A").get("B").isNull()).toBe(true);
    expect(missing.resolve().getInheritable("Resources").isNull()).toBe(true);
    doc.destroy();
  });

  it("文件 destroy() 時，載入過的頁面一起釋放（頁面會持有整份檔案）", () => {
    const doc = mupdf.Document.openDocument(load("multipage.pdf"), "application/pdf");
    const pages = [doc.loadPage(0), doc.loadPage(1), doc.loadPage(0)];
    pages[1].destroy(); // 自己先釋放的也沒關係
    doc.destroy();
    for (const p of pages) expect(p.pointer).toBe(0);
  });

  it("記憶體不足的錯誤認得出來（不會被當成「不是 PDF」）", () => {
    expect(isOutOfMemory(new Error("malloc (203535339 bytes) failed"))).toBe(true);
    expect(isOutOfMemory(new Error("Cannot enlarge memory arrays"))).toBe(true);
    expect(isOutOfMemory(new Error("no objects found"))).toBe(false);
  });

  const BIG = path.join(FIX, "big200.pdf");
  it.skipIf(!process.env.BIG || !fs.existsSync(BIG))("200 MB 的檔案反覆開檔畫縮圖 20 次，記憶體不會一路累積", () => {
    const bytes = load("big200.pdf");
    for (let k = 0; k < 20; k++) expect(ops.thumbnails(bytes, 120, [k * 40]).length).toBe(1);
  }, 600_000);
});
