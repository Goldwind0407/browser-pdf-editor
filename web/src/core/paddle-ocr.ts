/**
 * PaddleOCR（PP-OCRv6 small，Apache-2.0）在瀏覽器裡辨識文字：onnxruntime-web（CPU、WASM），模型與執行檔都由本站提供。
 *
 * 流程（Python 參考實作驗證過：送貨單掃描檔準確 98%，tesseract 精準模式 89%）：
 * 1. 偵測：整頁縮到長邊 1600 → 偵測模型輸出「每個像素是文字的機率」→ > 0.3 → 2×2 膨脹 → 連通區域的外框
 *    → 平均機率 ≥ 0.5 才算 → 依面積／周長往外擴（unclip 1.6）→ 換回原圖座標。只處理水平（或直立）的框，不處理斜的。
 * 2. 辨識：從原解析度的圖切出每一框，縮成高 48 → 辨識模型 → 每一欄取機率最高的字 → CTC 解碼（去掉空白、重複）。
 * 模型用 BGR 色序、(x/255 − 0.5) / 0.5 正規化訓練，這裡照做。
 */
import * as ort from "onnxruntime-web/wasm";
import { readingOrder, rowNumbers } from "./paddle-text";
import { SIMPLIFIED_ONLY } from "./hanzi-fix-data";
import { mergeReads, type RecRead } from "./paddle-mix";

/** 一行辨識結果（原圖像素座標） */
/** row：第幾列（斜的照片轉正後分的列；框換回原圖座標後是斜的，不能再照框分列） */
export interface OcrLine { text: string; score: number; box: [number, number, number, number]; row?: number }
/** 頁面方向：要順時針轉幾度字才是正的 */
export type Turn = 0 | 90 | 180 | 270;
/**
 * 一頁的結果：turn 不是 0 時，lines 的座標是「轉正後」的圖（width×height）上的位置。
 * quality：每個字的平均信心（0–1，含被丟掉的低分行），低於 0.8 多半是照片、字太小或方向不對
 */
export interface PageResult { lines: OcrLine[]; turn: Turn; width: number; height: number; quality: number }
/** RGB 或 RGBA 的影像 */
export interface Img { data: Uint8Array | Uint8ClampedArray; width: number; height: number; channels: 3 | 4 }

const DET_MAX = 1600;
const DET_THRESH = 0.3, BOX_THRESH = 0.5, UNCLIP = 1.6;
const REC_H = 48, REC_MIN_W = 320, REC_MAX_W = REC_H * 40;
const MIN_SCORE = 0.5;
/** 平均信心到這裡就不再試別的方向（正常的掃描約 0.95 以上；倒過來的頁約 0.65） */
const GOOD_QUALITY = 0.85;

/** 每個字的平均信心 */
function qualityOf(lines: { text: string; score: number }[]): number {
  let n = 0, s = 0;
  for (const l of lines) { const k = [...l.text.trim()].length; n += k; s += l.score * k; }
  return n ? s / n : 0;
}
/** 認到幾個字 */
const charCount = (lines: { text: string }[]) => lines.reduce((n, l) => n + [...l.text.trim()].length, 0);
/** 直的框（寬的 1.5 倍高）佔多少：大多是直的，頁面多半橫躺（或是直書） */
function verticalShare(lines: { box: [number, number, number, number] }[]): number {
  if (!lines.length) return 0;
  return lines.filter(l => (l.box[3] - l.box[1]) / Math.max(1, l.box[2] - l.box[0]) >= 1.5).length / lines.length;
}

/**
 * 照片的背景（紙張的亮度）：灰階縮小 8 倍、每格取最亮的（字是暗的，最亮的就是紙），再模糊兩次。
 * 回傳縮小後的背景圖與它的寬高
 */
