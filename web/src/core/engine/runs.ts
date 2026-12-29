/** 引擎方法：決定用哪個字型寫字（原字型、同名字型、標準字型、備援字型）並組出要寫的字 */
import type { PdfEditorEngine } from "../engine";
import * as mupdf from "mupdf";
import { fontKey, normalizeFontName } from "../fontname";
import { fauxBoldFor, glyphInkX } from "./glyph";
import { GAP, LATIN_NEAR, TIGHT_QUOTE, ZERO_WIDTH, addedInAll, allMixed, cjk, isLatin1, needsShaping, numeric, spaceEm, unsupportedPlan, useLigatures, wordy } from "./text";
import { type EditPlan, EngineError, type FontSource, type Rect, type Run, type SubsetCandidate } from "./types";

/**
 * 用原字型（含同一份文件其他頁的同名子集）組出整段文字。
 * 每個字取第一個有這個字的子集；全部字都找得到才成功。
 */
export function originalRuns(this: PdfEditorEngine, i: number, spanId: number, text: string, size: number): { runs: Run[]; missing: string[]; usedOther: boolean; added?: string; nearby?: string; fallback?: { name: string; missing: string[]; mixed?: true; fauxBold?: true } } {
  const { spans, fonts } = this.loadSpans(i);
  const s = spans[spanId];
  const own = this.matchPdfFont(this.pageFonts(i), s.fontName);
  const cands: SubsetCandidate[] = [];
  if (own && own.embedded) cands.push({ info: own, font: this.fontFileOf(this.pageFonts(i), own, s.fontName, fonts[spanId]) });
  const chars = useLigatures([...text], ch => cands.some(c => this.subsetHas(c, ch)));
  // 符號字型（根號、分數線…，PDF 裡記成 a、l 這種字母）：原本就有的字照原樣留著（還是那個符號），
  // 新打的字不能用符號字型寫（會變成別的符號或缺字），改用這一頁附近一般文字的字型（例如講義裡的 Times New Roman 斜體）
  let isNew: boolean[] | null = null;
  let donors: SubsetCandidate[] = [];
  if (s.symbol) {
    const o = [...s.text];
    let p = 0;
    isNew = chars.map(ch => { if (p < o.length && ch === o[p]) { p++; return false; } return true; });
    if (isNew.some(Boolean)) donors = this.nearbyFonts(i, spanId);
  }
  // 空白：子集裡有就照用；沒有就當成位移（不算缺字，才不會整行被換成備援字型）
  const pick = (cs: SubsetCandidate[]): (SubsetCandidate | typeof GAP | null)[] =>
    chars.map((ch, k) => (ZERO_WIDTH.test(ch) ? GAP : (isNew?.[k] ? donors : cs).find(c => this.subsetHas(c, ch)) ?? (/\s/.test(ch) ? GAP : null)));
  let chosen = pick(cands);
  let missing = [...new Set(chars.filter((_, k) => !chosen[k]))];
  let usedOther = false;
  let added: string | undefined;
  if (missing.length && own && own.embedded) {
    const ownId = own.ref.isIndirect() ? own.ref.asIndirect() : null;
    const others = this.familySubsets(own.baseFont).filter(c => !(c.info.ref.isIndirect() && c.info.ref.asIndirect() === ownId));
    if (others.length) {
      chosen = pick([...cands, ...others]);
      missing = [...new Set(chars.filter((_, k) => !chosen[k]))];
      const borrowed = chosen.filter((c): c is SubsetCandidate => !!c && c !== GAP && c !== cands[0]);
      usedOther = missing.length === 0 && borrowed.length > 0;
      if (usedOther) added = this.addedBy(borrowed);
    }
  }
  // 符號區塊：附近的字型也沒有的新字，只有這些字用備援字型（符號本身仍用原字型，不會整段被換掉）
  let fb: { name: string; font: mupdf.Font } | undefined;
  if (missing.length && isNew && chars.every((_, k) => chosen[k] || isNew![k])) {
    fb = this.pickFallback(missing.join(""), { kind: s.kind, weight: s.weight, region: this.hanRegionFor(text, i, [s.baseFont, s.realName ?? ""]) });
  }
  // 一般文字：原字型子集只缺幾個字（例如改數字時子集裡沒有「5」）→ 只有缺的字用備援字型（風格、粗細、字高對齊原字型），
  // 其他字照原字型寫，不會因為一個字整段換掉。缺的字比原字型有的還多時，整段換成同一套比較一致（交給後面的步驟）
  let mixed: { k: number; bolden: number } | null = null;
  if (missing.length && !isNew && own && own.embedded) {
    const solid = chosen.filter(c => c && c !== GAP).length;
    const need = chosen.filter(c => !c).length;
    const f = solid && need <= solid ? this.pickFallback(missing.join(""), { kind: s.kind, weight: s.weight, region: this.hanRegionFor(text, i, [s.baseFont, s.realName ?? ""]) }) : undefined;
    // 備援字型就是原字型那一套（例如原文是思源黑體）：整段用它才完全一致，不混
    const same = f && !s.bold && !s.italic && (f.aliases.has(fontKey(s.baseFont)) || (!!s.realName && f.aliases.has(fontKey(s.realName))));
    if (f && !same) { fb = f; mixed = { k: this.sizeMatch(i, spanId, f.font), bolden: fauxBoldFor(s.weight, f.weight) }; }
  }
  if (missing.length && !fb) return { runs: [], missing: missing.length ? missing : chars, usedOther: false };
  /** 用同一個子集寫一個空白（子集裡沒有空白就沒有） */
  const spaceIn = (c: SubsetCandidate): Run | null => {
    const code = this.subsetHas(c, " ") ? c.info.toUnicode.get(" ") : undefined;
    return code ? { makeRef: () => c.info.ref, hex: code, width: this.charWidth(c, code, " ", size) } : null;
  };
  // 連續使用同一個子集的字合成一段；空白位移放進 TJ 陣列
  type Cur = { c: SubsetCandidate; hex: string; parts: (string | number)[]; width: number; gaps: boolean };
  const runs: Run[] = [];
  let cur: Cur | null = null;
  let fbText = "";
  const flushFb = (at: number) => {
    if (!fbText) return;
    const k = mixed?.k ?? 1;
    const n = [...fbText].length;
    const r = this.fullFontRun(fb!.font, fbText, size * k, { before: chars[at - n - 1], after: chars[at] });
    if (k !== 1) r.scale = k;
    if (mixed?.bolden) r.bolden = mixed.bolden;
    runs.push(r);
    fbText = "";
  };
  const gapW = size * spaceEm(s.realName ?? s.baseFont);
  let pendingGap = 0;
  chars.forEach((ch, k) => {
    const c = chosen[k];
    if (!c) { if (cur) { runs.push(toRun(cur)); cur = null; } fbText += ch; return; }
    flushFb(k);
    if (c === GAP) {
      if (ZERO_WIDTH.test(ch)) return;
      if (cur) { cur.parts.push(-Math.round(gapW / size * 1000)); cur.width += gapW; cur.gaps = true; }
      else pendingGap += gapW;
      return;
    }
    const code = c.info.toUnicode.get(ch)!;
    const w = this.charWidth(c, code, ch, size);
    if (cur && cur.c === c) {
      cur.hex += code; cur.width += w;
      const last = cur.parts[cur.parts.length - 1];
      if (typeof last === "string") cur.parts[cur.parts.length - 1] = last + code; else cur.parts.push(code);
    } else {
      if (cur) runs.push(toRun(cur));
      cur = { c, hex: code, parts: [code], width: w, gaps: false };
      if (pendingGap) { cur.parts.unshift(-Math.round(pendingGap / size * 1000)); cur.width += pendingGap; cur.gaps = true; pendingGap = 0; }
    }
  });
  if (cur) runs.push(toRun(cur));
  flushFb(chars.length);
  const nearby = isNew ? chosen.find((c, k) => isNew![k] && c && c !== GAP) as SubsetCandidate | undefined : undefined;
  return { runs, missing: [], usedOther, added, nearby: nearby?.info.baseFont, fallback: fb ? { name: fb.name, missing, ...(mixed ? { mixed: true as const } : {}), ...(mixed?.bolden ? { fauxBold: true as const } : {}) } : undefined };
  function toRun(r: Cur): Run {
    return { makeRef: () => r.c.info.ref, hex: r.hex, width: r.width, space: () => spaceIn(r.c),
      ...(r.gaps ? { tj: r.parts.map(x => (typeof x === "number" ? String(x) : `<${x}>`)).join(" ") } : {}) };
  }
}

