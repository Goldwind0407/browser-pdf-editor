/** 寫字前的排位（不動文件）：新字從哪裡開始、範圍多大、要不要往右或往下推；放不下時在這裡丟錯 */
import type { PdfEditorEngine } from "../engine";
import { needsRoom } from "./para-growth";
import { pushDistance } from "./push-room";
import { DESCENT, EngineError, type MovedRight, type RGB, type Rect, type StyledRun } from "./types";

type Pt = [number, number];

/** writeLines 要寫的一段：位置、原本的範圍、底色、每一行的排法 */
export interface WriteJob {
  origin: Pt; dir: Pt; bbox: Rect; orig: Rect; bg?: RGB; bgChosen?: boolean; lineHeight: number; maxSize: number; push?: boolean; shift?: Pt;
  /** 沒勾往下推、但下方有空位：照 push 寫進空位，下方內容一定不動 */
  stay?: boolean;
  /** 原檔是不是把字距壓得比字型窄（Word、「列印成 PDF」常見）；省略＝不知道 */
  condensed?: () => boolean;
  /** 段落重排：每一行起點相對 origin 沿文字方向的位移（首行縮排）、每一行的字距（Tc，左右對齊用） */
  xs?: number[]; tc?: number[];
  /** 每一行有幾個字距（Tc）把這一行撐寬了：量這一行實際寫到哪裡（補底色、塗除範圍）要算進去 */
  tcGaps?: number[];
  /** 每一行基線相對 origin 往下的距離（省略＝lineHeight × 行號）：直書保留原本的字距（數字前後多留的空） */
  ys?: number[];
  /** 比原本多出幾行（決定要不要往下推、推多少）；省略 = 行數 − 1（原本是一行） */
  added?: number;
  /** 最後一行的基線比原本低多少（往下推就推這麼多）；省略 = added × lineHeight。字級放大時比較多，見 paraGrowth */
  grow?: number;
  /** 寬度已經排好（段落重排）：稍微超出就壓縮，不丟 overflow */
  fit?: boolean;
  /** 單行變寬時，同一行緊接在後面的東西一起往右移 */
  pushRight?: boolean;
  /** 原字有陰影（Span.shadow）：同樣的字照偏移與顏色先寫一層在下面；刪字與底色範圍涵蓋陰影 */
  shadow?: { dx: number; dy: number; color: RGB };
  /** 這次要改的是哪幾格（span id）：其他格的字就算疊在範圍裡也不刪（clearOfNeighbours） */
  own?: number[];
  /** 原字有固定的字距（標題拉開字距）：每個字後面多 tc pt；counts＝每一行幾個字（算寬度用：最後一個字後面的不算） */
  letter?: { tc: number; counts: number[] };
  /** 置中的一行：mid＝中心 x，min／max＝新字可以排到的左右界（頁面正文的左右邊） */
  center?: { mid: number; min: number; max: number };
  /** 直書的一欄：中線 x 與字級（刪字範圍左右避開旁邊的注音假名） */
  column?: { cx: number; size: number };
}

/** 原檔常把字距壓得比字型寬度略窄：超出這個比例以內就水平壓縮，肉眼看不出來 */
const SQUEEZE = 1.06;

export const isHorizontal = (dir: Pt) => Math.abs(dir[0] - 1) < 0.01 && Math.abs(dir[1]) < 0.01;
const proj = (p: Pt, v: Pt) => p[0] * v[0] + p[1] * v[1];
const cornersOf = (b: Rect): Pt[] => [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]];
/** 範圍加上偏移後的同一塊，兩塊合起來（陰影也要涵蓋） */
export const shiftRect = (r: Rect, d: { dx: number; dy: number }): Rect => [Math.min(r[0], r[0] + d.dx), Math.min(r[1], r[1] + d.dy), Math.max(r[2], r[2] + d.dx), Math.max(r[3], r[3] + d.dy)];

const runsWidth = (runs: StyledRun[]) => runs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0);
/** 原本的字照字型量，比頁面上實際的寬度寬：原檔把字距壓窄了 */
export const isCondensed = (runs: { width: number; pre?: number }[] | undefined, actual: number) => !!runs && runs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) > actual * 1.005 + 0.1;
/** 固定字距讓第 k 行多出來的寬度（最後一個字後面的不算） */
const letterWidth = (g: WriteJob, k: number) => (g.letter ? g.letter.tc * Math.max(0, (g.letter.counts[k] ?? 0) - 1) : 0);

