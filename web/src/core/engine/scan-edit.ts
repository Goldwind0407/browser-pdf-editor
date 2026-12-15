/** 引擎方法：掃描頁改字（量原字的樣子、擦字補丁、借用原圖字形、寫上新字） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import type { FontKind } from "../fontname";
import { eraseLine, guessKind, matchInkDetail, pasteGlyph } from "../scan";
import type { HanRegion } from "../script-hint";
import { rgb255 } from "./geom";
import { SCAN_BODY_MIN, SCAN_BODY_SAMPLE, SCAN_BOLD_LATIN, SCAN_BOLD_REL, scanWeight } from "./scan-style";
import { COMPLEX_SCRIPT, ZERO_WIDTH, isCJK, scriptError } from "./text";
import { EngineError, type GlyphLib, type GlyphSrc, type NewObject, type RGB, type Rect, type Run, type ScanEditRequest, type ScanGlyph, type ScanLook, type ScanPlan, type ScanPos } from "./types";

// ---------------- 掃描頁改字 ----------------
/**
 * 這一行底下那張圖的像素格：sx、sy＝橫、直每 pt 幾個像素（掃描圖兩個方向常差一點點，
 * 例如 A4 300 dpi 是 2480×3508 像素放在 595.28×841.89 pt 上），ox、oy＝像素邊界的小數位移。
 * 擦字補丁用同一組像素格：沒改的地方和原圖像素一模一樣（沒對齊會重新取樣，整行看起來比原圖糊、偏一點）。
 * 一頁有好幾張圖（Canva 講義的每張表各是一張圖，解析度各不相同）：用蓋住這一行中心、最上層的那張；
 * 都沒蓋到就用最大的那張。
 */
