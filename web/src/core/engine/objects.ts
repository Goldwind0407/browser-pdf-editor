/** 引擎方法：加入新物件（文字方塊、圖片、簽名、畫筆、形狀、遮蓋），列出、移動、刪除 */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import type { FontKind } from "../fontname";
import { overlaps } from "./geom";
import { arrowHead, shapeOps } from "./shapes";
import { COMPLEX_SCRIPT, scriptError, showOp } from "./text";
import { type EditPlan, EngineError, type FontSource, type LogEntry, type NewObject, type RGB, type Rect, type Run } from "./types";

// ---------------- 加入新物件（文字方塊、圖片、簽名、畫筆、螢光筆、白底遮蓋、塗黑） ----------------
// 全部直接寫進頁面內容（不是註解），任何閱讀器看起來都一樣。座標用頁面座標（左上原點、y 向下，與 getSpans 相同）。

/** 文字方塊要用的字型：全部是 Latin-1 → 內建 Helvetica；否則找能寫出全部字的備援字型 */
/**
 * 文件裡用到的字型（給「加文字」選）：依使用的字數排序，最常用的在前面。
 * 只掃前 40 頁（大檔不必全部讀）；符號字型（根號等）不列。sample 是這套字型在文件裡的一小段文字。
 */
export function docFonts(this: PdfEditorEngine): { name: string; label: string; kind?: FontKind; weight?: number; bold: boolean; italic: boolean; sample: string; chars: number; pages: number[] }[] {
  const doc = this.requireDoc();
  const map = new Map<string, { name: string; label: string; kind?: FontKind; weight?: number; bold: boolean; italic: boolean; sample: string; chars: number; pages: number[] }>();
  const n = Math.min(doc.countPages(), 40);
  for (let p = 0; p < n; p++) {
    for (const s of this.loadSpans(p).spans) {
      const t = s.text.trim();
      if (!t || s.symbol) continue;
      let f = map.get(s.baseFont);
      if (!f) {
        const label = (s.realName ?? s.baseFont).replace(/^[A-Z]{6}\+/, "");
        f = { name: s.baseFont, label, kind: s.kind, weight: s.weight, bold: s.bold, italic: s.italic, sample: "", chars: 0, pages: [] };
        map.set(s.baseFont, f);
      }
      f.chars += [...t].length;
      if (!f.pages.includes(p)) f.pages.push(p);
      if ([...f.sample].length < 12) f.sample = [...(f.sample ? `${f.sample} ${t}` : t)].slice(0, 12).join("");
    }
  }
  return [...map.values()].sort((a, b) => b.chars - a.chars);
}

/** 找一段用這套字型的文字（優先 page 這一頁），用它的字型邏輯寫新字 */
export function fontSpan(this: PdfEditorEngine, name: string, page = 0): { page: number; id: number } | null {
  const doc = this.requireDoc();
  const order = [page, ...Array.from({ length: doc.countPages() }, (_, k) => k).filter(k => k !== page)];
  for (const p of order) {
    if (p < 0 || p >= doc.countPages()) continue;
    const s = this.loadSpans(p).spans.find(x => x.baseFont === name && x.text.trim() && !x.symbol);
    if (s) return { page: p, id: s.id };
  }
  return null;
}