/**
 * 單行的左右位置：
 * - 置中的一行（論文標題下的作者、單位）：新字照原本的中心排，變長變短都還是置中，不往右延伸。
 * - 新字比原本的位置寬（壓縮 6% 也放不下），而且後面緊接著別的東西 → 那些東西右移（right），範圍延伸到新字的右端。
 */
export function placeLine(e: PdfEditorEngine, i: number, g: WriteJob, lines: StyledRun[][]): { origin: Pt; bbox: Rect; right: MovedRight | null } {
  const { origin, bbox } = g;
  if (lines.length !== 1 || g.shift || g.fit || !isHorizontal(g.dir)) return { origin, bbox, right: null };
  if (g.center) {
    const w = runsWidth(lines[0]) + letterWidth(g, 0);
    const x0 = g.center.mid - w / 2;
    if (x0 >= g.center.min - 0.5 && x0 + w <= g.center.max + 0.5)
      return { origin: [x0, origin[1]], bbox: [Math.min(bbox[0], x0), bbox[1], Math.max(bbox[2], x0 + w + 0.5), bbox[3]], right: null };
    // 置中放不下：不改成往右延伸（整行偏到右邊、超出正文的右邊界），照置中能用的寬度說放不下，
    // 縮小字級的建議照這個寬度算，一次就放得下
    const avail = 2 * Math.min(g.center.mid - g.center.min, g.center.max - g.center.mid);
    throw new EngineError("overflow", `新文字寬 ${w.toFixed(1)} pt，置中只能排 ${avail.toFixed(1)} pt`, { width: Math.round(w * 10) / 10, available: Math.floor(avail * 10) / 10 });
  }
  if (g.pushRight) {
    const w = runsWidth(lines[0]) + (g.xs?.[0] ?? 0) + letterWidth(g, 0);
    if (w > (g.orig[2] - origin[0]) * SQUEEZE + 0.5) {
      const right = e.captureRight(i, g.orig, origin[0] + w - g.orig[2], g.maxSize, w, origin[0]);
      if (right) return { origin, bbox: [bbox[0], bbox[1], Math.max(g.orig[2], origin[0] + w + 0.5), bbox[3]], right };
    }
    const wider = widenIntoSpace(e, i, g, w);
    if (wider) return { origin, bbox: wider, right: null };
  }
  return { origin, bbox, right: null };
}

/**
 * 新字只比原本寬一點點（6% 以內）、右邊是空的：範圍跟著變寬，不壓縮。以前一律壓進原本的寬度，
 * 字級欄從 12 變成 11.9，同一行每改一次就再小一點（第十四輪，Duet）。
 * 原檔本來就把字距壓窄的（condensed）照舊壓縮，才和旁邊的字一樣；使用者自己縮小了範圍也照舊。
 */
function widenIntoSpace(e: PdfEditorEngine, i: number, g: WriteJob, w: number): Rect | null {
  const { origin, bbox, orig } = g;
  if (w <= bbox[2] - origin[0] || bbox[2] < orig[2] - 0.5 || !g.condensed || g.condensed()) return null;
  try {
    const r = e.captureRight(i, orig, origin[0] + w - orig[2], g.maxSize, w, origin[0]);
    if (r && !r.boxes.length) return [bbox[0], bbox[1], Math.max(bbox[2], origin[0] + w + 0.5), bbox[3]];
  } catch (err) { if (!(err instanceof EngineError)) throw err; }
  return null;
}