const BG_CELL = 8;
function backgroundMap(img: Img): { gray: Float32Array; bg: Float32Array; w: number; h: number } {
  const { width: W, height: H, data, channels: ch } = img;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = 0.299 * data[i * ch] + 0.587 * data[i * ch + 1] + 0.114 * data[i * ch + 2];
  const w = Math.ceil(W / BG_CELL), h = Math.ceil(H / BG_CELL);
  let bg = new Float32Array(w * h);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = ((y / BG_CELL) | 0) * w + ((x / BG_CELL) | 0), v = gray[y * W + x];
    if (v > bg[k]) bg[k] = v;
  }
  const blur = (a: Float32Array, r: number) => {
    const o = new Float32Array(a.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) { s += a[yy * w + xx]; n++; }
      o[y * w + x] = s / n;
    }
    return o;
  };
  bg = blur(blur(bg, 3), 3);
  return { gray, bg, w, h };
}

/**
 * 看起來像手機拍的照片：紙張的亮度不均勻（光線、陰影），或拍到紙張外面的桌面。
 * 掃描檔、PDF 轉出的圖背景幾乎一樣亮，照片通常差 60 以上
 */
export function looksLikePhoto(img: Img): boolean {
  const s = Float32Array.from(backgroundMap(img).bg).sort();
  return s[Math.floor(s.length * 0.95)] - s[Math.floor(s.length * 0.05)] > 45;
}

/**
 * 照片前處理：除以背景（拉平光線不均、陰影），再拉高對比，變成接近掃描檔的灰階圖。
 * 實測韓文收據照片（斜 3–7°、模糊、光線不均）：韓文模型認對的字從 51–90% 提高到 99–100%
 */
const FLAT_BLACK = 60;
export function flattenLighting(img: Img): Img {
  const { width: W, height: H } = img;
  const { gray, bg, w, h } = backgroundMap(img);
  // 先 3×3 平滑：照片的雜訊拉高對比後會填進字和字之間的空隙，模型就認不出空格（「행복마트강남점」）
  const soft = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) { s += gray[yy * W + xx]; n++; }
    soft[y * W + x] = s / n;
  }
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    const row = Math.min(h - 1, (y / BG_CELL) | 0) * w;
    for (let x = 0; x < W; x++) {
      const b = Math.max(30, bg[row + Math.min(w - 1, (x / BG_CELL) | 0)]);
      const v = Math.max(0, Math.min(255, ((soft[y * W + x] / b) * 255 - FLAT_BLACK) * 255 / (255 - FLAT_BLACK)));
      const k = (y * W + x) * 3;
      out[k] = out[k + 1] = out[k + 2] = v;
    }
  }
  return { data: out, width: W, height: H, channels: 3 };
}

/**
 * 把漏掉的空格補回來（韓文、英文）：模糊、斜拍的照片，模型常把詞與詞之間的空格吃掉（「행복마트강남점」）。
 * 照辨識圖本身看：相鄰兩個字（至少一個是韓文）之間有一段完全沒有墨跡、夠寬的空白，就補一個空格。
 * 夠寬：兩邊都是韓文時超過行高 0.22 倍（韓文字與字之間約 0.05–0.19 倍：「ㅣ」結尾的字右邊空得多，「이번」「니다」量到
 * 0.17–0.19，以前門檻 0.17 會補成「이 번」「합니 다」）；韓文和數字、字母之間 0.17 倍（照片裡「사과 3개」的空格比較窄）。
 * 空格約 0.3 倍以上。data：送進模型的 BGR 平面（-1 黑～1 白），內容寬 rw、補到 padW
 */
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
export function restoreSpaces(text: string, at: number[], steps: number, data: Float32Array, rw: number, padW: number, h = REC_H): string {
  const chars = [...text];
  if (chars.length < 2 || at.length !== chars.length) return text;
  // 每一欄有沒有墨跡：比整行最亮與最暗的中間還暗的像素
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < h; y++) for (let x = 0; x < rw; x++) { const v = data[y * padW + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 0.3) return text;
  const cut = (lo + hi) / 2;
  const ink = new Uint8Array(rw);
  for (let x = 0; x < rw; x++) for (let y = 0; y < h; y++) if (data[y * padW + x] < cut) { ink[x] = 1; break; }
  const xOf = (t: number) => Math.min(rw - 1, Math.round(((t + 0.5) * padW) / steps));
  let out = chars[0];
  for (let k = 1; k < chars.length; k++) {
    const a = chars[k - 1], b = chars[k];
    // 至少一邊是韓文：數字「1」、字母 l、i 很細、兩旁空白很寬，兩個拉丁字母／數字之間看空白會誤補（「2024-1 1 7」）；
    // 拉丁字母之間的空格模型本來就認得，漏掉的都在韓文旁邊（「행복마트강남점」「사과3개」）
    if (a.trim() && b.trim() && (HANGUL.test(a) || HANGUL.test(b))) {
      let run = 0, best = 0;
      for (let x = xOf(at[k - 1]); x <= xOf(at[k]); x++) { run = ink[x] ? 0 : run + 1; if (run > best) best = run; }
      if (best > (HANGUL.test(a) && HANGUL.test(b) ? 0.22 : 0.17) * h) out += " ";
    }
    out += b;
  }
  return out;
}

