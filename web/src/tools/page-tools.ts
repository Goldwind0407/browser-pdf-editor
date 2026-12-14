// 頁面工具：合併、分割、整理、旋轉、刪除頁面。共用 framework.ts 的選檔、縮圖格與結果下載。
import { fileSize, app, dropZone, moveButtons, drawThumb, h, loadFiles, makeSortable, MAX_MB, mb, ops, outName, pageGrid, run, showResult, singleFile, t, workspace, type Grid, type Loaded, type Output } from "./framework";

// ---------- 合併 ----------
/** 一次能合併的總大小：單檔上限的兩倍（電腦 400 MB、手機 120–200 MB） */
const MERGE_LIMIT_MB = MAX_MB * 2;
export function merge() {
  let files: Loaded[] = [];
  const list = h("div", { class: "file-list" });
  const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, t.runMerge) as HTMLButtonElement;
  const count = h("p", { class: "hint" });
  const sizeNote = h("p", { class: "plan warn" });
  sizeNote.hidden = true;

  const refresh = () => {
    const order = [...list.querySelectorAll<HTMLElement>(".file-card")].map(c => Number(c.dataset.key));
    files = order.map(k => files.find(f => f.key === k)!);
    const pages = files.reduce((n, f) => n + f.pages, 0);
    // 合併時所有檔案同時在記憶體裡：加總超過單檔上限先提醒，超過兩倍就請使用者分批（不要等到瀏覽器當掉）
    const total = files.reduce((n, f) => n + f.size, 0);
    const tooBig = total > MERGE_LIMIT_MB * 1048576;
    runBtn.disabled = files.length < 2 || tooBig;
    count.textContent = files.length < 2 ? t.errNeedFiles : `${t.pdfCount(files.length)} · ${t.pages(pages)} · ${fileSize(total)}`;
    sizeNote.hidden = total <= MAX_MB * 1048576;
    sizeNote.className = tooBig ? "plan error" : "plan warn";
    sizeNote.id = "mergeSizeNote";
    sizeNote.textContent = tooBig ? t.mergeTotalTooBig(mb(total), MERGE_LIMIT_MB) : t.mergeTotalWarn(mb(total));
  };

  const addCard = (f: Loaded) => {
    const canvas = h("canvas", { class: "thumb", "aria-hidden": "true" }) as HTMLCanvasElement;
    const rm = h("button", { type: "button", class: "pg-btn file-rm", title: t.remove, "aria-label": `${t.remove} ${f.name}` }, "×");
    const card = h("div", { class: "file-card", draggable: "true", "data-key": String(f.key) },
      h("div", { class: "thumb-box" }, canvas),
      h("div", { class: "file-meta" }, h("span", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, `${t.pages(f.pages)} · ${fileSize(f.size)}`)));
    rm.addEventListener("click", () => { card.remove(); ops.drop(f.key); refresh(); if (!files.length) start(); });
    card.append(h("div", { class: "pg-tools file-tools" }, ...moveButtons(card, ".file-card", f.name, refresh), rm));
    list.append(card);
    ops.thumbnails(f.key, 160, [0]).then(([th]) => drawThumb(canvas, th)).catch(() => {});
  };

  const add = async (picked: File[]) => {
    const loaded = await loadFiles(picked);
    if (!loaded.length) return;
    files.push(...loaded);
    if (!app.querySelector(".tool-work")) {
      const more = dropZone({ multiple: true, onFiles: add });
      more.classList.add("compact");
      more.querySelector(".btn")!.firstChild!.textContent = t.addMore;
      app.replaceChildren(workspace(h("div", {}, list, more), [h("h2", {}, t.runMerge), h("p", { class: "hint small" }, t.dragHint), count, sizeNote, runBtn]));
    }
    loaded.forEach(addCard);
    refresh();
  };

  makeSortable(list, ".file-card", refresh);
  runBtn.addEventListener("click", () => run(runBtn, async () => {
    const bytes = await ops.merge(files.map(f => f.key));
    const pages = files.reduce((n, f) => n + f.pages, 0);
    showResult([{ name: outName(files[0].name, "_merged"), bytes }], t.resultMerged(pages), start);
  }));

  function start() {
    files.forEach(f => ops.drop(f.key));
    files = [];
    list.replaceChildren();
    app.replaceChildren(dropZone({ multiple: true, onFiles: add }));
  }
  start();
}

/** 把縮圖格的狀態轉成 organize 參數 */
function plan(grid: Grid) {
  const kept = grid.ordered().filter(s => !s.deleted);
  return { order: kept.map(s => s.page), rotate: kept.map(s => s.rotate) };
}

