/** 引擎方法：段落（把行合成段落、自動重排、套用段落修改） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { toRGB, unitBox } from "./geom";
import { COMPLEX_SCRIPT, LIST_START, NO_END, NO_START, ZERO_WIDTH, isCJK, letterCount, mergePlans, needsShaping, scriptError, spaceEm, unsupportedPlan } from "./text";
import { type ArtBox, pathIsAxisRect, visibleArt } from "./art-rect";
import { ClipStack } from "./clip-stack";
import { detachLead } from "./para-gap";
import { paraGrowth } from "./para-growth";
import { keptInBlock } from "./kept-chars";
import { wordWidth } from "./word-width";
import { hyphenBetween, wordsNear } from "../hyphen";
import { type Column, columnOf, sideBySideColumns } from "./column-layout";
import { columnRight, mirroredRight, sameColumnSize } from "./column-edge";
import { breakSpaceRun, fitTrail, hangulWordEnd, isHangul, keepsBreakSpace, trailGaps } from "./korean-wrap";
import { DESCENT, type EditPlan, type EditRequest, EngineError, type RGB, type Rect, type StyledRun, type TextBlock, type TextLine } from "./types";

// ---------------- 段落：自動重排 ----------------
// 在段落中間加字、刪字，後面的行跟著重新排（像文書處理器）。只重寫改到的那一行起、到斷行和原本對齊為止；
// 沒改到的行不動。有公式、上下標、底線、行內圖片的段落不當成段落（照整行處理），避免排壞。

/** 這一頁的線條、色塊、圖片外框（判斷段落裡有沒有分數線、根號、底線、行內圖片） */
export function artBoxes(this: PdfEditorEngine, i: number): ArtBox[] {
  const cached = this.artCache.get(i);
  if (cached) return cached;
  const out: ArtBox[] = [];
  const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
  const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
  // 只算裁切後看得到的部分
  const clips = new ClipStack();
  const add = (raw: Rect, more?: () => Partial<ArtBox>) => { const box = clips.visible(raw); if (box) out.push({ box, ...more?.() }); };
  const dev = new mupdf.Device({
    ...clips.callbacks,
    fillPath(path, _e, ctm, _cs, color) { add(path.getBounds(hairline, ctm) as Rect, () => ({ fill: toRGB([...color]), rect: !clips.shaped && pathIsAxisRect(path, ctm) })); },
    strokePath(path, stroke, ctm) { add(path.getBounds(stroke, ctm) as Rect); },
    fillImage(_im, ctm) { add(unitBox(ctm)); },
    fillImageMask(_im, ctm) { add(unitBox(ctm)); },
  });
  try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  this.artCache.set(i, out);
  return out;
}

const asColumnLine = (l: TextLine) => ({ x: l.origin[0], right: l.bbox[2], base: l.origin[1], size: l.size });
/** 這一頁並排的欄（同一份行清單只算一次） */
const columnCache = new WeakMap<TextLine[], Column[]>();
function columnsOf(lines: TextLine[]): Column[] {
  let c = columnCache.get(lines);
  if (!c) columnCache.set(lines, c = sideBySideColumns(lines.filter(l => !l.vertical && Math.abs(l.dir[0] - 1) < 0.01).map(asColumnLine)));
  return c;
}

