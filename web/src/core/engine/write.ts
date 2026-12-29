/** 引擎方法：刪掉原字、補底色、寫上新字（單一區塊修改與共用的寫字流程） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { addImage } from "../pdf-image";
import { normalizeRadicalCMap } from "../tounicode";
import { coverOldBase, growWithText, trueBox } from "./bg-extent";
import { artToRedraw, backgroundOps, colorDiffers, hugRect, isAxisRect, shouldFillBackground } from "./bg-fill";
import { toRGB } from "./geom";
import { streamBytes, streamText } from "./glyph";
import { needsShaping, scriptError } from "./text";
import { DESCENT, type EditPlan, type EditRequest, EngineError, LINE_HEIGHT, type MovedImage, type MovedPath, type MovedRight, PreviewDone, type RGB, type Rect, type Run, type Span, type StyledRun } from "./types";
import { type WriteJob, fitDown, isCondensed, isHorizontal, measureLines, placeLine, shiftRect } from "./write-layout";
import { imageOps, lineOps, movedTextOps, num, pageSpace, pathOps, pdfBox, polygonOps } from "./write-ops";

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
  this.writeLines(i, { origin: req.origin ?? s.origin, dir: s.dir, bbox: req.bbox ?? s.bbox, orig: s.bbox, bg: req.bg, bgChosen: req.bgChosen, lineHeight: req.lineHeight ?? size * LINE_HEIGHT, maxSize: size, push: req.pushDown && !req.offset, shift: req.offset, pushRight: req.pushRight !== false, shadow: s.shadow, own: [s.id], letter, center, condensed: () => isCondensed(this.resolve(i, spanId, s.text, s.size).lines[0], s.bbox[2] - s.origin[0]) }, styled);
  this.record(false, i, spanId, req, origS);
  return plan;
}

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

/**
 * 範圍上下緣碰到別行的字（基線在 [firstBase, lastBase] 之外、左右有重疊）時往內縮到那行字的邊緣，
 * 但不越過要改的行的基線（自己的字一定要刪得到）。只處理橫排；on=false 時原樣回傳。
 */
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

/** 塗除：完全在範圍內的文字、線條、圖片一起刪掉（要搬走的東西，之後在新位置畫回去） */
function eraseAll(e: PdfEditorEngine, page: mupdf.PDFPage, rects: Rect[]) {
  for (const r of rects) page.createAnnotation("Redact").setRect(r);
  e.protectTextStrokeWidths(page);
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_REMOVE, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
}

/** 塗除舊字：只刪文字，不動圖片與線條。quads：斜排的字用每個字自己的字框刪 */
function eraseText(e: PdfEditorEngine, page: mupdf.PDFPage, r: Rect, quads?: mupdf.Quad[]) {
  const annot = page.createAnnotation("Redact");
  annot.setRect(r);
  if (quads) annot.setQuadPoints(quads);
  e.protectTextStrokeWidths(page);
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
}

/**
 * 之前補在字後面的底色，這次改短後不要了：從頁面拿掉，不只是用頁面顏色蓋住。
 * 只蓋住的話，縮放時兩塊的邊緣對不齊像素，舊底色會透出一條很淡的線（第十四輪，Duet）。
 * 只動整塊落在補色範圍裡的矩形；裡面要留的線條已經記下來（redraw），之後會畫回去。
 */
function removeOldBases(e: PdfEditorEngine, page: mupdf.PDFPage, gone: MovedPath[], paint: Rect) {
  const inside = (b: Rect) => b[0] >= paint[0] - 1 && b[1] >= paint[1] - 1 && b[2] <= paint[2] + 1 && b[3] <= paint[3] + 1;
  const rects = gone.filter(p => p.box && isAxisRect(p) && inside(p.box)).map(p => p.box!);
  if (!rects.length) return;
  for (const b of rects) page.createAnnotation("Redact").setRect([b[0] - 0.3, b[1] - 0.3, b[2] + 0.3, b[3] + 0.3]);
  e.protectTextStrokeWidths(page);
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED, mupdf.PDFPage.REDACT_TEXT_NONE);
}

