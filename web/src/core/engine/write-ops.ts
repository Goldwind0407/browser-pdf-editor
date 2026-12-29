/** 把要寫的東西變成 PDF 內容串流的指令（純字串，不動文件） */
import * as mupdf from "mupdf";
import { concat, toRGB } from "./geom";
import { pdfColor } from "./pdf-color";
import { showOp } from "./text";
import type { MovedImage, MovedPath, MovedText, PathClip, RGB, StyledRun } from "./types";
import type { WriteJob } from "./write-layout";

type Pt = [number, number];
export const num = (v: number) => v.toFixed(3);

/** 頁面座標（左上原點）→ PDF 座標；d＝文字方向在 PDF 座標的單位向量 */
export interface PageSpace { inv: mupdf.Matrix; d: Pt }
export const pageSpace = (page: mupdf.PDFPage, dir: Pt): PageSpace => turned(mupdf.Matrix.invert(page.getTransform()), dir);
/** 同一頁、另一個文字方向 */
function turned(inv: mupdf.Matrix, dir: Pt): PageSpace {
  // 只取線性部分
  const dx = dir[0] * inv[0] + dir[1] * inv[2], dy = dir[0] * inv[1] + dir[1] * inv[3];
  const len = Math.hypot(dx, dy) || 1;
  return { inv, d: [dx / len, dy / len] };
}
export const toPdf = ({ inv }: PageSpace, p: Pt): Pt => [p[0] * inv[0] + p[1] * inv[2] + inv[4], p[0] * inv[1] + p[1] * inv[3] + inv[5]];
/** 頁面座標的兩個對角 → PDF 的 x y 寬 高 */
export function pdfBox(s: PageSpace, r: readonly number[]): [number, number, number, number] {
  const a = toPdf(s, [r[0], r[3]]), b = toPdf(s, [r[2], r[1]]);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
}
/** 頁面座標的多邊形 → 路徑（沒有收尾的 h） */
export const polygonOps = (s: PageSpace, points: Pt[]) => points.map((c, k) => { const [x, y] = toPdf(s, c); return `${num(x)} ${num(y)} ${k ? "l" : "m"}`; }).join(" ");
/** 文字矩陣。skew：斜著寫的比例（字的上方往前進方向偏），加在「往上」那一欄 */
const textMatrix = (s: PageSpace, o: Pt, skew = 0) => {
  const [dx, dy] = s.d, [ox, oy] = toPdf(s, o);
  return `${num(dx)} ${num(dy)} ${num(-dy + skew * dx)} ${num(dx + skew * dy)} ${num(ox)} ${num(oy)} Tm `;
};

/** 圖形的顏色：灰階、CMYK 照原本的色彩空間寫，其他換成 RGB */
function colorOps(c: number[], stroke: boolean): string {
  const op = c.length === 1 ? "g" : c.length === 4 ? "k" : "rg";
  const v = c.length === 1 || c.length === 4 ? c : toRGB(c);
  return `${pdfColor(v)} ${stroke ? op.toUpperCase() : op}`;
}
/** 圖形原本的裁切（頁面座標）→ 指令，寫在圖形自己的 q 裡；搬動時跟著移 */
function clipOps(s: PageSpace, c: PathClip | undefined, by: Pt = [0, 0]): string {
  if (!c) return "";
  const rect = c.rect ? `${pdfBox(s, [c.rect[0] + by[0], c.rect[1] + by[1], c.rect[2] + by[0], c.rect[3] + by[1]]).map(num).join(" ")} re W n ` : "";
  return rect + c.shapes.map(({ ops, evenOdd }) =>
    ops.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_m, x, y) => toPdf(s, [+x + by[0], +y + by[1]]).map(num).join(" ")) + (evenOdd ? "W* n " : "W n ")).join("");
}
/** 記下來的一條路徑畫回去（搬動時加上位移 by） */
export function pathOps(s: PageSpace, p: MovedPath, by?: Pt): string {
  const ctm = by ? concat(p.ctm, [1, 0, 0, 1, by[0], by[1]]) : p.ctm;
  const cm = concat(ctm, s.inv).map(num).join(" "), clip = clipOps(s, p.clip, by);
  return p.fill
    ? `q ${clip}${cm} cm ${colorOps(p.color, false)} ${p.ops}${p.evenOdd ? "f*" : "f"} Q`
    : `q ${clip}${cm} cm ${colorOps(p.color, true)} ${num(p.width)} w ${p.cap} J ${p.join} j ${num(p.miter)} M [${p.dashes.map(num).join(" ")}] ${num(p.phase)} d ${p.ops}S Q`;
}
/** 搬動的圖片。MuPDF 回報的圖片矩陣以第一列像素在 y=0；PDF 的 Do 則在 y=1，要先上下翻轉，否則圖會倒過來、位置差一個圖高 */
export const imageOps = (s: PageSpace, key: string, im: MovedImage, by: Pt) =>
  `q ${clipOps(s, im.clip, by)}${concat(concat(concat([1, 0, 0, -1, 0, 1], im.ctm), [1, 0, 0, 1, by[0], by[1]]), s.inv).map(num).join(" ")} cm /${key} Do Q`;

