// 程式碼審查：Worker 還沒準備好就出錯時，呼叫不會一直等；壓縮的進度回報跟著自己的呼叫
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import { connect, EngineCallError } from "../src/core/client";

/** 假的 Worker：記下送出的訊息，測試自己觸發 onmessage／onerror */
function fakeWorker() {
  const sent: { id: number; method: string }[] = [];
  const w = {
    onmessage: null as ((ev: MessageEvent) => void) | null,
    onerror: null as ((ev: ErrorEvent) => void) | null,
    onmessageerror: null as ((ev: MessageEvent) => void) | null,
    postMessage(msg: { id: number; method: string }) { sent.push(msg); },
    terminate() {},
  };
  const emit = (data: unknown) => w.onmessage!({ data } as MessageEvent);
  const fail = (message: string) => w.onerror!({ message } as ErrorEvent);
  return { w, sent, emit, fail };
}
type M = { ping: () => string };
const tick = () => new Promise(r => setTimeout(r, 0));

describe("Worker 連線", () => {
  it("正常：準備好之後送出，回傳結果", async () => {
    const f = fakeWorker();
    const c = connect<M>(f.w as unknown as Worker);
    const r = c.ping();
    await tick();
    expect(f.sent).toHaveLength(0); // 還沒準備好不送
    f.emit({ ready: true });
    await tick();
    f.emit({ id: f.sent[0].id, ok: true, result: "pong" });
    await expect(r).resolves.toBe("pong");
  });

  it("還沒準備好就出錯（WASM 載入失敗）：等著的呼叫和之後的呼叫都失敗，不會一直等", async () => {
    const f = fakeWorker();
    const c = connect<M>(f.w as unknown as Worker);
    const r = c.ping();
    f.fail("WASM 載入失敗");
    await expect(r).rejects.toMatchObject({ code: "worker", message: "WASM 載入失敗" });
    await expect(c.ping()).rejects.toBeInstanceOf(EngineCallError);
    await expect(c.ready).resolves.toBeUndefined(); // ready 照樣結束（呼叫端 await ready 不會卡住）
    expect(f.sent).toHaveLength(0);
  });

  it("回傳的資料無法還原：進行中的呼叫失敗", async () => {
    const f = fakeWorker();
    const c = connect<M>(f.w as unknown as Worker);
    f.emit({ ready: true });
    const r = c.ping();
    await tick();
    f.w.onmessageerror!({} as MessageEvent);
    await expect(r).rejects.toMatchObject({ code: "worker" });
  });

  it("準備好之後出錯：進行中的失敗，之後的呼叫照常送出", async () => {
    const f = fakeWorker();
    const c = connect<M>(f.w as unknown as Worker);
    f.emit({ ready: true });
    const r = c.ping();
    await tick();
    f.fail("boom");
    await expect(r).rejects.toMatchObject({ code: "worker" });
    const r2 = c.ping();
    await tick();
    f.emit({ id: f.sent[1].id, ok: true, result: "ok" });
    await expect(r2).resolves.toBe("ok");
  });
});

describe("頁面工具 Worker 的進度回報", () => {
  it("每一次呼叫拿到自己的進度回報（以前整個 Worker 共用一個變數，同時進行時會報到別的呼叫）", async () => {
    const posted: unknown[] = [];
    (globalThis as { self?: unknown }).self = { postMessage: (m: unknown) => posted.push(m) };
    const { methodFor } = await import("../src/core/ops-worker");
    const doc = new mupdf.PDFDocument();
    doc.insertPage(-1, doc.addPage([0, 0, 200, 200], 0, doc.newDictionary(), ""));
    const bytes = doc.saveToBuffer("").asUint8Array().slice();
    const a: number[] = [], b: number[] = [];
    const runA = methodFor("compressBytes", p => a.push(p));
    const runB = methodFor("compressBytes", p => b.push(p));
    runB(bytes.slice(), "low");
    expect(a).toHaveLength(0);
    expect(b.length).toBeGreaterThan(0);
    runA(bytes.slice(), "low");
    expect(a.length).toBeGreaterThan(0);
    // 不回報進度的方法照常是原本的函式
    expect(methodFor("parseRanges", () => {})("1-2", 3)).toEqual([[0, 1]]);
    expect(posted).toContainEqual({ ready: true });
  });
});
