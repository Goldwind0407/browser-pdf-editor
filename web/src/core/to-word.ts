/**
 * PDF 轉 Word：用 MuPDF 的結構化文字（逐字的字型、字級、顏色）重建段落，圖片原樣放入，每頁一個分頁。
 * 適合文字型 PDF；版面是「重新排版的流動文字」，複雜表格、多欄、文字方塊不會完全一樣。
 */
import * as mupdf from "mupdf";
import { openPdf } from "./ops";
import { buildDocx, MARGIN, type DocxPage, type DocxPara, type DocxRun } from "./docx";

interface Line { bbox: number[]; runs: DocxRun[] }
type Block = { kind: "text"; bbox: number[]; lines: Line[] } | { kind: "img"; bbox: number[]; png: Uint8Array };

/** "ABCDEF+NotoSans-Bold" → "Noto Sans" 這類 Word 認得的家族名稱 */
export function familyName(raw: string): string {
  let n = raw.replace(/^[A-Z]{6}\+/, "").replace(/,.*$/, "");
  const known: Record<string, string> = { ArialMT: "Arial", Arial: "Arial", TimesNewRomanPS: "Times New Roman", TimesNewRoman: "Times New Roman", Helvetica: "Arial", Times: "Times New Roman", "Times-Roman": "Times New Roman", CourierNew: "Courier New", CourierNewPS: "Courier New", Courier: "Courier New", MicrosoftJhengHei: "Microsoft JhengHei", MicrosoftYaHei: "Microsoft YaHei" };
  // 反覆去掉字尾（-BoldMT、PS-Bold…）直到不再變化；途中認得的名稱直接用
  for (let prev = ""; prev !== n;) {
    if (known[n]) return known[n];
    prev = n;
    n = n.replace(/MT$/, "").replace(/[-_ ]?(Regular|Bold|Italic|Oblique|BoldItalic|BoldOblique|Roman|Medium|Light|Semibold|SemiBold|Black|Heavy|Book|Demi|Thin|ExtraBold|ExtraLight)$/i, "").replace(/PS$/, "").replace(/[-_ ]$/, "");
  }
  if (known[n]) return known[n];
  // 駝峰拆字：NotoSansTC → Noto Sans TC
  return n.replace(/([a-z])([A-Z])/g, "$1 $2").trim() || raw;
}

const hex = (c: number[] | number | undefined) => {
  if (!Array.isArray(c) || !c.length) return "000000";
  const v = c.length >= 3 ? c.slice(0, 3) : [c[0], c[0], c[0]];
  const big = v.some(x => x > 1);
  return v.map(x => Math.round(Math.max(0, Math.min(255, big ? x : x * 255))).toString(16).padStart(2, "0")).join("").toUpperCase();
};
const isCJK = (ch: string) => /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/.test(ch);

function readPage(page: mupdf.Page): Block[] {
  const st = page.toStructuredText("preserve-images,preserve-whitespace");
  const blocks: Block[] = [];
  let block: Extract<Block, { kind: "text" }> | null = null;
  let line: Line | null = null;
  try {
    st.walk({
      onImageBlock(bbox, _m, image) {
        const w = bbox[2] - bbox[0], h = bbox[3] - bbox[1];
        if (w < 6 || h < 6) return;
        let pix: mupdf.Pixmap | null = null, rgb: mupdf.Pixmap | null = null;
        try {
          pix = image.toPixmap();
          const n = pix.getNumberOfComponents() - pix.getAlpha();
          rgb = n === 1 || n === 3 ? null : pix.convertToColorSpace(mupdf.ColorSpace.DeviceRGB, true);
          blocks.push({ kind: "img", bbox: [...bbox], png: (rgb ?? pix).asPNG().slice() });
        } catch { /* 解不開的圖略過 */ }
        finally { rgb?.destroy(); pix?.destroy(); }
      },
      beginTextBlock(bbox) { block = { kind: "text", bbox: [...bbox], lines: [] }; },
      endTextBlock() { if (block?.lines.length) blocks.push(block); block = null; },
      beginLine(bbox) { line = { bbox: [...bbox], runs: [] }; },
      endLine() { if (line && block && line.runs.some(r => r.text.trim())) block.lines.push(line); line = null; },
      onChar(c, _o, font, size, _q, color) {
        if (!line) return;
        const name = font.getName();
        const run: DocxRun = {
          text: c, font: familyName(name), size: Math.round(size * 2) / 2,
          bold: font.isBold() || /bold|black|heavy|semibold/i.test(name), italic: font.isItalic() || /italic|oblique/i.test(name),
          color: hex(color as number[]),
        };
        const last = line.runs[line.runs.length - 1];
        if (last && last.font === run.font && last.size === run.size && last.bold === run.bold && last.italic === run.italic && last.color === run.color) last.text += c;
        else line.runs.push(run);
      },
    });
  } finally { st.destroy(); }
  return blocks;
}

