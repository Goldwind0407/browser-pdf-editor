/** 編輯器：尋找與取代 */
import type { Rect, Span, TextBlock } from "../../core/engine";
import { displayScale, loadPage } from "./file";
import { cancelInline, commitInline, inlineEl, openInline, select, settle } from "./inline";
import { showEditor } from "./panel";
import { renderOverlay } from "./side";
import { blockMode, engine, S } from "./state";
import { $, h, status, t } from "./ui";

// ---------------- 尋找與取代（Ctrl+F）----------------
// 頁面是畫出來的圖，瀏覽器內建的尋找讀不到：攔下 Ctrl+F，在整份文件（每一頁的文字區塊）裡找。
// 取代走一般改字的流程（開編輯框、套用），所以同樣會盡量沿用原字型、缺字時下載替代字型、放不下時提示。
/** start：在 text 裡的位置（UTF-16）；match：實際對到的字（字距拉開的字中間有補的空白）；rect：反白範圍 */
export interface FindHit {
  page: number; id: number; text: string; origin: [number, number]; bbox: Rect; start: number; match: string; rect: Rect | null;
  /** 跨好幾行的結果（字距拉開、每個字各自一行的標題）：每一行各一段 */
  parts?: FindPart[];
}
interface FindPart { id: number; text: string; origin: [number, number]; bbox: Rect; start: number; match: string }
/**
 * 同一條基線上、彼此距離不遠的好幾行（Canva 字距拉開的標題「早 鳥 票」每個字各自一行）。
 * 只回傳兩行以上的組；照左到右排。
 */
function baselineRows(list: Span[]): Span[][] {
  const flat = list.filter(s => s.text.trim() && Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0).sort((a, b) => a.origin[1] - b.origin[1] || a.origin[0] - b.origin[0]);
  const rows: Span[][] = [];
  for (const s of flat) {
    const row = rows.find(r => Math.abs(r[0].origin[1] - s.origin[1]) < 1 && Math.abs(r[0].size - s.size) < 0.5);
    if (row) row.push(s); else rows.push([s]);
  }
  const out: Span[][] = [];
  for (const r of rows) {
    r.sort((a, b) => a.origin[0] - b.origin[0]);
    // 中間空太遠（另一欄）就斷開
    let cur: Span[] = [r[0]];
    for (let k = 1; k < r.length; k++) {
      if (r[k].bbox[0] - cur[cur.length - 1].bbox[2] > r[k].size * 4) { if (cur.length > 1) out.push(cur); cur = []; }
      cur.push(r[k]);
    }
    if (cur.length > 1) out.push(cur);
  }
  return out;
}
/** 跨行的結果：把一組同基線的行接起來找，只留至少跨兩行的 */
function rowHits(page: number, row: Span[], q: string): FindHit[] {
  const starts: number[] = [];
  let joined = "";
  for (const s of row) { starts.push(joined.length); joined += s.text; }
  const out: FindHit[] = [];
  for (const [start, match] of matchesIn(joined, q)) {
    const end = start + match.length;
    const parts: FindPart[] = [];
    row.forEach((s, k) => {
      const a = Math.max(start, starts[k]), b = Math.min(end, starts[k] + s.text.length);
      if (b <= a) return;
      const sub = s.text.slice(a - starts[k], b - starts[k]);
      if (sub.trim()) parts.push({ id: s.id, text: s.text, origin: s.origin, bbox: s.bbox, start: a - starts[k], match: sub });
    });
    if (parts.length < 2) continue;
    const bbox: Rect = [Math.min(...parts.map(p => p.bbox[0])), Math.min(...parts.map(p => p.bbox[1])), Math.max(...parts.map(p => p.bbox[2])), Math.max(...parts.map(p => p.bbox[3]))];
    const p0 = parts[0];
    out.push({ page, id: p0.id, text: p0.text, origin: p0.origin, bbox, start: p0.start, match, rect: null, parts });
  }
  return out;
}
export let hits: FindHit[] = [];
export let hitIndex = -1;
export let findQuery = "";