export function scanGrid(this: PdfEditorEngine, i: number, line?: Rect): { sx: number; sy: number; ox: number; oy: number } {
  type Placed = { w: number; h: number; m: mupdf.Matrix };
  let area = 0, pick: Placed | null = null, under: Placed | null = null;
  const cx = line ? (line[0] + line[2]) / 2 : NaN, cy = line ? (line[1] + line[3]) / 2 : NaN;
  const page = this.requireDoc().loadPage(i);
  const dev = new mupdf.Device({
    fillImage(im, ctm) {
      const a = Math.hypot(ctm[0], ctm[1]), d = Math.hypot(ctm[2], ctm[3]);
      if (!(a > 0 && d > 0)) return;
      const g = { w: im.getWidth(), h: im.getHeight(), m: [...ctm] as mupdf.Matrix };
      if (a * d > area) { area = a * d; pick = g; }
      // 圖的範圍（單位正方形經 ctm 的外框）；後畫的在上層
      const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]];
      const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
      if (cx >= Math.min(...xs) && cx <= Math.max(...xs) && cy >= Math.min(...ys) && cy <= Math.max(...ys)) under = g;
    },
  });
  try { page.run(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  const g = (under ?? pick) as Placed | null;
  const clamp = (v: number) => Math.min(6, Math.max(2, v));
  if (!g) return { sx: 300 / 72, sy: 300 / 72, ox: 0, oy: 0 };
  const m = g.m;
  const sx = g.w / Math.hypot(m[0], m[1]), sy = g.h / Math.hypot(m[2], m[3]);
  // 圖沒有旋轉、解析度在上下限之內才照圖的像素格；否則兩個方向用同一個解析度
  if (Math.abs(m[1]) > 1e-6 || Math.abs(m[2]) > 1e-6 || clamp(sx) !== sx || clamp(sy) !== sy) {
    const S = clamp(Math.min(sx, sy));
    return { sx: S, sy: S, ox: 0, oy: 0 };
  }
  const frac = (v: number) => { const f = v - Math.floor(v); return f > 0.999 ? 0 : f; };
  return { sx, sy, ox: frac(m[4] * sx), oy: frac(m[5] * sy) };
}

/**
 * 量掃描頁上一行字的樣子，並做出擦字補丁。line：OCR 的行外框；avoid：其他行的外框（補丁不伸進去）。
 * 只換掉字的像素（底線、表格框線、紙張紋理留著），補丁其他地方透明。
 */
export function scanLook(this: PdfEditorEngine, i: number, line: Rect, avoid: Rect[] = []): ScanLook {
  const look = this.scanMeasure(i, line, avoid, true);
  // 這一行加上其他行＝整頁的行（選哪一行都一樣，量過一次就記住）
  const all = avoid.some(a => a.every((v, k) => v === line[k])) ? avoid : [...avoid, line];
  const body = all.length > SCAN_BODY_MIN ? this.scanBody(i, all) : null;
  return body ? { ...look, body } : look;
}

/**
 * 這一頁一般內文的筆畫粗細（豎筆畫 ÷ 墨跡高的中位數）：判斷粗體看「比同頁其他行粗多少」，
 * 不看絕對值（截圖、掃描的邊緣模糊，同樣是一般字，量出來的筆畫比向量字粗，固定門檻會把整頁判成粗體）。
 * lines：這一頁所有行的外框；最多取樣 SCAN_BODY_SAMPLE 行。
 */
export function scanBody(this: PdfEditorEngine, i: number, lines: Rect[]): number | null {
  lines = [...lines].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const key = `${i}|${lines.length}|${lines.map(r => r.map(v => v.toFixed(1)).join(",")).join(";")}`;
  if (this.scanBodyCache.has(key)) return this.scanBodyCache.get(key)!;
  const step = Math.max(1, lines.length / SCAN_BODY_SAMPLE);
  const ratios: number[] = [];
  for (let k = 0; k < lines.length && ratios.length < SCAN_BODY_SAMPLE; k += step) {
    try {
      const m = this.scanMeasure(i, lines[Math.floor(k)], lines, false);
      const inkH = m.inkBox[3] - m.inkBox[1];
      if (m.stroke.v > 0 && inkH > 1) ratios.push(m.stroke.v / inkH);
    } catch { /* 量不到的行略過 */ }
  }
  ratios.sort((a, b) => a - b);
  const v = ratios.length >= SCAN_BODY_MIN ? ratios[Math.floor(ratios.length / 2)] : null;
  this.scanBodyCache.set(key, v);
  return v;
}

/** 量一行字（png＝false 時只量、不做補丁圖，給量整頁內文粗細用） */
export function scanMeasure(this: PdfEditorEngine, i: number, line: Rect, avoid: Rect[], png: boolean): ScanLook {
  const { rgb, w, h, x0, y0, sx, sy, e } = this.scanCapture(i, line, avoid);
  const toPng = (cs: mupdf.ColorSpace, data: Uint8Array, n: number) => {
    if (!png) return new Uint8Array(0);
    const out = new mupdf.Pixmap(cs, [0, 0, w, h], false);
    try {
      const px = out.getPixels(), stride = out.getStride();
      for (let y = 0; y < h; y++) px.set(data.subarray(y * w * n, (y + 1) * w * n), y * stride);
      return out.asPNG().slice();
    } finally { out.destroy(); }
  };
  const patch = toPng(mupdf.ColorSpace.DeviceRGB, e.patch, 3);
  const mask = toPng(mupdf.ColorSpace.DeviceGray, e.mask.map(v => (v ? 255 : 0)), 1);
  const inkBox: Rect = e.inkBox
    ? [(e.inkBox[0] + x0) / sx, (e.inkBox[1] + y0) / sy, (e.inkBox[2] + x0) / sx, (e.inkBox[3] + y0) / sy]
    : [...line] as Rect;
  return {
    rect: [x0 / sx, y0 / sy, (x0 + w) / sx, (y0 + h) / sy], patch, mask, line: [...line] as Rect,
    paper: e.paper, ink: e.ink, inkBox, kind: guessKind(e), stroke: { v: e.vStroke / sx, h: e.hStroke / sy },
    segs: e.segs.map(([a, b]) => [(a + x0) / sx, (b + x0) / sx] as [number, number]),
    ...(png ? { src: toPng(mupdf.ColorSpace.DeviceRGB, rgb, 3) } : {}),
  };
}

/** 一行字附近的原圖（RGB）和擦字的結果 */
export function scanCapture(this: PdfEditorEngine, i: number, line: Rect, avoid: Rect[]) {
  const page = this.requireDoc().loadPage(i);
  const pb = page.getBounds();
  const { sx, sy, ox, oy } = this.scanGrid(i, line);
  const bh = Math.max(2, line[3] - line[1]);
  let top = line[1] - bh * 0.45, bottom = line[3] + bh * 0.45;
  const left = Math.max(pb[0], line[0] - bh * 0.8), right = Math.min(pb[2], line[2] + bh * 0.8);
  for (const a of avoid) {
    if (a[0] >= right || a[2] <= left || (a[1] === line[1] && a[3] === line[3] && a[0] === line[0])) continue;
    if (a[3] <= line[1] + bh * 0.25) top = Math.max(top, (a[3] + line[1]) / 2);
    else if (a[1] >= line[3] - bh * 0.25) bottom = Math.min(bottom, (a[1] + line[3]) / 2);
  }
  top = Math.max(pb[1], top); bottom = Math.min(pb[3], bottom);
  // 在「橫 sx、直 sy 倍，再退 (ox, oy)」的座標裡畫：圖的像素邊界落在整數上，補丁的每個像素就是原圖的一個像素
  const bb: Rect = [Math.floor(left * sx - ox), Math.floor(top * sy - oy), Math.ceil(right * sx - ox), Math.ceil(bottom * sy - oy)];
  const w = bb[2] - bb[0], h = bb[3] - bb[1];
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, bb, false);
  let rgb: Uint8Array;
  try {
    pix.clear(255);
    const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
    try { page.run(dev, [sx, 0, 0, sy, -ox, -oy]); } finally { dev.close(); }
    const stride = pix.getStride(), src = pix.getPixels();
    rgb = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) rgb.set(src.subarray(y * stride, y * stride + w * 3), y * w * 3);
  } finally { pix.destroy(); }
  const box: Rect = [Math.round(line[0] * sx - ox) - bb[0], Math.round(line[1] * sy - oy) - bb[1], Math.round(line[2] * sx - ox) - bb[0], Math.round(line[3] * sy - oy) - bb[1]];
  const e = eraseLine(rgb, w, h, box);
  // 像素 (x, y) → 頁面座標 ((x + x0) ÷ sx, (y + y0) ÷ sy)
  const x0 = bb[0] + ox, y0 = bb[1] + oy;
  return { rgb, w, h, x0, y0, sx, sy, e };
}

