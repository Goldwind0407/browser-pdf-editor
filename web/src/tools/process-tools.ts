// 處理工具：壓縮、浮水印、頁碼、加密、解除密碼。
import { createOpsClient } from "../core/client";
import { fileSize, sizePair, app, c, drawThumb, dropZone, errMessage, h, loadFiles, locale, MAX_MB, mb, ops, outName, pr, revealAtEnd, run, showResult, singleFile, status, t, ui, workspace, type Loaded, type Output } from "./framework";
import { nativeFormat, toPng } from "./img-util";
import { MORE_UI } from "../i18n/more-ui";
import { rotatedBox, wmCenters, type WmPlacement, type WmPosition } from "../core/wm-layout";

const m = MORE_UI[locale];

// ---------- 小元件 ----------
function radios(name: string, options: [string, string][], value: string) {
  const box = h("div", { class: "choices", role: "radiogroup" });
  for (const [v, label] of options) {
    const input = h("input", { type: "radio", name, value }) as HTMLInputElement;
    input.value = v;
    input.checked = v === value;
    box.append(h("label", { class: "choice" }, input, label));
  }
  return { el: box, get value() { return (box.querySelector("input:checked") as HTMLInputElement).value; } };
}
function select(id: string, options: [string, string][], value: string) {
  const s = h("select", { class: "field", id }) as HTMLSelectElement;
  for (const [v, l] of options) s.append(h("option", { value: v }, l));
  s.value = value;
  return s;
}
function slider(id: string, min: number, max: number, step: number, value: number, unit = "") {
  const input = h("input", { type: "range", id, min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
  const out = h("output", { for: id, class: "hint small" }, `${value}${unit}`);
  input.addEventListener("input", () => { out.textContent = `${input.value}${unit}`; });
  return { input, row: h("div", { class: "slider" }, input, out) };
}
function check(id: string, label: string, checked: boolean) {
  const input = h("input", { type: "checkbox", id }) as HTMLInputElement;
  input.checked = checked;
  return { input, el: h("label", { class: "check" }, input, label) };
}
const field = (label: string, ...control: (Node | string)[]) => h("label", { class: "lbl" }, label, ...control);
const group = (label: string, ...control: (Node | string)[]) => h("div", { class: "lbl" }, label, ...control);
async function pagesFrom(text: string, file: Loaded): Promise<number[] | undefined> {
  if (!text.trim()) return undefined;
  return [...new Set((await ops.parseRanges(text, file.pages)).flat())].sort((a, b) => a - b);
}

// ---------- 壓縮（一個或多個檔案） ----------
export function compress() {
  let files: Loaded[] = [];
  const level = radios("level", [["low", pr.levelLow], ["medium", pr.levelMedium], ["high", pr.levelHigh]], "medium");
  const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, pr.runCompress) as HTMLButtonElement;
  // 大檔要壓一陣子：顯示進度，可以取消（壓縮在另一個 Worker 執行，取消就直接停掉它）
  const cancelBtn = h("button", { type: "button", class: "btn wide", id: "compressCancel", hidden: "" }, pr.compressCancel) as HTMLButtonElement;
  let worker: ReturnType<typeof createOpsClient> | null = null, cancelled = false;
  cancelBtn.addEventListener("click", () => { cancelled = true; cancelBtn.disabled = true; worker?.terminate(); });
  const start = () => {
    files.forEach(f => ops.drop(f.key));
    files = [];
    app.replaceChildren(dropZone({ multiple: true, onFiles: add }));
  };
  const add = async (picked: File[]) => {
    const loaded = await loadFiles(picked);
    if (!loaded.length) return;
    files.push(...loaded);
    render();
  };
  const render = () => {
    if (!files.length) { start(); return; }
    const more = dropZone({ multiple: true, onFiles: add, note: m.batchHint });
    more.classList.add("compact");
    more.querySelector(".btn")!.firstChild!.textContent = t.addMore;
    let main: HTMLElement;
    if (files.length === 1) {
      const f = files[0];
      const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
      ops.thumbnails(f.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
      const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, ` ${t.pages(f.pages)} · ${fileSize(f.size)}`));
      main = h("div", {}, head, h("div", { class: "preview-box" }, first), more);
      runBtn.textContent = pr.runCompress;
    } else {
      const list = h("div", { class: "file-list" });
      for (const f of files) {
        const canvas = h("canvas", { class: "thumb", "aria-hidden": "true" }) as HTMLCanvasElement;
        const rm = h("button", { type: "button", class: "pg-btn file-rm", title: t.remove, "aria-label": `${t.remove} ${f.name}` }, "×");
        rm.addEventListener("click", () => { ops.drop(f.key); files = files.filter(x => x !== f); render(); });
        list.append(h("div", { class: "file-card", "data-key": String(f.key) }, h("div", { class: "thumb-box" }, canvas),
          h("div", { class: "file-meta" }, h("span", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, `${t.pages(f.pages)} · ${fileSize(f.size)}`)), rm));
        ops.thumbnails(f.key, 160, [0]).then(([th]) => drawThumb(canvas, th)).catch(() => {});
      }
      main = h("div", {}, list, more);
      runBtn.textContent = m.runCompressAll(files.length);
    }
    app.replaceChildren(workspace(main, [h("h2", {}, pr.runCompress), group(pr.level, level.el), runBtn, cancelBtn]));
  };
  runBtn.addEventListener("click", () => run(runBtn, async () => {
    const outputs: Output[] = [];
    let before = 0, after = 0;
    cancelled = false; cancelBtn.disabled = false; cancelBtn.hidden = false;
    revealAtEnd(cancelBtn);
    worker = createOpsClient();
    try {
      for (const [k, f] of files.entries()) {
        if (cancelled) break;
        status(pr.compressProgress(0, k + 1, files.length));
        const bytes = await ops.bytes(f.key);
        const r = await worker.withProgress(p => { if (!cancelled) status(pr.compressProgress(Math.round(p * 100), k + 1, files.length)); })
          .compressBytes(bytes, level.value as "medium");
        before += r.before; after += r.after;
        outputs.push({ name: outName(f.name, "_compressed"), bytes: r.bytes });
      }
    } catch (e) {
      if (!cancelled) throw e;
    } finally { worker.terminate(); worker = null; cancelBtn.hidden = true; }
    if (cancelled) { status(pr.compressCancelled); return; }
    const pct = Math.round((1 - after / before) * 100);
    // 小到四捨五入是 −0%：不說「縮小到」、不打綠勾
    const gained = after < before && pct >= 1;
    const [sb, sa] = sizePair(before, after);
    const summary = files.length > 1 ? m.resultBatch(files.length, sb, sa, Math.max(0, pct))
      : gained ? pr.resultCompressed(sb, sa, pct) : pr.resultNoGain;
    // 只小了不到 5%：照樣給檔案、說小了多少，但用橘色標示「幾乎沒有變小」（不打綠勾，免得以為壓縮有效）
    const warn = !gained ? { title: pr.noGainTitle } : pct < 5 ? { title: pr.littleGainTitle } : undefined;
    showResult(outputs, summary, start, "compressed.zip", warn);
  }).then(() => { if (files.length > 1) runBtn.textContent = m.runCompressAll(files.length); }));
  start();
}

