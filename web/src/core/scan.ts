/**
 * 掃描頁改字的影像處理（純像素運算，不碰 PDF）：
 * 擦掉一行字（只換掉字的像素，紙張紋理、底線、表格框線留著），並量出字的顏色、墨跡範圍、筆畫粗細。
 *
 * 輸入是這一行附近的一塊 RGB 影像（region），box 是 OCR 給的行外框（region 內的像素座標）。
 */

export interface ScanErase {
  /** 擦掉字之後的影像（RGB，與輸入同大小） */
  patch: Uint8Array;
  /** 哪些像素被擦掉（1）：寫進 PDF 時只畫這些，其他地方透明，原圖不動 */
  mask: Uint8Array;
  /** 紙張顏色、字的顏色（0–1） */
  paper: [number, number, number];
  ink: [number, number, number];
  /** 擦掉的墨跡範圍（region 內的像素座標 [x0, y0, x1, y1]，x1/y1 不含）；沒有墨跡時是 null */
  inkBox: [number, number, number, number] | null;
  /** 直筆畫（豎）的粗細、橫筆畫的粗細（像素，中位數）：明體／襯線字橫細豎粗 */
  vStroke: number;
  hStroke: number;
  /** 擦掉的像素數、保留下來的框線像素數（測試用） */
  erased: number;
  ruled: number;
  /** 有字的墨跡的欄：連續的一段（region 內的像素 x，[左, 右)），一個字是一段或幾段；保留原字位置用 */
  segs: [number, number][];
}

const lumOf = (px: Uint8Array, k: number) => 0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2];

function percentile(a: number[], p: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
}

/** 決定性的亂數（同一塊影像每次擦出來都一樣） */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