export const findBar = $("#findBar"), findInput = $<HTMLInputElement>("#findInput"), replaceInput = $<HTMLInputElement>("#replaceInput");
const norm = (x: string) => x.toLowerCase();

let searchSeq = 0;
export async function runSearch(): Promise<void> {
  const q = findInput.value;
  // 每次搜尋用自己的清單，只有最新的一次寫回 hits：
  // 打字後的延遲搜尋還沒跑完又按「全部取代」（會再搜一次）時，兩次的結果不會加在一起（同一處被算兩次）
  const seq = ++searchSeq;
  findQuery = q;
  hits = []; hitIndex = -1;
  const out: FindHit[] = [];
  if (!q) { updateFindCount(); renderHits(); return; }
  for (let p = 0; p < S.pageCount; p++) {
    if (S.pageCount > 20 && p % 10 === 0) status(t.searching(p + 1, S.pageCount));
    const list: Span[] = S.lineMode ? await engine.getLines(p) : await engine.getSpans(p);
    const found: FindHit[] = [];
    for (const it of list) {
      for (const [start, match] of matchesIn(it.text, q)) {
        found.push({ page: p, id: it.id, text: it.text, origin: it.origin, bbox: it.bbox, start, match, rect: null });
      }
    }
    for (const row of baselineRows(list)) found.push(...rowHits(p, row, q));
    found.sort((a, b) => a.origin[1] - b.origin[1] || a.bbox[0] - b.bbox[0]);
    // 反白照每個字實際的位置（全形、半形混排時依字數比例估會偏一格）；跨行的結果每一段各量一次再合起來
    if (found.length) {
      const cp = (s: string) => [...s].length;
      const queries = found.flatMap(f => (f.parts ?? [f]).map(x => ({ id: x.id, start: cp(x.text.slice(0, x.start)), len: cp(x.match) })));
      const rects = await engine.textRanges(p, queries, S.lineMode);
      let k = 0;
      for (const f of found) {
        const rs = (f.parts ?? [f]).map(() => rects[k++]);
        f.rect = rs.every(Boolean) ? [Math.min(...rs.map(r => r![0])), Math.min(...rs.map(r => r![1])), Math.max(...rs.map(r => r![2])), Math.max(...rs.map(r => r![3]))] : null;
      }
      out.push(...found);
    }
    if (seq !== searchSeq) return; // 使用者又改了搜尋字、或有更新的搜尋
  }
  if (seq !== searchSeq) return;
  hits = out;
  if (S.pageCount > 20) status("");
  S.findDirty = false;
  // 從目前這一頁開始
  hitIndex = hits.findIndex(h => h.page >= S.pageIndex);
  if (hitIndex < 0 && hits.length) hitIndex = 0;
  updateFindCount();
  if (hitIndex >= 0) await showHit();
  else renderHits(); // 沒找到（例如全部取代完）：清掉舊的反白
}
/**
 * 一段文字裡所有找到的位置（不分大小寫）。搜尋字沒有空白時，也比對拿掉空白的版本：
 * 字距拉開的標題（Canva 常見）讀出來是「S A L E」，搜「SALE」也要找得到
 */