// ---------- 浮水印 ----------
type WmFont = "sans" | "serif" | "kai" | "mono";
/** 用裝置上的系統字型（網站的中文字型檔每個 5–19 MB，浮水印不值得下載） */
const WM_FONTS: Record<WmFont, string> = {
  sans: `system-ui, "Segoe UI", "Noto Sans", "Microsoft JhengHei", "PingFang TC", "Hiragino Sans", "Malgun Gothic", sans-serif`,
  serif: `"Times New Roman", "Noto Serif", PMingLiU, MingLiU, "Songti TC", "Noto Serif CJK TC", "Hiragino Mincho ProN", "Yu Mincho", Batang, serif`,
  kai: `DFKai-SB, BiauKai, "Kaiti TC", "TW-Kai", KaiTi, STKaiti, serif`,
  mono: `Consolas, "Courier New", MingLiU, "Noto Sans Mono CJK TC", monospace`,
};
interface TextStyle { text: string; color: string; font: WmFont; bold: boolean; italic: boolean; pt: number }
/**
 * 文字浮水印由瀏覽器畫成透明 PNG：任何語言都能顯示、不必下載字型。
 * 解析度跟著字級：每 pt 約 4 像素（印出來約 300 dpi），字大也不會糊。回傳圖片與它在頁面上的寬度（pt）。
 */