export function eraseLine(px: Uint8Array, w: number, h: number, box: [number, number, number, number]): ScanErase {
  const n = w * h;
  const lum = new Float32Array(n);
  for (let p = 0; p < n; p++) lum[p] = lumOf(px, p * 3);
  const boxH = Math.max(1, box[3] - box[1]);

  // 1. 每一欄的紙張亮度：這一欄的亮部（字最多佔一部分），再左右取中位數去掉整欄都是字的地方
  const colPaper = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const col: number[] = [];
    for (let y = 0; y < h; y++) col.push(lum[y * w + x]);
    colPaper[x] = percentile(col, 0.8);
  }
  const R = Math.max(4, Math.round(boxH / 2));
  const paperLum = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const win: number[] = [];
    for (let k = Math.max(0, x - R); k <= Math.min(w - 1, x + R); k += 2) win.push(colPaper[k]);
    paperLum[x] = percentile(win, 0.5);
  }

  // 2. 比紙張明顯暗的像素 = 墨跡候選（字、底線、框線）
  const dark = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    const t = Math.max(28, paperLum[x] * 0.16);
    if (lum[p] < paperLum[x] - t) dark[p] = 1;
  }

  // 3. 框線：很長的橫向連續墨跡（底線、表格橫線），或從上到下貫穿整塊的直線（表格直線）→ 留著不擦
  const rule = new Uint8Array(n);
  const minH = Math.max(12, boxH * 2.6);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!dark[y * w + x]) { x++; continue; }
      let e = x;
      while (e < w && dark[y * w + e]) e++;
      if (e - x >= minH) for (let k = x; k < e; k++) rule[y * w + k] = 1;
      x = e;
    }
  }
  const minV = Math.max(boxH * 1.35, Math.min(h - 2, boxH + 6));
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!dark[y * w + x]) { y++; continue; }
      let e = y;
      while (e < h && dark[e * w + x]) e++;
      if (e - y >= minV) for (let k = y; k < e; k++) rule[k * w + x] = 1;
      y = e;
    }
  }
  // 框線邊緣的反鋸齒（比紙暗一點點的像素）也算框線
  const ruleGrow = new Uint8Array(rule);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!rule[y * w + x]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w && lum[yy * w + xx] < paperLum[xx] - 8) ruleGrow[yy * w + xx] = 1;
    }
  }

  // 4. 字 = 墨跡候選扣掉框線；只擦「碰到 OCR 行外框」的連通區塊（鄰行伸過來的筆畫不動）
  const text = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (dark[p] && !ruleGrow[p]) text[p] = 1;
  const keep = new Uint8Array(n);
  const inBox = (x: number, y: number) => x >= box[0] - 1 && x < box[2] + 1 && y >= box[1] - 1 && y < box[3] + 1;
  const stack: number[] = [];
  let ix0 = w, iy0 = h, ix1 = -1, iy1 = -1;
  for (let p = 0; p < n; p++) {
    if (!text[p] || keep[p]) continue;
    const comp: number[] = [];
    let touches = false;
    keep[p] = 2; stack.push(p);
    while (stack.length) {
      const q = stack.pop()!;
      comp.push(q);
      const x = q % w, y = (q - x) / w;
      if (inBox(x, y)) touches = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
        const r = yy * w + xx;
        if (text[r] && !keep[r]) { keep[r] = 2; stack.push(r); }
      }
    }
    for (const q of comp) keep[q] = touches ? 1 : 3;
    if (touches) for (const q of comp) {
      const x = q % w, y = (q - x) / w;
      if (x < ix0) ix0 = x; if (x > ix1) ix1 = x; if (y < iy0) iy0 = y; if (y > iy1) iy1 = y;
    }
  }
  const ink = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (keep[p] === 1) ink[p] = 1;

  // 每一欄的墨跡像素數 → 連續有墨跡的欄 = 一段；雜點（只有幾個像素的段）不算
  const colInk = new Int32Array(w);
  for (let p = 0; p < n; p++) if (ink[p]) colInk[p % w]++;
  const segs: [number, number][] = [];
  const speck = Math.max(2, (boxH / 25) ** 2);
  for (let x = 0, start = -1, sum = 0; x <= w; x++) {
    if (x < w && colInk[x]) { if (start < 0) { start = x; sum = 0; } sum += colInk[x]; continue; }
    if (start >= 0 && sum >= speck) segs.push([start, x]);
    start = -1;
  }

  // 5. 字的顏色：最暗那幾成墨跡的平均（邊緣反鋸齒偏淡）；筆畫粗細：橫向、縱向連續墨跡長度的中位數
  const inkL: number[] = [];
  for (let p = 0; p < n; p++) if (ink[p]) inkL.push(lum[p]);
  const cut = percentile(inkL, 0.3);
  let sr = 0, sg = 0, sb = 0, sc = 0;
  for (let p = 0; p < n; p++) if (ink[p] && lum[p] <= cut) { sr += px[p * 3]; sg += px[p * 3 + 1]; sb += px[p * 3 + 2]; sc++; }
  // 筆畫粗細用灰階覆蓋率算到次像素（200 dpi 的掃描，一筆只有兩三個像素寬）：
  // 一段連續墨跡（含兩側各一個淡邊像素）每個像素的「黑的程度」加總 = 這一筆的粗細。太長的是筆畫的長度方向，不算。
  const core = cut;
  const runs = (horizontal: boolean) => {
    const out: number[] = [];
    const A = horizontal ? h : w, B = horizontal ? w : h;
    const at = (a: number, b: number) => (horizontal ? a * w + b : b * w + a);
    const maxLen = Math.max(3, boxH * 0.3);
    const cover = (a: number, b: number) => {
      if (b < 0 || b >= B) return 0;
      const p = at(a, b), x = horizontal ? b : a;
      const span = paperLum[x] - core;
      return span > 1 ? Math.max(0, Math.min(1, (paperLum[x] - lum[p]) / span)) : 0;
    };
    for (let a = 0; a < A; a++) {
      let b = 0;
      while (b < B) {
        if (!ink[at(a, b)]) { b++; continue; }
        let e = b;
        while (e < B && ink[at(a, e)]) e++;
        if (e - b <= maxLen) {
          let t = cover(a, b - 1) + cover(a, e);
          for (let k = b; k < e; k++) t += cover(a, k);
          out.push(t);
        }
        b = e;
      }
    }
    return out;
  };
  const vStroke = percentile(runs(true), 0.5), hStroke = percentile(runs(false), 0.5);

  // 6. 擦掉：墨跡（往外擴一點，含反鋸齒的淡邊）換成紙色，加上從附近紙張取樣的紋理
  // 字的邊緣有一圈淡淡的反鋸齒、JPEG 的漣漪，比「墨跡候選」的門檻淡：字附近幾個像素內、只要比紙暗一點的都算字，
  // 再整圈往外擴，補丁的邊緣才會落在乾淨的紙上（否則縮小顯示時邊緣混色，看得到舊字的輪廓）
  const dilate = (src: Uint8Array, r: number, accept: (p: number) => boolean) => {
    const out = new Uint8Array(src);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!src[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
        const q = yy * w + xx;
        if (!out[q] && accept(q)) out[q] = 1;
      }
    }
    return out;
  };
  const halo = Math.max(2, Math.round(boxH / 12));
  const notOther = (q: number) => !ruleGrow[q] && keep[q] !== 3;
  let mask = ink;
  // 一圈一圈往外長：只吃和紙色有差的像素（反鋸齒的淡邊偏暗、JPEG 漣漪偏亮），長到 halo 為止
  for (let k = 0; k < halo; k++) mask = dilate(mask, 1, q => notOther(q) && Math.abs(lum[q] - paperLum[q % w]) > 7);
  mask = dilate(mask, Math.max(2, Math.round(boxH / 15)), notOther);
  // 每一欄的紙色（RGB）：這一欄沒被擦、不是框線、亮度接近紙張的像素平均，再左右平滑
  const colRGB = new Float32Array(w * 3);
  const colN = new Float32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (mask[p] || dark[p] || Math.abs(lum[p] - paperLum[x]) > 18) continue;
    colRGB[x * 3] += px[p * 3]; colRGB[x * 3 + 1] += px[p * 3 + 1]; colRGB[x * 3 + 2] += px[p * 3 + 2]; colN[x]++;
  }
  const paperRGB = new Float32Array(w * 3);
  let pr = 0, pg = 0, pb = 0, pc = 0;
  for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, c = 0;
    for (let k = Math.max(0, x - R); k <= Math.min(w - 1, x + R); k++) { r += colRGB[k * 3]; g += colRGB[k * 3 + 1]; b += colRGB[k * 3 + 2]; c += colN[k]; }
    if (c) { paperRGB[x * 3] = r / c; paperRGB[x * 3 + 1] = g / c; paperRGB[x * 3 + 2] = b / c; pr += r / c; pg += g / c; pb += b / c; pc++; }
    else paperRGB[x * 3] = paperRGB[x * 3 + 1] = paperRGB[x * 3 + 2] = paperLum[x];
  }
  const patch = Uint8Array.from(px);
  const rand = rng(w * 7919 + h * 104729 + (ix0 >= 0 ? ix0 : 0));
  let erased = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!mask[p]) continue;
    erased++;
    // 紋理：附近一個沒有字的像素和它那一欄紙色的差（雜點、紙纖維），沒找到就用平的紙色
    let dr = 0, dg = 0, db = 0;
    for (let tries = 0; tries < 8; tries++) {
      const xx = Math.min(w - 1, Math.max(0, x + Math.round((rand() - 0.5) * 4 * R)));
      const yy = Math.floor(rand() * h);
      const q = yy * w + xx;
      if (mask[q] || dark[q] || ruleGrow[q]) continue;
      dr = px[q * 3] - paperRGB[xx * 3]; dg = px[q * 3 + 1] - paperRGB[xx * 3 + 1]; db = px[q * 3 + 2] - paperRGB[xx * 3 + 2];
      break;
    }
    const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
    patch[p * 3] = clamp(paperRGB[x * 3] + dr);
    patch[p * 3 + 1] = clamp(paperRGB[x * 3 + 1] + dg);
    patch[p * 3 + 2] = clamp(paperRGB[x * 3 + 2] + db);
  }
  let ruled = 0;
  for (let p = 0; p < n; p++) if (ruleGrow[p] && dark[p]) ruled++;

  const paper: [number, number, number] = pc ? [pr / pc / 255, pg / pc / 255, pb / pc / 255] : [1, 1, 1];
  return {
    patch, mask, paper,
    ink: sc ? [sr / sc / 255, sg / sc / 255, sb / sc / 255] : [0, 0, 0],
    inkBox: ix1 >= 0 ? [ix0, iy0, ix1 + 1, iy1 + 1] : null,
    vStroke, hStroke, erased, ruled, segs,
  };
}

