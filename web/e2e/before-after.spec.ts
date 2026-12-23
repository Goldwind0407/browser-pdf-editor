// 首頁「直接改 PDF 裡的字」那張比較圖（只在 chromium、SHOTS=1 時執行）：
//   SHOTS=1 npx playwright test e2e/before-after.spec.ts --project=chromium
// 輸出 public/img/before-after-<語言>.webp（品質 0.9：和 PNG 看不出差別，大小不到一半）。三格都是真的檔案畫出來的：
//   原本（虛構的報價單，明體、隔行底色）／常見做法（蓋白框再用 Helvetica 打字）／本站（在網站上實際改字、下載的檔案）
import { test, expect } from "./test";
import path from "node:path";
import fs from "node:fs";
import * as mupdf from "mupdf";

const WEB = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const OUT = path.join(WEB, "public", "img");

test.skip(({ browserName }) => browserName !== "chromium" || !process.env.SHOTS, "SHOTS=1 才在 chromium 產生");
test.use({ deviceScaleFactor: 2 }); // 高解析度螢幕也清楚

type Invoice = { rows: [string, string, string][]; from: string; to: string; font: string };
const INVOICES: Record<"zh-TW" | "zh-CN" | "en", Invoice> = {
  "zh-TW": { rows: [["菜單排版與印刷檔", "2", "NT$6,800"], ["網站主視覺插畫", "3", "NT$9,150"]], from: "NT$9,150", to: "NT$10,150", font: "NotoSerifTC-Regular.ttf" },
  "zh-CN": { rows: [["菜单排版与印刷文件", "2", "¥6,800"], ["网站主视觉插画", "3", "¥9,150"]], from: "¥9,150", to: "¥10,150", font: "NotoSansSC-Regular.ttf" },
  en: { rows: [["Menu layout & print files", "2", "$6,800"], ["Website illustration", "3", "$9,150"]], from: "$9,150", to: "$10,150", font: "NotoSerifTC-Regular.ttf" },
};
// 每種語言的標籤：原本／常見做法（缺點）／本站（優點）
const LABELS: Record<string, { variant: keyof typeof INVOICES; orig: string; bad: string; badNote: string; good: string; goodNote: string }> = {
  en: { variant: "en", orig: "Original", bad: "Typical editor: white box + new text", badNote: "Different font, size and position — and the box shows", good: "SameFontPDF: the text itself is changed", goodNote: "Same font, same position — no trace of the edit" },
  "zh-TW": { variant: "zh-TW", orig: "原本", bad: "常見做法：蓋一塊白框再打字", badNote: "字型、大小、位置都不一樣，還看得到白框", good: "SameFontPDF：直接改原本的字", goodNote: "同一套字型、同樣的位置，看不出改過" },
  "zh-CN": { variant: "zh-CN", orig: "原本", bad: "常见做法：盖一块白框再打字", badNote: "字体、大小、位置都不一样，还看得到白框", good: "SameFontPDF：直接改原本的字", goodNote: "同一套字体、同样的位置，看不出改过" },
  ja: { variant: "en", orig: "元の PDF", bad: "よくある方法：白い枠で隠して上から入力", badNote: "フォント・サイズ・位置が違い、白い枠も見える", good: "SameFontPDF：元の文字そのものを変更", goodNote: "同じフォント・同じ位置。編集の跡が残らない" },
  ko: { variant: "en", orig: "원본", bad: "흔한 방식: 흰 상자로 가리고 새로 입력", badNote: "글꼴·크기·위치가 다르고 흰 상자가 보임", good: "SameFontPDF: 원래 글자를 직접 수정", goodNote: "같은 글꼴, 같은 위치 — 수정한 흔적이 없음" },
  es: { variant: "en", orig: "Original", bad: "Editor típico: recuadro blanco + texto nuevo", badNote: "Otra fuente, tamaño y posición, y el recuadro se nota", good: "SameFontPDF: se cambia el texto en sí", goodNote: "Misma fuente, misma posición: no se nota la edición" },
  "pt-BR": { variant: "en", orig: "Original", bad: "Editor comum: caixa branca + texto novo", badNote: "Outra fonte, tamanho e posição, e a caixa aparece", good: "SameFontPDF: o próprio texto é alterado", goodNote: "Mesma fonte, mesma posição: nenhum vestígio da edição" },
  de: { variant: "en", orig: "Original", bad: "Üblicher Editor: weißer Kasten + neuer Text", badNote: "Andere Schrift, Größe und Position – und der Kasten fällt auf", good: "SameFontPDF: der Text selbst wird geändert", goodNote: "Gleiche Schrift, gleiche Position – keine Spur der Änderung" },
  fr: { variant: "en", orig: "Original", bad: "Éditeur courant : cadre blanc + nouveau texte", badNote: "Autre police, taille et position, et le cadre se voit", good: "SameFontPDF : le texte lui-même est modifié", goodNote: "Même police, même position : aucune trace de la modification" },
};

