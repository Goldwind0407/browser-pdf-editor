/** 引擎方法：修改清單、復原／重做、重開原始檔重放 */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { fillMissingPages } from "../pdf-fix";
import type { EditRequest, LogEntry, NewObject, Rect } from "./types";

// ---------------- 復原 / 重做 ----------------
// 平常用 mupdf journal（只記錄變動的物件）。但「存檔」會改寫文件內部物件，之後 journal 會還原錯版本，
// 所以另外保留「原始檔一份 ＋ 修改指令清單」：存過檔後要復原／重做，就重開原始檔、重放前 n 個修改。
// 原始檔放在 WASM 裡、文件直接讀這一份（不另外留 JS 的副本；重開時也不必再複製一次）

/** 加一筆修改：丟掉已復原的那些（不能再重做），進行中的群組記上編號 */
export function pushLog(this: PdfEditorEngine, entry: LogEntry) {
  this.log = this.log.slice(0, this.pos);
  this.log.push(this.group ? { ...entry, group: this.group } : entry);
}
/** 開始一組（全部取代）：之後記下的修改到 endGroup 為止，上一步／下一步一次處理整組 */
export function beginGroup(this: PdfEditorEngine) { this.group = ++this.groupSeq; }
export function endGroup(this: PdfEditorEngine) { this.group = 0; }
/** 從 pos 往前（dir −1）或往後（dir 1）同一組有幾筆（不在組裡就是 1） */
function groupSteps(log: LogEntry[], pos: number, dir: -1 | 1): number {
  const at = (n: number) => log[dir < 0 ? pos - 1 - n : pos + n];
  const g = at(0)?.group;
  let n = 1;
  if (g) while (at(n)?.group === g) n++;
  return n;
}

/** 每次修改成功後記下指令（重放時不記） */
export function record(this: PdfEditorEngine, line: boolean, page: number, id: number, req: EditRequest, orig?: { text: string; bbox: Rect }, para = false) {
  if (this.replaying) return;
  this.pushLog({ kind: "edit", line, ...(para ? { para: true as const } : {}), page, id, req: structuredClone(req), orig });
  this.pos = this.log.length;
}

export function recordObject(this: PdfEditorEngine, page: number, obj: NewObject): number {
  if (this.replaying) return -1;
  const oid = ++this.oidSeq;
  this.pushLog({ kind: "add", obj: structuredClone(obj), page, oid });
  this.pos = this.log.length;
  return oid;
}

/** 前 n 筆修改之後，每個加入物件目前的樣子（被移動、縮放過的用最新的；刪除的是 null） */
export function effectiveObjects(this: PdfEditorEngine, n: number) {
  const changed = new Map<number, NewObject | null>();
  for (const e of this.log.slice(0, n)) if (e.kind === "change") changed.set(e.oid, e.obj);
  return changed;
}

/** 重放文字修改時找回「同一行」：加入的文字方塊被移動後，行的編號可能改變 */
export function replayTarget(this: PdfEditorEngine, op: Extract<LogEntry, { kind: "edit" }>): number {
  if (!op.orig) return op.id;
  const list = op.para ? this.getBlocks(op.page) : op.line ? this.getLines(op.page) : this.loadSpans(op.page).spans;
  const near = (a: Rect, b: Rect) => Math.abs(a[0] - b[0]) < 0.6 && Math.abs(a[1] - b[1]) < 0.6;
  const hit = list.find(l => l.text === op.orig!.text && near(l.bbox, op.orig!.bbox));
  return hit ? hit.id : op.id;
}

/** 重開原始檔、重放前 n 個修改（之後 journal 又可以用） */
export function rebuild(this: PdfEditorEngine, n: number) {
  this.doc?.destroy();
  this.doc = mupdf.Document.openDocument(this.original!, "application/pdf").asPDF()!;
  // 和 open() 一樣補上缺的頁：重開原檔時漏掉的話，存檔會把缺頁寫成 null（cycle in page tree）
  fillMissingPages(this.doc);
  this.doc.enableJournal();
  this.invalidate();
  this.replaying = true;
  try {
    const changed = this.effectiveObjects(n);
    for (const op of this.log.slice(0, n)) {
      if (op.kind === "change") continue;
      if (op.kind === "page") { this.applyPageOp(op.op); continue; }
      if (op.kind === "add") {
        const o = changed.has(op.oid) ? changed.get(op.oid) : op.obj;
        if (o) this.addObject(op.page, o);
      } else if (op.para) this.applyBlockEdit(op.page, this.replayTarget(op), op.req);
      else if (op.line) this.applyLineEdit(op.page, this.replayTarget(op), op.req);
      else this.applyEdit(op.page, this.replayTarget(op), op.req);
    }
  } finally {
    this.replaying = false;
  }
  this.pos = n;
  // journal 只有在「每筆修改都對應一個 journal 操作」時才可靠（有移動／刪除物件就不是）
  this.journalValid = !this.log.slice(0, n).some(e => e.kind === "change" || e.kind === "page" || (e.kind === "add" && this.effectiveObjects(n).get(e.oid) === null));
}

export function undo(this: PdfEditorEngine) {
  if (!this.canUndo) return;
  const target = this.pos - groupSteps(this.log, this.pos, -1);
  while (this.pos > target && this.journalValid && this.requireDoc().canUndo()) { this.requireDoc().undo(); this.pos--; }
  if (this.pos > target) this.rebuild(target);
  this.invalidate();
  this.dirty = true;
}

export function redo(this: PdfEditorEngine) {
  if (!this.canRedo) return;
  const target = this.pos + groupSteps(this.log, this.pos, 1);
  while (this.pos < target && this.journalValid && this.requireDoc().canRedo()) { this.requireDoc().redo(); this.pos++; }
  if (this.pos < target) this.rebuild(target);
  this.invalidate();
  this.dirty = true;
}
