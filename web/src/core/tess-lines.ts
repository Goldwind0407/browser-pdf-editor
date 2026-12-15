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

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

/** 辨識用的圖（灰階，一個像素一個位元組，0 = 黑）：用來量字與字之間真正的空白 */
export interface OcrImage { width: number; height: number; gray: Uint8Array }

/**
 * 一行裡的詞接起來。Tesseract（快速、精準模型都一樣）常把韓文一個詞拆開：
 * 「오 늘 은 날 씨 가 좋습니다」「서 울 특 별시」「시 작 합니다」。
 *
 * 有辨識用的圖時量圖上真正的空白：Tesseract 的框不準（單一音節的框常往右延伸蓋住後面的字，
 * 左緣也常往右偏幾個像素），所以從後一個片段的左緣往左找最近的一段空白、量它的寬度：
 * 用 Noto Sans 字型做的掃描檔實測，同一個詞裡最寬約字高的 0.29（「용입」），詞與詞之間至少 0.33。
 * 只處理至少一邊是單一音節（或數字）的接縫：兩邊都是多音節時 Tesseract 分的詞幾乎都對
 * （「광학 문자」的字距只有 0.30，量間距反而會接錯）。
 *
 * 沒有圖時（編輯器）：相鄰兩個都是單一音節、而且框靠得很近（間距小於字高的四分之一）才接起來。
 */
function joinWords(words: OcrWord[], img?: OcrImage): string {
  const hs = words.map(w => w.bbox.y1 - w.bbox.y0).filter(v => v > 0).sort((a, b) => a - b);
  const h = hs[Math.floor(hs.length / 2)] ?? 0;
  const syllable = (w: OcrWord) => [...w.text].length === 1 && HANGUL.test(w.text);
  const gapAt = img && hs.length ? inkGap(words, img, hs[Math.floor((hs.length - 1) / 4)]) : null;
  let out = words[0]?.text ?? "";
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1], b = words[i];
    const last = [...a.text].pop() ?? "", first = [...b.text][0] ?? "";
    const seam = (HANGUL.test(last) && (HANGUL.test(first) || /\d/.test(first)) || /\d/.test(last) && HANGUL.test(first)) &&
      ([...a.text].length === 1 || [...b.text].length === 1);
    const join = gapAt ? seam && gapAt(b) < 0.31 : syllable(a) && syllable(b) && h > 0 && b.bbox.x0 - a.bbox.x1 < h * 0.25;
    out += join ? b.text : " " + b.text;
  }
  return out;
}

/**
 * 量某個片段左邊那段空白有多寬（字高的倍數）。字高取這一行詞框高度的下四分位數
 * （有些框會連上下的筆畫一起框進去、特別高），上下範圍以各詞中心的中位數為準。
 */
function inkGap(words: OcrWord[], img: OcrImage, h: number): (w: OcrWord) => number {
  const ys = words.map(w => (w.bbox.y0 + w.bbox.y1) / 2).sort((a, b) => a - b);
  const yc = ys[Math.floor(ys.length / 2)];
  const y0 = Math.max(0, Math.round(yc - h / 2)), y1 = Math.min(img.height, Math.round(yc + h / 2));
  const blank = (x: number) => {
    if (x < 0 || x >= img.width) return false;
    for (let y = y0; y < y1; y++) if (img.gray[y * img.width + x] < 128) return false;
    return true;
  };
  return w => {
    if (!(h > 0)) return Infinity;
    let x = Math.min(img.width - 1, Math.round(w.bbox.x0));
    const lim = x - h * 0.5;
    while (x > lim && !blank(x)) x--;
    let n = 0;
    while (blank(x) && n < h * 3) { n++; x--; }
    return n / h;
  };
}

export interface OcrBox { x0: number; y0: number; x1: number; y1: number }
export interface OcrWord { text: string; bbox: OcrBox }
export interface OcrLine { text: string; confidence: number; bbox: OcrBox; words?: OcrWord[] }
export interface OcrBlocks { blocks: { paragraphs: { lines: OcrLine[] }[] }[] | null }

/**
 * 每一行：box 是 [x0, y0, x1, y1]（像素，原點在左上）。
 * 同一行裡字與字之間空很大（表格的格子、雙欄排版）就拆開，各自是一行。
 * img：辨識用的圖，有的話韓文的詞照圖上真正的空白接起來（見 joinWords）。
 */
export function tessLines(data: OcrBlocks, img?: OcrImage): { text: string; box: [number, number, number, number] }[] {
  const out: { text: string; box: [number, number, number, number] }[] = [];
  const push = (words: OcrWord[]) => {
    const text = tidyOcrText(joinWords(words, img).trim());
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

/**
 * 存成文字檔的內容：和 PDF 文字層用同一套整理（中日韓字之間不留空白、韓文的詞接回去），
 * 一行一行，段落之間空一行。Tesseract 自己的文字（data.text）沒有整理過，韓文會是「오 늘 은」。
 */
export function tessText(data: OcrBlocks, img?: OcrImage): string {
  const paras: string[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) {
    const lines: string[] = [];
    for (const l of p.lines) {
      if (!l.text.trim() || l.confidence < 25) continue;
      const words = (l.words ?? []).filter(w => w.text.trim());
      const text = tidyOcrText((words.length ? joinWords(words, img) : l.text).trim());
      if (text) lines.push(text);
    }
    if (lines.length) paras.push(lines.join("\n"));
  }
  return paras.join("\n\n");
}

/**
 * 一頁裡雜訊行多不多：只有一兩個符號或單字的行（照片的背景花紋、陰影被認成「|」「ㅣ」「.」）。
 * 整頁平均信心還可以、但有一大堆這種行時，結果一樣不可靠（韓文收據照片：28 行裡 12 行是雜訊）
 */
export function mostlyNoise(lines: { text: string }[]): boolean {
  if (lines.length < 8) return false;
  const junk = lines.filter(l => { const c = l.text.replace(/\s/g, ""); return c.length <= 2 && !/[\p{L}\p{N}]{2}/u.test(c); }).length;
  return junk >= Math.max(5, lines.length * 0.25);
}
