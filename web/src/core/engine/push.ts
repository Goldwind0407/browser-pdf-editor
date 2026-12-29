/** 引擎方法：往下推、往右推（量要推多少、抓出要搬的文字、線條、圖片） */
import { needsRoom } from "./para-growth";
import { movedText } from "./moved-text";
import { textPaints } from "./text-paint";
import { minGap, pushDistance } from "./push-room";
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { ClipStack } from "./clip-stack";
import { sideBySideColumns } from "./column-layout";
import { pushedArea, pushScope, staysPut } from "./column-push";
import { type Mover, settleBelow } from "./settle";
import { DESCENT, EngineError, LINE_HEIGHT, type MovedImage, type MovedPath, type MovedRight, type MovedText, type PushPreview, type Rect, type Span } from "./types";

const NO_PUSH: PushPreview = { added: 0, by: 0 };

/** 範圍內（有交集）的向量線條與色塊：底線、表格框線、儲存格底色等 */
export function captureArtIn(this: PdfEditorEngine, i: number, r: Rect, skip: Rect[] = []): MovedPath[] {
  const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
  const f = (v: number) => v.toFixed(3);
  // skip：要搬走的線條（同一行往右推），不在原位畫回去
  const same = (a: Rect, b: Rect) => a.every((v, k) => Math.abs(v - b[k]) < 0.01);
  // 裁切後看得到的範圍（沒有碰到 r、或要跳過的回傳 null）
  const clips = new ClipStack();
  const hit = (raw: Rect): Rect | null => {
    const b = clips.visible(raw);
    return b && b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1] && !skip.some(s => same(s, raw)) ? b : null;
  };
  const paths: MovedPath[] = [];
  const walk = (path: mupdf.Path) => {
    let s = "";
    path.walk({
      moveTo: (x, y) => { s += `${f(x)} ${f(y)} m `; },
      lineTo: (x, y) => { s += `${f(x)} ${f(y)} l `; },
      curveTo: (a, b, c, d, e, g) => { s += `${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(e)} ${f(g)} c `; },
      closePath: () => { s += "h "; },
    });
    return s;
  };
  const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
  // 半透明群組（Canva 把底色區塊整組設透明度，裡面的路徑本身是不透明的）、混合模式、遮罩裡的路徑：
  // 照原色不透明畫回去會變深，不畫（底色已經用偵測到的顏色補上）；它底下（先畫的）圖形也不畫回去，否則會蓋掉半透明的顏色
  const groups: boolean[] = [];
  const plain = () => !clips.masked && groups.every(Boolean);
  const dev = new mupdf.Device({
    beginGroup(_area, _cs, _isolated, _knockout, blendmode, alpha) { groups.push(alpha >= 0.99 && (!blendmode || blendmode === "Normal")); },
    endGroup() { groups.pop(); },
    ...clips.callbacks,
    fillPath(path, evenOdd, ctm, _cs, color, alpha) {
      const raw = path.getBounds(hairline, ctm) as Rect, b = hit(raw);
      if (!b) return;
      if (alpha < 0.99 || !plain()) { if (alpha > 0.01) paths.length = 0; return; }
      // 用文字、圖片遮罩裁出來的形狀寫不回去：不畫（以前會畫成一整塊實心色）
      if (!clips.redrawable) return;
      paths.push({ fill: true, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd, color: [...color], width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0, box: b, clip: clips.clipFor(raw) });
    },
    strokePath(path, stroke, ctm, _cs, color, alpha) {
      const raw = path.getBounds(stroke, ctm) as Rect;
      if (!hit(raw) || alpha < 0.99 || !plain() || !clips.redrawable) return;
      paths.push({
        fill: false, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd: false, color: [...color],
        width: stroke.getLineWidth(), cap: stroke.getLineCap(), join: stroke.getLineJoin(), miter: stroke.getMiterLimit(),
        dashes: stroke.getDashes() ?? [], phase: stroke.getDashPhase(), clip: clips.clipFor(raw),
      });
    },
  });
  try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  return paths;
}

