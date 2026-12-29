/** 引擎方法：PDF 裡的字型（頁面字型資源、CID 標準字集順序、子集有沒有某個字、載入內嵌字型） */
import { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { fontKey, fontKindOf, normalizeFontName, readFontNames, weightFromName, weightFromStemV } from "../fontname";
import { differencesOf, otherCodes, preferDrawnCodes } from "./code-choice";
import { glyphHasInk, streamBytes, streamText, type1NamesOf } from "./glyph";
import { ZERO_WIDTH, parseToUnicode, stripSubset, winAnsiMap } from "./text";
import type { PdfFontInfo, SubsetCandidate } from "./types";

// ---------------- 沒有 ToUnicode 的中日韓 CID 字型 ----------------

/** 字型的 Registry-Ordering（例如 Adobe-CNS1）；需要用標準順序對應時才回傳 */
export function orderingOf(this: PdfEditorEngine, obj: mupdf.PDFObject): string | null {
  const enc = obj.get("Encoding");
  if (!enc.isName() || !/^Identity-[HV]$/.test(enc.asName())) return null;
  const desc = obj.get("DescendantFonts");
  if (!desc.isArray()) return null;
  const si = desc.get(0).resolve().get("CIDSystemInfo");
  if (si.isNull()) return null;
  const info = si.resolve();
  const name = `${info.get("Registry").asString?.() ?? ""}-${info.get("Ordering").asString?.() ?? ""}`;
  return PdfEditorEngine.ORDERINGS.includes(name) ? name : null;
}

/** 這份文件需要哪些標準字集表（有 CID 字型沒有 ToUnicode 時） */
export function neededOrderings(this: PdfEditorEngine): string[] {
  const doc = this.requireDoc();
  const need = new Set<string>();
  const seen = new Set<number>();
  for (let i = 0; i < doc.countPages(); i++) {
    const res = doc.findPage(i).getInheritable("Resources");
    if (res.isNull()) continue;
    const fonts = res.get("Font");
    if (fonts.isNull()) continue;
    fonts.forEach((ref) => {
      if (ref.isIndirect()) { if (seen.has(ref.asIndirect())) return; seen.add(ref.asIndirect()); }
      const o = ref.resolve();
      if (o.get("Subtype").asName?.() !== "Type0" || !o.get("ToUnicode").isNull()) return;
      const ord = this.orderingOf(o);
      if (ord && !this.orderingMaps.has(ord)) need.add(ord);
    });
  }
  return [...need];
}

/** 載入標準字集表（格式：[unicode 起點, 終點, CID 起點, …]，見 scripts/build_cmaps.mjs） */
export function addOrderingMap(this: PdfEditorEngine, name: string, flat: number[]) {
  const m = new Map<string, string>();
  for (let k = 0; k + 2 < flat.length; k += 3) {
    for (let u = flat[k], cid = flat[k + 2]; u <= flat[k + 1]; u++, cid++) {
      if (cid > 0xffff) continue;
      const ch = String.fromCodePoint(u);
      if (!m.has(ch)) m.set(ch, cid.toString(16).padStart(4, "0"));
    }
  }
  this.orderingMaps.set(name, m);
  // 字型資訊已經快取過（開檔時就讀了）：清掉重讀
  this.pageFontsCache.clear();
  this.invalidate();
}

// ---------------- 頁面字型資源 ----------------
export function pageFonts(this: PdfEditorEngine, i: number): PdfFontInfo[] {
  const hit = this.pageFontsCache.get(i);
  if (hit) return hit;
  const list = this.readPageFonts(i);
  this.pageFontsCache.set(i, list);
  return list;
}

export function readPageFonts(this: PdfEditorEngine, i: number): PdfFontInfo[] {
  const page = this.requireDoc().loadPage(i) as mupdf.PDFPage;
  const res = page.getObject().getInheritable("Resources");
  const list: PdfFontInfo[] = [];
  if (res.isNull()) return list;
  // 頁面本身的字型，加上表單 XObject 裡的字型（Canva 等軟體把整頁內容包在一個表單裡，字型都在表單的資源）
  const fontDicts: mupdf.PDFObject[] = [];
  const seenRes = new Set<number>();
  const collect = (r: mupdf.PDFObject, depth: number) => {
    if (r.isNull() || depth > 4) return;
    const f = r.get("Font");
    if (!f.isNull()) fontDicts.push(f);
    const xo = r.get("XObject");
    if (xo.isNull()) return;
    xo.forEach((ref) => {
      try {
        if (ref.isIndirect()) { if (seenRes.has(ref.asIndirect())) return; seenRes.add(ref.asIndirect()); }
        const x = ref; // 不用 resolve()：XObject 是串流，理由同 safeRef
        if (x.get("Subtype").isName() && x.get("Subtype").asName() === "Form") collect(x.get("Resources"), depth + 1);
      } catch { /* 損壞的物件：略過 */ }
    });
  };
  collect(res, 0);
  if (!fontDicts.length) return list;
  const seenFont = new Set<number>();
  // 損壞的檔案：字型參照指到不存在的物件時 MuPDF 會丟錯，略過那一個字型就好（頁面其他內容照常）
  const readFont = (ref: mupdf.PDFObject) => {
    const obj = ref.resolve();
    const subtype = obj.get("Subtype");
    // Type3 字型（字形直接畫在 PDF 裡，Canva 匯出的中文常是這種）：沒有 BaseFont，MuPDF 叫它「Type3 (物件編號 0 R)」；
    // 字形就在檔案裡，原有的字可以照原字碼重寫
    const type3 = subtype.isName() && subtype.asName() === "Type3";
    const base = obj.get("BaseFont");
    if (base.isNull() && !(type3 && ref.isIndirect())) return;
    const type0 = !subtype.isNull() && subtype.asName() === "Type0";
    const descendant = type0 ? obj.get("DescendantFonts").get(0).resolve() : obj;
    const fd = descendant.get("FontDescriptor");
    const embedded = type3 || (!fd.isNull() && ["FontFile", "FontFile2", "FontFile3"].some(k => !fd.resolve().get(k).isNull()));
    const { name: realName, ps: psName } = embedded ? this.embeddedFontNames(fd.resolve()) : {};
    const noCmap = !type0 && !type3 && !fd.isNull() && (!fd.resolve().get("FontFile").isNull() || !fd.resolve().get("FontFile3").isNull());
    const type1File = !type0 && !type3 && !fd.isNull() && !fd.resolve().get("FontFile").isNull();
    const type1Names = type1File ? type1NamesOf(fd.resolve(), obj) : undefined;
    const flags = fd.isNull() ? 0 : (fd.resolve().get("Flags").isNumber() ? fd.resolve().get("Flags").asNumber() : 0);
    const symbolic = (flags & 4) !== 0 && (flags & 32) === 0;
    // 風格與粗細：原字型不能用時，挑風格、粗細最接近的替代字型
    const fdNum = (k: string) => { if (fd.isNull()) return undefined; const v = fd.resolve().get(k); return v.isNumber() ? v.asNumber() : undefined; };
    const baseName = type3 && base.isNull() ? `Type3 (${ref.asIndirect()} 0 R)` : stripSubset(base.asName());
    const kind = fontKindOf([realName, baseName], (flags & 2) !== 0);
    const fw = fdNum("FontWeight");
    // 名稱裡的粗細（W5、Medium…）最可靠：很多排版軟體的 FontWeight 一律寫 400
    const weight = weightFromName(baseName) ?? weightFromName(realName) ?? (fw && fw >= 100 && fw <= 900 ? fw : null) ?? weightFromStemV(fdNum("StemV")) ?? undefined;
    const tu = obj.get("ToUnicode");
    const allCodes = new Map<string, string[]>();
    let toUnicode = tu.isNull() || !tu.isStream() ? new Map<string, string>() : parseToUnicode(streamText(tu), allCodes);
    // 簡單字型（非 Type0）的字碼只有 1 個位元組；有些 ToUnicode 寫成 4 位數（<0020>），照抄會多寫一個 00 字碼
    // （畫面上多一個看不見的字、之後抽出來是「�」，再推一次就判成字型不能重寫）
    if (!type0 && [...toUnicode.values()].some(c => c.length !== 2)) {
      const fixed = new Map<string, string>();
      for (const [ch, code] of toUnicode) {
        const v = parseInt(code, 16);
        if (v <= 0xff) fixed.set(ch, v.toString(16).toUpperCase().padStart(2, "0"));
      }
      toUnicode = fixed;
    }
    const tuFromPdf = toUnicode.size > 0;
    // 中日韓 CID 字型沒有 ToUnicode：用 Adobe 標準順序（字碼＝CID）
    if (type0 && !toUnicode.size) {
      const ord = this.orderingOf(obj);
      const m = ord ? this.orderingMaps.get(ord) : undefined;
      if (m) toUnicode = m;
    }
    // 簡單字型的 /FirstChar ＋ /Widths：Type1（CFF）子集沒有 cmap，靠這個算寬度與判斷字形存在
    let widths: Map<number, number> | undefined;
    if (!type0) {
      const fc = obj.get("FirstChar"), ws = obj.get("Widths");
      if (!fc.isNull() && !ws.isNull()) {
        const arr = ws.resolve();
        widths = new Map();
        // Type3 的寬度單位是字形空間，依 FontMatrix 換成 1/1000 em（Canva 常用 1/512）
        const fm = type3 ? obj.get("FontMatrix") : null;
        const unit = fm && fm.isArray() && fm.get(0).isNumber() && fm.get(0).asNumber() !== 0 ? Math.abs(fm.get(0).asNumber()) * 1000 : 1;
        for (let k = 0; k < arr.length; k++) widths.set(fc.asNumber() + k, arr.get(k).asNumber() * unit);
      }
    }
    // 簡單字型沒有 ToUnicode、但用 WinAnsi 編碼（Word 匯出的英數字常見）：直接由編碼表對應
    if (!type0 && !toUnicode.size) {
      const enc = obj.get("Encoding");
      const encName = enc.isName() ? enc.asName() : enc.isNull() ? "" : enc.resolve().get("BaseEncoding").isName() ? enc.resolve().get("BaseEncoding").asName() : "";
      // 有 Differences（自訂字碼）時對應表不可靠，不用
      const hasDiff = !enc.isNull() && !enc.isName() && !enc.resolve().get("Differences").isNull();
      if (encName === "WinAnsiEncoding" && !hasDiff) toUnicode = winAnsiMap();
    }
    // 同一個字有好幾個字碼（LaTeX 的「-」有 2D 和 AD）：用真的有字形的那個
    if (!type0 && !type3 && tuFromPdf) preferDrawnCodes(toUnicode, allCodes, { names: differencesOf(obj), charSet: type1Names?.charSet, widths });
    // 簡單字型只寫得出 FirstChar～LastChar 範圍內、寬度不是 0 的字碼。Word 常另外放一套只有空白的子集
    // （FirstChar＝LastChar＝32），照編碼表當成全都寫得出來的話，其他字寬度都是 0、疊成一團（也沒有字形）
    if (!type0 && widths) {
      const ok = new Map<string, string>();
      // 直書（LibreOffice）的字寬是負的（-1000）：一樣算寫得出來
      for (const [ch, code] of toUnicode) if (Math.abs(widths.get(parseInt(code, 16)) ?? 0) > 0) ok.set(ch, code);
      toUnicode = ok;
    }
    const c2g = type0 ? descendant.get("CIDToGIDMap") : null;
    // 要複製一份：asUint8Array() 只是 WASM 記憶體上的檢視，緩衝區被回收後內容會變（瀏覽器裡會讀到錯的字形編號）
    const c2gBytes = c2g && c2g.isStream() ? streamBytes(c2g) : null;
    list.push({
      ref, baseFont: baseName, realName, psName, embedded, type0, type3: type3 || undefined, toUnicode, otherCodes: otherCodes(toUnicode, allCodes, type0), widths, tuFromPdf, symbolic, noCmap: noCmap || undefined, type1File: type1File || undefined, type1Names, kind, weight,
      gidOf: (code) => {
        const cid = parseInt(code, 16);
        // 超出 CIDToGIDMap 範圍的 CID 沒有字形（回傳 0＝.notdef）
        if (c2gBytes) return cid * 2 + 1 < c2gBytes.length ? (c2gBytes[cid * 2] << 8) | c2gBytes[cid * 2 + 1] : 0;
        return cid;
      },
    });
  };
  for (const fontDict of fontDicts) {
    fontDict.forEach((ref) => {
      if (ref.isIndirect()) { if (seenFont.has(ref.asIndirect())) return; seenFont.add(ref.asIndirect()); }
      try { readFont(ref); } catch { /* 略過損壞的字型 */ }
    });
  }
  return list;
}

/** 讀嵌入字型檔（TrueType / OpenType）的 name 表，取得真實字型名稱與 PostScript 名稱；結果依字型檔物件編號快取 */
export function embeddedFontNames(this: PdfEditorEngine, fd: mupdf.PDFObject): { name?: string; ps?: string } {
  const some = (n: { name: string; ps: string }) => ({ name: n.name || undefined, ps: n.ps || undefined });
  for (const k of ["FontFile2", "FontFile3", "FontFile"]) {
    const ff = fd.get(k);
    if (ff.isNull()) continue;
    const id = ff.isIndirect() ? ff.asIndirect() : -1;
    const hit = id >= 0 ? this.fontNameCache.get(id) : undefined;
    if (hit) return some(hit);
    let name = "", ps = "";
    try {
      // readStream 要在間接參照上呼叫；resolve() 之後只剩字典，讀不到串流
      const face = readFontNames(streamBytes(ff))[0];
      name = stripSubset(face?.full || face?.postscript || face?.family || "");
      ps = stripSubset(face?.postscript || "");
    } catch { /* 非 sfnt 格式（例如純 CFF、Type1）：沒有 name 表 */ }
    if (id >= 0) this.fontNameCache.set(id, { name, ps });
    return some({ name, ps });
  }
  return {};
}

/**
 * 文字的字型名稱（MuPDF 讀出來的）→ 這一頁的哪個字型。
 * 字型檔有 PostScript 名稱時 MuPDF 會用那個名稱：我們補字用的字型在 PDF 裡叫「Noto Serif KR」，讀出來卻是「NotoSerifKR-Regular」。
 * 只比 baseFont 就認不出自己剛寫的字型，再編輯時不知道它是明體，會挑到黑體（第十二輪）
 */
export function matchPdfFont(this: PdfEditorEngine, list: PdfFontInfo[], stextName: string): PdfFontInfo | null {
  const target = normalizeFontName(stextName);
  return list.find(f => normalizeFontName(f.baseFont) === target)
    ?? list.find(f => !!f.psName && normalizeFontName(f.psName) === target)
    ?? list.find(f => normalizeFontName(f.baseFont).startsWith(target))
    ?? null;
}

export function hasInk(this: PdfEditorEngine, font: mupdf.Font, gid: number): boolean {
  // 字形 0 是 .notdef（缺字時顯示的方框），有些字型畫得出來，但代表「沒有這個字」
  if (!(gid > 0)) return false;
  let m = this.inkCache.get(font);
  if (!m) { m = new Map(); this.inkCache.set(font, m); }
  if (!m.has(gid)) m.set(gid, glyphHasInk(font, gid));
  return m.get(gid)!;
}

/** 一般字型（非子集）是否涵蓋所有字 */
export function fontCovers(this: PdfEditorEngine, font: mupdf.Font, text: string): boolean {
  return [...text].every(ch => {
    if (ch === " " || ZERO_WIDTH.test(ch)) return true;
    const gid = font.encodeCharacter(ch);
    return gid > 0 && (/\s/.test(ch) || this.hasInk(font, gid));
  });
}

/**
 * 字碼 → 字形編號。CID 字型用 CIDToGIDMap；簡單字型（TrueType/Type1）的字形編號由字型自己的 cmap 決定，
 * 不等於字碼：依序試 Unicode、符號字型的 0xF000+字碼，都沒有才退回字碼本身。
 */
export function gidFor(this: PdfEditorEngine, c: SubsetCandidate, code: string, ch: string): number {
  if (c.info.type0) return c.info.gidOf(code);
  const n = parseInt(code, 16);
  return c.font.encodeCharacter(ch) || c.font.encodeCharacter(0xf000 + n) || n;
}

/** 簡單字型找不到字形編號（例如 Type1／CFF 子集沒有 cmap）時回傳 null */
export function simpleGid(this: PdfEditorEngine, c: SubsetCandidate, code: string, ch: string): number | null {
  const n = parseInt(code, 16);
  return c.font.encodeCharacter(ch) || c.font.encodeCharacter(0xf000 + n) || null;
}

/** 一個字的寬度：簡單字型優先用 PDF 記錄的寬度（與原檔排版一致），否則用字型本身的寬度 */
export function charWidth(this: PdfEditorEngine, c: SubsetCandidate, code: string, ch: string, size: number): number {
  if (!c.info.type0) {
    const w = c.info.widths?.get(parseInt(code, 16));
    // 負的字寬（LibreOffice 直書）：字形還是往前畫，寬度取絕對值
    if (w !== undefined) return (Math.abs(w) / 1000) * size;
  }
  return c.font.advanceGlyph(this.gidFor(c, code, ch)) * size;
}

/** 這個子集字型能不能寫出這個字（ToUnicode 有對應、且字形真的有筆畫） */
export function subsetHas(this: PdfEditorEngine, c: SubsetCandidate, ch: string): boolean {
  const code = c.info.toUnicode.get(ch);
  if (code === undefined) return false;
  if (/\s/.test(ch)) return true;
  if (c.info.type0) return this.hasInk(c.font, this.gidFor(c, code, ch));
  // Type3：ToUnicode 來自 PDF、而且有寬度就表示有這個字形
  if (c.info.type3) return !!c.info.tuFromPdf && (c.info.widths?.get(parseInt(code, 16)) ?? 0) > 0;
  // 簡單字型：找得到字形就檢查筆畫；找不到（CFF 子集）時，ToUnicode 來自 PDF 且 /Widths 有寬度就表示子集裡有這個字
  const fromPdf = !!c.info.tuFromPdf && Math.abs(c.info.widths?.get(parseInt(code, 16)) ?? 0) > 0;
  const gid = this.simpleGid(c, code, ch);
  if (gid !== null && this.hasInk(c.font, gid)) return true;
  // Type1（LaTeX 的 CMR、CMTI…）：/Widths 和 ToUnicode 列出整個字碼範圍，子集卻只留用到的字形。
  // 依字形名稱查不到、或查到但沒筆畫，就是真的沒有（不能照 /Widths 當成有，會寫出空白）
  // 引擎拿到的字型用的是字型內建的編碼（字碼 → 字形），不一定是 Unicode：重音「´」的 Unicode 查不到、字碼 0x13 才查得到
  if (c.info.type1File) {
    // 字型內建的編碼常常是 StandardEncoding（沒有 é），PDF 靠 /Differences 指到 eacute：
    // 以 PDF 的字碼 → 字形名稱、再看 CharSet 有沒有這個名稱為準（LaTeX 的 Times：é É ô）
    const name = c.info.type1Names?.byCode.get(parseInt(code, 16));
    if (name) return c.info.type1Names!.charSet.has(name);
    const byCode = c.font.encodeCharacter(parseInt(code, 16));
    return byCode > 0 && this.hasInk(c.font, byCode);
  }
  // Type1／CFF 字型檔沒有 cmap：MuPDF 依 Unicode 找到的編號不一定是 PDF 畫的字形（LibreOffice 匯出的思源黑體：
  // 「d」→ 100，剛好是空字形）。這時以 ToUnicode 與 /Widths 為準
  if (gid !== null && !c.info.noCmap) return false;
  return fromPdf;
}

/**
 * 整份文件裡與 baseFont 同一套（同家族、同樣式）的所有內嵌子集。
 * 有些 PDF 每頁各存一份子集：第 1 頁缺的字，第 3 頁可能有。
 */
export function familySubsets(this: PdfEditorEngine, baseFont: string): SubsetCandidate[] {
  const key = fontKey(baseFont);
  const hit = this.familyCache.get(key);
  if (hit) return hit;
  const list: SubsetCandidate[] = [];
  const seen = new Set<number>();
  for (let p = 0; p < this.pageCount; p++) {
    const { spans, fonts } = this.loadSpans(p);
    const pf = this.pageFonts(p);
    const names = new Set<string>();
    spans.forEach((s, k) => {
      if (names.has(s.fontName)) return;
      names.add(s.fontName);
      const info = this.matchPdfFont(pf, s.fontName);
      if (!info || !info.embedded || fontKey(info.baseFont) !== key) return;
      const id = info.ref.isIndirect() ? info.ref.asIndirect() : -1 - list.length;
      if (seen.has(id)) return;
      seen.add(id);
      list.push({ info, font: this.fontFileOf(pf, info, s.fontName, fonts[k]) });
    });
    // 同名的字型可能不只一個（Word 會把同一字型拆成中文用的 CID 字型＋英數字用的 WinAnsi 字型，名稱完全相同），
    // 上面只看得到第一個；資源裡其他同家族的嵌入字型直接讀字型檔加進來
    for (const info of pf) {
      if (!info.embedded || fontKey(info.baseFont) !== key || !info.ref.isIndirect() || seen.has(info.ref.asIndirect())) continue;
      const font = this.loadEmbeddedFont(info);
      if (!font) continue;
      seen.add(info.ref.asIndirect());
      list.push({ info, font });
    }
  }
  this.familyCache.set(key, list);
  return list;
}

/**
 * info 這一份字型的字型檔。這一頁有好幾份同名的嵌入字型時（原檔的子集，加上改字時補進去的完整版），
 * 文字回報的 Font 不一定是同一份：拿這一份的字碼去查另一份，字寬、有沒有這個字都是錯的
 * （日文段落加長三次，「の」量成 4.4 pt（實際 12 pt），一行塞了 46 個字；第十三輪，Duet）→ 直接讀這一份的字型檔。
 */
export function fontFileOf(this: PdfEditorEngine, page: PdfFontInfo[], info: PdfFontInfo, stextName: string, reported: mupdf.Font): mupdf.Font {
  const name = normalizeFontName(stextName);
  const same = page.filter(f => f.embedded && [f.baseFont, f.psName ?? ""].some(n => normalizeFontName(n) === name));
  return same.length > 1 ? this.loadEmbeddedFont(info) ?? reported : reported;
}

/** 直接讀 PDF 字型的內嵌字型檔（給 stext 沒有提供 Font 物件的同名字型用） */
export function loadEmbeddedFont(this: PdfEditorEngine, info: PdfFontInfo): mupdf.Font | null {
  const id = info.ref.isIndirect() ? info.ref.asIndirect() : -1;
  if (this.extraFonts.has(id)) return this.extraFonts.get(id)!;
  try {
    const obj = info.ref.resolve();
    const desc = info.type0 ? obj.get("DescendantFonts").get(0).resolve() : obj;
    const fd = desc.get("FontDescriptor").resolve();
    for (const k of ["FontFile2", "FontFile3", "FontFile"]) {
      const ff = fd.get(k);
      if (ff.isNull()) continue;
      // 注意：readStream 要在間接參照上呼叫
      const bytes = streamBytes(ff);
      const font = new mupdf.Font(info.baseFont, bytes);
      this.extraFonts.set(id, font);
      return font;
    }
  } catch { /* 讀不到就略過 */ }
  this.extraFonts.set(id, null);
  return null;
}
