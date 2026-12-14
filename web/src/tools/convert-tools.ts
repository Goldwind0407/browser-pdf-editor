// 轉換工具：圖片轉 PDF、PDF 轉 JPG／PNG、PDF 轉 Word、PDF 轉 Excel。
import { jpegOrientation } from "../core/exif";
import { nativeFormat, toPng } from "./img-util";
import { EngineCallError } from "../core/client";
import { fileSize, app, c, drawThumb, dropZone, h, makeSortable, MAX_MB, mb, ops, pageGrid, run, showResult, singleFile, status, t, ui, workspace, type Output } from "./framework";

// ---------- 圖片轉 PDF ----------
interface Picked { id: number; name: string; bytes: Uint8Array; orientation: number; url: string }

export function imagesToPdf() {
  let items: Picked[] = [];
  let nextId = 1;
  const list = h("div", { class: "file-list" });
  const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, c.runToPdf) as HTMLButtonElement;
  const count = h("p", { class: "hint" });
  const select = (id: string, label: string, options: [string, string][], value: string) => {
    const s = h("select", { class: "field", id }) as HTMLSelectElement;
    for (const [v, l] of options) s.append(h("option", { value: v }, l));
    s.value = value;
    return { box: h("label", { class: "lbl" }, label, s), el: s };
  };
  const size = select("pageSize", c.pageSize, [["fit", c.sizeFit], ["a4", c.sizeA4], ["letter", c.sizeLetter]], "fit");
  const orient = select("orient", c.orientation, [["auto", c.orientAuto], ["portrait", c.orientPortrait], ["landscape", c.orientLandscape]], "auto");
  const margin = select("margin", c.margin, [["0", c.marginNone], ["20", c.marginSmall], ["40", c.marginBig]], "0");
  // 「與圖片相同」時方向欄變灰：在下方說明為什麼
  const orientNote = h("span", { class: "field-note", id: "orientNote" }, c.orientFitNote);
  orient.box.append(orientNote);
  const syncOrient = () => { orient.el.disabled = size.el.value === "fit"; orientNote.hidden = !orient.el.disabled; };
  size.el.addEventListener("change", syncOrient);
  syncOrient();

  const refresh = () => {
    const order = [...list.querySelectorAll<HTMLElement>(".file-card")].map(el => Number(el.dataset.id));
    items = order.map(id => items.find(p => p.id === id)!);
    runBtn.disabled = !items.length;
    count.textContent = t.pages(items.length);
  };

  const addCard = (p: Picked) => {
    const rm = h("button", { type: "button", class: "pg-btn file-rm", title: t.remove, "aria-label": `${t.remove} ${p.name}` }, "×");
    const img = h("img", { class: "thumb", src: p.url, alt: "", loading: "lazy" });
    const card = h("div", { class: "file-card", draggable: "true", "data-id": String(p.id) },
      h("div", { class: "thumb-box" }, img),
      h("div", { class: "file-meta" }, h("span", { class: "file-name", title: p.name }, p.name), h("span", { class: "hint small" }, `${fileSize(p.bytes.length)}`)),
      rm);
    img.draggable = false;
    rm.addEventListener("click", () => { card.remove(); URL.revokeObjectURL(p.url); refresh(); if (!items.length) start(); });
    list.append(card);
  };

  const add = async (files: File[]) => {
    const added: Picked[] = [];
    for (const f of files) {
      if (f.size > MAX_MB * 1048576) { status(ui.tooLarge(mb(f.size), MAX_MB), "error"); continue; }
      try {
        let bytes: Uint8Array = new Uint8Array(await f.arrayBuffer());
        if (!nativeFormat(bytes)) bytes = await toPng(f);
        added.push({ id: nextId++, name: f.name, bytes, orientation: jpegOrientation(bytes), url: URL.createObjectURL(f) });
      } catch {
        status(c.errNotImage(f.name), "error");
      }
    }
    if (!added.length) return;
    items.push(...added);
    if (!app.querySelector(".tool-work")) {
      const more = dropZone({ multiple: true, accept: "image/*", label: t.addMore, title: c.dropImages, onFiles: add });
      more.classList.add("compact");
      app.replaceChildren(workspace(h("div", {}, list, more), [h("h2", {}, c.runToPdf), h("p", { class: "hint small" }, t.dragHint), size.box, orient.box, margin.box, count, runBtn]));
    }
    added.forEach(addCard);
    refresh();
  };

  makeSortable(list, ".file-card", refresh);
  runBtn.addEventListener("click", () => run(runBtn, async () => {
    try {
      const bytes = await ops.imagesToPdf(items.map(p => ({ bytes: p.bytes, name: p.name, orientation: p.orientation })),
        { pageSize: size.el.value as "fit", orientation: orient.el.value as "auto", margin: Number(margin.el.value) });
      // 多張圖：用第一張的檔名加張數（例如「IMG_0412_+3.pdf」），不再一律叫 images.pdf，避免下載時互相覆蓋
      const first = items[0].name.replace(/\.[^.]+$/, "");
      const base = items.length === 1 ? first : `${first}_+${items.length - 1}`;
      showResult([{ name: `${base}.pdf`, bytes }], t.resultPages(items.length), start);
    } catch (err) {
      if (err instanceof EngineCallError && err.code === "not-image") {
        // 標出讀不了的那張
        const bad = items[Number(err.detail.index)];
        if (bad) list.querySelector(`[data-id="${bad.id}"]`)?.classList.add("bad");
      }
      throw err;
    }
  }));

  function start() {
    items.forEach(p => URL.revokeObjectURL(p.url));
    items = [];
    list.replaceChildren();
    app.replaceChildren(dropZone({ multiple: true, accept: "image/*", label: c.chooseImages, title: c.dropImages, note: c.imageNote, onFiles: add }));
  }
  start();
}