/**
 * 這一頁一般文字（不是符號字型）用到的內嵌字型，依離 spanId 的距離由近到遠。
 * 給符號區塊寫新字用：講義裡根號旁邊的 a、b 用 Times New Roman 斜體，新打的 b 也用它，看起來才一致。
 */
export function nearbyFonts(this: PdfEditorEngine, i: number, spanId: number): SubsetCandidate[] {
  const { spans, fonts } = this.loadSpans(i);
  const pf = this.pageFonts(i);
  const s = spans[spanId];
  const mid = (b: Rect) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const [x, y] = mid(s.bbox);
  const best = new Map<string, { c: SubsetCandidate; d: number }>();
  // 標成 Symbolic 但這一頁寫過真正單字的字型，也是一般文字字型
  const textFonts = new Set(spans.filter(o => wordy(o.text) || numeric(o.text) || cjk(o.text)).map(o => o.fontName));
  spans.forEach((o, k) => {
    if (o.symbol || k === spanId) return;
    const info = this.matchPdfFont(pf, o.fontName);
    if (!info || !info.embedded || (info.symbolic && !textFonts.has(o.fontName))) return;
    const [ox, oy] = mid(o.bbox);
    const d = Math.hypot(ox - x, oy - y);
    const prev = best.get(o.fontName);
    if (!prev || d < prev.d) best.set(o.fontName, { c: { info, font: this.fontFileOf(pf, info, o.fontName, fonts[k]) }, d });
  });
  return [...best.values()].sort((a, b) => a.d - b.d).map(v => v.c);
}

