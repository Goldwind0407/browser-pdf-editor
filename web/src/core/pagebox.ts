/**
 * 頁面框工具：裁切（CropBox）、偵測白邊、調整頁面尺寸（A4、Letter…）。
 * 與介面無關，可在 Worker 或 Node 測試中執行。所有「邊距」都以頁面在螢幕上看起來的方向計算。
 */
import * as mupdf from "mupdf";
import { OpsError, finish, openPdf, rotationOf } from "./ops";
import { viewFrame } from "./process";

/** 上、右、下、左（pt，以畫面看到的方向） */
export interface Margins { top: number; right: number; bottom: number; left: number }

const num = (v: number) => +v.toFixed(4);
const pageList = (count: number, pages?: number[]) => (pages ?? Array.from({ length: count }, (_, i) => i)).filter(i => i >= 0 && i < count);

/** 把畫面座標的矩形轉成頁面座標（處理 /Rotate） */
function viewRectToPage(m: number[], r: [number, number, number, number]): [number, number, number, number] {
  const pts = [[r[0], r[1]], [r[2], r[3]], [r[0], r[3]], [r[2], r[1]]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * 偵測一頁的白邊：用低解析度畫出頁面，找出非白色內容的範圍。
 * 回傳四邊的空白（pt）；整頁空白時回傳 null。
 */
export function detectMargins(doc: mupdf.PDFDocument, pageIndex: number): Margins | null {
  const page = doc.loadPage(pageIndex) as mupdf.PDFPage;
  const b = page.getBounds();
  const W = b[2] - b[0], H = b[3] - b[1];
  const scale = Math.min(1, 600 / Math.max(W, H)); // 長邊最多 600 像素，夠準也夠快
  const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
  try {
    const w = pix.getWidth(), h = pix.getHeight(), n = pix.getNumberOfComponents() + (pix.getAlpha() ? 1 : 0);
    const data = pix.getPixels();
    const stride = pix.getStride();
    // 紙張顏色：取頁面最外圈像素的中位數。掃描檔的紙常常偏米白或淡灰（例如 235/236/228），
    // 比純白暗一點也要算白；顏色太深（整頁有底色）就照純白算，不把底色當紙
    const ring: number[][] = [];
    const edge = Math.max(1, Math.round(Math.min(w, h) * 0.01));
    for (let y = 0; y < h; y++) {
      if (y >= edge && y < h - edge) continue;
      for (let x = 0; x < w; x++) { const i = y * stride + x * n; ring.push([data[i], data[i + 1], data[i + 2]]); }
    }
    for (let y = edge; y < h - edge; y++) for (const x of [0, w - 1]) { const i = y * stride + x * n; ring.push([data[i], data[i + 1], data[i + 2]]); }
    const med = (k: number) => { const v = ring.map(p => p[k]).sort((a, b) => a - b); return v[v.length >> 1] ?? 255; };
    let paper = [med(0), med(1), med(2)];
    if (Math.min(...paper) < 200) paper = [255, 255, 255];
    const scanned = Math.min(...paper) < 250;
    // 純白紙：任一色比紙暗 18 以上就是內容（等於原本的「三色都大於 238 才算白」）。
    // 掃描檔：看亮度（暗 18 以上），或任一色暗 40 以上（彩色印章）；紙張略帶米色、轉正後補的四角顏色不同都不算內容。
    // 比紙還亮的（例如頁面邊緣反鋸齒的白線）一律算空白
    const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
    const paperL = lum(paper[0], paper[1], paper[2]);
    const rows = new Uint32Array(h), cols = new Uint32Array(w);
    for (let y = 0; y < h; y++) {
      const row = y * stride;
      for (let x = 0; x < w; x++) {
        const i = row + x * n;
        const dr = paper[0] - data[i], dg = paper[1] - data[i + 1], db = paper[2] - data[i + 2];
        if (scanned ? paperL - lum(data[i], data[i + 1], data[i + 2]) < 18 && dr < 40 && dg < 40 && db < 40 : dr < 18 && dg < 18 && db < 18) continue;
        rows[y]++; cols[x]++;
      }
    }
    // 掃描檔：零星的雜點不算內容（一列／一欄至少 3 個像素；單獨的小點通常只佔 1–2 個）
    const min = scanned ? 3 : 1;
    const first = (a: Uint32Array) => a.findIndex(v => v >= min);
    const last = (a: Uint32Array) => { for (let k = a.length - 1; k >= 0; k--) if (a[k] >= min) return k; return -1; };
    const x0 = first(cols), x1 = last(cols), y0 = first(rows), y1 = last(rows);
    if (x1 < 0 || y1 < 0) return null;
    const px = 1 / scale;
    return {
      left: Math.max(0, x0 * px - px), top: Math.max(0, y0 * px - px),
      right: Math.max(0, W - (x1 + 1) * px - px), bottom: Math.max(0, H - (y1 + 1) * px - px),
    };
  } finally { pix.destroy(); }
}

export interface CropOptions {
  /** margins：所有頁面裁掉相同的邊距；auto：每頁自動裁掉白邊（再留 padding） */
  mode: "margins" | "auto";
  margins?: Margins;
  /** auto 模式在內容外保留的空白（pt） */
  padding?: number;
  pages?: number[];
}

/** 裁切：設定每頁的 CropBox（看得到的範圍）。原內容不刪除，其他程式仍可還原 */
export function crop(bytes: Uint8Array, opt: CropOptions): Uint8Array {
  const doc = openPdf(bytes);
  try {
    let changed = 0;
    for (const i of pageList(doc.countPages(), opt.pages)) {
      const page = doc.loadPage(i) as mupdf.PDFPage;
      const f = viewFrame(page);
      let m: Margins | null;
      if (opt.mode === "auto") {
        m = detectMargins(doc, i);
        if (!m) continue; // 空白頁不裁
        const p = opt.padding ?? 0;
        m = { top: Math.max(0, m.top - p), right: Math.max(0, m.right - p), bottom: Math.max(0, m.bottom - p), left: Math.max(0, m.left - p) };
      } else {
        m = opt.margins ?? { top: 0, right: 0, bottom: 0, left: 0 };
      }
      const { top, right, bottom, left } = m;
      if ([top, right, bottom, left].some(v => !Number.isFinite(v) || v < 0)) throw new OpsError("bad-input", "邊距不正確", { field: "margins" });
      const w = f.width - left - right, h = f.height - top - bottom;
      // 至少留 1/2 英吋，避免裁成看不見的頁面
      if (w < 36 || h < 36) throw new OpsError("bad-input", "裁切後頁面太小", { field: "crop-too-small", page: i + 1 });
      if (!top && !right && !bottom && !left) continue;
      const r = viewRectToPage(f.matrix, [left, bottom, f.width - right, f.height - top]);
      const o = page.getObject();
      const arr = doc.newArray();
      for (const v of r) arr.push(num(v));
      o.put("CropBox", arr);
      // 修剪框、出血框若比新的可視範圍大，印刷軟體可能用錯；一併拿掉
      for (const k of ["TrimBox", "BleedBox", "ArtBox"]) o.delete(k);
      changed++;
    }
    if (!changed && opt.mode === "auto") throw new OpsError("bad-input", "沒有可以裁掉的白邊", { field: "nothing-to-crop" });
  } catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}

export interface ResizeOptions {
  /** 目標紙張（pt，直式寬高） */
  width: number;
  height: number;
  /** auto：跟著每頁原本的方向（橫的頁面就用橫式） */
  orientation: "auto" | "portrait" | "landscape";
  /** fit：內容等比例縮放放進新頁面；none：不縮放、置中（超出的部分會被切掉） */
  scale: "fit" | "none";
  pages?: number[];
}

export const PAPER: Record<string, [number, number]> = {
  A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], B5: [498.9, 708.66],
  Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224],
};

