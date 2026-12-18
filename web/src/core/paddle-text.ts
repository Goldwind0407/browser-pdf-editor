// OCR 結果的閱讀順序與文字檔（不引用辨識引擎，介面可以直接載入）
/**
 * 閱讀順序：由上往下分成「列」（垂直中心落在同一列第一行的上下範圍內），列內由左往右。
 * 表格、表單同一列的欄位會排在一起，文字檔與文字層都照這個順序。
 */
type Boxed = { box: [number, number, number, number]; row?: number };
export function readingOrder<T extends Boxed>(lines: T[]): T[] {
  return toRows(lines).flat();
}

/** 每一行在第幾列（照 toRows 分列）；lines 已經是閱讀順序 */
export function rowNumbers(lines: Boxed[]): number[] {
  const rows = toRows(lines.map((l, k) => ({ box: l.box, k })));
  const out: number[] = [];
  rows.forEach((r, n) => r.forEach(l => (out[l.k] = n)));
  return out;
}

function toRows<T extends Boxed>(lines: T[]): T[][] {
  // 已經分好列（斜的照片在轉正的座標裡分的）：照列號，列內維持原本的順序
  if (lines.length && lines.every(l => l.row !== undefined)) {
    const byRow = new Map<number, T[]>();
    for (const l of lines) { const r = byRow.get(l.row!); if (r) r.push(l); else byRow.set(l.row!, [l]); }
    return [...byRow.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]);
  }
  const sorted = [...lines].sort((a, b) => (a.box[1] + a.box[3]) - (b.box[1] + b.box[3]));
  const rows: { top: number; bottom: number; items: T[] }[] = [];
  for (const l of sorted) {
    const c = (l.box[1] + l.box[3]) / 2;
    const row = rows.find(r => c >= r.top && c <= r.bottom);
    if (row) row.items.push(l);
    else rows.push({ top: l.box[1], bottom: l.box[3], items: [l] });
  }
  rows.sort((a, b) => a.top + a.bottom - b.top - b.bottom);
  return rows.map(r => r.items.sort((a, b) => a.box[0] - b.box[0]));
}

/** 存成文字檔：每一列一行，同一列的欄位之間空一格 */
export function linesToText(lines: { text: string; box: [number, number, number, number]; row?: number }[]): string {
  return toRows(lines).map(r => r.map(l => l.text.trim()).join(" ")).join("\n");
}
