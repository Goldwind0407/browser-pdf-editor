// 第 1 週技術驗證：mupdf.js 能不能做到 PyMuPDF 版的核心流程
// 執行：node spike.mjs   （需先 python make_test_pdf.py 產生 test.pdf）
import * as mupdf from "mupdf";
import fs from "node:fs";

const results = [];
const gate = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};

const doc = mupdf.Document.openDocument(fs.readFileSync("test.pdf"), "application/pdf");
const page = doc.loadPage(0);

// ---------- 關卡 1：文字區塊、座標、字型、字級、顏色、基線 ----------
// 逐字走訪，把「同一行、同字型、同字級、同顏色」的連續字元合併成區塊
const spans = [];
let cur = null;
const sameStyle = (a, font, size, color) =>
  a.fontName === font.getName() && Math.abs(a.size - size) < 0.05 && a.color.join() === color.join();
page.toStructuredText("preserve-whitespace").walk({
  beginLine() { cur = null; },
  onChar(c, origin, font, size, quad, color) {
    const xs = [quad[0], quad[2], quad[4], quad[6]], ys = [quad[1], quad[3], quad[5], quad[7]];
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (cur && sameStyle(cur, font, size, color)) {
      cur.text += c;
      cur.bbox = [Math.min(cur.bbox[0], box[0]), Math.min(cur.bbox[1], box[1]), Math.max(cur.bbox[2], box[2]), Math.max(cur.bbox[3], box[3])];
    } else {
      cur = { text: c, font, fontName: font.getName(), size, color: [...color], origin: [...origin], bbox: box };
      spans.push(cur);
    }
  },
});
for (const s of spans) {
  console.log(`  區塊「${s.text}」 字型=${s.fontName} 字級=${s.size.toFixed(1)} 顏色=${s.color.map(v => v.toFixed(2))} 基線=(${s.origin.map(v => v.toFixed(1))})`);
}
gate("關卡 1：取得文字、外框、字型、字級、顏色、基線", spans.length === 3 && spans.every(s => s.fontName && s.size > 0));

// ---------- 關卡 2：原內嵌字型的缺字檢查 ----------
// 子集字型的 cmap 常被拿掉，Font.encodeCharacter() 會對所有字回 0，不能用。
// 改讀 PDF 字型物件的 ToUnicode 對照表：表裡有的字 = 子集裡有字形，且能反查出要寫入的字碼。
function parseToUnicode(txt) {
  const map = new Map();  // 文字 → 字碼 hex
  const uni = (h) => String.fromCodePoint(...h.match(/.{4}/g).map(x => parseInt(x, 16)));
  for (const [, body] of txt.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, src, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(uni(dst), src.toUpperCase());
  for (const [, body] of txt.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const [, a, b, dst] of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const lo = parseInt(a, 16), hi = parseInt(b, 16), d = parseInt(dst, 16);
      for (let k = 0; k <= hi - lo; k++) map.set(String.fromCodePoint(d + k), (lo + k).toString(16).toUpperCase().padStart(a.length, "0"));
    }
  return map;
}
// 從頁面資源找出 BaseFont 對應的字型物件（stext 給的名稱可能被截斷，用開頭比對）
const fontRes = page.getObject().getInheritable("Resources").get("Font");
function findPdfFont(fontName) {
  let hit = null;
  fontRes.forEach((obj, key) => {
    const base = obj.resolve().get("BaseFont");
    if (!hit && !base.isNull() && base.asName().startsWith(fontName)) hit = { key: String(key), ref: obj, obj: obj.resolve() };
  });
  if (!hit) return null;
  const tu = hit.obj.get("ToUnicode");
  hit.toUnicode = tu.isNull() ? new Map() : parseToUnicode(tu.readStream().asString());
  // CID → GID：Identity 就是同一個數字；否則讀 CIDToGIDMap 串流（每個 CID 2 bytes）
  const desc = hit.obj.get("DescendantFonts");
  const c2g = desc.isNull() ? null : desc.get(0).resolve().get("CIDToGIDMap");
  const c2gBytes = c2g && c2g.isStream() ? c2g.readStream().asUint8Array() : null;
  hit.gidOf = (codeHex) => {
    const cid = parseInt(codeHex, 16);
    return c2gBytes ? (c2gBytes[cid * 2] << 8) | c2gBytes[cid * 2 + 1] : cid;
  };
  return hit;
}
// 這個字形在子集字型裡有沒有實際筆畫（子集化常保留空的字形位置）
// 做法：把字形實際畫到 64×64 的小畫布上，看有沒有任何墨跡。
// （Text.getBounds 回傳的是字型整體外框，判斷不出空字形，不能用。）
function glyphHasOutline(font, gid) {
  const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 64, 64], false);
  pix.clear(255);
  const dev = new mupdf.DrawDevice([1, 0, 0, 1, 0, 0], pix);
  const t = new mupdf.Text();
  t.showGlyph(font, [56, 0, 0, -56, 4, 52], gid, 0);
  dev.fillText(t, [1, 0, 0, 1, 0, 0], mupdf.ColorSpace.DeviceGray, [0], 1);
  dev.close();
  return pix.getPixels().some(v => v < 250);
}
const coversPdf = (pf, text, font) => !!pf && [...text].every(ch => {
  if (!pf.toUnicode.has(ch)) return false;
  return /\s/.test(ch) || glyphHasOutline(font, pf.gidOf(pf.toUnicode.get(ch)));
});
const title = spans.find(s => s.text.includes("報價單"));
const date = spans.find(s => s.text.includes("交貨"));
const total = spans.find(s => s.text.includes("Total"));
for (const s of spans) s.pdfFont = findPdfFont(s.fontName);
console.log(`  原字型 ToUnicode 收錄 ${title.pdfFont?.toUnicode.size ?? 0} 個字`);
gate("關卡 2a：原字型對原有文字回報有字形", coversPdf(title.pdfFont, title.text, title.font), `「${title.text}」`);
gate("關卡 2b：原字型對新字回報缺字", !coversPdf(date.pdfFont, "八", date.font), "「八」");
gate("關卡 2c：思源黑體可載入並查得字形", new mupdf.Font("NotoSansTC", fs.readFileSync("fonts/NotoSansTC.ttf")).encodeCharacter("八") > 0);

