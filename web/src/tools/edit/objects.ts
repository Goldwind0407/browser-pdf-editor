/** 編輯器：加入的物件（選取、移動、縮放、刪除） */
import type { NewObject, Rect } from "../../core/engine";
import type { Mode } from "../../i18n/annot-ui";
import { a, mode } from "./annot";
import { displayScale, loadPage } from "./file";
import { settle } from "./inline";
import { engine, S } from "./state";
import { $, errText, h, status, t, withBusy } from "./ui";

// ---------------- 加入的物件：選取、移動、縮放、刪除 ----------------
export type ObjInfo = { oid: number; kind: NewObject["kind"]; rect: Rect; multiply?: boolean };

/** 每種物件在哪些模式下可以選取（改文字模式全部都可以） */
const objModes = (o: ObjInfo): Mode[] => o.kind === "image" ? ["image", "sign"] : o.kind === "text" ? ["text"] : o.kind === "ink" ? ["draw"] : o.kind === "shape" ? ["shape"]
  : o.kind === "redact" ? ["redact"] : o.multiply ? ["highlight"] : ["whiteout"];
export function renderObjects() {
  const lay = $("#objLayer");
  lay.innerHTML = "";
  const s = displayScale();
  for (const o of S.objects) {
    if (mode !== "edit" && !objModes(o).includes(mode)) continue;
    const sel = o.oid === S.selectedObj;
    const el = h("div", { class: "obj-box" + (sel ? " selected" : ""), "data-oid": String(o.oid), "data-kind": o.kind, tabindex: "0", title: a.objHint, role: "button", "aria-label": a.objHint });
    Object.assign(el.style, { left: `${o.rect[0] * s}px`, top: `${o.rect[1] * s}px`, width: `${(o.rect[2] - o.rect[0]) * s}px`, height: `${(o.rect[3] - o.rect[1]) * s}px` });
    if (sel) {
      for (const c of ["nw", "ne", "sw", "se"]) el.append(h("span", { class: `obj-handle ${c}`, "data-corner": c }));
      const del = h("button", { type: "button", class: "obj-del", title: a.deleteObj, "aria-label": a.deleteObj }, "🗑");
      del.addEventListener("pointerdown", (e) => e.stopPropagation());
      del.addEventListener("click", (e) => { e.stopPropagation(); deleteSelected(); });
      el.append(del);
    }
    el.addEventListener("pointerdown", (e) => startObjDrag(e, o, el));
    el.addEventListener("keydown", (e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); S.selectedObj = o.oid; deleteSelected(); } });
    lay.append(el);
  }
}
export async function deleteSelected() {
  if (S.selectedObj === null) return;
  const oid = S.selectedObj;
  S.selectedObj = null;
  await settle();
  await withBusy(t.applying, async () => { await engine.deleteObject(oid); await loadPage(); });
  status("");
}
function startObjDrag(e: PointerEvent, o: ObjInfo, el: HTMLElement) {
  if (e.button > 0) return;
  e.preventDefault(); e.stopPropagation();
  const corner = (e.target as HTMLElement).dataset.corner;
  if (S.selectedObj !== o.oid && !corner) { S.selectedObj = o.oid; renderObjects(); }
  const target = $("#objLayer").querySelector<HTMLElement>(`.obj-box[data-oid="${o.oid}"]`) ?? el;
  target.setPointerCapture(e.pointerId);
  const s = displayScale();
  const start = [e.clientX, e.clientY];
  const r0 = [...o.rect] as Rect;
  // 圖片、簽名、文字等比例縮放；其他（螢光筆、白底、塗黑、畫筆）可自由拉
  const keepRatio = o.kind === "image" || o.kind === "text";
  let next = r0;
  const move = (ev: PointerEvent) => {
    const dx = (ev.clientX - start[0]) / s, dy = (ev.clientY - start[1]) / s;
    if (!corner) next = [r0[0] + dx, r0[1] + dy, r0[2] + dx, r0[3] + dy];
    else {
      let [x0, y0, x1, y1] = r0;
      if (corner.includes("w")) x0 += dx; else x1 += dx;
      if (corner.includes("n")) y0 += dy; else y1 += dy;
      if (keepRatio) {
        const ratio = (r0[3] - r0[1]) / (r0[2] - r0[0]);
        const w = Math.max(6, Math.abs(x1 - x0)), hh = w * ratio;
        if (corner.includes("w")) x0 = x1 - w; else x1 = x0 + w;
        if (corner.includes("n")) y0 = y1 - hh; else y1 = y0 + hh;
      }
      next = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1, Math.min(x0, x1) + 4), Math.max(y0, y1, Math.min(y0, y1) + 4)];
    }
    Object.assign(target.style, { left: `${next[0] * s}px`, top: `${next[1] * s}px`, width: `${(next[2] - next[0]) * s}px`, height: `${(next[3] - next[1]) * s}px` });
  };
  const up = async () => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", up);
    target.removeEventListener("pointercancel", up);
    if (next.every((v, k) => Math.abs(v - r0[k]) < 0.5)) { target.focus(); return; }
    await settle();
    try {
      await withBusy(t.applying, async () => { await engine.moveObject(o.oid, next); await loadPage(); });
      status("");
    } catch (err) { status(errText(err), "error"); await loadPage(); }
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up);
  target.addEventListener("pointercancel", up);
}
/**
 * 方向鍵移動選取的物件：畫面上的框立刻跟著動，連按時停下來一會兒才真的寫進 PDF
 * （每按一下就重畫整頁太慢）
 */
let nudge: { oid: number; dx: number; dy: number; timer: number } | null = null;
export function nudgeSelected(dx: number, dy: number) {
  const o = S.objects.find(x => x.oid === S.selectedObj);
  if (!o) return;
  if (!nudge || nudge.oid !== o.oid) nudge = { oid: o.oid, dx: 0, dy: 0, timer: 0 };
  nudge.dx += dx; nudge.dy += dy;
  const n = nudge, s = displayScale();
  const el = $("#objLayer").querySelector<HTMLElement>(`.obj-box[data-oid="${o.oid}"]`);
  if (el) Object.assign(el.style, { left: `${(o.rect[0] + n.dx) * s}px`, top: `${(o.rect[1] + n.dy) * s}px` });
  clearTimeout(n.timer);
  n.timer = window.setTimeout(async () => {
    if (nudge === n) nudge = null;
    const next: Rect = [o.rect[0] + n.dx, o.rect[1] + n.dy, o.rect[2] + n.dx, o.rect[3] + n.dy];
    await settle();
    try {
      await withBusy(t.applying, async () => { await engine.moveObject(o.oid, next); await loadPage(); });
      status("");
    } catch (err) { status(errText(err), "error"); await loadPage(); }
    // 重畫後框是新的元素：焦點放回去，可以繼續按方向鍵
    if (S.selectedObj === o.oid) $("#objLayer").querySelector<HTMLElement>(`.obj-box[data-oid="${o.oid}"]`)?.focus();
  }, 350);
}
