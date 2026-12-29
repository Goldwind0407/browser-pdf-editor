/** 編輯器：簽名（手寫、打字、上傳、已儲存的簽名） */
import { readImage, trimCanvas } from "../img-util";
import { addObj, colorField, modePanel, opts, renderModePanel } from "./annot";
import { S } from "./state";
import { a, h, status } from "./ui";

// ----- 簽名板 -----
export function renderSignPanel() {
  const tabs = h("div", { class: "seg", role: "tablist" });
  const SIG_TABS = ["draw", "type", "upload", "saved"] as const;
  for (const k of SIG_TABS) {
    const b = h("button", { type: "button", class: "seg-btn", role: "tab", "aria-selected": String(opts.sigTab === k), id: `sig-${k}`, tabindex: opts.sigTab === k ? "0" : "-1" },
      k === "draw" ? a.sigDraw : k === "type" ? a.sigType : k === "upload" ? a.sigUpload : a.sigSaved);
    b.addEventListener("click", () => { opts.sigTab = k; renderModePanel(); });
    tabs.append(b);
  }
  // 分頁用方向鍵切換（Tab 鍵只停在選到的那一個）
  tabs.addEventListener("keydown", (e) => {
    const at = SIG_TABS.indexOf(opts.sigTab as typeof SIG_TABS[number]);
    const to = e.key === "ArrowRight" ? (at + 1) % SIG_TABS.length : e.key === "ArrowLeft" ? (at + SIG_TABS.length - 1) % SIG_TABS.length
      : e.key === "Home" ? 0 : e.key === "End" ? SIG_TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault(); e.stopPropagation();
    opts.sigTab = SIG_TABS[to];
    renderModePanel();
    document.getElementById(`sig-${SIG_TABS[to]}`)?.focus();
  });
  modePanel.append(tabs);
  if (opts.sigTab === "draw") {
    // 簽名板：保留上一次畫的內容
    if (!S.sigPad) {
      S.sigPad = h("canvas", { class: "sig-pad", id: "sigPad", width: "720", height: "260" }) as HTMLCanvasElement;
      let last: [number, number] | null = null;
      const pos = (e: PointerEvent): [number, number] => { const r = S.sigPad!.getBoundingClientRect(); return [(e.clientX - r.left) * S.sigPad!.width / r.width, (e.clientY - r.top) * S.sigPad!.height / r.height]; };
      S.sigPad.addEventListener("pointerdown", (e) => { S.sigPad!.setPointerCapture(e.pointerId); last = pos(e); const c = S.sigPad!.getContext("2d")!; c.fillStyle = opts.sigColor; c.beginPath(); c.arc(last[0], last[1], 2.5, 0, 7); c.fill(); });
      S.sigPad.addEventListener("pointermove", (e) => {
        if (!last) return;
        const p = pos(e), c = S.sigPad!.getContext("2d")!;
        c.strokeStyle = opts.sigColor; c.lineWidth = 5; c.lineCap = "round"; c.lineJoin = "round";
        c.beginPath(); c.moveTo(last[0], last[1]); c.lineTo(p[0], p[1]); c.stroke();
        last = p;
      });
      const end = () => { last = null; };
      S.sigPad.addEventListener("pointerup", end); S.sigPad.addEventListener("pointercancel", end);
    }
    const clear = h("button", { type: "button", class: "btn small", id: "sigClear" }, a.sigClear);
    clear.addEventListener("click", () => S.sigPad!.getContext("2d")!.clearRect(0, 0, S.sigPad!.width, S.sigPad!.height));
    modePanel.append(S.sigPad, h("div", { class: "row" }), colorField(a.color, opts.sigColor, v => (opts.sigColor = v), "sigColor"), clear);
  } else if (opts.sigTab === "type") {
    const name = h("input", { type: "text", class: "field", id: "sigName", value: opts.sigName, placeholder: a.sigName }) as HTMLInputElement;
    const preview = h("div", { class: "sig-typed" });
    preview.style.color = opts.sigColor;
    // 還沒輸入：小一點的灰色提示（34 px 的手寫字體放不下「Type your name」，會被截成「Type your n…」）；
    // 名字太長：字級縮小到放得下為止
    const show = () => {
      preview.textContent = opts.sigName || a.sigName;
      preview.classList.toggle("empty", !opts.sigName);
      preview.style.fontSize = "";
      // 和放到頁面上的簽名圖用同一份字型清單：電腦上沒有手寫字型時兩邊才會退到同一個字型（之前預覽是無襯線、頁面上變成楷體的英文）
      preview.style.fontFamily = opts.sigName ? SIG_FONT : "";
      if (!opts.sigName || !preview.clientWidth) return;
      for (let size = 32; preview.scrollWidth > preview.clientWidth && size >= 16; size -= 2) preview.style.fontSize = `${size}px`;
    };
    show();
    requestAnimationFrame(show); // 面板顯示出來之後才量得到寬度
    name.addEventListener("input", () => { opts.sigName = name.value; show(); });
    modePanel.append(name, preview, colorField(a.color, opts.sigColor, v => { opts.sigColor = v; preview.style.color = v; }, "sigColor"));
  } else if (opts.sigTab === "saved") {
    // 已儲存的簽名：點一下選用，× 刪除
    const list = loadSavedSigs();
    if (!list.length) modePanel.append(h("p", { class: "hint small" }, a.sigNoneSaved));
    const grid = h("div", { class: "sig-saved", id: "sigSaved" });
    list.forEach((sg, k) => {
      const cell = h("div", { class: "sig-saved-item" + (opts.sigSavedPick === k ? " on" : "") });
      const pick = h("button", { type: "button", class: "sig-saved-pick", title: a.sigUse, "aria-label": a.sigUse, "aria-pressed": String(opts.sigSavedPick === k) });
      pick.append(h("img", { src: `data:image/png;base64,${sg.png}`, alt: "" }));
      pick.addEventListener("click", () => { opts.sigSavedPick = k; status(a.sigReady); renderModePanel(); });
      const del = h("button", { type: "button", class: "sig-saved-del", title: a.sigForget, "aria-label": a.sigForget }, "×");
      del.addEventListener("click", () => { const next = loadSavedSigs(); next.splice(k, 1); storeSavedSigs(next); opts.sigSavedPick = -1; renderModePanel(); });
      cell.append(pick, del);
      grid.append(cell);
    });
    modePanel.append(grid);
  } else {
    const input = h("input", { type: "file", id: "sigUpload", accept: "image/*", class: "file-in" }) as HTMLInputElement;
    const btn = h("label", { class: "btn wide" }, S.upload ? a.changeImage : a.pickImage); btn.append(input);
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const img = await readImage(f);
        if (S.upload) URL.revokeObjectURL(S.upload.url);
        S.upload = { ...img, url: URL.createObjectURL(new Blob([img.bytes as Uint8Array<ArrayBuffer>])) };
        status(a.sigReady);
      } catch { status(a.errImage, "error"); }
      renderModePanel();
    });
    modePanel.append(btn);
    if (S.upload) modePanel.append(h("img", { class: "annot-preview", src: S.upload.url, alt: "" }));
  }
  // 記住簽名（手寫、打字、上傳都可以；已儲存的不必再存）
  if (opts.sigTab !== "saved") {
    const box = h("input", { type: "checkbox", id: "sigRemember" }) as HTMLInputElement;
    box.checked = opts.sigRemember;
    box.addEventListener("change", () => { opts.sigRemember = box.checked; });
    const lbl = h("label", { class: "check small" });
    lbl.append(box, " " + a.sigRemember);
    modePanel.append(lbl);
  }
  // 不用滑鼠也能放簽名：放到目前這一頁的右下角，選取後可以用方向鍵移動
  // 括號裡的說明（之後可用方向鍵移動）放在按鈕下面一行：整句放在按鈕上，韓、葡、法文會超出面板
  const pm = a.sigPlaceHere.match(/^(.*?)\s*[（(](.*)[）)]\s*$/);
  const place = h("button", { type: "button", class: "btn wide", id: "sigPlace", ...(pm ? { "aria-describedby": "sigPlaceHint" } : {}) }, pm ? pm[1] : a.sigPlaceHere);
  place.addEventListener("click", async () => {
    const img = await signatureImage();
    if (!img) { status(a.needSignature, "error"); return; }
    const ar = img.height / img.width;
    const [w, hh] = signatureSize(ar), m = Math.min(36, S.pageW * 0.06);
    if (!await addObj({ kind: "image", rect: [S.pageW - m - w, S.pageH - m - hh, S.pageW - m, S.pageH - m], bytes: img.bytes })) return;
    S.signedOnce = true;
    if (opts.sigRemember && opts.sigTab !== "saved") rememberSignature(img);
    const sel = document.querySelector<HTMLElement>(".obj-box.selected");
    if (sel) { sel.focus(); clearOfPageNav(sel); }
  });
  modePanel.append(place);
  if (pm) modePanel.append(h("p", { class: "hint small", id: "sigPlaceHint" }, pm[2]));
}

