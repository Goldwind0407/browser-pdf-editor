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
 * 把文字層（Tesseract 輸出的單頁 PDF，頁面大小對應辨識用的圖片）疊到 doc 的第 pageIndex 頁。
 * 文字層的座標是「畫面看到的方向」：依 viewFrame 縮放並轉到頁面座標，旋轉過的頁面也對得上。
 */
export function addTextLayer(doc: mupdf.PDFDocument, pageIndex: number, layer: Uint8Array) {
  const src = openPdf(layer);
  try {
    const sp = src.loadPage(0) as mupdf.PDFPage;
    const so = sp.getObject();
    const b = sp.getBounds();
    const lw = b[2] - b[0], lh = b[3] - b[1];
    const content = joinCjkSpaces(contentOf(so));
    if (!/\bTj\b|\bTJ\b/.test(content)) return false; // 沒辨識到任何字
    const res = doc.graftObject(so.getInheritable("Resources"));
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
    return true;
  } finally { src.destroy(); }
}

/** 一次處理整份（Node 測試、或已拿到每頁文字層時用） */
export function applyLayers(bytes: Uint8Array, layers: { page: number; pdf: Uint8Array }[]): Uint8Array {
  const doc = openPdf(bytes);
  try { for (const l of layers) addTextLayer(doc, l.page, l.pdf); }
  catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}