/**
 * 用一套完整字型（Type0 / Identity-H）寫整段。
 * ctx：這段前後的字（只寫一行裡的幾個字時，判斷引號是不是在拉丁文字旁邊用）
 */
export function fullFontRun(this: PdfEditorEngine, font: mupdf.Font, text: string, size: number, ctx: { before?: string; after?: string } = {}): Run {
  const chars = [...text].filter(ch => !ZERO_WIDTH.test(ch));
  const gids = chars.map(ch => font.encodeCharacter(ch));
  // 中日韓字型的引號、撇號是全形（例如 l’hôtel 用思源黑體寫，’ 後面像多了一個空格）：
  // 夾在拉丁文字旁邊時，左右收到筆畫外留 0.06 em（同一套字型，只調位置）
  const adj = chars.map((ch, k) => {
    if (!TIGHT_QUOTE.test(ch) || gids[k] <= 0) return null;
    const prev = k > 0 ? chars[k - 1] : ctx.before ?? "", next = k + 1 < chars.length ? chars[k + 1] : ctx.after ?? "";
    if (!LATIN_NEAR.test(prev) && !LATIN_NEAR.test(next)) return null;
    const adv = font.advanceGlyph(gids[k]);
    if (adv < 0.7) return null;
    const ink = glyphInkX(font, gids[k]);
    if (!ink) return null;
    const sb = 0.06;
    const pre = Math.max(0, ink[0] - sb), post = Math.max(0, adv - ink[1] - sb);
    return pre + post > 0.05 ? { pre, post } : null;
  });
  // 記下每個字形是為了哪個字寫的：MuPDF 自動產生的 ToUnicode 可能把 利 對應成相容表意字 U+F9DD，複製／搜尋會錯
  let notes = this.glyphNotes.get(font);
  if (!notes) { notes = new Map(); this.glyphNotes.set(font, notes); }
  gids.forEach((g, k) => { if (g > 0) notes!.set(g, chars[k]); });
  return {
    makeRef: () => {
      const ref = this.safeRef(d => d.addFont(font));
      if (ref.isIndirect()) {
        this.dirtyFonts.set(ref.asIndirect(), font);
        this.addedFonts.set(ref.asIndirect(), this.fallbacks.find(f => f.font === font)?.name ?? "");
      }
      return ref;
    },
    hex: gids.map(g => g.toString(16).padStart(4, "0")).join(""),
    space: () => (font.encodeCharacter(" ") > 0 ? this.fullFontRun(font, " ", size) : null),
    width: gids.reduce((w, g, k) => w + (font.advanceGlyph(g) - (adj[k] ? adj[k]!.pre + adj[k]!.post : 0)) * size, 0),
    ...(adj.some(Boolean) ? { tj: gids.map((g, k) => {
      const a = adj[k], code = `<${g.toString(16).padStart(4, "0")}>`;
      return a ? `${a.pre ? Math.round(a.pre * 1000) + " " : ""}${code}${a.post ? " " + Math.round(a.post * 1000) : ""}` : code;
    }).join(" ") } : {}),
  };
}

