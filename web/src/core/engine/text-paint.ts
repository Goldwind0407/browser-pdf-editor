/**
 * 頁面上的字原本怎麼畫：填色（一般）、描邊、填色＋描邊（LibreOffice、Word 沒有粗體字型時的仿粗體）、看不見（掃描檔的 OCR 文字）。
 * 搬動文字時要照樣寫回去；以前一律填色，往下推之後粗體變細、OCR 的隱藏文字變成一條條黑塊（第十四輪）。
 */
import * as mupdf from "mupdf";
import { toRGB } from "./geom";
import type { TextPaint } from "./types";

export type PaintAt = (p: readonly number[]) => TextPaint | undefined;
interface Callbacks {
  fillText?(text: mupdf.Text, ctm: mupdf.Matrix): void;
  strokeText?(text: mupdf.Text, stroke: mupdf.StrokeState, ctm: mupdf.Matrix, cs: unknown, color: number[]): void;
  ignoreText?(text: mupdf.Text, ctm: mupdf.Matrix): void;
}
interface Seen { fill?: true; stroke?: { width: number; color: TextPaint["color"] } }

/** 頁面上沒有描邊、也沒有隱藏的字（大多數文件）就回傳 undefined，不必逐字記 */
export function textPaints(page: mupdf.Page): PaintAt | undefined {
  let special = false;
  run(page, { strokeText() { special = true; }, ignoreText() { special = true; } });
  if (!special) return undefined;
  const seen = new Map<string, Seen>(), key = (x: number, y: number) => `${x},${y}`;
  const note = (text: mupdf.Text, ctm: mupdf.Matrix, set: (s: Seen) => void) => text.walk({
    showGlyph(_f: mupdf.Font, trm: mupdf.Matrix) {
      const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4], y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
      const k = key(Math.round(x * 10), Math.round(y * 10)), s = seen.get(k) ?? {};
      set(s); seen.set(k, s);
    },
  });
  run(page, {
    fillText(text, ctm) { note(text, ctm, s => { s.fill = true; }); },
    strokeText(text, stroke, ctm, _cs, color) {
      const width = stroke.getLineWidth() * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])), rgb = toRGB([...color]);
      note(text, ctm, s => { s.stroke = { width, color: rgb }; });
    },
    ignoreText(text, ctm) { note(text, ctm, () => {}); },
  });
  return ([x, y]) => {
    const cx = Math.round(x * 10), cy = Math.round(y * 10);
    for (const dx of [0, -1, 1]) for (const dy of [0, -1, 1]) {
      const s = seen.get(key(cx + dx, cy + dy));
      if (!s) continue;
      if (s.stroke) return { mode: s.fill ? 2 : 1, ...s.stroke };
      return s.fill ? undefined : { mode: 3, width: 0, color: [0, 0, 0] };
    }
    return undefined;
  };
}

function run(page: mupdf.Page, callbacks: Callbacks) {
  const dev = new mupdf.Device(callbacks as unknown as ConstructorParameters<typeof mupdf.Device>[0]);
  try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); dev.destroy?.(); }
}
export const samePaint = (a?: TextPaint, b?: TextPaint) => a?.mode === b?.mode && Math.abs((a?.width ?? 0) - (b?.width ?? 0)) < 0.01 && String(a?.color) === String(b?.color);