/** 掃描頁新字用的字型：全是英數字 → 內建的 Helvetica／Times（不必下載）；其他 → 依風格挑備援字型 */
export function scanFont(this: PdfEditorEngine, text: string, kind: FontKind, bold: boolean, name?: string, weight?: number, region?: HanRegion): { font: mupdf.Font; name: string; simple: boolean; weight: number; kind: FontKind } | null {
  const simple = (n: string) => {
    let font = this.baseFonts.get(n);
    if (!font) { font = new mupdf.Font(n); this.baseFonts.set(n, font); }
    return { font, name: n, simple: true, weight: /Bold/.test(n) ? 700 : 400, kind: (/Times/.test(n) ? "serif" : "sans") as FontKind };
  };
  if (name && /^(Helvetica|Times)/.test(name)) return simple(name);
  if (name) { const fb = this.fallbacks.find(f => f.name === name); if (fb) return { font: fb.font, name: fb.name, simple: false, weight: fb.weight ?? 400, kind: fb.kind ?? "sans" }; }
  if (/^[\x20-\x7e\n]*$/.test(text)) {
    const serif = kind === "serif" || kind === "kai";
    return simple(serif ? (bold ? "Times-Bold" : "Times-Roman") : (bold ? "Helvetica-Bold" : "Helvetica"));
  }
  // 有假名、韓文的行一定用日文、韓文字形；只有漢字的行照呼叫端指定的地區
  const own = this.hanRegionFor(text);
  const fb = this.pickFallback(text, { kind, weight: weight ?? (bold ? 700 : 400), region: own === "JP" || own === "KR" ? own : (region ?? own) });
  return fb ? { font: fb.font, name: fb.name, simple: false, weight: fb.weight ?? 400, kind: fb.kind ?? "sans" } : null;
}

/** 字形的墨跡範圍（em，y 向上：[左, 下, 右, 上]） */
export function glyphBox(this: PdfEditorEngine, font: mupdf.Font, gid: number): Rect | null {
  let m = this.glyphBoxCache.get(font);
  if (!m) { m = new Map(); this.glyphBoxCache.set(font, m); }
  if (m.has(gid)) return m.get(gid)!;
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 170, 170], false);
  let r: Rect | null = null;
  try {
    pix.clear(255);
    const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
    const t = new mupdf.Text();
    t.showGlyph(font, [100, 0, 0, -100, 25, 130], gid, 0);
    dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
    dev.close();
    const px = pix.getPixels();
    let x0 = 999, y0 = 999, x1 = -1, y1 = -1;
    for (let y = 0; y < 170; y++) for (let x = 0; x < 170; x++) if (px[y * 170 + x] < 128) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 >= 0) r = [(x0 - 25) / 100, (130 - y1 - 1) / 100, (x1 + 1 - 25) / 100, (130 - y0) / 100];
  } finally { pix.destroy(); }
  m.set(gid, r);
  return r;
}

