/**
 * 改字的「其他內容不變」檢查：每份 PDF 前幾頁各挑幾行，像使用者在頁面上改整行一樣套用，存檔重開後檢查
 *   1. 這一頁其他行的每個字都還在（以字為單位計數：只有被改的那一行的字可以少）
 *   2. 同長度的修改（整行倒過來排：同一組字形、寬度相同，不該推動任何東西）：那一行以外的畫面一個像素都不變
 *   3. 其他頁的畫面完全不變
 *   4. 復原後存出的檔案和原檔畫面相同
 *   5. 同長度的修改：那一行自己的底色不變（第 2 項不看那一行裡面：Canva 標題的深色底變成一整塊橘色，只報出框外 69 個像素）
 * 引擎明說擋下的修改（太長放不下、缺字…）只記錄，不算錯；丟出其他錯誤算錯。
 *
 * 預設跑 tests/fixtures 的檔案。測試者的檔案不進版本庫，在本機另外跑：
 *   INVARIANCE_DIRS="C:/…/測試報告;C:/…/測試範例" INVARIANCE_OUT=./invariance.txt npx vitest run tests/invariance.test.ts
 * 每份檔案的結果寫到 INVARIANCE_OUT（有設的話）。檔案多時分幾個行程同時跑：INVARIANCE_SHARD=1/5 … 5/5（內容相同的檔只跑一次）。
 */
import { describe, it, expect, afterAll } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import { PdfEditorEngine, EngineError, type Rect } from "../src/core/engine";

const FIX = path.join(__dirname, "fixtures");
const SKIP = new Set(["big.pdf", "big200.pdf", "encrypted.pdf"]);
const extra = (process.env.INVARIANCE_DIRS ?? "").split(";").filter(Boolean);
const MAX_PAGES = Number(process.env.INVARIANCE_PAGES ?? (extra.length ? 3 : 2));
const MAX_LINES = Number(process.env.INVARIANCE_LINES ?? (extra.length ? 6 : 4));
const MAX_MB = 25;

function pdfsIn(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...pdfsIn(p));
    else if (/\.pdf$/i.test(e.name) && fs.statSync(p).size < MAX_MB * 1048576) out.push(p);
  }
  return out;
}
/** 內容相同的檔（測試者每一輪都附同一份）只留第一個 */
function unique(files: string[]): string[] {
  const seen = new Set<string>();
  return files.filter(f => { const h = crypto.createHash("md5").update(fs.readFileSync(f)).digest("hex"); return !seen.has(h) && !!seen.add(h); });
}
const [shard, shards] = (process.env.INVARIANCE_SHARD ?? "1/1").split("/").map(Number);
const corpus = extra.length
  ? unique(extra.flatMap(pdfsIn)).filter((_, k) => k % shards === shard - 1)
  : fs.readdirSync(FIX).filter(f => f.endsWith(".pdf") && !SKIP.has(f)).map(f => path.join(FIX, f));

const SCALE = 1.5;
type Gray = { w: number; h: number; px: Uint8Array };
function render(doc: mupdf.Document, p: number): Gray {
  const pix = doc.loadPage(p).toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceGray, false);
  try {
    const w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride(), src = pix.getPixels();
    const px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) px.set(src.subarray(y * stride, y * stride + w), y * w);
    return { w, h, px };
  } finally { pix.destroy(); }
}
/**
 * 兩張圖不同的像素數（差超過 40 灰階才算），skip 裡的區域（頁面座標）不算。
 * near：先各自模糊再比——塗銷會重寫整頁內容串流，別處的字可能偏零點幾 pt，
 * 只有字邊的反鋸齒變了（paragraph-table 表格那一欄的 P、1、2），不是內容不見
 */
