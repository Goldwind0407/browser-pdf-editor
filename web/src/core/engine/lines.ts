/** 引擎方法：整行編輯（把同一行的區塊合成一行、搜尋反白範圍、換行、套用整行修改） */
import { columnBreak, sideBySideColumns } from "./column-layout";
import { cellBreaks } from "./table-cells";
import { isCondensed } from "./write-layout";
import type { PdfEditorEngine } from "../engine";
import { NO_START, letterCount, mergePlans, needsShaping, scriptError, unsupportedPlan } from "./text";
import { type EditPlan, type EditRequest, EngineError, LINE_HEIGHT, type RGB, type Rect, type Span, type StyledRun, type TextLine } from "./types";

// ---------------- 整行編輯 ----------------
const isHorizontal = (dir: [number, number]) => Math.abs(dir[0] - 1) < 0.01 && Math.abs(dir[1]) < 0.01;
/** 判斷並排的欄用：一行的起點、右緣、基線、字級 */
const columnLine = (m: Span[]) => ({ x: m[0].origin[0], right: Math.max(...m.map(s => s.bbox[2])), base: m[0].origin[1], size: m[0].size });

/**
 * 把同一行、彼此很近的區塊合成一行（例如「保密 CONFIDENTIAL」中英文用不同字型被拆開）。
 * 回傳的 TextLine 與 Span 欄位相同，介面可以共用；樣式欄位取第一段。
 */
export function getLines(this: PdfEditorEngine, i: number): TextLine[] {
  const cached = this.lineCache.get(i);
  if (cached) return cached;
  const { spans } = this.loadSpans(i);
  // 直書的字先挑出來（各自一欄、由上往下疊），其餘照順序併成橫排的行：同一高度、隔壁欄的字不會被併成一行
  const runs = this.verticalRuns(spans);
  const runOf = new Map<number, Span[]>();
  for (const g of runs) for (const s of g) runOf.set(s.id, g);
  const groups: { members: Span[]; vertical?: true }[] = [];
  for (const s of spans) {
    const run = runOf.get(s.id);
    if (run) {
      if (run[0] === s || !groups.some(g => g.members === run)) {
        if (!groups.some(g => g.members === run)) groups.push({ members: run, vertical: true });
      }
      continue;
    }
    const g = groups.at(-1);
    const last = g && !g.vertical ? g.members.at(-1) : undefined;
    if (g && last && this.sameLine(last, s)) g.members.push(s);
    else groups.push({ members: [s] });
  }
  // 表格裡靠得很近的兩格被併成一行：從下一格切開（見 table-cells.ts）
  splitCells(groups);
  // 並排的兩欄靠得太近、同一個高度的字被併成一行：從右邊那一欄的左緣切開（見 column-layout.ts）
  const cols = sideBySideColumns(groups.filter(g => !g.vertical && isHorizontal(g.members[0].dir)).map(g => columnLine(g.members)));
  const cut = !cols.length ? groups : groups.flatMap(g => {
    const k = g.vertical || !isHorizontal(g.members[0].dir) ? -1 : columnBreak(cols, g.members.map(m => m.origin[0]), g.members[0].origin[1], g.members[0].size);
    return k > 0 ? [{ members: g.members.slice(0, k) }, { members: g.members.slice(k) }] : [g];
  });
  const out = cut.map(({ members, vertical }, id): TextLine => {
    if (vertical) {
      const first = members[0];
      const steps = members.slice(1).map((x, k) => x.origin[1] - members[k].origin[1]).sort((p, q) => p - q);
      const bbox: Rect = [Math.min(...members.map(x => x.bbox[0])), Math.min(...members.map(x => x.bbox[1])), Math.max(...members.map(x => x.bbox[2])), Math.max(...members.map(x => x.bbox[3]))];
      const chars = members.flatMap(m => [...m.text].filter(ch => ch.trim()).map(ch => ({ ch, span: m.id })));
      return {
        ...first, id, text: chars.map(c => c.ch).join(""), bbox, chars, spanIds: members.map(m => m.id),
        vertical: { step: steps[steps.length >> 1], cx: (bbox[0] + bbox[2]) / 2 }, symbol: undefined,
      };
    }
    const first = members[0];
    const chars: { ch: string; span: number; sep?: true }[] = [];
    members.forEach((m, k) => {
      if (k > 0) {
        // 兩段之間有明顯空隙（0.2 字寬以上；Canva 用約 0.24 字寬的空隙代替空白）、但都沒有空白字元 → 補一個空白，讓使用者看得出是分開的字
        const prev = members[k - 1];
        const along = (p: [number, number]) => p[0] * first.dir[0] + p[1] * first.dir[1];
        const prevEnd = Math.max(along([prev.bbox[0], prev.bbox[1]]), along([prev.bbox[2], prev.bbox[1]]), along([prev.bbox[0], prev.bbox[3]]), along([prev.bbox[2], prev.bbox[3]]));
        const gap = along(m.origin) - prevEnd;
        // 字級不同時用小的那個算（44 pt 特價後面接 20 pt 原價，中間 6 pt 是明顯的空格）
        if (gap > 0.2 * Math.min(prev.size, m.size) && !/\s$/.test(prev.text) && !/^\s/.test(m.text)) chars.push({ ch: " ", span: prev.id, sep: true });
      }
      for (const ch of m.text) chars.push({ ch, span: m.id });
    });
    const bbox: Rect = [
      Math.min(...members.map(m => m.bbox[0])), Math.min(...members.map(m => m.bbox[1])),
      Math.max(...members.map(m => m.bbox[2])), Math.max(...members.map(m => m.bbox[3])),
    ];
    // 字型、粗細等樣式取字最多的那段：「• 內文」這種行，第一段是項目符號（Symbol 字型），介面用它顯示編輯框英文會變希臘字母
    const main = members.reduce((b, m) => (letterCount(m.text) > letterCount(b.text) ? m : b), first);
    const look = { fontName: main.fontName, baseFont: main.baseFont, realName: main.realName, bold: main.bold, italic: main.italic, kind: main.kind, weight: main.weight, color: main.color };
    return { ...first, ...look, id, text: chars.map(c => c.ch).join(""), bbox, spanIds: members.map(m => m.id), chars, symbol: members.every(m => m.symbol) ? true : undefined };
  });
  this.lineCache.set(i, out);
  return out;
}