/** 掃描頁改字的規劃：用哪個字型、字級、位置、字距（依原字的墨跡範圍和原本的字反推）；粗體也在知道字級後判斷 */
export function planScan(this: PdfEditorEngine, i: number, req: ScanEditRequest): ScanPlan {
  const look = req.look;
  const kind = req.kind ?? look.kind;
  const ink = look.inkBox;
  const inkH = Math.max(1, ink[3] - ink[1]), inkW = Math.max(1, ink[2] - ink[0]);
  const orig = [...req.orig.trim()];
  const visible = orig.filter(ch => !/\s/.test(ch));
  const cjk = visible.filter(ch => isCJK(ch)).length >= visible.length / 2;
  const rough = { size: inkH / 0.86, x: ink[0], baseline: ink[3] };
  if (COMPLEX_SCRIPT.test(req.text)) return { source: null, exact: false, unsupported: "script", missing: [], ...rough, bold: !!req.bold, kind };
  // 使用者指定了字型（例如電腦上的字型）就用它；否則依風格、粗細、地區挑備援字型
  const pick = (bold: boolean, weight?: number) => this.scanFont(req.text.trim() ? req.text : req.text + req.orig, kind, bold, req.font, weight, req.region);
  const measure = (f: NonNullable<ReturnType<typeof pick>>) => {
    const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
    const box = (ch?: string) => (ch && gid(ch) > 0 ? this.glyphBox(f.font, gid(ch)) : null);
    // 原本那些字在這套字型裡的墨跡上下緣 → 字級 = 原字墨跡高 ÷ 字形墨跡高
    let gt = -Infinity, gb = Infinity;
    for (const ch of visible) { const b = box(ch); if (b) { gt = Math.max(gt, b[3]); gb = Math.min(gb, b[1]); } }
    const fit = gt > gb;
    const auto = Math.min(inkH * 1.8, Math.max(inkH * 0.6, fit ? inkH / (gt - gb) : inkH / 0.86));
    const first = box(visible[0]), lastCh = visible.at(-1), last = box(lastCh);
    const x = ink[0] - (first ? first[0] : 0) * auto;
    const baseline = fit ? ink[3] + gb * auto : ink[3] - inkH * 0.1;
    // 字距：照原字的寬度。中日韓字（常見字距拉開、左右對齊）用字距 Tc；英文用水平比例 Tz（原字型比替代字型窄或寬）
    let tcEm: number | undefined, tz: number | undefined;
    if (orig.length > 1 && fit) {
      const adv = orig.reduce((w, ch) => { const g = gid(ch); return w + (g > 0 ? f.font.advanceGlyph(g) : 0.5); }, 0);
      const lastAdv = lastCh && gid(lastCh) > 0 ? f.font.advanceGlyph(gid(lastCh)) : 0;
      const natural = (adv - (first ? first[0] : 0) - (last ? lastAdv - last[2] : 0)) * auto;
      if (cjk) {
        const v = (inkW - natural) / (orig.length - 1) / auto;
        if (Math.abs(v) > 0.02) tcEm = Math.min(0.8, Math.max(-0.1, v));
      } else if (natural > 0) {
        const v = inkW / natural;
        if (Math.abs(v - 1) > 0.02) tz = Math.min(1.2, Math.max(0.8, v));
      }
    }
    return { auto, x, baseline, tcEm, tz };
  };
  let bold = !!req.bold;
  let f = pick(bold);
  let m = f ? measure(f) : null;
  let weight = bold ? 700 : 400;
  // 還沒有字型時（介面還沒下載）用粗估的字級先判斷，介面才知道該下載哪一個字重
  if (req.bold === undefined && (m || !f)) {
    const ratio = look.stroke.v / (m ? m.auto : rough.size);
    if (cjk) {
      // 中日韓字：豎筆畫 ÷ 字級對照字重。量到的絕對值會隨來源偏移（200 dpi JPEG 掃描偏細、放大的截圖偏粗），
      // 所以粗體主要看「比同頁內文粗多少」，同頁行數太少才用絕對值。
      // 不是粗體的行：一般或中等字重（截圖裡偏粗的明體用中等最像；量起來偏細不降成細體，掃描本來就會量細）
      const est = scanWeight(ratio, kind);
      bold = look.body ? look.stroke.v / inkH / look.body > SCAN_BOLD_REL && est > 420 : est >= 600;
      weight = bold ? 700 : est >= 450 ? 500 : 400;
    } else {
      // 英數字：豎筆畫粗細 ÷ 字級
      bold = ratio > SCAN_BOLD_LATIN;
      weight = bold ? 700 : 400;
    }
    if (f && (bold || weight !== 400)) { f = pick(bold, weight); m = f ? measure(f) : null; }
  }
  const missing = f ? [...new Set([...req.text.replace(/\s/g, "")].filter(ch => !f!.simple && f!.font.encodeCharacter(ch.codePointAt(0)!) <= 0))] : [...new Set(req.text.replace(/\s/g, ""))];
  if (!f || !m || missing.length) return { source: null, exact: false, missing, needFontFor: "", ...rough, bold, kind, weight, font: { baseFont: "", kind, weight } };
  const size = req.size ?? m.auto;
  // 使用者改了字級：原字的位置就對不上了，照平均字距排
  const pos = req.size === undefined ? this.scanPositions(f, look, orig.join(""), req.text, size, m.tz ?? 1, (m.tcEm ?? 0) * size) : undefined;
  const xs = pos?.xs;
  // 風格「依原字」時，能用原圖字形的字就用原圖的；使用者自己選了風格、字型：整行照他選的寫（不混兩種樣子）
  const asIs = req.kind === undefined && req.bold === undefined && !req.font;
  const glyphs = pos && asIs ? this.scanGlyphs(i, req, f, size, m.baseline, pos) : undefined;
  return {
    source: "fallback", exact: false, fallbackName: f.name, fontName: f.name, missing: [],
    ...(bold && f.weight < 600 ? { fauxBold: true as const } : {}),
    font: { baseFont: "", kind: f.kind, weight: f.weight },
    size, x: xs ? xs[0] : m.x, baseline: m.baseline, bold, kind, weight,
    ...(m.tcEm !== undefined ? { tc: m.tcEm * size } : {}), ...(m.tz !== undefined ? { tz: m.tz } : {}),
    ...(xs ? { xs } : {}),
    ...(pos && glyphs?.some(Boolean) ? { glyphs, fontChars: [...new Set(pos.N.filter((ch, k) => !/\s/.test(ch) && !glyphs[k]))].join("") } : {}),
  };
}

/**
 * 一行新字每個字的原點 x。原稿字和字之間的空隙不一定一樣（日文講義詞和詞之間空得比較開），整行用同一個字距會跑掉，所以：
 * 沒改到的字（和原字相同的開頭、結尾）留在原位；改到的字從被換掉的第一個字的位置照字型字寬排（字數一樣、字寬相近時一個對一個放）；
 * 後面沒改到的字整段平移（新字比較長或短時）。
 * 對不出原字位置（字黏在一起、OCR 的字數和墨跡對不起來）時回傳 undefined：照整行平均字距排。
 * th：水平比例（Tz）；tcFit：整行平均字距（原字太少、量不出一般字距時用）。
 */