// ---------- 背景色偵測（區塊外擴 2pt，取出現最多次的顏色） ----------
const SCALE = 3;
const pix = page.toPixmap(mupdf.Matrix.scale(SCALE, SCALE), mupdf.ColorSpace.DeviceRGB, false);
// 注意：getPixels() 是 WASM 記憶體的「視圖」，之後載入大字型時記憶體擴充，視圖就失效 → 先複製一份
const W = pix.getWidth(), H = pix.getHeight(), px = Uint8Array.from(pix.getPixels()), n = pix.getNumberOfComponents(), stride = pix.getStride();
function sampleBg(b, pad = 2) {
  const x0 = Math.max(0, Math.floor((b[0] - pad) * SCALE)), y0 = Math.max(0, Math.floor((b[1] - pad) * SCALE));
  const x1 = Math.min(W, Math.ceil((b[2] + pad) * SCALE)), y1 = Math.min(H, Math.ceil((b[3] + pad) * SCALE));
  const count = new Map();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * stride + x * n, key = `${px[i]},${px[i + 1]},${px[i + 2]}`;
    count.set(key, (count.get(key) || 0) + 1);
  }
  const [best] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  return best.split(",").map(v => Number(v) / 255);
}

// ---------- 編輯清單 ----------
const noto = new mupdf.Font("NotoSansTC", fs.readFileSync("fonts/NotoSansTC.ttf"));
const edits = [
  { span: title, newText: "報價單 編號 A321" },          // 原字型字都有 → 應沿用原字型
  { span: date, newText: "交貨日期：十二月八日" },        // 「八」缺字 → 應改用思源黑體
  { span: total, newText: "Total: 2,100 USD" },         // 英文標準字型 → Helvetica
];

// ---------- 關卡 3：Redaction 真正刪除舊文字 ----------
const pdf = doc;  // openDocument 對 PDF 回傳 PDFDocument
for (const e of edits) {
  e.bg = sampleBg(e.span.bbox);
  const annot = page.createAnnotation("Redact");
  annot.setRect(e.span.bbox);
}
page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);

// ---------- 關卡 4：寫入新文字（原字型 / 思源黑體 / Helvetica） ----------
const inv = mupdf.Matrix.invert(page.getTransform());
const pt = (p) => mupdf.Matrix.transformPoint ? mupdf.Matrix.transformPoint(inv, p)
  : [p[0] * inv[0] + p[1] * inv[2] + inv[4], p[0] * inv[1] + p[1] * inv[3] + inv[5]];
