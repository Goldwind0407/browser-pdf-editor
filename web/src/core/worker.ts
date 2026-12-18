/// <reference lib="webworker" />
// 在 Web Worker 裡跑 MuPDF，避免大檔處理時畫面卡住。
// 協定：{ id, method, args } → { id, ok: true, result } | { id, ok: false, code, message }
import { PdfEditorEngine, EngineError, type NewObject, type PageOp, type ScanEditRequest } from "./engine";
import type { FontKind } from "./fontname";
import type { LinesLayer } from "./ocr";
import type { HanRegion } from "./script-hint";
import { isOutOfMemory } from "./mupdf-patch";

const engine = new PdfEditorEngine();

const methods = {
  open: (bytes: Uint8Array) => engine.open(bytes),
  check: (bytes: Uint8Array) => engine.check(bytes),
  pageSize: (i: number) => engine.pageSize(i),
  render: (i: number, scale: number) => engine.renderRGBA(i, scale),
  getSpans: (i: number) => engine.getSpans(i),
  getLines: (i: number) => engine.getLines(i),
  textRanges: (i: number, q: { id: number; start: number; len: number }[], line: boolean) => engine.textRanges(i, q, line),
  getBlocks: (i: number) => engine.getBlocks(i),
  planLineEdit: (i: number, lineId: number, text: string) => engine.planLineEdit(i, lineId, text),
  applyLineEdit: (i: number, lineId: number, req: Parameters<PdfEditorEngine["applyLineEdit"]>[2]) => engine.applyLineEdit(i, lineId, req),
  planBlockEdit: (i: number, blockId: number, text: string) => engine.planBlockEdit(i, blockId, text),
  hanRegionFor: (text: string, i: number, fonts: string[]) => engine.hanRegionFor(text, i, fonts),
  applyBlockEdit: (i: number, blockId: number, req: Parameters<PdfEditorEngine["applyBlockEdit"]>[2]) => engine.applyBlockEdit(i, blockId, req),
  planEdit: (i: number, spanId: number, text: string) => engine.planEdit(i, spanId, text),
  wrapText: (i: number, id: number, text: string, width: number, opts: { size?: number; line?: boolean; block?: boolean }) => engine.wrapText(i, id, text, width, opts),
  detectBackground: (i: number, bbox: [number, number, number, number]) => engine.detectBackground(i, bbox),
  applyEdit: (i: number, spanId: number, req: Parameters<PdfEditorEngine["applyEdit"]>[2]) => engine.applyEdit(i, spanId, req),
  /** 編輯中預覽實際結果（不改文件）：回傳改到的那塊範圍的圖 */
  previewEdit: (i: number, id: number, req: Parameters<PdfEditorEngine["applyEdit"]>[2], opts: { line?: boolean; block?: boolean }, scale: number) => engine.previewEdit(i, id, req, opts, scale),
  registerExactFont: (name: string, bytes: Uint8Array) => engine.registerExactFont(name, bytes),
  registerFont: (name: string, bytes: Uint8Array, opts: { trustName?: boolean; matchName?: string }) => engine.registerFont(name, bytes, opts),
  hasExactFontFor: (name: string) => engine.hasExactFontFor(name),
  setFallbackFont: (bytes: Uint8Array) => engine.setFallbackFont(bytes),
  addFallbackFont: (name: string, bytes: Uint8Array, aliases: string[], meta?: { kind?: FontKind; weight?: number; region?: HanRegion; manual?: boolean; face?: string }) => engine.addFallbackFont(name, bytes, aliases, meta),
  addOrderingMap: (name: string, flat: number[]) => engine.addOrderingMap(name, flat),
  addObject: (i: number, obj: NewObject) => engine.addObject(i, obj),
  listObjects: (i: number) => engine.listObjects(i),
  moveObject: (oid: number, rect: [number, number, number, number]) => engine.moveObject(oid, rect),
  deleteObject: (oid: number) => engine.deleteObject(oid),
  planTextBox: (text: string, bold: boolean, font?: string, page?: number) => engine.planTextBox(text, bold, font, page),
  docFonts: () => engine.docFonts(),
  pushPreview: (i: number, id: number, text: string, opts: { line?: boolean; block?: boolean; size?: number; bbox?: [number, number, number, number] }) => engine.pushPreview(i, id, text, opts),
  measureTextBox: (text: string, size: number, bold: boolean, font?: string, page?: number) => engine.measureTextBox(text, size, bold, 1.25, font, page),
  // 掃描頁改字：辨識用的整頁圖、量一行字的樣子（含擦字補丁）、規劃、套用、這一頁改過的行
  renderPNG: (i: number, scale: number) => engine.renderPNG(i, scale),
  renderRGB: (i: number, scale: number) => engine.renderRGB(i, scale),
  imageBoxes: (i: number) => engine.imageBoxes(i),
  scanLook: (i: number, line: [number, number, number, number], avoid: [number, number, number, number][]) => engine.scanLook(i, line, avoid),
  planScan: (i: number, req: ScanEditRequest) => engine.planScan(i, req),
  applyScan: (i: number, req: ScanEditRequest, replace?: number) => engine.applyScan(i, req, replace),
  scanEdits: (i: number) => engine.scanEdits(i),
  undo: () => engine.undo(),
  beginGroup: () => engine.beginGroup(),
  endGroup: () => engine.endGroup(),
  redo: () => engine.redo(),
  state: () => ({ canUndo: engine.canUndo, canRedo: engine.canRedo, dirty: engine.dirty, hasFallbackFont: engine.hasFallbackFont, pages: engine.pageCount, pageOps: engine.pageOpCount }),
  /** 編輯器裡的頁面管理；回傳新的總頁數 */
  pageOp: (op: PageOp) => { engine.pageOp(op); return engine.pageCount; },
  save: (layers?: { page: number; lines: LinesLayer }[]) => engine.save(layers),
};
export type EngineMethods = typeof methods;

self.onmessage = (ev: MessageEvent<{ id: number; method: keyof EngineMethods; args: unknown[] }>) => {
  const { id, method, args } = ev.data;
  try {
    const fn = methods[method] as (...a: unknown[]) => unknown;
    const result = fn(...args);
    const transfer: Transferable[] = [];
    if (result instanceof Uint8Array) transfer.push(result.buffer);
    else if (result && typeof result === "object" && "data" in result && (result as { data: unknown }).data instanceof Uint8ClampedArray)
      transfer.push((result as { data: Uint8ClampedArray }).data.buffer);
    self.postMessage({ id, ok: true, result }, { transfer });
  } catch (err) {
    const code = err instanceof EngineError ? err.code : isOutOfMemory(err) ? "out-of-memory" : "internal";
    const message = err instanceof Error ? err.message : String(err);
    const detail = err instanceof EngineError ? err.detail : {};
    self.postMessage({ id, ok: false, code, message, detail });
  }
};
self.postMessage({ ready: true });