async function textPng(st: TextStyle): Promise<{ bytes: Uint8Array; widthPt: number }> {
  const px = Math.round(Math.min(600, Math.max(160, st.pt * 4)));
  const font = `${st.italic ? "italic " : ""}${st.bold ? "bold " : ""}${px}px ${WM_FONTS[st.font]}`;
  const lines = st.text.split(/\r?\n/);
  const canvas = document.createElement("canvas");
  let ctx = canvas.getContext("2d")!;
  ctx.font = font;
  const pad = Math.round(px * 0.1), lh = px * 1.25;
  // 斜體的字會往右凸出，多留一點
  const W = Math.ceil(Math.max(1, ...lines.map(l => ctx.measureText(l).width)) + pad * 2 + (st.italic ? px * 0.2 : 0));
  const H = Math.ceil(lh * lines.length + pad * 2);
  // 畫布太大時等比例縮小（瀏覽器畫布有上限）；在頁面上的寬度不變
  const k = Math.min(1, 8000 / W, 8000 / H);
  canvas.width = Math.max(1, Math.round(W * k)); canvas.height = Math.max(1, Math.round(H * k));
  ctx = canvas.getContext("2d")!;
  ctx.scale(k, k);
  ctx.font = font; ctx.fillStyle = st.color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, W / 2, pad + lh * (i + 0.5)));
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/png"));
  return { bytes: new Uint8Array(await blob!.arrayBuffer()), widthPt: (W / px) * st.pt };
}