const resFonts = (() => {
  const res = page.getObject().getInheritable("Resources");
  let f = res.get("Font");
  if (f.isNull()) { f = pdf.newDictionary(); res.put("Font", f); }
  return f;
})();
const hex4 = (v) => v.toString(16).padStart(4, "0");
let ops = "";
edits.forEach((e, i) => {
  const s = e.span;
  let fontRef, encoded, used;
  if (/^[\x20-\x7e]*$/.test(e.newText) && !s.fontName.includes("+")) {
    // 原字型是 PDF 標準英文字型 → 用 Helvetica 系列（單位元組編碼）
    fontRef = pdf.addSimpleFont(new mupdf.Font("Helvetica"), "Latin");
    encoded = "(" + e.newText.replace(/[\\()]/g, m => "\\" + m) + ")";
    used = "Helvetica";
  } else if (coversPdf(s.pdfFont, e.newText, s.font)) {
    // 原字型字都有 → 直接沿用頁面上原本的字型物件，用 ToUnicode 反查字碼
    fontRef = null;
    encoded = "<" + [...e.newText].map(ch => s.pdfFont.toUnicode.get(ch)).join("") + ">";
    used = `原字型 ${s.fontName}`;
  } else {
    fontRef = pdf.addFont(noto);   // Type0 / Identity-H：內容串流寫的是字形編號
    encoded = "<" + [...e.newText].map(ch => hex4(noto.encodeCharacter(ch))).join("") + ">";
    used = "思源黑體";
  }
  e.used = used;
  // redaction 會把「沒人用」的字型從資源裡清掉，所以原字型也要重新掛回去
  const key = `SpkF${i}`;
  resFonts.put(key, fontRef ?? s.pdfFont.ref);
  // 先用偵測到的背景色補滿刪掉的範圍，再寫字
  const [x0, y0] = pt([s.bbox[0], s.bbox[3]]), [x1, y1] = pt([s.bbox[2], s.bbox[1]]);
  const [ox, oy] = pt(s.origin);
  const c = s.color.length === 3 ? s.color : [0, 0, 0];
  ops += `${e.bg.map(v => v.toFixed(3)).join(" ")} rg ${x0.toFixed(2)} ${Math.min(y0, y1).toFixed(2)} ${(x1 - x0).toFixed(2)} ${Math.abs(y1 - y0).toFixed(2)} re f\n`;
  ops += `BT /${key} ${s.size.toFixed(2)} Tf ${c.map(v => v.toFixed(3)).join(" ")} rg 1 0 0 1 ${ox.toFixed(2)} ${oy.toFixed(2)} Tm ${encoded} Tj ET\n`;
});
// 舊內容包在 q/Q 裡，避免殘留的座標變換影響新寫入的文字
const pageObj = page.getObject();
const old = pageObj.get("Contents");
const arr = pdf.newArray();
arr.push(pdf.addStream("q\n", {}));
if (old.isArray()) old.forEach(v => arr.push(v)); else arr.push(old);
arr.push(pdf.addStream("Q\n" + ops, {}));
pageObj.put("Contents", arr);

pdf.subsetFonts();  // 只保留實際用到的字形，避免整套思源黑體被嵌進檔案
fs.writeFileSync("out.pdf", pdf.saveToBuffer("garbage=4,compress=yes").asUint8Array());

// ---------- 驗證輸出 ----------
const out = mupdf.Document.openDocument(fs.readFileSync("out.pdf"), "application/pdf");
const op = out.loadPage(0);
const outText = op.toStructuredText("preserve-whitespace").asText();
console.log("\n輸出檔文字：\n" + outText);
gate("關卡 3：舊文字已從檔案刪除（搜不到）", !/A123|十二月五日|1,200/.test(outText));
gate("關卡 4：新文字寫入且可搜尋（有 ToUnicode）", ["A321", "十二月八日", "2,100"].every(t => outText.includes(t)));
for (const e of edits) console.log(`  「${e.newText}」使用字型：${e.used}；背景色=${e.bg.map(v => v.toFixed(2))}`);
fs.writeFileSync("before.png", mupdf.Document.openDocument(fs.readFileSync("test.pdf"), "application/pdf").loadPage(0).toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false).asPNG());
fs.writeFileSync("after.png", op.toPixmap(mupdf.Matrix.scale(2, 2), mupdf.ColorSpace.DeviceRGB, false).asPNG());
console.log(`\n輸出大小：test.pdf ${fs.statSync("test.pdf").size} bytes → out.pdf ${fs.statSync("out.pdf").size} bytes`);
console.log(`結果：${results.filter(r => r.ok).length}/${results.length} 通過`);
