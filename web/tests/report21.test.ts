// 12/22 第十一輪報告（Duet、Muse）：徽章改字出現橘色斜矩形、改短後段落拆開、換行處的空白不見、加長的行沒有底色、右緣留下舊底色。測試檔都在這裡自己產生
import { describe, it, expect } from "vitest";
import * as mupdf from "mupdf";
import fs from "node:fs";
import path from "node:path";
import type { PdfEditorEngine } from "../src/core/engine";
import { at, open, pdf } from "./text-fixture";
import { coverOldBase, curvedBaseOnTop, growWithText, underDropped } from "../src/core/engine/bg-extent";
import { columnRight } from "../src/core/engine/column-edge";
import type { MovedPath, Rect } from "../src/core/engine/types";

type RGB = [number, number, number];
const hex = (c: number[]) => "#" + c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
const rgb = (s: string) => [1, 3, 5].map(k => parseInt(s.slice(k, k + 2), 16) / 255) as RGB;
const longest = (e: PdfEditorEngine) => [...e.getBlocks(0)].sort((a, b) => b.text.length - a.text.length)[0];
const edit = (e: PdfEditorEngine, f: (s: string) => string, bg: string | null, push = false) => {
  const b = longest(e);
  e.applyBlockEdit(0, b.id, { text: f(b.text), bg: bg ? rgb(bg) : e.detectBackground(0, b.bbox), bgChosen: !!bg, bbox: b.bbox, pushDown: push });
  return longest(e);
};
const pixel = (e: PdfEditorEngine, x: number, y: number) => hex(at(e.renderRGB(0, 2), x, y).map(v => v / 255));
const fill = (box: Rect, ops = "", color = [1, 0, 0]): MovedPath => ({ fill: true, ops, ctm: [1, 0, 0, 1, 0, 0], evenOdd: false, color, width: 0, cap: 0, join: 0, miter: 0, dashes: [], phase: 0, box });

describe("圓形徽章上的斜字改字（Canva）", () => {
  const badge = () => {
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), fonts = doc.newDictionary();
    fonts.put("F1", doc.addSimpleFont(new mupdf.Font("Helvetica-Bold"), "Latin")); res.put("Font", fonts);
    const c = "85 0 m 85 46.94 46.94 85 0 85 c -46.94 85 -85 46.94 -85 0 c -85 -46.94 -46.94 -85 0 -85 c 46.94 -85 85 -46.94 85 0 c f";
    doc.insertPage(-1, doc.addPage([0, 0, 595, 842], 0, res,
      `0.976 0.451 0.086 rg 0 0 595 842 re f q 0.951 -0.309 0.309 0.951 300 430 cm 0.863 0.149 0.149 rg ${c} 1 1 1 rg BT /F1 40 Tf -46 12 Td (-50%) Tj ET Q`));
    return doc.saveToBuffer("").asUint8Array().slice();
  };
  it("改數字後，字的旁邊還是紅色（以前墊在紅圓下面的整頁橘底被畫到最上面）；再改一次也一樣", () => {
    const e = open(badge());
    for (const text of ["-30%", "-70%"]) {
      const l = e.getLines(0).find(x => x.text.includes("%"))!;
      e.applyLineEdit(0, l.id, { text, bg: e.detectBackground(0, l.bbox), bbox: l.bbox });
      // 沿著紅圓中心一圈取樣（字的上下兩側）：不能有橘色
      const r = e.renderRGB(0, 2);
      const cx = 300, cy = 842 - 430;
      for (let dx = -60; dx <= 60; dx += 2) for (let dy = -45; dy <= 45; dy += 3) {
        const [R, G, B] = at(r, cx + dx, cy + dy);
        expect(R > 200 && G > 90 && G < 140 && B < 60, `${text} 在 (${dx},${dy}) 是橘色`).toBe(false);
      }
      expect(e.getLines(0).some(x => x.text.includes(text))).toBe(true);
    }
  });
  it("underDropped：不畫回去的底下面的色塊也不畫；curvedBaseOnTop：最上面是同色的圓形才整疊照畫", () => {
    const paint: Rect = [100, 100, 200, 150];
    const page = fill([0, 0, 600, 800], "0 0 m 600 0 l 600 800 l 0 800 l h "), circle = fill([80, 50, 220, 200], "85 0 m 85 46 46 85 0 85 c h ");
    const beside = fill([190, 100, 260, 150], "");
    expect([...underDropped([page, circle], new Set([circle]), paint)]).toEqual([page]);
    expect([...underDropped([circle, page], new Set([circle]), paint)]).toEqual([]);
    expect([...underDropped([page, beside], new Set([beside]), paint)]).toEqual([]);
    expect(curvedBaseOnTop([page, circle], paint, p => p === circle)).toBe(true);
    expect(curvedBaseOnTop([circle, page], paint, () => true)).toBe(false);
    expect(curvedBaseOnTop([page, circle], paint, () => false)).toBe(false);
  });
});

const FR = [
  "Le chiffre d’affaires a progressé régulièrement ce trimestre pour trois raisons : le taux de",
  "conversion en ligne s’est amélioré, de nouveaux clients en Bretagne ont signé des contrats à",
  "long terme et le service client a réduit de moitié son délai de réponse. Le trimestre prochain,",
  "nous renforcerons l’équipe commerciale de Lyon et lancerons le nouveau site avant la fin mars.",
];
const latin = (lead: string) => pdf("NotoSerif-Regular.ttf", [
  { text: lead, x: 40, y: 740, size: 11 },
  ...FR.map((text, k) => ({ text, x: 40, y: 700 - 16 * k, size: 11 })),
  { text: "Montant : 1 280 €", x: 40, y: 600, size: 11 },
]);