/** 搬動的文字：用原字型寫回新位置，斜放的照原本的方向 */
export const movedTextOps = (s: PageSpace, m: MovedText, keys: string[], by: Pt) =>
  textMatrix(m.dir ? turned(s.inv, m.dir) : s, [m.origin[0] + by[0], m.origin[1] + by[1]], m.runs[0]?.slant ?? 0) + "100 Tz " +
  m.runs.map((r, j) => {
    const p = r.paint, line = p && p.mode < 3 ? `${pdfColor(p.color)} RG ${num(p.width)} w ` : "";
    return `${pdfColor(r.color)} rg ${line}${p ? `${p.mode} Tr ` : ""}/${keys[j]} ${num(r.size)} Tf ${showOp(r)}${p ? " 0 Tr" : ""}`;
  }).join(" ");

/** 一段字：先設顏色與字型字級再寫 */
function runOps(r: StyledRun, key: string, color?: RGB): string {
  const c = pdfColor(color ?? r.color);
  // 段落左右對齊：這段前面多空一點（TJ 的數字是千分之一字級，負的往右）
  const pre = r.pre ? `[${num(-r.pre / r.size * 1000)}] TJ ` : "";
  // 仿粗體：填色＋同色描邊（2 Tr），寫完換回一般填色（0 Tr）
  if (r.bolden) return `${c} rg ${c} RG ${num(r.size * r.bolden)} w 2 Tr /${key} ${num(r.size)} Tf ${pre}${showOp(r)} 0 Tr`;
  return `${c} rg /${key} ${num(r.size)} Tf ${pre}${showOp(r)}`;
}
/**
 * 新字：每一行一個文字矩陣，第 k 行的基線 = 原基線往下 k 個行距。
 * extra、color：陰影那一層的偏移與顏色
 */
export function lineOps(s: PageSpace, g: WriteJob, lines: StyledRun[][], o: { origin: Pt; keys: string[][]; hscale: number[]; extra?: Pt; color?: RGB }): string[] {
  const { dir } = g, { origin, extra = [0, 0] } = o;
  const down: Pt = [-dir[1], dir[0]];
  return lines.map((runs, k) => {
    if (!runs.length) return "";
    const sx = (g.shift?.[0] ?? 0) + extra[0], sy = (g.shift?.[1] ?? 0) + extra[1];
    const tc = g.tc?.[k] ?? g.letter?.tc ?? 0;
    const dk = g.ys?.[k] ?? g.lineHeight * k, off = g.xs?.[k] ?? 0;
    const start: Pt = [origin[0] + down[0] * dk + dir[0] * off + sx, origin[1] + down[1] * dk + dir[1] * off + sy];
    // 斜著畫的字（仿斜體）照樣斜著寫：整行同一個斜度就一個文字矩陣；斜度不同時每段各設一次，
    // 位置照前面各段的寬度往前推（有字距 Tc 時推不準，就不斜）
    const skew = runs[0].slant ?? 0;
    const perRun = !tc && runs.some(r => (r.slant ?? 0) !== skew);
    let adv = 0;
    return textMatrix(s, start, perRun || tc ? 0 : skew) + `${num(o.hscale[k] * 100)} Tz ` + (tc ? `${num(tc)} Tc ` : "") +
      runs.map((r, j) => {
        const at = perRun ? textMatrix(s, [start[0] + dir[0] * adv, start[1] + dir[1] * adv], r.slant ?? 0) : "";
        adv += (r.width + (r.pre ?? 0)) * o.hscale[k];
        return at + runOps(r, o.keys[k][j], o.color);
      }).join(" ") + (tc ? " 0 Tc" : "");
  });
}
