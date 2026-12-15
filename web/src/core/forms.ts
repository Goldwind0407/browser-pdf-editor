/**
 * 表單：列出 PDF 的可填欄位（文字、勾選框、單選、下拉／清單），填入值後存檔，可選擇「平面化」。
 * 與介面無關，可在 Worker 或 Node 測試中執行。
 */
import * as mupdf from "mupdf";
import { OpsError, openPdf } from "./ops";
import { fixFontToUnicode } from "./tounicode";
import { dateFormatOf } from "./date-format";
import { needsFormFont } from "./form-text";
export { needsFormFont };

export type FieldType = "text" | "checkbox" | "radio" | "choice" | "signature" | "button";

export interface FormField {
  /** 頁碼:該頁第幾個欄位 */
  id: string;
  page: number;
  name: string;
  /** 欄位說明（TU）；沒有時同 name */
  label: string;
  type: FieldType;
  value: string;
  /** 勾選框、單選按鈕：這個按鈕是否已選 */
  checked?: boolean;
  /** 單選按鈕：這一個選項的名稱（外觀的「開」狀態，例如 Good）；同一組的按鈕名稱都一樣，要靠它區分 */
  choice?: string;
  options?: string[];
  /** 清單（listbox，不是下拉選單）：畫面上直接列出選項；multi＝可以複選，values＝目前選了哪些 */
  list?: boolean;
  multi?: boolean;
  values?: string[];
  multiline?: boolean;
  /** 日期欄的格式（例如 yyyy-mm-dd）：從格式化腳本或欄位說明看出來的 */
  date?: string;
  /** 下拉選單可自行輸入、清單可多選時不在這裡處理 */
  readOnly: boolean;
  maxLen?: number;
  /** 畫面座標（左上原點、pt），相對於頁面左上角 */
  rect: [number, number, number, number];
}

function typeOf(w: mupdf.PDFWidget): FieldType {
  const t = w.getFieldType();
  if (t === "text") return "text";
  if (t === "checkbox") return "checkbox";
  if (t === "radiobutton") return "radio";
  if (t === "combobox" || t === "listbox") return "choice";
  if (t === "signature") return "signature";
  return "button";
}
const isOn = (w: mupdf.PDFWidget) => {
  const as = w.getObject().get("AS");
  return !as.isNull() && as.asName() !== "Off";
};

/**
 * 可複選的清單：V 寫成陣列、I 寫成選項的索引（MuPDF 的 setChoiceValue 只能選一個）。
 * 要在產生外觀（update）之後才寫：V 是陣列時 MuPDF 不產生外觀，閱讀器就只能自己重畫（常常是亂碼）。
 */
function setMultiChoice(doc: mupdf.PDFDocument, w: mupdf.PDFWidget, picked: string[]) {
  if (picked.length <= 1) return;
  const obj = w.getObject();
  const field = obj.get("T").isNull() && !obj.get("Parent").isNull() ? obj.get("Parent") : obj;
  const opts = w.getOptions();
  const v = doc.newArray(), idx = doc.newArray();
  for (const s of picked) { v.push(doc.newString(s)); const k = opts.indexOf(s); if (k >= 0) idx.push(k); }
  field.put("V", v);
  field.put("I", idx);
}

/** 按鈕右邊同一行的字（最多到下一個大空隙為止，最長 40 字）；沒有就回傳空字串 */
function textRightOf(page: mupdf.PDFPage, b: mupdf.Rect): string {
  const chars: { c: string; x0: number; x1: number; size: number }[] = [];
  const st = page.toStructuredText("preserve-whitespace");
  try {
    st.walk({
      onChar(c, _o, _f, size, q) {
        const x0 = Math.min(q[0], q[4]), x1 = Math.max(q[2], q[6]), y0 = Math.min(q[1], q[3]), y1 = Math.max(q[5], q[7]);
        const overlap = Math.min(y1, b[3]) - Math.max(y0, b[1]);
        if (x0 >= b[2] - 1 && overlap > 0.5 * Math.min(y1 - y0, b[3] - b[1])) chars.push({ c, x0, x1, size });
      },
    });
  } finally { st.destroy(); }
  chars.sort((p, q) => p.x0 - q.x0);
  if (!chars.length || chars[0].x0 - b[2] > Math.max(24, chars[0].size * 2)) return "";
  let s = chars[0].c;
  for (let k = 1; k < chars.length && s.length < 40; k++) {
    if (chars[k].x0 - chars[k - 1].x1 > chars[k].size * 1.2) break;
    s += chars[k].c;
  }
  return s.trim();
}