/** 這一頁的文字，依段落分組（給「整段編輯」）：能重排的段落有 para，其他是一行一個 */
export function getBlocks(this: PdfEditorEngine, i: number): TextBlock[] {
  const cached = this.blockCache.get(i);
  if (cached) return cached;
  let groups: TextLine[][] = [];
  // 並排的兩欄：左右欄的行交錯排列，每一欄各自接（見 column-layout.ts）；單欄時只有一組，照順序接上一行
  const cols = columnsOf(this.getLines(i));
  const open = new Map<number, TextLine[]>();
  for (const l of this.getLines(i)) {
    const c = cols.length ? columnOf(cols, asColumnLine(l)) : -1;
    const g = open.get(c);
    if (g && this.continuesPara(i, g, l)) { g.push(l); continue; }
    let next = [l];
    // 單行段落後面有段後間距：第一行自己一段（見 para-gap.ts）
    if (g && detachLead(g, l, (a, b) => this.continuesPara(i, a, b))) { next = [g[1], l]; groups = groups.flatMap(q => (q === g ? [[g[0]], next] : [q])); }
    else groups.push(next);
    open.set(c, next);
  }
  const final: TextLine[][] = [];
  for (const g of groups) {
    for (const part of this.splitFull(i, g)) {
      if (part.length > 1 && !this.reflowable(i, part)) part.forEach(l => final.push([l]));
      else final.push(part);
    }
  }
  const blocks = final.map((g, id) => this.makeBlock(i, g, id));
  this.blockCache.set(i, blocks);
  return blocks;
}

/** l 是不是 g 這一段的下一行：同一欄、字級與行距一致、不是項目符號開頭、前一行排滿才換行 */
export function continuesPara(this: PdfEditorEngine, i: number, g: TextLine[], l: TextLine): boolean {
  const prev = g[g.length - 1];
  const horiz = (x: TextLine) => Math.abs(x.dir[0] - 1) < 0.01 && Math.abs(x.dir[1]) < 0.01;
  if (!horiz(prev) || !horiz(l) || prev.vertical || l.vertical || !l.text.trim() || !prev.text.trim()) return false;
  const size = Math.max(prev.size, l.size);
  if (Math.abs(prev.size - l.size) > 0.12 * size) return false;
  const d = l.origin[1] - prev.origin[1];
  // 行距上限 2.5 倍字級：LibreOffice 用思源黑體排的段落（字型本身行高 1.45 em）單行間距就有 2.17 倍
  if (d < 0.9 * size || d > 2.5 * size) return false;
  // 行距超過 2 倍字級時要更有把握：前一行要夠寬（佔頁寬一半以上）。行距很大的短行清單（每行一樣短，
  // 彼此看起來都「排滿」）不是段落
  if (d > 2 * size && prev.bbox[2] - prev.bbox[0] < 0.5 * this.pageSize(i).width) return false;
  if (g.length >= 2) {
    const d0 = g[1].origin[1] - g[0].origin[1];
    if (Math.abs(d - d0) > Math.max(0.6, 0.08 * d0)) return false;
    if (Math.abs(l.origin[0] - g[1].origin[0]) > Math.max(1.5, 0.15 * size)) return false;
  } else if (Math.abs(l.origin[0] - prev.origin[0]) > 4 * size) return false;
  if (LIST_START.test(l.text)) return false;
  return this.lineFull(i, prev, l, Math.max(...g.map(x => x.bbox[2]), l.bbox[2]));
}

/**
 * 空白（一個或好幾個）在這個字型裡多寬：子集裡有空白就量實際的，沒有就用位移的寬度。
 * 重排和「有沒有排滿」（lineFull）要用同一個寬度：以前後者一律算 0.25 em，DejaVu Sans 的空白是 0.32 em，
 * 差不到 1 pt 就把剛排好的行看成沒排滿，段落拆成兩塊（第十二輪，Muse）
 */
function blankWidth(e: PdfEditorEngine, i: number, spanId: number, blank: string, size: number): number {
  const s = e.loadSpans(i).spans[spanId];
  const r = e.originalRuns(i, spanId, blank, size);
  return r.runs.length ? r.runs.reduce((a, x) => a + x.width, 0) : (r.missing.length ? 0.25 : spaceEm(s.realName ?? s.baseFont)) * size * [...blank].length;
}