/**
 * 新增的行要不要把下方內容往下推：只看左右和新文字重疊的東西。
 * 下方的文字：基線要離新的最後一行至少一個行距（容許 10%）；線條、圖片：上緣要在新最後一行的字母下緣以下。
 * 有東西擋到 → 推「最後一行往下移了多少」（grow，和下方的間距不變）；都沒擋到 → 0，直接寫進空位。橫排以外的文字一律推。
 * grow 省略＝多出來的行數 × 行距；字級放大時每一行都變高，要另外算（見 paraGrowth）。
 */
export function pushAmount(this: PdfEditorEngine, i: number, cutY: number, xs: [number, number], origin: [number, number], n: number, lh: number, maxSize: number, dir: [number, number], added = n - 1, grow = added * lh, keepSpace = false): number {
  const full = grow;
  if (Math.abs(dir[0] - 1) > 0.01 || Math.abs(dir[1]) > 0.01) return full;
  const last = origin[1] + (n - 1) * lh;
  const inX = (b: Rect) => b[0] < xs[1] - 0.5 && b[2] > xs[0] + 0.5;
  const below = (b: Rect) => b[1] >= cutY - 0.5;
  // 跨在切線上、又和新文字左右重疊的東西（例如同一欄的圖）：新的行一定會壓到它
  const crosses = (b: Rect) => b[1] < cutY - 0.5 && b[3] > cutY + 0.5;
  let need = 0;
  for (const s of this.loadSpans(i).spans) {
    if (s.text.trim() && crosses(s.bbox) && inX(s.bbox)) { need = Infinity; continue; }
    if (!s.text.trim() || !below(s.bbox) || !inX(s.bbox)) continue;
    need = Math.max(need, last + minGap(s.origin[1] - (last - grow), lh, keepSpace, { size: maxSize, next: s.size }) - s.origin[1]);
  }
  const artTop = last + maxSize * DESCENT + 1;
  const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
  const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
  // 線條跨在切線上沒關係（範圍內的線條補完底色後會畫回去）；圖片跨在切線上就會被新的行蓋到
  const consider = (b: Rect, image = false) => {
    if (!inX(b)) return;
    if (below(b)) need = Math.max(need, artTop - b[1]);
    else if (image && crosses(b)) need = Infinity;
  };
  const imageBox = (ctm: mupdf.Matrix): Rect => {
    const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
    return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
  };
  // 裁切掉的部分看不到，不算擋到
  const clips = new ClipStack();
  const considerPath = (b: Rect) => { if (clips.visible(b)) consider(b); };
  const considerImage = (ctm: mupdf.Matrix) => { const b = clips.visible(imageBox(ctm)); if (b) consider(b, true); };
  const dev = new mupdf.Device({
    ...clips.callbacks,
    fillPath(path, _e, ctm) { considerPath(path.getBounds(hairline, ctm) as Rect); },
    strokePath(path, stroke, ctm) { considerPath(path.getBounds(stroke, ctm) as Rect); },
    fillImage(_im, ctm) { considerImage(ctm); },
    fillImageMask(_im, ctm) { considerImage(ctm); },
  });
  try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  // keepSpace：放得下，只是離下一段太近 → 只推差的那一點，不必整段多出來的高度都推
  return need <= 0.5 ? 0 : keepSpace ? Math.min(need, full) : full;
}

/**
 * 介面預覽：這次修改（多行、勾選往下推）多了幾行（added）、會把下方內容往下推多少 pt（by）。
 * 多了行而 by 是 0 = 下方有空位，不用推；沒有多行時兩個都是 0
 */
