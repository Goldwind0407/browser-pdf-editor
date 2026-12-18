// 主執行緒呼叫 Worker 的介面：每個方法都回傳 Promise。
import type { EngineMethods } from "./worker";
import type { OpsMethods } from "./ops-worker";

export class EngineCallError extends Error {
  code: string;
  detail: Record<string, string | number>;
  constructor(code: string, message: string, detail: Record<string, string | number> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

type Async<T> = { [K in keyof T]: T[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never };
export type Client<T> = Async<T> & {
  ready: Promise<void>;
  /** 呼叫時接收進度（0–1；Worker 端的方法要回報才會有） */
  withProgress(onProgress: (p: number) => void): Async<T>;
  /** 停掉這個 Worker（取消）：進行中的呼叫以 code "cancelled" 失敗 */
  terminate(): void;
};

/** Worker 要用到的部分（測試用假的 Worker） */
type WorkerLike = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror">;

/** 把一個 Worker 包成「呼叫方法回傳 Promise」的物件（協定見 worker.ts） */
export function connect<T>(worker: WorkerLike): Client<T> {
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void; onProgress?: (p: number) => void }>();
  let markReady: () => void;
  const ready = new Promise<void>(r => (markReady = r));

  // Worker 還沒準備好就出錯（WASM、模組下載或初始化失敗）：記下原因，等著的和之後的呼叫都直接失敗。
  // 以前只通知已經送出的呼叫，還在等「準備好」的呼叫永遠等不到，畫面一直停在載入中（程式碼審查 P1）
  let started = false, broken: EngineCallError | null = null;
  const failAll = (err: EngineCallError) => {
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  worker.onmessage = (ev) => {
    const msg = ev.data;
    if (msg.ready) { started = true; markReady(); return; }
    const p = pending.get(msg.id);
    if (!p) return;
    if (typeof msg.progress === "number") { p.onProgress?.(msg.progress); return; }
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new EngineCallError(msg.code, msg.message, msg.detail));
  };
  worker.onerror = (ev) => {
    const err = new EngineCallError("worker", ev.message || "PDF 引擎發生錯誤");
    if (!started) { broken = err; markReady(); }
    failAll(err);
  };
  // 回傳的資料無法還原：不知道是哪一個呼叫的，進行中的都失敗（不會一直等）
  worker.onmessageerror = () => failAll(new EngineCallError("worker", "PDF 引擎回傳的資料無法讀取"));

  // 等 Worker 載入完（WASM 初始化）才送訊息：模組型 Worker 在頂層 await 期間收到的訊息可能遺失
  let dead = false;
  const call = (method: string, args: unknown[], onProgress?: (p: number) => void) => ready.then(() =>
    new Promise((resolve, reject) => {
      if (dead) { reject(new EngineCallError("cancelled", "已取消")); return; }
      if (broken) { reject(broken); return; }
      const id = nextId++;
      pending.set(id, { resolve, reject, onProgress });
      // 放入檔案（ops 的 put、編輯器的 open）時用「轉移」送進 Worker，大檔不必再複製一份（呼叫端之後不能再用這個陣列）
      const transfer = method === "put" || method === "open" || method === "compressBytes" ? args.filter(a => ArrayBuffer.isView(a)).map(a => (a as Uint8Array).buffer as ArrayBuffer) : [];
      worker.postMessage({ id, method, args }, { transfer });
    }));

  const terminate = () => {
    dead = true;
    worker.terminate();
    markReady(); // 還在載入時就取消：等著的呼叫也要結束
    for (const p of pending.values()) p.reject(new EngineCallError("cancelled", "已取消"));
    pending.clear();
  };
  const methods = (onProgress?: (p: number) => void) => new Proxy({}, {
    get(_t, prop: string) { return prop === "then" ? undefined : (...args: unknown[]) => call(prop, args, onProgress); },
  }) as Async<T>;
  return new Proxy({ ready } as Client<T>, {
    get(target, prop: string) {
      if (prop === "ready") return target.ready;
      if (prop === "then") return undefined;
      if (prop === "withProgress") return methods;
      if (prop === "terminate") return terminate;
      return (...args: unknown[]) => call(prop, args);
    },
  });
}

/** 編輯器用的引擎 */
export function createEngineClient(): Client<EngineMethods> {
  return connect<EngineMethods>(new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
}

/** 頁面工具（合併、分割、整理…）用的引擎 */
export function createOpsClient(): Client<OpsMethods> {
  return connect<OpsMethods>(new Worker(new URL("./ops-worker.ts", import.meta.url), { type: "module" }));
}