// 版面（pt，PDF 座標原點在左下）
const W = 400, H = 54, COLS = [14, 236, 296], BASE = [35, 12], SIZE = 11;
const hexOf = (font: mupdf.Font, t: string) => [...t].map(ch => font.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");

/** 原本的報價單（明體；簡體用思源黑體 SC，明體 TC 缺簡體字。字型只放用到的字，像真實檔案一樣是子集） */
function original(inv: Invoice, extra = ""): Uint8Array {
  const font = new mupdf.Font(inv.font.replace(/-.*/, ""), fs.readFileSync(path.join(WEB, "public", "fonts", inv.font)));
  for (const r of inv.rows) for (const ch of r.join("")) if (!font.encodeCharacter(ch.codePointAt(0)!)) throw new Error("字型沒有 " + ch);
  const doc = new mupdf.PDFDocument();
  const res = doc.addObject({ Font: { F1: doc.addFont(font), F9: doc.addSimpleFont(new mupdf.Font("Helvetica"), "Latin") } });
  const cells = inv.rows.flatMap((r, k) => r.map((t, c) => `BT /F1 ${SIZE} Tf ${COLS[c]} ${BASE[k]} Td <${hexOf(font, t)}> Tj ET`));
  const ops = `0.94 0.95 0.97 rg 0 4 ${W} 23 re f 0.13 0.14 0.17 rg ${cells.join(" ")} ${extra}`;
  doc.insertPage(-1, doc.addPage([0, 0, W, H], 0, res, ops));
  doc.subsetFonts();
  return doc.saveToBuffer("compress=yes").asUint8Array().slice();
}
/** 常見做法：金額上蓋一塊白框，再用預設字型（Helvetica 12pt）在點的位置打上新金額 */
const whiteBox = (inv: Invoice) => {
  const w = new mupdf.Font("Helvetica");
  const tw = [...inv.to].reduce((a, ch) => a + w.advanceGlyph(w.encodeCharacter(ch.codePointAt(0)!)) * 12, 0);
  return original(inv, `1 1 1 rg ${COLS[2] - 3} ${BASE[1] - 5} ${tw + 8} 18 re f 0 0 0 rg BT /F9 12 Tf ${COLS[2] - 1} ${BASE[1] - 1.5} Td (${inv.to.replace("¥", "\\245")}) Tj ET`);
};
const png = (bytes: Uint8Array) => {
  const pix = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.scale(4, 4), mupdf.ColorSpace.DeviceRGB, false);
  return "data:image/png;base64," + Buffer.from(pix.asPNG()).toString("base64");
};
/** 改的那一列（第二列）裡某段文字的範圍（pt，左上原點） */
const boxOf = (bytes: Uint8Array, text: string) => {
  let r: number[] | null = null;
  mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0).toStructuredText("").walk({
    onChar(c, _o, _f, _s, q) {
      const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
      if (!text.includes(c) || /\s/.test(c) || Math.min(...ys) < H - BASE[1] - SIZE * 1.4 || Math.max(...xs) < COLS[2]) return;
      if (!r) r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      else r = [Math.min(r[0], ...xs), Math.min(r[1], ...ys), Math.max(r[2], ...xs), Math.max(r[3], ...ys)];
    },
  });
  return r as unknown as number[];
};

