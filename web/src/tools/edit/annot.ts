/** 編輯器：新增物件的模式與面板、在頁面上拖拉 */
import type { NewObject, RGB, ShapeKind } from "../../core/engine";
import { ANNOT_UI, type Mode } from "../../i18n/annot-ui";
import { readImage } from "../img-util";
import { displayScale, loadPage } from "./file";
import { closeInline, settle } from "./inline";
import { renderObjects } from "./objects";
import { showEditor } from "./panel";
import { updateScanBox } from "./scan";
import { renderSignPanel } from "./sign";
import { engine, S } from "./state";
import { commitText, loadDocFonts, styleTextBox, updateTextFontNote } from "./textbox";
import { $, errText, fromHex, h, ico, locale, status, t, withBusy } from "./ui";

// ---------------- 新增物件：文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑 ----------------
export const a = ANNOT_UI[locale];
export let mode: Mode = "edit";
export const modePanel = $("#modePanel");
export const layer = $("#drawLayer");

/** 目前模式的選項（切換模式時保留） */
export const opts = {
  textSize: 14, textColor: "#000000", textBold: false,
  hlColor: "#ffe14d", penColor: "#d32f2f", penWidth: 2, sigColor: "#1a237e",
  textFont: "", textFontTouched: false,
  shapeKind: "rect" as ShapeKind, shapeColor: "#d32f2f", shapeWidth: 2,
  sigTab: "draw" as "draw" | "type" | "upload" | "saved", sigName: "", sigRemember: false, /* 簽名預設不記住：共用電腦上別人看得到 */ sigSavedPick: -1,
};

export const rgb = (hex: string): RGB => fromHex(hex) ?? [0, 0, 0];
/** 畫面座標 → 頁面座標 */
export function toPage(e: PointerEvent): [number, number] {
  const r = layer.getBoundingClientRect(), s = displayScale();
  return [Math.max(0, Math.min(S.pageW, (e.clientX - r.left) / s)), Math.max(0, Math.min(S.pageH, (e.clientY - r.top) / s))];
}

export async function addObj(obj: NewObject) {
  try {
    await withBusy(t.applying, async () => {
      S.selectedObj = await engine.addObject(S.pageIndex, obj);
      await loadPage();
      status(a.added, "ok");
    });
    return true;
  } catch (err) {
    status(errText(err), "error");
    return false;
  }
}

export async function setMode(m: Mode) {
  if (m === mode) return;
  await settle();
  closeInline(false);
  await commitText();
  mode = m;
  S.selected = null;
  showEditor(null);
  $("#pageBox").dataset.mode = m;
  layer.hidden = m === "edit";
  renderObjects();
  for (const b of document.querySelectorAll<HTMLButtonElement>("#modebar [data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === m));
  $("#editTitle").textContent = m === "edit" ? t.editTitle : a.modes[m];
  $("#editHint").hidden = m !== "edit";
  updateScanBox();
  modePanel.hidden = m === "edit";
  renderModePanel();
  // 這一頁沒有文字（掃描檔、空白頁）：不說「點任何文字就能修改」（點不到），掃描檔由辨識提示框說明
  status(m === "edit" && !S.spans.some(sp => sp.text.trim()) ? (S.scanPending ? "" : t.noTextHint) : a.hints[m]);
  if (m === "text") loadDocFonts();
}

export function colorField(label: string, value: string, onInput: (v: string) => void, id: string) {
  const input = h("input", { type: "color", id, value }) as HTMLInputElement;
  input.addEventListener("input", () => onInput(input.value));
  const l = h("label", { class: "lbl" });
  l.append(label, input);
  return l;
}

export function renderModePanel() {
  modePanel.innerHTML = "";
  modePanel.append(h("p", { class: "hint" }, a.hints[mode]));
  if (mode === "text") {
    const size = h("input", { type: "number", class: "field", id: "tbSize", min: "4", max: "200", step: "any", value: String(opts.textSize) }) as HTMLInputElement;
    size.addEventListener("input", () => { opts.textSize = Math.max(4, Math.min(200, parseFloat(size.value) || 14)); styleTextBox(); });
    const sl = h("label", { class: "lbl" }); sl.append(a.size, size);
    const bold = h("input", { type: "checkbox", id: "tbBold" }) as HTMLInputElement;
    bold.checked = opts.textBold;
    bold.addEventListener("change", () => { opts.textBold = bold.checked; styleTextBox(); });
    const bl = h("label", { class: "toggle" }); bl.append(bold, ` ${a.bold}`);
    // 字型：預設用這一頁最常用的文件字型（和原文一致）；也可以選標準字型
    const font = h("select", { class: "field", id: "tbFont" }) as HTMLSelectElement;
    font.append(h("option", { value: "" }, a.fontAuto));
    if (S.docFontList?.length) {
      const grp = h("optgroup", { label: a.fontDoc });
      for (const f of S.docFontList) grp.append(h("option", { value: f.name }, f.sample ? `${f.label} — ${f.sample}` : f.label));
      font.append(grp);
    }
    font.value = opts.textFont;
    font.addEventListener("change", () => { opts.textFont = font.value; opts.textFontTouched = true; bl.hidden = !!opts.textFont; styleTextBox(); updateTextFontNote(); });
    const fl = h("label", { class: "lbl" }); fl.append(a.font, font);
    bl.hidden = !!opts.textFont;
    modePanel.append(fl, h("div", { class: "row" }), sl, colorField(a.color, opts.textColor, v => { opts.textColor = v; styleTextBox(); }, "tbColor"), bl,
      h("p", { class: "plan", id: "tbFontNote", "aria-live": "polite" }));
    updateTextFontNote();
  } else if (mode === "image") {
    const input = h("input", { type: "file", id: "annotImage", accept: "image/*", class: "file-in" }) as HTMLInputElement;
    const btn = h("label", { class: "btn wide" }, S.image ? a.changeImage : a.pickImage); btn.append(input);
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const img = await readImage(f);
        if (S.image) URL.revokeObjectURL(S.image.url);
        S.image = { ...img, url: URL.createObjectURL(new Blob([img.bytes as Uint8Array<ArrayBuffer>])) };
        status(a.sigReady);
      } catch { status(a.errImage, "error"); }
      renderModePanel();
    });
    modePanel.append(btn);
    if (S.image) modePanel.append(h("img", { class: "annot-preview", src: S.image.url, alt: "" }));
  } else if (mode === "sign") {
    renderSignPanel();
  } else if (mode === "highlight") {
    modePanel.append(colorField(a.color, opts.hlColor, v => (opts.hlColor = v), "hlColor"));
  } else if (mode === "draw") {
    modePanel.append(colorField(a.color, opts.penColor, v => (opts.penColor = v), "penColor"));
    const w = h("input", { type: "range", id: "penWidth", min: "0.5", max: "12", step: "0.5", value: String(opts.penWidth) }) as HTMLInputElement;
    w.addEventListener("input", () => (opts.penWidth = Number(w.value)));
    const wl = h("label", { class: "lbl" }); wl.append(a.width, w);
    modePanel.append(wl);
  } else if (mode === "shape") {
    const seg = h("div", { class: "seg shape-seg", role: "group" });
    for (const k of ["line", "arrow", "rect", "ellipse"] as const) {
      const b = h("button", { type: "button", class: "seg-btn", id: `shape-${k}`, "aria-pressed": String(opts.shapeKind === k), title: a.shapes[k] });
      b.innerHTML = SHAPE_ICONS[k];
      b.append(h("span", {}, a.shapes[k]));
      b.addEventListener("click", () => { opts.shapeKind = k; renderModePanel(); });
      seg.append(b);
    }
    modePanel.append(seg, colorField(a.color, opts.shapeColor, v => (opts.shapeColor = v), "shapeColor"));
    const w = h("input", { type: "range", id: "shapeWidth", min: "0.5", max: "12", step: "0.5", value: String(opts.shapeWidth) }) as HTMLInputElement;
    w.addEventListener("input", () => (opts.shapeWidth = Number(w.value)));
    const wl = h("label", { class: "lbl" }); wl.append(a.width, w);
    modePanel.append(wl, h("p", { class: "hint small" }, a.shapeTip));
  } else if (mode === "whiteout") {
    modePanel.append(h("p", { class: "plan warn" }, a.whiteoutNote));
  } else if (mode === "redact") {
    modePanel.append(h("p", { class: "plan info" }, a.redactNote));
  }
}

