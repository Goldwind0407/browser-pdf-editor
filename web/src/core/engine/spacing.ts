/** 引擎方法：原文的字距、置中位置，以及新文字要用的字距 */
import type { PdfEditorEngine } from "../engine";
import type { Rect } from "./types";

/**
 * 原字的字距：水平的一段、至少 3 個字，每兩個字之間多出來的空隙都差不多（±0.5 pt）而且明顯（> 0.05 個字級）
 * → 回傳那個空隙（pt），沒有就 0。Word、LibreOffice「字元間距加寬」的標題（每個字後面多 12 pt）
 */
export function letterSpacing(this: PdfEditorEngine, i: number, ids: number[]): number {
  const { spans, boxes } = this.loadSpans(i);
  const own = ids.map(id => spans[id]).filter(Boolean);
  if (!own.length || own.some(s => Math.abs(s.dir[1]) > 0.01 || s.dir[0] < 0)) return 0;
  const bs = ids.flatMap(id => (boxes[id] ?? []).filter(b => b[2] > b[0])).sort((a, b) => a[0] - b[0]);
  if (bs.length < 3) return 0;
  const gaps = bs.slice(1).map((b, k) => b[0] - bs[k][2]);
  const sorted = [...gaps].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
  const size = Math.max(...own.map(s => s.size));
  if (med <= Math.max(0.5, size * 0.05) || gaps.some(g => Math.abs(g - med) > 0.5)) return 0;
  return med;
}

/**
 * 這一行是置中排的嗎：上下有別的行和它中心相同（±1.5 pt）、起點不同（論文的作者、單位一組組置中），
 * 而且沒有別的行和它起點相同（段落的行左邊對齊、起點相同）。
 * 回傳中心與新字可以排到的左右界：頁面正文的左右邊，且不碰到同一條基線上的別段字
 */
export function centerOf(this: PdfEditorEngine, i: number, bbox: Rect, ids: number[]): { mid: number; min: number; max: number } | undefined {
  const { spans } = this.loadSpans(i);
  const own = new Set(ids);
  const base = spans[ids[0]]?.origin[1];
  if (base === undefined) return undefined;
  const body = spans.filter(s => s.text.trim() && Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0);
  const others = body.filter(s => !own.has(s.id) && Math.abs(s.origin[1] - base) > 1);
  const cx = (bbox[0] + bbox[2]) / 2;
  if (others.some(s => Math.abs(s.bbox[0] - bbox[0]) < 1)) return undefined;
  if (!others.some(s => Math.abs((s.bbox[0] + s.bbox[2]) / 2 - cx) < 1.5 && Math.abs(s.bbox[0] - bbox[0]) > 2 && Math.abs(s.origin[1] - base) < 60)) return undefined;
  let min = Math.min(...body.map(s => s.bbox[0])), max = Math.max(...body.map(s => s.bbox[2]));
  for (const s of body) {
    if (own.has(s.id) || Math.abs(s.origin[1] - base) > 1) continue;
    if (s.bbox[2] <= bbox[0] + 0.5) min = Math.max(min, s.bbox[2] + 2);
    else if (s.bbox[0] >= bbox[2] - 0.5) max = Math.min(max, s.bbox[0] - 2);
  }
  return { mid: cx, min, max };
}

/** 改字時沿用原字距：字級改了就照比例 */
export function letterFor(this: PdfEditorEngine, i: number, ids: number[], text: string, ratio: number): { tc: number; counts: number[] } | undefined {
  const tc = this.letterSpacing(i, ids) * ratio;
  return tc > 0 ? { tc, counts: text.split(/\r?\n/).map(l => [...l].length) } : undefined;
}
