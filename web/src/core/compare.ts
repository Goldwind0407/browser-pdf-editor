/**
 * 比較兩份 PDF 的文字：先逐行比對（快、能處理內容跨頁移動），再對有變動的行逐字詞比對。
 * 中日韓文字沒有空格，每個字當一個詞；其他文字以空白分詞。
 * 與介面無關，可在 Worker 或 Node 測試中執行。座標為 MuPDF 頁面座標（左上原點，含旋轉），可直接畫標記或建立註解。
 */
import * as mupdf from "mupdf";
import { openPdf } from "./ops";

export type Quad = [number, number, number, number, number, number, number, number];
export interface Token { text: string; page: number; quads: Quad[]; /** 第幾行（整份文件連續編號） */ ln?: number }
interface Line { key: string; tokens: Token[] }

const CJK = /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/;

/** 一份文件的文字行（每行切成詞，詞帶有每個字的位置） */
export function readLines(doc: mupdf.PDFDocument): Line[] {
  const lines: Line[] = [];
  for (let p = 0; p < doc.countPages(); p++) {
    const st = doc.loadPage(p).toStructuredText("preserve-whitespace");
    let cur: Token[] = [], word: Token | null = null;
    const flush = () => { if (word) { cur.push(word); word = null; } };
    st.walk({
      beginLine() { cur = []; word = null; },
      onChar(c, _o, _f, _s, quad) {
        const q = quad as unknown as Quad;
        if (/\s/.test(c)) { flush(); return; }
        if (CJK.test(c)) { flush(); cur.push({ text: c, page: p, quads: [q], ln: lines.length }); return; }
        if (!word) word = { text: "", page: p, quads: [], ln: lines.length };
        word.text += c; word.quads.push(q);
      },
      endLine() { flush(); if (cur.length) lines.push({ key: cur.map(t => t.text).join(" "), tokens: cur }); },
    });
    st.destroy();
  }
  return lines;
}

/** Myers O(ND) 差異：回傳兩邊對齊的操作（=、-、+）。超過上限時退化成「整段替換」 */
export function diff<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean, maxD = 4000): ("=" | "-" | "+")[] {
  // 去掉頭尾相同的部分，大幅縮小問題
  let s = 0;
  while (s < a.length && s < b.length && eq(a[s], b[s])) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && eq(a[ea - 1], b[eb - 1])) { ea--; eb--; }
  const A = a.slice(s, ea), B = b.slice(s, eb);
  const head: ("=" | "-" | "+")[] = Array(s).fill("="), tail: ("=" | "-" | "+")[] = Array(a.length - ea).fill("=");
  const n = A.length, m = B.length, max = n + m;
  if (!n || !m) return [...head, ...Array(n).fill("-"), ...Array(m).fill("+"), ...tail];
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= Math.min(max, maxD); d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && eq(A[x], B[y])) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    if (found >= 0) break;
  }
  if (found < 0) return [...head, ...Array(n).fill("-"), ...Array(m).fill("+"), ...tail];
  // 從終點往回走
  const ops: ("=" | "-" | "+")[] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vd[off + k - 1] < vd[off + k + 1]) ? k + 1 : k - 1;
    const px = vd[off + prevK], py = px - prevK;
    while (x > px && y > py) { ops.push("="); x--; y--; }
    if (x === px) { ops.push("+"); y--; } else { ops.push("-"); x--; }
  }
  while (x > 0 && y > 0) { ops.push("="); x--; y--; }
  ops.reverse();
  return [...head, ...ops, ...tail];
}

export interface Change {
  type: "added" | "removed" | "changed";
  a: string;
  b: string;
  /** 舊版（A）被刪掉的字的位置 */
  aMarks: { page: number; quads: Quad[] }[];
  /** 新版（B）新增的字的位置 */
  bMarks: { page: number; quads: Quad[] }[];
}

export interface CompareResult { changes: Change[]; aPages: number; bPages: number; aWords: number; bWords: number; identical: boolean }

const norm = (s: string) => s.normalize("NFKC");

/** 詞接回文字：中日韓字之間不加空白；換行的地方保留換行 */
const join = (ts: Token[]) => ts.map((t, n) => (!n ? "" : t.ln !== ts[n - 1].ln ? "\n" : CJK.test(t.text) && CJK.test(ts[n - 1].text) ? "" : " ") + t.text).join("");
/** 依原本的行分組 */
function byLine(ts: Token[]): Token[][] {
  const out: Token[][] = [];
  for (const t of ts) { const last = out[out.length - 1]; if (last && last[0].ln === t.ln) last.push(t); else out.push([t]); }
  return out;
}
/** 把一串詞依頁面分組成標記 */
function marks(tokens: Token[]) {
  const by = new Map<number, Quad[]>();
  for (const t of tokens) { const l = by.get(t.page) ?? []; l.push(...t.quads); by.set(t.page, l); }
  return [...by].map(([page, quads]) => ({ page, quads }));
}

