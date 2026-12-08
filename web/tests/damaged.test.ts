/**
 * 故意損壞的 PDF：截斷、亂碼、零位元組、改副檔名的圖片、交互參照表壞掉、頁面樹繞圈、壓縮串流壞掉、
 * MediaBox 離譜、隨機改壞位元組…。每一種檔案、每一個功能都只能是「成功」或「有代碼的錯誤」（畫面據此顯示說明），
 * 不能是 TypeError 之類的程式錯誤，也不能卡住。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";
import * as ops from "../src/core/ops";
import { compress } from "../src/core/process";
import { repair } from "../src/core/docinfo";

const FIX = path.join(__dirname, "fixtures");
const load = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));
const latin1 = (u: Uint8Array) => Buffer.from(u).toString("latin1");
const bytes = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));
/** 固定種子的亂數（每次產生一樣的壞檔） */
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

function damaged(): [string, Uint8Array][] {
  const good = load("basic.pdf"), multi = load("multipage.pdf");
  const s = latin1(good);
  const list: [string, Uint8Array][] = [
    ["零位元組", new Uint8Array(0)],
    ["亂碼", (() => { const r = rng(1); return Uint8Array.from({ length: 4096 }, () => (r() * 256) | 0); })()],
    ["改副檔名的 PNG", Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])],
    ["HTML", bytes("<!doctype html><html><body>not a pdf</body></html>")],
    ["只有檔頭", bytes("%PDF-1.7\n")],
    ["截斷 10%", good.slice(0, good.length * 0.1)],
    ["截斷 50%", good.slice(0, good.length * 0.5)],
    ["截斷 90%", good.slice(0, good.length * 0.9)],
    ["多頁截斷 60%", multi.slice(0, multi.length * 0.6)],
    ["startxref 指錯", bytes(s.replace(/startxref\s+\d+/, "startxref\n999999"))],
    ["沒有交互參照表與 trailer", bytes(s.slice(0, s.lastIndexOf("xref")))],
    ["中間一段變成 0", (() => { const u = good.slice(); u.fill(0, u.length * 0.3, u.length * 0.5); return u; })()],
    ["壓縮串流壞掉", (() => { const u = good.slice(); const i = s.indexOf("stream"); for (let k = i + 20; k < i + 60; k++) u[k] ^= 0x5a; return u; })()],
    ["頁面樹繞圈", bytes(s.replace(/\/Kids\s*\[([^\]]*)\]/, (_m, k) => `/Kids [${k} 2 0 R]`))],
    ["沒有頁面樹", bytes(s.replace(/\/Type\s*\/Pages/, "/Type /Junk"))],
    ["MediaBox 是 0", bytes(s.replace(/\/MediaBox\s*\[[^\]]*\]/, "/MediaBox [0 0 0 0]"))],
    ["MediaBox 大到離譜", bytes(s.replace(/\/MediaBox\s*\[[^\]]*\]/, "/MediaBox [0 0 99999999 99999999]"))],
  ];
  for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed * 7919), u = good.slice();
    for (let k = 0; k < 40; k++) u[(r() * u.length) | 0] = (r() * 256) | 0;
    list.push([`隨機改壞 40 個位元組 #${seed}`, u]);
  }
  return list;
}

const KNOWN = /^(not-pdf|encrypted|no-pages)$/;
/** 成功回傳 "ok"；失敗必須是有代碼的錯誤 */
function outcome(fn: () => unknown): string {
  try { fn(); return "ok"; }
  catch (e) {
    const code = (e as { code?: string }).code;
    if (!code || !KNOWN.test(code)) throw new Error(`沒有代碼的錯誤：${(e as Error)?.name}: ${(e as Error)?.message}`);
    return code;
  }
}

describe("故意損壞的 PDF", () => {
  for (const [name, file] of damaged()) {
    it(name, () => {
      const t0 = Date.now();
      // 編輯器：開得起來就要能看、能讀文字、能改、能存，存出來的檔案能再開
      const eng = new PdfEditorEngine();
      let pages = 0;
      const opened = outcome(() => { pages = eng.open(file.slice()).pageCount; });
      if (opened === "ok") {
        for (let i = 0; i < pages; i++) {
          const img = eng.renderRGBA(i, 1.5);
          expect(img.width * img.height).toBeLessThanOrEqual(16_000_000);
          eng.getLines(i);
        }
        eng.addObject(0, { kind: "rect", rect: [20, 20, 60, 40], color: [1, 0, 0] });
        const out = eng.save();
        expect(mupdf.Document.openDocument(out, "application/pdf").countPages()).toBe(pages);
      }
      // 其他工具：同一份檔案的判斷要一致（編輯器開不了，工具也開不了，反之亦然）
      const tools = [
        outcome(() => ops.info(file.slice())),
        outcome(() => ops.thumbnails(file.slice(), 120)),
        outcome(() => ops.organize(file.slice(), [0])),
        outcome(() => compress(file.slice(), "medium")),
        outcome(() => repair(file.slice())),
      ];
      for (const r of tools) expect(r === "ok").toBe(opened === "ok");
      expect(Date.now() - t0).toBeLessThan(10_000);
    });
  }

  it("完全不是 PDF 的檔案：清楚說不是 PDF", () => {
    const err = (b: Uint8Array) => outcome(() => new PdfEditorEngine().open(b));
    expect(err(new Uint8Array(0))).toBe("not-pdf");
    expect(err(bytes("<!doctype html>"))).toBe("not-pdf");
    expect(err(load("basic.pdf").slice(0, 200))).toMatch(/not-pdf|no-pages/);
  });
});