/** 縮放成 w×h 的 BGR 平面浮點數（NCHW），同時正規化。縮小用區域平均，放大用雙線性 */
export function toTensorBGR(img: Img, x0: number, y0: number, sw: number, sh: number, w: number, h: number, padW = w): Float32Array {
  const out = new Float32Array(3 * h * padW);
  const { data, width, channels: ch } = img;
  const kx = sw / w, ky = sh / h;
  const plane = h * padW;
  const put = (x: number, y: number, r: number, g: number, b: number) => {
    const o = y * padW + x;
    out[o] = (b / 255 - 0.5) / 0.5; out[plane + o] = (g / 255 - 0.5) / 0.5; out[2 * plane + o] = (r / 255 - 0.5) / 0.5;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (kx > 1 || ky > 1) {
        // 區域平均
        const ax = x0 + x * kx, bx = Math.min(x0 + sw, ax + Math.max(kx, 1)), ay = y0 + y * ky, by = Math.min(y0 + sh, ay + Math.max(ky, 1));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = Math.floor(ay); yy < Math.ceil(by); yy++) for (let xx = Math.floor(ax); xx < Math.ceil(bx); xx++) {
          const p = (yy * width + xx) * ch;
          r += data[p]; g += data[p + 1]; b += data[p + 2]; n++;
        }
        put(x, y, r / n, g / n, b / n);
      } else {
        // 雙線性（像素中心對齊，同 OpenCV）
        const fx = Math.min(Math.max(x0 + (x + 0.5) * kx - 0.5, x0), x0 + sw - 1), fy = Math.min(Math.max(y0 + (y + 0.5) * ky - 0.5, y0), y0 + sh - 1);
        const ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
        const ix1 = Math.min(ix + 1, x0 + sw - 1), iy1 = Math.min(iy + 1, y0 + sh - 1);
        const p00 = (iy * width + ix) * ch, p01 = (iy * width + ix1) * ch, p10 = (iy1 * width + ix) * ch, p11 = (iy1 * width + ix1) * ch;
        const mix = (c: number) => (data[p00 + c] * (1 - dx) + data[p01 + c] * dx) * (1 - dy) + (data[p10 + c] * (1 - dx) + data[p11 + c] * dx) * dy;
        put(x, y, mix(0), mix(1), mix(2));
      }
    }
  }
  return out;
}

