// 處理工具：壓縮、浮水印、頁碼、加密、解除密碼。
import { app, c, drawThumb, dropZone, errMessage, h, loadFiles, locale, MAX_MB, mb, ops, outName, pr, run, showResult, singleFile, status, t, ui, workspace, type Loaded, type Output } from "./framework";
import { nativeFormat, toPng } from "./img-util";
import { MORE_UI } from "../i18n/more-ui";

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
      const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, ` ${t.pages(f.pages)} · ${mb(f.size)} MB`));
      main = h("div", {}, head, h("div", { class: "preview-box" }, first), more);
      runBtn.textContent = pr.runCompress;
    } else {
      const list = h("div", { class: "file-list" });
      for (const f of files) {
        const canvas = h("canvas", { class: "thumb", "aria-hidden": "true" }) as HTMLCanvasElement;
        const rm = h("button", { type: "button", class: "pg-btn file-rm", title: t.remove, "aria-label": `${t.remove} ${f.name}` }, "×");
        rm.addEventListener("click", () => { ops.drop(f.key); files = files.filter(x => x !== f); render(); });
        list.append(h("div", { class: "file-card", "data-key": String(f.key) }, h("div", { class: "thumb-box" }, canvas),
          h("div", { class: "file-meta" }, h("span", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, `${t.pages(f.pages)} · ${mb(f.size)} MB`)), rm));
        ops.thumbnails(f.key, 160, [0]).then(([th]) => drawThumb(canvas, th)).catch(() => {});
      }
      main = h("div", {}, list, more);
      runBtn.textContent = m.runCompressAll(files.length);
    }
    app.replaceChildren(workspace(main, [h("h2", {}, pr.runCompress), group(pr.level, level.el), runBtn]));
  };
  runBtn.addEventListener("click", () => run(runBtn, async () => {
    const outputs: Output[] = [];
    let before = 0, after = 0;
    for (const f of files) {
      const r = await ops.compress(f.key, level.value as "medium");
      before += r.before; after += r.after;
      outputs.push({ name: outName(f.name, "_compressed"), bytes: r.bytes });
    }
    const pct = Math.round((1 - after / before) * 100);
    const summary = files.length > 1 ? m.resultBatch(files.length, mb(before), mb(after), Math.max(0, pct))
      : after < before ? pr.resultCompressed(mb(before), mb(after), pct) : pr.resultNoGain;
    showResult(outputs, summary, start, "compressed.zip");
  }).then(() => { if (files.length > 1) runBtn.textContent = m.runCompressAll(files.length); }));
  start();
}

// ---------- 浮水印 ----------
/** 文字浮水印由瀏覽器畫成透明 PNG：任何語言都能顯示、不必下載字型 */
async function textPng(text: string, color: string): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `bold 160px system-ui, "Segoe UI", "Noto Sans", "Microsoft JhengHei", "PingFang TC", "Hiragino Sans", "Malgun Gothic", sans-serif`;
  ctx.font = font;
  const m = ctx.measureText(text);
  canvas.width = Math.max(1, Math.ceil(m.width) + 24);
  canvas.height = 200;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 12, 100);
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, "image/png"));
  return new Uint8Array(await blob!.arrayBuffer());
}