export function listFields(bytes: Uint8Array): FormField[] {
  const doc = openPdf(bytes);
  try {
    const out: FormField[] = [];
    for (let p = 0; p < doc.countPages(); p++) {
      const page = doc.loadPage(p) as mupdf.PDFPage;
      const pb = page.getBounds();
      page.getWidgets().forEach((w, k) => {
        const type = typeOf(w);
        const b = w.getBounds();
        const name = w.getName() || `field ${out.length + 1}`;
        const label = (w.getLabel() || name).trim();
        const f: FormField = {
          id: `${p}:${k}`, page: p, name, label, type, value: w.getValue() ?? "",
          readOnly: w.isReadOnly(), rect: [b[0] - pb[0], b[1] - pb[1], b[2] - pb[0], b[3] - pb[1]],
        };
        if (type === "text") {
          f.multiline = w.isMultiline(); const ml = w.getMaxLen(); if (ml > 0) f.maxLen = ml;
          // 格式腳本可能寫在上層欄位（欄位元件是 Kids 裡的一個）：往上找
          const js = w.getObject().getInheritable("AA").get("F").get("JS");
          let script = "";
          if (js.isString()) script = js.asString();
          else if (js.isStream()) { const buf = js.readStream(); try { script = buf.asString(); } finally { buf.destroy(); } }
          const date = dateFormatOf(script, label);
          if (date) f.date = date;
        }
        if (type === "checkbox" || type === "radio") f.checked = isOn(w);
        if (type === "radio") {
          // 選項名稱：優先用按鈕右邊頁面上的字（例如「滿意」），其次是外觀的「開」狀態名稱
          const near = textRightOf(page, b);
          const n = w.getObject().get("AP").get("N");
          const keys: string[] = [];
          if (n.isDictionary()) n.forEach((_v, k) => { if (String(k) !== "Off") keys.push(String(k)); });
          if (near) f.choice = near;
          else if (keys[0]) f.choice = keys[0];
        }
        if (type === "choice") {
          f.options = w.getOptions();
          if (w.getFieldType() === "listbox") {
            f.list = true;
            const o = w.getObject();
            if ((o.getInheritable("Ff").asNumber?.() ?? 0) & 2097152) {
              f.multi = true;
              const v = o.getInheritable("V");
              f.values = v.isArray() ? Array.from({ length: v.length }, (_, k) => v.get(k).asString()) : v.isString() ? [v.asString()] : [];
            }
          }
        }
        out.push(f);
      });
    }
    // 同一組單選按鈕的選項名稱都一樣（產生器把每個按鈕的狀態都叫 None）：改成「第幾個 / 共幾個」
    const groups = new Map<string, FormField[]>();
    for (const f of out) if (f.type === "radio") groups.set(`${f.page}|${f.name}`, [...(groups.get(`${f.page}|${f.name}`) ?? []), f]);
    for (const g of groups.values()) {
      if (g.length > 1 && new Set(g.map(f => f.choice)).size < g.length) g.forEach((f, k) => { f.choice = `${k + 1} / ${g.length}`; });
    }
    return out;
  } finally { doc.destroy(); }
}

