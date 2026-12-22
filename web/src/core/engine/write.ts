/** 引擎方法：刪掉原字、補底色、寫上新字（單一區塊修改與共用的寫字流程） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { addImage } from "../pdf-image";
import { normalizeRadicalCMap } from "../tounicode";
import { coverOldBase, growWithText, trueBox } from "./bg-extent";
import { artToRedraw, backgroundOps, colorDiffers, hugRect, isAxisRect, shouldFillBackground } from "./bg-fill";
import { concat, toRGB } from "./geom";
import { pdfColor } from "./pdf-color";
import { streamBytes, streamText } from "./glyph";
import { needsShaping, scriptError, showOp } from "./text";
import { DESCENT, type EditPlan, type EditRequest, EngineError, LINE_HEIGHT, type MovedPath, type MovedRight, PreviewDone, type RGB, type Rect, type Run, type Span, type StyledRun } from "./types";

/** 把記下的「字形 → 字」寫成字型的 ToUnicode（在同一個 journal 操作裡呼叫） */
export function fixToUnicode(this: PdfEditorEngine) {
  const doc = this.requireDoc();
  for (const [num, font] of this.dirtyFonts) {
    const notes = this.glyphNotes.get(font);
    if (!notes?.size) continue;
    const hex16 = (ch: string) => [...ch].map(c => {
      const cp = c.codePointAt(0)!;
      if (cp < 0x10000) return cp.toString(16).padStart(4, "0");
      const v = cp - 0x10000;
      return ((0xd800 + (v >> 10)).toString(16) + (0xdc00 + (v & 0x3ff)).toString(16));
    }).join("").toUpperCase();
    const entries = [...notes].sort((a, b) => a[0] - b[0]);
    const chunks: string[] = [];
    for (let k = 0; k < entries.length; k += 100) {
      const part = entries.slice(k, k + 100);
      chunks.push(`${part.length} beginbfchar\n${part.map(([g, ch]) => `<${g.toString(16).padStart(4, "0").toUpperCase()}> <${hex16(ch)}>`).join("\n")}\nendbfchar`);
    }
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
    const fontObj = doc.newIndirect(num).resolve();
    if (!fontObj || fontObj.isNull() || fontObj.get("Subtype").asName?.() !== "Type0") continue;
    fontObj.put("ToUnicode", doc.addStream(cmap, {}));
  }
  this.dirtyFonts.clear();
}

/**
 * 加字型／圖片到文件。MuPDF 會依內容快取加過的資源；「上一步」把物件撤掉後，快取仍回傳舊的物件編號
 * （指向已不存在的物件，寫進去的字或圖會看不到、之後的操作也會出錯）。
 * 遇到這種情況就在暫存文件建立，再搬進這份文件，得到一個真的存在的新物件。
 */
export function safeRef(this: PdfEditorEngine, make: (d: mupdf.PDFDocument) => mupdf.PDFObject): mupdf.PDFObject {
  const doc = this.requireDoc();
  // 不用 r.resolve()：對圖片串流 resolve() 之後用 garbage=3 以上存檔，MuPDF 會丟掉圖的資料（isStream／isDictionary 會自己找到物件）
  const alive = (r: mupdf.PDFObject) => { try { return r.isStream() || r.isDictionary(); } catch { return false; } };
  const ref = make(doc);
  if (alive(ref)) return ref;
  const tmp = new mupdf.PDFDocument();
  try { return doc.graftObject(make(tmp)); } finally { tmp.destroy(); }
}

/** 加入圖片（有透明遮罩時把遮罩改成 DeviceGray：MuPDF 會沿用 ICC 灰階色彩空間，
 *  規格要求 SMask 用 DeviceGray，Poppler 等閱讀器遇到別的會整張圖不畫，底下的舊字就露出來） */
export function imageRef(this: PdfEditorEngine, image: mupdf.Image): mupdf.PDFObject {
  return this.safeRef(d => addImage(d, image));
}

/** 套用修改（單一區塊）。回傳實際用的字型來源；放不下時丟 overflow，不寫入 */
export function applyEdit(this: PdfEditorEngine, i: number, spanId: number, req: EditRequest): EditPlan {
  const { spans } = this.loadSpans(i);
  const s = spans[spanId];
  if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
  if (needsShaping(req.text, s.text)) throw scriptError();
  const size = req.size ?? s.size;
  const color = req.color ?? s.color;
  const { plan, lines } = this.resolve(i, spanId, req.text, size);
  this.requireFonts(plan);
  const styled = lines.map(runs => runs.map(r => ({ ...r, size: size * (r.scale ?? 1), color })));
  const origS = { text: s.text, bbox: [...s.bbox] as Rect };
  const letter = this.letterFor(i, [s.id], req.text, size / s.size);
  const center = req.origin || req.bbox && Math.abs(req.bbox[0] - s.bbox[0]) > 0.5 ? undefined : this.centerOf(i, s.bbox, [s.id]);
  this.writeLines(i, { origin: req.origin ?? s.origin, dir: s.dir, bbox: req.bbox ?? s.bbox, orig: s.bbox, bg: req.bg, bgChosen: req.bgChosen, lineHeight: req.lineHeight ?? size * LINE_HEIGHT, maxSize: size, push: req.pushDown && !req.offset, shift: req.offset, pushRight: req.pushRight !== false, shadow: s.shadow, own: [s.id], letter, center }, styled);
  this.record(false, i, spanId, req, origS);
  return plan;
}

/**
 * 共用的寫入：檢查寬高 → redaction 刪除舊字 → 補底色 → 每行一個文字矩陣，每段各自的字型、字級、顏色。
 * 放不下時丟 overflow / overflow-height，不會改動文件。
 */