/**
 * 把原圖裡的一個字形貼到補丁上：照每個像素「多黑」（介於紙色和字色之間的比例）疊上字色，
 * 原字的筆觸、邊緣的模糊、掃描的雜點都跟著過來，看起來和原本的字一樣。
 * dst：補丁（RGB，w×h），dmask：補丁要畫的像素（貼到的地方設成 1）；
 * src：來源影像（RGB，sw×sh），rect：來源字的範圍（來源像素 [x0, y0, x1, y1)）；
 * dx、dy：來源像素到補丁像素的位移；paperL、inkL：來源的紙色、字色亮度（0–255）；
 * ink：換成這個字色（0–255，使用者改了顏色時）；null＝保留原本的顏色：像墨水印在紙上一樣用相乘疊上去
 * （補丁 × 來源 ÷ 來源紙色），沒改到的字貼回原位時和原圖的像素一模一樣。paper：來源的紙色（RGB，0–255）
 */
export function pasteGlyph(dst: Uint8Array, dmask: Uint8Array, w: number, h: number, src: Uint8Array, sw: number, sh: number,
  rect: [number, number, number, number], dx: number, dy: number, paperL: number, inkL: number,
  ink: [number, number, number] | null, paper: [number, number, number] = [paperL, paperL, paperL]): number {
  const span = paperL - inkL;
  if (span < 12) return 0;
  let n = 0;
  for (let y = Math.max(0, rect[1]); y < Math.min(sh, rect[3]); y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= h) continue;
    for (let x = Math.max(0, rect[0]); x < Math.min(sw, rect[2]); x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= w) continue;
      const s = (y * sw + x) * 3;
      let a = (paperL - lumOf(src, s)) / span;
      if (a <= 0.06) continue;
      if (a > 1) a = 1;
      const q = ty * w + tx;
      for (let c = 0; c < 3; c++) {
        const d = dst[q * 3 + c];
        dst[q * 3 + c] = ink ? Math.round(d * (1 - a) + ink[c] * a) : Math.min(255, Math.round(d * src[s + c] / Math.max(1, paper[c])));
      }
      dmask[q] = 1;
      n++;
    }
  }
  return n;
}