/** 3×3 平均：零點幾像素的位移（字邊的反鋸齒）抹平，整個字不見還是差很多 */
function blur(g: Gray): Gray {
  const px = new Uint8Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    let t = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < g.w && yy < g.h) { t += g.px[yy * g.w + xx]; n++; }
    }
    px[y * g.w + x] = t / n;
  }
  return { w: g.w, h: g.h, px };
}
function diffPixels(a: Gray, b: Gray, skip: Rect[] = [], near = false): number {
  if (a.w !== b.w || a.h !== b.h) return Infinity;
  if (near) { a = blur(a); b = blur(b); }
  const boxes = skip.map(r => r.map(v => v * SCALE));
  let n = 0;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const k = y * a.w + x;
    if (Math.abs(a.px[k] - b.px[k]) <= 40) continue;
    if (boxes.some(r => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) continue;
    n++;
  }
  return n;
}
/**
 * 頁面上的字，一個字一個計數（空白不算）。以字為單位：抽出的文字裡，被推開的上標、註腳和新加的字連在一起
 * （「123」＋「1」→「1231」）也不會誤判
 */
function words(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of text.replace(/\s/g, "")) m.set(c, (m.get(c) ?? 0) + 1);
  return m;
}
const pageText = (doc: mupdf.Document, p: number) => doc.loadPage(p).toStructuredText("").asText();

/** 同長度、同一組字：整行倒過來；倒過來一樣（迴文）就轉一格 */
function sameLength(t: string): string {
  const cs = [...t];
  const r = cs.slice().reverse().join("");
  return r !== t ? r : cs.slice(1).concat(cs[0]).join("");
}

/** 比照瀏覽器：原字型缺字時用的備援字型（瀏覽器是需要時才下載，這裡先全部載入） */
const FONTS = path.join(__dirname, "../public/fonts");
function loadFallbacks(e: PdfEditorEngine) {
  const f = (n: string) => new Uint8Array(fs.readFileSync(path.join(FONTS, n)));
  for (const [w, s] of [[400, "Regular"], [700, "Bold"]] as const) {
    e.addFallbackFont(`Noto Sans${w === 700 ? " Bold" : ""}`, f(`NotoSans-${s}.ttf`), [], { kind: "sans", weight: w });
    e.addFallbackFont(`Noto Serif${w === 700 ? " Bold" : ""}`, f(`NotoSerif-${s}.ttf`), [], { kind: "serif", weight: w });
    for (const region of ["TC", "SC", "JP", "KR"] as const)
      e.addFallbackFont(`Noto Sans ${region}${w === 700 ? " Bold" : ""}`, f(`NotoSans${region}-${s}.ttf`), [], { kind: "sans", weight: w, region });
  }
}

let shared: PdfEditorEngine | null = null;
function sharedEngine(): PdfEditorEngine {
  if (!shared) { shared = new PdfEditorEngine(); loadFallbacks(shared); }
  return shared;
}

interface Result { file: string; edits: number; refused: number; problems: string[]; why: string[] }

function check(file: string): Result {
  const bytes = new Uint8Array(fs.readFileSync(file));
  const res: Result = { file: path.basename(file), edits: 0, refused: 0, problems: [], why: [] };
  // 和編輯器一樣：一個引擎、備援字型只載入一次，換檔只換文件。每份檔案各建一個引擎的話，
  // MuPDF.js 載入字型時的暫存緩衝區要等 JS 垃圾回收才釋放，幾十份之後 WASM 記憶體用完、字型載入失敗
  const e = sharedEngine();
  try { e.open(bytes); } catch { return res; } // 打不開的檔（損壞、非 PDF）由別的測試管
  checkOpen(e, bytes, res);
  return res;
}