/**
 * 範圍上下緣碰到別行的字（基線在 [firstBase, lastBase] 之外、左右有重疊）時往內縮到那行字的邊緣，
 * 但不越過要改的行的基線（自己的字一定要刪得到）。只處理橫排；on=false 時原樣回傳。
 */
/**
 * 斜著排的字要刪、要補底色的範圍。
 * 刪字：MuPDF 只要字的整個字型字框（含上伸、下伸，Noto 上緣到 1.07 個字級）碰到範圍就刪，
 * 上一段 40 pt 的大字往下伸 12 pt 就會碰到。所以每個字只給一條貼著基線、跟著文字轉的窄帶
 * （基線上 0.3 個字級內）：自己的字框一定涵蓋它，上下別段的字框碰不到。
 * 底色：沿文字方向包住舊字和新字的四邊形（用字實際的範圍）
 */
export function tiltedArea(this: PdfEditorEngine, i: number, own: Set<number>, origin: [number, number], dir: [number, number], minOff: number, width: number, nLines: number, lineHeight: number, shadow?: { dx: number; dy: number }) {
  const { spans, quads: all } = this.loadSpans(i);
  const down: [number, number] = [-dir[1], dir[0]];
  const along = (p: [number, number]) => (p[0] - origin[0]) * dir[0] + (p[1] - origin[1]) * dir[1];
  const across = (p: [number, number]) => (p[0] - origin[0]) * down[0] + (p[1] - origin[1]) * down[1];
  const at = (a: number, c: number): [number, number] => [origin[0] + dir[0] * a + down[0] * c, origin[1] + dir[1] * a + down[1] * c];
  // 陰影（同樣的字偏一點畫在下面）不是獨立的一段：照偏移一起刪、一起蓋
  const shifts = shadow ? [[0, 0], [shadow.dx, shadow.dy]] : [[0, 0]];
  const quads: mupdf.Quad[] = [];
  let a0 = minOff, a1 = width, c0 = 0, c1 = (nLines - 1) * lineHeight;
  for (const id of own) {
    const sp = spans[id];
    if (!sp) continue;
    const base = across(sp.origin);
    for (const q of all[id] ?? []) {
      const pts: [number, number][] = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]];
      const lo = Math.min(...pts.map(along)) - 0.3, hi = Math.max(...pts.map(along)) + 0.3;
      const top = Math.max(Math.min(...pts.map(across)), base - sp.size * 0.8), bot = Math.min(Math.max(...pts.map(across)), base + sp.size * 0.25);
      a0 = Math.min(a0, lo); a1 = Math.max(a1, hi); c0 = Math.min(c0, top); c1 = Math.max(c1, bot);
      const bandTop = base - sp.size * 0.3, bandBot = base;
      for (const [sx, sy] of shifts) {
        const [p0, p1, p2, p3] = [at(lo, bandTop), at(hi, bandTop), at(lo, bandBot), at(hi, bandBot)].map(p => [p[0] + sx, p[1] + sy]);
        quads.push([p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]]);
      }
    }
  }
  if (!quads.length) return null;
  // 底色不能蓋到別段的字（Canva 的「HOT」貼在「-50%」正下方）：上下兩邊收到別段字框外，
  // 但不收過自己的基線（下緣）和字的上半（上緣）
  const ownSpans = [...own].map(id => spans[id]).filter(Boolean);
  const baseMin = Math.min(...ownSpans.map(sp => across(sp.origin))), baseMax = Math.max(...ownSpans.map(sp => across(sp.origin)));
  const sizeMax = Math.max(...ownSpans.map(sp => sp.size));
  const floor = baseMax + (nLines - 1) * lineHeight + sizeMax * 0.02, ceil = baseMin - sizeMax * 0.6;
  spans.forEach((sp, id) => {
    if (own.has(id) || !sp.text.trim()) return;
    for (const q of all[id] ?? []) {
      const pts: [number, number][] = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]];
      const lo = Math.min(...pts.map(along)), hi = Math.max(...pts.map(along));
      if (hi <= a0 || lo >= a1) continue;
      const top = Math.min(...pts.map(across)), bot = Math.max(...pts.map(across));
      if (top >= floor && top < c1) c1 = Math.max(floor, top - 0.3);
      else if (bot <= ceil && bot > c0) c0 = Math.min(ceil, bot + 0.3);
    }
  });
  // 陰影偏移的部分也要蓋到：沿文字方向、垂直方向各自撐大
  if (shadow) {
    const da = shadow.dx * dir[0] + shadow.dy * dir[1], dc = shadow.dx * down[0] + shadow.dy * down[1];
    a0 = Math.min(a0, a0 + da); a1 = Math.max(a1, a1 + da); c0 = Math.min(c0, c0 + dc); c1 = Math.max(c1, c1 + dc);
  }
  const hull: [number, number][] = [at(a0, c0), at(a1, c0), at(a1, c1), at(a0, c1)];
  return { quads, hull };
}