/**
 * 一個區塊（或整行，line = true）裡第 start 個字起、len 個字在頁面上的範圍（以字為單位，不是 UTF-16）：
 * 搜尋結果的反白用。照每個字實際的位置算，全形、半形混排或字距拉開時也對得上
 */
export function textRanges(this: PdfEditorEngine, i: number, queries: { id: number; start: number; len: number }[], line: boolean): (Rect | null)[] {
  const { boxes } = this.loadSpans(i);
  const lines = line ? this.getLines(i) : null;
  return queries.map(({ id, start, len }) => {
    let list: (Rect | null)[];
    if (lines) {
      const l = lines.find(x => x.id === id);
      if (!l) return null;
      const seen = new Map<number, number>();
      list = l.chars.map(c => {
        if (c.sep) return null;
        const n = seen.get(c.span) ?? 0;
        seen.set(c.span, n + 1);
        return boxes[c.span]?.[n] ?? null;
      });
    } else list = boxes[id] ?? [];
    const got = list.slice(start, start + len).filter((b): b is Rect => !!b);
    if (!got.length) return null;
    return [Math.min(...got.map(b => b[0])), Math.min(...got.map(b => b[1])), Math.max(...got.map(b => b[2])), Math.max(...got.map(b => b[3]))];
  });
}

/** 表格的列：併在一起的兩格拆開（直接改 groups） */
function splitCells(groups: { members: Span[]; vertical?: true }[]) {
  const flat = groups.filter(g => !g.vertical && isHorizontal(g.members[0].dir));
  if (!flat.some(g => g.members.length > 1)) return;
  const breaks = cellBreaks(flat.map(g => g.members.map(m => ({ x: m.origin[0], right: m.bbox[2], base: m.origin[1], size: m.size, text: m.text }))));
  flat.forEach((g, k) => {
    if (!breaks[k].length) return;
    const at = [0, ...breaks[k], g.members.length];
    groups.splice(groups.indexOf(g), 1, ...at.slice(1).map((e, j) => ({ members: g.members.slice(at[j], e) })));
  });
}