export function textBoxRuns(this: PdfEditorEngine, text: string, size: number, bold: boolean, fontName?: string, page = 0): { lines: Run[][]; font: string; plan?: EditPlan } {
  const lines = text.split("\n");
  // 沿用文件裡的字型：原字型（含同家族其他子集）寫得出的字照用，缺的字依原字型風格挑替代字型（同改字）
  const src = fontName ? this.fontSpan(fontName, page) : null;
  if (src) {
    const results = lines.map(l => (l ? this.resolveLine(src.page, src.id, l, size) : { plan: { source: "original" as FontSource, exact: true, missing: [] as string[] }, runs: [] as Run[] }));
    const bad = results.find(r => !r.plan.source);
    if (bad) throw new EngineError("no-font", `需要字型才能寫入這些字：${bad.plan.missing.join("")}`, { font: fontName!, missing: [...new Set(results.flatMap(r => (r.plan.source ? [] : r.plan.missing)))].join("") });
    const worst = results.find(r => !r.plan.exact)?.plan ?? results[0].plan;
    const plan: EditPlan = { ...worst, exact: results.every(r => r.plan.exact), missing: [...new Set(results.filter(r => r.plan.source === "fallback" || (r.plan.source === "registered" && !r.plan.exact)).flatMap(r => r.plan.missing))] };
    return { lines: results.map(r => r.runs), font: fontName!, plan };
  }
  if (/^[\x20-\x7e\xa0-\xff\n]*$/.test(text)) {
    const name = bold ? "Helvetica-Bold" : "Helvetica";
    const font = new mupdf.Font(name);
    let ref: mupdf.PDFObject | null = null;
    const runs = lines.map(l => [{
      makeRef: () => (ref ??= this.safeRef(d => d.addSimpleFont(font, "Latin"))),
      hex: [...l].map(ch => ch.charCodeAt(0).toString(16).padStart(2, "0")).join(""),
      width: [...l].reduce((w, ch) => w + font.advanceGlyph(font.encodeCharacter(ch)) * size, 0),
    }]);
    return { lines: runs, font: name };
  }
  const chars = text.replace(/\s/g, "");
  const fb = this.pickFallback(chars, { weight: bold ? 700 : 400, region: this.hanRegionFor(text, page) });
  if (!fb) {
    const missing = [...new Set([...chars].filter(ch => !this.autoFallbacks.some(f => this.fontCovers(f.font, ch))))];
    throw new EngineError("no-font", `需要備援字型才能寫入這些字：${missing.join("")}`, { font: "", missing: missing.join("") });
  }
  // 同一次加入裡同一套字型只嵌入一次
  let ref: mupdf.PDFObject | null = null;
  return {
    lines: lines.map(l => { const r = this.fullFontRun(fb.font, l, size); return [{ ...r, makeRef: () => (ref ??= r.makeRef()) }]; }),
    font: fb.name,
  };
}

/**
 * 檢查文字方塊需要的字型（給介面先下載備援字型）。font：文件裡的字型名稱。
 * 回傳 exact = 全部用原字型寫得出來；substitute = 缺的字改用的替代字型名稱與缺哪些字。
 */
export function planTextBox(this: PdfEditorEngine, text: string, bold = false, font?: string, page = 0): { font?: string; missing?: string; unsupported?: "script"; exact?: boolean; substitute?: { name: string; missing: string } } {
  if (COMPLEX_SCRIPT.test(text)) return { unsupported: "script" };
  try {
    const r = this.textBoxRuns(text, 12, bold, font, page);
    if (!r.plan) return { font: r.font };
    return { font: r.font, exact: r.plan.exact, ...(r.plan.exact ? {} : { substitute: { name: r.plan.fallbackName ?? "", missing: r.plan.missing.join("") } }) };
  } catch (e) { if (e instanceof EngineError && e.code === "no-font") return { missing: String(e.detail.missing) }; throw e; }
}

/** 文字方塊的寬高（給介面畫外框） */
export function measureTextBox(this: PdfEditorEngine, text: string, size: number, bold = false, lineHeight = 1.25, font?: string, page = 0): { width: number; height: number } {
  const { lines } = this.textBoxRuns(text, size, bold, font, page);
  return { width: Math.max(0, ...lines.map(l => l.reduce((w, r) => w + r.width, 0))), height: size * lineHeight * (lines.length - 1) + size * 1.15 };
}