/** focus 捲動後還被浮動換頁列（或捲動區底邊）擋住：把頁面再往上捲到它上面（瀏覽器認為它已經在畫面裡，focus 不會再捲） */
function clearOfPageNav(el: HTMLElement) {
  const wrap = document.querySelector<HTMLElement>("#canvasWrap");
  if (!wrap) return;
  const r = el.getBoundingClientRect(), w = wrap.getBoundingClientRect();
  const nav = document.querySelector<HTMLElement>(".page-nav")?.getBoundingClientRect();
  const limit = Math.min(w.bottom, nav && nav.height ? nav.top - 12 : w.bottom);
  if (r.bottom > limit) wrap.scrollTop += r.bottom - limit;
  if (r.right > w.right) wrap.scrollLeft += r.right - w.right + 12;
}

// ----- 已儲存的簽名：只存在這個瀏覽器（localStorage），不會上傳 -----
const SIG_KEY = "sfp-signatures";
type SavedSig = { png: string; w: number; h: number };
export function loadSavedSigs(): SavedSig[] {
  try { const v = JSON.parse(localStorage.getItem(SIG_KEY) ?? "[]"); return Array.isArray(v) ? v.filter(x => x && typeof x.png === "string") : []; } catch { return []; }
}
function storeSavedSigs(list: SavedSig[]) {
  try { localStorage.setItem(SIG_KEY, JSON.stringify(list.slice(0, 8))); } catch { /* 空間不夠、無痕模式：不存 */ }
}
const toB64 = (u: Uint8Array) => { let s2 = ""; for (let k = 0; k < u.length; k += 0x8000) s2 += String.fromCharCode(...u.subarray(k, k + 0x8000)); return btoa(s2); };
const fromB64 = (b: string) => Uint8Array.from(atob(b), c => c.charCodeAt(0));
export function rememberSignature(img: { bytes: Uint8Array; width: number; height: number }) {
  const png = toB64(img.bytes);
  const list = loadSavedSigs().filter(x => x.png !== png);
  storeSavedSigs([{ png, w: img.width, h: img.height }, ...list]);
}
const SIG_FONT = `"Segoe Script", "Brush Script MT", "Snell Roundhand", "Apple Chancery", "Lucida Handwriting", "Kaiti TC", "KaiTi", cursive`;
/** 目前的簽名圖（透明背景 PNG） */
/**
 * 簽名預設大小（pt）：高度跟著這一頁內文的字級（內文字級的中位數，依字數加權），寬度照簽名比例。
 * 打字簽名的圖是裁到字的上下緣，字高約內文的 1.8 倍；手寫、上傳的約 2 倍。名字越長越寬（字高不變），
 * 最寬不超過頁寬的 45%。（以前固定寬 120 pt、高 45 pt：字高是內文的 3 倍，名字長時字反而變小）
 */
