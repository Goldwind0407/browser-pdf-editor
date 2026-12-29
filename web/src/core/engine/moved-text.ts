/**
 * 搬動的文字（往下推、往右推）寫回去時，每個字留在原本的位置上。
 * 以前整段照字型的字寬重寫：左右對齊的段落每一行的空白本來有撐開或壓縮，推下去之後右邊變得不整齊，
 * 「[12]」的 [ 和 12 之間多出一塊空白（那是另一段，從原本的位置開始）（第十四輪，論文實測）。
 * 連字（fi、fl）也用原本的連字字形寫，不拆成兩個字。
 * 斜放、旋轉的字（Canva 貼紙上轉了角度的「-50%」）照原本的角度寫；以前一往下推就變成正的。
 */
import type * as mupdf from "mupdf";
import type { PdfEditorEngine } from "../engine";
import { LIGATURES, ZERO_WIDTH } from "./text";
import { type PaintAt, samePaint } from "./text-paint";
import type { MovedText, PdfFontInfo, Run, Span, SubsetCandidate, TextPaint } from "./types";

/** 字框左下角、右下角在文字方向上的位置：差多少就是字寬 */
type Along = (q: mupdf.Quad) => number;
const along = ([dx, dy]: [number, number]): { left: Along; right: Along } => ({ left: q => q[4] * dx + q[5] * dy, right: q => q[6] * dx + q[7] * dy });

/** 直書用的字型（字碼對照表的名稱以 V 結尾、或自己寫了 WMode 1）：字本來就會往下排，不能再轉方向 */
function writesDown(info: PdfFontInfo): boolean {
  const enc = info.ref.resolve().get("Encoding");
  return enc.isName() ? /(^|-)V$/.test(enc.asName()) : info.type0 && enc.isDictionary() && enc.get("WMode").asNumber() === 1;
}

/** 搬動時要照著寫的方向：橫排的（和直書字型的）不用另外設 */
function movedDir(e: PdfEditorEngine, i: number, s: Span): [number, number] | undefined {
  if (Math.abs(s.dir[0] - 1) < 0.01 && Math.abs(s.dir[1]) < 0.01) return undefined;
  const info = e.matchPdfFont(e.pageFonts(i), s.fontName);
  return info && writesDown(info) ? undefined : s.dir;
}

/** 從第 k 個字開始的連字：抽出來是好幾個字、只有第一個有寬度。回傳連字的字與佔幾個字 */
function ligatureAt(chars: string[], widths: number[], k: number): [string, number] | null {
  let n = 1;
  while (k + n < chars.length && widths[k + n] < 0.01) n++;
  const lig = n > 1 ? LIGATURES[chars.slice(k, k + n).join("")] : undefined;
  return lig ? [lig, n] : null;
}

/** 寫這個字的字碼：寬度要和頁面上的一樣。同一個字有好幾個字碼、寬度不同時（數字有兩種寬度的字型），挑一樣寬的 */
function codeOf(e: PdfEditorEngine, c: SubsetCandidate, ch: string, size: number, width: number): string | undefined {
  if (!e.subsetHas(c, ch)) return undefined;
  const best = c.info.toUnicode.get(ch)!;
  if (/\s/.test(ch)) return best;
  return [best, ...(c.info.otherCodes?.get(ch) ?? [])].find(code => Math.abs(e.charWidth(c, code, ch, size) - width) <= 0.02 * size);
}

/** 照原本位置寫的一段（畫法中途改變就分段，接著寫）；有哪個字寫不了、或字寬和字型的不一樣（橫向縮放）就回傳 null，照原本的做法寫 */
function placedRuns(e: PdfEditorEngine, i: number, s: Span, paintAt?: PaintAt): Run[] | null {
  const { quads, origins } = e.loadSpans(i), q = quads[s.id], o = origins[s.id], chars = [...s.text];
  if (!q || q.length !== chars.length) return null;
  const info = e.matchPdfFont(e.pageFonts(i), s.fontName);
  if (!info?.embedded || writesDown(info)) return null;
  const { left, right } = along(s.dir), widths = q.map(b => right(b) - left(b));
  const c = { info, font: e.fontFileOf(e.pageFonts(i), info, s.fontName, e.loadSpans(i).fonts[s.id]) };
  // 位置照字的原點：斜著畫的字和正的空白在同一段時，字框左下角差了傾斜的那一點
  const at = (k: number) => o[k][0] * s.dir[0] + o[k][1] * s.dir[1], x0 = at(0);
  const out: Run[] = [];
  let parts: (string | number)[] = [], hex = "", pen = 0, from = 0, paint: TextPaint | undefined;
  const flush = () => {
    if (!hex) return;
    const tj = parts.some(p => typeof p === "number") ? parts.map(p => (typeof p === "number" ? String(p) : `<${p}>`)).join(" ") : undefined;
    out.push({ makeRef: () => info.ref, hex, width: pen - from, ...(tj ? { tj } : {}), ...(paint ? { paint } : {}) });
    parts = []; hex = ""; from = pen;
  };
  for (let k = 0; k < chars.length; k++) {
    const lig = ligatureAt(chars, widths, k), ch = lig?.[0] ?? chars[k];
    if (ZERO_WIDTH.test(ch)) continue;
    const code = codeOf(e, c, ch, s.size, widths[k]);
    if (code === undefined) { if (/\s/.test(ch)) continue; return null; }
    const w = e.charWidth(c, code, ch, s.size), x = at(k) - x0;
    // 空白看不出畫法，跟著前面的字
    const p = /\s/.test(ch) ? paint : paintAt?.(o[k]);
    if (!samePaint(p, paint)) { flush(); paint = p; }
    if (lig) k += lig[1] - 1;
    const shift = x - pen;
    // TJ 的數字是千分之一字級，正的往左；小於 0.002 em 的誤差不寫（看不出來，也不會累積：每次都從原位算）
    if (Math.abs(shift) > 0.002 * s.size) { parts.push(-Math.round(shift / s.size * 10000) / 10); pen = x; }
    const last = parts[parts.length - 1];
    if (typeof last === "string") parts[parts.length - 1] = last + code; else parts.push(code);
    hex += code; pen += w;
  }
  flush();
  return out.length ? out : null;
}

/** 一段要搬動的文字：照原本的位置、方向、畫法。用原字型寫不出來就回傳 null（不能搬） */
export function movedText(e: PdfEditorEngine, i: number, s: Span, paintAt?: PaintAt): MovedText | null {
  const r = e.resolveLine(i, s.id, s.text, s.size);
  if (!(r.plan.source === "standard" || (r.plan.source === "original" && !r.plan.missing.length))) return null;
  const paint = paintAt?.(s.inkOrigin ?? s.origin);
  const runs = placedRuns(e, i, s, paintAt) ?? r.runs.map(run => (paint ? { ...run, paint } : run));
  return { origin: s.origin, dir: movedDir(e, i, s), runs: runs.map(run => ({ ...run, size: s.size, color: s.color, slant: s.slant })) };
}