/** 兩個區塊是否在同一行而且靠得夠近（表格裡分開的欄位不算） */
export function sameLine(this: PdfEditorEngine, a: Span, b: Span): boolean {
  if (Math.abs(a.dir[0] - b.dir[0]) > 0.01 || Math.abs(a.dir[1] - b.dir[1]) > 0.01) return false;
  const across = (p: [number, number]) => -p[0] * a.dir[1] + p[1] * a.dir[0];
  const along = (p: [number, number]) => p[0] * a.dir[0] + p[1] * a.dir[1];
  const size = Math.max(a.size, b.size);
  if (Math.abs(across(a.origin) - across(b.origin)) > 0.35 * size) return false;
  // 斜著畫的字，字框頂邊凸出到下一段的起點之後：扣掉凸出的部分，量到字的底邊（「斜體 Italic」不會被拆成兩行）
  const aEnd = Math.max(along([a.bbox[0], a.bbox[1]]), along([a.bbox[2], a.bbox[3]]), along([a.bbox[2], a.bbox[1]]), along([a.bbox[0], a.bbox[3]])) -
    (a.slant ?? 0) * Math.abs(across([a.bbox[0], a.bbox[3]]) - across([a.bbox[0], a.bbox[1]]));
  const gap = along(b.origin) - aEnd;
  return gap >= -1 && gap <= Math.max(4, size * 1.2);
}

/** 修改後每個字沿用哪個原區塊的樣式：沒改到的字沿用原樣式，新插入的字沿用前一個字（開頭則用後一個字） */
export function styleNewText(this: PdfEditorEngine, line: TextLine, text: string, page?: number): number[] {
  const a = line.chars.map(c => c.ch), b = [...text];
  const n = a.length, m = b.length;
  // 最長共同子序列（行內文字通常很短，O(n×m) 足夠）
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--)
    L[x][y] = a[x] === b[y] ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
  const style = new Array<number>(m).fill(-1);
  for (let x = 0, y = 0; x < n && y < m;) {
    if (a[x] === b[y]) { style[y] = line.chars[x].span; x++; y++; }
    else if (L[x + 1][y] >= L[x][y + 1]) x++;
    else y++;
  }
  // 新插入的字：優先沿用「同一種文字（中日韓 / 其他）」的鄰近區塊樣式，
  // 例如在中文後面打「!」要用這一行裡英文字型的區塊，否則中文子集字型通常沒有半形標點
  const cjk = (ch: string) => /[ᄀ-ᇿ⺀-鿿가-힣豈-﫿＀-￯]/.test(ch);
  // 一個區塊可能同時有中日韓字與英數字（「粗體 Bold text」）：兩種都算
  const scriptOf = new Map<number, Set<boolean>>();
  for (const c of line.chars) if (!/\s/.test(c.ch)) { let set = scriptOf.get(c.span); if (!set) scriptOf.set(c.span, set = new Set()); set.add(cjk(c.ch)); }
  const sameScript = (span: number, ch: string) => !scriptOf.has(span) || /\s/.test(ch) || scriptOf.get(span)!.has(cjk(ch));
  // 原字型（含同家族其他子集）寫得出這個字的區塊優先：
  // 例如項目符號（Symbol 字型）旁邊改字母、中文字型區塊旁邊改數字，不應該被分到寫不出來的字型
  const memo = new Map<string, boolean>();
  const can = (span: number, ch: string) => {
    if (page === undefined || /\s/.test(ch)) return false;
    const key = `${span}|${ch}`;
    let v = memo.get(key);
    if (v === undefined) {
      try { v = this.originalRuns(page, span, ch, 1).missing.length === 0; } catch { v = false; }
      memo.set(key, v);
    }
    return v;
  };
  for (let y = 0; y < m; y++) {
    if (style[y] >= 0) continue;
    const prev = [...style.slice(0, y)].reverse().find(v => v >= 0);
    const next = style.slice(y + 1).find(v => v >= 0);
    const nearby = [prev, next].filter((v): v is number => v !== undefined);
    // 同一行其他區塊要樣式相同（粗細、斜體、斜著畫）才借用：粗體「Bold」後面加的 r 不能借旁邊斜體區塊的字型
    const { spans } = this.loadSpans(page ?? 0);
    const look = (v: number) => { const x = spans[v]; return x ? `${x.bold}|${x.italic}|${!!x.slant}|${x.weight}` : ""; };
    const want = nearby.length ? look(nearby[0]) : null;
    const alike = line.spanIds.filter(v => want === null || page === undefined || look(v) === want);
    const order = [...new Set([...nearby, ...alike])];
    style[y] = order.find(v => can(v, b[y]))
      ?? nearby.find(v => sameScript(v, b[y]))
      ?? alike.find(v => scriptOf.has(v) && sameScript(v, b[y]))
      ?? line.spanIds.find(v => scriptOf.has(v) && sameScript(v, b[y]))
      ?? nearby[0] ?? line.spanIds[0];
  }
  return style;
}