export function clearOfNeighbours(this: PdfEditorEngine, i: number, r: Rect, orig: Rect, firstBase: number, lastBase: number, on: boolean, own?: Set<number>, column?: { cx: number; size: number }): Rect {
  if (!on) return r;
  const out: Rect = [...r] as Rect;
  const across = (s: Span) => !!s.text.trim() && s.bbox[2] > out[0] + 0.5 && s.bbox[0] < out[2] - 0.5;
  const spans = this.loadSpans(i).spans.filter(across);
  // 這次要改的字（包括改短後不要的舊行）：一定要刪得到。知道是哪幾格（own）就照它；
  // 不知道時用「基線在原本範圍內」猜——但疊在一起的設計（Canva 的「HOT」貼紙壓在「-50%」上）別人的基線也會落在範圍內
  const isOwn = (s: Span) => own ? own.has(s.id) : s.origin[1] >= orig[1] && s.origin[1] <= orig[3];
  for (const s of spans) if (isOwn(s)) { firstBase = Math.min(firstBase, s.origin[1]); lastBase = Math.max(lastBase, s.origin[1]); }
  // 左右兩邊直放、斜放的字（論文左邊直排的 arXiv 編號）字框伸進範圍：那一側收回到它的字框外，
  // 但不收過自己的字（自己的字框只要還碰到範圍就會被刪）
  const { spans: all, boxes } = this.loadSpans(i);
  const ownBoxes = all.filter(isOwn).flatMap(s => boxes[s.id] ?? []).filter(b => b[2] > b[0]);
  if (ownBoxes.length) {
    // 收到自己第一個字的右緣、最後一個字的左緣為止：範圍只要還碰到那個字的字框就刪得到
    const firstR = Math.min(...ownBoxes.map(b => b[2])) - 0.3, lastL = Math.max(...ownBoxes.map(b => b[0])) + 0.3;
    const ownL = Math.min(...ownBoxes.map(b => b[0])), ownR = Math.max(...ownBoxes.map(b => b[2]));
    // 直書的一欄（column）：旁邊的注音假名是正立的小字，也要避開（整欄重寫時範圍是最寬那一格「12」的寬度，會碰到注音）
    const side = (s: Span) => !!column && Math.abs((s.bbox[0] + s.bbox[2]) / 2 - column.cx) > column.size * 0.5;
    for (const s of all) {
      if (isOwn(s) || !s.text.trim() || (Math.abs(s.dir[1]) < 0.01 && s.dir[0] > 0 && !side(s))) continue;
      if (Math.min(s.bbox[3], out[3]) - Math.max(s.bbox[1], out[1]) <= 0) continue;
      const cx = (s.bbox[0] + s.bbox[2]) / 2;
      // 直書：左右看中線（最寬那一格的字框可能和注音一樣寬，用字框比會以為注音在範圍裡面）
      if (cx < (column ? column.cx : ownL) && s.bbox[2] > out[0] && s.bbox[2] + 0.1 < firstR) out[0] = s.bbox[2] + 0.1;
      else if (cx > (column ? column.cx : ownR) && s.bbox[0] < out[2] && s.bbox[0] - 0.1 > lastL) out[2] = s.bbox[0] - 0.1;
    }
  }
  for (const s of spans) {
    if (isOwn(s)) continue;
    const base = s.origin[1];
    if ((own || base > orig[3]) && base > lastBase + 0.5 && s.bbox[1] < out[3]) out[3] = Math.max(s.bbox[1] - 0.1, lastBase + 0.5);
    else if ((own || base < orig[1]) && base < firstBase - 0.5 && s.bbox[3] > out[1]) out[1] = Math.min(s.bbox[3] + 0.1, firstBase - 0.5);
  }
  return out;
}

