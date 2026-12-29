/**
 * PDF 轉 Word：用 MuPDF 的結構化文字（逐字的字型、字級、顏色）重建段落，圖片原樣放入，每頁一個分頁。
 * 有框線的表格會轉成 Word 表格（含合併儲存格，見 tables.ts）；其他是「重新排版的流動文字」，多欄、文字方塊不會完全一樣。
 */
import * as mupdf from "mupdf";
import { openPdf } from "./ops";
import { buildDocx, MARGIN, type DocxCell, type DocxPage, type DocxPara, type DocxRun, type DocxTable } from "./docx";
import { hyphenBetween, type WordList, wordsNear } from "./hyphen";
import { cellAt, findTables, type FoundTable } from "./tables";

/** cx：每個字的水平中心（與 runs 串起來的文字逐字對應），表格裡一行跨好幾格時用來切開 */
interface Line { bbox: number[]; runs: DocxRun[]; cx: number[] }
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
      beginLine(bbox) { line = { bbox: [...bbox], runs: [], cx: [] }; },
      endLine() { if (line && block && line.runs.some(r => r.text.trim())) block.lines.push(line); line = null; },
      onChar(ch, _o, font, size, q, color) {
        if (!line) return;
        // 相容表意字、康熙部首（ToUnicode 常把 量、兩 對應成 U+F97E、U+F978 這類「長得一樣的字」）換成一般的字，
        // Word 裡搜尋、複製才找得到；全形標點不動（NFKC 會把它們變半形，所以只處理這兩個範圍）
        const c = /^[⺀-⿟豈-﫿]$/.test(ch) && [...ch.normalize("NFKC")].length === 1 ? ch.normalize("NFKC") : ch;
        line.cx.push((q[0] + q[2] + q[4] + q[6]) / 4);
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

/** 一個文字區塊 → 一或多個段落（行距明顯變大或縮排改變時切開）。words：文件裡的詞，行尾有連字號時才需要 */
export function toParas(b: Extract<Block, { kind: "text" }>, pageW: number, words: () => WordList): DocxPara[] {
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
        // 換行接起來：中日韓文字之間、連字號結尾不加空白；斷字的連字號拿掉（transduc-／tion，見 hyphen.ts）
        const how = hyphenBetween(runs.slice(-6).map(r => r.text).join("").slice(-40), l.runs.map(r => r.text).join(""), words);
        if (how === "join") runs[runs.length - 1].text = runs[runs.length - 1].text.slice(0, -1);
        const prevText = runs[runs.length - 1]?.text ?? "";
        const nextChar = l.runs[0]?.text[0] ?? "";
        const lastChar = prevText[prevText.length - 1] ?? "";
        if (how === "space" || (how !== "join" && !(isCJK(lastChar) && isCJK(nextChar)) && !/[\s-]$/.test(prevText))) runs[runs.length - 1].text += " ";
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

/** 表格裡的一段文字（一行在某一格裡的部分） */
interface Piece { x0: number; x1: number; y0: number; y1: number; runs: DocxRun[] }
const sameStyle = (a: DocxRun, b: DocxRun) => a.font === b.font && a.size === b.size && a.bold === b.bold && a.italic === b.italic && a.color === b.color;

/** 把一行依每個字所在的格子切開 */
function splitLine(l: Line, t: FoundTable): Map<number, Piece> {
  const out = new Map<number, Piece>();
  const y = (l.bbox[1] + l.bbox[3]) / 2;
  let k = 0;
  for (const r of l.runs) for (const ch of [...r.text]) {
    const x = l.cx[k++] ?? l.bbox[0];
    const id = cellAt(t, x, y);
    if (id < 0) continue;
    let p = out.get(id);
    if (!p) { p = { x0: x, x1: x, y0: l.bbox[1], y1: l.bbox[3], runs: [] }; out.set(id, p); }
    p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x);
    const last = p.runs[p.runs.length - 1];
    if (last && sameStyle(last, r)) last.text += ch; else p.runs.push({ ...r, text: ch });
  }
  return out;
}

/** 一格裡的文字片段 → 段落：同一行接起來，行距小的連續行合成一段；依在格子裡的位置判斷置中、靠右 */
function cellParas(pieces: Piece[], x0: number, x1: number): DocxPara[] {
  const sorted = pieces.filter(p => p.runs.some(r => r.text.trim())).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const paras: { pieces: Piece[] }[] = [];
  for (const p of sorted) {
    const cur = paras[paras.length - 1];
    const prev = cur?.pieces[cur.pieces.length - 1];
    const h = prev ? prev.y1 - prev.y0 : 0;
    if (prev && p.y0 - prev.y1 < h * 0.8) cur.pieces.push(p); else paras.push({ pieces: [p] });
  }
  return paras.map(({ pieces: ps }) => {
    const runs: DocxRun[] = [];
    ps.forEach((p, k) => {
      if (k > 0) {
        const prevText = runs[runs.length - 1]?.text ?? "";
        const next = p.runs[0]?.text[0] ?? "";
        if (!(isCJK(prevText[prevText.length - 1] ?? "") && isCJK(next)) && !/[\s-]$/.test(prevText)) runs[runs.length - 1].text += " ";
      }
      for (const r of p.runs) { const last = runs[runs.length - 1]; if (last && sameStyle(last, r)) last.text += r.text; else runs.push({ ...r }); }
    });
    const left = Math.min(...ps.map(p => p.x0)) - x0, right = x1 - Math.max(...ps.map(p => p.x1));
    let align: DocxPara["align"] = "left";
    if (left > 6 && Math.abs(left - right) < Math.max(6, (x1 - x0) * 0.12)) align = "center";
    else if (right < 8 && left > (x1 - x0) * 0.35) align = "right";
    return { kind: "p" as const, runs, align };
  });
}

/** 偵測到的表格 → Word 表格（合併儲存格用 gridSpan／vMerge） */
function buildTable(t: FoundTable, pieces: Map<number, Piece[]>): DocxTable {
  const cols = t.xs.length - 1, rows = t.ys.length - 1;
  const rowsOut: DocxCell[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: DocxCell[] = [];
    for (let c = 0; c < cols;) {
      const id = t.cells.findIndex(cell => r >= cell.r && r < cell.r + cell.rowSpan && c >= cell.c && c < cell.c + cell.colSpan);
      const cell = t.cells[id];
      if (!cell) { row.push({ paras: [] }); c++; continue; }
      const top = cell.r === r;
      row.push({
        paras: top ? cellParas(pieces.get(id) ?? [], t.xs[cell.c], t.xs[cell.c + cell.colSpan]) : [],
        gridSpan: cell.colSpan > 1 ? cell.colSpan : undefined,
        vMerge: cell.rowSpan > 1 ? (top ? "restart" : "continue") : undefined,
      });
      c += cell.colSpan;
    }
    rowsOut.push(row);
  }
  return {
    kind: "table", rows: rowsOut,
    colWidths: t.xs.slice(1).map((x, k) => x - t.xs[k]),
    rowHeights: t.ys.slice(1).map((y, k) => y - t.ys[k]),
    indent: Math.max(0, t.bbox[0] - MARGIN),
  };
}

export interface WordResult { bytes: Uint8Array; pages: number; chars: number; images: number; tables: number }

export function pdfToDocx(bytes: Uint8Array, title = ""): WordResult {
  const doc = openPdf(bytes);
  try {
    const pages: DocxPage[] = [];
    let chars = 0, images = 0, tables = 0;
    for (let i = 0; i < doc.countPages(); i++) {
      const page = doc.loadPage(i);
      const b = page.getBounds();
      const w = b[2] - b[0], h = b[3] - b[1];
      const items: (DocxPara | (DocxPage["items"][number] & { _top: number; _bottom: number }))[] = [];
      // 有框線的表格：表格裡的行搬進儲存格，其他照一般段落
      const found = findTables(page);
      const cellText = found.map(() => new Map<number, Piece[]>());
      const inTable = (l: Line) => {
        const cx = (l.bbox[0] + l.bbox[2]) / 2, cy = (l.bbox[1] + l.bbox[3]) / 2;
        return found.findIndex(t => cx >= t.bbox[0] && cx <= t.bbox[2] && cy >= t.bbox[1] && cy <= t.bbox[3]);
      };
      for (const blk of readPage(page)) {
        if (blk.kind === "text" && found.length) {
          const rest: Line[] = [];
          for (const l of blk.lines) {
            const ti = inTable(l);
            if (ti < 0) { rest.push(l); continue; }
            for (const [id, piece] of splitLine(l, found[ti])) {
              const list = cellText[ti].get(id) ?? [];
              list.push(piece);
              cellText[ti].set(id, list);
              chars += piece.runs.reduce((n, r) => n + r.text.trim().length, 0);
            }
          }
          if (!rest.length) continue;
          blk.lines = rest;
          blk.bbox = [Math.min(...rest.map(l => l.bbox[0])), Math.min(...rest.map(l => l.bbox[1])), Math.max(...rest.map(l => l.bbox[2])), Math.max(...rest.map(l => l.bbox[3]))];
        }
        if (blk.kind === "img") {
          images++;
          items.push({ kind: "img", png: blk.png, width: blk.bbox[2] - blk.bbox[0], height: blk.bbox[3] - blk.bbox[1], indent: Math.max(0, blk.bbox[0] - MARGIN), _top: blk.bbox[1], _bottom: blk.bbox[3] });
        } else {
          for (const p of toParas(blk, w, () => wordsNear(doc, i))) { chars += p.runs.reduce((n, r) => n + r.text.trim().length, 0); items.push(p); }
        }
      }
      found.forEach((t, k) => {
        tables++;
        items.push({ ...buildTable(t, cellText[k]), _top: t.bbox[1], _bottom: t.bbox[3] });
      });
      // 依位置由上而下排，段前距 = 與上一個項目的間距
      const sorted = (items as (DocxPara & { _top: number; _bottom: number })[]).sort((p, q) => p._top - q._top);
      let prevBottom = MARGIN;
      for (const it of sorted) {
        it.spaceBefore = Math.max(0, Math.min(72, it._top - prevBottom));
        prevBottom = Math.max(prevBottom, it._bottom);
      }
      pages.push({ width: w, height: h, items: sorted.map(({ _top, _bottom, ...rest }) => { void _top; void _bottom; return rest as DocxPara; }) });
    }
    return { bytes: buildDocx(pages, title), pages: pages.length, chars, images, tables };
  } finally { doc.destroy(); }
}