/** prev 是排滿才換行的：next 的第一個字（英文是第一個詞）放不進 prev 右邊剩下的空間 */
export function lineFull(this: PdfEditorEngine, i: number, prev: TextLine, next: TextLine, right: number): boolean {
  const t = next.text.trimStart();
  const first = [...t][0] ?? "";
  const last = [...prev.text.trimEnd()].at(-1) ?? "";
  let need: number;
  if (isCJK(first)) need = next.size;
  else {
    const word = /^\S+/.exec(t)?.[0] ?? "";
    // 用實際字型量這個詞的寬度；量不到才用這一行的平均字寬估
    const at = next.chars.findIndex(c => !/\s/.test(c.ch));
    let w: number | null = null;
    if (at >= 0) {
      try { w = wordWidth(this, i, next.chars.slice(at, at + [...word].length), next.size); } catch { /* 用估計 */ }
    }
    w ??= 0.8 * [...word].length * (next.bbox[2] - next.origin[0]) / Math.max(1, [...next.text].length);
    need = w + (isCJK(last) ? 0 : blankWidth(this, i, prev.chars.at(-1)?.span ?? next.chars[0].span, " ", next.size));
  }
  return prev.bbox[2] + need > right - 0.5;
}

/**
 * 分好的段落再檢查一次：中間有沒排滿的行就從那裡切開。
 * 右邊界看「這一欄」：附近（上下幾行內）同一個左緣開始的行最右到哪裡。只看段落自己的話，
 * 兩行的組合（例如「電話…」「傳真…」、標題下面一行）第一行一定最寬，會被誤認成排滿的段落。
 */
export function splitFull(this: PdfEditorEngine, i: number, g: TextLine[]): TextLine[][] {
  if (g.length < 2) return [g];
  const left = g[1].origin[0], size = g[0].size;
  const top = g[0].origin[1], bottom = g[g.length - 1].origin[1], win = 6 * Math.max(size * 1.2, g[1].origin[1] - g[0].origin[1]);
  const own = Math.max(...g.map(x => x.bbox[2]));
  let nearby = own;
  let others = 0;
  // 並排的兩欄：只看同一欄的行（跨欄的摘要左緣和左欄一樣，寬度卻是整頁）
  const cols = columnsOf(this.getLines(i));
  const col = (l: TextLine) => (cols.length ? columnOf(cols, asColumnLine(l)) : -1), here = col(g[0]);
  for (const l of this.getLines(i)) {
    if (g.includes(l) || !l.text.trim() || col(l) !== here) continue;
    if (Math.abs(l.origin[0] - left) > Math.max(2, 0.2 * size) || l.origin[1] < top - win || l.origin[1] > bottom + win) continue;
    if (Math.abs(l.dir[0] - 1) > 0.01 || Math.abs(l.dir[1]) > 0.01) continue;
    // 字級不一樣的行（上面的大標題、改過字級的行）不算這一欄的右邊界：比內文寬時，內文排滿的行會被當成沒排滿、段落被切開（見 column-edge.ts）
    if (!sameColumnSize(size, l.size)) continue;
    nearby = Math.max(nearby, l.bbox[2]);
    others++;
  }
  // 只有兩行、這一欄又沒有別的行可以確認右邊界：看頁面的邊界，還是看不出是不是排滿換行就不當成段落
  const right = g.length === 2 && !others ? mirroredRight(g[0], left, this.pageSize(i).width) : columnRight(own, nearby, g.length, size);
  if (right === null) return [[g[0]], [g[1]]];
  for (let k = 0; k < g.length - 1; k++) {
    if (!this.lineFull(i, g[k], g[k + 1], right)) return [g.slice(0, k + 1), ...this.splitFull(i, g.slice(k + 1))];
  }
  return [g];
}

