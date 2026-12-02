// 頁面工具：合併、分割、整理、旋轉、刪除頁面。共用 framework.ts 的選檔、縮圖格與結果下載。
import { dropZone, drawThumb, h, loadFiles, makeSortable, mb, ops, outName, pageGrid, resultPanel, run, status, t, type Loaded, type Output } from "./framework";

const app = document.getElementById("app") as HTMLDivElement;

/** 工作區：左邊主要內容、右邊選項與執行按鈕 */
function workspace(main: HTMLElement, side: HTMLElement[]) {
  return h("div", { class: "tool-work" }, h("div", { class: "tool-main" }, main), h("aside", { class: "tool-side panel" }, ...side));
}

function showResult(outputs: Output[], summary: string, restart: () => void, zipName?: string) {
  app.replaceChildren(resultPanel(outputs, summary, restart, zipName));
  status(t.done, "ok");
  setTimeout(() => status(""), 2500);
}

// ---------- 合併 ----------
export function merge() {
  let files: Loaded[] = [];
  const list = h("div", { class: "file-list" });
  const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, t.runMerge) as HTMLButtonElement;
  const count = h("p", { class: "hint" });

  const refresh = () => {
    const order = [...list.querySelectorAll<HTMLElement>(".file-card")].map(c => Number(c.dataset.key));
    files = order.map(k => files.find(f => f.key === k)!);
    runBtn.disabled = files.length < 2;
    const pages = files.reduce((n, f) => n + f.pages, 0);
    count.textContent = files.length < 2 ? t.errNeedFiles : `${files.length} PDF · ${t.pages(pages)}`;
  };

  const addCard = (f: Loaded) => {
    const canvas = h("canvas", { class: "thumb", "aria-hidden": "true" }) as HTMLCanvasElement;
    const rm = h("button", { type: "button", class: "pg-btn file-rm", title: t.remove, "aria-label": `${t.remove} ${f.name}` }, "×");
    const card = h("div", { class: "file-card", draggable: "true", "data-key": String(f.key) },
      h("div", { class: "thumb-box" }, canvas),
      h("div", { class: "file-meta" }, h("span", { class: "file-name", title: f.name }, f.name), h("span", { class: "hint small" }, `${t.pages(f.pages)} · ${mb(f.size)} MB`)),
      rm);
    rm.addEventListener("click", () => { card.remove(); ops.drop(f.key); refresh(); if (!files.length) start(); });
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
      app.replaceChildren(workspace(h("div", {}, list, more), [h("h2", {}, t.runMerge), h("p", { class: "hint small" }, t.dragHint), count, runBtn]));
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

// ---------- 單一檔案的工具（分割、整理、旋轉、刪除） ----------
type Grid = ReturnType<typeof pageGrid>;
function singleFile(setup: (file: Loaded, restart: () => void) => { main: HTMLElement; side: HTMLElement[]; grid?: Grid }) {
  let current: Loaded | null = null;
  let grid: Grid | undefined;
  const start = () => {
    grid?.dispose(); grid = undefined;
    if (current) ops.drop(current.key);
    current = null;
    app.replaceChildren(dropZone({
      multiple: false, onFiles: async (picked) => {
        const [file] = await loadFiles(picked);
        if (!file) return;
        current = file;
        const parts = setup(file, start);
        grid = parts.grid;
        const head = h("div", { class: "file-head" }, h("strong", { class: "file-name", title: file.name }, file.name), h("span", { class: "hint small" }, ` ${t.pages(file.pages)} · ${mb(file.size)} MB`));
        app.replaceChildren(workspace(h("div", {}, head, parts.main), parts.side));
      },
    }));
  };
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
    const ranges = h("input", { type: "text", class: "field", id: "ranges", value: file.pages > 1 ? `1-${Math.ceil(file.pages / 2)}, ${Math.ceil(file.pages / 2) + 1}-${file.pages}` : "1", placeholder: t.rangesHint(file.pages), inputmode: "text" }) as HTMLInputElement;
    const rangesBox = h("label", { class: "lbl" }, t.rangesLabel, ranges, h("span", { class: "hint small" }, t.rangesHint(file.pages)));
    const modes = h("div", { class: "choices" }, mode("ranges", t.splitByRanges, true), mode("every", t.splitEvery));
    modes.addEventListener("change", () => { rangesBox.hidden = (modes.querySelector("input:checked") as HTMLInputElement).value !== "ranges"; });
    const runBtn = h("button", { type: "button", class: "btn primary big wide", id: "run" }, t.runSplit) as HTMLButtonElement;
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
    return { main: grid.el, side: [h("h2", {}, t.runSplit), modes, rangesBox, runBtn], grid };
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
