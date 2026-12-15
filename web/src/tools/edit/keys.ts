/** 編輯器：快捷鍵 */
import { reload } from "./file";
import { S } from "./state";
import { h, t } from "./ui";

// ---------------- 快捷鍵 ----------------
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const goPage = (i: number) => { if (i >= 0 && i < S.pageCount && i !== S.pageIndex) { S.pageIndex = i; S.selected = null; reload(t.loadingPage); } };
let keysDlg: HTMLDialogElement | null = null;
export function showKeys() {
  if (!keysDlg) {
    const c = IS_MAC ? "⌘" : "Ctrl";
    const rows: [string, keyof typeof t.keyDesc][] = [
      [`${c}+Z`, "undo"], [`${c}+Y · ${c}+Shift+Z`, "redo"], [`${c}+F`, "find"], [`${c}+H`, "replace"],
      [`${c}+＋ · ${c}+−`, "zoom"], [`${c}+0`, "fit"], ["PageUp · PageDown", "page"], ["Home · End", "pageEnds"],
      ["1 – 9", "tools"], ["Delete", "delete"], ["← ↑ → ↓", "nudge"], ["Esc", "escape"], ["?", "help"],
    ];
    keysDlg = h("dialog", { class: "fb-dialog keys-dialog", id: "keysDialog", "aria-labelledby": "keysTitle" }) as HTMLDialogElement;
    const body = h("div", { class: "fb-body" });
    const close = h("button", { type: "button", class: "fb-close", "aria-label": t.findClose }, "×");
    close.addEventListener("click", () => keysDlg!.close());
    const table = h("table", { class: "keys-table" });
    for (const [k, d] of rows) {
      const tr = h("tr");
      const th = h("th");
      th.append(...k.split(" · ").flatMap((part, n) => [...(n ? [" "] : []), h("kbd", {}, part)]));
      tr.append(th, h("td", {}, t.keyDesc[d]));
      table.append(tr);
    }
    body.append(close, h("h2", { id: "keysTitle" }, t.keys.replace(/\s*[（(]\?[)）]$/, "")), table);
    keysDlg.append(body);
    keysDlg.addEventListener("click", (e) => { if (e.target === keysDlg) keysDlg!.close(); });
    document.body.append(keysDlg);
  }
  keysDlg.showModal();
}