/** 能不能安全重排：沒有符號字型、上下標、複雜文字，段落範圍裡沒有線條或圖片（底色、外框除外） */
export function reflowable(this: PdfEditorEngine, i: number, g: TextLine[]): boolean {
  const { spans } = this.loadSpans(i);
  for (const l of g) {
    if (COMPLEX_SCRIPT.test(l.text)) return false;
    for (const id of l.spanIds) {
      const s = spans[id];
      if (!s.text.trim()) continue;
      if (s.symbol) return false;
      if (Math.abs(s.origin[1] - l.origin[1]) > 0.12 * l.size || s.size < 0.8 * l.size || s.size > 1.25 * l.size) return false;
    }
  }
  const box: Rect = [Math.min(...g.map(l => l.bbox[0])), Math.min(...g.map(l => l.bbox[1])), Math.max(...g.map(l => l.bbox[2])), Math.max(...g.map(l => l.bbox[3]))];
  const inner: Rect = [box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1];
  let bg: RGB | null = null;
  // 被後來的底色整塊蓋住的舊底色看不到，不算（見 art-rect.ts）
  for (const a of visibleArt(this.artBoxes(i), box)) {
    const b = a.box;
    if (!(b[0] < inner[2] && b[2] > inner[0] && b[1] < inner[3] && b[3] > inner[1])) continue;
    // 整片墊在段落後面的底色、外框
    if (b[0] <= box[0] + 1 && b[2] >= box[2] - 1 && b[1] <= box[1] + 1 && b[3] >= box[3] - 1) continue;
    // 和底色同色的色塊（例如之前修改補的底色）看不出來
    if (a.fill) {
      bg ??= this.detectBackground(i, box);
      const c = bg;
      if (a.fill.every((v, k) => Math.abs(v - c[k]) < 0.04)) continue;
    }
    return false;
  }
  return true;
}

export function makeBlock(this: PdfEditorEngine, i: number, g: TextLine[], id: number): TextBlock {
  const first = g[0];
  if (g.length === 1) return { ...first, id, lineIds: [first.id] };
  const chars: TextLine["chars"] = [];
  const starts: number[] = [], hyph: boolean[] = [];
  g.forEach((l, k) => {
    if (k > 0) {
      const prev = chars[chars.length - 1];
      const nextCh = [...l.text][0] ?? "";
      // 行尾的連字號：斷字的（exam- / ple）合併成一段時拿掉，重排後再看要不要；詞本來就有的（sequence- / aligned）留著
      const join = prev.ch === "-" ? hyphenBetween(chars.slice(-40).map(c => c.ch).join(""), l.text, () => wordsNear(this.requireDoc(), i, this)) : null;
      if (join === "join") { chars.pop(); hyph[k - 1] = true; }
      else if (join !== "keep" && !/\s/.test(prev.ch) && !isCJK(prev.ch) && !isCJK(nextCh)) chars.push({ ch: " ", span: prev.span, sep: true });
    }
    hyph[k] = false;
    starts.push(chars.length);
    for (const c of l.chars) chars.push(c);
  });
  const right = Math.max(...g.map(l => l.bbox[2]));
  const gaps = g.slice(1).map((l, k) => l.origin[1] - g[k].origin[1]).sort((a, b) => a - b);
  const tol = Math.max(1, 0.15 * first.size);
  const flush = g.slice(0, -1).every(l => Math.abs(l.bbox[2] - right) <= tol);
  const cjk = chars.filter(c => isCJK(c.ch)).length, latin = chars.filter(c => /[A-Za-z]/.test(c.ch)).length;
  // 只有兩行的英文段落看不出是不是左右對齊（第一行本來就最寬）：當作靠左
  const justified = flush && (g.length > 2 || cjk >= latin);
  const bbox: Rect = [Math.min(...g.map(l => l.bbox[0])), Math.min(...g.map(l => l.bbox[1])), right, Math.max(...g.map(l => l.bbox[3]))];
  return {
    ...first, id, text: chars.map(c => c.ch).join(""), bbox, chars, spanIds: g.flatMap(l => l.spanIds), symbol: undefined, lineIds: g.map(l => l.id),
    para: { first: first.origin[0], left: g[1].origin[0], right, lineHeight: gaps[gaps.length >> 1], justified, starts, rights: g.map(l => l.bbox[2]), hyph },
  };
}

/**
 * 段落重排：把新文字排成一行一行。改到的那一行之前不動；從那一行起依段落寬度重新斷行，
 * 斷行和原本某一行的開頭對齊、而且之後的文字都沒改時就停（後面的行原樣保留，行數變了才照原斷行往下移）。
 * 寬度或字級改了就整段重排。rewriteAll（整段移動）：每一行都重寫，沒改到的照原本斷行。
 */
