/**
 * 處理工具：壓縮、浮水印、頁碼、加密、解除密碼。與介面無關，可在 Worker 或 Node 測試中執行。
 */
import { wmCenters, type WmPlacement } from "./wm-layout";
import * as mupdf from "mupdf";
import { addImage } from "./pdf-image";
import { OpsError, finish, openPdf, rotationOf } from "./ops";
import { fixFontToUnicode } from "./tounicode";

// ---------- 壓縮 ----------
export type CompressLevel = "low" | "medium" | "high";
/** 每個等級：圖片長邊上限（像素）與 JPEG 品質 */
const LEVELS: Record<CompressLevel, { maxSide: number; quality: number }> = {
  low: { maxSide: 2400, quality: 82 },
  medium: { maxSide: 1600, quality: 70 },
  high: { maxSide: 1100, quality: 55 },
};

export interface CompressResult { bytes: Uint8Array; before: number; after: number; images: number; /** 字型只留用到的字 */ fonts: boolean }

/**
 * 壓縮：把大圖縮小並重新存成 JPEG（只在變小時才換），內嵌字型只留用到的字，再清掉沒用到的物件、壓縮所有資料流。
 * 跳過：黑白（1 bit）掃描圖、遮罩、透明度遮罩（SMask）本身、很小的圖。
 */
export function compress(bytes: Uint8Array, level: CompressLevel, onProgress?: (p: number) => void): CompressResult {
  const doc = openPdf(bytes);
  const { maxSide, quality } = LEVELS[level];
  let images = 0;
  try {
    const n = doc.countObjects();
    // 先找出被當成透明度遮罩用的圖，不能改成 JPEG 的有損格式以外的東西，也不必處理
    const masks = new Set<number>();
    for (let i = 1; i < n; i++) {
      const obj = doc.newIndirect(i);
      if (!obj.isStream()) continue;
      const sm = obj.get("SMask");
      if (sm.isIndirect()) masks.add(sm.asIndirect());
      const m = obj.get("Mask");
      if (m.isIndirect()) masks.add(m.asIndirect());
    }
    let reported = 0;
    for (let i = 1; i < n; i++) {
      // 進度：依處理到第幾個物件（圖片多半平均分布在檔案裡），每 1% 回報一次
      if (onProgress && i / n - reported >= 0.01) { reported = i / n; onProgress(reported); }
      if (masks.has(i)) continue;
      const obj = doc.newIndirect(i);
      if (!obj.isStream()) continue;
      // 不要用 obj.resolve()：對圖片串流呼叫 resolve() 之後再用 garbage=3 以上存檔，MuPDF 會丟掉這張圖的資料
      // （沒被換掉的掃描圖整頁變白）。get／put 直接對參照用就好，MuPDF 會自己找到物件。
      const dict = obj;
      if (dict.get("Subtype").asName?.() !== "Image") continue;
      if (dict.get("ImageMask").asBoolean?.() || dict.get("BitsPerComponent").asNumber() === 1) continue;
      const w = dict.get("Width").asNumber(), h = dict.get("Height").asNumber();
      if (w * h < 128 * 128) continue;
      // 原本的大小：讀字典的 Length 就好（readRawStream 會把整段資料複製一份，要等 JS 垃圾回收才釋放，上千張圖會累積好幾百 MB）
      let rawLen = dict.get("Length").asNumber?.() ?? 0;
      if (!(rawLen > 0)) { const raw = obj.readRawStream(); try { rawLen = raw.getLength(); } finally { raw.destroy(); } }
      let image: mupdf.Image | undefined, small: mupdf.Pixmap | undefined;
      try {
        image = doc.loadImage(obj);
        // 轉成 RGB 或灰階、不含透明（透明度由 SMask 另外處理）。不必先整張解開來看：色彩空間就知道是不是灰階
        // （以前先 toPixmap() 一次，大圖多佔一份完整像素）
        const cs0 = image.getColorSpace();
        const gray = !!cs0 && cs0.isGray();
        const cs = gray ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB;
        const scale = Math.min(1, maxSide / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
        small = new mupdf.Pixmap(cs, [0, 0, tw, th], false);
        small.clear(255);
        const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, small);
        dev.fillImage(image, [tw, 0, 0, th, 0, 0], 1);
        dev.close(); dev.destroy();
        const jpg = small.asJPEG(quality);
        if (jpg.length >= rawLen * 0.9) continue; // 沒有明顯變小就保留原圖
        obj.writeRawStream(jpg);
        for (const k of ["DecodeParms", "Decode", "Interpolate", "SMaskInData", "Intent"]) dict.delete(k);
        dict.put("Filter", doc.newName("DCTDecode"));
        dict.put("Width", tw);
        dict.put("Height", th);
        dict.put("BitsPerComponent", 8);
        dict.put("ColorSpace", doc.newName(gray ? "DeviceGray" : "DeviceRGB"));
        images++;
      } catch { /* 解不開的圖就不動 */ }
      finally {
        small?.destroy(); image?.destroy();
        // MuPDF 會把解開的圖留在快取裡（大檔上千張圖會一路累積到好幾百 MB），每張處理完就清掉
        mupdf.emptyStore();
      }
    }
    // 字型：很多 PDF 內嵌整套字型（一套中文字型就好幾 MB），只留用到的字（頁面與註解外觀用到的都會保留）。
    // 有可填寫的表單欄位時不做：之後在欄位裡打新字會需要原本沒用到的字。
    let fonts = false;
    const acro = doc.getTrailer().get("Root").get("AcroForm");
    const fields = acro.isNull() ? null : acro.get("Fields");
    if (!(fields && fields.isArray() && fields.length > 0)) {
      try { doc.subsetFonts(); fonts = true; } catch { /* 子集化失敗就保留原字型 */ }
    }
    const buf = doc.saveToBuffer("garbage=4,compress=yes,compress-fonts=yes,compress-images=yes,clean=yes");
    let out: Uint8Array;
    try { out = buf.asUint8Array().slice(); } finally { buf.destroy(); }
    // 怎麼壓都沒有比較小 → 回傳原檔
    if (out.length >= bytes.length) out = bytes.slice();
    return { bytes: out, before: bytes.length, after: out.length, images, fonts };
  } finally { doc.destroy(); }
}