export function watermark() {
  singleFile((file, restart) => {
    // ----- 文字 -----
    const text = h("textarea", { class: "field", id: "wmText", rows: "2" }) as HTMLTextAreaElement;
    text.value = pr.wmDefault;
    const color = h("input", { type: "color", id: "wmColor", value: "#dc2626" }) as HTMLInputElement;
    const font = select("wmFont", [["sans", pr.fontSans], ["serif", pr.fontSerif], ["kai", pr.fontKai], ["mono", pr.fontMono]], "sans");
    const bold = check("wmBold", pr.wmBold, true), italic = check("wmItalic", pr.wmItalic, false);
    const fontSize = slider("wmFontSize", 8, 200, 2, 60, " pt");
    const textBox = h("div", { class: "wm-group" }, field(pr.wmText, text),
      h("div", { class: "wm-row" }, field(pr.wmFont, font), field(pr.wmColor, h("span", { class: "color" }, color))),
      h("div", { class: "wm-row checks" }, bold.el, italic.el), field(pr.wmFontSize, fontSize.row));
    // ----- 圖片 -----
    const useImg = check("wmUseImage", pr.wmUseImage, false);
    const imgIn = h("input", { type: "file", id: "wmImage", accept: "image/*", class: "field" }) as HTMLInputElement;
    const size = slider("wmSize", 10, 100, 5, 50, "%");
    const imgBox = h("div", { class: "wm-group" }, field(pr.wmImage, imgIn), field(pr.wmSize, size.row));
    imgBox.hidden = true;
    // ----- 外觀 -----
    const opacity = slider("wmOpacity", 5, 100, 5, 30, "%");
    const angle = slider("wmAngle", -90, 90, 5, 45, "°");
    // ----- 位置：九宮格、整頁重複；也可以在預覽上拖曳（自訂位置） -----
    let place: WmPlacement = { position: "center" };
    const GRID: [WmPosition, string][] = [["top-left", pr.posTopLeft], ["top", pr.posTopCenter], ["top-right", pr.posTopRight],
      ["left", pr.posLeft], ["center", pr.posCenter], ["right", pr.posRight],
      ["bottom-left", pr.posBottomLeft], ["bottom", pr.posBottomCenter], ["bottom-right", pr.posBottomRight]];
    const grid = h("div", { class: "pos-grid", id: "wmPos", role: "group", "aria-label": pr.position });
    for (const [v, label] of GRID) {
      const b = h("button", { type: "button", class: "pos-cell", "data-pos": v, title: label, "aria-label": label, "aria-pressed": "false" });
      b.addEventListener("click", () => { place = { position: v }; sync(); paint(); });
      grid.append(b);
    }
    const tile = check("wmTile", pr.posTile, false);
    const gapX = slider("wmGapX", 0, 300, 10, 50, "%"), gapY = slider("wmGapY", 0, 300, 10, 50, "%");
    const stagger = check("wmStagger", pr.wmStagger, true);
    const tileBox = h("div", { class: "wm-group" }, field(pr.wmGapX, gapX.row), field(pr.wmGapY, gapY.row), stagger.el);
    const hint = h("p", { class: "hint small", id: "wmDragHint" }, pr.wmDragHint);
    const placement = (): WmPlacement => tile.input.checked
      ? { position: "tile", gapX: Number(gapX.input.value) / 100, gapY: Number(gapY.input.value) / 100, stagger: stagger.input.checked }
      : place;
    const sync = () => {
      grid.querySelectorAll<HTMLButtonElement>(".pos-cell").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.pos === place.position)));
      grid.hidden = hint.hidden = tile.input.checked;
      tileBox.hidden = !tile.input.checked;
    };
    sync();
    const pagesIn = h("input", { type: "text", class: "field", id: "pages", placeholder: t.rangesHint(file.pages) }) as HTMLInputElement;
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, pr.runWatermark) as HTMLButtonElement;

    // ----- 預覽：第一頁縮圖＋浮水印（位置計算與輸出共用 wm-layout.ts） -----
    const canvas = h("canvas", { class: "thumb big wm-canvas", id: "wmPreview", tabindex: "0", "aria-label": pr.wmDragHint }) as HTMLCanvasElement;
    const pageW = file.sizes[0]?.width || 595;
    let base: ImageData | null = null;
    let stamp: { bytes: Uint8Array; widthPt?: number; bmp: ImageBitmap } | null = null;
    /** 單一浮水印時，它在預覽上的中心與旋轉後的外框（拖曳時判斷有沒有按在浮水印上） */
    let shown: { cx: number; cy: number; bw: number; bh: number } | null = null;
    let token = 0;
    const getStamp = async (): Promise<{ bytes: Uint8Array; widthPt?: number } | null> => {
      if (useImg.input.checked) {
        const f = imgIn.files?.[0];
        if (!f) return null;
        let bytes: Uint8Array = new Uint8Array(await f.arrayBuffer());
        if (!nativeFormat(bytes)) bytes = await toPng(f);
        return { bytes };
      }
      const s = text.value.trim();
      return s ? textPng({ text: s, color: color.value, font: font.value as WmFont, bold: bold.input.checked, italic: italic.input.checked, pt: Number(fontSize.input.value) }) : null;
    };
    const redraw = async () => {
      const my = ++token;
      const got = await getStamp().catch(() => null);
      if (my !== token) return;
      const bmp = got ? await createImageBitmap(new Blob([got.bytes as Uint8Array<ArrayBuffer>])).catch(() => null) : null;
      if (my !== token) { bmp?.close(); return; }
      stamp?.bmp.close();
      stamp = got && bmp ? { ...got, bmp } : null;
      paint();
    };
    const paint = () => {
      if (!base) return;
      const ctx = canvas.getContext("2d")!;
      ctx.putImageData(base, 0, 0);
      shown = null;
      if (!stamp) return;
      const W = canvas.width, H = canvas.height, k = W / pageW;
      const w = (stamp.widthPt ?? pageW * Number(size.input.value) / 100) * k, hh = w * stamp.bmp.height / stamp.bmp.width;
      const deg = Number(angle.input.value), a = deg * Math.PI / 180;
      const p = placement();
      const centers = wmCenters(W, H, w, hh, deg, p);
      ctx.globalAlpha = Number(opacity.input.value) / 100;
      for (const [cx, cy] of centers) {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(-a);
        ctx.drawImage(stamp.bmp, -w / 2, -hh / 2, w, hh); ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (p.position !== "tile" && centers.length) shown = { cx: centers[0][0], cy: centers[0][1], ...rotatedBox(w, hh, deg) };
    };
    ops.thumbnails(file.key, 420, [0]).then(([th]) => {
      drawThumb(canvas, th);
      base = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      paint();
    }).catch(() => {});

    // 拖曳：按在浮水印上就抓著它移動；按在別處就移到那裡
    let grab: { dx: number; dy: number } | null = null;
    const toCanvas = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height];
    };
    const moveTo = (cx: number, cy: number) => {
      const clamp = (v: number) => Math.min(1, Math.max(0, v));
      place = { position: "custom", x: clamp(cx / canvas.width), y: clamp(cy / canvas.height) };
      sync(); paint();
    };
    canvas.addEventListener("pointerdown", e => {
      if (tile.input.checked || !stamp || !base) return;
      const [x, y] = toCanvas(e);
      const s = shown;
      grab = s && Math.abs(x - s.cx) <= s.bw / 2 && Math.abs(y - s.cy) <= s.bh / 2 ? { dx: s.cx - x, dy: s.cy - y } : { dx: 0, dy: 0 };
      moveTo(x + grab.dx, y + grab.dy);
      e.preventDefault();
      // 拖曳中在整個視窗追蹤（拖出預覽圖也跟得上），放開就停止。
      // Firefox 偶爾收不到這次拖曳的 pointerup（之後才在別的按鈕上收到）：移動時已沒按著，也當作放開，
      // 否則移到「加上浮水印」按鈕的途中會把浮水印拖到頁面角落。也不用 setPointerCapture（同樣原因，按鈕的 click 會被搶走）
      const id = e.pointerId;
      const stop = () => {
        grab = null;
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
      };
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        if (!grab || !(ev.buttons & 1)) { stop(); return; }
        const [mx, my] = toCanvas(ev);
        moveTo(mx + grab.dx, my + grab.dy);
      };
      const end = (ev: PointerEvent) => { if (ev.pointerId === id) stop(); };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    });
    // 鍵盤：方向鍵移動 1%（按住 Shift 移動 5%）
    canvas.addEventListener("keydown", e => {
      const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!d[e.key] || tile.input.checked || !shown) return;
      const step = (e.shiftKey ? 0.05 : 0.01);
      moveTo(shown.cx + d[e.key][0] * step * canvas.width, shown.cy + d[e.key][1] * step * canvas.height);
      e.preventDefault();
    });

    useImg.input.addEventListener("change", () => { imgBox.hidden = !useImg.input.checked; textBox.hidden = useImg.input.checked; redraw(); });
    for (const el of [text, color, imgIn, fontSize.input]) el.addEventListener("input", redraw);
    for (const el of [font, imgIn, bold.input, italic.input]) el.addEventListener("change", redraw);
    for (const el of [size.input, opacity.input, angle.input, gapX.input, gapY.input]) el.addEventListener("input", paint);
    for (const el of [tile.input, stagger.input]) el.addEventListener("change", () => { sync(); paint(); });
    redraw();

    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const got = await getStamp();
      if (!got) { status(pr.errNoWatermark, "error"); return; }
      const bytes = await ops.watermark(file.key, {
        image: got.bytes, ...(got.widthPt ? { width: got.widthPt } : { widthRatio: Number(size.input.value) / 100 }),
        opacity: Number(opacity.input.value) / 100, angle: Number(angle.input.value), ...placement(), pages: await pagesFrom(pagesIn.value, file),
      });
      showResult([{ name: outName(file.name, "_watermarked"), bytes }], t.resultPages(file.pages), restart);
    }));
    return {
      main: h("div", { class: "preview-box" }, canvas),
      side: [h("h2", {}, pr.runWatermark), textBox, useImg.el, imgBox, field(pr.wmOpacity, opacity.row), field(pr.wmAngle, angle.row),
        group(pr.position, grid, tile.el), hint, tileBox, field(c.pagesLabel, pagesIn), runBtn],
    };
  });
}

