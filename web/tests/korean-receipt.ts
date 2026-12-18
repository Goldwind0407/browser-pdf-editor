// 測試用的韓文收據與模擬手機拍照（korean-ocr.test.ts 等共用）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as mupdf from "mupdf";
import type { Img } from "../src/core/paddle-ocr";

export const RECEIPT: [string, string?][] = [
  ["행복마트 강남점"], ["서울특별시 강남구 테헤란로 123"], ["2026-12-18 14:32"],
  ["사과 3개", "4,500"], ["우유 1개", "2,800"], ["빵 2개", "3,600"], ["합계", "10,900"], ["감사합니다"],
];

/** 收據（NotoSansKR 9.5 pt，價格靠右）畫成 300 dpi 的圖 */
/** 另一張：英文字母、數字、負號混在一起 */
export const RECEIPT2: [string, string?][] = [
  ["편의점 세븐마트"], ["삼각김밥 2개", "2,400"], ["생수 500ml 1개", "900"], ["컵라면 1개", "1,350"],
  ["할인", "-300"], ["합계", "4,350"], ["현금 5,000 거스름돈 650"], ["포인트 적립 43점"],
];
export const receiptText = (rows: [string, string?][]) => rows.map(([l, r]) => (r ? `${l} ${r}` : l)).join("\n");

export function receipt(rows: [string, string?][] = RECEIPT): Img & { channels: 3 } {
  const doc = new mupdf.PDFDocument();
  const f = new mupdf.Font("KR", new Uint8Array(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/fonts/NotoSansKR-Regular.ttf"))));
  const ref = doc.addFont(f);
  const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
  const W = 230, H = 40 + rows.length * 18;
  let ops = "";
  rows.forEach(([left, right], k) => {
    const y = H - 30 - k * 18;
    ops += `BT /F1 9.5 Tf 16 ${y} Td <${hex(left)}> Tj ET\n`;
    if (right) {
      const w = [...right].reduce((s, ch) => s + f.advanceGlyph(f.encodeCharacter(ch.codePointAt(0)!)) * 9.5, 0);
      ops += `BT /F1 9.5 Tf ${W - 16 - w} ${y} Td <${hex(right)}> Tj ET\n`;
    }
  });
  const res = doc.newDictionary(), fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
  doc.insertPage(-1, doc.addPage([0, 0, W, H], 0, res, ops));
  const pix = doc.loadPage(0).toPixmap(mupdf.Matrix.scale(300 / 72, 300 / 72), mupdf.ColorSpace.DeviceRGB, false);
  return { data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 };
}

/** 模擬手機拍照：放在桌面上（四周灰藍色）、轉 deg 度、模糊、左上亮右下暗、雜訊 */
export function photo(src: Img, deg: number): Img & { channels: 3 } {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const W = Math.round(src.width * 1.36), H = Math.round(src.height * 1.24);
  let out = new Uint8Array(W * H * 3);
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - W / 2, dy = y - H / 2;
    const sx = cos * dx + sin * dy + src.width / 2, sy = -sin * dx + cos * dy + src.height / 2;
    const k = (y * W + x) * 3;
    if (sx < 0 || sy < 0 || sx >= src.width - 1 || sy >= src.height - 1) { out[k] = 90; out[k + 1] = 108; out[k + 2] = 138; continue; }
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    for (let c = 0; c < 3; c++) {
      const p = (xx: number, yy: number) => src.data[(yy * src.width + xx) * 3 + c];
      out[k + c] = (p(x0, y0) * (1 - fx) + p(x0 + 1, y0) * fx) * (1 - fy) + (p(x0, y0 + 1) * (1 - fx) + p(x0 + 1, y0 + 1) * fx) * fy;
    }
  }
  // 3×3 模糊
  const blur = new Uint8Array(out.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let s = 0, n = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) { s += out[(yy * W + xx) * 3 + c]; n++; }
    blur[(y * W + x) * 3 + c] = s / n;
  }
  out = blur;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = 1 - 0.35 * (x / W * 0.6 + y / H * 0.4);
    for (let c = 0; c < 3; c++) { const k = (y * W + x) * 3 + c; out[k] = Math.max(0, Math.min(255, out[k] * g + (rnd() - 0.5) * 28)); }
  }
  return { data: out, width: W, height: H, channels: 3 };
}
