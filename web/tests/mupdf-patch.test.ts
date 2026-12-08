// MuPDF.js 的小修正（src/core/mupdf-patch.ts）：Null 的鏈式讀取、文件關閉時一併釋放頁面、記憶體不足的判斷
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { isOutOfMemory, noCopy } from "../src/core/mupdf-patch";
import { PdfEditorEngine, EngineError } from "../src/core/engine";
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

  it("開檔不複製 JS 陣列：整份 ArrayBuffer 直接交出；只是一段的照舊複製，內容都正確", () => {
    const pdf = load("multipage.pdf");
    const whole = new Uint8Array(pdf); // 自己擁有整個 ArrayBuffer
    expect(noCopy(whole)).toBe(whole.buffer);
    // 前後夾著別的資料：只能用這一段
    const padded = new Uint8Array(pdf.length + 200);
    padded.fill(0x41);
    padded.set(pdf, 100);
    const part = padded.subarray(100, 100 + pdf.length);
    expect(noCopy(part)).toBe(part);
    for (const src of [whole, part]) {
      const doc = mupdf.Document.openDocument(src, "application/pdf");
      expect(doc.countPages()).toBe(20);
      doc.destroy();
    }
    expect(whole[0]).toBe(0x25); // 呼叫端的陣列沒有被動到
  });

  it("編輯器：原始檔留在 WASM 裡；開壞檔失敗不影響目前的文件，換檔、存檔後復原都正常", () => {
    const e = new PdfEditorEngine();
    const pdf = load("basic.pdf");
    const padded = new Uint8Array(pdf.length + 64);
    padded.set(pdf, 32);
    e.open(padded.subarray(32, 32 + pdf.length));
    const span = () => e.getSpans(0).find(s => s.text.includes("Total"))!;
    e.applyEdit(0, span().id, { text: "Total: 9,999 USD" });
    expect(() => e.open(new TextEncoder().encode("not a pdf at all"))).toThrow(EngineError);
    expect(span().text).toBe("Total: 9,999 USD");
    e.save();
    e.undo(); // 存檔後復原 = 從 WASM 裡的原始檔重開
    expect(span().text).toBe("Total: 1,200 USD");
    e.open(load("multipage.pdf")); // 換檔：上一份原始檔釋放
    expect(e.getSpans(1).length).toBeGreaterThan(0);
  });

  const BIG = path.join(FIX, "big200.pdf");
  it.skipIf(!process.env.BIG || !fs.existsSync(BIG))("200 MB 的檔案反覆開檔畫縮圖 20 次，記憶體不會一路累積", () => {
    const bytes = load("big200.pdf");
    for (let k = 0; k < 20; k++) expect(ops.thumbnails(bytes, 120, [k * 40]).length).toBe(1);
  }, 600_000);
});