/** 兩個字黏在一起、共用一段墨跡時多加的代價（能分開對就分開對） */
const INK_PAIR_COST = 0.2;
/**
 * 把一行原字對到墨跡段：每個字分到連續的一段或幾段（「行」左右兩半分開、「い」兩筆分開），
 * 分法取每個字的墨跡寬最接近預期（替代字型裡這個字的字形寬）的那一種。
 * 掃描、低解析度時相鄰兩個字常黏在一起（「rn」、「17」）：兩個字也可以共用一段，依預期寬度比例切開（merged）。
 * segs：墨跡段（由左到右）；widths：每個字預期的墨跡寬；size：字級（代價以字級為單位）。
 * 回傳每個字的墨跡左右緣；怎麼分都差太多時回傳 null。
 */
export function matchInkDetail(segs: [number, number][], widths: number[], size: number): { ink: [number, number][]; merged: boolean[] } | null {
  const n = segs.length, m = widths.length;
  if (!m || n * 2 < m || size <= 0) return null;
  const INF = Number.POSITIVE_INFINITY;
  // best[k][i]：前 k 個字用掉前 i 段的最小代價；from 記下這一步從哪一段開始，pair＝這一步是兩個字共用
  const best = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(INF));
  const from = Array.from({ length: m + 1 }, () => new Int32Array(n + 1).fill(-1));
  const pair = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
  best[0][0] = 0;
  for (let k = 1; k <= m; k++) {
    const want = widths[k - 1];
    const want2 = k >= 2 ? widths[k - 2] + want : 0;
    for (let i = 1; i <= n; i++) {
      for (let j = i - 1; j >= 0; j--) {
        const width = segs[i - 1][1] - segs[j][0];
        if (width > want * 1.6 + size * 0.3) break;
        if (best[k - 1][j] === INF) continue;
        const c = best[k - 1][j] + Math.abs(width - want) / size;
        if (c < best[k][i]) { best[k][i] = c; from[k][i] = j; pair[k][i] = 0; }
      }
      if (k < 2) continue;
      for (let j = i - 1; j >= 0; j--) {
        const width = segs[i - 1][1] - segs[j][0];
        if (width > want2 * 1.3 + size * 0.3) break;
        if (best[k - 2][j] === INF) continue;
        const c = best[k - 2][j] + Math.abs(width - want2) / size + INK_PAIR_COST;
        if (c < best[k][i]) { best[k][i] = c; from[k][i] = j; pair[k][i] = 1; }
      }
    }
  }
  if (best[m][n] === INF || best[m][n] / m > 0.25) return null;
  const ink: [number, number][] = [], merged: boolean[] = [];
  for (let k = m, i = n; k >= 1;) {
    const j = from[k][i], a = segs[j][0], b = segs[i - 1][1];
    if (pair[k][i]) {
      const cut = a + (b - a) * widths[k - 2] / Math.max(1e-6, widths[k - 2] + widths[k - 1]);
      ink.unshift([a, cut], [cut, b]); merged.unshift(true, true); k -= 2;
    } else { ink.unshift([a, b]); merged.unshift(false); k--; }
    i = j;
  }
  return { ink, merged };
}
/** 同 matchInkDetail，只要每個字的墨跡左右緣 */
export function matchInk(segs: [number, number][], widths: number[], size: number): [number, number][] | null {
  return matchInkDetail(segs, widths, size)?.ink ?? null;
}

/** 字的風格：橫筆畫明顯比豎筆畫細 → 明體／襯線字 */
export function guessKind(e: Pick<ScanErase, "vStroke" | "hStroke">): "sans" | "serif" {
  if (!e.vStroke || !e.hStroke) return "sans";
  return e.hStroke / e.vStroke < 0.8 ? "serif" : "sans";
}