export function scanPositions(this: PdfEditorEngine, f: { font: mupdf.Font; simple: boolean }, look: ScanLook, orig: string, text: string, size: number, th: number, tcFit: number): ScanPos | undefined {
  if (!look.segs?.length || text.includes("\n")) return undefined;
  const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
  const adv = (ch: string) => { const g = gid(ch); return g > 0 ? f.font.advanceGlyph(g) : isCJK(ch) ? 1 : 0.5; };
  const box = (ch: string) => { const g = gid(ch); return g > 0 ? this.glyphBox(f.font, g) : null; };
  const O = [...orig].filter(ch => !ZERO_WIDTH.test(ch)), N = [...text].filter(ch => !ZERO_WIDTH.test(ch));
  if (!O.length || !N.length) return undefined;
  const vis = O.flatMap((ch, k) => (/\s/.test(ch) ? [] : [k]));
  const want = vis.map(k => { const b = box(O[k]); return (b ? b[2] - b[0] : isCJK(O[k]) ? 0.9 : 0.5) * size; });
  const match = matchInkDetail(look.segs, want, size);
  if (!match) return undefined;
  const ink = match.ink;
  // 原字的原點 = 墨跡中心 − 字形墨跡中心
  const P: number[] = new Array(O.length).fill(NaN);
  vis.forEach((k, v) => { const b = box(O[k]); P[k] = (ink[v][0] + ink[v][1]) / 2 - (b ? (b[0] + b[2]) / 2 : adv(O[k]) / 2) * size; });
  // 一般字距：相鄰兩字原點的距離扣掉字寬，取偏小的中位數（詞和詞之間空得開的不算）
  const gaps: number[] = [];
  for (let k = 0; k + 1 < O.length; k++) if (!isNaN(P[k]) && !isNaN(P[k + 1])) gaps.push(P[k + 1] - P[k] - adv(O[k]) * size * th);
  gaps.sort((a, b) => a - b);
  const tc = gaps.length >= 2 ? gaps[Math.floor((gaps.length - 1) / 2)] : tcFit;
  const step = (ch: string) => adv(ch) * size * th + tc;
  // 原字裡的空白（沒有墨跡）：接在前一個字後面
  for (let k = 1; k < O.length; k++) if (isNaN(P[k])) P[k] = P[k - 1] + step(O[k - 1]);
  let p = 0;
  while (p < O.length && p < N.length && O[p] === N[p]) p++;
  let s = 0;
  while (s < O.length - p && s < N.length - p && O[O.length - 1 - s] === N[N.length - 1 - s]) s++;
  const oMid = O.slice(p, O.length - s), nMid = N.slice(p, N.length - s);
  const X = P.slice(0, p);
  const start = oMid.length ? P[p] : p > 0 ? P[p - 1] + step(O[p - 1]) : P[0];
  const oEnd = oMid.length ? P[p + oMid.length - 1] + step(oMid.at(-1)!) : start;
  const same = oMid.length === nMid.length && nMid.every((ch, k) => Math.abs(adv(ch) - adv(oMid[k])) < 0.1);
  let cur = start;
  for (const [k, ch] of nMid.entries()) { const x = same ? P[p + k] : cur; X.push(x); cur = x + step(ch); }
  let delta = same ? 0 : cur - oEnd;
  // 整段刪掉（前後都有字）：刪掉的詞前後各有一個空隙，只留一個（比較寬的那個）；刪掉開頭：後面的字從原本的起點開始
  if (!nMid.length && oMid.length && s > 0) {
    const next = P[O.length - s];
    if (p === 0) delta = P[0] - next;
    else {
      const prefEnd = P[p - 1] + step(O[p - 1]);
      delta = prefEnd + Math.max(0, P[p] - prefEnd, next - oEnd) - next;
    }
  }
  for (let k = O.length - s; k < O.length; k++) X.push(P[k] + delta);
  if (!X.every(Number.isFinite) || X.length !== N.length) return undefined;
  // 每個原字的墨跡左右緣；新字裡沒改到的字（開頭、結尾相同的部分）對到第幾個原字
  const inkOf: ([number, number] | undefined)[] = new Array(O.length).fill(undefined);
  const merged: boolean[] = new Array(O.length).fill(false);
  vis.forEach((k, v) => { inkOf[k] = ink[v]; merged[k] = match.merged[v]; });
  const keep = N.map((_, k) => (k < p ? k : k >= N.length - s ? O.length - (N.length - k) : null));
  return { xs: X, P, ink: inkOf, keep, O, N, merged };
}

/**
 * 新字每個字畫成什麼：能用原圖的字形就用原圖的（看起來和原本完全一樣），null＝原圖裡沒有，用字型寫。
 * 沒改到的字用它自己原本的樣子（後面的字整段平移時跟著移）；改到的字先找這一行、再找同一頁其他行（sources）裡同一個字，
 * 那一行的字級、風格、粗細要和這一行差不多才用（標題的粗體大字不拿來補內文）。
 */