// ---------- 頁碼 ----------
export function pageNumbers() {
  singleFile((file, restart) => {
    // 各語言自己的寫法。拉丁字母用內建 Helvetica；中日韓（「第 1 頁」）執行時下載本站的思源黑體、只嵌入用到的字
    const word: Partial<Record<string, [string, string]>> = { de: ["Seite", "von"], es: ["Página", "de"], fr: ["Page", "sur"], "pt-BR": ["Página", "de"] };
    const [pg, of] = word[locale] ?? ["Page", "of"];
    const cjk: Partial<Record<string, [string, string][]>> = {
      "zh-TW": [["第 {n} 頁", "第 1 頁"], ["第 {n} 頁，共 {total} 頁", "第 1 頁，共 N 頁"]],
      "zh-CN": [["第 {n} 页", "第 1 页"], ["第 {n} 页，共 {total} 页", "第 1 页，共 N 页"]],
      ja: [["{n} ページ", "1 ページ"], ["{n} / {total} ページ", "1 / N ページ"]],
      ko: [["{n}쪽", "1쪽"], ["{n} / {total}쪽", "1 / N쪽"]],
    };
    const fmt = select("pnFormat", [["{n}", "1"], ["{n} / {total}", "1 / N"], ["- {n} -", "- 1 -"], ...(cjk[locale] ?? []),
      [`${pg} {n} ${of} {total}`, `${pg} 1 ${of} N`], [`{n} ${of} {total}`, `1 ${of} N`]], "{n}");
    const fontFor: Partial<Record<string, string>> = { "zh-TW": "TC", "zh-CN": "SC", ja: "JP", ko: "KR" };
    const pos = select("pnPos", [["bottom-center", pr.posBottomCenter], ["bottom-right", pr.posBottomRight], ["bottom-left", pr.posBottomLeft],
      ["top-center", pr.posTopCenter], ["top-right", pr.posTopRight], ["top-left", pr.posTopLeft]], "bottom-center");
    const start = h("input", { type: "number", class: "field", id: "pnStart", value: "1", min: "0", step: "1" }) as HTMLInputElement;
    const size = h("input", { type: "number", class: "field", id: "pnSize", value: "11", min: "6", max: "48", step: "any" }) as HTMLInputElement;
    const skip = check("pnSkip", pr.pnSkipFirst, false);
    const pagesIn = h("input", { type: "text", class: "field", id: "pages", placeholder: t.rangesHint(file.pages) }) as HTMLInputElement;
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, pr.runNumbers) as HTMLButtonElement;
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      let pages = await pagesFrom(pagesIn.value, file) ?? Array.from({ length: file.pages }, (_, i) => i);
      if (skip.input.checked) pages = pages.filter(p => p !== 0);
      let font: Uint8Array | undefined;
      if (/[^\x00-\xff]/.test(fmt.value) && fontFor[locale]) {
        const r = await fetch(`/fonts/NotoSans${fontFor[locale]}-Regular.ttf`);
        if (!r.ok) throw new Error(`font ${r.status}`);
        font = new Uint8Array(await r.arrayBuffer());
      }
      const bytes = await ops.addPageNumbers(file.key, {
        format: fmt.value, position: pos.value as "bottom-center", size: Math.min(48, Math.max(6, Number(size.value) || 11)),
        margin: 28, start: Math.max(0, Math.round(Number(start.value) || 1)), pages, font,
      });
      showResult([{ name: outName(file.name, "_numbered"), bytes }], t.resultPages(file.pages), restart);
    }));
    const grid = h("div", { class: "preview-box" });
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    grid.append(first);
    ops.thumbnails(file.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
    return {
      main: grid,
      side: [h("h2", {}, pr.runNumbers), field(pr.pnFormat, fmt), field(pr.position, pos), h("div", { class: "row" }, field(pr.pnStart, start), field(pr.pnSize, size)),
        skip.el, field(c.pagesLabel, pagesIn), runBtn],
    };
  });
}