export function layoutBlock(this: PdfEditorEngine, i: number, b: TextBlock, text: string, o: { size?: number; color?: RGB; right?: number; rewriteAll?: boolean }) {
  const para = b.para!;
  const { spans } = this.loadSpans(i);
  const allLines = this.getLines(i);
  const A = b.chars.map(c => c.ch), B = [...text];
  const n = b.lineIds.length;
  let P = 0;
  while (P < A.length && P < B.length && A[P] === B[P]) P++;
  let S = 0;
  while (S < A.length - P && S < B.length - P && A[A.length - 1 - S] === B[B.length - 1 - S]) S++;
  const delta = B.length - A.length;
  const right = o.right ?? para.right;
  const k0 = o.size ? o.size / b.size : 1;
  const lh = para.lineHeight * k0;
  const reflowAll = Math.abs(right - para.right) > 0.5 || Math.abs(k0 - 1) > 0.001;
  let p0 = 0;
  if (!reflowAll) for (let j = 0; j < n; j++) if (para.starts[j] <= P) p0 = j;
  const style = this.styleNewText(b, text, i);
  const sizeOf = (st: number) => o.size ?? spans[st].size;
  const sp = (ch: string | undefined) => !!ch && /\s/.test(ch) && ch !== "　" && ch !== "\n";

  // 量寬度：同一種樣式的一小段用實際寫入的字型量（空白：子集沒有空白字形時用位移的寬度）
  const memo = new Map<string, number>();
  const pieceW = (st: number, str: string, sz: number): number => {
    const key = `${st}|${sz}|${str}`;
    let w = memo.get(key);
    if (w !== undefined) return w;
    if ([...str].every(ch => sp(ch))) w = blankWidth(this, i, st, str, sz);
    else {
      const r = this.resolveLine(i, st, str, sz);
      w = r.runs.length ? r.runs.reduce((a, x) => a + x.width, 0) : sz * [...str].reduce((a, ch) => a + (isCJK(ch) ? 1 : 0.5), 0);
    }
    memo.set(key, w);
    return w;
  };
  const rangeW = (a: number, e: number) => {
    let w = 0;
    for (let k = a; k < e;) { let j = k; while (j < e && style[j] === style[k]) j++; w += pieceW(style[k], B.slice(k, j).join(""), sizeOf(style[k])); k = j; }
    return w;
  };
  // 校正：原檔常把字距壓得比字型寬度窄一點。用原本排滿的行算出比例，新的行也照這個比例放（寫入時壓縮回去）
  let ratio = 1;
  b.lineIds.slice(0, -1).forEach((lid, j) => {
    const l = allLines[lid];
    let e = para.starts[j + 1];
    while (e > para.starts[j] && /\s/.test(A[e - 1])) e--;
    let w = 0;
    for (let k = para.starts[j]; k < e;) {
      let q = k; while (q < e && b.chars[q].span === b.chars[k].span) q++;
      w += pieceW(b.chars[k].span, A.slice(k, q).join(""), spans[b.chars[k].span].size);
      k = q;
    }
    const actual = l.bbox[2] - l.origin[0];
    if (actual > 1) ratio = Math.max(ratio, w / actual);
  });
  ratio = Math.min(ratio, 1.06);

  // 切成不能再分的單位：中日文一個字一個；英文、韓文一個詞；空白；換行
  type Tok = { a: number; e: number; kind: "cjk" | "word" | "space" | "nl"; w: number };
  // 原本就在詞裡的連字號後面換行（sequence- / aligned）：重排時仍可以在那裡換行
  const hyphenBreaks = new Set(para.starts.filter(s => s > 0 && A[s - 1] === "-" && (s <= P || s >= A.length - S)).map(s => (s <= P ? s : s + delta)));
  const c0 = reflowAll ? 0 : para.starts[p0];
  const toks: Tok[] = [];
  for (let k = c0; k < B.length;) {
    const ch = B[k];
    if (ch === "\n") { toks.push({ a: k, e: k + 1, kind: "nl", w: 0 }); k++; continue; }
    let e = k + 1;
    let kind: Tok["kind"];
    if (sp(ch)) { while (e < B.length && sp(B[e])) e++; kind = "space"; }
    else if (isHangul(ch)) { e = hangulWordEnd(B, k); kind = "word"; } // 韓文整個詞一起換行（korean-wrap.ts）
    else if (isCJK(ch)) kind = "cjk";
    else { while (e < B.length && !hyphenBreaks.has(e) && !sp(B[e]) && B[e] !== "\n" && !isCJK(B[e])) e++; kind = "word"; }
    toks.push({ a: k, e, kind, w: rangeW(k, e) });
    k = e;
  }

  type Out = { a: number; e: number; x: number; hard: boolean; orig?: number };
  const out: Out[] = [];
  const xOf = (k: number) => (k === 0 ? para.first : para.left);
  const verbatim = (j: number, d: number, k: number): Out => ({ a: para.starts[j] + d, e: (j + 1 < n ? para.starts[j + 1] : A.length) + d, x: xOf(k), hard: j === n - 1, orig: j });
  let k = 0;
  if (o.rewriteAll) for (; k < p0; k++) out.push(verbatim(k, 0, k));
  else k = p0;
  // 之後的文字都沒改、而且這裡剛好是原本某一行的開頭
  const syncAt = (c: number) => {
    if (reflowAll || c < B.length - S) return -1;
    const j = para.starts.indexOf(c - delta);
    return j > 0 ? j : -1;
  };
  let ti = 0, soft = false, keepFrom = -1;
  while (ti < toks.length) {
    if (soft) while (ti < toks.length && toks[ti].kind === "space") ti++;
    if (ti >= toks.length) break;
    if (k > p0) {
      const j = syncAt(toks[ti].a);
      if (j > 0) {
        if (j === k && !o.rewriteAll) keepFrom = j;
        else for (let jj = j; jj < n; jj++, k++) out.push(verbatim(jj, delta, k));
        break;
      }
    }
    const x = xOf(k), cap = (right - x) * ratio;
    let w = 0, end = ti, hard = false;
    while (end < toks.length) {
      const tk = toks[end];
      if (tk.kind === "nl") { hard = true; break; }
      if (tk.kind === "space" || w + tk.w <= cap + 0.01) { w += tk.w; end++; continue; }
      break;
    }
    if (!hard && end === ti) {
      // 一個詞就比整行寬：從中間斷（至少放一個字）
      const tk = toks[ti];
      if (tk.e - tk.a <= 1) end = ti + 1;
      else {
        let m = tk.a + 1;
        while (m < tk.e - 1 && rangeW(tk.a, m + 1) <= cap + 0.01) m++;
        toks.splice(ti, 1, { a: tk.a, e: m, kind: tk.kind, w: rangeW(tk.a, m) }, { a: m, e: tk.e, kind: tk.kind, w: rangeW(m, tk.e) });
        continue;
      }
    }
    if (!hard && end < toks.length) {
      // 標點不放行首：前一個字一起帶到下一行；開括號不放行尾
      const nx = toks[end];
      if (nx.kind !== "space" && NO_START.test(B[nx.a]) && end - ti > 1 && toks[end - 1].kind !== "space") end--;
      let ln = end - 1;
      while (ln > ti && toks[ln].kind === "space") ln--;
      if (ln > ti && NO_END.test(B[toks[ln].e - 1])) end = ln;
    }
    const a = end > ti ? toks[ti].a : toks[ti].a, e = end > ti ? toks[end - 1].e : toks[ti].a;
    out.push({ a, e, x, hard });
    ti = hard ? end + 1 : end;
    soft = !hard;
    k++;
  }
  if (!out.length) out.push({ a: c0, e: c0, x: xOf(k), hard: true });

  // 組出每一行要寫的各段；左右對齊的段落，排滿的行用字距（中文）或詞距（英文）撐到右邊界
  const plans: EditPlan[] = [];
  const weights: number[] = [];
  const segs: string[] = [];
  let maxSize = 0;
  const lines: StyledRun[][] = [], tc: number[] = [], tcGaps: number[] = [];
  out.forEach((l, m) => {
    let e = l.e;
    while (e > l.a && sp(B[e - 1])) e--;
    const isLast = l.hard || (m === out.length - 1 && keepFrom < 0);
    const lc = B.slice(l.a, e);
    const latinLine = lc.some(ch => sp(ch)) && lc.filter(ch => /[A-Za-z]/.test(ch)).length > lc.filter(ch => isCJK(ch)).length;
    const wordSplit = para.justified && !isLast && latinLine;
    const pieces: { st: number; str: string; gap: boolean }[] = [];
    for (let q = l.a; q < e;) {
      let j = q + 1;
      while (j < e && style[j] === style[q] && !(wordSplit && sp(B[j - 1]) && !sp(B[j]))) j++;
      pieces.push({ st: style[q], str: B.slice(q, j).join(""), gap: wordSplit && q > l.a && sp(B[q - 1]) });
      q = j;
    }
    if (l.orig !== undefined && para.hyph[l.orig] && e > l.a) pieces.push({ st: style[e - 1], str: "-", gap: false });
    const runs: StyledRun[] = [];
    for (const p of pieces) {
      const sz = sizeOf(p.st), color = o.color ?? spans[p.st].color;
      const r = this.resolveLine(i, p.st, p.str, sz);
      plans.push(r.plan);
      weights.push(letterCount(p.str));
      segs.push(p.str);
      r.runs.forEach((run, q) => runs.push({ ...run, size: sz * (run.scale ?? 1), color, slant: spans[p.st].slant, ...(q === 0 && p.gap ? { pre: 0 } : {}) }));
      maxSize = Math.max(maxSize, sz);
    }
    // 中日韓文字旁邊的空白處換行：行尾留下那個空白（見 korean-wrap.ts）；字型沒有空白字就不加
    const trail: StyledRun[] = !isLast && keepsBreakSpace(B, e, l.e) ? breakSpaceRun(runs.at(-1)) : [];
    let t = 0, gaps = 0, stretched = false;
    const trailW = trail.reduce((s, r) => s + r.width, 0);
    if (para.justified && !isLast && runs.length) {
      const target = right - l.x - trailW;
      const extra = target - runs.reduce((s, r) => s + r.width, 0);
      if (extra > 0.2 && extra < target * 0.3) {
        const slots = runs.filter(r => r.pre !== undefined);
        if (wordSplit && slots.length) { slots.forEach(r => (r.pre = extra / slots.length)); stretched = true; }
        else {
          const glyphs = lc.filter(ch => !ZERO_WIDTH.test(ch)).length + (pieces.at(-1)?.str === "-" ? 1 : 0);
          gaps = glyphs - 1 + trailGaps(trail);
          if (glyphs > 1) { t = extra / gaps; stretched = true; }
        }
      }
    }
    for (const r of runs) if (r.pre === 0) delete r.pre;
    // 撐開對齊的行，行尾空白剛好落在右緣；沒撐開時，空白超出右緣就往左挪
    const over = stretched ? 0 : l.x + runs.reduce((s, r) => s + r.width + (r.pre ?? 0), 0) + trailW - right;
    runs.push(...fitTrail(trail, over));
    lines.push(runs);
    tc.push(t);
    tcGaps.push(t ? gaps : 0);
  });

  const fw = o.rewriteAll ? 0 : p0;
  const lastOrig = keepFrom >= 0 ? keepFrom - 1 : n - 1;
  const region = b.lineIds.slice(fw, lastOrig + 1).map(id => allLines[id]);
  const box: Rect = [Math.min(...region.map(l => l.bbox[0])), Math.min(...region.map(l => l.bbox[1])), Math.max(...region.map(l => l.bbox[2])), Math.max(...region.map(l => l.bbox[3]))];
  const origin: [number, number] = [out[0].x, allLines[b.lineIds[fw]].origin[1]];
  return {
    plan: mergePlans(plans, weights, segs), lines, tc, tcGaps, origin, region: box, right, lh, maxSize: maxSize || b.size,
    xs: out.map(l => l.x - origin[0]),
    added: out.length - region.length,
    grow: paraGrowth(region.length, out.length - region.length, lh, para.lineHeight),
  };
}