// ---------- PDF 轉圖片 ----------
export function pdfToImages() {
  singleFile((file, restart) => {
    const grid = pageGrid(file, {}, () => {});
    const radio = (v: string, label: string, checked = false) => {
      const input = h("input", { type: "radio", name: "format", value: v }) as HTMLInputElement;
      input.checked = checked;
      return h("label", { class: "choice" }, input, label);
    };
    const formats = h("div", { class: "choices", role: "radiogroup", "aria-label": c.format }, radio("jpg", "JPG", true), radio("png", "PNG"));
    const dpi = h("select", { class: "field", id: "dpi" }) as HTMLSelectElement;
    for (const [v, l] of [["96", c.qNormal], ["150", c.qHigh], ["300", c.qMax]]) dpi.append(h("option", { value: v }, l));
    dpi.value = "150";
    const pagesIn = h("input", { type: "text", class: "field", id: "pages", placeholder: t.rangesHint(file.pages) }) as HTMLInputElement;
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, c.runToImages) as HTMLButtonElement;
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const format = (formats.querySelector("input:checked") as HTMLInputElement).value as "jpg" | "png";
      const pages = pagesIn.value.trim()
        ? [...new Set((await ops.parseRanges(pagesIn.value, file.pages)).flat())]
        : Array.from({ length: file.pages }, (_, i) => i);
      const base = file.name.replace(/\.pdf$/i, "");
      const width = String(file.pages).length;
      const outputs: Output[] = [];
      for (let i = 0; i < pages.length; i += 4) {
        runBtn.textContent = c.progress(i, pages.length);
        const imgs = await ops.renderImages(file.key, pages.slice(i, i + 4), { format, dpi: Number(dpi.value), quality: 88 });
        for (const im of imgs) outputs.push({ name: `${base}_p${String(im.page + 1).padStart(width, "0")}.${format}`, bytes: im.bytes, type: format === "png" ? "image/png" : "image/jpeg" });
      }
      showResult(outputs, c.resultImages(outputs.length), restart, `${base}_images.zip`);
    }));
    return {
      main: grid.el, grid,
      side: [h("h2", {}, c.runToImages), h("div", { class: "lbl" }, c.format, formats), h("label", { class: "lbl" }, c.quality, dpi),
        h("label", { class: "lbl" }, c.pagesLabel, pagesIn), runBtn],
    };
  });
}

/** 掃描檔（沒有文字）轉 Word／Excel：不打綠勾，主要按鈕換成「先用 OCR 辨識文字」（帶著同一個 PDF 過去） */
const SCAN_WARN = () => ({ title: t.noTextTitle, action: { label: t.ocrFirst, slug: "ocr-pdf" } });

// ---------- PDF 轉 Word ----------
export function pdfToWord() {
  singleFile((file, restart) => {
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    ops.thumbnails(file.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, c.runToWord) as HTMLButtonElement;
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const base = file.name.replace(/\.pdf$/i, "");
      const r = await ops.pdfToDocx(file.key, base);
      showResult([{ name: `${base}.docx`, bytes: r.bytes, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }],
        r.chars ? c.resultWord(r.pages) : c.warnNoText, restart, undefined, r.chars ? undefined : SCAN_WARN());
    }));
    return { main: h("div", { class: "preview-box" }, first), side: [h("h2", {}, c.runToWord), h("p", { class: "callout", id: "wordNote", role: "note" }, c.wordNote), runBtn] };
  });
}


// ---------- PDF 轉 Excel ----------
export function pdfToExcel() {
  singleFile((file, restart) => {
    const first = h("canvas", { class: "thumb big", "aria-hidden": "true" }) as HTMLCanvasElement;
    ops.thumbnails(file.key, 360, [0]).then(([th]) => drawThumb(first, th)).catch(() => {});
    const radio = (v: string, label: string, checked = false) => {
      const input = h("input", { type: "radio", name: "sheetMode", value: v }) as HTMLInputElement;
      input.checked = checked;
      return h("label", { class: "choice" }, input, label);
    };
    const modes = h("div", { class: "choices", role: "radiogroup", "aria-label": c.sheetMode },
      radio("single", c.sheetSingle, true), radio("perPage", c.sheetPerPage));
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, c.runToExcel) as HTMLButtonElement;
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const base = file.name.replace(/\.pdf$/i, "");
      const mode = (modes.querySelector("input:checked") as HTMLInputElement).value as "single" | "perPage";
      const r = await ops.pdfToXlsx(file.key, { mode, pageName: c.pageSheet, sheetName: base });
      showResult([{ name: `${base}.xlsx`, bytes: r.bytes, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
        r.chars ? c.resultExcel(r.pages, r.rows) : c.warnNoTextExcel, restart, undefined, r.chars ? undefined : SCAN_WARN());
    }));
    return {
      main: h("div", { class: "preview-box" }, first),
      side: [h("h2", {}, c.runToExcel), h("div", { class: "lbl" }, c.sheetMode, modes),
        h("p", { class: "callout", id: "excelNote", role: "note" }, c.excelNote), runBtn],
    };
  });
}
