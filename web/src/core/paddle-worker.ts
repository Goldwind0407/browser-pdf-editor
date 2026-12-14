/**
 * 精準模式 OCR 的背景執行緒：載入 PaddleOCR 模型（本站 public/ocr/paddle/，gzip 壓縮），逐頁辨識。
 * 協定：{ id, type: "init" } → { id, ok }；{ id, type: "recognize", img } → 進度 { id, progress } … → { id, ok, lines }。
 * 停止辨識：主執行緒直接 terminate 這個 Worker。
 */
import { PaddleOcr, type Img } from "./paddle-ocr";

const BASE = "/ocr/paddle/";
const DET = "PP-OCRv6_det_small.onnx.gz";
const REC = "PP-OCRv6_rec_small.onnx.gz";

/** 下載模型；檔案是 gzip 就在這裡解開（若伺服器已用 Content-Encoding 解開，直接用） */
async function load(name: string): Promise<Uint8Array> {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw;
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

let engine: Promise<PaddleOcr> | null = null;

self.onmessage = async (ev: MessageEvent<{ id: number; type: "init" } | { id: number; type: "recognize"; img: Img; traditional?: boolean }>) => {
  const msg = ev.data;
  try {
    engine ??= Promise.all([load(DET), load(REC)]).then(([d, r]) => PaddleOcr.create(d, r));
    // 載入失敗（例如斷線）：下次重新下載
    const ocr = await engine.catch(e => { engine = null; throw e; });
    if (msg.type === "init") { self.postMessage({ id: msg.id, ok: true }); return; }
    const r = await ocr.recognizePage(msg.img, p => self.postMessage({ id: msg.id, progress: p }), { traditional: msg.traditional });
    self.postMessage({ id: msg.id, ok: true, page: { ...r, lines: r.lines.map(l => ({ text: l.text, box: l.box })) } });
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
// 模組載入完才通知主執行緒可以送工作（頂層 await 期間收到的訊息可能遺失）
self.postMessage({ ready: true });
