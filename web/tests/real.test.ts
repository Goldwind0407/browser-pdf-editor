/**
 * 用真實 PDF 實測（預設略過）。用法：
 *   REAL_PDFS="a.pdf;b.pdf" REAL_OUT=輸出資料夾 npx vitest run tests/real.test.ts
 * 只讀取原檔，所有輸出寫到 REAL_OUT；結果只記統計數字，不記文件內容。
 */
import { it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as mupdf from "mupdf";
import { PdfEditorEngine } from "../src/core/engine";
import * as ops from "../src/core/ops";
import * as proc from "../src/core/process";
import { pdfToDocx } from "../src/core/to-word";

const FILES = (process.env.REAL_PDFS ?? "").split(";").filter(Boolean);
const OUT = process.env.REAL_OUT ?? path.join(os.tmpdir(), "real-pdf-test");
const FONTS = path.join(__dirname, "../public/fonts");
const PY = path.join(__dirname, "../.venv-docx/Scripts/python.exe");

const ms = (t0: number) => Math.round(performance.now() - t0);
const textOf = (b: Uint8Array, p = 0) => mupdf.Document.openDocument(b, "application/pdf").loadPage(p).toStructuredText("").asText();

/** 在同一個區塊（同一字型）裡對調兩個不同的字：不出現新字、也不跨字型 → 原字型一定寫得出來 */
function swapChars(l: { chars: { ch: string; span: number }[] }): string | null {
  const chars = l.chars.map(c => c.ch);
  for (let i = 0; i < chars.length; i++) for (let j = chars.length - 1; j > i; j--) {
    if (l.chars[i].span === l.chars[j].span && chars[i] !== chars[j] && /\S/.test(chars[i]) && /\S/.test(chars[j])) {
      [chars[i], chars[j]] = [chars[j], chars[i]]; return chars.join("");
    }
  }
  return null;
}
function sideBySide(before: Uint8Array, after: Uint8Array, page: number, bbox: number[], file: string) {
  const crop = (b: Uint8Array) => {
    const pg = mupdf.Document.openDocument(b, "application/pdf").loadPage(page);
    const pix = pg.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false);
    return pix;
  };
  const a = crop(before), c = crop(after);
  const pad = 30, x0 = Math.max(0, Math.floor((bbox[0] - pad) * 2)), y0 = Math.max(0, Math.floor((bbox[1] - pad) * 2));
  const x1 = Math.min(a.getWidth(), Math.ceil((bbox[2] + 200) * 2)), y1 = Math.min(a.getHeight(), Math.ceil((bbox[3] + pad) * 2));
  const w = x1 - x0, h = y1 - y0;
  const out = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h * 2 + 10], false);
  out.clear(200);
  const op = out.getPixels(), ap = a.getPixels(), cp = c.getPixels(), aw = a.getWidth();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
    op[(y * w + x) * 3 + k] = ap[((y + y0) * aw + x + x0) * 3 + k];
    op[((y + h + 10) * w + x) * 3 + k] = cp[((y + y0) * aw + x + x0) * 3 + k];
  }
  fs.writeFileSync(file, out.asPNG());
  a.destroy(); c.destroy(); out.destroy();
}