// ---------- 加密 ----------
export function protect() {
  singleFile((file, restart) => {
    const pw = h("input", { type: "password", class: "field", id: "pw", autocomplete: "new-password" }) as HTMLInputElement;
    const pw2 = h("input", { type: "password", class: "field", id: "pw2", autocomplete: "new-password" }) as HTMLInputElement;
    const print = check("allowPrint", pr.allowPrint, true), copy = check("allowCopy", pr.allowCopy, true), edit = check("allowEdit", pr.allowEdit, true);
    const err = h("p", { class: "error", id: "pwError", role: "alert" });
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, pr.runProtect) as HTMLButtonElement;
    const validate = () => {
      const msg = /,/.test(pw.value) ? pr.badChars : pw2.value && pw.value !== pw2.value ? pr.mismatch : "";
      err.textContent = msg;
      runBtn.disabled = !pw.value || pw.value !== pw2.value || !!msg;
    };
    pw.addEventListener("input", validate); pw2.addEventListener("input", validate);
    validate();
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const bytes = await ops.protect(file.key, { userPassword: pw.value, allowPrint: print.input.checked, allowCopy: copy.input.checked, allowEdit: edit.input.checked });
      showResult([{ name: outName(file.name, "_protected"), bytes }], pr.protectNote, restart);
    }).then(validate));
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    ops.thumbnails(file.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
    return {
      main: h("div", { class: "preview-box" }, first),
      side: [h("h2", {}, pr.runProtect), field(pr.password, pw), field(pr.confirm, pw2), err, print.el, copy.el, edit.el,
        h("p", { class: "hint small" }, pr.protectNote), runBtn],
    };
  });
}