/** 一個文字區塊 → 一或多個段落（行距明顯變大或縮排改變時切開） */
function toParas(b: Extract<Block, { kind: "text" }>, pageW: number): DocxPara[] {
  const paras: { lines: Line[] }[] = [];
  let cur: Line[] = [];
  b.lines.forEach((l, k) => {
    const prev = b.lines[k - 1];
    if (prev) {
      const gap = l.bbox[1] - prev.bbox[3];
      const h = prev.bbox[3] - prev.bbox[1];
      if (gap > h * 0.8 || Math.abs(l.bbox[0] - prev.bbox[0]) > h * 1.5 && l.bbox[0] > prev.bbox[0]) { paras.push({ lines: cur }); cur = []; }
    }
    cur.push(l);
  });
  if (cur.length) paras.push({ lines: cur });
  return paras.map(p => {
    const runs: DocxRun[] = [];
    p.lines.forEach((l, k) => {
      if (k > 0) {
        // 換行接起來：中日韓文字之間、連字號結尾不加空白
        const prevText = runs[runs.length - 1]?.text ?? "";
        const nextChar = l.runs[0]?.text[0] ?? "";
        const lastChar = prevText[prevText.length - 1] ?? "";
        if (!(isCJK(lastChar) && isCJK(nextChar)) && !/[\s-]$/.test(prevText)) runs[runs.length - 1].text += " ";
      }
      for (const r of l.runs) {
        const last = runs[runs.length - 1];
        if (last && last.font === r.font && last.size === r.size && last.bold === r.bold && last.italic === r.italic && last.color === r.color) last.text += r.text;
        else runs.push({ ...r });
      }
    });
    const x0 = Math.min(...p.lines.map(l => l.bbox[0])), x1 = Math.max(...p.lines.map(l => l.bbox[2]));
    const left = x0 - MARGIN, right = pageW - MARGIN - x1;
    let align: DocxPara["align"] = "left";
    if (p.lines.length <= 3 && left > 36 && Math.abs(left - right) < Math.max(12, (x1 - x0) * 0.1)) align = "center";
    else if (p.lines.length <= 2 && right < 24 && left > pageW * 0.4) align = "right";
    return { kind: "p" as const, runs, align, indent: align === "left" ? Math.max(0, left) : 0, spaceBefore: 0, _top: p.lines[0].bbox[1], _bottom: p.lines[p.lines.length - 1].bbox[3] } as DocxPara & { _top: number; _bottom: number };
  });
}

export interface WordResult { bytes: Uint8Array; pages: number; chars: number; images: number }

export function pdfToDocx(bytes: Uint8Array, title = ""): WordResult {
  const doc = openPdf(bytes);
  try {
    const pages: DocxPage[] = [];
    let chars = 0, images = 0;
    for (let i = 0; i < doc.countPages(); i++) {
      const page = doc.loadPage(i);
      const b = page.getBounds();
      const w = b[2] - b[0], h = b[3] - b[1];
      const items: (DocxPara | (DocxPage["items"][number] & { _top: number; _bottom: number }))[] = [];
      for (const blk of readPage(page)) {
        if (blk.kind === "img") {
          images++;
          items.push({ kind: "img", png: blk.png, width: blk.bbox[2] - blk.bbox[0], height: blk.bbox[3] - blk.bbox[1], indent: Math.max(0, blk.bbox[0] - MARGIN), _top: blk.bbox[1], _bottom: blk.bbox[3] });
        } else {
          for (const p of toParas(blk, w)) { chars += p.runs.reduce((n, r) => n + r.text.trim().length, 0); items.push(p); }
        }
      }
      // 依位置由上而下排，段前距 = 與上一個項目的間距
      const sorted = (items as (DocxPara & { _top: number; _bottom: number })[]).sort((p, q) => p._top - q._top);
      let prevBottom = MARGIN;
      for (const it of sorted) {
        it.spaceBefore = Math.max(0, Math.min(72, it._top - prevBottom));
        prevBottom = Math.max(prevBottom, it._bottom);
      }
      pages.push({ width: w, height: h, items: sorted.map(({ _top, _bottom, ...rest }) => { void _top; void _bottom; return rest as DocxPara; }) });
    }
    return { bytes: buildDocx(pages, title), pages: pages.length, chars, images };
  } finally { doc.destroy(); }
}