export function writeLines(this: PdfEditorEngine, i: number, g: {
  origin: [number, number]; dir: [number, number]; bbox: Rect; orig: Rect; bg?: RGB; bgChosen?: boolean; lineHeight: number; maxSize: number; push?: boolean; shift?: [number, number];
  /** 段落重排：每一行起點相對 origin 沿文字方向的位移（首行縮排）、每一行的字距（Tc，左右對齊用） */
  xs?: number[]; tc?: number[];
  /** 每一行有幾個字距（Tc）把這一行撐寬了：量這一行實際寫到哪裡（補底色、塗除範圍）要算進去 */
  tcGaps?: number[];
  /** 每一行基線相對 origin 往下的距離（省略＝lineHeight × 行號）：直書保留原本的字距（數字前後多留的空） */
  ys?: number[];
  /** 比原本多出幾行（決定要不要往下推、推多少）；省略 = 行數 − 1（原本是一行） */
  added?: number;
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
}, lines: StyledRun[][]) {
  const doc = this.requireDoc();
  const { dir, lineHeight } = g;
  let origin = g.origin;
  const shiftRect = (r: Rect, d: { dx: number; dy: number }): Rect => [Math.min(r[0], r[0] + d.dx), Math.min(r[1], r[1] + d.dy), Math.max(r[2], r[2] + d.dx), Math.max(r[3], r[3] + d.dy)];
  if (g.shadow) g = { ...g, orig: shiftRect(g.orig, g.shadow) };
  let bbox = g.bbox;
  const SQUEEZE = 1.06;
  // 同一行往右推：新字比原本的位置寬（壓縮 6% 也放不下），而且後面緊接著別的東西 → 那些東西右移，範圍延伸到新字的右端
  let right: MovedRight | null = null;
  const horizontal = Math.abs(dir[0] - 1) < 0.01 && Math.abs(dir[1]) < 0.01;
  // 置中的一行（論文標題下的作者、單位）：新字照原本的中心排，變長變短都還是置中，不往右延伸
  let centered = false;
  if (g.center && lines.length === 1 && !g.shift && !g.fit && horizontal) {
    const w = lines[0].reduce((s, r) => s + r.width + (r.pre ?? 0), 0) + (g.letter ? g.letter.tc * Math.max(0, g.letter.counts[0] - 1) : 0);
    const x0 = g.center.mid - w / 2;
    if (x0 >= g.center.min - 0.5 && x0 + w <= g.center.max + 0.5) {
      origin = [x0, origin[1]];
      bbox = [Math.min(bbox[0], x0), bbox[1], Math.max(bbox[2], x0 + w + 0.5), bbox[3]];
      centered = true;
    } else {
      // 置中放不下：不改成往右延伸（整行偏到右邊、超出正文的右邊界），照置中能用的寬度說放不下，
      // 縮小字級的建議照這個寬度算，一次就放得下
      const avail = 2 * Math.min(g.center.mid - g.center.min, g.center.max - g.center.mid);
      throw new EngineError("overflow", `新文字寬 ${w.toFixed(1)} pt，置中只能排 ${avail.toFixed(1)} pt`, { width: Math.round(w * 10) / 10, available: Math.floor(avail * 10) / 10 });
    }
  }
  if (g.pushRight && !centered && lines.length === 1 && !g.shift && !g.fit && horizontal) {
    const w = lines[0].reduce((s, r) => s + r.width + (r.pre ?? 0), 0) + (g.xs?.[0] ?? 0) + (g.letter ? g.letter.tc * Math.max(0, g.letter.counts[0] - 1) : 0);
    if (w > (g.orig[2] - origin[0]) * SQUEEZE + 0.5) {
      right = this.captureRight(i, g.orig, origin[0] + w - g.orig[2], g.maxSize, w, origin[0]);
      if (right) bbox = [bbox[0], bbox[1], Math.max(g.orig[2], origin[0] + w + 0.5), bbox[3]];
    }
  }
  const bgStats = this.backgroundStats(i, bbox);
  const bg = g.bg ?? bgStats.color;
  // 框外那一圈（頁面本來的顏色）：底色只在字後面時（之前補的底色、螢光筆），新字變短後空出來的地方要回到這個顏色。
  // 取框外 2～4 pt：之前補的色塊常比字框大一點點，緊貼字框的那圈會混到它，看起來像漸層
  const ringStats = this.backgroundStats(i, [bbox[0] - 2, bbox[1] - 2, bbox[2] + 2, bbox[3] + 2], 2, true);
  const fillBg = shouldFillBackground(bg, bgStats, ringStats, !!g.bgChosen);
  // 在頁面座標量範圍：沿文字方向（寬）與往下方向（高）；往下 = 文字方向轉 90°
  const corners: [number, number][] = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]];
  const down: [number, number] = [-dir[1], dir[0]];
  const proj = (p: [number, number], v: [number, number]) => p[0] * v[0] + p[1] * v[1];
  const available = Math.max(...corners.map(c => proj(c, dir))) - proj(origin, dir);
  const off = (k: number) => g.xs?.[k] ?? 0;
  const lineWidths = lines.map((runs, k) => runs.reduce((w, r) => w + r.width + (r.pre ?? 0), 0) + (g.letter ? g.letter.tc * Math.max(0, (g.letter.counts[k] ?? 0) - 1) : 0) +
    (g.tc?.[k] ?? 0) * (g.tcGaps?.[k] ?? 0));
  // 每一行的右端（相對 origin）：首行縮排的行可用寬度比較少
  const width = Math.max(...lineWidths.map((w, k) => w + off(k)));
  // 原檔常把字距壓得比字型寬度略窄（Word、「列印成 PDF」），照字型寬度算會多出 1–4%：
  // 超出 6% 以內就把該行水平壓縮放進範圍（肉眼看不出來），超過才算放不下
  const hscale = lineWidths.map((w, k) => { const av = available - off(k); return w > av + 0.5 ? Math.max(0, av) / w : 1; });
  const worst = lineWidths.reduce((b, w, k) => (w - (available - off(k)) * SQUEEZE > b.over ? { over: w - (available - off(k)) * SQUEEZE, k } : b), { over: 0.5, k: -1 });
  if (worst.k >= 0 && !g.fit) {
    const w = lineWidths[worst.k], av = available - off(worst.k);
    throw new EngineError("overflow", `新文字寬 ${w.toFixed(1)} pt，超過範圍 ${av.toFixed(1)} pt。請加大範圍或縮小字級`,
      { width: Math.round(w * 10) / 10, available: Math.round(av * 10) / 10 });
  }
  // 往下推：新的行放不進下方的空位時，才把下方內容整片往下移（只推不夠的那一段）；
  // 下方有空位（例如段落之間的空行）就直接寫進去，下方內容不動
  const added = g.added ?? lines.length - 1;
  const minOff = Math.min(0, ...lines.map((_, k) => off(k)));
  let pushBy = 0;
  if (g.push && added > 0) {
    const xs: [number, number] = [Math.min(origin[0] + minOff, g.orig[0], bbox[0]), Math.max(origin[0] + width, g.orig[2], bbox[2])];
    pushBy = this.pushAmount(i, g.orig[3], xs, origin, lines.length, lineHeight, g.maxSize, dir, added);
    if (pushBy === 0) {
      // 不推：範圍往下延伸到新的最後一行（那裡是空的），底色與刪字範圍跟著涵蓋
      const lastBottom = origin[1] + (lines.length - 1) * lineHeight + g.maxSize * DESCENT;
      bbox = [bbox[0], bbox[1], bbox[2], Math.max(bbox[3], Math.ceil(lastBottom * 10) / 10)];
      corners.splice(0, 4, [bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]);
    }
  }
  // 新的最後一行不能超出頁面：下方沒有東西可推時範圍會直接往下延伸，超出頁面底部的字等於不見了
  if (added > 0) {
    const pb = this.requireDoc().loadPage(i).getBounds();
    const pageCorners: [number, number][] = [[pb[0], pb[1]], [pb[2], pb[1]], [pb[0], pb[3]], [pb[2], pb[3]]];
    const last = proj(origin, down) + (lines.length - 1) * lineHeight + g.maxSize * DESCENT;
    const edge = Math.max(...pageCorners.map(c => proj(c, down)));
    if (last > edge + 0.5) throw new EngineError("push-overflow", `新的行會超出頁面底部 ${(last - edge).toFixed(1)} pt`, { extra: Math.ceil((last - edge) * 10) / 10 });
  }
  // 不往下推時，最後一行的下緣也要在範圍內，否則新行會蓋到範圍外、而那裡的舊內容不會被清掉
  if (added > 0 && !pushBy) {
    const need = proj(origin, down) + (lines.length - 1) * lineHeight + g.maxSize * DESCENT;
    const have = Math.max(...corners.map(c => proj(c, down)));
    if (need > have + 0.5) {
      throw new EngineError("overflow-height", `多行文字需要把範圍往下再加大 ${(need - have).toFixed(1)} pt`,
        { extra: Math.ceil((need - have) * 10) / 10, bottom: Math.ceil(need * 10) / 10 });
    }
  }
  // 先記錄下方要搬的內容（任何做不到的情況在動文件之前就丟錯）
  // 新文字左右佔的範圍：跨在切線上、但和這個範圍左右不重疊的圖片與文字（例如旁邊一欄的圖）留在原位
  const cols: [number, number] = [Math.min(origin[0] + minOff, g.orig[0]), Math.max(origin[0] + width, g.orig[2])];
  const moved = pushBy > 0 ? this.captureBelow(i, g.orig[3], pushBy, dir, cols) : null;
  // 底色會蓋住範圍內的線條（底線、表格框線、儲存格底色）：先記下來，補完底色再畫回去
  const keep = this.captureArtIn(i, bbox, right?.boxes);
  // 段落原本的底、以及範圍旁邊有沒有別的東西（動文件之前先量，見 coverOldBase）
  const oldBases = keep.filter(p => p.box && isAxisRect(p) && colorDiffers(toRGB(p.color), ringStats.color)).map(p => trueBox(p.box!));
  const ownIds = new Set(g.own ?? []);
  const others = oldBases.length && g.own ? this.loadSpans(i).spans.filter(s => !ownIds.has(s.id) && s.text.trim()).map(s => s.bbox) : null;
  const art = others ? this.artBoxes(i) : [];
  const hits = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const stripTaken = (r: Rect) => !others || others.some(b => hits(b, r)) || art.some(a => hits(a.box, r) && !(a.fill && a.rect && a.box[2] - a.box[0] > 0.9 * (bbox[2] - bbox[0]) && a.box[3] - a.box[1] > 0.5 * (bbox[3] - bbox[1])));

  // 一次修改 = 一個 journal 操作：上一步只記錄變動的物件，不再複製整份文件
  doc.beginOperation("edit");
  try {
  const page = doc.loadPage(i) as mupdf.PDFPage;
  const pageBox = page.getBounds();
  if (moved) {
    // 下方整片：刪掉文字、完全在範圍內的線條與圖片（之後原樣往下畫回去）
    const area = page.createAnnotation("Redact");
    area.setRect([pageBox[0] - 1, moved.cutY, pageBox[2] + 1, moved.bottomY ?? pageBox[3] + 1]);
    this.protectTextStrokeWidths(page);
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_REMOVE, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  }
  if (right?.boxes.length) {
    // 同一行後面要右移的東西：各自塗除（之後右移畫回去）
    for (const b of right.boxes) page.createAnnotation("Redact").setRect([b[0] - 0.2, b[1] - 0.2, b[2] + 0.2, b[3] + 0.2]);
    this.protectTextStrokeWidths(page);
    page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_REMOVE, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  }
  // 1. redaction：真正刪除範圍內的舊文字（不動圖片與線條）
  const annot = page.createAnnotation("Redact");
  const ownSet = g.own ? new Set(g.own) : undefined;
  // 斜著排的字（Canva 貼紙轉 12°）：軸對齊的外框比字本身大很多，四個角會壓到旁邊的字（「-50%」的框蓋到「HOT」的 H）。
  // 知道是哪幾格時，改用每個字自己的字框刪、底色畫成跟著文字轉的四邊形
  const tilted = !horizontal && !moved && ownSet ? this.tiltedArea(i, ownSet, origin, dir, minOff, width, lines.length, lineHeight, g.shadow) : null;
  // 刪除範圍 = 使用者調整的範圍 ∪ 原始偵測範圍：就算使用者把框縮小，原文字也一定清乾淨（沿用 Python 版做法）
  // 範圍上下碰到別行的字（PowerPoint 匯出的行框常上下重疊幾 pt）時往內縮，否則 MuPDF 會連那一行一起刪掉
  const lastBase = origin[1] + (lines.length - 1) * lineHeight;
  const erase = this.clearOfNeighbours(i, [Math.min(bbox[0], g.orig[0]), Math.min(bbox[1], g.orig[1]), Math.max(bbox[2], g.orig[2]), Math.max(bbox[3], g.orig[3])], g.orig, origin[1], lastBase, horizontal && !moved, ownSet, g.column);
  annot.setRect(erase);
  if (tilted) annot.setQuadPoints(tilted.quads);
  this.protectTextStrokeWidths(page);
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);

  // 2. 字型、圖片掛回資源（redaction 可能把沒人用的原字型清掉）
  const pageObj = page.getObject();
  let res = pageObj.get("Resources");
  if (res.isNull()) { res = doc.newDictionary(); pageObj.put("Resources", res); }
  const dictOf = (name: string) => { let d = res.get(name); if (d.isNull()) { d = doc.newDictionary(); res.put(name, d); } return d; };
  const fontDict = dictOf("Font");
  let n = 0;
  const addFont = (r: Run) => {
    let key = `EdF${n}`;
    while (!fontDict.get(key).isNull()) key = `EdF${++n}`;
    fontDict.put(key, r.makeRef());
    return key;
  };
  const keys = lines.map(runs => runs.map(addFont));

  // 3. 內容串流：舊內容包在 q/Q，接著補底色、寫字（座標換回 PDF 空間）
  const inv = mupdf.Matrix.invert(page.getTransform());
  const tp = (p: [number, number]): [number, number] => [p[0] * inv[0] + p[1] * inv[2] + inv[4], p[0] * inv[1] + p[1] * inv[3] + inv[5]];
  const painted = this.clearOfNeighbours(i, bbox, g.orig, origin[1], lastBase, horizontal && !moved, ownSet, g.column);
  // 底色範圍：段落變長時跟著長、舊底色比範圍大一點點時整塊蓋住（見 bg-extent.ts）
  const lastBottom = lastBase + g.maxSize * DESCENT;
  const plainBox = fillBg && horizontal && !g.shift && !g.column && !tilted;
  const grown = growWithText(painted, lastBottom, plainBox && !!moved && ringStats.spread <= 6 && colorDiffers(bg, ringStats.color));
  const covered = plainBox && !right ? coverOldBase(grown, oldBases, stripTaken) : grown;
  const paint = g.shadow ? shiftRect(covered, g.shadow) : covered;
  const [ax, ay] = tp([paint[0], paint[3]]), [bx, by] = tp([paint[2], paint[1]]);
  // 底色只蓋在字後面、新字比原本短：底色只畫在新字後面（見 hugRect）
  const hug = hugRect(paint, { right: origin[0] + width, bottom: origin[1] + (lines.length - 1) * lineHeight + g.maxSize * DESCENT }, bg, ringStats,
    fillBg && horizontal && dir[0] > 0.999 && !g.shift && !g.shadow && !g.column && !moved && !right);
  // 文字方向換到 PDF 座標（只取線性部分），組成文字矩陣
  let dx = dir[0] * inv[0] + dir[1] * inv[2], dy = dir[0] * inv[1] + dir[1] * inv[3];
  const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  const f = (v: number) => v.toFixed(3);
  // sk：斜著寫的比例（字的上方往前進方向偏），加在文字矩陣「往上」那一欄
  const tm = (o: [number, number], sk = 0) => { const [ox, oy] = tp(o); return `${f(dx)} ${f(dy)} ${f(-dy + sk * dx)} ${f(dx + sk * dy)} ${f(ox)} ${f(oy)} Tm `; };
  // 每一行一個文字矩陣：第 k 行的基線 = 原基線往下 k 個行距；每段先設顏色與字型字級
  const lineOps = (extra: [number, number], color?: RGB) => lines.map((runs, k) => {
    if (!runs.length) return "";
    const sx = (g.shift?.[0] ?? 0) + extra[0], sy = (g.shift?.[1] ?? 0) + extra[1];
    const tc = g.tc?.[k] ?? g.letter?.tc ?? 0;
    const dk = g.ys?.[k] ?? lineHeight * k;
    const start: [number, number] = [origin[0] + down[0] * dk + dir[0] * off(k) + sx, origin[1] + down[1] * dk + dir[1] * off(k) + sy];
    const show = (r: StyledRun, j: number) => {
      const c = pdfColor(color ?? r.color);
      // 段落左右對齊：這段前面多空一點（TJ 的數字是千分之一字級，負的往右）
      const pre = r.pre ? `[${f(-r.pre / r.size * 1000)}] TJ ` : "";
      // 仿粗體：填色＋同色描邊（2 Tr），寫完換回一般填色（0 Tr）
      if (r.bolden) return `${c} rg ${c} RG ${f(r.size * r.bolden)} w 2 Tr /${keys[k][j]} ${f(r.size)} Tf ${pre}${showOp(r)} 0 Tr`;
      return `${c} rg /${keys[k][j]} ${f(r.size)} Tf ${pre}${showOp(r)}`;
    };
    // 斜著畫的字（仿斜體）照樣斜著寫：整行同一個斜度就一個文字矩陣；斜度不同時每段各設一次，
    // 位置照前面各段的寬度往前推（有字距 Tc 時推不準，就不斜）
    const sk = runs[0].slant ?? 0;
    const perRun = !tc && runs.some(r => (r.slant ?? 0) !== sk);
    let adv = 0;
    return tm(start, perRun || tc ? 0 : sk) + `${f(hscale[k] * 100)} Tz ` + (tc ? `${f(tc)} Tc ` : "") +
      runs.map((r, j) => {
        const at = perRun ? tm([start[0] + dir[0] * adv, start[1] + dir[1] * adv], r.slant ?? 0) : "";
        adv += (r.width + (r.pre ?? 0)) * hscale[k];
        return at + show(r, j);
      }).join(" ") + (tc ? " 0 Tc" : "");
  });
  // 陰影先寫（在下面），再寫字
  const textOps = [...(g.shadow ? lineOps([g.shadow.dx, g.shadow.dy], g.shadow.color) : []), ...lineOps([0, 0])];
  let artOps = "";
  // 搬動的文字：用原字型寫回新位置
  const movedText = (m: { origin: [number, number]; runs: StyledRun[] }, dx: number, dy: number) => {
    const mk = m.runs.map(addFont);
    textOps.push(tm([m.origin[0] + dx, m.origin[1] + dy], m.runs[0]?.slant ?? 0) + "100 Tz " + m.runs.map((r, j) => `${pdfColor(r.color)} rg /${mk[j]} ${f(r.size)} Tf ${showOp(r)}`).join(" "));
  };
  // 搬動的線條與圖片：原本的座標轉換 × 平移 × 換回 PDF 座標
  const toPdf = (ctm: mupdf.Matrix, dx: number, dy: number) => concat(concat(ctm, [1, 0, 0, 1, dx, dy]), inv).map(f).join(" ");
  const col = (c: number[], stroke: boolean) => {
    const op = c.length === 1 ? "g" : c.length === 4 ? "k" : "rg";
    const v = c.length === 1 || c.length === 4 ? c : toRGB(c);
    return `${pdfColor(v)} ${stroke ? op.toUpperCase() : op}`;
  };
  const movedPath = (p: MovedPath, dx: number, dy: number) => {
    if (p.fill) artOps += `q ${toPdf(p.ctm, dx, dy)} cm ${col(p.color, false)} ${p.ops}${p.evenOdd ? "f*" : "f"} Q\n`;
    else artOps += `q ${toPdf(p.ctm, dx, dy)} cm ${col(p.color, true)} ${f(p.width)} w ${p.cap} J ${p.join} j ${f(p.miter)} M [${p.dashes.map(f).join(" ")}] ${f(p.phase)} d ${p.ops}S Q\n`;
  };
  let imN = 0;
  const movedImage = (image: mupdf.Image, ctm: mupdf.Matrix, dx: number, dy: number) => {
    const xobj = dictOf("XObject");
    let key = `EdIm${imN}`;
    while (!xobj.get(key).isNull()) key = `EdIm${++imN}`;
    xobj.put(key, this.imageRef(image));
    // MuPDF 回報的圖片矩陣以第一列像素在 y=0；PDF 的 Do 則在 y=1，要先上下翻轉，否則圖會倒過來、位置差一個圖高
    artOps += `q ${toPdf(concat([1, 0, 0, -1, 0, 1], ctm), dx, dy)} cm /${key} Do Q\n`;
  };
  if (moved) {
    for (const m of moved.texts) movedText(m, 0, m.dy);
    for (const p of moved.paths) movedPath(p, 0, p.dy ?? pushBy);
    for (const im of moved.images) movedImage(im.image, im.ctm, 0, im.dy);
  }
  if (right) {
    for (const m of right.texts) movedText(m, right.dx, 0);
    for (const p of right.paths) movedPath(p, right.dx, 0);
    for (const im of right.images) movedImage(im.image, im.ctm, right.dx, 0);
  }
  // 範圍內原有的線條：只畫在底色範圍內（裁切），不影響其他地方（哪些要畫回去見 artToRedraw）
  keep.splice(0, keep.length, ...artToRedraw(keep, fillBg, bg, hug, fillBg && ringStats.spread <= 6 ? ringStats.color : null, paint, !!g.bgChosen));
  let keepOps = "";
  if (keep.length) {
    const toPdf0 = (ctm: mupdf.Matrix) => concat(ctm, inv).map(f).join(" ");
    const col0 = (c: number[], stroke: boolean) => {
      const op = c.length === 1 ? "g" : c.length === 4 ? "k" : "rg";
      const v = c.length === 1 || c.length === 4 ? c : toRGB(c);
      return `${pdfColor(v)} ${stroke ? op.toUpperCase() : op}`;
    };
    // 斜排的字：裁切範圍和底色一樣用跟著文字轉的四邊形。用軸對齊的外框的話，重畫的背景（Canva 的紅色圓）
    // 會蓋到外框角落裡別段的字（「HOT」的 H）
    const clip = tilted
      ? `${tilted.hull.map((c, k) => { const [x, y] = tp(c); return `${f(x)} ${f(y)} ${k ? "l" : "m"}`; }).join(" ")} h W n\n`
      : `${f(Math.min(ax, bx))} ${f(Math.min(ay, by))} ${f(Math.abs(bx - ax))} ${f(Math.abs(by - ay))} re W n\n`;
    keepOps = `q ${clip}` +
      keep.map(p => p.fill
        ? `q ${toPdf0(p.ctm)} cm ${col0(p.color, false)} ${p.ops}${p.evenOdd ? "f*" : "f"} Q`
        : `q ${toPdf0(p.ctm)} cm ${col0(p.color, true)} ${f(p.width)} w ${p.cap} J ${p.join} j ${f(p.miter)} M [${p.dashes.map(f).join(" ")}] ${f(p.phase)} d ${p.ops}S Q`).join("\n") +
      "\nQ\n";
  }
  const pdfBox = (a: [number, number], b: [number, number]): [number, number, number, number] => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
  const ops =
    backgroundOps({
      fill: fillBg, bg, page: ringStats.color, f,
      box: pdfBox([ax, ay], [bx, by]),
      hugBox: hug ? pdfBox(tp([hug[0], hug[3]]), tp([hug[2], hug[1]])) : null,
      tilted: tilted ? tilted.hull.map((c, k) => { const [x, y] = tp(c); return `${f(x)} ${f(y)} ${k ? "l" : "m"}`; }).join(" ") : null,
    }) +
    keepOps + artOps + `BT\n${textOps.filter(Boolean).join("\n")}\nET\n`;
  const old = pageObj.get("Contents");
  const arr = doc.newArray();
  arr.push(doc.addStream("q\n", {}));
  if (old.isArray()) old.forEach(v => arr.push(v)); else if (!old.isNull()) arr.push(old);
  arr.push(doc.addStream(ops, {}));
  pageObj.put("Contents", arr);
  this.fixToUnicode();
  // 用到的字型若把字對應成康熙部首，順便改成一般的字（複製、搜尋才正確）
  for (const k of new Set(keys.flat())) {
    const fo = fontDict.get(k).resolve();
    const tu = fo.get("ToUnicode");
    if (!tu.isStream()) continue;
    const fixed = normalizeRadicalCMap(streamText(tu));
    if (fixed) fo.put("ToUnicode", doc.addStream(fixed, {}));
  }
  if (this.previewing) {
    // 預覽：畫出改動的範圍（含往右、往下推的東西），然後整個操作丟掉，文件不變
    const pad = g.maxSize * 0.35 + 1;
    const textEnd = horizontal ? origin[0] + Math.max(...lineWidths.map((w, k) => w * hscale[k] + off(k))) : -Infinity;
    const textBottom = horizontal ? origin[1] + (lines.length - 1) * lineHeight + g.maxSize * DESCENT : -Infinity;
    let r: Rect = [Math.min(bbox[0], g.orig[0]), Math.min(bbox[1], g.orig[1]), Math.max(bbox[2], g.orig[2], textEnd), Math.max(bbox[3], g.orig[3], textBottom)];
    if (right) for (const b of right.boxes) r = [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[2] + right.dx), Math.max(r[3], b[3])];
    if (moved) r = [pageBox[0], r[1], pageBox[2], pageBox[3]];
    r = [Math.max(pageBox[0], r[0] - pad), Math.max(pageBox[1], r[1] - pad), Math.min(pageBox[2], r[2] + pad), Math.min(pageBox[3], r[3] + pad)];
    this.previewing.out = { ...this.renderRegion(page, r, this.previewing.scale), widths: lineWidths.map((w, k) => w * hscale[k]) };
    throw new PreviewDone();
  }
  doc.endOperation();
  } catch (err) {
    doc.abandonOperation();
    this.dirtyFonts.clear();
    // 預覽：文件已還原成原樣，快取都還是對的，不必清
    if (!(err instanceof PreviewDone)) this.invalidate();
    throw err;
  }

  this.invalidate();
  this.dirty = true;
}