export function addObject(this: PdfEditorEngine, i: number, obj: NewObject): number {
  const doc = this.requireDoc();
  if (i < 0 || i >= doc.countPages()) throw new EngineError("no-span", "頁碼超出範圍");
  // 會失敗的準備工作（字型、圖片）先做，失敗就不動文件
  let image: mupdf.Image | null = null;
  let textRuns: Run[][] = [];
  if (obj.kind === "text") {
    if (!obj.text.trim()) throw new EngineError("no-span", "沒有文字");
    if (COMPLEX_SCRIPT.test(obj.text)) throw scriptError();
    textRuns = this.textBoxRuns(obj.text, obj.size, !!obj.bold, obj.font, i).lines;
  }
  if (obj.kind === "image") {
    try { image = new mupdf.Image(obj.bytes); } catch { throw new EngineError("bad-image", "無法讀取這張圖片"); }
  }
  let scanRuns: Run[][] = [];
  if (obj.kind === "scan") {
    if (COMPLEX_SCRIPT.test(obj.text)) throw scriptError();
    scanRuns = this.scanRuns(obj);
    try {
      // 補丁＋遮罩合成一張帶 SMask 的圖：只蓋原字的像素
      const m = new mupdf.Image(obj.mask), pix = new mupdf.Image(obj.patch).toPixmap();
      try { image = new mupdf.Image(pix, m); } finally { pix.destroy(); m.destroy(); }
    } catch { throw new EngineError("bad-image", "無法讀取擦字補丁"); }
  }
  doc.beginOperation(obj.kind);
  try {
    const page = doc.loadPage(i) as mupdf.PDFPage;
    // 已經 OCR 過的掃描頁：這一行看不見的文字層（GlyphLessFont）一起拿掉，改成新寫的字（搜尋、複製才會是新的內容）
    if (obj.kind === "scan" && this.loadSpans(i).spans.some(sp => /GlyphLess/i.test(sp.baseFont) && overlaps(sp.bbox, obj.line))) {
      page.createAnnotation("Redact").setRect(obj.line);
      page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    }
    if (obj.kind === "redact") {
      // 真正刪除底下的文字、圖片像素與線條，再畫黑框。
      // 線條：碰到黑框就整條刪掉（不只完全在框內的）。否則穿出框外的線（例如手寫板簽名的筆畫）會整條留在檔案裡，
      // 被蓋住的那段移開黑框就看得到。代價是穿過黑框的表格框線也會整條消失（2026-12-04 使用者選擇安全優先）。
      for (const r of obj.rects) page.createAnnotation("Redact").setRect(r);
      this.protectTextStrokeWidths(page);
      page.applyRedactions(true, mupdf.PDFPage.REDACT_IMAGE_PIXELS, mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_TOUCHED, mupdf.PDFPage.REDACT_TEXT_REMOVE);
    } else {
      const inv = mupdf.Matrix.invert(page.getTransform());
      const f = (v: number) => (+v.toFixed(3)).toString();
      const cm = inv.map(f).join(" ");
      const pageObj = page.getObject();
      let res = pageObj.get("Resources");
      if (res.isNull()) { res = doc.newDictionary(); pageObj.put("Resources", res); }
      const dictOf = (name: string) => { let d = res.get(name); if (d.isNull()) { d = doc.newDictionary(); res.put(name, d); } return d; };
      const put = (cat: string, prefix: string, ref: mupdf.PDFObject) => {
        const d = dictOf(cat);
        let k = 0;
        while (!d.get(`${prefix}${k}`).isNull()) k++;
        d.put(`${prefix}${k}`, ref);
        return `${prefix}${k}`;
      };
      const gs = (opacity: number, multiply: boolean) => {
        const g = doc.newDictionary();
        g.put("Type", doc.newName("ExtGState"));
        g.put("ca", opacity); g.put("CA", opacity);
        if (multiply) g.put("BM", doc.newName("Multiply"));
        return put("ExtGState", "EdGs", doc.addObject(g));
      };
      const col = (c: RGB) => c.map(f).join(" ");
      const alpha = (o?: { opacity?: number; multiply?: boolean }) => o?.opacity !== undefined && o.opacity < 1 ? `/${gs(o.opacity, !!o.multiply)} gs ` : "";
      let ops = "";
      // 外層一次 cm（頁面座標 → PDF 座標），裡面都用頁面座標畫；y 向下，所以文字與圖片要上下翻
      if (obj.kind === "rect") {
        const [x0, y0, x1, y1] = obj.rect;
        ops = `q ${cm} cm ${alpha(obj)}${col(obj.color)} rg ${f(x0)} ${f(y0)} ${f(x1 - x0)} ${f(y1 - y0)} re f Q`;
      } else if (obj.kind === "shape") {
        ops = `q ${cm} cm ${col(obj.color)} RG ${col(obj.color)} rg ${f(obj.width)} w 1 j
${shapeOps(obj, f)} Q`;
      } else if (obj.kind === "ink") {
        const paths = obj.paths.filter(p => p.length).map(p => {
          const pts = p.length === 1 ? [p[0], [p[0][0] + 0.01, p[0][1]] as [number, number]] : p;
          return `${f(pts[0][0])} ${f(pts[0][1])} m ` + pts.slice(1).map(q => `${f(q[0])} ${f(q[1])} l`).join(" ");
        }).join("\n");
        ops = `q ${cm} cm ${alpha(obj)}${col(obj.color)} RG ${f(obj.width)} w 1 J 1 j\n${paths} S Q`;
      } else if (obj.kind === "image") {
        const [x0, y0, x1, y1] = obj.rect;
        const key = put("XObject", "EdImg", this.imageRef(image!));
        ops = `q ${cm} cm ${f(x1 - x0)} 0 0 ${f(-(y1 - y0))} ${f(x0)} ${f(y1)} cm /${key} Do Q`;
      } else if (obj.kind === "scan") {
        const [x0, y0, x1, y1] = obj.rect;
        const key = put("XObject", "EdImg", this.imageRef(image!));
        // 每個字有指定位置（xs）時 TJ 已經排好，不再加字距
        const spacing = (obj.tc && !obj.xs ? `${f(obj.tc)} Tc ` : "") + (obj.tz && obj.tz !== 1 ? `${f(obj.tz * 100)} Tz ` : "");
        const body = scanRuns.map((runs, k) => {
          const y = obj.baseline + obj.lineHeight * k;
          const parts = runs.filter(r => r.hex || r.tj).map(r => {
            const fk = put("Font", "EdTx", r.makeRef());
            // 段落自己的起點（每個字有指定位置時，一段一段寫）；已經用原圖字形畫好的字寫成看不見的文字
            const at = r.x !== undefined ? `1 0 0 -1 ${f(r.x)} ${f(y)} Tm ` : "";
            return at + (r.hidden
              ? `3 Tr /${fk} ${f(obj.size)} Tf ${showOp(r)} 0 Tr`
              : r.bolden
                ? `${col(obj.color)} RG ${f(obj.size * r.bolden)} w 2 Tr /${fk} ${f(obj.size)} Tf ${showOp(r)} 0 Tr`
                : `/${fk} ${f(obj.size)} Tf ${showOp(r)}`);
          });
          return parts.length ? `1 0 0 -1 ${f(obj.x)} ${f(y)} Tm ${parts.join(" ")}` : "";
        }).filter(Boolean).join("\n");
        ops = `q ${cm} cm ${f(x1 - x0)} 0 0 ${f(-(y1 - y0))} ${f(x0)} ${f(y1)} cm /${key} Do Q` +
          (body ? `\nq ${cm} cm ${col(obj.color)} rg BT ${spacing}\n${body}\nET Q` : "");
      } else if (obj.kind === "text") {
        const lh = obj.size * (obj.lineHeight ?? 1.25);
        // 每一行可能有好幾段（文件字型寫得出的字＋缺字改用的替代字型），各段自己的字型與字級比例
        const body = textRuns.map((runs, k) => {
          const parts = runs.filter(r => r.hex || r.tj).map(r => {
            const key = put("Font", "EdTx", r.makeRef());
            const sz = obj.size * (r.scale ?? 1);
            return r.bolden
              ? `${col(obj.color)} RG ${f(sz * r.bolden)} w 2 Tr /${key} ${f(sz)} Tf ${showOp(r)} 0 Tr`
              : `/${key} ${f(sz)} Tf ${showOp(r)}`;
          });
          return parts.length ? `1 0 0 -1 ${f(obj.x)} ${f(obj.y + obj.size * 0.88 + lh * k)} Tm ${parts.join(" ")}` : "";
        }).filter(Boolean).join("\n");
        ops = `q ${cm} cm ${col(obj.color)} rg BT\n${body}\nET Q`;
      }
      const old = pageObj.get("Contents");
      const arr = doc.newArray();
      arr.push(doc.addStream("q\n", {}));
      if (old.isArray()) old.forEach(v => arr.push(v)); else if (!old.isNull()) arr.push(old);
      arr.push(doc.addStream(`\nQ\n${ops}\n`, {}));
      pageObj.put("Contents", arr);
    }
    this.fixToUnicode();
    doc.endOperation();
  } catch (err) {
    doc.abandonOperation();
    // 失敗時清掉這次記下的字型，否則之後每一次操作都會重複出錯
    this.dirtyFonts.clear();
    this.invalidate();
    throw err;
  } finally { image?.destroy(); }
  this.invalidate();
  this.dirty = true;
  return this.recordObject(i, obj);
}