it.skipIf(!FILES.length)("真實 PDF 實測", () => {
  fs.mkdirSync(OUT, { recursive: true });
  const report: Record<string, unknown>[] = [];
  FILES.forEach((file, fi) => {
    const tag = `f${fi + 1}`;
    const bytes = new Uint8Array(fs.readFileSync(file));
    const r: Record<string, unknown> = { file: path.basename(file), mb: +(bytes.length / 1048576).toFixed(2) };
    report.push(r);
    // ---------- 編輯器 ----------
    const e = new PdfEditorEngine();
    let t0 = performance.now();
    const info = e.open(bytes);
    r.open = { ms: ms(t0), pages: info.pageCount, hasText: info.hasText };
    for (const f of ["NotoSansTC", "NotoSansSC", "NotoSans", "NotoSansJP", "NotoSansKR"]) {
      const p = path.join(FONTS, `${f}-Regular.ttf`);
      if (fs.existsSync(p)) e.addFallbackFont(f.replace(/([a-z])([A-Z])/g, "$1 $2").replace("Sans TC", "Sans TC"), new Uint8Array(fs.readFileSync(p)));
    }
    if (info.hasText) {
      const stat = { lines: 0, tried: 0, exact: 0, exactSource: {} as Record<string, number>, notExact: 0, overflow: 0, errors: {} as Record<string, number>, verified: 0, newChars: { exact: 0, fallback: 0, fail: 0 }, applyMs: [] as number[] };
      let shown = false;
      for (let p = 0; p < Math.min(3, info.pageCount); p++) {
        const lines = e.getLines(p);
        stat.lines += lines.length;
        for (const l of lines.filter(x => [...x.text.trim()].length >= 4).slice(0, 8)) {
          const swapped = swapChars(l);
          if (!swapped) continue;
          stat.tried++;
          try {
            const plan = e.planLineEdit(p, l.id, swapped);
            if (plan.exact) { stat.exact++; stat.exactSource[plan.source ?? "?"] = (stat.exactSource[plan.source ?? "?"] ?? 0) + 1; } else stat.notExact++;
            const before = shown ? null : e.save();
            t0 = performance.now();
            e.applyLineEdit(p, l.id, { text: swapped });
            stat.applyMs.push(ms(t0));
            const after = e.save();
            const norm = (t: string) => t.replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, "");
            if (norm(textOf(after, p)).includes(norm(swapped))) stat.verified++;
            if (before && plan.exact) { sideBySide(before, after, p, l.bbox, path.join(OUT, `${tag}-edit.png`)); shown = true; }
            e.undo();
          } catch (err) {
            const code = (err as { code?: string }).code ?? "internal";
            if (code === "overflow") stat.overflow++;
            else stat.errors[code] = (stat.errors[code] ?? 0) + 1;
          }
          // 加入原文沒有的字
          try {
            const extra = /[一-鿿]/.test(l.text) ? "測驗" : "Qz";
            const plan = e.planLineEdit(p, l.id, l.text + extra);
            if (plan.exact) stat.newChars.exact++; else if (plan.source) stat.newChars.fallback++; else stat.newChars.fail++;
          } catch { stat.newChars.fail++; }
        }
      }
      r.edit = { ...stat, applyMs: stat.applyMs.length ? Math.max(...stat.applyMs) : 0 };
    }
    // 加新物件＋存檔
    try {
      e.addObject(0, { kind: "text", x: 40, y: 40, text: "TEST 測試", size: 12, color: [1, 0, 0] });
      e.addObject(0, { kind: "rect", rect: [40, 60, 140, 70], color: [1, 0.9, 0], opacity: 0.4, multiply: true });
      const saved = e.save();
      r.addText = textOf(saved).includes("TEST 測試") ? "ok" : "missing";
    } catch (err) { r.addText = `error ${(err as Error).message}`; }
    e.destroy?.();

    // ---------- 頁面與處理工具 ----------
    const tool = (name: string, fn: () => unknown) => {
      t0 = performance.now();
      try { const v = fn(); r[name] = { ok: true, ms: ms(t0), ...(typeof v === "object" && v ? v : {}) }; }
      catch (err) { r[name] = { ok: false, error: (err as Error).message }; }
    };
    const n = ops.info(bytes).pages;
    tool("thumbs", () => ({ count: ops.thumbnails(bytes, 180).length }));
    tool("organize", () => ({ pages: ops.info(ops.organize(bytes, Array.from({ length: n }, (_, i) => n - 1 - i), [90])).pages }));
    tool("splitEvery", () => ({ files: ops.splitEvery(bytes).length }));
    tool("merge", () => ({ pages: ops.info(ops.merge([bytes, bytes])).pages }));
    tool("compress", () => { const c = proc.compress(bytes, "medium"); fs.writeFileSync(path.join(OUT, `${tag}-compressed.pdf`), c.bytes); return { beforeMB: +(c.before / 1048576).toFixed(2), afterMB: +(c.after / 1048576).toFixed(2), images: c.images }; });
    tool("watermark", () => {
      const stamp = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 200, 40], false); stamp.clear(0);
      const out = proc.watermark(bytes, { image: stamp.asPNG().slice(), widthRatio: 0.5, opacity: 0.3, angle: 45, position: "center" });
      stamp.destroy(); return { pages: ops.info(out).pages };
    });
    tool("pageNumbers", () => { const out = proc.addPageNumbers(bytes, { format: "{n} / {total}", position: "bottom-center", size: 10, margin: 20, start: 1 }); return { lastPage: textOf(out, n - 1).includes(`${n} / ${n}`) }; });
    tool("protectUnlock", () => { const locked = proc.protect(bytes, { userPassword: "pw1234" }); const open = proc.unlock(locked, "pw1234"); return { roundTrip: ops.info(open).pages === n }; });
    tool("toJpg", () => { const d = ops.openPdf(bytes); try { const [im] = ops.renderImages(d, [0], { format: "jpg", dpi: 150, quality: 88 }); fs.writeFileSync(path.join(OUT, `${tag}-p1.jpg`), im.bytes); return { kb: Math.round(im.bytes.length / 1024) }; } finally { d.destroy(); } });
    tool("toWord", () => {
      const w = pdfToDocx(bytes, "t");
      const f = path.join(OUT, `${tag}.docx`);
      fs.writeFileSync(f, w.bytes);
      let opens: boolean | string = "no-python";
      if (fs.existsSync(PY)) {
        const j = JSON.parse(execFileSync(PY, [path.join(__dirname, "check_docx.py"), f], { encoding: "utf-8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } }));
        opens = j.paras.length > 0;
      }
      return { chars: w.chars, images: w.images, opensInPythonDocx: opens };
    });
  });
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 1));
  expect(report.length).toBe(FILES.length);
}, 600_000);
