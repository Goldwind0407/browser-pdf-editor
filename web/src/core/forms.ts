/**
 * 表單：列出 PDF 的可填欄位（文字、勾選框、單選、下拉／清單），填入值後存檔，可選擇「平面化」。
 * 與介面無關，可在 Worker 或 Node 測試中執行。
 */
import * as mupdf from "mupdf";
import { OpsError, openPdf } from "./ops";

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
}

export function fill(bytes: Uint8Array, opt: FillOptions): Uint8Array {
  const doc = openPdf(bytes);
  try {
    let found = 0;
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
      });
    }
    if (!found && Object.keys(opt.values).length) throw new OpsError("bad-input", "找不到這些欄位", { field: "fields" });
    // 只平面化表單欄位，其他註解保留
    if (opt.flatten) doc.bake(false, true);
    const buf = doc.saveToBuffer("garbage=4,compress=yes");
    try { return buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }
}