/** 機率圖 → 文字框（偵測圖座標）：門檻、2×2 膨脹、連通區域、平均機率、往外擴 */
export function boxesFromProb(prob: Float32Array, w: number, h: number): [number, number, number, number][] {
  const bin = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bin[i] = prob[i] > DET_THRESH ? 1 : 0;
  // 2×2 膨脹（同 OpenCV 的錨點：看自己、左、上、左上）
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    mask[i] = bin[i] | (x > 0 ? bin[i - 1] : 0) | (y > 0 ? bin[i - w] : 0) | (x > 0 && y > 0 ? bin[i - w - 1] : 0);
  }
  // 機率的積分圖：任何矩形的平均都是 O(1)
  const S = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += prob[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row; } }
  const rectMean = (x0: number, y0: number, x1: number, y1: number) =>
    (S[y1 * (w + 1) + x1] - S[y0 * (w + 1) + x1] - S[y1 * (w + 1) + x0] + S[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  // 連通區域（4 鄰接）
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const boxes: [number, number, number, number][] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    let sp = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    stack[sp++] = start; seen[start] = 1;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i - x) / w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && mask[i - w] && !seen[i - w]) { seen[i - w] = 1; stack[sp++] = i - w; }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) { seen[i + w] = 1; stack[sp++] = i + w; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < 3) continue;
    if (rectMean(x0, y0, x1 + 1, y1 + 1) < BOX_THRESH) continue;
    const d = (bw * bh * UNCLIP) / (2 * (bw + bh));
    if (Math.min(bw, bh) + 2 * d < 5) continue;
    boxes.push([x0 - d, y0 - d, x1 + 1 + d, y1 + 1 + d]);
  }
  return boxes;
}

/** CTC 解碼：每一欄取機率最高的字，去掉空白（0）與連續重複 */
/**
 * fix：認出來的字（字典編號）要改成哪幾個字之一（見 simplifiedFix）：改成這一欄裡分數最高的候選字。
 * 分數照原本認出的字算（字形認得很確定，只是寫法挑錯）。
 */
export function ctcDecode(logits: Float32Array, steps: number, classes: number, chars: string[], fix?: Map<number, number[]>, at?: number[], ps?: number[]): { text: string; score: number } {
  let text = "", prev = -1, sum = 0, n = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, bestV = -Infinity;
    const o = t * classes;
    for (let c = 0; c < classes; c++) if (logits[o + c] > bestV) { bestV = logits[o + c]; best = c; }
    if (best !== prev && best !== 0) {
      let ch = best;
      const alt = fix?.get(best);
      if (alt) { ch = alt[0]; for (const a of alt) if (logits[o + a] > logits[o + ch]) ch = a; }
      const c = chars[ch] ?? "";
      text += c; sum += bestV; n++;
      // at：每個字在第幾步（可以換算成在圖上的 x）
      if (at) for (let k = 0; k < [...c].length; k++) at.push(t);
      // ps：每個字的信心（兩個模型合併時用，見 paddle-mix.ts）
      if (ps) for (let k = 0; k < [...c].length; k++) ps.push(bestV);
    }
    prev = best;
  }
  return { text, score: n ? sum / n : 0 };
}

/**
 * 繁體中文、日文用的更正表（字典編號）：只在簡體中文出現的字 → 它的繁體／日文寫法（字典裡有的）。
 * 模型偶爾把 題 認成 题；這些字在繁體、日文文件裡一定是錯的（見 hanzi-fix-data）。
 */
export function simplifiedFix(chars: string[]): Map<number, number[]> {
  const index = new Map<string, number>();
  chars.forEach((c, k) => { if (c && !index.has(c)) index.set(c, k); });
  const out = new Map<number, number[]>();
  for (const group of SIMPLIFIED_ONLY.split(" ")) {
    const [s, ...alts] = [...group];
    const k = index.get(s);
    const ks = alts.map(c => index.get(c)).filter((v): v is number => v !== undefined);
    if (k !== undefined && ks.length) out.set(k, ks);
  }
  return out;
}

/** 第二個辨識模型（韓文和中文／日文一起選時：每一框兩個模型各認一次再合起來，見 paddle-mix.ts） */
interface AltRec { rec: ort.InferenceSession; chars: string[]; dict: Set<string> }