export function split() {
  singleFile((file, restart) => {
    const grid = pageGrid(file, {}, () => {});
    const mode = (v: string, label: string, checked = false) => {
      const input = h("input", { type: "radio", name: "mode", value: v }) as HTMLInputElement;
      input.checked = checked;
      return h("label", { class: "choice" }, input, label);
    };
    // 預設分成前後兩半；後半只有一頁時寫「3」，不寫「3-3」
    const half = Math.ceil(file.pages / 2), part = (a: number, b: number) => a === b ? `${a}` : `${a}-${b}`;
    const ranges = h("input", { type: "text", class: "field", id: "ranges", value: file.pages > 1 ? `${part(1, half)}, ${part(half + 1, file.pages)}` : "1", placeholder: t.rangesHint(file.pages), inputmode: "text" }) as HTMLInputElement;
    const rangesBox = h("label", { class: "lbl" }, t.rangesLabel, ranges, h("span", { class: "hint small" }, t.rangesHint(file.pages)));
    const modes = h("div", { class: "choices" }, mode("ranges", t.splitByRanges, true), mode("every", t.splitEvery));
    modes.addEventListener("change", () => { rangesBox.hidden = (modes.querySelector("input:checked") as HTMLInputElement).value !== "ranges"; });
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, t.runSplit) as HTMLButtonElement;
    // 倒序範圍（5-2）是刻意支援的：打出來時在欄位下說明，不會以為打錯
    const note = h("p", { class: "field-note", id: "rangesNote", hidden: "" });
    const checkReverse = () => {
      const m = [...ranges.value.matchAll(/(\d+)\s*[-–~]\s*(\d+)/g)].find(x => Number(x[1]) > Number(x[2]));
      note.textContent = m ? t.reverseRange(m[0].replace(/\s+/g, ""), Number(m[1]), Number(m[2])) : "";
      note.hidden = !m;
    };
    ranges.addEventListener("input", checkReverse);
    ranges.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); runBtn.click(); } });
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const every = (modes.querySelector("input:checked") as HTMLInputElement).value === "every";
      let outputs: Output[];
      if (every) {
        const parts = await ops.splitEvery(file.key);
        const width = String(parts.length).length;
        outputs = parts.map((bytes, i) => ({ name: outName(file.name, `_${String(i + 1).padStart(width, "0")}`), bytes }));
      } else {
        const groups = await ops.parseRanges(ranges.value, file.pages);
        const parts = await ops.split(file.key, groups);
        outputs = parts.map((bytes, i) => {
          const g = groups[i];
          return { name: outName(file.name, g.length === 1 ? `_p${g[0] + 1}` : `_p${g[0] + 1}-${g[g.length - 1] + 1}`), bytes };
        });
        // 同名（同一範圍出現兩次）時加序號
        const seen = new Map<string, number>();
        for (const o of outputs) { const n = seen.get(o.name) ?? 0; seen.set(o.name, n + 1); if (n) o.name = o.name.replace(/\.pdf$/, `(${n + 1}).pdf`); }
      }
      showResult(outputs, t.resultFiles(outputs.length), restart, file.name.replace(/\.pdf$/i, "") + ".zip");
    }));
    return { main: grid.el, side: [h("h2", {}, t.runSplit), modes, rangesBox, note, runBtn], grid };
  });
}

function pageTool(kind: "organize" | "rotate" | "delete") {
  singleFile((file, restart) => {
    const info = h("p", { class: "hint", id: "pageInfo" });
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, kind === "organize" ? t.runOrganize : kind === "rotate" ? t.runRotate : t.runDelete) as HTMLButtonElement;
    const update = () => {
      const p = plan(grid);
      const removed = file.pages - p.order.length;
      if (kind === "rotate") { runBtn.disabled = p.rotate.every(r => !r); info.textContent = ""; return; }
      runBtn.disabled = !p.order.length || (kind === "delete" && !removed);
      info.textContent = !p.order.length ? t.keepOne : kind === "delete" || removed ? t.deletingCount(removed, file.pages) : t.dragHint;
      info.classList.toggle("error", !p.order.length);
    };
    const grid = pageGrid(file, kind === "organize" ? { reorder: true, rotate: true, remove: true } : kind === "rotate" ? { rotate: true } : { toggleDelete: true }, () => update());
    const side: HTMLElement[] = [h("h2", {}, runBtn.textContent!)];
    if (kind === "delete") side.push(h("p", { class: "hint small" }, t.deleteHint));
    if (kind !== "delete") {
      const l = h("button", { type: "button", class: "btn", id: "rotAllL" }, t.rotateAllLeft);
      const r = h("button", { type: "button", class: "btn", id: "rotAllR" }, t.rotateAllRight);
      l.addEventListener("click", () => grid.rotateAll(-90));
      r.addEventListener("click", () => grid.rotateAll(90));
      side.push(h("div", { class: "row" }, l, r));
    }
    side.push(info, runBtn);
    runBtn.addEventListener("click", () => run(runBtn, async () => {
      const p = plan(grid);
      const bytes = await ops.organize(file.key, p.order, p.rotate);
      const suffix = kind === "organize" ? "_organized" : kind === "rotate" ? "_rotated" : "_edited";
      showResult([{ name: outName(file.name, suffix), bytes }], t.resultPages(p.order.length), restart);
    }));
    update();
    return { main: grid.el, side, grid };
  });
}

export const organize = () => pageTool("organize");
export const rotate = () => pageTool("rotate");
export const deletePages = () => pageTool("delete");
