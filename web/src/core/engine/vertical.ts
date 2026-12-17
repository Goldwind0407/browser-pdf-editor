/** 引擎方法：直排文字（認出直排的欄、整欄修改） */
import type { PdfEditorEngine } from "../engine";
import { type EditPlan, type EditRequest, EngineError, type Rect, type Span } from "./types";

/**
 * 直書：每個字（或直書裡橫排的兩位數字「12」）各自是一行、由上往下疊在同一條中線上（MuPDF 依位置排序，
 * 同一直行的字在清單裡不相鄰，所以照位置分組）。寬不超過 1.6 個字級、中線差不到 0.3 個字級、字級相同、
 * 基線一格一格往下（0.85–1.3 個字級，間距一致）、大多是中日韓文字 → 合成一行直書（至少 3 個字）。
 * 字距拉開的直書（ReportLab 一個字一個字畫、22 pt 的字每格 30 pt）到 1.5 個字級也算，但要有假名或中日文標點：
 * 表格裡一格一個漢字的那一欄（甲、乙、丙）上下間距也常在這個範圍
 */
export function verticalRuns(this: PdfEditorEngine, spans: Span[]): Span[][] {
  // 一格：一個字，或直書裡橫排的數字（「12」「204」，最多 3 位）
  const cell = (l: Span) => Math.abs(l.dir[0] - 1) < 0.01 && Math.abs(l.dir[1]) < 0.01 && !!l.text.trim() &&
    ([...l.text.trim()].length <= 2 || /^[0-9A-Za-z]{3}$/.test(l.text.trim())) && l.bbox[2] - l.bbox[0] <= l.size * 1.6;
  const cx = (l: Span) => (l.bbox[0] + l.bbox[2]) / 2;
  // 欄的中線用目前成員的平均（有注音假名的字，本字會往旁邊讓一點）
  const cols: { mid: number; size: number; n: number; members: Span[] }[] = [];
  for (const l of spans) {
    if (!cell(l)) continue;
    const c = cols.find(g => Math.abs(g.size - l.size) <= 0.1 * l.size && Math.abs(g.mid - cx(l)) < 0.3 * l.size);
    if (c) { c.mid = (c.mid * c.n + cx(l)) / (c.n + 1); c.n++; c.members.push(l); }
    else cols.push({ mid: cx(l), size: l.size, n: 1, members: [l] });
  }
  const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
  const runs: Span[][] = [];
  for (const { members: c } of cols) {
    c.sort((a, b) => a.origin[1] - b.origin[1]);
    let g: Span[] = [];
    const flush = () => {
      // 直書是中日韓文字：表格裡一格一個數字、上下排得很密的欄不算
      const text = [...g.map(l => l.text.trim()).join("")];
      const wide = g.length >= 2 && g[1].origin[1] - g[0].origin[1] > 1.3 * g[0].size;
      const prose = !wide || text.some(ch => /[\p{Script=Hiragana}\p{Script=Katakana}\u3001\u3002\uff0c\uff1a\u300c\u300d]/u.test(ch));
      if (g.length >= 3 && prose && text.filter(ch => CJK.test(ch)).length >= 0.6 * text.length) runs.push(g);
      g = [];
    };
    for (const l of c) {
      const prev = g.at(-1);
      if (prev) {
        const d = l.origin[1] - prev.origin[1], d0 = g.length >= 2 ? g[1].origin[1] - g[0].origin[1] : d;
        // 直書裡的數字（「12」「6」），前後多留約 0.2 字級的空
        const latin = !CJK.test(l.text.trim()) || !CJK.test(prev.text.trim());
        if (!(d > 0.85 * l.size && d < 1.5 * l.size && Math.abs(d - d0) <= Math.max(0.6, 0.08 * d0, latin ? 0.25 * l.size : 0))) flush();
      }
      g.push(l);
    }
    flush();
  }
  return runs;
}