// ---------- 解除密碼 ----------
/** 加密的檔不能放進一般流程（put 會拒絕），所以自己讀檔 */
export function unlock() {
  const start = () => {
    app.replaceChildren(dropZone({
      multiple: false, onFiles: async ([f]) => {
        if (f.size > MAX_MB * 1048576) { status(ui.tooLarge(mb(f.size), MAX_MB), "error"); return; }
        const bytes = new Uint8Array(await f.arrayBuffer());
        let info: { encrypted: boolean; needsPassword: boolean };
        try { info = await ops.encryption(bytes, f.name); }
        catch (e) { status(errMessage(e), "error"); return; }
        if (!info.encrypted) { status(pr.errNotEncrypted, "error"); return; }
        const pw = h("input", { type: "password", class: "field", id: "pw", autocomplete: "current-password" }) as HTMLInputElement;
        const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, pr.runUnlock) as HTMLButtonElement;
        const go = () => run(runBtn, async () => {
          const out = await ops.unlock(bytes, pw.value);
          // 完成頁寫出頁數（標題已經是「完成！」，副標不再重複）
          let summary = "";
          try { const r = await ops.put(out.slice(), f.name); summary = t.resultPages(r.pages); ops.drop(r.key); } catch { /* 讀不到頁數就不寫 */ }
          showResult([{ name: outName(f.name, "_unlocked"), bytes: out }], summary, start);
        });
        runBtn.addEventListener("click", go);
        pw.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
        const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, ` ${fileSize(f.size)}`));
        const lock = h("div", { class: "lock-art", "aria-hidden": "true" });
        lock.innerHTML = '<svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
        app.replaceChildren(workspace(h("div", {}, head, lock), [h("h2", {}, pr.runUnlock),
          ...(info.needsPassword ? [field(pr.unlockPassword, pw)] : [h("p", { class: "hint" }, pr.noPasswordNeeded)]), runBtn]));
        if (info.needsPassword) pw.focus();
      },
    }));
  };
  start();
}
