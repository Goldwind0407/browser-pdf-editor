/**
 * Tesseract（tesseract.js）辨識結果 → 一行一行的文字（辨識圖上的像素座標）。
 * 編輯器的掃描改字和 OCR 工具的文字層共用。
 */

/** 中日韓文字與全形標點 */
export const CJK_CH = "\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f";

/**
 * 整理辨識出的一行：中日韓字之間的空白拿掉（Tesseract 會在每個「詞」後面加空白），
 * 夾在中日韓字旁的半形標點換成全形。
 */
export function tidyOcrText(s: string): string {
  const cjk = new RegExp(`[${CJK_CH}]`);
  const FULL: Record<string, string> = { ":": "：", ";": "；", ",": "，", "!": "！", "?": "？", "(": "（", ")": "）" };
  let out = s.replace(new RegExp(`([${CJK_CH}])\\s+(?=[${CJK_CH}])`, "g"), "$1");
  out = out.replace(/\s*([:;,!?()])\s*/g, (m, p: string, at: number, str: string) => {
    const before = str.slice(0, at).trimEnd().slice(-1), after = str.slice(at + m.length).trimStart().charAt(0);
    return cjk.test(before) || cjk.test(after) ? FULL[p] : m;
  });
  return out;
}

export interface OcrBox { x0: number; y0: number; x1: number; y1: number }
export interface OcrWord { text: string; bbox: OcrBox }
export interface OcrLine { text: string; confidence: number; bbox: OcrBox; words?: OcrWord[] }
export interface OcrBlocks { blocks: { paragraphs: { lines: OcrLine[] }[] }[] | null }

/**
 * 每一行：box 是 [x0, y0, x1, y1]（像素，原點在左上）。
 * 同一行裡字與字之間空很大（表格的格子、雙欄排版）就拆開，各自是一行。
 */
export function tessLines(data: OcrBlocks): { text: string; box: [number, number, number, number] }[] {
  const out: { text: string; box: [number, number, number, number] }[] = [];
  const push = (words: OcrWord[]) => {
    const text = tidyOcrText(words.map(w => w.text).join(" ").trim());
    if (!text) return;
    out.push({ text, box: [Math.min(...words.map(w => w.bbox.x0)), Math.min(...words.map(w => w.bbox.y0)),
      Math.max(...words.map(w => w.bbox.x1)), Math.max(...words.map(w => w.bbox.y1))] });
  };
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    if (!l.text.trim() || l.confidence < 25) continue;
    const words = (l.words ?? []).filter(w => w.text.trim());
    if (!words.length) { push([{ text: l.text, bbox: l.bbox }]); continue; }
    const gap = (l.bbox.y1 - l.bbox.y0) * 1.5;
    let seg: OcrWord[] = [words[0]];
    for (const w of words.slice(1)) {
      if (w.bbox.x0 - seg[seg.length - 1].bbox.x1 > gap) { push(seg); seg = []; }
      seg.push(w);
    }
    push(seg);
  }
  return out;
}
