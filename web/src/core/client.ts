// 主執行緒呼叫 Worker 的介面：每個方法都回傳 Promise。
import type { EngineMethods } from "./worker";

export class EngineCallError extends Error {
  code: string;
  detail: Record<string, string | number>;
  constructor(code: string, message: string, detail: Record<string, string | number> = {}) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

type Async<T> = { [K in keyof T]: T[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never };

export function createEngineClient(): Async<EngineMethods> & { ready: Promise<void> } {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  let markReady: () => void;
  const ready = new Promise<void>(r => (markReady = r));

  worker.onmessage = (ev) => {
    const msg = ev.data;
    if (msg.ready) { markReady(); return; }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new EngineCallError(msg.code, msg.message, msg.detail));
  };
  worker.onerror = (ev) => {
    for (const p of pending.values()) p.reject(new EngineCallError("worker", ev.message || "PDF 引擎發生錯誤"));
    pending.clear();
  };

  const call = (method: string, args: unknown[]) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, method, args });
    });

  return new Proxy({ ready } as Async<EngineMethods> & { ready: Promise<void> }, {
    get(target, prop: string) {
      if (prop === "ready") return target.ready;
      if (prop === "then") return undefined;
      return (...args: unknown[]) => call(prop, args);
    },
  });
}
