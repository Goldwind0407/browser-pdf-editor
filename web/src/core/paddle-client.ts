// 主執行緒呼叫精準模式 OCR（paddle-worker.ts）的介面
import type { Img, Turn } from "./paddle-ocr";
import type { TextLine } from "./ocr";

/**
 * 辨識模型：multi（PP-OCRv6：中、英、日、歐洲語言）、korean（PP-OCRv5 韓文：韓文＋英文）、
 * mixed（韓文和中文／日文一起：兩個都載入，每一框各認一次再合起來，見 paddle-mix.ts）
 */
export type PaddleModel = "multi" | "korean" | "mixed";
/** 這些語言（tesseract 的代碼）用哪個 PaddleOCR 模型；有一種都不認得就回傳 null（改用 tesseract） */
const MULTI_LANGS = ["eng", "chi_tra", "chi_sim", "jpn", "spa", "por", "deu", "fra"];
export function paddleModelFor(langs: string[]): PaddleModel | null {
  if (langs.length && langs.every(l => MULTI_LANGS.includes(l))) return "multi";
  if (!langs.includes("kor")) return null;
  if (langs.every(l => l === "kor" || l === "eng")) return "korean";
  // 韓文加中文或日文（可再加英文）：兩個模型一起用。韓文加西、葡、德、法文照舊用 tesseract（這種組合很少見）
  if (langs.every(l => ["kor", "eng", "chi_tra", "chi_sim", "jpn"].includes(l))) return "mixed";
  return null;
}
/** 第一次要下載多少 MB（壓縮後）：偵測模型 8、onnxruntime 約 4、辨識模型 multi 18／korean 8（mixed 兩個都要） */
export const PADDLE_MB: Record<PaddleModel, number> = { multi: 30, korean: 20, mixed: 38 };

/** 一頁的結果：turn 不是 0（頁面倒著或橫躺）時，lines 的座標在轉正後的圖（width×height）上；quality 0–1（見 PaddleOcr.recognizePage） */
export interface PaddlePage { lines: TextLine[]; turn: Turn; width: number; height: number; quality: number }

export interface PaddleClient {
  /** 載入模型（第一次約 30 MB／韓文約 20 MB，之後靠瀏覽器快取） */
  init(): Promise<void>;
  /** 辨識一頁；img 的像素會「轉移」給 Worker，呼叫端之後不能再用。traditional：繁體中文／日文文件（見 PaddleOcr.recognize） */
  recognize(img: Img, onProgress?: (p: number) => void, opts?: { traditional?: boolean }): Promise<PaddlePage>;
  /** 停掉 Worker（取消），進行中的工作都會失敗 */
  stop(): void;
}

export function startPaddle(model: PaddleModel = "multi"): PaddleClient {
  const worker = new Worker(new URL("./paddle-worker.ts", import.meta.url), { type: "module" });
  let nextId = 1, stopped = false;
  const pending = new Map<number, { resolve: (v: PaddlePage) => void; reject: (e: Error) => void; progress?: (p: number) => void }>();
  let markReady: () => void;
  const ready = new Promise<void>(r => (markReady = r));
  const failAll = (e: Error) => { for (const p of pending.values()) p.reject(e); pending.clear(); };
  worker.onmessage = ev => {
    const msg = ev.data;
    if (msg.ready) { markReady(); return; }
    const p = pending.get(msg.id);
    if (!p) return;
    if ("progress" in msg) { p.progress?.(msg.progress); return; }
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.page ?? { lines: [], turn: 0, width: 0, height: 0, quality: 1 }); else p.reject(new Error(msg.message));
  };
  worker.onerror = ev => { ev.preventDefault(); failAll(new Error(ev.message || "OCR worker error")); };
  const send = (body: Record<string, unknown>, transfer: Transferable[], progress?: (p: number) => void) => ready.then(() =>
    new Promise<PaddlePage>((resolve, reject) => {
      if (stopped) { reject(new Error("cancelled")); return; }
      const id = nextId++;
      pending.set(id, { resolve, reject, progress });
      worker.postMessage({ id, ...body }, { transfer });
    }));
  return {
    init: () => send({ type: "init", model }, []).then(() => {}),
    recognize: (img, onProgress, opts) => send({ type: "recognize", img, model, traditional: !!opts?.traditional }, [img.data.buffer as ArrayBuffer], onProgress),
    stop() {
      if (stopped) return;
      stopped = true;
      worker.terminate();
      failAll(new Error("cancelled"));
      markReady();
    },
  };
}