/** 整行：依每個字沿用的樣式分段，各段用該區塊的字型邏輯決定字型 */
export function resolveLineGroup(this: PdfEditorEngine, i: number, lineId: number, text: string, override: { size?: number; color?: RGB }) {
  const line = this.getLines(i)[lineId];
  if (!line) throw new EngineError("no-span", "找不到這一行");
  const { spans } = this.loadSpans(i);
  const style = this.styleNewText(line, text, i);
  const chars = [...text];
  const visual: StyledRun[][] = [[]];
  const plans: EditPlan[] = [];
  const weights: number[] = [];
  const segs: string[] = [];
  let k = 0;
  while (k < chars.length) {
    if (chars[k] === "\n" || chars[k] === "\r") { if (chars[k] === "\n") visual.push([]); k++; continue; }
    let e = k;
    while (e < chars.length && style[e] === style[k] && chars[e] !== "\n" && chars[e] !== "\r") e++;
    const s = spans[style[k]];
    const size = override.size ?? s.size, color = override.color ?? s.color;
    const seg = chars.slice(k, e).join("");
    const r = this.resolveLine(i, s.id, seg, size);
    plans.push(r.plan);
    weights.push(letterCount(seg));
    segs.push(seg);
    visual.at(-1)!.push(...r.runs.map(run => ({ ...run, size: size * (run.scale ?? 1), color, slant: s.slant })));
    k = e;
  }
  return { line, plan: mergePlans(plans, weights, segs), visual };
}

/**
 * 依寬度自動換行：回傳插入換行後的文字。量字用套用時同一套字型與字級，和實際寫入的寬度一致。
 * 中日韓文字任何字之間都能斷（行首不放「，。」等標點，前一個字一起帶下去）；其他文字在空白處斷，單字比整行還長才從中間斷。
 * line = true：整行編輯（id 是行的編號）；size 省略＝原字級。
 */
export function wrapText(this: PdfEditorEngine, i: number, id: number, text: string, width: number, opts: { size?: number; line?: boolean; block?: boolean } = {}): string {
  if (opts.block) {
    // 整段編輯：段落由引擎自己重排（不先插換行）；只有一行的照整行換行
    const b = this.getBlocks(i)[id];
    if (!b) throw new EngineError("no-span", "找不到這一段");
    return b.para ? text : this.wrapText(i, b.lineIds[0], text, width, { size: opts.size, line: true });
  }
  if (opts.line && this.getLines(i)[id]?.vertical) return text; // 直書：一個字一格往下排，不換行
  const measure = (t: string): number => {
    if (!t) return 0;
    if (opts.line) return this.resolveLineGroup(i, id, t, { size: opts.size }).visual[0].reduce((w, r) => w + r.width, 0);
    const s = this.loadSpans(i).spans[id];
    if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
    return this.resolveLine(i, id, t, opts.size ?? s.size).runs.reduce((w, r) => w + r.width, 0);
  };
  const fits = (cs: string[]) => measure(cs.join("")) <= width + 0.5;
  const cjk = (ch: string | undefined) => !!ch && /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/.test(ch);
  const space = (ch: string | undefined) => !!ch && /\s/.test(ch);
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let rest = [...para];
    if (!rest.length || fits(rest)) { out.push(para); continue; }
    while (rest.length) {
      if (fits(rest)) { out.push(rest.join("")); break; }
      // 放得下的最多字數（至少一個字）
      let lo = 1, hi = rest.length - 1, n = 1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits(rest.slice(0, mid))) { n = mid; lo = mid + 1; } else hi = mid - 1; }
      let cut = n;
      // 拉丁文字：退到這個單字前面的空白
      if (!space(rest[n]) && !cjk(rest[n]) && !cjk(rest[n - 1])) {
        let k = n;
        while (k > 0 && !space(rest[k - 1]) && !cjk(rest[k - 1])) k--;
        if (k > 0) cut = k;
      }
      while (cut > 1 && cut < rest.length && NO_START.test(rest[cut])) cut--;
      out.push(rest.slice(0, cut).join("").replace(/\s+$/, ""));
      rest = rest.slice(cut);
      while (space(rest[0])) rest.shift();
    }
  }
  return out.join("\n");
}