/** 字型、圖片掛進頁面資源，回傳內容串流裡用的名字（EdF0、EdIm0…，跳過已經有的） */
function pageResources(e: PdfEditorEngine, pageObj: mupdf.PDFObject) {
  const doc = e.requireDoc();
  let res = pageObj.get("Resources");
  if (res.isNull()) { res = doc.newDictionary(); pageObj.put("Resources", res); }
  const dictOf = (name: string) => { let d = res.get(name); if (d.isNull()) { d = doc.newDictionary(); res.put(name, d); } return d; };
  const adder = (prefix: string) => {
    let n = 0;
    return (dict: mupdf.PDFObject, ref: () => mupdf.PDFObject) => {
      let key = `${prefix}${n}`;
      while (!dict.get(key).isNull()) key = `${prefix}${++n}`;
      dict.put(key, ref());
      return key;
    };
  };
  const fonts = dictOf("Font"), putFont = adder("EdF"), putImage = adder("EdIm");
  return {
    fonts,
    addFont: (r: Run) => putFont(fonts, r.makeRef),
    addImage: (image: mupdf.Image) => putImage(dictOf("XObject"), () => e.imageRef(image)),
  };
}

/** 舊內容包在 q／Q 裡（ops 開頭的 Q 收尾），新的內容接在後面 */
function appendContents(doc: mupdf.PDFDocument, pageObj: mupdf.PDFObject, ops: string) {
  const old = pageObj.get("Contents");
  const arr = doc.newArray();
  arr.push(doc.addStream("q\n", {}));
  if (old.isArray()) old.forEach(v => arr.push(v)); else if (!old.isNull()) arr.push(old);
  arr.push(doc.addStream(ops, {}));
  pageObj.put("Contents", arr);
}

/** 用到的字型若把字對應成康熙部首，順便改成一般的字（複製、搜尋才正確） */
function fixRadicals(doc: mupdf.PDFDocument, fonts: mupdf.PDFObject, keys: Iterable<string>) {
  for (const k of keys) {
    const fo = fonts.get(k).resolve();
    const tu = fo.get("ToUnicode");
    if (!tu.isStream()) continue;
    const fixed = normalizeRadicalCMap(streamText(tu));
    if (fixed) fo.put("ToUnicode", doc.addStream(fixed, {}));
  }
}

/**
 * 段落原本的底（之前補的底色），以及「往旁邊擴大的那一條有沒有別的東西」（見 bg-extent.ts 的 coverOldBase）。
 * 要在動文件之前量
 */
function oldBasesOf(e: PdfEditorEngine, i: number, keep: MovedPath[], pageColor: RGB, bbox: Rect, own?: number[]) {
  const bases = keep.filter(p => p.box && isAxisRect(p) && colorDiffers(toRGB(p.color), pageColor)).map(p => trueBox(p.box!));
  if (!bases.length || !own) return { bases, blocked: () => true };
  const ownIds = new Set(own);
  const others = e.loadSpans(i).spans.filter(s => !ownIds.has(s.id) && s.text.trim()).map(s => s.bbox);
  // 段落自己的底不算「別的東西」
  const art = e.artBoxes(i).filter(a => !(a.fill && a.rect && a.box[2] - a.box[0] > 0.9 * (bbox[2] - bbox[0]) && a.box[3] - a.box[1] > 0.5 * (bbox[3] - bbox[1]))).map(a => a.box);
  const hits = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  return { bases, blocked: (r: Rect) => others.some(b => hits(b, r)) || art.some(b => hits(b, r)) };
}

/** 預覽要畫出來的範圍：改動的地方，含往右、往下推的東西 */
function previewRegion(page: Rect, changed: Rect, maxSize: number, right: MovedRight | null, pushedDown: boolean): Rect {
  const pad = maxSize * 0.35 + 1;
  let r = changed;
  if (right) for (const b of right.boxes) r = [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[2] + right.dx), Math.max(r[3], b[3])];
  if (pushedDown) r = [page[0], r[1], page[2], page[3]];
  return [Math.max(page[0], r[0] - pad), Math.max(page[1], r[1] - pad), Math.min(page[2], r[2] + pad), Math.min(page[3], r[3] + pad)];
}

/**
 * 共用的寫入：檢查寬高 → redaction 刪除舊字 → 補底色 → 每行一個文字矩陣，每段各自的字型、字級、顏色。
 * 放不下時丟 overflow / overflow-height，不會改動文件。
 * 流程：排位（write-layout.ts，放不下在這裡就丟錯）→ 記下要搬、要畫回去的東西 → 塗除 → 掛資源 → 寫內容串流（write-ops.ts）。
 */
