/**
 * OCR 的 PDF 部分：把 Tesseract 產生的「只有文字」PDF（看不見的文字層，GlyphLessFont、Tr 3）
 * 疊到原本的頁面上。原本的掃描圖完全不動，只多一層可搜尋、可複製的文字。
 * 辨識本身（tesseract.js）在瀏覽器另一個 Worker 執行；這裡只處理 PDF。
 */
import * as mupdf from "mupdf";
import { finish, openPdf } from "./ops";
import { overlay, viewFrame } from "./process";

/** 這一頁是否已經有文字（有就不必辨識） */
export function pageHasText(doc: mupdf.PDFDocument, i: number, min = 8): boolean {
  const st = doc.loadPage(i).toStructuredText("");
  try {
    let n = 0;
    st.walk({ onChar(c) { if (!/\s/.test(c)) n++; } });
    return n >= min;
  } finally { st.destroy(); }
}

/** 讀出一頁所有內容串流（可能是陣列） */
function contentOf(page: mupdf.PDFObject): string {
  const c = page.get("Contents");
  const parts: string[] = [];
  const read = (o: mupdf.PDFObject) => { if (o.isStream()) parts.push(o.readStream().asString()); };
  if (c.isArray()) for (let k = 0; k < c.length; k++) read(c.get(k));
  else if (!c.isNull()) read(c);
  return parts.join("\n");
}

const isCjk = (u: number) => (u >= 0x2e80 && u <= 0x9fff) || (u >= 0xac00 && u <= 0xd7af) || (u >= 0xf900 && u <= 0xfaff) || (u >= 0xff00 && u <= 0xffef);

/**
 * Tesseract 會在中日韓的每個「詞」後面加空白（例如「台 北市 信義 區」），閱讀器搜尋「台北市」會找不到。
 * 文字層用 GlyphLessFont（字碼＝Unicode 的 UTF-16），把夾在兩個中日韓字之間的空白拿掉。
 */
export function joinCjkSpaces(content: string): string {
  // Tesseract 每個詞都寫成「寬度比例 Tz [ <字碼> ] TJ」，Tz 讓這個詞（含結尾空白）剛好填到下一個詞的起點
  const re = /([\d.]+) Tz \[ <([0-9A-Fa-f]*)> \] TJ/g;
  const tokens: { start: number; end: number; tz: number; units: number[] }[] = [];
  for (let m; (m = re.exec(content));) {
    const units: number[] = [];
    for (let i = 0; i + 4 <= m[2].length; i += 4) units.push(parseInt(m[2].slice(i, i + 4), 16));
    tokens.push({ start: m.index, end: m.index + m[0].length, tz: Number(m[1]), units });
  }
  const flat = tokens.flatMap((t, ti) => t.units.map((u, ui) => ({ u, ti, ui })));
  const drop = new Set<string>();
  for (let k = 1; k + 1 < flat.length; k++) {
    if (flat[k].u !== 0x20) continue;
    let prev = k - 1; while (prev >= 0 && flat[prev].u === 0x20) prev--;
    let next = k + 1; while (next < flat.length && flat[next].u === 0x20) next++;
    if (prev >= 0 && next < flat.length && isCjk(flat[prev].u) && isCjk(flat[next].u)) drop.add(`${flat[k].ti}:${flat[k].ui}`);
  }
  if (!drop.size) return content;
  let out = "", pos = 0;
  tokens.forEach((t, ti) => {
    const kept = t.units.filter((_, ui) => !drop.has(`${ti}:${ui}`));
    // 少了空白：加大水平比例，詞的總寬度不變（否則文字之間出現空隙，閱讀器會當成斷行）
    const tz = kept.length && kept.length < t.units.length ? +(t.tz * t.units.length / kept.length).toFixed(3) : t.tz;
    out += content.slice(pos, t.start) + `${tz} Tz [ <${kept.map(u => u.toString(16).toUpperCase().padStart(4, "0")).join("")}> ] TJ`;
    pos = t.end;
  });
  return out + content.slice(pos);
}

let seq = 0;

/**
 * 把文字層的內容（座標以 lw×lh 的辨識圖為準，PDF 方向：原點在左下）包成 Form XObject，疊到 doc 的第 pageIndex 頁。
 * 文字層的座標是「畫面看到的方向」：依 viewFrame 縮放並轉到頁面座標，旋轉過的頁面也對得上。
 */