export function scanGlyphs(this: PdfEditorEngine, i: number, req: ScanEditRequest, f: { font: mupdf.Font; simple: boolean }, size: number, baseline: number, pos: ScanPos): (ScanGlyph | null)[] {
  const look = req.look;
  const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
  const box = (ch: string) => { const g = gid(ch); return g > 0 ? this.glyphBox(f.font, g) : null; };
  const center = (ch: string) => { const b = box(ch); const g = gid(ch); return b ? (b[0] + b[2]) / 2 : (g > 0 ? f.font.advanceGlyph(g) : 1) / 2; };
  const libs: GlyphLib[] = [];
  const own = new Map<string, [number, number]>();
  pos.O.forEach((ch, j) => { const ink = pos.ink[j]; if (ink && !pos.merged[j] && !own.has(ch)) own.set(ch, ink); });
  libs.push({ line: look.line, y0: look.inkBox[1], y1: look.inkBox[3], dy: 0, chars: own });
  const need = new Set(pos.N.filter((ch, k) => pos.keep[k] === null && !/\s/.test(ch) && !own.has(ch)));
  if (need.size && req.sources?.length) {
    const avoid = [look.line, ...req.sources.map(s => s.line)];
    const hits = (s: { text: string }) => new Set([...s.text].filter(ch => need.has(ch))).size;
    const cands = req.sources.filter(s => hits(s) > 0).sort((a, b) => hits(b) - hits(a)).slice(0, 8);
    for (const s of cands) {
      if (!need.size) break;
      if (![...s.text].some(ch => need.has(ch))) continue;
      const lib = this.glyphLib(i, s, avoid, f, size, baseline, look);
      if (!lib) continue;
      libs.push(lib);
      for (const ch of lib.chars.keys()) need.delete(ch);
    }
  }
  // 貼上去的位置要在補丁範圍內（補丁外面畫不出來）
  const [rx0, ry0, rx1, ry1] = look.rect;
  const fits = (g: ScanGlyph) => g.x0 + g.dx >= rx0 && g.x1 + g.dx <= rx1 && g.y0 + g.dy >= ry0 && g.y1 + g.dy <= ry1;
  return pos.N.map((ch, k) => {
    if (/\s/.test(ch)) return null;
    const j = pos.keep[k];
    if (j !== null && pos.ink[j]) {
      const [a, b] = pos.ink[j]!;
      const g = { line: look.line, x0: a, x1: b, y0: look.inkBox[1], y1: look.inkBox[3], dx: pos.xs[k] - pos.P[j], dy: 0 };
      return fits(g) ? g : null;
    }
    for (const lib of libs) {
      const ink = lib.chars.get(ch);
      if (!ink) continue;
      const g = { line: lib.line, x0: ink[0], x1: ink[1], y0: lib.y0, y1: lib.y1, dx: pos.xs[k] + center(ch) * size - (ink[0] + ink[1]) / 2, dy: lib.dy };
      return fits(g) ? g : null;
    }
    return null;
  });
}

export function glyphSrc(this: PdfEditorEngine, i: number, line: Rect, avoid: Rect[]): GlyphSrc | null {
  const key = `${i}|${this.pageOpCount}|${line.map(v => v.toFixed(2)).join(",")}`;
  if (this.glyphSrcCache.has(key)) return this.glyphSrcCache.get(key)!;
  let out: GlyphSrc | null = null;
  try {
    const c = this.scanCapture(i, line, avoid);
    if (c.e.inkBox) {
      const { sx, sy, x0, y0 } = c;
      const L = (rgb: number[]) => 255 * (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]);
      out = {
        rgb: c.rgb, w: c.w, h: c.h, x0: x0 / sx, y0: y0 / sy, sx, sy, paperL: L(c.e.paper), inkL: L(c.e.ink), paper: rgb255(c.e.paper),
        inkBox: [(c.e.inkBox[0] + x0) / sx, (c.e.inkBox[1] + y0) / sy, (c.e.inkBox[2] + x0) / sx, (c.e.inkBox[3] + y0) / sy],
        segs: c.e.segs.map(([a, b]) => [(a + x0) / sx, (b + x0) / sx] as [number, number]),
        kind: guessKind(c.e), strokeV: c.e.vStroke / sx,
      };
    }
  } catch { out = null; }
  this.glyphSrcCache.set(key, out);
  return out;
}

/** 另一行能借用的字形：字級、風格、粗細和這一行差不多才算；每個字的墨跡範圍 */
export function glyphLib(this: PdfEditorEngine, i: number, s: { line: Rect; text: string }, avoid: Rect[], f: { font: mupdf.Font; simple: boolean }, size: number, baseline: number, look: ScanLook): GlyphLib | null {
  const src = this.glyphSrc(i, s.line, avoid);
  if (!src) return null;
  const gid = (ch: string) => (f.simple ? f.font.encodeCharacter(ch.charCodeAt(0)) : f.font.encodeCharacter(ch.codePointAt(0)!));
  const box = (ch: string) => { const g = gid(ch); return g > 0 ? this.glyphBox(f.font, g) : null; };
  const vis = [...s.text.trim()].filter(ch => !/\s/.test(ch) && !ZERO_WIDTH.test(ch));
  let gt = -Infinity, gb = Infinity;
  for (const ch of vis) { const b = box(ch); if (b) { gt = Math.max(gt, b[3]); gb = Math.min(gb, b[1]); } }
  if (!(gt > gb)) return null;
  const inkH = src.inkBox[3] - src.inkBox[1];
  const auto = inkH / (gt - gb);
  if (Math.abs(auto / size - 1) > 0.08) return null;
  if (src.kind !== look.kind) return null;
  const want = look.stroke.v / size, got = src.strokeV / auto;
  if (want > 0 && Math.abs(got / want - 1) > 0.25) return null;
  const match = matchInkDetail(src.segs, vis.map(ch => { const b = box(ch); return (b ? b[2] - b[0] : isCJK(ch) ? 0.9 : 0.5) * auto; }), auto);
  if (!match) return null;
  const chars = new Map<string, [number, number]>();
  vis.forEach((ch, v) => { if (!match.merged[v] && !chars.has(ch)) chars.set(ch, match.ink[v]); });
  return { line: s.line, y0: src.inkBox[1], y1: src.inkBox[3], dy: baseline - (src.inkBox[3] + gb * auto), chars };
}

