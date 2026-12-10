/**
 * 表單：列出 PDF 的可填欄位（文字、勾選框、單選、下拉／清單），填入值後存檔，可選擇「平面化」。
 * 與介面無關，可在 Worker 或 Node 測試中執行。
 */
import * as mupdf from "mupdf";
import { OpsError, openPdf } from "./ops";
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
  options?: string[];
  multiline?: boolean;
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
        if (type === "text") { f.multiline = w.isMultiline(); const ml = w.getMaxLen(); if (ml > 0) f.maxLen = ml; }
        if (type === "checkbox" || type === "radio") f.checked = isOn(w);
        if (type === "choice") f.options = w.getOptions();
        out.push(f);
      });
    }
    return out;
  } finally { doc.destroy(); }
}

export interface FillOptions {
  /** 欄位 id → 文字（文字、選單）或 true/false（勾選框、單選按鈕） */
  values: Record<string, string | boolean>;
  /** 平面化：把填好的內容變成頁面的一部分，表單不能再修改 */
  flatten?: boolean;
  /**
   * 中日韓等非拉丁文字用的字型檔（依序挑第一個寫得出整段文字的）。
   * MuPDF 產生欄位外觀時，這些字用的是沒有嵌入的 Mincho（Adobe-Japan1），很多閱讀器顯示空白；
   * 給了字型就換成嵌入（只留用到的字）的字型。
   */
  fonts?: Uint8Array[];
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
    if (!ref) { ref = doc.addFont(font); refs.set(font, ref); }
    dict.put(name, ref);
  }
  ap.writeStream(out);
  return true;
}


export function fill(bytes: Uint8Array, opt: FillOptions): Uint8Array {
  const doc = openPdf(bytes);
  try {
    let found = 0, embedded = false;
    const fonts = (opt.fonts ?? []).map((b, i) => new mupdf.Font(`FormFont${i}`, b));
    const refs = new Map<mupdf.Font, mupdf.PDFObject>();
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
        else if (type === "choice") w.setChoiceValue(String(v));
        else if (type === "checkbox") { if (Boolean(v) !== isOn(w)) w.toggle(); }
        else if (type === "radio") { if (v === true && !isOn(w)) w.toggle(); }
        else return;
        w.update();
        if (fonts.length && (type === "text" || type === "choice") && needsFormFont(String(v)) && embedAppearanceFont(doc, w, fonts, refs)) embedded = true;
      });
    }
    if (!found && Object.keys(opt.values).length) throw new OpsError("bad-input", "找不到這些欄位", { field: "fields" });
    // 只平面化表單欄位，其他註解保留
    if (opt.flatten) doc.bake(false, true);
    // 只留用到的字（整套中日韓字型有好幾 MB）
    if (embedded) try { doc.subsetFonts(); } catch { /* 子集化失敗就保留完整字型 */ }
    const buf = doc.saveToBuffer("garbage=4,compress=yes");
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}