export interface LineWidths {
  /** 每一行的寬度；hscale：放進範圍要水平壓縮的比例 */
  widths: number[]; hscale: number[];
  /** 最右端（相對 origin，含首行縮排）、最左的起點 */
  width: number; minOff: number;
}
/** 量每一行的寬度，決定要壓縮多少；超出 6% 就丟 overflow（段落重排過的只壓縮） */
export function measureLines(g: WriteJob, lines: StyledRun[][], origin: Pt, bbox: Rect): LineWidths {
  const off = (k: number) => g.xs?.[k] ?? 0;
  // 在頁面座標量範圍：沿文字方向（寬）
  const available = Math.max(...cornersOf(bbox).map(c => proj(c, g.dir))) - proj(origin, g.dir);
  const widths = lines.map((runs, k) => runsWidth(runs) + letterWidth(g, k) + (g.tc?.[k] ?? 0) * (g.tcGaps?.[k] ?? 0));
  // 每一行的右端（相對 origin）：首行縮排的行可用寬度比較少
  const width = Math.max(...widths.map((w, k) => w + off(k)));
  // 原檔常把字距壓得比字型寬度略窄（Word、「列印成 PDF」），照字型寬度算會多出 1–4%：
  // 超出 6% 以內就把該行水平壓縮放進範圍，超過才算放不下
  const hscale = widths.map((w, k) => { const av = available - off(k); return w > av + 0.5 ? Math.max(0, av) / w : 1; });
  const worst = widths.reduce((b, w, k) => (w - (available - off(k)) * SQUEEZE > b.over ? { over: w - (available - off(k)) * SQUEEZE, k } : b), { over: 0.5, k: -1 });
  if (worst.k >= 0 && !g.fit) {
    const w = widths[worst.k], av = available - off(worst.k);
    throw new EngineError("overflow", `新文字寬 ${w.toFixed(1)} pt，超過範圍 ${av.toFixed(1)} pt。請加大範圍或縮小字級`,
      { width: Math.round(w * 10) / 10, available: Math.round(av * 10) / 10 });
  }
  return { widths, hscale, width, minOff: Math.min(0, ...lines.map((_, k) => off(k))) };
}

/**
 * 多出來的行放哪裡：下方有空位（例如段落之間的空行）就直接寫進去、範圍往下延伸；放不下才把下方內容往下推（pushBy）。
 * 超出頁面底部丟 push-overflow；不推、範圍又不夠高丟 overflow-height。
 */
export function fitDown(e: PdfEditorEngine, i: number, g: WriteJob, n: number, origin: Pt, bbox: Rect, m: LineWidths): { bbox: Rect; pushBy: number } {
  const added = g.added ?? n - 1;
  const grow = g.grow ?? added * g.lineHeight;
  // 沒有多行但字級放大：最後一行還是會往下移，勾了往下推就要讓出空間
  if (!needsRoom({ added, grow }) || (added <= 0 && !g.push)) return { bbox, pushBy: 0 };
  const { dir, lineHeight } = g;
  const down: Pt = [-dir[1], dir[0]];
  let pushBy = 0;
  if (g.push) {
    const xs: Pt = [Math.min(origin[0] + m.minOff, g.orig[0], bbox[0]), Math.max(origin[0] + m.width, g.orig[2], bbox[2])];
    pushBy = pushDistance(e, i, { cutY: g.orig[3], xs: [xs[0], xs[1]], origin, n, lh: lineHeight, maxSize: g.maxSize, dir, added, grow }, g.stay);
    if (pushBy === 0) {
      // 不推：範圍往下延伸到新的最後一行（那裡是空的），底色與刪字範圍跟著涵蓋
      const lastBottom = origin[1] + (n - 1) * lineHeight + g.maxSize * DESCENT;
      bbox = [bbox[0], bbox[1], bbox[2], Math.max(bbox[3], Math.ceil(lastBottom * 10) / 10)];
    }
  }
  // 新的最後一行不能超出頁面：下方沒有東西可推時範圍會直接往下延伸，超出頁面底部的字等於不見了
  const last = proj(origin, down) + (n - 1) * lineHeight + g.maxSize * DESCENT;
  const edge = Math.max(...cornersOf(e.requireDoc().loadPage(i).getBounds() as Rect).map(c => proj(c, down)));
  if (last > edge + 0.5) throw new EngineError("push-overflow", `新的行會超出頁面底部 ${(last - edge).toFixed(1)} pt`, { extra: Math.ceil((last - edge) * 10) / 10 });
  // 不往下推時，最後一行的下緣也要在範圍內，否則新行會蓋到範圍外、而那裡的舊內容不會被清掉
  const have = Math.max(...cornersOf(bbox).map(c => proj(c, down)));
  if (!pushBy && last > have + 0.5) {
    throw new EngineError("overflow-height", `多行文字需要把範圍往下再加大 ${(last - have).toFixed(1)} pt`,
      { extra: Math.ceil((last - have) * 10) / 10, bottom: Math.ceil(last * 10) / 10 });
  }
  return { bbox, pushBy };
}