export function planBlockEdit(this: PdfEditorEngine, i: number, blockId: number, text: string): EditPlan {
  const b = this.getBlocks(i)[blockId];
  if (!b) throw new EngineError("no-span", "找不到這一段");
  if (!b.para) return this.planLineEdit(i, b.lineIds[0], text);
  if (needsShaping(text, b.text)) return unsupportedPlan();
  const plan = this.layoutBlock(i, b, text.replace(/\r/g, ""), {}).plan;
  const { spans } = this.loadSpans(i);
  return keptInBlock(plan, b.chars.map(c => ({ ch: c.ch, font: spans[c.span], ours: this.isOurFont(spans[c.span].baseFont) })), text);
}

/** 套用整段修改：段落自動重排（只有一行的照整行處理）。req.bbox 的右緣 = 段落寬度（拉過拉桿就整段重排） */
export function applyBlockEdit(this: PdfEditorEngine, i: number, blockId: number, req: EditRequest): EditPlan {
  const b = this.getBlocks(i)[blockId];
  if (!b) throw new EngineError("no-span", "找不到這一段");
  if (!b.para) return this.applyLineEdit(i, b.lineIds[0], req);
  if (needsShaping(req.text, b.text)) throw scriptError();
  // 自己選了底色、或段落本來就有自己的底色：每一行都要補上底色，沒改到的行也要重寫
  // （只重寫改到的行，底色只會落在那幾行，段落會被拆開、變短後下面留一條色帶）
  const ownBg = !!req.bg && this.hasOwnBackground(i, b.bbox, req.bg);
  const L = this.layoutBlock(i, b, req.text.replace(/\r/g, ""), { size: req.size, color: req.color, right: req.bbox?.[2], rewriteAll: !!req.offset || !!req.bgChosen || ownBg });
  this.requireFonts(L.plan);
  const para = b.para;
  const bbox: Rect = [Math.min(L.region[0], para.left, para.first), L.region[1], Math.max(L.region[2], L.right), L.region[3]];
  const origB = { text: b.text, bbox: [...b.bbox] as Rect };
  let push = !!req.pushDown && !req.offset, stay = false;
  if (!push && !req.offset && L.added > 0) {
    // 沒勾往下推：下方有空位就直接寫進去；會蓋到下方內容才擋下來
    const ends = L.lines.map((rs, k) => rs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) + L.xs[k]);
    const xs: [number, number] = [Math.min(L.origin[0] + Math.min(0, ...L.xs), L.region[0]), Math.max(L.origin[0] + Math.max(...ends), L.region[2], L.right)];
    if (this.pushAmount(i, L.region[3], xs, L.origin, L.lines.length, L.lh, L.maxSize, b.dir, L.added, L.grow) > 0) {
      const bottom = L.origin[1] + (L.lines.length - 1) * L.lh + L.maxSize * DESCENT;
      throw new EngineError("overflow-height", `段落多了 ${L.added} 行，會蓋到下方內容`, { extra: Math.ceil((bottom - L.region[3]) * 10) / 10, bottom: Math.ceil(bottom * 10) / 10 });
    }
    push = stay = true;
  }
  this.writeLines(i, {
    origin: L.origin, dir: b.dir, bbox, orig: L.region, bg: req.bg, bgChosen: req.bgChosen, lineHeight: L.lh, maxSize: L.maxSize,
    push, stay, shift: req.offset, xs: L.xs, tc: L.tc, tcGaps: L.tcGaps, added: L.added, grow: L.grow, fit: true,
    own: b.lineIds.flatMap(id => this.getLines(i)[id]?.spanIds ?? []),
  }, L.lines);
  this.record(true, i, blockId, req, origB, true);
  return L.plan;
}