/**
 * 直書的一行：新字一個個由上往下疊在原本的中線上（每個字當成一「行」交給 writeLines，行距＝字距、各自置中）。
 * 往下排到下一段字或頁面正文底邊為止；放不下丟 overflow（介面會建議縮小字級：字距跟著字級縮）
 */
export function applyVerticalEdit(this: PdfEditorEngine, i: number, lineId: number, req: EditRequest): EditPlan {
  const line = this.getLines(i)[lineId];
  const v = line.vertical!;
  const { spans } = this.loadSpans(i);
  const cells = line.spanIds.map(id => spans[id]);
  const nw = [...req.text.replace(/\s/g, "")];
  const old = line.chars.map(c => c.ch);
  const size = req.size ?? line.size;
  const ratio = size / line.size, step = v.step * ratio;
  // 只重寫改到的字起到這一行結尾：前面沒改的字留在原位；後面沒改的字照原本的格子（「12」兩個數字一格、數字前後多留的空）往上或往下移
  let p = 0, q = 0;
  if (req.size === undefined && req.color === undefined) {
    while (p < old.length && p < nw.length && old[p] === nw[p]) p++;
    while (q < old.length - p && q < nw.length - p && old[old.length - 1 - q] === nw[nw.length - 1 - q]) q++;
  }
  // 對齊到格子的邊界（不拆開「12」這種一格兩個字）
  const cellStart: number[] = [];
  { let k = 0; for (const c of cells) { cellStart.push(k); k += [...c.text].filter(ch => ch.trim()).length; } }
  let firstCell = cells.length;
  for (let k = 0; k < cells.length; k++) if (cellStart[k + 1] === undefined ? p < old.length : p < cellStart[k + 1]) { firstCell = k; break; }
  p = firstCell < cells.length ? cellStart[firstCell] : old.length;
  let tailCell = cells.length;
  for (let k = cells.length - 1; k >= firstCell; k--) { if (cellStart[k] >= old.length - q) tailCell = k; else break; }
  q = tailCell < cells.length ? old.length - cellStart[tailCell] : 0;
  if (p + q > old.length) q = old.length - p;
  const mid = nw.slice(p, nw.length - q);
  let tail = cells.slice(tailCell);
  // 換掉的字數和格子數一樣（後面的字不用移）：後面的字不動
  if (ratio === 1 && tail.length && mid.length === tailCell - firstCell && cells.slice(firstCell, tailCell).every(c => [...c.text].filter(ch => ch.trim()).length === 1)) {
    const at = firstCell < cells.length ? cells[firstCell].origin[1] : 0;
    if (Math.abs((tail[0].origin[1] - at) - mid.length * v.step) < 0.3) tail = [];
  }
  const rewrite = cells.slice(firstCell, tail.length ? cells.length : tailCell);
  if (!mid.length && !tail.length && !rewrite.length) return { source: "original", exact: true, missing: [] };
  // 每一格的文字與基線（相對第一個重寫的格子）
  const firstBase = firstCell < cells.length
    ? cells[firstCell].origin[1]
    : cells[cells.length - 1].origin[1] + v.step;
  const scale = (y: number) => firstBase + (y - firstBase) * ratio;
  const texts: string[] = mid.slice();
  const ys: number[] = mid.map((_, k) => k * step);
  const tailStart = mid.length * step;
  for (const c of tail) {
    texts.push([...c.text].filter(ch => ch.trim()).join(""));
    ys.push(tailStart + (scale(c.origin[1]) - scale(tail[0].origin[1])));
  }
  const top = firstCell < cells.length ? Math.min(...rewrite.map(c => c.bbox[1])) : cells[cells.length - 1].bbox[3];
  const origRect: Rect = rewrite.length
    ? [Math.min(...rewrite.map(c => c.bbox[0])), top, Math.max(...rewrite.map(c => c.bbox[2])), Math.max(...rewrite.map(c => c.bbox[3]))]
    : [line.bbox[0], top, line.bbox[2], top];
  const ref = cells[Math.min(firstCell, cells.length - 1)];
  const base0 = firstCell < cells.length ? top + (ref.origin[1] - ref.bbox[1]) * ratio : firstBase;
  if (!texts.length) {
    // 刪到行尾：只擦掉
    this.writeLines(i, { origin: [v.cx, base0], dir: line.dir, bbox: origRect, orig: origRect, bg: req.bg, bgChosen: req.bgChosen, lineHeight: step, maxSize: size, push: false, pushRight: false, own: rewrite.map(c => c.id), added: 0, column: { cx: v.cx, size: line.size } }, []);
    this.record(true, i, lineId, req, { text: line.text, bbox: [...line.bbox] as Rect });
    return { source: "original", exact: true, missing: [] };
  }
  const { plan, visual } = this.resolveLineGroup(i, lineId, texts.join("\n"), { size: req.size, color: req.color });
  this.requireFonts(plan);
  // 往下可以排到哪裡：同一欄下方別段字的上緣，或頁面正文的底邊（至少到原本的底）
  const own = new Set(line.spanIds);
  const body = spans.filter(sp => sp.text.trim());
  let limit = Math.max(line.bbox[3], ...body.map(sp => sp.bbox[3]));
  for (const sp of body) {
    if (own.has(sp.id) || sp.bbox[1] < top - 0.5) continue;
    // 擋在下面：和這一行左右重疊超過這一行寬度的 4 成（旁邊一欄稍微凸過來的字不算；
    // 注音假名往下加長，碰到旁邊本文的字就算）
    const w = line.bbox[2] - line.bbox[0];
    const over = Math.min(sp.bbox[2], line.bbox[2]) - Math.max(sp.bbox[0], line.bbox[0]);
    if (over > w * 0.4) limit = Math.min(limit, sp.bbox[1] - 0.5);
  }
  const descent = (line.bbox[3] - cells[cells.length - 1].origin[1]) * ratio;
  const bottom = base0 + ys[ys.length - 1] + descent;
  const lineTop = line.bbox[1];
  if (bottom > limit + 0.5) {
    // 整行的長度（從這一行的頂端算），縮小字級的建議照這個比例
    const need = bottom - lineTop, avail = limit - lineTop;
    // 縮小字級時整行都重寫（「12」這種一格兩個字會拆成兩格），長度和現在這樣只重寫一段的算法不同：
    // 直接算整行重寫時剛好放得下的字級（長度和字級成正比），介面照這個數字建議，按一次就放得下
    const head = cells[0].origin[1] - cells[0].bbox[1], foot = line.bbox[3] - cells[cells.length - 1].origin[1];
    const full = head + (nw.length - 1) * v.step + foot;
    const fit = full > 0 ? Math.floor(line.size * Math.min(1, avail / full) * 10) / 10 : 0;
    throw new EngineError("overflow", `新文字長 ${need.toFixed(1)} pt，超過這一行能用的 ${avail.toFixed(1)} pt`, { width: Math.round(need * 10) / 10, available: Math.round(avail * 10) / 10, ...(fit > 0 ? { fit } : {}) });
  }
  const widths = visual.map(runs => runs.reduce((w, r) => w + r.width, 0));
  const half = Math.max((origRect[2] - origRect[0]) / 2, ...widths.map(w => w / 2));
  const bbox: Rect = [v.cx - half, top, v.cx + half + 0.5, Math.max(origRect[3], bottom)];
  const origL = { text: line.text, bbox: [...line.bbox] as Rect };
  const n = visual.length;
  this.writeLines(i, {
    origin: [v.cx, base0], dir: line.dir, bbox, orig: origRect, bg: req.bg, bgChosen: req.bgChosen, lineHeight: n > 1 ? ys[n - 1] / (n - 1) : step, ys, maxSize: size,
    push: false, pushRight: false, own: rewrite.length ? rewrite.map(c => c.id) : line.spanIds, xs: widths.map(w => -w / 2), added: 0,
    column: { cx: v.cx, size: line.size },
  }, visual);
  this.record(true, i, lineId, req, origL);
  return plan;
}