export function pushPreview(this: PdfEditorEngine, i: number, id: number, text: string, opts: { line?: boolean; block?: boolean; size?: number; bbox?: Rect } = {}): PushPreview {
  if (opts.block) {
    const b = this.getBlocks(i)[id];
    if (!b) return NO_PUSH;
    if (!b.para) return this.pushPreview(i, b.lineIds[0], text, { size: opts.size, bbox: opts.bbox, line: true });
    const L = this.layoutBlock(i, b, text.replace(/\r/g, ""), { size: opts.size, right: opts.bbox?.[2] });
    if (!needsRoom(L)) return NO_PUSH;
    const ends = L.lines.map((rs, k) => rs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) + L.xs[k]);
    const xs: [number, number] = [Math.min(L.origin[0] + Math.min(0, ...L.xs), L.region[0]), Math.max(L.origin[0] + Math.max(...ends), L.region[2], L.right)];
    return { added: L.added, by: pushDistance(this, i, { cutY: L.region[3], xs, origin: L.origin, n: L.lines.length, lh: L.lh, maxSize: L.maxSize, dir: b.dir, added: L.added, grow: L.grow }) };
  }
  const n = text.split(/\r?\n/).length;
  if (n < 2) return NO_PUSH;
  let origin: [number, number], orig: Rect, dir: [number, number], widths: number[], maxSize: number;
  if (opts.line) {
    const { line, visual } = this.resolveLineGroup(i, id, text, { size: opts.size });
    origin = line.origin; orig = line.bbox; dir = line.dir;
    widths = visual.map(rs => rs.reduce((w, r) => w + r.width, 0));
    maxSize = Math.max(...visual.flat().map(r => r.size), line.size);
  } else {
    const s = this.loadSpans(i).spans[id];
    if (!s) return NO_PUSH;
    const size = opts.size ?? s.size;
    origin = s.origin; orig = s.bbox; dir = s.dir; maxSize = size;
    widths = this.resolve(i, id, text, size).lines.map(rs => rs.reduce((w, r) => w + r.width, 0));
  }
  const b = opts.bbox ?? orig;
  const xs: [number, number] = [Math.min(origin[0], orig[0], b[0]), Math.max(origin[0] + Math.max(...widths), orig[2], b[2])];
  return { added: n - 1, by: pushDistance(this, i, { cutY: orig[3], xs, origin, n, lh: maxSize * LINE_HEIGHT, maxSize, dir, added: n - 1, grow: (n - 1) * maxSize * LINE_HEIGHT }) };
}

/**
 * 記錄 cutY 以下要往下搬的內容：文字（用原字型重寫）、線條（路徑）、圖片。
 * 做不到時丟錯、不動文件：內容會被推出頁面底部（push-overflow）、
 * 有圖片或文字跨在切線上、或有字型無法原樣重寫（push-unsupported）。
 * 兩欄排版只搬同一欄的（見 column-push.ts）。erase：要塗除的範圍（搬走的東西原本的位置）
 */