export interface FillOptions {
  /** 欄位 id → 文字（文字、選單）或 true/false（勾選框、單選按鈕） */
  values: Record<string, string | boolean | string[]>;
  /** 平面化：把填好的內容變成頁面的一部分，表單不能再修改 */
  flatten?: boolean;
  /**
   * 中日韓等非拉丁文字用的字型檔（依序挑第一個寫得出整段文字的）。
   * MuPDF 產生欄位外觀時，這些字用的是沒有嵌入的 Mincho（Adobe-Japan1），很多閱讀器顯示空白；
   * 給了字型就換成嵌入（只留用到的字）的字型。
   */
  fonts?: Uint8Array[];
}


const hasAppearance = (w: mupdf.PDFWidget) => {
  const ap = w.getObject().get("AP");
  return ap.isDictionary() && !ap.get("N").isNull();
};

/**
 * 清單（listbox）的外觀：MuPDF 只列出全部選項，看不出選了哪些。
 * 在選到的那幾列後面加上淡藍底（和 Acrobat 的選取顏色一樣），印出來也看得出選了什麼。
 */
/**
 * 清單（listbox）要畫得出來：MuPDF 產生清單外觀時，
 * - 表單的預設資源（AcroForm /DR）裡找不到 DA 指定的字型（pymupdf 等產生的表單常常沒有 DR），或
 * - 字級是「自動」（DA 寫 0 Tf）
 * 畫出來的清單就是空的：選了什麼都看不到，任何閱讀器開都一樣。
 * - 選項清單（Opt）寫在上層欄位、不在欄位元件上（MuPDF 只看元件自己的 Opt）
 * 缺字型時補上 Helvetica；自動字級改成依欄位高度讓全部選項排得下的字級（6–12 pt），寫在這個欄位元件自己的 DA 上；
 * Opt 暫時複製到元件上（記在 borrowed，畫好外觀後拿掉）
 */
function fixListAppearance(doc: mupdf.PDFDocument, w: mupdf.PDFWidget, borrowed: mupdf.PDFObject[]) {
  if (w.getFieldType() !== "listbox") return;
  const obj = w.getObject();
  if (obj.get("Opt").isNull() && obj.getInheritable("Opt").isArray()) { obj.put("Opt", obj.getInheritable("Opt")); borrowed.push(obj); }
  const da = obj.getInheritable("DA");
  if (!da.isString()) return;
  const src = da.asString();
  const m = /\/([^\s/]+)\s+([\d.]+)\s+Tf/.exec(src);
  if (!m) return;
  const acro = doc.getTrailer().get("Root").get("AcroForm");
  if (acro.isDictionary()) {
    let dr = acro.get("DR");
    if (!dr.isDictionary()) { dr = doc.newDictionary(); acro.put("DR", dr); }
    let fonts = dr.get("Font");
    if (!fonts.isDictionary()) { fonts = doc.newDictionary(); dr.put("Font", fonts); }
    if (fonts.get(m[1]).isNull()) {
      const helv = doc.newDictionary();
      helv.put("Type", doc.newName("Font")); helv.put("Subtype", doc.newName("Type1"));
      helv.put("BaseFont", doc.newName("Helvetica")); helv.put("Encoding", doc.newName("WinAnsiEncoding"));
      fonts.put(m[1], doc.addObject(helv));
    }
  }
  if (Number(m[2]) > 0) return;
  const r = w.getRect();
  const rows = Math.max(1, w.getOptions().length);
  const size = Math.max(6, Math.min(12, (r[3] - r[1] - 4) / rows / 1.16));
  obj.put("DA", doc.newString(src.replace(m[0], `/${m[1]} ${size.toFixed(1)} Tf`)));
}