/** 把用原圖字形畫的字貼到補丁上（補丁、遮罩都換成新的 PNG） */
/** color：使用者改的字色；省略＝保留原圖字的顏色（照原像素貼） */
export function composeScan(this: PdfEditorEngine, i: number, look: ScanLook, glyphs: (ScanGlyph | null)[], color?: RGB): { patch: Uint8Array; mask: Uint8Array } {
  const decode = (png: Uint8Array, n: 1 | 3) => {
    const pix = new mupdf.Image(png).toPixmap();
    try {
      const w = pix.getWidth(), h = pix.getHeight(), stride = pix.getStride(), src = pix.getPixels();
      const comps = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
      const data = new Uint8Array(w * h * n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) data[(y * w + x) * n + c] = src[y * stride + x * comps + c];
      return { data, w, h };
    } finally { pix.destroy(); }
  };
  const P = decode(look.patch, 3), M = decode(look.mask, 1), O = decode(look.src!, 3);
  const w = P.w, h = P.h;
  const sx = w / (look.rect[2] - look.rect[0]), sy = h / (look.rect[3] - look.rect[1]);
  const mask = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) mask[k] = M.data[k] > 127 ? 1 : 0;
  const L = (rgb: number[]) => 255 * (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]);
  const ink = color ? rgb255(color) : null;
  const same = (a: Rect, b: Rect) => a.every((v, k) => Math.abs(v - b[k]) < 1e-6);
  for (const g of glyphs) {
    if (!g) continue;
    const src = same(g.line, look.line)
      ? { rgb: O.data, w: O.w, h: O.h, x0: look.rect[0], y0: look.rect[1], sx, sy, paperL: L(look.paper), inkL: L(look.ink), paper: rgb255(look.paper) }
      : this.glyphSrc(i, g.line, []);
    if (!src) continue;
    // 來源字的範圍（多留 1 像素的淡邊）；來源像素 → 補丁像素：平移 (dx, dy)
    const r: [number, number, number, number] = [Math.floor((g.x0 - src.x0) * src.sx) - 1, Math.floor((g.y0 - src.y0) * src.sy) - 1,
      Math.ceil((g.x1 - src.x0) * src.sx) + 1, Math.ceil((g.y1 - src.y0) * src.sy) + 1];
    const dx = Math.round((src.x0 + g.dx - look.rect[0]) * sx), dy = Math.round((src.y0 + g.dy - look.rect[1]) * sy);
    pasteGlyph(P.data, mask, w, h, src.rgb, src.w, src.h, r, dx, dy, src.paperL, src.inkL, ink, src.paper);
  }
  const toPng = (cs: mupdf.ColorSpace, data: Uint8Array, n: number) => {
    const out = new mupdf.Pixmap(cs, [0, 0, w, h], false);
    try {
      const px = out.getPixels(), stride = out.getStride();
      for (let y = 0; y < h; y++) px.set(data.subarray(y * w * n, (y + 1) * w * n), y * stride);
      return out.asPNG().slice();
    } finally { out.destroy(); }
  };
  return { patch: toPng(mupdf.ColorSpace.DeviceRGB, P.data, 3), mask: toPng(mupdf.ColorSpace.DeviceGray, mask.map(v => (v ? 255 : 0)), 1) };
}

/** 掃描頁改字：擦掉原字、寫上新字。replace：同一行之前改過的物件編號（換成新的內容，不疊上去） */
export function applyScan(this: PdfEditorEngine, i: number, req: ScanEditRequest, replace?: number): { plan: ScanPlan; oid: number } {
  const plan = this.planScan(i, req);
  if (plan.unsupported) throw scriptError();
  if (!plan.source) throw new EngineError("no-font", `需要備援字型才能寫入這些字：${plan.missing.join("")}`, { font: "", missing: plan.missing.join("") });
  const bold = plan.bold;
  // 用原圖字形的字：貼到補丁上；文字只寫看不見的一層（搜尋、複製用）
  let patch = req.look.patch, mask = req.look.mask, drawn: boolean[] | undefined;
  if (plan.glyphs && plan.xs && req.look.src?.length) {
    ({ patch, mask } = this.composeScan(i, req.look, plan.glyphs, req.color));
    const N = [...req.text].filter(ch => !ZERO_WIDTH.test(ch));
    // 空白跟著前一個字（同一段，少切幾段）
    drawn = N.map((_, k) => !!plan.glyphs![k]);
    for (let k = 0; k < N.length; k++) if (/\s/.test(N[k])) drawn[k] = k > 0 ? drawn[k - 1] : N.some((c, j) => !/\s/.test(c) && drawn![j]);
  }
  const obj: NewObject = {
    kind: "scan", rect: req.look.rect, patch, mask, line: req.look.line, text: req.text,
    x: plan.x, baseline: plan.baseline, size: plan.size, color: req.color ?? req.look.ink,
    font: { name: plan.fontName!, kind: req.kind ?? req.look.kind, bold },
    ...(plan.tc !== undefined ? { tc: plan.tc } : {}), ...(plan.tz !== undefined ? { tz: plan.tz } : {}),
    lineHeight: req.lineHeight ?? plan.size * 1.25,
    ...(plan.xs ? { xs: plan.xs } : {}), ...(drawn ? { drawn } : {}),
  };
  if (replace !== undefined) {
    const { entry } = this.currentObject(replace);
    this.pushChange(entry.page, replace, obj);
    return { plan, oid: replace };
  }
  return { plan, oid: this.addObject(i, obj) };
}