export function captureBelow(this: PdfEditorEngine, i: number, cutY: number, pushBy: number, dir: [number, number], cols: [number, number] = [-Infinity, Infinity]) {
  if (Math.abs(dir[0] - 1) > 0.01 || Math.abs(dir[1]) > 0.01) throw new EngineError("push-unsupported", "只支援橫排文字往下推", { reason: "direction" });
  const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
  const pageBox = page.getBounds();
  const below = (b: Rect) => b[1] >= cutY - 0.5;
  const crosses = (b: Rect) => b[1] < cutY - 0.5 && b[3] > cutY + 0.5;
  // 跨在切線上的東西和新文字左右重疊 → 新的行會壓到它，不能推；不重疊 → 原位保留（整片塗除後原樣畫回去）
  const inCols = (b: Rect) => b[0] < cols[1] - 0.5 && b[2] > cols[0] + 0.5;
  const stayBoxes: Rect[] = [];
  const movedBoxes: Rect[] = [];
  const f = (v: number) => v.toFixed(3);
  let problem = "";
  /** 搬不動的東西（裁切寫不回去、圖片遮罩）：留在原位的那一欄裡有沒有關係 */
  const stuck: Rect[] = [];
  const paths: MovedPath[] = [];
  const images: MovedImage[] = [];
  /** 每個要往下搬的東西：範圍與設定位移（空白吸收時，下面的東西位移比較小） */
  const movers: Mover[] = [];
  /** 跨在切線上、在旁邊一欄的圖片：留在原位 */
  const straddling: { box: Rect; im: MovedImage }[] = [];
  const walk = (path: mupdf.Path) => {
    let s = "";
    path.walk({
      moveTo: (x, y) => { s += `${f(x)} ${f(y)} m `; },
      lineTo: (x, y) => { s += `${f(x)} ${f(y)} l `; },
      curveTo: (a, b, c, d, e, g) => { s += `${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(e)} ${f(g)} c `; },
      closePath: () => { s += "h "; },
    });
    return s;
  };
  const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
  const imageBox = (ctm: mupdf.Matrix): Rect => {
    const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
    return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
  };
  // 裁切要跟著搬，不然會露出原本裁掉的部分（裁切過的圖片變成整張、蓋住文字）；形狀寫不回去的裁切不能搬
  const clips = new ClipStack();
  const seen = (raw: Rect) => { const b = clips.visible(raw); if (b && !clips.redrawable) stuck.push(b); return b; };
  const dev = new mupdf.Device({
    ...clips.callbacks,
    fillPath(path, evenOdd, ctm, _cs, color) {
      const raw = path.getBounds(hairline, ctm) as Rect, b = below(raw) ? seen(raw) : null;
      if (!b) return;
      const p: MovedPath = { fill: true, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd, color: [...color], width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0, clip: clips.clipFor(raw) };
      paths.push(p); movers.push({ box: b, set: dy => { p.dy = dy; }, item: p });
    },
    strokePath(path, stroke, ctm, _cs, color) {
      const raw = path.getBounds(stroke, ctm) as Rect, b = below(raw) ? seen(raw) : null;
      if (!b) return;
      const p: MovedPath = {
        fill: false, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd: false, color: [...color],
        width: stroke.getLineWidth(), cap: stroke.getLineCap(), join: stroke.getLineJoin(), miter: stroke.getMiterLimit(),
        dashes: stroke.getDashes() ?? [], phase: stroke.getDashPhase(), clip: clips.clipFor(raw),
      };
      paths.push(p); movers.push({ box: b, set: dy => { p.dy = dy; }, item: p });
    },
    fillImage(image, ctm) {
      const { box: b, clip, redrawable } = clips.image(image, ctm);
      if (!b || !(below(b) || crosses(b))) return;
      if (!redrawable) { stuck.push(b); return; }
      const im: MovedImage = { image, ctm: [...ctm] as mupdf.Matrix, dy: pushBy, clip };
      if (below(b)) { images.push(im); movers.push({ box: b, set: dy => { im.dy = dy; }, item: im }); }
      else if (inCols(b)) problem ||= "image";
      else { im.dy = 0; images.push(im); straddling.push({ box: b, im }); }
    },
    fillImageMask(_image, ctm) {
      const b = clips.visible(imageBox(ctm));
      if (b && (below(b) || crosses(b))) stuck.push(b);
    },
  });
  page.runPageContents(dev, mupdf.Matrix.identity);
  dev.close();

  // 兩欄排版：只搬同一欄的，另一欄不塗除、不重寫
  const spans = this.loadSpans(i).spans;
  const lines = this.getLines(i).filter(l => !l.vertical && Math.abs(l.dir[0] - 1) < 0.01).map(l => ({ x: l.origin[0], right: l.bbox[2], base: l.origin[1], size: l.size }));
  const scope = pushScope(sideBySideColumns(lines), cols, cutY, [...movers.map(m => m.box), ...stuck, ...spans.filter(s => s.text.trim() && below(s.bbox)).map(s => s.bbox)]);
  // 留在原位、但碰到 limit 以下那片塗除範圍的，會一起被刪掉：原位畫回去
  const erased = (b: Rect) => !scope || !(b[2] <= scope.left || b[0] >= scope.right) || b[3] > scope.limit + 0.5;
  if (stuck.some(b => !staysPut(scope, b) || erased(b))) problem ||= "image";
  const stay = new Set<object>();
  for (const m of movers) {
    if (!staysPut(scope, m.box)) { movedBoxes.push(m.box); continue; }
    stay.add(m.item);
    const im = images.find(x => x === m.item);
    if (im) { im.dy = 0; straddling.push({ box: m.box, im }); }
  }
  const moving = movers.filter(m => !stay.has(m.item));
  const untouched = new Set<object>(straddling.filter(s => !erased(s.box)).map(s => s.im));
  stayBoxes.push(...straddling.filter(s => erased(s.box)).map(s => s.box));

  const texts: MovedText[] = [], paintAt = textPaints(page);
  const rewrite = (s: Span, dy: number) => {
    const m = movedText(this, i, s, paintAt);
    if (!m) { problem ||= "font"; return null; }
    const t: MovedText = { ...m, dy };
    texts.push(t);
    return t;
  };
  for (const s of spans) {
    if (staysPut(scope, s.bbox)) { if (below(s.bbox) || crosses(s.bbox)) { if (erased(s.bbox)) rewrite(s, 0); } continue; }
    if (below(s.bbox)) {
      const t = rewrite(s, pushBy);
      if (t) moving.push({ box: s.bbox, set: dy => { t.dy = dy; }, item: t });
      movedBoxes.push(s.bbox);
    } else if (crosses(s.bbox)) {
      if (inCols(s.bbox)) problem ||= "text";
      else { stayBoxes.push(s.bbox); rewrite(s, 0); }
    }
  }
  // 要往下搬的東西疊在留在原位的東西上（例如圖上的文字）：搬了會分開，不推
  const overlap = (a: Rect, b: Rect) => a[0] < b[2] - 0.5 && a[2] > b[0] + 0.5 && a[1] < b[3] - 0.5 && a[3] > b[1] + 0.5;
  if (stayBoxes.some(sb => movedBoxes.some(mb => overlap(sb, mb)))) problem ||= "image";
  if (problem) throw new EngineError("push-unsupported", `無法往下推（${problem}）`, { reason: problem });
  // 頁尾固定；超出頁面時用段落間的空白吸收
  const { left, footTop } = settleBelow(moving, pushBy, pageBox[3]);
  if (left > 0.5) {
    throw new EngineError("push-overflow", `往下推會超出頁面底部 ${left.toFixed(1)} pt`, { extra: Math.ceil(left * 10) / 10 });
  }
  // 頁尾不動：不刪也不重寫（重寫可能換成同字的另一個字碼，寬度略有不同）
  const fixed = new Set(moving.filter(m => m.fixed).map(m => m.item));
  return {
    erase: pushedArea(scope, cutY, footTop === undefined ? pageBox[3] + 1 : footTop - 0.5, pageBox),
    // 別欄留在原位的線條不必畫回去：只塗掉整條都在範圍裡的
    paths: paths.filter(p => !fixed.has(p) && !stay.has(p)), images: images.filter(im => !fixed.has(im) && !untouched.has(im)), texts: texts.filter(t => !fixed.has(t)),
  };
}