// ---------------- 加入的物件：列出、移動／縮放、刪除 ----------------
/** 這一頁加入的物件（目前的位置），給介面畫可選取的框 */
export function listObjects(this: PdfEditorEngine, page: number): { oid: number; kind: NewObject["kind"]; rect: Rect; multiply?: boolean }[] {
  const changed = this.effectiveObjects(this.pos);
  const out: { oid: number; kind: NewObject["kind"]; rect: Rect; multiply?: boolean }[] = [];
  for (const [k, e] of this.log.slice(0, this.pos).entries()) {
    if (e.kind !== "add" || this.mapPage(e.page, k + 1, this.pos) !== page) continue;
    const o = changed.has(e.oid) ? changed.get(e.oid)! : e.obj;
    if (!o || o.kind === "scan") continue; // 掃描頁改的字不能拖動（拖走會露出底下的原字），從那一行重新編輯
    const rect = this.objectRect(o, page);
    if (rect) out.push({ oid: e.oid, kind: o.kind, rect, multiply: "multiply" in o ? !!o.multiply : undefined });
  }
  return out;
}

export function objectRect(this: PdfEditorEngine, o: NewObject, page = 0): Rect | null {
  if (o.kind === "image" || o.kind === "rect" || o.kind === "scan") return [...o.rect] as Rect;
  if (o.kind === "redact") {
    if (!o.rects.length) return null;
    return [Math.min(...o.rects.map(r => r[0])), Math.min(...o.rects.map(r => r[1])), Math.max(...o.rects.map(r => r[2])), Math.max(...o.rects.map(r => r[3]))];
  }
  if (o.kind === "shape") {
    const w = o.width / 2 + (o.shape === "arrow" ? arrowHead(o.width) * 0.5 : 0);
    return [Math.min(o.a[0], o.b[0]) - w, Math.min(o.a[1], o.b[1]) - w, Math.max(o.a[0], o.b[0]) + w, Math.max(o.a[1], o.b[1]) + w];
  }
  if (o.kind === "ink") {
    const pts = o.paths.flat();
    if (!pts.length) return null;
    const w = o.width / 2;
    return [Math.min(...pts.map(p => p[0])) - w, Math.min(...pts.map(p => p[1])) - w, Math.max(...pts.map(p => p[0])) + w, Math.max(...pts.map(p => p[1])) + w];
  }
  let size = { width: o.text.length * o.size * 0.6, height: o.size * 1.2 };
  try { size = this.measureTextBox(o.text, o.size, !!o.bold, o.lineHeight ?? 1.25, o.font, page); } catch { /* 字型還沒載入：估計 */ }
  return [o.x, o.y, o.x + size.width, o.y + size.height];
}