export function planLineEdit(this: PdfEditorEngine, i: number, lineId: number, text: string): EditPlan {
  const single = this.singleSpanEdit(i, lineId, { text });
  if (single) { const p = this.planEdit(i, single.spanId, single.text); if (p.exact) return p; }
  if (needsShaping(text, this.getLines(i)[lineId]?.text ?? "")) return unsupportedPlan();
  return this.resolveLineGroup(i, lineId, text, {}).plan;
}

/** 套用整行修改：req.size / req.color 有給才統一覆蓋，否則每段保留原本的字級與顏色 */
/**
 * 整行編輯時，如果只改到其中一個區塊（例如表格裡的一格），就只重寫那個區塊：其他區塊留在原位置。
 * 否則整行重寫會把各格之間的空隙壓成一個空白，後面的格子全部往左移、欄位對不齊。
 * 改到兩個以上區塊、改字級／顏色、換行時回傳 null（照整行處理）。
 */
export function singleSpanEdit(this: PdfEditorEngine, i: number, lineId: number, req: EditRequest): { spanId: number; text: string; bbox: Rect; origin?: [number, number] } | null {
  if (req.size !== undefined || req.color !== undefined || req.offset || req.text.includes(String.fromCharCode(10))) return null;
  const line = this.getLines(i)[lineId];
  if (!line || line.spanIds.length < 2) return null;
  const old = line.chars, nw = [...req.text];
  if (old.map(c => c.ch).join("") === req.text) return null;
  // 直書：只有字數不變（換掉某一格的字）才能只重寫那一格；字數變了整行往下重排
  if (line.vertical && nw.length !== old.length) return null;
  let p = 0;
  while (p < old.length && p < nw.length && old[p].ch === nw[p]) p++;
  let so = old.length, sn = nw.length;
  while (so > p && sn > p && old[so - 1].ch === nw[sn - 1]) { so--; sn--; }
  // 改動範圍屬於哪個區塊；純插入時跟前一個字（在行首就跟後一個字）
  const changed = old.slice(p, so);
  if (changed.some(c => c.sep)) return null;
  let owner: number;
  if (changed.length) {
    owner = changed[0].span;
    if (changed.some(c => c.span !== owner)) return null;
  } else {
    const before = old[p - 1], after = old[p];
    const pick = before && !before.sep ? before : after && !after.sep ? after : null;
    if (!pick) return null;
    owner = pick.span;
  }
  const idx = old.map((c, k) => (c.span === owner && !c.sep ? k : -1)).filter(k => k >= 0);
  const ms = idx[0], me = idx[idx.length - 1] + 1;
  if (p < ms || so > me) return null;
  const text = nw.slice(ms, me + (sn - so)).join("");
  if (!text.trim()) return null;
  const { spans } = this.loadSpans(i);
  const span = spans[owner];
  if (!span) return null;
  // 可用寬度：到下一個區塊開始前（最後一個區塊就到整行範圍的右邊）
  const order = line.spanIds;
  const nextId = order[order.indexOf(owner) + 1];
  // 後一段緊接著（同一串文字，例如 Canva 每個中文字各是一段）、而且字數變了：只重寫這一段會在中間留洞或擠到後面，改成整行重寫
  const next = nextId !== undefined ? spans[nextId] : undefined;
  if (next && [...text].length !== [...span.text].length && next.bbox[0] - span.bbox[2] < 0.3 * Math.max(span.size, next.size)) return null;
  const right = nextId !== undefined && spans[nextId] ? spans[nextId].bbox[0] - 0.5 : Math.max(span.bbox[2], req.bbox?.[2] ?? line.bbox[2]);
  const bbox: Rect = [span.bbox[0], span.bbox[1], Math.max(span.bbox[2], right), span.bbox[3]];
  // 旁邊的區塊和這個範圍重疊（斜著畫的字，字框頂邊凸出到隔壁）：只塗這一段會把隔壁的字一起刪掉，改成整行重寫
  const prevId = order[order.indexOf(owner) - 1];
  const prev = prevId !== undefined ? spans[prevId] : undefined;
  if ((prev && prev.bbox[2] > bbox[0] + 0.5) || (next && next.bbox[0] < bbox[2] - 0.5)) return null;
  // 區塊開頭的空白是 MuPDF 用來表示間距的（寬度跟真的空白不同）：不重寫它，從第一個字原本的位置開始
  const lead = /^\s+/.exec(span.text)?.[0] ?? "";
  if (lead && span.inkOrigin && text.startsWith(lead) && text.slice(lead.length).trim())
    return { spanId: owner, text: text.slice(lead.length), bbox, origin: span.inkOrigin };
  return { spanId: owner, text, bbox };
}