/** 標記的外框（只看單一頁；跨頁的不算） */
function box(ms: { page: number; quads: Quad[] }[]) {
  if (ms.length !== 1 || !ms[0].quads.length) return null;
  const xs = ms[0].quads.flatMap(q => [q[0], q[2], q[4], q[6]]), ys = ms[0].quads.flatMap(q => [q[1], q[3], q[5], q[7]]);
  return { page: ms[0].page, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
/**
 * 同一頁、差不多同一個位置的「刪除」與「新增」合成「修改」：
 * 例如簡報把「+128%」改成「+131%」，文字讀出來的順序不同，逐行比對時兩者不相鄰
 */
function pairInPlace(changes: Change[]) {
  for (let n = 0; n < changes.length; n++) {
    const r = changes[n];
    if (r.type !== "removed") continue;
    const a = box(r.aMarks);
    if (!a) continue;
    const h = a.y1 - a.y0;
    const k = changes.findIndex(c => {
      const b = c.type === "added" ? box(c.bMarks) : null;
      if (!b || b.page !== a.page) return false;
      const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0;
      return overlapX && Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < Math.max(h, b.y1 - b.y0) * 0.75;
    });
    if (k < 0) continue;
    const add = changes[k];
    changes[n] = { ...r, type: "changed", b: add.b, bMarks: add.bMarks };
    changes.splice(k, 1);
    if (k < n) n--;
  }
}

export function compareDocs(a: mupdf.PDFDocument, b: mupdf.PDFDocument): CompareResult {
  const la = readLines(a), lb = readLines(b);
  const lineOps = diff(la, lb, (x, y) => norm(x.key) === norm(y.key));
  const changes: Change[] = [];
  // 把連續的刪除／新增行收成一段，再在這段裡逐詞比對
  let i = 0, j = 0, k = 0;
  while (k < lineOps.length) {
    if (lineOps[k] === "=") { i++; j++; k++; continue; }
    const ta: Token[] = [], tb: Token[] = [];
    while (k < lineOps.length && lineOps[k] !== "=") {
      if (lineOps[k] === "-") ta.push(...la[i++].tokens); else tb.push(...lb[j++].tokens);
      k++;
    }
    const wordOps = diff(ta, tb, (x, y) => norm(x.text) === norm(y.text), 2000);
    // 逐詞結果再收成一個個變更（相鄰的刪除與新增合成「修改」）
    let x = 0, y = 0, w = 0;
    while (w < wordOps.length) {
      if (wordOps[w] === "=") { x++; y++; w++; continue; }
      const da: Token[] = [], db: Token[] = [];
      while (w < wordOps.length && wordOps[w] !== "=") {
        if (wordOps[w] === "-") da.push(ta[x++]); else db.push(tb[y++]);
        w++;
      }
      // 兩邊都跨好幾行（例如整段改寫）：一行對一行分開列，不擠成一大段
      const ga = byLine(da), gb = byLine(db);
      const pairs = ga.length > 1 && gb.length > 1 ? Math.max(ga.length, gb.length) : 1;
      for (let n = 0; n < pairs; n++) {
        const pa = pairs > 1 ? ga[n] ?? [] : da, pb = pairs > 1 ? gb[n] ?? [] : db;
        changes.push({
          type: pa.length && pb.length ? "changed" : pa.length ? "removed" : "added",
          a: join(pa), b: join(pb), aMarks: marks(pa), bMarks: marks(pb),
        });
      }
    }
  }
  pairInPlace(changes);
  const count = (ls: Line[]) => ls.reduce((n, l) => n + l.tokens.length, 0);
  return { changes, aPages: a.countPages(), bPages: b.countPages(), aWords: count(la), bWords: count(lb), identical: !changes.length };
}

export function compare(aBytes: Uint8Array, bBytes: Uint8Array): CompareResult {
  const a = openPdf(aBytes), b = openPdf(bBytes);
  try { return compareDocs(a, b); } finally { a.destroy(); b.destroy(); }
}

/** 加上標記的副本：舊版刪掉的字標紅、新版新增的字標綠（螢光筆註解，任何閱讀器都看得到） */
export function markup(bytes: Uint8Array, list: { page: number; quads: Quad[] }[], color: [number, number, number]): Uint8Array {
  const doc = openPdf(bytes);
  try {
    for (const { page, quads } of list) {
      if (!quads.length) continue;
      const pg = doc.loadPage(page) as mupdf.PDFPage;
      const an = pg.createAnnotation("Highlight");
      an.setColor(color);
      an.setQuadPoints(quads);
      an.update();
    }
    const buf = doc.saveToBuffer("garbage=4,compress=yes");
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}