describe("段落改短、加長", () => {
  it("上面單行比較寬：改短後段落仍是一整塊（以前拆成 3 塊）", () => {
    // 前提：上面那一行比段落寬一點、不到兩個字級
    const lead = "Le chiffre d’affaires a progressé régulièrement ce trimestre grâce aux commandes en ligne de mai";
    const e = open(latin(lead));
    const b0 = longest(e);
    expect(b0.lineIds).toHaveLength(4);
    const l0 = e.getLines(0).find(l => l.text.includes("commandes"))!;
    const b = edit(e, s => s.replace("contrats à long terme et le service client a réduit de moitié son délai de réponse", "contrats et le service répond plus vite"), "#d9ead3");
    const gap = l0.bbox[2] - b.bbox[2];
    expect(gap).toBeGreaterThan(5);
    expect(gap).toBeLessThan(22);
    expect(b.text).toContain("contrats et le service");
    expect(b.text).toContain("Lyon");
    expect(b.text.trimEnd().endsWith("mars.")).toBe(true);
  });
  it("columnRight：三行以上、旁邊只寬一點才用段落自己的寬度", () => {
    expect(columnRight(503, 520, 4, 12)).toBe(503);
    expect(columnRight(503, 520, 2, 12)).toBe(520);
    expect(columnRight(400, 520, 4, 12)).toBe(520);
    expect(columnRight(520, 503, 2, 12)).toBe(520);
  });
  it("有底色的段落加長、往下推：新增的行也有底色，段落仍是一塊；下面的內容在底色外面", () => {
    const e = open(latin("Résumé"));
    edit(e, s => s, "#d9ead3");
    const n = longest(e).lineIds.length;
    const b = edit(e, s => s + " " + s.slice(0, 260), null, true);
    expect(b.lineIds.length).toBeGreaterThan(n + 1);
    // 最後一行的字後面、左邊界外一點點往內：都是綠底
    expect(pixel(e, b.bbox[0] + 0.5, b.bbox[3] - 1)).toBe("#d9ead3");
    const price = e.getLines(0).find(l => l.text.includes("1 280"))!;
    expect(price.bbox[1]).toBeGreaterThan(b.bbox[3]);
    expect(pixel(e, price.bbox[2] + 5, (price.bbox[1] + price.bbox[3]) / 2)).toBe("#ffffff");
  });
  it("連換三次底色、中間改短：段落右緣外面不留舊底色", () => {
    const e = open(latin("Résumé"));
    edit(e, s => s, "#ff0000"); edit(e, s => s, "#00ff00");
    edit(e, s => s.replace("de nouveaux", "des"), null);
    const b = edit(e, s => s, "#dae8fc");
    const r = e.renderRGB(0, 4);
    const y0 = Math.round(b.bbox[1] * 4) - 24, y1 = Math.round(b.bbox[3] * 4) + 80;
    let bad = 0;
    for (let y = y0; y < y1; y++) for (let x = 100; x < r.width; x++) {
      const k = (y * r.width + x) * 3, [R, G, B] = [r.data[k], r.data[k + 1], r.data[k + 2]];
      if ((R > 200 && G < 215 && B < 215 && R - G > 30) || (G > 200 && R < 215 && B < 215 && G - R > 30)) bad++;
    }
    expect(bad).toBe(0);
  });
  it("coverOldBase、growWithText：只差一點點才蓋、旁邊有東西就不擴大", () => {
    const paint: Rect = [70, 100, 500, 160];
    expect(coverOldBase(paint, [[70, 100, 503, 162]], () => false)).toEqual([70, 100, 503, 162]);
    expect(coverOldBase(paint, [[70, 100, 503, 160]], () => true)).toEqual(paint);
    expect(coverOldBase(paint, [[0, 0, 595, 842]], () => false)).toEqual(paint);
    expect(coverOldBase(paint, [[70, 150, 503, 160]], () => false)).toEqual(paint);
    expect(growWithText(paint, 190, true)).toEqual([70, 100, 500, 190]);
    expect(growWithText(paint, 190, false)).toEqual(paint);
  });
});

describe("換行處的空白", () => {
  const KO = ["이번 분기 매출은 꾸준히 성장했습니다. 다음 주에 예산과 채용 계획, 고객 의견을", "검토한 뒤 최종 승인하겠습니다."];
  it("用替代字型加長的韓文段落：存檔再打開，每個空白都還在（以前「최신 상황」變成「최신상황」）", () => {
    const e = open(pdf("NotoSansKR-Regular.ttf", [...KO.map((text, k) => ({ text, x: 60, y: 700 - 18 * k })), { text: "가격: 개당 1,280 원", x: 60, y: 620 }]));
    const add = " 또한 각 지표의 변화와 후속 실행 일정을 지속적으로 확인하여 모든 부서가 최신 상황을 신속히 파악하고 QA 팀과 함께 관련 업무를 완료할 수 있도록 하겠습니다. 그리고 영업 부서는 매주 새로운 결과를 공유합니다.";
    // 原字型沒有新字：用另一套字型（明朝體）寫
    e.addFallbackFont("Noto Serif KR", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSerifKR-Regular.ttf"))), [], { kind: "serif", weight: 400, region: "KR" });
    const want = longest(e).text.trimEnd() + add;
    edit(e, () => want, "#ffffff", true);
    const b = longest(open(e.save()));
    expect(b.lineIds.length).toBeGreaterThan(3);
    expect(b.text.trimEnd()).toBe(want);
  });
});
