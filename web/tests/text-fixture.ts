// 測試用的 PDF：自己產生（一頁文字、一套字型、ToUnicode 包含空白），以及讀渲染結果的小工具
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import { PdfEditorEngine } from "../src/core/engine";
import { fixFontToUnicode } from "../src/core/tounicode";

const FONTS = path.join(__dirname, "../public/fonts");
/** turn：往逆時針轉幾度 */
export type Item = { text: string; x: number; y: number; size?: number; turn?: number };

/** 把字型的空白（或 chars 指定的字）改成 em 寬（例如 DejaVu Sans 的空白是 0.318 em，網站的字型大多是 0.25 上下）：直接改 hmtx 表 */
export function withSpace(file: string, em: number, chars = " "): Uint8Array {
  const bytes = new Uint8Array(fs.readFileSync(path.join(FONTS, file)));
  const font = new mupdf.Font("F", bytes.slice());
  const v = new DataView(bytes.buffer);
  const table = (tag: string) => {
    for (let k = 0; k < v.getUint16(4); k++) if (String.fromCharCode(...bytes.subarray(12 + 16 * k, 16 + 16 * k)) === tag) return v.getUint32(12 + 16 * k + 8);
    throw new Error(`沒有 ${tag} 表`);
  };
  for (const ch of chars) v.setUint16(table("hmtx") + 4 * font.encodeCharacter(ch.codePointAt(0)!), Math.round(em * v.getUint16(table("head") + 18)));
  return bytes;
}

/**
 * 一頁文字，一套字型。ToUnicode 自己寫、包含空白（一般文書軟體輸出的 PDF 空白也在子集裡，
 * 這樣行尾的空白才寫得回去；MuPDF 產生的 ToUnicode 沒有空白）
 */
export function pdf(file: string | Uint8Array, items: Item[]): Uint8Array {
  const doc = new mupdf.PDFDocument();
  const fo = new mupdf.Font("F", typeof file === "string" ? new Uint8Array(fs.readFileSync(path.join(FONTS, file))) : file);
  const ref = doc.addFont(fo);
  fixFontToUnicode(doc, ref);
  const code = (ch: string) => fo.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0");
  const used = [...new Set(items.flatMap(l => [...l.text]))];
  const u16 = (ch: string) => [...Buffer.from(ch, "utf16le")].reduce((s, b, k, a) => (k % 2 ? s : s + a[k + 1].toString(16).padStart(2, "0") + b.toString(16).padStart(2, "0")), "");
  const chunks: string[] = [];
  for (let k = 0; k < used.length; k += 100) {
    const part = used.slice(k, k + 100);
    chunks.push(`${part.length} beginbfchar\n${part.map(ch => `<${code(ch)}> <${u16(ch)}>`).join("\n")}\nendbfchar`);
  }
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n${chunks.join("\n")}\nendcmap CMapName currentdict /CMap defineresource pop end end`;
  ref.resolve().put("ToUnicode", doc.addStream(cmap, {}));
  const fonts = doc.newDictionary(); fonts.put("F1", ref);
  const hex = (s: string) => [...s].map(code).join("");
  const place = (l: Item) => {
    if (!l.turn) return `${l.x} ${l.y} Td`;
    const a = l.turn * Math.PI / 180, c = Math.cos(a).toFixed(5), s = Math.sin(a);
    return `${c} ${s.toFixed(5)} ${(-s).toFixed(5)} ${c} ${l.x} ${l.y} Tm`;
  };
  const ops = items.map(l => `BT /F1 ${l.size ?? 12} Tf ${place(l)} <${hex(l.text)}> Tj ET`).join("\n");
  const res = doc.newDictionary(); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, 612, 792], 0, res, ops));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}
export const open = (bytes: Uint8Array) => { const e = new PdfEditorEngine(); e.open(bytes); return e; };
export const at = (r: { width: number; data: Uint8Array | Uint8ClampedArray }, x: number, y: number, s = 2) => {
  const k = (Math.round(y * s) * r.width + Math.round(x * s)) * 3;
  return [r.data[k], r.data[k + 1], r.data[k + 2]];
};