function highlightListRows(w: mupdf.PDFWidget, picked: number[]) {
  const ap = w.getObject().get("AP").get("N");
  if (ap.isNull() || !ap.isStream() || !picked.some(i => i >= 0)) return;
  const b = ap.readStream();
  let src: string;
  try { src = b.asString(); } finally { b.destroy(); }
  // MuPDF 的寫法：BT … x top Td，每一列 0 -行高 Td
  const m = /BT[\s\S]*?([\d.]+)\s+([\d.]+)\s+Td\s+0\s+-([\d.]+)\s+Td/.exec(src);
  const fs = /\/[^\s/]+\s+([\d.]+)\s+Tf/.exec(src);
  if (!m || !fs) return;
  const top = Number(m[2]), lh = Number(m[3]), size = Number(fs[1]);
  const bbox = ap.get("BBox");
  const width = bbox.isArray() ? bbox.get(2).asNumber() - bbox.get(0).asNumber() : 0;
  const ti = w.getObject().get("TI").isNumber() ? w.getObject().get("TI").asNumber() : 0;
  if (!(width > 0 && lh > 0)) return;
  const rects = picked.filter(i => i >= ti).map(i => {
    const base = top - lh * (i - ti + 1);
    return `1 ${(base - size * 0.25).toFixed(2)} ${(width - 2).toFixed(2)} ${lh.toFixed(2)} re`;
  });
  if (!rects.length) return;
  const at = src.indexOf("BT");
  ap.writeStream(src.slice(0, at) + `q 0.6 0.757 0.855 rg ${rects.join(" ")} f Q\n` + src.slice(at));
}

/** 字型沒有嵌入（沒有 FontFile*） */
function notEmbedded(font: mupdf.PDFObject): boolean {
  const f = font.resolve();
  const desc = (f.get("Subtype").asName() === "Type0" ? f.get("DescendantFonts").get(0) : f).get("FontDescriptor");
  if (desc.isNull()) return true;
  return desc.get("FontFile").isNull() && desc.get("FontFile2").isNull() && desc.get("FontFile3").isNull();
}

/**
 * 把欄位外觀裡沒嵌入的 UTF-16 CID 字型（MuPDF 的 Mincho）換成嵌入的字型：
 * 外觀內容裡用到它的字串，從 UTF-16 改成新字型的字形編號（Identity-H）。
 */
