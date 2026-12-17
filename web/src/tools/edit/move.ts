/** 編輯器：拖曳移動文字（參考線、對齊、距離） */
import { EngineCallError } from "../../core/client";
import type { Rect, Span } from "../../core/engine";
import { displayScale, loadPage } from "./file";
import { refreshFind } from "./find";
import { closeInline, inlineEl, inlineFor, select, settle } from "./inline";
import { readRange } from "./panel";
import { blockMode, engine, S } from "./state";
import { $, errText, h, round1, status, t, withBusy } from "./ui";

// ---------------- 拖曳移動文字（參考線、對齊、距離） ----------------
// 改文字模式下按住文字框拖曳（滑鼠、觸控筆），或拖編輯框左上角的把手（觸控也可以）。
// 放開後：原位置刪掉並補底色，用同一個字型寫到新位置（引擎 EditRequest.offset），可以上一步還原。
// 拖曳時顯示參考線：對齊其他文字的左緣、右緣、中線、基線會吸附；標出與上下行的基線距離（行距）、左右的間距，
// 行距和上面（或下面）兩行一樣時也會吸附並標成「=」。Shift：只水平或垂直移動；Alt：不吸附。
export let moveJustEnded = false;
function guideLayer(): HTMLElement {
  let g = document.getElementById("guideLayer");
  if (!g) { g = h("div", { id: "guideLayer", class: "guide-layer" }); $("#pageBox").append(g); }
  return g;
}
/** 拖曳中的位置：吸附後的位移與要畫的參考線、距離 */
function snapMove(s: Span, raw: [number, number], free: boolean) {
  const T = 6 / displayScale();
  const others = S.spans.filter(o => o.id !== s.id && o.text.trim());
  const [b0, b1, b2, b3] = s.bbox;
  let [dx, dy] = raw;
  const guidesX: number[] = [], guidesY: number[] = [];
  if (!free) {
    // 水平：左緣、右緣、中線對齊
    let best = T, pick: { d: number; x: number } | null = null;
    for (const o of others) {
      for (const [mine, theirs] of [[b0, o.bbox[0]], [b2, o.bbox[2]], [(b0 + b2) / 2, (o.bbox[0] + o.bbox[2]) / 2]]) {
        const d = theirs - mine;
        if (Math.abs(d - raw[0]) < best) { best = Math.abs(d - raw[0]); pick = { d, x: theirs }; }
      }
    }
    if (pick) { dx = pick.d; guidesX.push(pick.x); }
  }
  const ny = () => s.origin[1] + dy;
  const nb = (): Rect => [b0 + dx, b1 + dy, b2 + dx, b3 + dy];
  // 同一欄（左右有重疊）的上下鄰居
  const col = (r: Rect, list: Span[]) => list.filter(o => Math.min(r[2], o.bbox[2]) - Math.max(r[0], o.bbox[0]) > 0.5);
  const above = (y: number, r: Rect) => col(r, others).filter(o => o.origin[1] < y - 0.5).sort((p, q) => q.origin[1] - p.origin[1])[0];
  const below = (y: number, r: Rect) => col(r, others).filter(o => o.origin[1] > y + 0.5).sort((p, q) => p.origin[1] - q.origin[1])[0];
  let eq: "above" | "below" | null = null;
  if (!free) {
    let best = T, pick: { d: number; y?: number; eq?: "above" | "below" } | null = null;
    // 基線對齊
    for (const o of others) {
      const d = o.origin[1] - s.origin[1];
      if (Math.abs(d - raw[1]) < best) { best = Math.abs(d - raw[1]); pick = { d, y: o.origin[1] }; }
    }
    // 行距相同：和上面兩行（或下面兩行）的距離一樣
    const r0 = nb(), y0 = s.origin[1] + raw[1];
    const a = above(y0, r0), aa = a && above(a.origin[1], a.bbox);
    if (a && aa) {
      const d = a.origin[1] + (a.origin[1] - aa.origin[1]) - s.origin[1];
      if (Math.abs(d - raw[1]) < best) { best = Math.abs(d - raw[1]); pick = { d, eq: "above" }; }
    }
    const b = below(y0, r0), bb = b && below(b.origin[1], b.bbox);
    if (b && bb) {
      const d = b.origin[1] - (bb.origin[1] - b.origin[1]) - s.origin[1];
      if (Math.abs(d - raw[1]) < best) { best = Math.abs(d - raw[1]); pick = { d, eq: "below" }; }
    }
    if (pick) { dy = pick.d; if (pick.y !== undefined) guidesY.push(pick.y); eq = pick.eq ?? null; }
  }
  // 距離：上、下一行的基線距離；同一行左右的間距
  const r = nb(), y = ny();
  const a = above(y, r), b = below(y, r);
  const aa = a && above(a.origin[1], a.bbox), bb = b && below(b.origin[1], b.bbox);
  const same = (p: number, q: number) => Math.abs(p - q) < 0.15;
  const row = others.filter(o => Math.min(r[3], o.bbox[3]) - Math.max(r[1], o.bbox[1]) > (r[3] - r[1]) * 0.3);
  const left = row.filter(o => o.bbox[2] <= r[0] + 0.5).sort((p, q) => q.bbox[2] - p.bbox[2])[0];
  const right = row.filter(o => o.bbox[0] >= r[2] - 0.5).sort((p, q) => p.bbox[0] - q.bbox[0])[0];
  return {
    d: [dx, dy] as [number, number], rect: r, baseline: y, guidesX, guidesY,
    up: a ? { from: a.origin[1], eq: eq === "above" || (!!aa && same(y - a.origin[1], a.origin[1] - aa.origin[1])) } : null,
    down: b ? { to: b.origin[1], eq: eq === "below" || (!!bb && same(b.origin[1] - y, bb.origin[1] - b.origin[1])) } : null,
    left: left ? left.bbox[2] : null, right: right ? right.bbox[0] : null,
  };
}
/** 參考線與距離（畫在分身上面，標籤才不會被蓋住） */
function drawGuides(m: ReturnType<typeof snapMove>) {
  const g = guideLayer(), sc = displayScale();
  const px = (v: number) => `${v * sc}px`;
  for (const x of m.guidesX) { const l = h("div", { class: "guide v" }); l.style.left = px(x); g.append(l); }
  for (const y of m.guidesY) { const l = h("div", { class: "guide h" }); l.style.top = px(y); g.append(l); }
  const cx = (m.rect[0] + m.rect[2]) / 2, cy = (m.rect[1] + m.rect[3]) / 2;
  const measure = (vertical: boolean, a: number, b: number, at: number, eq = false) => {
    if (b - a < 0.5) return;
    const el = h("div", { class: `measure ${vertical ? "v" : "h"}${eq ? " eq" : ""}` });
    Object.assign(el.style, vertical ? { left: px(at), top: px(a), height: px(b - a) } : { top: px(at), left: px(a), width: px(b - a) });
    el.append(h("span", { class: "measure-label" }, `${eq ? "= " : ""}${round1(b - a)} pt`));
    g.append(el);
  };
  if (m.up) measure(true, m.up.from, m.baseline, cx, m.up.eq);
  if (m.down) measure(true, m.baseline, m.down.to, cx + 14 / sc, m.down.eq);
  if (m.left !== null) measure(false, m.left, m.rect[0], cy);
  if (m.right !== null) measure(false, m.rect[2], m.right, cy);
}
export function startMove(s: Span, e: PointerEvent, handle: HTMLElement) {
  const sc = displayScale();
  const start = [e.clientX, e.clientY];
  const editing = !!inlineEl && inlineFor?.id === s.id;
  const text = editing ? inlineEl!.value : s.text;
  const range = editing ? readRange() : null;
  // 分身：從頁面畫面裁出這段文字
  const pad = 2, src = $<HTMLCanvasElement>("#canvas"), k = src.width / (S.pageW * sc);
  const [x0, y0, x1, y1] = [s.bbox[0] - pad, s.bbox[1] - pad, s.bbox[2] + pad, s.bbox[3] + pad];
  const ghost = h("canvas", { class: "move-ghost" }) as HTMLCanvasElement;
  ghost.width = Math.max(1, Math.round((x1 - x0) * sc * k)); ghost.height = Math.max(1, Math.round((y1 - y0) * sc * k));
  ghost.getContext("2d")?.drawImage(src, x0 * sc * k, y0 * sc * k, ghost.width, ghost.height, 0, 0, ghost.width, ghost.height);
  Object.assign(ghost.style, { left: `${x0 * sc}px`, top: `${y0 * sc}px`, width: `${(x1 - x0) * sc}px`, height: `${(y1 - y0) * sc}px` });
  guideLayer().append(ghost);
  const from = h("div", { class: "move-from" });
  Object.assign(from.style, { left: `${s.bbox[0] * sc}px`, top: `${s.bbox[1] * sc}px`, width: `${(s.bbox[2] - s.bbox[0]) * sc}px`, height: `${(s.bbox[3] - s.bbox[1]) * sc}px` });
  document.body.classList.add("moving-text");
  inlineEl?.classList.add("dimmed");
  let last: ReturnType<typeof snapMove> | null = null;
  handle.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent) => {
    let raw: [number, number] = [(ev.clientX - start[0]) / sc, (ev.clientY - start[1]) / sc];
    if (ev.shiftKey) raw = Math.abs(raw[0]) >= Math.abs(raw[1]) ? [raw[0], 0] : [0, raw[1]];
    last = snapMove(s, raw, ev.altKey);
    if (ev.shiftKey) last.d = Math.abs(raw[0]) >= Math.abs(raw[1]) ? [last.d[0], 0] : [0, last.d[1]];
    const gl = guideLayer();
    gl.innerHTML = "";
    gl.append(from, ghost);
    drawGuides(last);
    Object.assign(ghost.style, { left: `${(x0 + last.d[0]) * sc}px`, top: `${(y0 + last.d[1]) * sc}px` });
  };
  const end = async (ev: PointerEvent) => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    document.body.classList.remove("moving-text");
    inlineEl?.classList.remove("dimmed");
    guideLayer().innerHTML = "";
    moveJustEnded = true;
    setTimeout(() => { moveJustEnded = false; }, 0);
    if (ev.type === "pointercancel" || !last || Math.hypot(...last.d) < 0.3) return;
    await moveText(s, text, last.d, range);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}