export class PaddleOcr {
  private det: ort.InferenceSession;
  private rec: ort.InferenceSession;
  private chars: string[];
  private alt: AltRec | null;
  private dict: Set<string>;
  private constructor(det: ort.InferenceSession, rec: ort.InferenceSession, chars: string[], alt: AltRec | null = null) {
    this.det = det; this.rec = rec; this.chars = chars; this.alt = alt; this.dict = new Set(chars);
  }

  /**
   * wasm.paths：onnxruntime 的 .wasm 放在哪裡（瀏覽器：本站提供，不連外部 CDN）；
   * wasm.binary：直接給 .wasm 的內容（Node 測試用）。沒有跨來源隔離時只能單執行緒。
   */
  static async create(detModel: Uint8Array, recModel: Uint8Array, wasm: { paths?: string; binary?: Uint8Array } = {}, altModel?: Uint8Array): Promise<PaddleOcr> {
    if (wasm.paths) ort.env.wasm.wasmPaths = wasm.paths;
    if (wasm.binary) ort.env.wasm.wasmBinary = wasm.binary;
    if (typeof crossOriginIsolated === "undefined" || !crossOriginIsolated) ort.env.wasm.numThreads = 1;
    const opt: ort.InferenceSession.SessionOptions = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
    const det = await ort.InferenceSession.create(detModel, opt);
    const rec = await ort.InferenceSession.create(recModel, opt);
    // 字典內建在辨識模型的中繼資料裡；第 0 個是 CTC 的空白，最後加一個空格
    const charsOf = (m: Uint8Array) => {
      const dict = findMetadata(m, "character")?.split(/\r?\n/);
      if (!dict) throw new Error("辨識模型裡沒有字典");
      return ["", ...dict, " "];
    };
    let alt: AltRec | null = null;
    if (altModel) { const chars = charsOf(altModel); alt = { rec: await ort.InferenceSession.create(altModel, opt), chars, dict: new Set(chars) }; }
    return new PaddleOcr(det, rec, charsOf(recModel), alt);
  }

  private fix: Map<number, number[]> | null = null;
  /**
   * onProgress：0–1（偵測算前 15%，之後每辨識一框往前走）。
   * traditional：文件是繁體中文或日文（沒有簡體中文）：只在簡體出現的字改成繁體／日文寫法。
   */
  async recognize(src: Img, onProgress?: (p: number) => void, opts: { traditional?: boolean; spaces?: boolean } = {}): Promise<OcrLine[]> {
    const r = await this.recognizePage(src, onProgress, opts);
    if (!r.turn) return r.lines;
    const { back } = rotate90(src, r.turn);
    return readingOrder(r.lines.map(l => ({ ...l, box: back(l.box) })));
  }

  /**
   * 辨識一頁，順便判斷方向：框大多是直的（橫躺的頁）就轉 90°／270° 再試；信心低（倒過來的頁，
   * 或橫躺的字小到偵測不到框）就依序試 180°、90°、270°，夠好就停。取信心最高的方向。正常的頁面只辨識一次。
   */
  async recognizePage(src: Img, onProgress?: (p: number) => void, opts: { traditional?: boolean; spaces?: boolean } = {}): Promise<PageResult> {
    const first = await this.recognizeStraight(src, onProgress, opts);
    let best = { all: first, turn: 0 as Turn, img: src, q: qualityOf(first) };
    const vertical = verticalShare(first.filter(l => l.score >= MIN_SCORE)) >= 0.5;
    if (best.q >= GOOD_QUALITY && !vertical) return this.result(best);
    for (const turn of (vertical ? [90, 270] : [180, 90, 270]) as Turn[]) {
      const img = rotate90(src, turn).img;
      const all = await this.recognizeStraight(img, onProgress, opts);
      const q = qualityOf(all);
      // 橫躺的頁：轉過來之後一樣好就用轉正的（每行是橫的，存出的文字層和畫面都比較好用）；直書轉了會變差，不會選到
      // 倒過來的頁：要明顯比原本好才算，而且認到的字不能少很多（選錯語言時，轉個方向只剩雜點認成的一兩個字，
      // 信心反而比較高：韓文收據用中文辨識，正著 14 個字 0.67、轉 270° 只剩「3,€」0.84，結果整頁被轉橫）
      const better = vertical ? q >= Math.max(GOOD_QUALITY, best.q - 0.02) && (best.turn === 0 || q > best.q)
        : q > best.q + 0.05 && charCount(all) >= 0.7 * charCount(best.all);
      if (better) best = { all, turn, img, q };
      if (best.turn && best.q >= GOOD_QUALITY) break; // 第一個方向就對了，不用再試另一邊
    }
    return this.result(best);
  }