// ---------------- 規劃與套用修改 ----------------
export function planEdit(this: PdfEditorEngine, i: number, spanId: number, text: string): EditPlan {
  if (needsShaping(text, this.loadSpans(i).spans[spanId]?.text ?? "")) return unsupportedPlan();
  return this.resolve(i, spanId, text, 1).plan;
}

/** 多行：每一行各自決定字型，合併成一個計畫（最不一致的那一行決定整體結果） */
export function resolve(this: PdfEditorEngine, i: number, spanId: number, text: string, size: number): { plan: EditPlan; lines: Run[][] } {
  const results = text.split(/\r?\n/).map(line => line.length
    ? this.resolveLine(i, spanId, line, size)
    : { plan: { source: "original" as FontSource, exact: true, missing: [] as string[] }, runs: [] as Run[] });
  const rank = (p: EditPlan) => (p.source === null ? 4 : p.source === "fallback" ? 3 : p.source === "registered" ? (p.exact ? 1 : 2) : 0);
  const worst = results.reduce((a, b) => (rank(b.plan) > rank(a.plan) ? b : a)).plan;
  const plan: EditPlan = {
    ...worst,
    exact: results.every(r => r.plan.exact),
    missing: [...new Set(results.filter(r => r.plan.source !== "original" && r.plan.source !== "standard").flatMap(r => r.plan.missing))],
    fromOtherSubset: results.some(r => r.plan.fromOtherSubset) || undefined,
    added: addedInAll(results.map(r => r.plan)),
    nearby: results.find(r => r.plan.nearby)?.plan.nearby,
    fallbackName: results.find(r => r.plan.fallbackName)?.plan.fallbackName,
    mixed: allMixed(results.map(r => r.plan)),
  };
  return { plan, lines: results.map(r => r.runs) };
}

/**
 * 取自另一份同名字型的字，是不是都來自這次開檔後寫進去的那一份（同一套完整字型）：是的話回傳它的替代字型名稱（不是替代字型就是空字串）。
 * 原檔本來就有的另一份：undefined。
 */
export function addedBy(this: PdfEditorEngine, borrowed: SubsetCandidate[]): string | undefined {
  const names = borrowed.map(c => (c.info.ref.isIndirect() ? this.addedFonts.get(c.info.ref.asIndirect()) : undefined));
  return names.every(n => n !== undefined) ? names[0] : undefined;
}

/** 這個字型是不是網站的替代字型（思源黑體…，之前改字時寫進去的） */
export function isOurFont(this: PdfEditorEngine, baseFont: string): boolean {
  const key = fontKey(baseFont);
  return this.fallbacks.some(f => fontKey(f.font.getName()) === key);
}

/** 決定一行文字的字型來源並組出要寫入的各段；plan.font 記錄這段屬於哪個原字型（介面提示要提供哪個字型用） */
export function resolveLine(this: PdfEditorEngine, i: number, spanId: number, text: string, size: number): { plan: EditPlan; runs: Run[] } {
  const r = this.resolveLineInner(i, spanId, text, size);
  const s = this.loadSpans(i).spans[spanId];
  const ours = (r.plan.source === "original" || r.plan.source === "registered") && this.isOurFont(s.baseFont) ? { ours: true as const } : {};
  return { plan: { ...r.plan, ...ours, font: { baseFont: s.baseFont, realName: s.realName, kind: s.kind, weight: s.weight } }, runs: r.runs };
}