// ---------- 疊加內容（浮水印、頁碼）共用 ----------
/**
 * 頁面「看起來」的座標系：原點在畫面左下，寬高是旋轉後看到的大小。
 * 回傳把這個座標系轉到 PDF 頁面座標的矩陣，以及寬高。
 */
export function viewFrame(page: mupdf.PDFPage) {
  const o = page.getObject();
  let box = o.getInheritable("CropBox");
  if (box.isNull()) box = o.getInheritable("MediaBox");
  const r = [0, 1, 2, 3].map(k => box.get(k).asNumber());
  const [x0, y0, x1, y1] = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  const rot = rotationOf(page);
  const pw = x1 - x0, ph = y1 - y0;
  const m: Record<number, number[]> = {
    0: [1, 0, 0, 1, x0, y0], 90: [0, 1, -1, 0, x1, y0], 180: [-1, 0, 0, -1, x1, y1], 270: [0, -1, 1, 0, x0, y1],
  };
  const swap = rot === 90 || rot === 270;
  return { matrix: m[rot] ?? m[0], width: swap ? ph : pw, height: swap ? pw : ph };
}

const num = (v: number) => +v.toFixed(4);

/** 在頁面最上層加一段內容；原本的內容包在 q…Q 裡，避免它沒還原的座標影響我們 */
export function overlay(doc: mupdf.PDFDocument, page: mupdf.PDFPage, content: string, resources: Record<string, Record<string, mupdf.PDFObject>>) {
  const po = page.getObject();
  let res = po.getInheritable("Resources");
  if (res.isNull()) res = doc.newDictionary();
  else res = res.resolve();
  // 頁面可能從父節點繼承資源；複製一份放到頁面上再加
  const own = doc.newDictionary();
  res.forEach((v: mupdf.PDFObject, k: string | number) => own.put(String(k), v));
  for (const [cat, entries] of Object.entries(resources)) {
    let d = own.get(cat);
    const copy = doc.newDictionary();
    if (!d.isNull()) d.resolve().forEach((v: mupdf.PDFObject, k: string | number) => copy.put(String(k), v));
    for (const [name, ref] of Object.entries(entries)) copy.put(name, ref);
    own.put(cat, copy);
  }
  po.put("Resources", own);
  const before = doc.addStream("q\n", doc.newDictionary());
  const after = doc.addStream(`\nQ\n${content}\n`, doc.newDictionary());
  const arr = doc.newArray();
  arr.push(before);
  const c = po.get("Contents");
  if (c.isArray()) for (let i = 0; i < c.length; i++) arr.push(c.get(i));
  else if (!c.isNull()) arr.push(c);
  arr.push(after);
  po.put("Contents", arr);
}