function checkOpen(e: PdfEditorEngine, bytes: Uint8Array, res: Result) {
  const orig = mupdf.Document.openDocument(bytes, "application/pdf");
  const pages = Math.min(MAX_PAGES, orig.countPages());
  const base = Array.from({ length: pages }, (_, p) => render(orig, p));
  const baseText = Array.from({ length: pages }, (_, p) => pageText(orig, p));
  for (let p = 0; p < pages; p++) {
    let lines;
    try { lines = e.getLines(p); } catch (err) { res.problems.push(`p${p + 1} 讀不出行：${(err as Error).message}`); continue; }
    // OCR 的隱形文字層（GlyphLess）在編輯器裡走掃描改字（scan.ts），不是這裡檢查的一般改字
    const cand = lines.filter(l => [...l.text.trim()].length >= 3 && !/GlyphLess/i.test(l.baseFont));
    const step = Math.max(1, Math.floor(cand.length / MAX_LINES));
    const picked = cand.filter((_, k) => k % step === 0).slice(0, MAX_LINES);
    for (const l of picked) {
      for (const kind of ["same", "longer"] as const) {
        const text = kind === "same" ? sameLength(l.text) : `${l.text} extra 123`;
        const where = `p${p + 1}「${l.text.slice(0, 30)}」${kind === "same" ? "倒排" : "加長"}`;
        const { color: bg, spread } = e.backgroundStats(p, l.bbox);
        try {
          e.applyLineEdit(p, l.id, { text, bg, bbox: l.bbox });
        } catch (err) {
          if (err instanceof EngineError) { res.refused++; res.why.push(`${kind === "same" ? "倒排" : "加長"}:${err.code}`); continue; }
          res.problems.push(`${where}：丟出錯誤 ${(err as Error).message}`); continue;
        }
        res.edits++;
        let out: mupdf.Document | null = null;
        try {
          out = mupdf.Document.openDocument(e.save(), "application/pdf");
          // 1. 其他行的字都還在
          const before = words(baseText[p]), after = words(pageText(out, p)), mine = words(l.text);
          const lost = [...before].filter(([w, n]) => (after.get(w) ?? 0) < n - (mine.get(w) ?? 0)).map(([w]) => w);
          if (lost.length) res.problems.push(`${where}：其他行少了字 ${lost.slice(0, 8).join(" ")}`);
          // 2. 同長度：那一行以外畫面不變。框外左右多留 2 pt（反鋸齒）；上下多留行高的三成：
          //    字形的墨跡常超出字型的行高（中日韓字、重音符號），倒過來排之後超出的位置不同
          if (kind === "same") {
            const b = l.bbox, v = (b[3] - b[1]) * 0.3 + 2;
            const n = diffPixels(base[p], render(out, p), [[b[0] - 2, b[1] - v, b[2] + 2, b[3] + v]], true);
            if (n > 30) res.problems.push(`${where}：那一行以外有 ${n} 個像素變了`);
            // 5. 那一行自己的底色（漸層上字的位置不同，取樣到的顏色會在漸層的範圍裡變動）
            const tol = Math.max(16, spread * 1.5) / 255;
            const now = e.detectBackground(p, l.bbox), hex = (c: number[]) => "#" + c.map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
            if (now.some((x, k) => Math.abs(x - bg[k]) > tol)) res.problems.push(`${where}：底色 ${hex(bg)} 變成 ${hex(now)}`);
          }
          // 3. 其他頁不變
          for (let q = 0; q < pages; q++) if (q !== p) {
            const n = diffPixels(base[q], render(out, q), [], true);
            if (n > 0) res.problems.push(`${where}：第 ${q + 1} 頁有 ${n} 個像素變了`);
          }
        } catch (err) {
          res.problems.push(`${where}：存檔或重開失敗 ${(err as Error).message}`);
        } finally {
          out?.destroy();
          e.undo();
        }
      }
    }
  }
  // 4. 全部復原後和原檔相同
  try {
    const back = mupdf.Document.openDocument(e.save(), "application/pdf");
    for (let p = 0; p < pages; p++) { const n = diffPixels(base[p], render(back, p)); if (n > 0) res.problems.push(`復原後第 ${p + 1} 頁有 ${n} 個像素和原檔不同`); }
    back.destroy();
  } catch (err) { res.problems.push(`復原後存檔失敗 ${(err as Error).message}`); }
  orig.destroy();
}

describe("改字後其他內容不變", () => {
  afterAll(() => { shared?.destroy(); shared = null; });
  const results: Result[] = [];
  for (const file of corpus) {
    it(path.relative(extra.length ? "/" : FIX, file), () => {
      let r: Result;
      try { r = check(file); } catch (err) { r = { file: path.basename(file), edits: 0, refused: 0, problems: [`檢查時丟出錯誤 ${(err as Error).stack?.split("\n").slice(0, 3).join(" ")}`], why: [] }; }
      results.push(r);
      if (process.env.INVARIANCE_OUT) fs.appendFileSync(process.env.INVARIANCE_OUT, `== ${r.file}  修改 ${r.edits}、擋下 ${r.refused} ${[...new Set(r.why)].join(" ")}\n${r.problems.map(s => "  " + s).join("\n")}${r.problems.length ? "\n" : ""}`);
      expect(r.problems).toEqual([]);
    }, 600_000);
  }
});