async function moveText(s: Span, text: string, off: [number, number], range: Rect | null) {
  await settle();
  closeInline(false);
  const target = [s.origin[0] + off[0], s.origin[1] + off[1]];
  try {
    await withBusy(t.moving, async () => {
      const req = { text, offset: off, ...(range ? { bbox: range } : {}) };
      if (blockMode()) await engine.applyBlockEdit(S.pageIndex, s.id, req);
      else if (S.lineMode) await engine.applyLineEdit(S.pageIndex, s.id, req);
      else await engine.applyEdit(S.pageIndex, s.id, req);
      S.selected = null;
      await loadPage();
      const again = S.spans.find(x => Math.abs(x.origin[0] - target[0]) < 1.5 && Math.abs(x.origin[1] - target[1]) < 1.5);
      if (again) await select(again);
      status(t.moved, "ok");
      S.findDirty = true;
    });
    await refreshFind();
  } catch (err) {
    status(err instanceof EngineCallError ? errText(err) : t.errApply(errText(err)), "error");
  }
}
/** 文字框：按住拖曳超過 4 px 才算移動（否則是一般的點一下編輯）；觸控交給捲動，用編輯框的把手移動 */
export function enableBoxMove(el: HTMLElement, s: Span) {
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.pointerType === "touch" || S.busy || (inlineEl && inlineFor?.id !== s.id)) return;
    const sx = e.clientX, sy = e.clientY;
    const watch = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      cleanup();
      startMove(s, e, el);
      el.dispatchEvent(new PointerEvent("pointermove", ev));
    };
    const cleanup = () => { el.removeEventListener("pointermove", watch); el.removeEventListener("pointerup", cleanup); };
    el.addEventListener("pointermove", watch);
    el.addEventListener("pointerup", cleanup);
  });
}