/** 不重複的資源名稱 */
const uniq = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 8)}`;

function opacityState(doc: mupdf.PDFDocument, opacity: number) {
  const gs = doc.newDictionary();
  gs.put("Type", doc.newName("ExtGState"));
  gs.put("ca", num(opacity));
  gs.put("CA", num(opacity));
  return doc.addObject(gs);
}

function pageList(count: number, pages?: number[]) {
  return (pages ?? Array.from({ length: count }, (_, i) => i)).filter(i => i >= 0 && i < count);
}

// ---------- 浮水印 ----------
export interface WatermarkOptions extends WmPlacement {
  /** 浮水印圖片（PNG/JPEG；文字浮水印由瀏覽器先畫成透明 PNG） */
  image: Uint8Array;
  /** 圖片在頁面上的寬度（pt）；0 表示依 widthRatio */
  width?: number;
  /** 寬度佔頁面寬度的比例（0–1），width 沒給時用 */
  widthRatio?: number;
  opacity: number;
  /** 逆時針角度 */
  angle: number;
  pages?: number[];
}

/**
 * 把圖片逆時針轉 deg 度（透明背景），回傳新圖片和它的外框大小（以原圖寬為 1）。
 * 用 MuPDF 畫（有反鋸齒），解析度和原圖一樣。
 */
function rotated(img: mupdf.Image, deg: number): { image: mupdf.Image; w: number; h: number } {
  const W = img.getWidth(), H = img.getHeight();
  const a = (deg * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const PW = Math.ceil(W * c + H * s), PH = Math.ceil(W * s + H * c);
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, PW, PH], true);
  try {
    pix.clear(); // 不給值：連透明度一起清成 0（給值會變成不透明）
    // 單位方塊 → 原圖大小 → 中心移到原點 → 旋轉（y 向下，所以逆時針是負角度）→ 移到新圖中心
    let m = mupdf.Matrix.scale(W, H);
    m = mupdf.Matrix.concat(m, mupdf.Matrix.translate(-W / 2, -H / 2));
    m = mupdf.Matrix.concat(m, mupdf.Matrix.rotate(-deg));
    m = mupdf.Matrix.concat(m, mupdf.Matrix.translate(PW / 2, PH / 2));
    const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
    try { dev.fillImage(img, m, 1); dev.close(); } finally { dev.destroy(); }
    return { image: new mupdf.Image(pix), w: PW / W, h: PH / W };
  } finally { pix.destroy(); }
}

export function watermark(bytes: Uint8Array, opt: WatermarkOptions): Uint8Array {
  const doc = openPdf(bytes);
  try {
    let img: mupdf.Image;
    try { img = new mupdf.Image(opt.image); } catch { throw new OpsError("not-image", "浮水印圖片無法讀取", { name: "" }); }
    const ar = img.getHeight() / img.getWidth();
    const a = (opt.angle * Math.PI) / 180;
    let cos = Math.cos(a), sin = Math.sin(a);
    // 斜的浮水印：先把圖片轉好角度再放進 PDF（正放、只縮放）。
    // Poppler 等閱讀器畫旋轉的透明圖片時取樣很粗，字會變成鋸齒、筆畫斷斷續續
    let box = [1, ar];
    if (Math.abs(Math.sin(2 * a)) > 1e-6) {
      const rot = rotated(img, opt.angle);
      img.destroy(); img = rot.image;
      box = [rot.w, rot.h];
      cos = 1; sin = 0;
    }
    const ref = addImage(doc, img);
    img.destroy();
    const gs = opacityState(doc, opt.opacity);
    for (const i of pageList(doc.countPages(), opt.pages)) {
      const page = doc.loadPage(i) as mupdf.PDFPage;
      const f = viewFrame(page);
      const w = opt.width || f.width * (opt.widthRatio ?? 0.5);
      const h = w * ar;
      const imName = uniq("Wm"), gsName = uniq("Gs");
      const bw = w * box[0], bh = w * box[1];
      const stamp = (cx: number, cy: number) =>
        // 以 (cx,cy) 為中心旋轉：平移 → 旋轉 → 把圖片中心移到原點
        `q ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(cx)} ${num(cy)} cm ${num(bw)} 0 0 ${num(bh)} ${num(-bw / 2)} ${num(-bh / 2)} cm /${imName} Do Q`;
      // 位置的計算和預覽共用（wm-layout.ts，y 向下），這裡換成 PDF 的 y 向上
      const parts = wmCenters(f.width, f.height, w, h, opt.angle, opt).map(([x, y]) => stamp(x, f.height - y));
      const content = `q ${f.matrix.map(num).join(" ")} cm /${gsName} gs\n${parts.join("\n")}\nQ`;
      overlay(doc, page, content, { XObject: { [imName]: ref }, ExtGState: { [gsName]: gs } });
    }
  } catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}

// ---------- 頁碼 ----------
export interface PageNumberOptions {
  /** {n} 目前頁碼、{total} 總頁數。拉丁字元用內建 Helvetica；其他字（「第 1 頁」）要給 font */
  format: string;
  /** 格式裡有 Latin-1 以外的字時用的字型檔（例如思源黑體）：只嵌入用到的字 */
  font?: Uint8Array;
  position: "bottom-center" | "bottom-left" | "bottom-right" | "top-center" | "top-left" | "top-right";
  size: number;
  /** 邊距（pt） */
  margin: number;
  /** 第一個編號 */
  start: number;
  /** 要加頁碼的頁（從 0 開始）；沒給就是全部 */
  pages?: number[];
  color?: [number, number, number];
}

/** 字串轉 PDF 字串（只接受 Latin-1） */
function pdfString(s: string) {
  return "(" + s.replace(/[\\()]/g, m => "\\" + m).replace(/[^\x20-\x7e]/g, ch => {
    const c = ch.charCodeAt(0);
    return c < 256 ? "\\" + c.toString(8).padStart(3, "0") : "?";
  }) + ")";
}

export function addPageNumbers(bytes: Uint8Array, opt: PageNumberOptions): Uint8Array {
  if (!/\{n\}/.test(opt.format)) throw new OpsError("bad-input", "格式裡要有 {n}", { field: "format" });
  const doc = openPdf(bytes);
  try {
    const list = pageList(doc.countPages(), opt.pages);
    const total = opt.start + list.length - 1;
    const texts = list.map((_i, k) => opt.format.replace(/\{n\}/g, String(opt.start + k)).replace(/\{total\}/g, String(total)));
    // 「第 1 頁」這種：Helvetica 寫不出來，改用給的字型（Identity-H，字串是字形編號）
    const wide = !!opt.font && texts.some(tx => /[^\x00-\xff]/.test(tx));
    const font = wide ? new mupdf.Font("PageNumber", opt.font!) : new mupdf.Font("Helvetica");
    const fref = wide ? subsetFontRef(doc, font, texts.join("")) : doc.addSimpleFont(font, "Latin");
    const gid = (ch: string) => Math.max(0, font.encodeCharacter(ch.codePointAt(0)!));
    const widthOf = (s: string) => [...s].reduce((sum, ch) => sum + font.advanceGlyph(gid(ch)), 0) * opt.size;
    const show = (s: string) => wide ? "<" + [...s].map(ch => gid(ch).toString(16).padStart(4, "0")).join("") + ">" : pdfString(s);
    const [r, g, b] = opt.color ?? [0, 0, 0];
    list.forEach((i, k) => {
      const page = doc.loadPage(i) as mupdf.PDFPage;
      const f = viewFrame(page);
      const text = texts[k];
      const tw = widthOf(text);
      const [v, hpos] = opt.position.split("-");
      const x = hpos === "left" ? opt.margin : hpos === "right" ? f.width - opt.margin - tw : (f.width - tw) / 2;
      const y = v === "top" ? f.height - opt.margin - opt.size * 0.75 : opt.margin;
      const name = uniq("Pn");
      const content = `q ${f.matrix.map(num).join(" ")} cm BT /${name} ${num(opt.size)} Tf ${num(r)} ${num(g)} ${num(b)} rg ${num(x)} ${num(y)} Td ${show(text)} Tj ET Q`;
      overlay(doc, page, content, { Font: { [name]: fref } });
    });
    font.destroy();
  } catch (e) { doc.destroy(); throw e; }
  return finish(doc);
}

/**
 * 只含用到的字的字型，放進 doc：在另一份暫時的文件裡加字型、寫一次這些字、做子集，再整個搬過來
 * （直接 subsetFonts 整份文件會連原本的字型也重做，表單欄位用的完整字型可能少字）。字形編號不變。
 */
function subsetFontRef(doc: mupdf.PDFDocument, font: mupdf.Font, chars: string): mupdf.PDFObject {
  const tmp = new mupdf.PDFDocument();
  try {
    const ref = tmp.addFont(font);
    const hex = [...new Set(chars)].map(ch => Math.max(0, font.encodeCharacter(ch.codePointAt(0)!)).toString(16).padStart(4, "0")).join("");
    const res = tmp.newDictionary(); const fonts = tmp.newDictionary(); fonts.put("F", ref); res.put("Font", fonts);
    tmp.insertPage(-1, tmp.addPage([0, 0, 100, 100], 0, res, `BT /F 10 Tf 0 0 Td <${hex}> Tj ET`));
    tmp.subsetFonts();
    // 「行」等字不要記成相容表意字（U+FA08），複製、搜尋才是一般的字
    fixFontToUnicode(tmp, ref);
    return doc.graftObject(ref);
  } finally { tmp.destroy(); }
}

// ---------- 加密、解除密碼 ----------
export interface ProtectOptions {
  /** 開啟密碼 */
  userPassword: string;
  /** 限制（不給就全部允許）；有限制時會自動產生隨機的擁有者密碼 */
  allowPrint?: boolean;
  allowCopy?: boolean;
  allowEdit?: boolean;
}

/** 存檔選項是用逗號分隔的，密碼裡不能有逗號；也不接受控制字元 */
function checkPassword(pw: string) {
  if (!pw) throw new OpsError("bad-input", "請輸入密碼", { field: "password" });
  if (/[,\x00-\x1f]/.test(pw)) throw new OpsError("bad-input", "密碼不能包含逗號或控制字元", { field: "password-chars" });
}

export function protect(bytes: Uint8Array, opt: ProtectOptions): Uint8Array {
  checkPassword(opt.userPassword);
  const doc = openPdf(bytes);
  try {
    // PDF 權限位元（PDF 規範表 22）：3 列印、4 修改、5 複製、6 註解、9 填表、10 擷取（無障礙）、11 組合頁面、12 高品質列印
    const bit = (n: number) => 1 << (n - 1);
    let perms = 0xfffff0c0 | 0; // 保留位元必須為 1
    if (opt.allowPrint !== false) perms |= bit(3) | bit(12);
    if (opt.allowEdit !== false) perms |= bit(4) | bit(6) | bit(9) | bit(11);
    if (opt.allowCopy !== false) perms |= bit(5);
    perms |= bit(10); // 無障礙擷取一律允許
    const restricted = opt.allowPrint === false || opt.allowCopy === false || opt.allowEdit === false;
    const owner = restricted ? Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(36).padStart(2, "0")).join("") : opt.userPassword;
    const buf = doc.saveToBuffer(`garbage=4,compress=yes,encrypt=aes-256,user-password=${opt.userPassword},owner-password=${owner},permissions=${perms}`);
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}

/** 檔案有沒有加密、要不要密碼才能開 */
export function encryption(bytes: Uint8Array, name = ""): { encrypted: boolean; needsPassword: boolean } {
  let d: mupdf.Document;
  try { d = mupdf.Document.openDocument(bytes, "application/pdf"); } catch { throw new OpsError("not-pdf", "這不是有效的 PDF 檔", { name }); }
  const pdf = d.asPDF();
  if (!pdf) { d.destroy(); throw new OpsError("not-pdf", "這不是 PDF 檔", { name }); }
  try {
    const needsPassword = pdf.needsPassword();
    const encrypted = needsPassword || !pdf.getTrailer().get("Encrypt").isNull();
    return { encrypted, needsPassword };
  } finally { pdf.destroy(); }
}

/** 解除密碼：需要開啟密碼（只有權限限制、沒有開啟密碼的檔案不用輸入） */
export function unlock(bytes: Uint8Array, password: string): Uint8Array {
  const d = mupdf.Document.openDocument(bytes, "application/pdf");
  const pdf = d.asPDF();
  if (!pdf) { d.destroy(); throw new OpsError("not-pdf", "這不是 PDF 檔"); }
  try {
    if (pdf.needsPassword()) {
      if (!password || !pdf.authenticatePassword(password)) throw new OpsError("bad-password", "密碼不正確");
    } else if (pdf.getTrailer().get("Encrypt").isNull()) {
      throw new OpsError("not-encrypted", "這份 PDF 沒有加密");
    }
    const buf = pdf.saveToBuffer("garbage=4,compress=yes,encrypt=none");
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { pdf.destroy(); }
}
