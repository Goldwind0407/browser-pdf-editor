/**
 * 裁切堆疊：跑一次頁面內容、記下圖形的時候，同時記住目前生效的裁切範圍（內容串流的 W n）。
 * 以前只看圖形本身的外框：一塊整頁的橘底就算被裁到只剩徽章那一小塊，也會被當成蓋住整頁，
 * 改標題時畫回標題上面，深色底變成一整塊橘色（第十二輪：Muse 的 Canva 下載檔）。
 * 這個工具自己畫回去的圖形也都包在裁切裡，所以改過一次的檔再改就會碰到。
 */
import * as mupdf from "mupdf";
import { isAxisRect } from "./bg-fill";
import { unitBox } from "./geom";
import type { PathClip, Rect } from "./types";

interface Level {
  /** 到這一層為止看得到的範圍（和 getBounds 一樣每邊多 0.5 pt，才能和圖形的外框比）；null＝沒有限制 */
  box: Rect | null;
  /** 矩形裁切的交集（實際的範圍）；null＝沒有矩形裁切 */
  rect: Rect | null;
  shapes: PathClip["shapes"];
  /** 用文字、描邊、圖片遮罩裁切：形狀沒辦法原樣寫回去 */
  unknown: boolean;
  mask: boolean;
  /** 圖片遮罩裁切的位置（圖片自己的透明背景也是這樣畫的，見 image()） */
  maskAt?: mupdf.Matrix;
}

const NONE: Level = { box: null, rect: null, shapes: [], unknown: false, mask: false };
const f = (v: number) => v.toFixed(3);
const meet = (a: Rect | null, b: Rect): Rect => (a ? [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])] : [...b]);
const within = (a: Rect, b: Rect, e: number) => a[0] >= b[0] - e && a[1] >= b[1] - e && a[2] <= b[2] + e && a[3] <= b[3] + e;

/** 路徑換成頁面座標的指令（m／l／c／h）與所有點的外框 */
function pagePath(path: mupdf.Path, m: mupdf.Matrix): { ops: string; box: Rect } {
  let ops = "";
  const box: Rect = [Infinity, Infinity, -Infinity, -Infinity];
  const at = (x: number, y: number) => {
    const px = x * m[0] + y * m[2] + m[4], py = x * m[1] + y * m[3] + m[5];
    box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], py); box[2] = Math.max(box[2], px); box[3] = Math.max(box[3], py);
    return `${f(px)} ${f(py)} `;
  };
  path.walk({
    moveTo: (x, y) => { ops += at(x, y) + "m "; },
    lineTo: (x, y) => { ops += at(x, y) + "l "; },
    curveTo: (a, b, c, d, x, y) => { ops += at(a, b) + at(c, d) + at(x, y) + "c "; },
    closePath: () => { ops += "h "; },
  });
  return { ops, box };
}

export class ClipStack {
  private readonly stack: Level[] = [];
  private get top(): Level { return this.stack.at(-1) ?? NONE; }
  private push(l: Partial<Level>) { this.stack.push({ ...this.top, mask: false, maskAt: undefined, ...l }); }

  private pushPath(path: mupdf.Path, evenOdd: boolean, ctm: mupdf.Matrix) {
    const t = this.top, { ops, box } = pagePath(path, ctm);
    // 空的裁切路徑：什麼都看不到
    if (!ops) { this.push({ box: [0, 0, 0, 0] }); return; }
    const outer: Rect = [box[0] - 0.5, box[1] - 0.5, box[2] + 0.5, box[3] + 0.5];
    const plain = isAxisRect({ fill: true, ops, ctm: mupdf.Matrix.identity });
    this.push({ box: meet(t.box, outer), ...(plain ? { rect: meet(t.rect, box) } : { shapes: [...t.shapes, { ops, evenOdd }] }) });
  }

  /** 接到 mupdf.Device 的裁切回呼（和圖形的回呼放在同一個 Device） */
  readonly callbacks = {
    clipPath: (path: mupdf.Path, evenOdd: boolean, ctm: mupdf.Matrix) => this.pushPath(path, evenOdd, ctm),
    clipStrokePath: (path: mupdf.Path, stroke: mupdf.StrokeState, ctm: mupdf.Matrix) => this.push({ box: meet(this.top.box, path.getBounds(stroke, ctm) as Rect), unknown: true }),
    clipText: () => this.push({ unknown: true }),
    clipStrokeText: () => this.push({ unknown: true }),
    clipImageMask: (_image: mupdf.Image, ctm: mupdf.Matrix) => this.push({ box: meet(this.top.box, unitBox(ctm)), unknown: true, maskAt: [...ctm] as mupdf.Matrix }),
    // 遮罩（beginMask 開始）也是由對應的 popClip 結束
    beginMask: () => this.push({ mask: true }),
    popClip: () => { this.stack.pop(); },
  };

  /** 在遮罩裡（遮罩本身的內容，或被遮罩的東西） */
  get masked(): boolean { return this.stack.some(l => l.mask); }
  /** 目前的裁切能不能原樣寫回去 */
  get redrawable(): boolean { return !this.top.unknown; }
  /** 有沒有不是矩形的裁切：外框不等於看得到的範圍 */
  get shaped(): boolean { return this.top.unknown || this.top.shapes.length > 0; }

  /** 外框是 b 的圖形裁切後看得到的範圍；完全看不到回傳 null。沒有被裁到就原樣回傳 b */
  visible(b: Rect, level = this.top): Rect | null {
    const c = level.box;
    if (!c || within(b, c, 0)) return b;
    const r = meet(c, b);
    return r[2] > r[0] && r[3] > r[1] ? r : null;
  }

  /** 外框是 b 的圖形畫到別的地方（或重畫）時要一起寫的裁切；裁切沒有切到它就不用（undefined） */
  clipFor(b: Rect, level = this.top): PathClip | undefined {
    const { rect, shapes } = level;
    // 圖形的外框每邊多 0.5 pt：剛好一樣大的矩形裁切不算切到
    const cut = rect && !within(b, rect, 0.51) ? { rect } : {};
    return "rect" in cut || shapes.length ? { ...cut, shapes } : undefined;
  }

  /**
   * 圖片：看得到的範圍（完全看不到是 null）、搬動時要一起寫的裁切、能不能原樣搬。
   * 有透明背景的圖片（簽名 PNG），MuPDF 會先用它自己的遮罩裁切再畫；遮罩跟著圖片一起寫，不算裁切
   */
  image(image: mupdf.Image, ctm: mupdf.Matrix): { box: Rect | null; clip?: PathClip; redrawable: boolean } {
    const own = this.top.maskAt?.every((v, k) => Math.abs(v - ctm[k]) < 1e-3) && image.getMask();
    const level = own ? this.stack.at(-2) ?? NONE : this.top, raw = unitBox(ctm);
    return { box: this.visible(raw, level), clip: this.clipFor(raw, level), redrawable: !level.unknown };
  }
}