const transformRect = (m: number[], r: number[]) => viewRectToPage(m, r as [number, number, number, number]);

/**
 * 調整頁面尺寸：每頁換成新的紙張大小，原內容（含註解、連結）等比例縮放並置中。
 * 保留頁面的 /Rotate，在頁面自己的座標裡縮放（旋轉 90° 的頁面，新紙張寬高也跟著對調），
 * 註解外觀因此不必重新產生。
 */
export function resize(bytes: Uint8Array, opt: ResizeOptions): Uint8Array {
  if (!(opt.width >= 72 && opt.height >= 72 && opt.width <= 14400 && opt.height <= 14400))
    throw new OpsError("bad-input", "紙張尺寸不正確", { field: "size" });
  const doc = openPdf(bytes);
  try {
    for (const i of pageList(doc.countPages(), opt.pages)) {
      const page = doc.loadPage(i) as mupdf.PDFPage;
      const f = viewFrame(page);
      const landscape = opt.orientation === "landscape" || (opt.orientation === "auto" && f.width > f.height);
      const [pw, ph] = [Math.min(opt.width, opt.height), Math.max(opt.width, opt.height)];
      // 畫面上看到的新紙張大小
      const [VW, VH] = landscape ? [ph, pw] : [pw, ph];
      const s = opt.scale === "fit" ? Math.min(VW / f.width, VH / f.height) : 1;
      const o = page.getObject();
      // 原本看得到的範圍（頁面座標），新頁面裡只畫這一塊
      let box = o.getInheritable("CropBox");
      if (box.isNull()) box = o.getInheritable("MediaBox");
      const b = [0, 1, 2, 3].map(k => box.get(k).asNumber());
      const [bx0, by0, bx1, by1] = [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])];
      // 頁面座標裡的新紙張大小（旋轉 90°/270° 時寬高對調）
      const swap = rotationOf(page) % 180 !== 0;
      const [TW, TH] = swap ? [VH, VW] : [VW, VH];
      const dx = (TW - (bx1 - bx0) * s) / 2, dy = (TH - (by1 - by0) * s) / 2;
      // 平移到原點 → 縮放 → 置中
      const M = [s, 0, 0, s, dx - bx0 * s, dy - by0 * s];
      // 資源可能繼承自父節點：複製到頁面上
      const res = o.getInheritable("Resources");
      if (!res.isNull()) o.put("Resources", res);
      const rot = o.getInheritable("Rotate");
      if (!rot.isNull()) o.put("Rotate", rot);
      const before = doc.addStream(`q ${M.map(num).join(" ")} cm ${num(bx0)} ${num(by0)} ${num(bx1 - bx0)} ${num(by1 - by0)} re W n\n`, doc.newDictionary());
      const after = doc.addStream("\nQ\n", doc.newDictionary());
      const arr = doc.newArray();
      arr.push(before);
      const c = o.get("Contents");
      if (c.isArray()) for (let k = 0; k < c.length; k++) arr.push(c.get(k));
      else if (!c.isNull()) arr.push(c);
      arr.push(after);
      o.put("Contents", arr);
      const mb = doc.newArray();
      for (const v of [0, 0, num(TW), num(TH)]) mb.push(v);
      o.put("MediaBox", mb);
      for (const k of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) o.delete(k);
      // 註解與連結跟著移動、縮放
      const annots = o.get("Annots");
      if (annots.isArray()) {
        for (let k = 0; k < annots.length; k++) {
          const a = annots.get(k).resolve();
          const r = a.get("Rect");
          if (r.isArray() && r.length === 4) {
            const nr = transformRect(M, [0, 1, 2, 3].map(j => r.get(j).asNumber()));
            const na = doc.newArray(); for (const v of nr) na.push(num(v));
            a.put("Rect", na);
          }
          const q = a.get("QuadPoints");
          if (q.isArray()) {
            const nq = doc.newArray();
            for (let j = 0; j + 1 < q.length; j += 2) {
              const x = q.get(j).asNumber(), y = q.get(j + 1).asNumber();
              nq.push(num(M[0] * x + M[2] * y + M[4])); nq.push(num(M[1] * x + M[3] * y + M[5]));
            }
            a.put("QuadPoints", nq);
          }
        }
      }
    }
  } catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}