export function writeLines(this: PdfEditorEngine, i: number, g: WriteJob, lines: StyledRun[][]) {
  const doc = this.requireDoc();
  const { dir } = g;
  if (g.shadow) g = { ...g, orig: shiftRect(g.orig, g.shadow) };
  const placed = placeLine(this, i, g, lines);
  const { origin, right } = placed;
  const bgStats = this.backgroundStats(i, placed.bbox);
  const bg = g.bg ?? bgStats.color;
  // 框外那一圈（頁面本來的顏色）：底色只在字後面時（之前補的底色、螢光筆），新字變短後空出來的地方要回到這個顏色。
  // 取框外 2～4 pt：之前補的色塊常比字框大一點點，緊貼字框的那圈會混到它，看起來像漸層
  const ringStats = this.backgroundStats(i, [placed.bbox[0] - 2, placed.bbox[1] - 2, placed.bbox[2] + 2, placed.bbox[3] + 2], 2, true);
  const fillBg = shouldFillBackground(bg, bgStats, ringStats, !!g.bgChosen);
  const m = measureLines(g, lines, origin, placed.bbox);
  const { bbox, pushBy } = fitDown(this, i, g, lines.length, origin, placed.bbox, m);
  // 先記錄下方要搬的內容（任何做不到的情況在動文件之前就丟錯）
  // 新文字左右佔的範圍：跨在切線上、但和這個範圍左右不重疊的圖片與文字（例如旁邊一欄的圖）留在原位
  const cols: [number, number] = [Math.min(origin[0] + m.minOff, g.orig[0]), Math.max(origin[0] + m.width, g.orig[2])];
  const moved = pushBy > 0 ? this.captureBelow(i, g.orig[3], pushBy, dir, cols) : null;
  // 底色會蓋住範圍內的線條（底線、表格框線、儲存格底色）：先記下來，補完底色再畫回去
  const keep = this.captureArtIn(i, bbox, right?.boxes);
  const old = oldBasesOf(this, i, keep, ringStats.color, bbox, g.own);

  const horizontal = isHorizontal(dir);
  const lastBase = origin[1] + (lines.length - 1) * g.lineHeight;
  const lastBottom = lastBase + g.maxSize * DESCENT;

  // 一次修改 = 一個 journal 操作：上一步只記錄變動的物件，不再複製整份文件
  doc.beginOperation("edit");
  try {
    const page = doc.loadPage(i) as mupdf.PDFPage;
    const pageBox = page.getBounds() as Rect;
    // 1. 刪掉要搬走的東西（下方整片、同一行後面的），再刪舊字
    if (moved) eraseAll(this, page, moved.erase);
    if (right?.boxes.length) eraseAll(this, page, right.boxes.map(b => [b[0] - 0.2, b[1] - 0.2, b[2] + 0.2, b[3] + 0.2]));
    const own = g.own ? new Set(g.own) : undefined;
    // 斜著排的字（Canva 貼紙轉 12°）：軸對齊的外框比字本身大很多，四個角會壓到旁邊的字（「-50%」的框蓋到「HOT」的 H）。
    // 知道是哪幾格時，改用每個字自己的字框刪、底色畫成跟著文字轉的四邊形
    const tilted = !horizontal && !moved && own ? this.tiltedArea(i, own, origin, dir, m.minOff, m.width, lines.length, g.lineHeight, g.shadow) : null;
    // 範圍上下碰到別行的字（PowerPoint 匯出的行框常上下重疊幾 pt）時往內縮，否則 MuPDF 會連那一行一起刪掉
    const clear = (r: Rect) => this.clearOfNeighbours(i, r, g.orig, origin[1], lastBase, horizontal && !moved, own, g.column);
    // 刪除範圍 = 使用者調整的範圍 ∪ 原始偵測範圍：就算使用者把框縮小，原文字也一定清乾淨（沿用 Python 版做法）。
    // 不含為了多出來的行往下延伸的部分：那裡沒有要刪的舊字，下一行字級較大、字框伸進來時，整行會被刪掉（第十四輪，Canva 傳單）
    const was = placed.bbox;
    eraseText(this, page, clear([Math.min(was[0], g.orig[0]), Math.min(was[1], g.orig[1]), Math.max(was[2], g.orig[2]), Math.max(was[3], g.orig[3])]), tilted?.quads);

    // 2. 底色範圍：段落變長時跟著長、舊底色比範圍大一點點時整塊蓋住（見 bg-extent.ts）
    const painted = clear(bbox);
    const plainBox = fillBg && horizontal && !g.shift && !g.column && !tilted;
    const grown = growWithText(painted, lastBottom, plainBox && !!moved && ringStats.spread <= 6 && colorDiffers(bg, ringStats.color));
    const covered = plainBox && !right ? coverOldBase(grown, old.bases, old.blocked) : grown;
    const paint = g.shadow ? shiftRect(covered, g.shadow) : covered;
    // 底色只蓋在字後面、新字比原本短：底色只畫在新字後面（見 hugRect）
    const hug = hugRect(paint, { left: origin[0] + m.minOff, right: origin[0] + m.width, bottom: lastBottom }, bg, ringStats,
      fillBg && horizontal && dir[0] > 0.999 && !g.shift && !g.shadow && !g.column && !moved && !right);
    // 範圍內原有的線條：哪些要畫回去見 artToRedraw
    const redraw = artToRedraw(keep, fillBg, bg, hug, fillBg && ringStats.spread <= 6 ? ringStats.color : null, paint, !!g.bgChosen, g.orig);
    // 之前補的底色這次不畫回去：真的從頁面拿掉（見 removeOldBases）
    if (hug) removeOldBases(this, page, keep.filter(p => !redraw.includes(p)), paint);

    // 3. 字型、圖片掛回資源（redaction 可能把沒人用的原字型清掉）
    const pageObj = page.getObject();
    const res = pageResources(this, pageObj);
    const keys = lines.map(runs => runs.map(res.addFont));

    // 4. 內容串流：補底色 → 畫回原有的線條 → 搬動的線條與圖片 → 陰影 → 新字 → 搬動的文字
    const space = pageSpace(page, dir);
    const box = pdfBox(space, paint), hull = tilted ? polygonOps(space, tilted.hull) : null;
    const text = [
      ...(g.shadow ? lineOps(space, g, lines, { origin, keys, hscale: m.hscale, extra: [g.shadow.dx, g.shadow.dy], color: g.shadow.color }) : []),
      ...lineOps(space, g, lines, { origin, keys, hscale: m.hscale }),
    ];
    let art = "";
    if (redraw.length) {
      // 只畫在底色範圍內（裁切），不影響其他地方。斜排的字：裁切範圍和底色一樣用跟著文字轉的四邊形。
      // 用軸對齊的外框的話，重畫的背景（Canva 的紅色圓）會蓋到外框角落裡別段的字（「HOT」的 H）
      art += `q ${hull ? `${hull} h` : `${box.map(num).join(" ")} re`} W n\n${redraw.map(p => pathOps(space, p)).join("\n")}\nQ\n`;
    }
    const carry = (c: { texts: { origin: [number, number]; runs: StyledRun[]; dy?: number }[]; paths: MovedPath[]; images: MovedImage[] }, by: (dy?: number) => [number, number]) => {
      for (const t of c.texts) text.push(movedTextOps(space, t, t.runs.map(res.addFont), by(t.dy)));
      for (const p of c.paths) art += pathOps(space, p, by(p.dy)) + "\n";
      for (const im of c.images) art += imageOps(space, res.addImage(im.image), im, by(im.dy)) + "\n";
    };
    if (moved) carry(moved, dy => [0, dy ?? pushBy]);
    if (right) carry(right, () => [right.dx, 0]);
    const base = backgroundOps({ fill: fillBg, bg, page: ringStats.color, f: num, box, hugBox: hug ? pdfBox(space, hug) : null, tilted: hull });
    appendContents(doc, pageObj, `${base}${art}BT\n${text.filter(Boolean).join("\n")}\nET\n`);
    this.fixToUnicode();
    fixRadicals(doc, res.fonts, new Set(keys.flat()));

    if (this.previewing) {
      // 預覽：畫出改動的範圍，然後整個操作丟掉，文件不變
      const widths = m.widths.map((w, k) => w * m.hscale[k]);
      const textEnd = horizontal ? origin[0] + Math.max(...widths.map((w, k) => w + (g.xs?.[k] ?? 0))) : -Infinity;
      const changed: Rect = [Math.min(bbox[0], g.orig[0]), Math.min(bbox[1], g.orig[1]), Math.max(bbox[2], g.orig[2], textEnd), Math.max(bbox[3], g.orig[3], horizontal ? lastBottom : -Infinity)];
      this.previewing.out = { ...this.renderRegion(page, previewRegion(pageBox, changed, g.maxSize, right, !!moved), this.previewing.scale), widths };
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