export function watermark() {
  singleFile((file, restart) => {
    const text = h("input", { type: "text", class: "field", id: "wmText", value: pr.wmDefault }) as HTMLInputElement;
    const color = h("input", { type: "color", id: "wmColor", value: "#dc2626" }) as HTMLInputElement;
    const useImg = check("wmUseImage", pr.wmUseImage, false);
    const imgIn = h("input", { type: "file", id: "wmImage", accept: "image/*", class: "field" }) as HTMLInputElement;
    const imgBox = field(pr.wmImage, imgIn); imgBox.hidden = true;
    const textBox = h("div", {}, field(pr.wmText, text), field(pr.wmColor, h("span", { class: "color" }, color)));
    const size = slider("wmSize", 10, 100, 5, 50, "%");
    const opacity = slider("wmOpacity", 5, 100, 5, 30, "%");
    const angle = slider("wmAngle", -90, 90, 5, 45, "°");
    const pos = select("wmPos", [["center", pr.posCenter], ["tile", pr.posTile], ["top", pr.posTopCenter], ["bottom", pr.posBottomCenter]], "center");
    const pagesIn = h("input", { type: "text", class: "field", id: "pages", placeholder: t.rangesHint(file.pages) }) as HTMLInputElement;
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, pr.runWatermark) as HTMLButtonElement;

    // 預覽：第一頁縮圖＋浮水印（幾何與 process.ts 相同）
    const canvas = h("canvas", { class: "thumb big", id: "wmPreview", "aria-hidden": "true" }) as HTMLCanvasElement;
    let base: ImageData | null = null;
    let stamp: { bytes: Uint8Array; bmp: ImageBitmap } | null = null;
    let token = 0;
    const getStamp = async (): Promise<Uint8Array | null> => {
      if (useImg.input.checked) {
        const f = imgIn.files?.[0];
        if (!f) return null;
        let bytes: Uint8Array = new Uint8Array(await f.arrayBuffer());
        if (!nativeFormat(bytes)) bytes = await toPng(f);
        return bytes;
      }
      return text.value.trim() ? textPng(text.value.trim(), color.value) : null;
    };
    const redraw = async () => {
      const my = ++token;
      const bytes = await getStamp().catch(() => null);
      if (my !== token) return;
      stamp?.bmp.close();
      stamp = bytes ? { bytes, bmp: await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>])) } : null;
      paint();
    };
    const paint = () => {
      if (!base) return;
      const ctx = canvas.getContext("2d")!;
      ctx.putImageData(base, 0, 0);
      if (!stamp) return;
      const W = canvas.width, H = canvas.height;
      const w = W * Number(size.input.value) / 100, hh = w * stamp.bmp.height / stamp.bmp.width;
      const a = Number(angle.input.value) * Math.PI / 180;
      const draw = (cx: number, cyFromBottom: number) => {
        ctx.save(); ctx.translate(cx, H - cyFromBottom); ctx.rotate(-a);
        ctx.drawImage(stamp!.bmp, -w / 2, -hh / 2, w, hh); ctx.restore();
      };
      ctx.globalAlpha = Number(opacity.input.value) / 100;
      if (pos.value === "tile") {
        const sx = w * 1.6, sy = Math.max(hh * 3, w * 0.8);
        for (let y = sy / 2, row = 0; y < H + sy; y += sy, row++) for (let x = row % 2 ? sx / 2 : 0; x < W + sx; x += sx) draw(x, y);
      } else {
        const m = Math.min(W, H) * 0.06;
        draw(W / 2, pos.value === "top" ? H - m - hh / 2 : pos.value === "bottom" ? m + hh / 2 : H / 2);
      }
      ctx.globalAlpha = 1;
    };
    ops.thumbnails(file.key, 420, [0]).then(([th]) => {
      drawThumb(canvas, th);
      base = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      paint();
    }).catch(() => {});
    useImg.input.addEventListener("change", () => { imgBox.hidden = !useImg.input.checked; textBox.hidden = useImg.input.checked; redraw(); });
    for (const el of [text, color, imgIn]) el.addEventListener("input", redraw);
    imgIn.addEventListener("change", redraw);
    for (const el of [size.input, opacity.input, angle.input, pos]) el.addEventListener("input", paint);
    pos.addEventListener("change", paint);
    redraw();

    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const image = await getStamp();
      if (!image) { status(pr.errNoWatermark, "error"); return; }
      const bytes = await ops.watermark(file.key, {
        image, widthRatio: Number(size.input.value) / 100, opacity: Number(opacity.input.value) / 100,
        angle: Number(angle.input.value), position: pos.value as "center", pages: await pagesFrom(pagesIn.value, file),
      });
      showResult([{ name: outName(file.name, "_watermarked"), bytes }], t.resultPages(file.pages), restart);
    }));
    return {
      main: h("div", { class: "preview-box" }, canvas),
      side: [h("h2", {}, pr.runWatermark), textBox, useImg.el, imgBox, field(pr.wmSize, size.row), field(pr.wmOpacity, opacity.row),
        field(pr.wmAngle, angle.row), field(pr.position, pos), field(c.pagesLabel, pagesIn), runBtn],
    };
  });
}

// ---------- 頁碼 ----------
export function pageNumbers() {
  singleFile((file, restart) => {
    const fmt = select("pnFormat", [["{n}", "1"], ["{n} / {total}", "1 / N"], ["- {n} -", "- 1 -"], ["Page {n} of {total}", "Page 1 of N"], ["{n} of {total}", "1 of N"]], "{n}");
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
      const bytes = await ops.addPageNumbers(file.key, {
        format: fmt.value, position: pos.value as "bottom-center", size: Math.min(48, Math.max(6, Number(size.value) || 11)),
        margin: 28, start: Math.max(0, Math.round(Number(start.value) || 1)), pages,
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
          showResult([{ name: outName(f.name, "_unlocked"), bytes: out }], t.done, start);
        });
        runBtn.addEventListener("click", go);
        pw.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
        const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, ` ${mb(f.size)} MB`));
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