function matchesIn(text: string, q: string): [number, string][] {
  const out = new Map<number, string>();
  const hay = norm(text), nq = norm(q);
  if (!nq) return [];
  for (let k = hay.indexOf(nq); k >= 0; k = hay.indexOf(nq, k + Math.max(1, q.length))) out.set(k, text.slice(k, k + q.length));
  if (!/\s/u.test(q) && /\S\s+\S/u.test(text)) {
    // 每個非空白字在原文中的位置（UTF-16），以及在拿掉空白後字串中的位置
    const at: number[] = [], cat: number[] = [];
    let pos = 0, compact = "";
    for (const ch of text) {
      if (!/\s/u.test(ch)) { at.push(pos); cat.push(compact.length); compact += ch; }
      pos += ch.length;
    }
    const ch = norm(compact);
    for (let k = ch.indexOf(nq); k >= 0; k = ch.indexOf(nq, k + Math.max(1, q.length))) {
      const a = cat.indexOf(k), b = cat.findIndex(v => v >= k + nq.length);
      if (a < 0) continue;
      const start = at[a], end = b < 0 ? text.length : at[b];
      // 結尾不要帶到下一個字前面的空白
      const match = text.slice(start, end).replace(/\s+$/u, "");
      if (![...out].some(([s, m]) => start < s + m.length && s < start + match.length)) out.set(start, match);
    }
  }
  return [...out].sort((x, y) => x[0] - y[0]);
}
/** 換檔：搜尋字、結果、反白都清掉（不帶到下一個檔） */
export function resetFind() {
  S.findTimer && clearTimeout(S.findTimer);
  findInput.value = ""; replaceInput.value = "";
  findQuery = ""; hits = []; hitIndex = -1; S.findDirty = true;
  findBar.hidden = true;
  updateFindCount();
  renderHits();
}
function updateFindCount() {
  const el = $("#findCount");
  el.textContent = !findInput.value ? "" : hits.length ? t.findCount(hitIndex + 1, hits.length) : t.findNone;
  el.classList.toggle("none", !!findInput.value && !hits.length);
  for (const id of ["findPrev", "findNext", "replaceOne", "replaceAll"]) $<HTMLButtonElement>(`#${id}`).disabled = !hits.length;
}
/** 在頁面上標出這一頁的搜尋結果（字的位置依字數比例估算），目前這一個用不同顏色 */
export function renderHits() {
  document.querySelectorAll("#pageBox .find-hit").forEach(e => e.remove());
  if (findBar.hidden || !findQuery) return;
  const scale = displayScale();
  hits.forEach((hh, k) => {
    if (hh.page !== S.pageIndex) return;
    let [x0, y0, x1, y1] = hh.bbox;
    if (hh.rect) [x0, y0, x1, y1] = hh.rect;
    else {
      // 找不到每個字的位置：依字數比例估算
      const n = [...hh.text].length || 1, s = [...hh.text.slice(0, hh.start)].length, len = [...hh.match].length;
      [x0, x1] = [x0 + (x1 - x0) * (s / n), x0 + (x1 - x0) * Math.min(1, (s + len) / n)];
    }
    const el = h("div", { class: "find-hit" + (k === hitIndex ? " current" : "") });
    Object.assign(el.style, { left: `${x0 * scale - 1}px`, top: `${y0 * scale - 1}px`, width: `${(x1 - x0) * scale + 2}px`, height: `${(y1 - y0) * scale + 2}px` });
    $("#pageBox").append(el);
  });
}
async function showHit() {
  const hh = hits[hitIndex];
  if (!hh) return;
  if (hh.page !== S.pageIndex) { await settle(); S.pageIndex = hh.page; S.selected = null; await loadPage(); }
  updateFindCount();
  renderHits();
  const scale = displayScale(), wrap = $("#canvasWrap");
  const top = hh.bbox[1] * scale, left = hh.bbox[0] * scale;
  if (top < wrap.scrollTop + 40 || top > wrap.scrollTop + wrap.clientHeight - 80) wrap.scrollTo({ top: Math.max(0, top - wrap.clientHeight / 3), behavior: "smooth" });
  if (left < wrap.scrollLeft || left > wrap.scrollLeft + wrap.clientWidth - 40) wrap.scrollTo({ left: Math.max(0, left - 40), behavior: "smooth" });
}
export async function stepHit(d: number) {
  if (S.findDirty || findInput.value !== findQuery) { await runSearch(); return; }
  if (!hits.length) return;
  hitIndex = (hitIndex + d + hits.length) % hits.length;
  await showHit();
}
export function openFind(focusReplace = false) {
  findBar.hidden = false;
  // Ctrl+H：還沒有要找的字時先停在「尋找」，填好了才跳到「取代為」
  const el = focusReplace && findInput.value ? replaceInput : findInput;
  el.focus(); el.select();
  if (findInput.value && (S.findDirty || findInput.value !== findQuery)) runSearch();
  else renderHits();
}
export function closeFind() { findBar.hidden = true; renderHits(); }