export function signatureSize(ar: number): [number, number] {
  const sized = S.spans.filter(s => s.text.trim() && s.size > 0).map(s => [s.size, [...s.text.trim()].length] as const).sort((x, y) => x[0] - y[0]);
  const total = sized.reduce((n, [, c]) => n + c, 0);
  let body = 11, seen = 0;
  for (const [size, c] of sized) { seen += c; if (seen >= total / 2) { body = size; break; } }
  const hh = Math.max(16, Math.min(36, body * (opts.sigTab === "type" ? 1.8 : 2)));
  const w = Math.min(hh / ar, S.pageW * 0.45);
  return [w, w * ar];
}
export async function signatureImage(): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  if (opts.sigTab === "draw") return S.sigPad ? trimCanvas(S.sigPad) : null;
  if (opts.sigTab === "upload") return S.upload;
  if (opts.sigTab === "saved") { const sg = loadSavedSigs()[opts.sigSavedPick]; return sg ? { bytes: fromB64(sg.png), width: sg.w, height: sg.h } : null; }
  const text = opts.sigName.trim();
  if (!text) return null;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = `120px ${SIG_FONT}`;
  c.width = Math.ceil(ctx.measureText(text).width) + 40; c.height = 200;
  ctx.font = `120px ${SIG_FONT}`;
  ctx.fillStyle = opts.sigColor; ctx.textBaseline = "middle";
  ctx.fillText(text, 20, 100);
  return trimCanvas(c);
}