function placeLayer(doc: mupdf.PDFDocument, pageIndex: number, content: string, res: mupdf.PDFObject, lw: number, lh: number) {
  const bbox = doc.newArray();
  for (const v of [0, 0, lw, lh]) bbox.push(v);
  const dict = doc.newDictionary();
  dict.put("Type", doc.newName("XObject"));
  dict.put("Subtype", doc.newName("Form"));
  dict.put("BBox", bbox);
  dict.put("Resources", res);
  const xo = doc.addStream(content, dict);
  const page = doc.loadPage(pageIndex) as mupdf.PDFPage;
  const f = viewFrame(page);
  const m = mupdf.Matrix.concat([f.width / lw, 0, 0, f.height / lh, 0, 0], f.matrix as mupdf.Matrix);
  const name = `OCR${++seq}${Math.random().toString(36).slice(2, 6)}`;
  overlay(doc, page, `q ${m.map(v => +v.toFixed(6)).join(" ")} cm /${name} Do Q`, { XObject: { [name]: xo } });
}

/** 把文字層（Tesseract 輸出的單頁 PDF，頁面大小對應辨識用的圖片）疊到 doc 的第 pageIndex 頁 */
export function addTextLayer(doc: mupdf.PDFDocument, pageIndex: number, layer: Uint8Array) {
  const src = openPdf(layer);
  try {
    const sp = src.loadPage(0) as mupdf.PDFPage;
    const so = sp.getObject();
    const b = sp.getBounds();
    const content = joinCjkSpaces(contentOf(so));
    if (!/\bTj\b|\bTJ\b/.test(content)) return false; // 沒辨識到任何字
    placeLayer(doc, pageIndex, content, doc.graftObject(so.getInheritable("Resources")), b[2] - b[0], b[3] - b[1]);
    return true;
  } finally { src.destroy(); }
}

/** 一行辨識結果：box 是辨識圖上的像素座標 [x0, y0, x1, y1]（原點在左上） */
/** row：第幾列（斜的照片轉正後分的，見 paddle-ocr 的 OcrLine） */
export interface TextLine { text: string; box: [number, number, number, number]; row?: number }
/** 精準模式（PaddleOCR）的結果：辨識圖的大小＋每一行 */
export interface LinesLayer { width: number; height: number; lines: TextLine[] }

/**
 * Tesseract 文字層用的「沒有字形」字型（Apache-2.0，取自 Tesseract 輸出的 PDF）：只有一個空白字形，
 * 字碼＝Unicode 的 UTF-16（Identity-H），ToUnicode 原樣對應，所以看不見但可以搜尋、複製。
 */
const GLYPHLESS_TTF = "AAEAAAAKAIAAAwAgT1MvMlbeyJQAAAEoAAAAYGNtYXAACgA0AAABkAAAAB5nbHlmFSJBJAAAAbgAAAAYaGVhZAt48WUAAACsAAAANmhoZWEMAgQCAAAA5AAAACRobXR4BAAAAAAAAYgAAAAIbG9jYQAMAAAAAAGwAAAABm1heHAABAAFAAABCAAAACBuYW1l8usW2gAAAdAAAABLcG9zdAABAAEAAAIcAAAAIAABAAAAAQAAsJRxEF8PPPUEBwgAAAAAAM+a/G4AAAAA1MOn8gAAAAAEAAgAAAAAEAACAAAAAAAAAAEAAAgA//8AAAQAAAAAAAQAAAEAAAAAAAAAAAAAAAAAAAACAAEAAAACAAQAAQAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAwAAAZAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAQABAAAAAAAAAAAAAAAAAAAAAAAAAAAAR09PRwBAAAAAAAAB//8AAAABAAGAAAAAAAAAAAAAAAAAAAABAAAAAAAABAAAAAAAAAIAAQAAAAAAFAADAAAAAAAUAAYACgAAAAAAAAAAAAAAAAAMAAAAAQAAAAAEAAgAAAMAADEhESEEAPwACAAAAAADACoAAAADAAAABQAWAAAAAQAAAAAABQALABYAAwABBAkABQAWAAAAVgBlAHIAcwBpAG8AbgAgADEALgAwVmVyc2lvbiAxLjAAAAEAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA=";
const TO_UNICODE = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n"
  + "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\n"
  + "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n";