/** 把一筆搜尋結果所在的那一行換成新文字（走一般改字流程）；成功回傳 true */
export async function replaceHit(hh: FindHit | FindPart & { page: number }, from: string, to: string, count = 1): Promise<boolean> {
  await settle();
  if (hh.page !== S.pageIndex) { S.pageIndex = hh.page; S.selected = null; await loadPage(); }
  // 套用後行的編號可能改變：用文字與位置找回同一行
  const near = (x: Span) => x.text === hh.text && Math.abs(x.origin[0] - hh.origin[0]) < 1 && Math.abs(x.origin[1] - hh.origin[1]) < 1;
  let s: Span | undefined, base = 0;
  if (blockMode()) {
    // 整段模式：搜尋是一行一行找的，取代時改那一行所在的段落（從那一行在段落裡的位置開始找）
    const ls = await engine.getLines(S.pageIndex);
    const line = ls.find(x => x.id === hh.id && x.text === hh.text) ?? ls.find(near);
    const b = line && (S.spans as TextBlock[]).find(x => x.lineIds.includes(line.id));
    if (b && line) {
      s = b;
      if (b.para) base = [...b.text].slice(0, b.para.starts[b.lineIds.indexOf(line.id)]).join("").length;
    }
  } else s = S.spans.find(x => x.id === hh.id && x.text === hh.text) ?? S.spans.find(near);
  if (!s) return false;
  // 從這一筆的位置開始換 count 處（全部取代時同一行的幾處一次換完：換了一處，這一行的文字就變了，其他幾筆找不回來）
  const all = matchesIn(s.text, from);
  const from0 = base + (hh.start > 0 ? Math.max(0, hh.start - 2) : 0);
  let picked = all.filter(([st]) => st >= from0).slice(0, count);
  if (!picked.length) picked = all.slice(0, count);
  if (!picked.length) return false;
  let next = s.text;
  for (const [st, m] of [...picked].reverse()) next = next.slice(0, st) + to + next.slice(st + m.length);
  await select(s);
  openInline(s);
  if (!inlineEl) return false;
  inlineEl.value = next;
  inlineEl.dispatchEvent(new Event("input"));
  await commitInline();
  if (inlineEl) { cancelInline(); return false; } // 套用失敗（放不下、缺字）：維持原樣
  S.findDirty = true;
  return true;
}

/** 取代完成：已經套用了，不要留著選取（側邊的「套用修改」會讓人以為還沒完成） */
export function deselectAfterReplace() {
  S.selected = null;
  showEditor(null);
  renderOverlay();
}

/**
 * 跨行的結果（字距拉開、每個字各自一行）：新字和原字一樣多時，一個字換一個字，各自留在原位；
 * 字數不同時沒辦法排，不換（回傳 "count"，說明原因）
 */
export async function replaceParts(hh: FindHit, to: string): Promise<true | false | "count"> {
  const isText = (ch: string) => !/\s/u.test(ch);
  const want = [...to].filter(isText);
  const have = hh.parts!.reduce((n, p) => n + [...p.match].filter(isText).length, 0);
  if (want.length !== have) return "count";
  let k = 0;
  const plan = hh.parts!.map(p => ({ p, to: [...p.match].map(ch => (isText(ch) ? want[k++] : ch)).join("") }));
  let ok = true;
  // 由右往左換：每一行各自獨立，順序不影響位置
  for (const { p, to: t2 } of plan.reverse()) if (t2 !== p.match && !(await replaceHit({ ...p, page: hh.page }, p.match, t2))) ok = false;
  return ok;
}