/**
 * 同一行往右推：原範圍右邊、和這一行上下重疊、而且一個接一個靠得很近（間距 ≤ max(4, 1.2 字級)）的東西
 * ——後面的字（用原字型重寫）、上下標、行內的線條與圖片——全部右移 dx。
 * 後面沒有緊接的東西（例如表格下一欄離得遠）→ null，照舊處理。
 * 推了會碰到更右邊的東西、超出頁面、後面的字無法原樣重寫、或搬的東西和其他東西疊在一起 → 丟 overflow，不動文件。
 */
export function captureRight(this: PdfEditorEngine, i: number, orig: Rect, dx: number, size: number, width: number, x0: number): MovedRight | null {
  const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
  const pageBox = page.getBounds();
  const top = orig[1], bot = orig[3], h = bot - top;
  const gapMax = Math.max(4, size * 1.2);
  // 在右邊、而且和這一行上下重疊
  const near = (b: Rect) => b[0] >= orig[2] - 0.5 && Math.min(b[3], bot) - Math.max(b[1], top) > 0.2;
  // 能跟著移的：上下沒有超出這一行太多（上下標可以，跨好幾行的圖、表格直線不行）
  const inLine = (b: Rect) => b[1] >= top - 0.6 * size && b[3] <= bot + 0.6 * size;
  type Item = { box: Rect; ok: boolean; path?: MovedPath; image?: MovedImage; span?: Span };
  const items: Item[] = [];
  const otherImages: Rect[] = [];
  const f = (v: number) => v.toFixed(3);
  const walk = (path: mupdf.Path) => {
    let s = "";
    path.walk({
      moveTo: (x, y) => { s += `${f(x)} ${f(y)} m `; },
      lineTo: (x, y) => { s += `${f(x)} ${f(y)} l `; },
      curveTo: (a, b, c, d, e, g) => { s += `${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(e)} ${f(g)} c `; },
      closePath: () => { s += "h "; },
    });
    return s;
  };
  const hairline = new mupdf.StrokeState({ lineCap: "Butt", lineJoin: "Miter", lineWidth: 0, miterLimit: 10 });
  // 細長的直線（表格框線、分隔線）擋住，不跟著移
  const rule = (b: Rect) => b[2] - b[0] < 1.5 && b[3] - b[1] > 0.8 * h;
  const imageBox = (ctm: mupdf.Matrix): Rect => {
    const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
    return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
  };
  // 完全被裁掉的不算；裁切要跟著搬，形狀寫不回去的裁切不能移
  const clips = new ClipStack();
  const dev = new mupdf.Device({
    ...clips.callbacks,
    fillPath(path, evenOdd, ctm, _cs, color, alpha) {
      const b = path.getBounds(hairline, ctm) as Rect;
      if (!near(b) || !clips.visible(b)) return;
      items.push({ box: b, ok: alpha >= 0.99 && clips.redrawable && inLine(b) && !rule(b), path: { fill: true, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd, color: [...color], width: 0, cap: 0, join: 0, miter: 10, dashes: [], phase: 0, clip: clips.clipFor(b) } });
    },
    strokePath(path, stroke, ctm, _cs, color, alpha) {
      const b = path.getBounds(stroke, ctm) as Rect;
      if (!near(b) || !clips.visible(b)) return;
      items.push({
        box: b, ok: alpha >= 0.99 && clips.redrawable && inLine(b) && !rule(b), path: {
          fill: false, ops: walk(path), ctm: [...ctm] as mupdf.Matrix, evenOdd: false, color: [...color],
          width: stroke.getLineWidth(), cap: stroke.getLineCap(), join: stroke.getLineJoin(), miter: stroke.getMiterLimit(),
          dashes: stroke.getDashes() ?? [], phase: stroke.getDashPhase(), clip: clips.clipFor(b),
        },
      });
    },
    fillImage(image, ctm) {
      const { box: b, clip, redrawable } = clips.image(image, ctm);
      if (!b) return;
      if (near(b)) items.push({ box: b, ok: inLine(b) && redrawable, image: { image, ctm: [...ctm] as mupdf.Matrix, clip } });
      else otherImages.push(b);
    },
    fillImageMask(_image, ctm) {
      const b = clips.visible(imageBox(ctm));
      if (!b) return;
      if (near(b)) items.push({ box: b, ok: false });
      else otherImages.push(b);
    },
  });
  try { page.runPageContents(dev, mupdf.Matrix.identity); } finally { dev.close(); }
  const spans = this.loadSpans(i).spans;
  // 斜放、旋轉的字（Canva 沿圓弧排的字母）不是同一行接在後面的字：擋住，不跟著往右推
  // 字也算從這一行裡面開始、延伸到右緣之外的（LaTeX 的「Universit´e」：重音符號是獨立的字、疊在後面那段的 e 上，
  // 後面那段的開頭落在這一行的範圍裡）——沒算進來的話會以為右邊是空的，新字直接寫過去把它刪掉。
  // 這一行自己的字都在範圍內（範圍就是它們的聯集），不會被當成後面的字
  const nearText = (b: Rect) => near(b) || (b[2] > orig[2] + 0.5 && b[0] > orig[0] + 0.5 && Math.min(b[3], bot) - Math.max(b[1], top) > 0.2);
  for (const s of spans) if (nearText(s.bbox)) items.push({ box: s.bbox, ok: inLine(s.bbox) && Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0, span: s });
  items.sort((a, b) => a.box[0] - b.box[0]);

  // 從原範圍右緣開始，一個接一個靠得很近的就是要一起移的；遇到大空隙或不能移的東西就停
  const chain: Item[] = [];
  const texts: MovedRight["texts"] = [], paintAt = textPaints(page);
  let reach = orig[2], stop = Infinity;
  for (const it of items) {
    if (it.box[0] - reach > gapMax) { stop = it.box[0]; break; }
    if (it.ok && it.span) {
      const s = it.span;
      const m = movedText(this, i, s, paintAt);
      if (m) texts.push(m);
      else it.ok = false;
    }
    if (!it.ok) { stop = it.box[0]; break; }
    chain.push(it);
    reach = Math.max(reach, it.box[2]);
  }
  // 移完不能碰到更右邊的東西（留原本的間距，最多 1/4 字級）、不能超出頁面
  const limitAt = (x: number) => Math.min(pageBox[2] - 1, x - Math.min(Math.max(0, x - reach), 0.25 * size));
  const fail = (limit: number) => {
    const available = Math.max(0, orig[2] + (limit - reach) - x0);
    return new EngineError("overflow", `新文字寬 ${width.toFixed(1)} pt，後面的內容往右推只能再空出 ${available.toFixed(1)} pt`,
      { width: Math.round(width * 10) / 10, available: Math.round(available * 10) / 10, blocked: 1 });
  };
  if (!chain.length) {
    // 後面沒有能一起移的東西：新字會蓋到右邊的字或圖（改字時會被刪掉）→ 放不下；只會碰到線條、色塊（不會被刪），或根本碰不到 → 照舊
    const solid = items.find(it => !it.path);
    // 右邊什麼都沒有時，右邊至少留整頁左邊距的一半（18–36 pt），不貼著頁面邊緣；原本就超過的不受限。
    // 左邊距看整頁最左邊的字（不是這一行：右邊那一欄的金額離左邊很遠）
    const leftMost = Math.min(x0, ...spans.map(s => s.bbox[0]));
    const margin = Math.min(36, Math.max(18, (leftMost - pageBox[0]) / 2));
    const limit = Math.min(limitAt(solid ? solid.box[0] : Infinity), Math.max(reach, pageBox[2] - margin));
    if (reach + dx > limit + 0.01) throw fail(limit);
    // 右邊是空的：範圍直接延伸到新字的右端（沒有東西要搬）。
    // 不延伸的話，接著會拿原本的範圍再檢查一次而放不下，和上面「最多能讓出多少」的說法不一致
    return { dx, boxes: [], texts: [], paths: [], images: [] };
  }
  const limit = limitAt(stop);
  if (reach + dx > limit + 0.01) throw fail(limit);
  // 要搬的東西和其他東西疊在一起（例如圖上的字）：塗除時會連帶刪掉，不推
  const boxes = chain.map(it => it.box);
  const hitAny = (b: Rect) => boxes.some(c => Math.min(b[2], c[2] + 0.2) - Math.max(b[0], c[0] - 0.2) > 0.3 && Math.min(b[3], c[3] + 0.2) - Math.max(b[1], c[1] - 0.2) > 0.3);
  const moving = new Set(chain.map(it => it.span?.id));
  if (spans.some(s => !moving.has(s.id) && s.bbox[2] > orig[2] + 0.5 && hitAny(s.bbox)) || otherImages.some(hitAny)) throw fail(reach);
  return {
    dx, boxes, texts,
    paths: chain.flatMap(it => (it.path ? [it.path] : [])),
    images: chain.flatMap(it => (it.image ? [it.image] : [])),
  };
}
