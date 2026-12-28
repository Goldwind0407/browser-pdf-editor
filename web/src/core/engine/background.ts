/** 引擎方法：偵測字後面的底色 */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { BG_SCALE } from "./geom";
import { inkIsPage, plainRing } from "./ring-color";
import type { RGB, Rect } from "./types";

/**
 * 這一塊（段落）有沒有自己的底色：框外 2～4 pt 那一圈是純色、而且和 bg 不同（例如白紙上的黃底段落）。
 * 有的話改字要整段重寫、整塊底色一起重畫：只重寫改到的那幾行時，底色只補那幾行，
 * 段落變短後下面會留一條沒有字的色帶（第八輪：繁中段落取代改短）。
 */
export function hasOwnBackground(this: PdfEditorEngine, i: number, bbox: Rect, bg: RGB): boolean {
  const ring = this.backgroundStats(i, [bbox[0] - 2, bbox[1] - 2, bbox[2] + 2, bbox[3] + 2], 2, true);
  return ring.spread <= 6 && bg.some((v, k) => Math.abs(v - ring.color[k]) > 16 / 255);
}

/** 偵測區塊底色：外擴 pad pt 渲染，取出現最多次的顏色 */
export function detectBackground(this: PdfEditorEngine, i: number, bbox: Rect, pad = 2): RGB {
  return this.backgroundStats(i, bbox, pad).color;
}

/**
 * 字後面幾乎整片是同一個顏色（例如之前補上、剛好只蓋到文字框的底色）：以框內為準，回傳那一組顏色。
 * 否則框外那圈白色權重較大，會把黃底判成白色。
 * 字短或字粗時，筆畫邊緣的混色很多，底色只占五、六成，但混色分散在很多組、每組都很少：
 * 最多的那組占四成以上、又是第二多的 3 倍以上也算（第十二輪，Muse：套用後底色欄變回白色，再改長時多出來的部分是白底）。
 */
export function solidBehindText(groups: Map<number, number>, total: number): number | null {
  const [top, next] = [...groups].sort((a, b) => b[1] - a[1]);
  if (!top || total < 40) return null;
  return top[1] >= 0.7 * total || (top[1] >= 0.4 * total && top[1] >= 3 * (next?.[1] ?? 0)) ? top[0] : null;
}

/**
 * 底色，以及背景是不是一整片同樣的顏色：spread＝框外那一圈（不算字）亮度的 10%～90% 範圍，
 * 漸層、照片會比較大（純色背景是 0）
 */
export function backgroundStats(this: PdfEditorEngine, i: number, bbox: Rect, pad = 2, ringOnly = false): { color: RGB; spread: number } {
  let c = this.bgCache.get(i);
  if (!c) {
    const pix = this.requireDoc().loadPage(i).toPixmap(mupdf.Matrix.scale(BG_SCALE, BG_SCALE), mupdf.ColorSpace.DeviceRGB, false);
    // getPixels() 是 WASM 記憶體視圖，記憶體擴充後會失效 → 複製
    c = { w: pix.getWidth(), h: pix.getHeight(), stride: pix.getStride(), n: pix.getNumberOfComponents(), px: Uint8Array.from(pix.getPixels()) };
    pix.destroy();
    this.bgCache.set(i, c);
  }
  const x0 = Math.max(0, Math.floor((bbox[0] - pad) * BG_SCALE)), y0 = Math.max(0, Math.floor((bbox[1] - pad) * BG_SCALE));
  const x1 = Math.min(c.w, Math.ceil((bbox[2] + pad) * BG_SCALE)), y1 = Math.min(c.h, Math.ceil((bbox[3] + pad) * BG_SCALE));
  // 範圍內的字（含陰影）的顏色不算底色：漸層背景每個像素都略有不同，原本「出現最多次的顏色」會變成白字本身（Canva 深藍漸層上的白字）。
  // 相近的顏色歸成一組（每色 16 階），取最多的那一組裡最常出現的顏色；框外那一圈多半是背景，權重加大
  const ink = this.loadSpans(i).spans.filter(o => o.bbox[0] < bbox[2] && o.bbox[2] > bbox[0] && o.bbox[1] < bbox[3] && o.bbox[3] > bbox[1])
    .flatMap(o => o.shadow ? [o.color, o.shadow.color] : [o.color]).map(v => v.map(x => x * 255));
  const isInk = (r: number, g: number, b: number) => ink.some(v => Math.abs(v[0] - r) < 40 && Math.abs(v[1] - g) < 40 && Math.abs(v[2] - b) < 40);
  const ix0 = bbox[0] * BG_SCALE, iy0 = bbox[1] * BG_SCALE, ix1 = bbox[2] * BG_SCALE, iy1 = bbox[3] * BG_SCALE;
  const buckets = new Map<number, number>(), inBuckets = new Map<number, number>();
  let inN = 0;
  const exact = new Map<number, number>(), exactBg = new Map<number, number>();
  const ring: number[] = [];
  const outside: number[] = [];
  const quant = (key: number) => (((key >> 20) & 15) << 8) | (((key >> 12) & 15) << 4) | ((key >> 4) & 15);
  const step = Math.max(1, Math.floor(((x1 - x0) * (y1 - y0)) / 4000));
  let k = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (k++ % step) continue;
    const p = y * c.stride + x * c.n, r = c.px[p], g = c.px[p + 1], b = c.px[p + 2];
    const key = (r << 16) | (g << 8) | b;
    exact.set(key, (exact.get(key) ?? 0) + 1);
    const inside = x >= ix0 && x < ix1 && y >= iy0 && y < iy1;
    if (ringOnly && !inside) outside.push(key);
    if (isInk(r, g, b)) continue;
    if (inside && ringOnly) continue;
    const w = inside ? 1 : 4;
    if (inside) { inN++; inBuckets.set(quant(key), (inBuckets.get(quant(key)) ?? 0) + 1); }
    if (!inside) ring.push(0.299 * r + 0.587 * g + 0.114 * b);
    const q = quant(key);
    buckets.set(q, (buckets.get(q) ?? 0) + w);
    exactBg.set(key, (exactBg.get(key) ?? 0) + w);
  }
  // 只看框外那一圈、而那一圈大半和字同色：那是頁面，不是字
  if (ringOnly && inkIsPage(outside.length, ring.length)) return plainRing(outside);
  const rgb = (key: number): RGB => [(key >> 16) / 255, ((key >> 8) & 255) / 255, (key & 255) / 255];
  if (buckets.size) {
    let bq = 0, bn = -1;
    for (const [q, n] of buckets) if (n > bn) { bq = q; bn = n; }
    bq = solidBehindText(inBuckets, inN) ?? bq;
    let best = 0, bestN = -1;
    for (const [key, n] of exactBg) if (quant(key) === bq && n > bestN) { best = key; bestN = n; }
    ring.sort((a, b) => a - b);
    const spread = ring.length >= 10 ? ring[Math.floor(ring.length * 0.9)] - ring[Math.floor(ring.length * 0.1)] : 0;
    return { color: rgb(best), spread };
  }
  // 整塊都是字的顏色（例如白底白字）：退回出現最多次的顏色
  if (exact.size === 0) return { color: [1, 1, 1], spread: 0 };
  let best = 0xffffff, bestN = -1;
  for (const [key, n] of exact) if (n > bestN) { best = key; bestN = n; }
  return { color: rgb(best), spread: 0 };
}