export function applyLineEdit(this: PdfEditorEngine, i: number, lineId: number, req: EditRequest): EditPlan {
  // 只改到一格、而且那一格的原字型寫得出來 → 只重寫那一格（其他格不動）
  const single = this.singleSpanEdit(i, lineId, req);
  if (single && this.planEdit(i, single.spanId, single.text).exact) return this.applyEdit(i, single.spanId, { ...req, text: single.text, bbox: single.bbox, origin: single.origin });
  if (needsShaping(req.text, this.getLines(i)[lineId]?.text ?? "")) throw scriptError();
  if (this.getLines(i)[lineId]?.vertical) return this.applyVerticalEdit(i, lineId, req);
  // 字距拉開的標題（「早 鳥 票」）：字之間的空白是看間距補上的，不是真的空白字元。照原字距寫的時候拿掉，
  // 不然空白也算一格、再加一次字距，字距變兩倍
  const ln = this.getLines(i)[lineId];
  if (ln && ln.chars.some(c => c.sep) && !ln.chars.some(c => !c.sep && /\s/.test(c.ch)) && this.letterSpacing(i, ln.spanIds) > 0)
    req = { ...req, text: req.text.replace(/(\S) (?=\S)/g, "$1") };
  const { line, plan, visual } = this.resolveLineGroup(i, lineId, req.text, { size: req.size, color: req.color });
  this.requireFonts(plan);
  const maxSize = Math.max(...visual.flat().map(r => r.size), line.size);
  const origL = { text: line.text, bbox: [...line.bbox] as Rect };
  // 整行都是同一種陰影（Canva 標題）：陰影一起重寫
  const lineSpans = line.spanIds.map(id => this.loadSpans(i).spans[id]);
  const sh = lineSpans[0]?.shadow;
  const shadow = sh && lineSpans.every(o => o.shadow && o.shadow.dx === sh.dx && o.shadow.dy === sh.dy) ? sh : undefined;
  const letter = this.letterFor(i, line.spanIds, req.text, req.size ? req.size / line.size : 1);
  const center = req.bbox && Math.abs(req.bbox[0] - line.bbox[0]) > 0.5 ? undefined : this.centerOf(i, line.bbox, line.spanIds);
  this.writeLines(i, { origin: line.origin, dir: line.dir, bbox: req.bbox ?? line.bbox, orig: line.bbox, bg: req.bg, bgChosen: req.bgChosen, lineHeight: req.lineHeight ?? maxSize * LINE_HEIGHT, maxSize, push: req.pushDown && !req.offset, shift: req.offset, pushRight: req.pushRight !== false, shadow, own: line.spanIds, letter, center, condensed: () => isCondensed(this.resolveLineGroup(i, lineId, line.text, {}).visual[0], line.bbox[2] - line.origin[0]) }, visual);
  this.record(true, i, lineId, req, origL);
  return plan;
}