/** 把物件移到／縮放成新的範圍（畫面座標，同 listObjects） */
export function reshape(this: PdfEditorEngine, o: NewObject, from: Rect, to: Rect): NewObject {
  const sx = (to[2] - to[0]) / Math.max(0.01, from[2] - from[0]), sy = (to[3] - to[1]) / Math.max(0.01, from[3] - from[1]);
  const map = (p: [number, number]): [number, number] => [to[0] + (p[0] - from[0]) * sx, to[1] + (p[1] - from[1]) * sy];
  if (o.kind === "scan") return o;
  if (o.kind === "image" || o.kind === "rect") return { ...o, rect: to };
  if (o.kind === "redact") return { ...o, rects: o.rects.map(r => [...map([r[0], r[1]]), ...map([r[2], r[3]])] as Rect) };
  if (o.kind === "ink") return { ...o, paths: o.paths.map(p => p.map(map)) };
  if (o.kind === "shape") return { ...o, a: map(o.a), b: map(o.b) };
  // 文字：縮放＝字級等比例改變
  return { ...o, x: to[0], y: to[1], size: Math.max(4, Math.min(200, o.size * sy)) };
}

export function currentObject(this: PdfEditorEngine, oid: number): { entry: Extract<LogEntry, { kind: "add" }>; obj: NewObject } {
  const entry = this.log.slice(0, this.pos).find((e): e is Extract<LogEntry, { kind: "add" }> => e.kind === "add" && e.oid === oid);
  const changed = this.effectiveObjects(this.pos);
  const obj = entry ? (changed.has(oid) ? changed.get(oid) : entry.obj) : null;
  if (!entry || !obj) throw new EngineError("no-span", "找不到這個物件");
  return { entry, obj };
}

/** 移動／縮放：重開原始檔、照修改清單重放（物件用新的位置），所以「上一步」也能還原 */
export function moveObject(this: PdfEditorEngine, oid: number, rect: Rect) {
  const { entry, obj } = this.currentObject(oid);
  const from = this.objectRect(obj, entry.page)!;
  this.pushChange(entry.page, oid, this.reshape(obj, from, rect));
}

export function deleteObject(this: PdfEditorEngine, oid: number) {
  const { entry } = this.currentObject(oid);
  this.pushChange(entry.page, oid, null);
}

export function pushChange(this: PdfEditorEngine, page: number, oid: number, obj: NewObject | null) {
  this.log = this.log.slice(0, this.pos);
  this.log.push({ kind: "change", page, oid, obj: obj && structuredClone(obj) });
  this.rebuild(this.log.length);
  this.dirty = true;
}