test("首頁比較圖", async ({ page }, info) => {
  test.setTimeout(240_000);
  const made: Record<string, { orig: Uint8Array; bad: Uint8Array; good: Uint8Array }> = {};
  // 1. 每種報價單：在網站上實際改金額、下載
  for (const [key, inv] of Object.entries(INVOICES)) {
    const orig = original(inv);
    await page.goto("/zh-tw/edit-pdf/");
    await page.setInputFiles("#file", { name: "invoice.pdf", mimeType: "application/pdf", buffer: Buffer.from(orig) });
    const box = page.locator(`.box[title="${inv.from}"]`);
    await expect(box).toBeVisible({ timeout: 30_000 });
    await box.click();
    const ed = page.locator(".inline-edit");
    await expect(ed).toBeFocused();
    await ed.press("Control+a");
    await ed.pressSequentially(inv.to);
    await expect(page.locator("#planNote")).toContainText("完全一致", { timeout: 30_000 });
    await ed.press("Control+Enter");
    await expect(page.locator(`.box[title="${inv.to}"]`)).toBeVisible({ timeout: 30_000 });
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    const file = info.outputPath(`${key}.pdf`);
    await dl.saveAs(file);
    made[key] = { orig, bad: whiteBox(inv), good: new Uint8Array(fs.readFileSync(file)) };
  }
  // 2. 每種語言排一張：三格同樣大小，金額的位置用虛線框標出來
  await page.setViewportSize({ width: 760, height: 900 });
  for (const [code, l] of Object.entries(LABELS)) {
    const inv = INVOICES[l.variant], m = made[l.variant];
    const b0 = boxOf(m.orig, inv.from), b1 = boxOf(m.good, inv.to), b2 = boxOf(m.bad, inv.to);
    const mark = [Math.min(b0[0], b1[0], b2[0]) - 4, Math.min(b0[1], b1[1], b2[1]) - 4, Math.max(b0[2], b1[2], b2[2]) + 4, Math.max(b0[3], b1[3], b2[3]) + 4];
    const DISPLAY = 600, k = DISPLAY / W; // 版面 pt → CSS px
    const card = (cls: string, title: string, note: string, img: string) => `
      <div class="card ${cls}">
        <div class="head"><span class="title">${title}</span>${note ? `<span class="note">${note}</span>` : ""}</div>
        <div class="pdf"><img src="${img}"><i style="left:${mark[0] * k}px;top:${mark[1] * k}px;width:${(mark[2] - mark[0]) * k}px;height:${(mark[3] - mark[1]) * k}px"></i></div>
      </div>`;
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin: 0; font-family: "Noto Sans TC", "Microsoft JhengHei", "Yu Gothic UI", "Malgun Gothic", system-ui, sans-serif; }
      #fig { width: 692px; padding: 16px; box-sizing: border-box; background: #eef0f5; display: grid; gap: 12px; }
      .card { background: #fff; border-radius: 12px; padding: 12px 16px 14px; box-shadow: 0 1px 3px rgba(20,24,40,.12); }
      .head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; flex-wrap: wrap; }
      .title { font-size: 15px; font-weight: 700; color: #3a3f4b; }
      .note { font-size: 13px; color: #6a6f7c; }
      .bad .title { color: #c2362b; } .bad .title::before { content: "✕ "; }
      .good .title { color: #1f8a4c; } .good .title::before { content: "✓ "; }
      .pdf { position: relative; width: ${DISPLAY}px; margin: 0 auto; border: 1px solid #e3e6ee; }
      .pdf img { display: block; width: ${DISPLAY}px; }
      .pdf i { position: absolute; border: 2px dashed #8a7cff; border-radius: 6px; box-sizing: border-box; }
      .bad .pdf i { border-color: #e0685e; } .good .pdf i { border-color: #2fa866; }
    </style></head><body><div id="fig">
      ${card("orig", l.orig, "", png(m.orig))}
      ${card("bad", l.bad, l.badNote, png(m.bad))}
      ${card("good", l.good, l.goodNote, png(m.good))}
    </div></body></html>`);
    const shot = (await page.locator("#fig").screenshot()).toString("base64");
    const webp = await page.evaluate(async b64 => {
      const im = new Image(); im.src = "data:image/png;base64," + b64; await im.decode();
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
      c.getContext("2d")!.drawImage(im, 0, 0);
      return c.toDataURL("image/webp", 0.9).split(",")[1];
    }, shot);
    fs.writeFileSync(path.join(OUT, `before-after-${code.toLowerCase()}.webp`), Buffer.from(webp, "base64"));
  }
});
