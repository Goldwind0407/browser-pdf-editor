/**
 * Tesseract 辨識時判斷頁面方向（瀏覽器用）：Tesseract 只認得正的字，自動判斷方向需要另外的大型資料（osd），
 * 這裡改看信心：方向不對的頁面平均信心只有 40 左右（正的約 85–90），信心低就把圖轉 180°、90°、270° 再試，
 * 取信心最高的方向。正常的頁面只辨識一次。
 */
import type { Turn } from "./paddle-ocr";
import type { OcrImage } from "./tess-lines";

/** Tesseract 的整頁信心（0–100）低於這個才試別的方向 */
export const TESS_LOW = 60;
/** 試到這麼高就不再試下一個方向 */
const TESS_GOOD = 75;

/** PNG 順時針轉 turn 度，回傳新的 PNG（寬高對調） */
export async function rotatePng(png: Uint8Array, turn: Turn): Promise<Uint8Array> {
  const bmp = await createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }));
  try {
    const swap = turn === 90 || turn === 270;
    const cv = document.createElement("canvas");
    cv.width = swap ? bmp.height : bmp.width;
    cv.height = swap ? bmp.width : bmp.height;
    const ctx = cv.getContext("2d")!;
    ctx.translate(cv.width / 2, cv.height / 2);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    const blob = await new Promise<Blob | null>(r => cv.toBlob(r, "image/png"));
    cv.width = cv.height = 0;
    if (!blob) throw new Error("rotate failed");
    return new Uint8Array(await blob.arrayBuffer());
  } finally { bmp.close(); }
}

/** 字數（空白不算） */
const chars = (s: string) => s.replace(/\s/g, "").length;

/**
 * 辨識一頁並判斷方向。recognize：辨識一張 PNG（呼叫端決定參數、取消）；回傳的 png 是最後採用的方向的圖，
 * turn 不是 0 時結果的座標在轉過的圖上。
 */
export async function recognizeTurned<R extends { data: { text: string; confidence: number } }>(
  png: Uint8Array, recognize: (png: Uint8Array) => Promise<R>, cancelled: () => boolean = () => false,
): Promise<{ result: R; turn: Turn; png: Uint8Array }> {
  const upright = { result: await recognize(png), turn: 0 as Turn, png };
  let best = upright;
  // 幾乎沒有字（空白頁、只有圖）：轉了也一樣，不用試
  if (best.result.data.confidence >= TESS_LOW || chars(best.result.data.text) < 10) return best;
  const first = best.result.data.confidence;
  for (const turn of [180, 90, 270] as Turn[]) {
    if (cancelled()) break;
    const img = await rotatePng(png, turn);
    if (cancelled()) break;
    const result = await recognize(img);
    if (result.data.confidence > best.result.data.confidence) best = { result, turn, png: img };
    if (best.result.data.confidence >= TESS_GOOD) break;
  }
  // 要明顯比原本的方向好、而且轉過去真的認得出來才轉（照片、斜拍、字很小的頁面每個方向都差，
  // 差的方向之間誰高一點只是碰巧：斜拍的韓文收據曾被轉成橫的）
  return best.result.data.confidence >= Math.max(first + 15, TESS_LOW) ? best : upright;
}

/** PNG → 灰階像素（量韓文字與字之間的空白用）；解不開就不用 */
export async function grayImage(png: Uint8Array): Promise<OcrImage | undefined> {
  try {
    const bmp = await createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }));
    try {
      const cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      if (!ctx) return undefined;
      ctx.drawImage(bmp, 0, 0);
      const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      const gray = new Uint8Array(bmp.width * bmp.height);
      for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
      cv.width = cv.height = 0; // 大圖的畫布記憶體立刻放掉
      return { width: bmp.width, height: bmp.height, gray };
    } finally { bmp.close(); }
  } catch { return undefined; }
}