  private result(b: { all: OcrLine[]; turn: Turn; img: Img; q: number }): PageResult {
    return { lines: b.all.filter(l => l.text.trim() && l.score >= MIN_SCORE), turn: b.turn, width: b.img.width, height: b.img.height, quality: b.q };
  }

  /** 轉正傾斜後辨識（回傳每一框，含低分的；呼叫端再篩） */
  private async recognizeStraight(src: Img, onProgress?: (p: number) => void, opts: { traditional?: boolean; spaces?: boolean } = {}): Promise<OcrLine[]> {
    // 傾斜的掃描（例如歪 3 度）：偵測只畫水平的框，相鄰兩行的框會黏成一塊、整塊辨識失敗而漏行。先轉正再辨識，框再轉回原圖座標
    const skew = estimateSkew(src);
    const turned = Math.abs(skew) >= 0.4 ? rotateImg(src, skew) : null;
    const img = turned?.img ?? src;
    const lines = await this.recognizeUpright(img, onProgress, opts);
    if (!turned) return lines;
    // 列要在轉正的座標裡分：換回原圖座標後同一列的框一高一低（斜 7° 的收據，價格會排到下兩行的品名旁邊）
    const rows = rowNumbers(lines);
    return lines.map((l, k) => ({ ...l, row: rows[k], box: turned.back(l.box) }));
  }

  private async recognizeUpright(img: Img, onProgress?: (p: number) => void, opts: { traditional?: boolean; spaces?: boolean } = {}): Promise<OcrLine[]> {
    const fix = opts.traditional ? (this.fix ??= simplifiedFix(this.chars)) : undefined;
    const { width: W, height: H } = img;
    // 1. 偵測
    const k = Math.min(1, DET_MAX / Math.max(W, H));
    const dw = Math.max(32, Math.round((W * k) / 32) * 32), dh = Math.max(32, Math.round((H * k) / 32) * 32);
    const detIn = new ort.Tensor("float32", toTensorBGR(img, 0, 0, W, H, dw, dh), [1, 3, dh, dw]);
    const detOut = await this.det.run({ [this.det.inputNames[0]]: detIn });
    const prob = detOut[this.det.outputNames[0]].data as Float32Array;
    const sx = W / dw, sy = H / dh;
    const boxes = boxesFromProb(prob, dw, dh).map(([a, b, c, d]) => [
      Math.max(0, Math.round(a * sx)), Math.max(0, Math.round(b * sy)), Math.min(W, Math.round(c * sx)), Math.min(H, Math.round(d * sy)),
    ] as [number, number, number, number]).filter(([a, b, c, d]) => c - a >= 2 && d - b >= 2);
    detIn.dispose(); for (const v of Object.values(detOut)) v.dispose();
    onProgress?.(0.15);
    // 2. 辨識每一框
    const lines: OcrLine[] = [];
    for (const [bi, box] of boxes.entries()) {
      if (bi % 8 === 0) onProgress?.(0.15 + (0.85 * bi) / boxes.length);
      const [x0, y0, x1, y1] = box;
      let bw = x1 - x0, bh = y1 - y0;
      // 直的框（直書）：轉 90° 再辨識
      const vertical = bh / bw >= 1.5;
      const crop = vertical ? rotateCrop(img, x0, y0, bw, bh) : null;
      if (vertical) [bw, bh] = [bh, bw];
      const rw = Math.max(1, Math.min(Math.ceil((REC_H * bw) / bh), REC_MAX_W));
      const padW = Math.max(rw, REC_MIN_W);
      const data = crop ? toTensorBGR(crop, 0, 0, bw, bh, rw, REC_H, padW) : toTensorBGR(img, x0, y0, bw, bh, rw, REC_H, padW);
      const recIn = new ort.Tensor("float32", data, [1, 3, REC_H, padW]);
      const read = async (rec: ort.InferenceSession, chars: string[], f?: Map<number, number[]>): Promise<RecRead> => {
        const out = await rec.run({ [rec.inputNames[0]]: recIn });
        const t = out[rec.outputNames[0]];
        const [, steps, classes] = t.dims as number[];
        const at: number[] = [], ps: number[] = [];
        const r = ctcDecode(t.data as Float32Array, steps, classes, chars, f, at, ps);
        t.dispose();
        return { ...r, at, ps, steps };
      };
      let r = await read(this.rec, this.chars, fix);
      // 第二個模型：同一框再認一次，合成一行（見 paddle-mix.ts）
      if (this.alt) r = mergeReads(r, this.dict, await read(this.alt.rec, this.alt.chars), this.alt.dict);
      if (opts.spaces || this.alt) r.text = restoreSpaces(r.text, r.at, r.steps, data, rw, padW);
      recIn.dispose();
      if (r.text.trim()) lines.push({ text: r.text, score: r.score, box });
    }
    return readingOrder(lines);
  }