/**
 * 記錄 cutY 以下要往下搬的內容：文字（用原字型重寫）、線條（路徑）、圖片。
 * 做不到時丟錯、不動文件：內容會被推出頁面底部（push-overflow）、
 * 有圖片或文字跨在切線上、或有字型無法原樣重寫（push-unsupported）。
 */
/**
 * MuPDF 的 redaction 會重寫整頁內容，但會漏掉「文字區塊（BT…ET）裡設定的線寬」（例：Word 用 2 Tr＋0.34 w 做的外框字），
 * 結果外框變成預設 1pt、字看起來變粗。redaction 之前先把 BT 裡的「數字 w」改成等效的 ExtGState（/LW），MuPDF 會保留。
 */
export function protectTextStrokeWidths(this: PdfEditorEngine, page: mupdf.PDFPage) {
  const doc = this.requireDoc();
  const po = page.getObject();
  const c = po.get("Contents");
  const refs = c.isArray() ? Array.from({ length: c.length }, (_, k) => c.get(k)) : c.isNull() ? [] : [c];
  let gsDict: mupdf.PDFObject | null = null;
  const names = new Map<string, string>();
  const nameFor = (width: string) => {
    let n = names.get(width);
    if (n) return n;
    if (!gsDict) {
      let res = po.getInheritable("Resources");
      if (res.isNull()) { res = doc.newDictionary(); po.put("Resources", res); }
      let d = res.get("ExtGState");
      if (d.isNull()) { d = doc.newDictionary(); res.put("ExtGState", d); }
      gsDict = d;
    }
    let k = 0;
    while (!gsDict.get(`EdLW${k}`).isNull()) k++;
    n = `EdLW${k}`;
    const g = doc.newDictionary();
    g.put("Type", doc.newName("ExtGState"));
    g.put("LW", Number(width));
    gsDict.put(n, doc.addObject(g));
    names.set(width, n);
    return n;
  };
  for (const ref of refs) {
    if (!ref.isStream()) continue;
    const bytes = streamBytes(ref);
    let src = "";
    for (let i = 0; i < bytes.length; i += 8192) src += String.fromCharCode(...bytes.subarray(i, i + 8192));
    // 沒有外框類的文字繪製模式（1、2、5、6）就不必處理；有內嵌圖片（BI…EI 二進位）時不冒險改寫
    if (!/(^|\s)[1256]\s+Tr(?=\s|$)/.test(src) || /(^|\s)BI(?=\s)/.test(src)) continue;
    const edits: [number, number, string][] = [];
    let inBT = false, i = 0;
    let prev: { tok: string; start: number } | null = null;
    const delim = (ch: string) => /[\s()<>\[\]{}\/%]/.test(ch);
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === "%") { while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++; continue; }
      if (ch === "(") { // 字串（可巢狀、可跳脫）
        let depth = 0;
        for (; i < src.length; i++) {
          if (src[i] === "\\") { i++; continue; }
          if (src[i] === "(") depth++;
          else if (src[i] === ")" && --depth === 0) { i++; break; }
        }
        prev = null; continue;
      }
      if (ch === "<" && src[i + 1] !== "<") { const e = src.indexOf(">", i); i = e < 0 ? src.length : e + 1; prev = null; continue; }
      if (ch === "<" || ch === ">") { i += 2; prev = null; continue; }
      if (ch === "[" || ch === "]" || ch === "{" || ch === "}") { i++; prev = null; continue; }
      const start = i;
      i++;
      while (i < src.length && !delim(src[i])) i++;
      const tok = src.slice(start, i);
      if (tok === "BT") inBT = true;
      else if (tok === "ET") inBT = false;
      else if (tok === "w" && inBT && prev && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(prev.tok)) edits.push([prev.start, i, `/${nameFor(prev.tok)} gs`]);
      prev = { tok, start };
    }
    if (!edits.length) continue;
    let out = "", last = 0;
    for (const [a, b, rep] of edits) { out += src.slice(last, a) + rep; last = b; }
    out += src.slice(last);
    const buf = new Uint8Array(out.length);
    for (let k = 0; k < out.length; k++) buf[k] = out.charCodeAt(k);
    ref.writeStream(buf);
  }
}