function embedAppearanceFont(doc: mupdf.PDFDocument, w: mupdf.PDFWidget, fonts: mupdf.Font[], refs: Map<mupdf.Font, mupdf.PDFObject>): boolean {
  const ap = w.getObject().get("AP").get("N");
  if (ap.isNull() || !ap.isStream()) return false;
  const dict = ap.get("Resources").get("Font");
  if (dict.isNull()) return false;
  const bad = new Set<string>();
  dict.forEach((v, k) => {
    const f = v.resolve();
    if (/UTF16-H|UCS2-H/.test(f.get("Encoding").isName() ? f.get("Encoding").asName() : "") && notEmbedded(f)) bad.add(String(k));
  });
  if (!bad.size) return false;
  const src = ap.readStream().asString();
  let cur = "";
  const used = new Map<string, mupdf.Font>();
  let failed = false;
  const out = src.replace(/\/([^\s/<>\[\]()]+)\s+[\d.]+\s+Tf|<([0-9a-fA-F\s]*)>/g, (m, name: string | undefined, hex: string | undefined) => {
    if (name !== undefined) { cur = name; return m; }
    if (!bad.has(cur) || hex === undefined) return m;
    const h = hex.replace(/\s/g, "");
    const units: number[] = [];
    for (let i = 0; i + 4 <= h.length; i += 4) units.push(parseInt(h.slice(i, i + 4), 16));
    const text = String.fromCharCode(...units);
    const font = fonts.find(f => [...text].every(ch => f.encodeCharacter(ch.codePointAt(0)!) > 0));
    if (!font) { failed = true; return m; }
    const prev = used.get(cur);
    if (prev && prev !== font) { failed = true; return m; }
    used.set(cur, font);
    return "<" + [...text].map(ch => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("") + ">";
  });
  // 同一個字型名稱下的字要整個換掉；有寫不出來的字就保留原樣（至少能用的閱讀器照常顯示）
  if (failed || !used.size) return false;
  for (const [name, font] of used) {
    let ref = refs.get(font);
    // 「行」等字不要記成相容表意字（U+FA08），複製、搜尋才是一般的字
    if (!ref) { ref = doc.addFont(font); fixFontToUnicode(doc, ref); refs.set(font, ref); }
    dict.put(name, ref);
  }
  ap.writeStream(out);
  return true;
}


export function fill(bytes: Uint8Array, opt: FillOptions): Uint8Array {
  const doc = openPdf(bytes);
  try {
    let found = 0, embedded = false, missing = 0;
    const fonts = (opt.fonts ?? []).map((b, i) => new mupdf.Font(`FormFont${i}`, b));
    const refs = new Map<mupdf.Font, mupdf.PDFObject>();
    const borrowed: mupdf.PDFObject[] = [];
    for (let p = 0; p < doc.countPages(); p++) {
      const page = doc.loadPage(p) as mupdf.PDFPage;
      const widgets = page.getWidgets();
      widgets.forEach((w, k) => {
        const v = opt.values[`${p}:${k}`];
        if (v === undefined) return;
        found++;
        if (w.isReadOnly()) return;
        const type = typeOf(w);
        if (type === "text") w.setTextValue(String(v));
        else if (type === "choice" && Array.isArray(v)) { fixListAppearance(doc, w, borrowed); w.setChoiceValue(v[0] ?? ""); }
        else if (type === "choice") { fixListAppearance(doc, w, borrowed); w.setChoiceValue(String(v)); }
        else if (type === "checkbox") { if (Boolean(v) !== isOn(w)) w.toggle(); }
        else if (type === "radio") { if (v === true && !isOn(w)) w.toggle(); }
        else return;
        w.update();
        const shown = Array.isArray(v) ? v.join(" ") : String(v);
        // 清單的外觀列出全部選項：選項裡有中日韓字也要換成嵌入的字型
        const drawn = type === "choice" && w.getFieldType() === "listbox" ? [shown, ...w.getOptions()].join(" ") : shown;
        if (fonts.length && (type === "text" || type === "choice") && needsFormFont(drawn) && embedAppearanceFont(doc, w, fonts, refs)) embedded = true;
        if (type === "choice" && Array.isArray(v)) setMultiChoice(doc, w, v);
        if (type === "choice" && w.getFieldType() === "listbox") highlightListRows(w, (Array.isArray(v) ? v : [String(v)]).map(s => w.getOptions().indexOf(s)));
      });
      // 沒填、原本就沒有外觀的欄位（表單靠 NeedAppearances 要閱讀器自己畫）：有內容的話補畫外觀
      for (const w of widgets) {
        const type = typeOf(w);
        if ((type !== "text" && type !== "choice") || hasAppearance(w)) continue;
        const val = w.getValue();
        if (!val) continue;
        try {
          if (type === "text") w.setTextValue(val); else { fixListAppearance(doc, w, borrowed); w.setChoiceValue(val); }
          w.update();
          if (fonts.length && needsFormFont(val) && embedAppearanceFont(doc, w, fonts, refs)) embedded = true;
        } catch { /* 畫不出來就留給閱讀器 */ }
        if (!hasAppearance(w)) missing++;
      }
    }
    for (const o of borrowed) o.delete("Opt");
    // 每個有內容的欄位都有我們畫好的外觀了：拿掉 NeedAppearances。
    // 留著的話，閱讀器（Poppler、部分手機閱讀器）會用表單預設的 Helvetica 重畫，中日韓字變成問號、清單變亂碼
    const acro = doc.getTrailer().get("Root").get("AcroForm");
    if (!missing && acro.isDictionary() && !acro.get("NeedAppearances").isNull()) acro.delete("NeedAppearances");
    if (!found && Object.keys(opt.values).length) throw new OpsError("bad-input", "找不到這些欄位", { field: "fields" });
    // 只平面化表單欄位，其他註解保留
    if (opt.flatten) doc.bake(false, true);
    // 只留用到的字（整套中日韓字型有好幾 MB）
    if (embedded) try { doc.subsetFonts(); } catch { /* 子集化失敗就保留完整字型 */ }
    const buf = doc.saveToBuffer("garbage=4,compress=yes");
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}