const SHAPE_ICONS: Record<ShapeKind, string> = {
  line: ico('<path d="M5 19L19 5"/>'),
  arrow: ico('<path d="M5 19L19 5M10 5h9v9"/>'),
  rect: ico('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
  ellipse: ico('<ellipse cx="12" cy="12" rx="9" ry="7"/>'),
};
/** 按住 Shift：線條鎖定 45° 的倍數；方框、橢圓變成正方形、正圓 */
export function constrainShape(kind: ShapeKind, a0: [number, number], b0: [number, number], shift: boolean): [number, number] {
  if (!shift) return b0;
  const dx = b0[0] - a0[0], dy = b0[1] - a0[1];
  if (kind === "line" || kind === "arrow") {
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
    return [a0[0] + Math.cos(ang) * len, a0[1] + Math.sin(ang) * len];
  }
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return [a0[0] + Math.sign(dx || 1) * m, a0[1] + Math.sign(dy || 1) * m];
}
/** 拖拉時的形狀預覽（SVG，畫面座標） */
export function shapePreviewSvg(kind: ShapeKind, a0: [number, number], b0: [number, number], s: number): string {
  const [ax, ay] = [a0[0] * s, a0[1] * s], [bx, by] = [b0[0] * s, b0[1] * s];
  const st = `fill="none" stroke="${opts.shapeColor}" stroke-width="${opts.shapeWidth * s}"`;
  if (kind === "rect") return `<rect x="${Math.min(ax, bx)}" y="${Math.min(ay, by)}" width="${Math.abs(bx - ax)}" height="${Math.abs(by - ay)}" ${st}/>`;
  if (kind === "ellipse") return `<ellipse cx="${(ax + bx) / 2}" cy="${(ay + by) / 2}" rx="${Math.abs(bx - ax) / 2}" ry="${Math.abs(by - ay) / 2}" ${st}/>`;
  let out = `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" ${st} stroke-linecap="round"/>`;
  if (kind === "arrow") {
    const len = Math.hypot(bx - ax, by - ay) || 0.01, ux = (bx - ax) / len, uy = (by - ay) / len;
    const hl = Math.min(Math.max(8, opts.shapeWidth * 4) * s, len), hw = hl * 0.45, cx = bx - ux * hl, cy = by - uy * hl;
    out += `<polygon points="${bx},${by} ${cx - uy * hw},${cy + ux * hw} ${cx + uy * hw},${cy - ux * hw}" fill="${opts.shapeColor}"/>`;
  }
  return out;
}

// ----- 在頁面上拖拉 -----