  async release() { await this.det.release(); await this.rec.release(); await this.alt?.rec.release(); }
}

/**
 * 估計整頁文字的傾斜角度（度，正值＝文字往右下斜）：縮小、取深色像素，試 −8°～8°，
 * 哪個角度投影到垂直方向後行與行之間最分明（每列深色像素數的平方和最大）就是它。看不出來回傳 0
 */
export function estimateSkew(img: Img): number {
  const k = Math.min(1, 800 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
  const ch = img.channels;
  const xs: number[] = [], ys: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (Math.min(img.height - 1, Math.floor(y / k)) * img.width + Math.min(img.width - 1, Math.floor(x / k))) * ch;
    if (img.data[s] * 0.3 + img.data[s + 1] * 0.59 + img.data[s + 2] * 0.11 < 128) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 200) return 0;
  const score = (deg: number) => {
    const a = (deg * Math.PI) / 180, sin = Math.sin(a), cos = Math.cos(a);
    const bins = new Float64Array(h * 2 + w);
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i] * cos - xs[i] * sin) + w]++;
    let s = 0; for (const v of bins) s += v * v;
    return s;
  };
  let best = 0, bestScore = score(0);
  for (let d = -8; d <= 8; d += 0.5) { const s = score(d); if (s > bestScore * 1.0001) { best = d; bestScore = s; } }
  // 細調到 0.1 度
  for (let d = best - 0.4; d <= best + 0.4; d += 0.1) { const s = score(d); if (s > bestScore * 1.0001) { best = d; bestScore = s; } }
  return Math.round(best * 10) / 10;
}

