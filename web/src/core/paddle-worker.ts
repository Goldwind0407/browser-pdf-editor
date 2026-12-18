/**
 * 精準模式 OCR 的背景執行緒：載入 PaddleOCR 模型（本站 public/ocr/paddle/，gzip 壓縮），逐頁辨識。
 * 協定：{ id, type: "init", model } → { id, ok }；{ id, type: "recognize", img, model } → 進度 { id, progress } … → { id, ok, lines }。
 * model：multi（PP-OCRv6，中英日與歐洲語言）、korean（韓文＋英文）或 mixed（兩個辨識模型一起，見 paddle-mix.ts）；
 * 偵測模型、辨識模型都只下載一次（mixed 和 multi、korean 共用同一份）。
 * 停止辨識：主執行緒直接 terminate 這個 Worker。
 */
import { flattenLighting, looksLikePhoto, PaddleOcr, type Img } from "./paddle-ocr";
import type { PaddleModel } from "./paddle-client";

const BASE = "/ocr/paddle/";
const DET = "PP-OCRv6_det_small.onnx.gz";
const REC = { multi: "PP-OCRv6_rec_small.onnx.gz", korean: "korean_PP-OCRv5_mobile_rec.onnx.gz" } as const;

/** 下載模型；檔案是 gzip 就在這裡解開（若伺服器已用 Content-Encoding 解開，直接用） */
async function load(name: string): Promise<Uint8Array> {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw;
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 下載過的模型檔（載入失敗的不留，下次重新下載） */
const files = new Map<string, Promise<Uint8Array>>();
function file(name: string): Promise<Uint8Array> {
  let f = files.get(name);
  if (!f) { f = load(name); files.set(name, f); f.catch(() => files.delete(name)); }
  return f;
}
const engines = new Map<PaddleModel, Promise<PaddleOcr>>();
function engineFor(model: PaddleModel): Promise<PaddleOcr> {
  let e = engines.get(model);
  if (!e) {
    e = model === "mixed"
      ? Promise.all([file(DET), file(REC.multi), file(REC.korean)]).then(([dm, rm, km]) => PaddleOcr.create(dm, rm, {}, km))
      : Promise.all([file(DET), file(REC[model])]).then(([dm, rm]) => PaddleOcr.create(dm, rm));
    engines.set(model, e);
    e.catch(() => engines.delete(model));
  }
  return e;
}

self.onmessage = async (ev: MessageEvent<{ id: number; type: "init"; model?: PaddleModel } | { id: number; type: "recognize"; img: Img; traditional?: boolean; model?: PaddleModel }>) => {
  const msg = ev.data;
  const model = msg.model ?? "multi";
  try {
    const ocr = await engineFor(model);
    if (msg.type === "init") { self.postMessage({ id: msg.id, ok: true }); return; }
    // 韓文的手機照片（光線不均、拍到桌面）：先拉平光線再辨識（座標不變）
    const korean = model === "korean" || model === "mixed";
    const img = korean && looksLikePhoto(msg.img) ? flattenLighting(msg.img) : msg.img;
    const r = await ocr.recognizePage(img, p => self.postMessage({ id: msg.id, progress: p }), { traditional: msg.traditional, spaces: korean });
    self.postMessage({ id: msg.id, ok: true, page: { ...r, lines: r.lines.map(l => ({ text: l.text, box: l.box, ...(l.row !== undefined ? { row: l.row } : {}) })) } });
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
// 模組載入完才通知主執行緒可以送工作（頂層 await 期間收到的訊息可能遺失）
self.postMessage({ ready: true });
