/**
 * 往下推多少。下方空位夠就不推；但不能緊貼著下一段：段落 12 → 14 pt 剛好放得下時，和下一段的距離比段落裡的行距還小，
 * 看起來像同一段（第十四輪，Duet）。原本有段距的，至少留 1.1 行，差多少就推多少；推不動（頁面滿了、有圖片擋著）才照舊緊貼著寫。
 */
import type { PdfEditorEngine } from "../engine";
import { DESCENT, EngineError } from "./types";

/** 字頂離基線多高（字級的倍數） */
const ASCENT = 0.9;

/**
 * 下一段文字的基線至少要離新的最後一行多遠（pt）。was：原本離多遠；lh：新的行距。
 * 下一行的字比較大時（next 是它的字級，size 是新字的），字頂比較高，要多留到兩行的字不碰在一起
 */
export const minGap = (was: number, lh: number, keepSpace: boolean, { size, next } = { size: 0, next: 0 }) =>
  keepSpace && was > 1.1 * lh ? Math.max(1.1 * lh, size * DESCENT + next * ASCENT) : 0.9 * lh;

export interface PushJob {
  /** 切線（原本範圍的下緣）、新文字左右佔的範圍、第一行的起點 */
  cutY: number; xs: [number, number]; origin: [number, number];
  /** 新文字幾行、行距、最大字級、多了幾行、最後一行往下移多少 */
  n: number; lh: number; maxSize: number; dir: [number, number]; added: number; grow: number;
}

/** stay：沒勾「往下推」，只看放不放得下 */
export function pushDistance(e: PdfEditorEngine, i: number, j: PushJob, stay = false): number {
  const amount = (keepSpace: boolean) => e.pushAmount(i, j.cutY, j.xs, j.origin, j.n, j.lh, j.maxSize, j.dir, j.added, j.grow, keepSpace);
  const tight = amount(false);
  if (tight > 0 || stay) return tight;
  const roomy = amount(true);
  if (!roomy) return 0;
  try { e.captureBelow(i, j.cutY, roomy, j.dir, j.xs); return roomy; } catch (err) {
    if (err instanceof EngineError && err.code.startsWith("push-")) return 0;
    throw err;
  }
}