/** 把圖轉 deg 度（轉正），四周補白，大小不變；back：轉正後的框換回原圖座標（外接矩形） */
function rotateImg(img: Img, deg: number): { img: Img; back: (b: [number, number, number, number]) => [number, number, number, number] } {
  const { width: W, height: H, channels: ch } = img;
  const a = (deg * Math.PI) / 180, sin = Math.sin(a), cos = Math.cos(a);
  const cx = W / 2, cy = H / 2;
  const out = new Uint8Array(W * H * ch).fill(255);
  // 轉正後的 (x, y) 來自原圖的哪一點：原圖點 = 轉 +deg
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - cx, dy = y - cy;
    const sx = Math.round(cx + dx * cos - dy * sin), sy = Math.round(cy + dx * sin + dy * cos);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
    const s = (sy * W + sx) * ch, d = (y * W + x) * ch;
    for (let c = 0; c < ch; c++) out[d + c] = img.data[s + c];
  }
  const back = ([x0, y0, x1, y1]: [number, number, number, number]): [number, number, number, number] => {
    const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
    const px = pts.map(p => p[0]), py = pts.map(p => p[1]);
    return [Math.max(0, Math.round(Math.min(...px))), Math.max(0, Math.round(Math.min(...py))), Math.min(W, Math.round(Math.max(...px))), Math.min(H, Math.round(Math.max(...py)))];
  };
  return { img: { data: out, width: W, height: H, channels: ch }, back };
}

/**
 * 整張圖順時針轉 turn 度（90 的倍數，像素對像素）；back：轉過的圖上的框換回原圖座標
 */
export function rotate90(img: Img, turn: Turn): { img: Img; back: (b: [number, number, number, number]) => [number, number, number, number] } {
  const { width: W, height: H, channels: ch } = img;
  if (!turn) return { img, back: b => b };
  const swap = turn !== 180;
  const w2 = swap ? H : W, h2 = swap ? W : H;
  const out = new Uint8Array(w2 * h2 * ch);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    // 新圖的 (x, y) 來自原圖哪一點
    const sx = turn === 90 ? y : turn === 180 ? W - 1 - x : W - 1 - y;
    const sy = turn === 90 ? H - 1 - x : turn === 180 ? H - 1 - y : x;
    const s = (sy * W + sx) * ch, d = (y * w2 + x) * ch;
    for (let c = 0; c < ch; c++) out[d + c] = img.data[s + c];
  }
  const back = ([x0, y0, x1, y1]: [number, number, number, number]): [number, number, number, number] =>
    turn === 90 ? [y0, H - x1, y1, H - x0] : turn === 180 ? [W - x1, H - y1, W - x0, H - y0] : [W - y1, x0, W - y0, x1];
  return { img: { data: out, width: w2, height: h2, channels: ch }, back };
}

/** 切出一塊並順時針轉 90°（直書的框） */
function rotateCrop(img: Img, x0: number, y0: number, w: number, h: number): Img {
  const ch = img.channels, out = new Uint8Array(w * h * ch);
  // 轉完寬 h、高 w：新 (x', y') = (h − 1 − y, x)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((y0 + y) * img.width + x0 + x) * ch, d = (x * h + (h - 1 - y)) * ch;
    for (let c = 0; c < ch; c++) out[d + c] = img.data[s + c];
  }
  return { data: out, width: h, height: w, channels: ch };
}

/**
 * 在 ONNX（protobuf）裡找 ModelProto.metadata_props（欄位 14）中 key 相符的 value。
 * 只解析最上層與 StringStringEntryProto，不需要完整的 protobuf 函式庫。
 */
export function findMetadata(buf: Uint8Array, key: string): string | null {
  const dec = new TextDecoder();
  let p = 0;
  const varint = () => { let v = 0, s = 0, b: number; do { b = buf[p++]; v += (b & 0x7f) * 2 ** s; s += 7; } while (b & 0x80); return v; };
  while (p < buf.length) {
    const tag = varint(), field = Math.floor(tag / 8), wire = tag & 7;
    if (wire === 0) { varint(); continue; }
    if (wire === 1) { p += 8; continue; }
    if (wire === 5) { p += 4; continue; }
    if (wire !== 2) return null;
    const len = varint(), end = p + len;
    if (field === 14) {
      let k = "", v = "";
      while (p < end) {
        const t = varint(), l = varint();
        const s = dec.decode(buf.subarray(p, p + l)); p += l;
        if (t >> 3 === 1) k = s; else if (t >> 3 === 2) v = s;
      }
      if (k === key) return v;
    }
    p = end;
  }
  return null;
}