/** 這一頁掃描改字的物件（目前的內容），介面用 line 對回 OCR 的那一行 */
export function scanEdits(this: PdfEditorEngine, page: number): { oid: number; line: Rect; text: string; size: number; color: RGB }[] {
  const changed = this.effectiveObjects(this.pos);
  const out: { oid: number; line: Rect; text: string; size: number; color: RGB }[] = [];
  for (const [k, e] of this.log.slice(0, this.pos).entries()) {
    if (e.kind !== "add" || this.mapPage(e.page, k + 1, this.pos) !== page) continue;
    const o = changed.has(e.oid) ? changed.get(e.oid)! : e.obj;
    if (o?.kind === "scan") out.push({ oid: e.oid, line: o.line, text: o.text, size: o.size, color: o.color });
  }
  return out;
}

/** 掃描改字物件的文字（每行一組 Run） */
export function scanRuns(this: PdfEditorEngine, o: Extract<NewObject, { kind: "scan" }>): Run[][] {
  if (!o.text.trim()) return [];
  const f = this.scanFont(o.text, o.font.kind, o.font.bold, o.font.name);
  if (!f) throw new EngineError("no-font", "需要備援字型", { font: "", missing: o.text });
  const bolden = o.font.bold && f.weight < 600 ? 0.03 : undefined;
  let ref: mupdf.PDFObject | null = null;
  // 每個字放在指定的位置（xs）：TJ 的數字是「下一個字往回退多少」（千分之一字級，乘上水平比例）
  const k1000 = 1000 / (o.size * (o.tz && o.tz !== 1 ? o.tz : 1));
  const tjOf = (codes: string[], advs: number[], xs: number[], base = o.x) => {
    const parts: string[] = [];
    const lead = -(xs[0] - base) * k1000;
    if (Math.abs(lead) > 0.5) parts.push(lead.toFixed(1));
    codes.forEach((c, k) => {
      parts.push(`<${c}>`);
      if (k + 1 < codes.length) { const adj = advs[k] * 1000 - (xs[k + 1] - xs[k]) * k1000; if (Math.abs(adj) > 0.5) parts.push(adj.toFixed(1)); }
    });
    return parts.join(" ");
  };
  const lines = o.text.split("\n");
  const placed = (n: number) => (lines.length === 1 && o.xs?.length === n ? o.xs : undefined);
  /**
   * 用原圖字形畫好的字（drawn）只寫看不見的文字（3 Tr），其他字照常寫：連續同一種的字合成一段，
   * 每段從自己第一個字的位置開始（文字順序不變，複製、搜尋出來的字不會重複）
   */
  const split = (hex: string[], advs: number[], xs: number[], makeRef: () => mupdf.PDFObject): Run[] => {
    const drawn = o.drawn?.length === hex.length ? o.drawn : null;
    if (!drawn) return [{ makeRef, hex: hex.join(""), width: advs.reduce((w, a) => w + a * o.size, 0), bolden, tj: tjOf(hex, advs, xs) }];
    const out: Run[] = [];
    for (let a = 0; a < hex.length;) {
      let b = a + 1;
      while (b < hex.length && drawn[b] === drawn[a]) b++;
      const h = hex.slice(a, b), ad = advs.slice(a, b), x = xs.slice(a, b);
      out.push({ makeRef, hex: h.join(""), width: ad.reduce((w, v) => w + v * o.size, 0), tj: tjOf(h, ad, x, x[0]), x: x[0],
        ...(drawn[a] ? { hidden: true } : { bolden }) });
      a = b;
    }
    return out;
  };
  return lines.map(l => {
    if (!l) return [];
    if (f.simple) {
      const codes = [...l].map(ch => ch.charCodeAt(0));
      const advs = codes.map(c => f.font.advanceGlyph(f.font.encodeCharacter(c)));
      const hex = codes.map(c => c.toString(16).padStart(2, "0"));
      const xs = placed(codes.length);
      const makeRef = () => (ref ??= this.safeRef(d => d.addSimpleFont(f.font, "Latin")));
      if (xs) return split(hex, advs, xs, makeRef);
      return [{ makeRef, hex: hex.join(""), width: advs.reduce((w, a) => w + a * o.size, 0), bolden }];
    }
    const r = this.fullFontRun(f.font, l, o.size);
    const hex = r.hex.match(/.{4}/g) ?? [];
    const xs = placed(hex.length);
    const makeRef = () => (ref ??= r.makeRef());
    if (xs) return split(hex, hex.map(h => f.font.advanceGlyph(parseInt(h, 16))), xs, makeRef);
    return [{ ...r, makeRef, bolden }];
  });
}
