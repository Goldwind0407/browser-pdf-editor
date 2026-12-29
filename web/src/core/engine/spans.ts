/** 引擎方法：讀出頁面上的文字區塊（span） */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { fontKey } from "../fontname";
import { flipBackwardQuad, textDrawOrder, toRGB } from "./geom";
import { TIGHT_QUOTE, cjk, numeric, shownChar, stripSubset, wordy } from "./text";
import type { RGB, Rect, Span } from "./types";

/**
 * 陰影和本體之間最多隔幾段：陰影整行先畫、本體整行後畫，一行混用兩種字型時會分成好幾段
 * （「Big D」「e」「a」「l」「s」），同一個字的陰影和本體就隔了五段。以前只往後看 4 段，
 * 認不出陰影，標題變成一堆重複的碎塊（第十三輪，Duet 的 Canva 檔）
 */
const SHADOW_REACH = 40;

// ---------------- 文字區塊 ----------------
export function getSpans(this: PdfEditorEngine, i: number): Span[] {
  return this.loadSpans(i).spans;
}

export function loadSpans(this: PdfEditorEngine, i: number) {
  const cached = this.spanCache.get(i);
  if (cached) return cached;
  const page = this.requireDoc().loadPage(i);
  const spans: Span[] = [];
  const fonts: mupdf.Font[] = [];
  let cur: (Span & { lastRight: number; lastLo: number; lastWide: boolean; keys: string[]; boxes: Rect[]; quads: mupdf.Quad[]; origins: [number, number][] }) | null = null;
  // 每個字的位置（找符號字型的精確範圍用）
  const charKey = (c: string, o: mupdf.Point) => `${c}@${o[0].toFixed(2)},${o[1].toFixed(2)}`;
  let lineDir: [number, number] = [1, 0];
  // 用完立刻釋放（等垃圾回收太慢：WASM 記憶體用量不會觸發 JS 的垃圾回收，反覆修改會把記憶體用光）
  const st = page.toStructuredText("preserve-whitespace");
  try { st.walk({
    beginLine(_bbox, _wmode, direction) {
      cur = null;
      const len = Math.hypot(direction[0], direction[1]) || 1;
      lineDir = [direction[0] / len, direction[1] / len];
    },
    onChar(c0, origin, font, size, quad0, color) {
      const c = shownChar(c0);
      // 字寬是負的（LibreOffice 匯出直書：/Widths 寫 -1000）：MuPDF 的字框往回畫，但字形其實畫在起點之後。
      // 字框翻到起點之後，刪字、補底色、排版才對得到字實際的位置
      const quad = flipBackwardQuad(quad0, lineDir);
      const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
      const box: Rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const rgb = toRGB([...color]);
      const name = font.getName();
      // 沿文字方向量間距（旋轉頁面上，畫面的 x 不一定是文字前進方向）
      const along = (p: number[]) => p[0] * lineDir[0] + p[1] * lineDir[1];
      const lo = Math.min(along([quad[0], quad[1]]), along([quad[6], quad[7]]));
      const hi = Math.max(along([quad[2], quad[3]]), along([quad[4], quad[5]]));
      const gap = cur ? lo - cur.lastRight : 0;
      const across = (p: number[]) => -p[0] * lineDir[1] + p[1] * lineDir[0];
      // 斜著畫的字：字框頂邊比底邊往前凸出多少（÷ 字框高）（字框依序是左上、右上、左下、右下）
      const leanH = across([quad[4], quad[5]]) - across([quad[0], quad[1]]);
      const lean = leanH > 0 ? (along([quad[0], quad[1]]) - along([quad[4], quad[5]])) / leanH : 0;
      const tol = Math.max(3, size * 0.6);
      // 中文字型的全形引號（佔 1 個字寬、筆畫只在一側）寫在拉丁字之間時會收緊（fullFontRun）：
      // ’ 後面的字從 ’ 的字框裡面開始、‘ 本身從前一個字的字框裡面開始，都不算另一段
      const wideQuote = TIGHT_QUOTE.test(c) && hi - lo > size * 0.7;
      const back = cur?.lastWide ? cur.lastRight - cur.lastLo - size * 0.15
        : wideQuote ? hi - lo - size * 0.15 : Math.max(1, size * 0.25);
      // 同一套字型的不同子集（前綴 ABCDEF+ 不同）視為同一字型，否則從其他頁借字後同一句會被拆成好幾段
      const same = cur && stripSubset(cur.fontName) === stripSubset(name) && Math.abs(cur.size - size) < 0.05 &&
        cur.color.every((v, k) => Math.abs(v - rgb[k]) < 0.01) &&
        Math.abs(across(cur.origin) - across(origin)) < 2 &&
        // 往回縮：字距微調（Va、AV、To…）會讓下一個字略往左，最多約 0.2 個字寬（11 pt 的 Va 是 −1.3 pt），不能當成另一段
        gap >= -back && gap <= tol;
      if (cur && same) {
        if (!cur.inkOrigin && c.trim()) cur.inkOrigin = [origin[0], origin[1]];
        cur.text += c;
        cur.keys.push(charKey(c, origin));
        cur.boxes.push(box);
        cur.quads.push([...quad] as mupdf.Quad);
        cur.origins.push([origin[0], origin[1]]);
        cur.bbox = [Math.min(cur.bbox[0], box[0]), Math.min(cur.bbox[1], box[1]), Math.max(cur.bbox[2], box[2]), Math.max(cur.bbox[3], box[3])];
        cur.lastRight = hi;
        cur.lastLo = lo; cur.lastWide = wideQuote;
        if (lean > 0.05) cur.slant = Math.max(cur.slant ?? 0, lean);
      } else {
        cur = {
          id: spans.length, text: c, bbox: box, fontName: name, baseFont: name, size, color: rgb,
          origin: [origin[0], origin[1]], dir: [...lineDir], bold: font.isBold(), italic: font.isItalic(), lastRight: hi,
          lastLo: lo, lastWide: wideQuote,
          inkOrigin: c.trim() ? [origin[0], origin[1]] : undefined, keys: [charKey(c, origin)], boxes: [box], quads: [[...quad] as mupdf.Quad], origins: [[origin[0], origin[1]]],
          ...(lean > 0.05 ? { slant: lean } : {}),
        };
        spans.push(cur);
        fonts.push(font);
      }
    },
  }); } finally { st.destroy(); }
  // 去掉純空白區塊，補上完整 BaseFont 名稱
  const pdfFonts = this.pageFonts(i);
  const out: Span[] = [];
  const outFonts: mupdf.Font[] = [];
  const keysOf: string[][] = [];
  const boxesOf: Rect[][] = [];
  const quadsOf: mupdf.Quad[][] = [];
  const originsOf: [number, number][][] = [];
  // 有些產生器（字型名 CIDFont+F1、F2…）把每個字型都標成 Symbolic，連內文的 Times New Roman 也是：
  // 這一頁用這個字型寫出真正的英文單字（3 個字母以上、至少 3 種不同字母）就是一般文字字型，不當符號。
  // 真正的符號字型（根號、分數線）在 PDF 裡只會是 a、l、llll 這種
  const textFonts = new Set(spans.filter(s => wordy(s.text) || numeric(s.text) || cjk(s.text)).map(s => s.fontName));
  // 陰影：同一段字（同字、同字型字級、偏移在字級 15% 以內、顏色不同）畫了兩次，先畫的是陰影、後畫的蓋在上面。
  // stext 的順序不一定是繪製順序，所以找到這種配對時再實際跑一次頁面，看哪一段先畫
  const shadowOf = new Map<number, { dx: number; dy: number; color: RGB }>();
  const isShadow = new Set<number>();
  const pairs: [number, number][] = [];
  spans.forEach((a, k) => {
    if (!a.text.trim()) return;
    for (let j = k + 1; j < spans.length && j <= k + SHADOW_REACH; j++) {
      const b = spans[j];
      if (b.text !== a.text || b.fontName !== a.fontName || Math.abs(b.size - a.size) > 0.01) continue;
      const dx = a.origin[0] - b.origin[0], dy = a.origin[1] - b.origin[1];
      if ((dx === 0 && dy === 0) || Math.abs(dx) > a.size * 0.15 || Math.abs(dy) > a.size * 0.15) continue;
      if (a.color.every((v, c) => Math.abs(v - b.color[c]) < 0.02)) continue;
      pairs.push([k, j]);
    }
  });
  if (pairs.length) {
    const order = textDrawOrder(page, pairs.flat().map(k => spans[k].origin));
    pairs.forEach(([k, j], n) => {
      const ok = order[2 * n], oj = order[2 * n + 1];
      if (ok < 0 || oj < 0 || ok === oj || isShadow.has(k) || isShadow.has(j) || shadowOf.has(k) || shadowOf.has(j)) return;
      const [under, top] = ok < oj ? [k, j] : [j, k];
      const u = spans[under], t = spans[top];
      shadowOf.set(top, { dx: u.origin[0] - t.origin[0], dy: u.origin[1] - t.origin[1], color: u.color });
      isShadow.add(under);
    });
  }
  spans.forEach((s, k) => {
    if (!s.text.trim() || isShadow.has(k)) return;
    const { lastRight: _drop, lastLo: _lo, lastWide: _w, keys: _keys, boxes: _boxes, quads: _quads, origins: _origins, ...clean } = s as Span & { origins: [number, number][]; lastRight: number; lastLo: number; lastWide: boolean; keys: string[]; boxes: Rect[]; quads: mupdf.Quad[] };
    const info = this.matchPdfFont(pdfFonts, s.fontName);
    // MuPDF 讀 Type3 等簡單字型時，ToUnicode 對到 BMP 以外的字（📖 U+1F4D6）只留下低 16 位元（U+F4D6，私用區、顯示成方框）：
    // 字型的 ToUnicode 裡有低位相同的 BMP 以外的字，就換回那個字
    if (info && /[-]/.test(clean.text)) {
      const wide = new Map<number, string>();
      for (const ch of info.toUnicode.keys()) { const cp = ch.codePointAt(0)!; if (cp > 0xffff) wide.set(cp & 0xffff, ch); }
      if (wide.size) clean.text = [...clean.text].map(ch => wide.get(ch.charCodeAt(0)) ?? ch).join("");
    }
    clean.baseFont = info ? info.baseFont : s.fontName;
    if (info?.realName && fontKey(info.realName) !== fontKey(info.baseFont)) clean.realName = info.realName;
    // 純數字（81.0%、$1,234、2026/12/13）不當符號：符號字型畫的是單一的 a、l、1，不會寫出兩位以上的數字
    if (info?.symbolic && /^[\x20-\x7e]+$/.test(s.text) && !textFonts.has(s.fontName) && !numeric(s.text)) clean.symbol = true;
    if (info?.kind) clean.kind = info.kind;
    // 粗細：字型資訊看不出來時，stext 回報粗體就當 700
    clean.weight = info?.weight ?? (s.bold ? 700 : 400);
    const sh = shadowOf.get(k);
    if (sh) clean.shadow = sh;
    clean.id = out.length;
    out.push(clean);
    outFonts.push(fonts[k]);
    keysOf.push((s as Span & { keys: string[] }).keys);
    boxesOf.push((s as Span & { boxes: Rect[] }).boxes);
    quadsOf.push((s as Span & { quads: mupdf.Quad[] }).quads);
    originsOf.push((s as Span & { origins: [number, number][] }).origins);
  });
  // 符號字型的字框是依字型設定算的，常比畫出來的符號高很多（12 pt 的根號框高 31 pt，會蓋到上一行的分子）：
  // 改用實際筆畫的範圍，框才對得上、改字時也不會把旁邊的字一起刪掉
  if (out.some(s => s.symbol)) {
    const tight = new Map<string, Rect>();
    const st2 = page.toStructuredText("preserve-whitespace,accurate-bboxes");
    try {
      st2.walk({
        onChar(c, origin, _f, _s, quad) {
          const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
          tight.set(charKey(shownChar(c), origin), [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        },
      });
    } finally { st2.destroy(); }
    out.forEach((s, k) => {
      if (!s.symbol) return;
      const boxes = keysOf[k].map(key => tight.get(key)).filter((b): b is Rect => !!b && b[2] > b[0] && b[3] > b[1]);
      if (boxes.length) s.bbox = [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
    });
  }
  // 依閱讀順序排列（由上而下、同一行由左而右）；改過的字寫在內容串流尾端，不排序會跑到清單最後
  const order = out.map((_, k) => k).sort((a, b) => {
    const A = out[a].bbox, B = out[b].bbox;
    const sameLine = Math.min(A[3], B[3]) - Math.max(A[1], B[1]) > 0.5 * Math.min(A[3] - A[1], B[3] - B[1]);
    return sameLine ? A[0] - B[0] : A[1] - B[1];
  });
  const sorted = order.map((k, id) => ({ ...out[k], id }));
  const result = { spans: sorted, fonts: order.map(k => outFonts[k]), boxes: order.map(k => boxesOf[k]), quads: order.map(k => quadsOf[k]), origins: order.map(k => originsOf[k]) };
  this.spanCache.set(i, result);
  return result;
}