/** 同一份文件只建一次字型 */
const fontOf = new WeakMap<mupdf.PDFDocument, mupdf.PDFObject>();
function glyphlessFont(doc: mupdf.PDFDocument): mupdf.PDFObject {
  const have = fontOf.get(doc);
  if (have) return have;
  const ttf = Uint8Array.from(atob(GLYPHLESS_TTF), c => c.charCodeAt(0));
  const file = doc.addStream(ttf, doc.newDictionary());
  file.put("Length1", ttf.length);
  const desc = doc.addObject(doc.newDictionary());
  desc.put("Type", doc.newName("FontDescriptor"));
  desc.put("FontName", doc.newName("GlyphLessFont"));
  desc.put("Flags", 5);
  const fb = doc.newArray(); for (const v of [0, 0, 500, 1000]) fb.push(v);
  desc.put("FontBBox", fb);
  desc.put("ItalicAngle", 0); desc.put("Ascent", 1000); desc.put("Descent", -1); desc.put("CapHeight", 1000); desc.put("StemV", 80);
  desc.put("FontFile2", file);
  // 每個字碼都對到第 1 個字形（空白）
  const map = new Uint8Array(65536 * 2);
  for (let i = 1; i < map.length; i += 2) map[i] = 1;
  const cid = doc.addObject(doc.newDictionary());
  cid.put("Type", doc.newName("Font"));
  cid.put("Subtype", doc.newName("CIDFontType2"));
  cid.put("BaseFont", doc.newName("GlyphLessFont"));
  const info = doc.newDictionary();
  info.put("Registry", doc.newString("Adobe")); info.put("Ordering", doc.newString("Identity")); info.put("Supplement", 0);
  cid.put("CIDSystemInfo", info);
  cid.put("FontDescriptor", desc);
  cid.put("DW", 500);
  cid.put("CIDToGIDMap", doc.addStream(map, doc.newDictionary()));
  const font = doc.addObject(doc.newDictionary());
  font.put("Type", doc.newName("Font"));
  font.put("Subtype", doc.newName("Type0"));
  font.put("BaseFont", doc.newName("GlyphLessFont"));
  font.put("Encoding", doc.newName("Identity-H"));
  const kids = doc.newArray(); kids.push(cid);
  font.put("DescendantFonts", kids);
  font.put("ToUnicode", doc.addStream(TO_UNICODE, doc.newDictionary()));
  fontOf.set(doc, font);
  return font;
}

const num = (v: number) => String(+v.toFixed(2));

/**
 * 每一行寫成看不見的文字（3 Tr）：字型大小取框高的 8 成，水平比例（Tz）讓整行剛好填滿框寬，選取範圍對得上原圖的字。
 * 直的框（直書）由上往下寫。字型每個字寬半個字級（DW 500）。
 */
export function linesContent(layer: LinesLayer): string {
  const out: string[] = [];
  for (const l of layer.lines) {
    const hex = [...l.text].flatMap(ch => { const c = ch.codePointAt(0)!; return c > 0xffff ? [0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 0x3ff)] : [c]; })
      .map(u => u.toString(16).toUpperCase().padStart(4, "0"));
    if (!hex.length || !l.text.trim()) continue;
    const [x0, y0, x1, y1] = l.box;
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) continue;
    const vertical = h / w >= 1.5;
    const thick = vertical ? w : h, len = vertical ? h : w;
    const fs = thick * 0.8;
    const tz = (100 * len) / (hex.length * fs * 0.5);
    const tm = vertical ? `0 -1 1 0 ${num(x0 + thick * 0.1)} ${num(layer.height - y0)}` : `1 0 0 1 ${num(x0)} ${num(layer.height - y1 + thick * 0.1)}`;
    out.push(`/F1 ${num(fs)} Tf ${num(tz)} Tz ${tm} Tm <${hex.join("")}> Tj`);
  }
  return out.length ? `BT 3 Tr\n${out.join("\n")}\nET` : "";
}

/** 把精準模式的辨識結果寫成文字層，疊到 doc 的第 pageIndex 頁 */
export function addLinesLayer(doc: mupdf.PDFDocument, pageIndex: number, layer: LinesLayer) {
  const content = linesContent(layer);
  if (!content) return false;
  const fonts = doc.newDictionary();
  fonts.put("F1", glyphlessFont(doc));
  const res = doc.newDictionary();
  res.put("Font", fonts);
  placeLayer(doc, pageIndex, content, res, layer.width, layer.height);
  return true;
}

/**
 * 一頁的文字層：Tesseract 的單頁 PDF，或辨識出的每一行。
 * turn：頁面原本倒著或橫躺，辨識時順時針轉了幾度；存檔時頁面也轉正（/Rotate），lines 的座標就是轉正後看到的方向
 */
export type OcrLayer = { page: number; pdf: Uint8Array } | { page: number; lines: LinesLayer; turn?: number };

/** 頁面順時針多轉 turn 度（顯示方向；內容不變） */
function turnPage(doc: mupdf.PDFDocument, pageIndex: number, turn: number) {
  const obj = (doc.loadPage(pageIndex) as mupdf.PDFPage).getObject();
  const old = Number(obj.getInheritable("Rotate")?.valueOf() ?? 0) || 0;
  obj.put("Rotate", (((old + turn) % 360) + 360) % 360);
}

/** 一次處理整份（Node 測試、或已拿到每頁文字層時用） */
export function applyLayers(bytes: Uint8Array, layers: OcrLayer[]): Uint8Array {
  const doc = openPdf(bytes);
  try {
    for (const l of layers) {
      if ("pdf" in l) { addTextLayer(doc, l.page, l.pdf); continue; }
      if (l.turn) turnPage(doc, l.page, l.turn);
      addLinesLayer(doc, l.page, l.lines);
    }
  }
  catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}