export function resolveLineInner(this: PdfEditorEngine, i: number, spanId: number, text: string, size: number): { plan: EditPlan; runs: Run[] } {
  const { spans } = this.loadSpans(i);
  const s = spans[spanId];
  if (!s) throw new EngineError("no-span", "找不到這個文字區塊");
  const info = this.matchPdfFont(this.pageFonts(i), s.fontName);

  // 1. 原字型（含同一份文件其他頁的同名子集）
  const orig = this.originalRuns(i, spanId, text, size);
  const missing = orig.fallback?.missing ?? orig.missing;
  // 符號區塊：符號本身仍是原字型，只有新打、附近字型也沒有的字用備援字型
  if (orig.fallback && !orig.fallback.mixed) return { plan: { source: "fallback", exact: false, missing: orig.fallback.missing, fallbackName: orig.fallback.name, nearby: orig.nearby, mixed: true }, runs: orig.runs };
  if (orig.runs.length && !orig.fallback) return { plan: { source: "original", exact: true, missing: [], fromOtherSubset: orig.usedOther, added: orig.added, nearby: orig.nearby }, runs: orig.runs };

  // 2. 註冊的完整字型（本機字型 / 使用者選的字型檔 / 網站提供的同名開源字型）
  const key = normalizeFontName(s.baseFont);
  const reg = this.fonts.find(f => f.exactFor === key && this.fontCovers(f.font, text));
  if (reg) return { plan: { source: "registered", exact: reg.exact, missing }, runs: [this.fullFontRun(reg.font, text, size)] };

  // 只有缺的字用備援字型、其他字是原字型（沒有同名的完整字型可以整段用時）
  if (orig.fallback) return { plan: { source: "fallback", exact: false, missing, fallbackName: orig.fallback.name, mixed: true, fauxBold: orig.fallback.fauxBold, fromOtherSubset: orig.usedOther || undefined }, runs: orig.runs };

  // 3. 原字型是 PDF 標準字型、且文字是 Latin-1
  const std = info && !info.embedded ? this.standardFontFor(s.baseFont, s.bold, s.italic) : null;
  if (std && isLatin1(text)) {
    const font = new mupdf.Font(std);
    return {
      plan: { source: "standard", exact: true, missing },
      runs: [{
        makeRef: () => this.safeRef(d => d.addSimpleFont(font, "Latin")),
        hex: [...text].map(ch => ch.codePointAt(0)!.toString(16).padStart(2, "0")).join(""),
        width: [...text].reduce((w, ch) => w + font.advanceGlyph(font.encodeCharacter(ch)) * size, 0),
      }],
    };
  }

  // 4. 備援字型（思源黑體）；原文本來就是思源黑體 Regular → 同一套字，完全一致
  // 有多套能用時，挑風格（黑體／明體／楷書／圓體）與粗細最接近原字型的
  const fb = this.pickFallback(text, { kind: s.kind, weight: s.weight, region: this.hanRegionFor(text, i, [s.baseFont, s.realName ?? ""]) });
  if (fb) {
    const same = !s.bold && !s.italic && (fb.aliases.has(fontKey(s.baseFont)) || (!!s.realName && fb.aliases.has(fontKey(s.realName))));
    // 不是同一套字型時，字級依實際字高微調，讓新字和旁邊的舊字一樣大
    const k = same ? 1 : this.sizeMatch(i, spanId, fb.font);
    const run: Run = this.fullFontRun(fb.font, text, size * k);
    if (k !== 1) run.scale = k;
    // 替代字型最粗的字重仍比原字型細很多（粗楷、粗圓）：仿粗體補上粗細差距
    const bolden = same ? 0 : fauxBoldFor(s.weight, fb.weight);
    if (bolden) run.bolden = bolden;
    return { plan: { source: same ? "registered" : "fallback", exact: same, missing, fallbackName: fb.name, fauxBold: bolden ? true : undefined }, runs: [run] };
  }
  return { plan: { source: null, exact: false, missing, needFontFor: s.baseFont }, runs: [] };
}

export function requireFonts(this: PdfEditorEngine, plan: EditPlan) {
  if (!plan.source) throw new EngineError("no-font", `需要字型「${plan.needFontFor}」或備援字型才能寫入這些字：${plan.missing.join("")}`, { font: plan.needFontFor ?? "", missing: plan.missing.join("") });
}
