import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as mupdf from "mupdf";
import { pdfToXlsx, parseNumber, columnBreaks } from "../src/core/to-excel";
import { buildXlsx, colName } from "../src/core/xlsx";

const FIX = path.join(__dirname, "fixtures");
const load = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));

type Sheet = { name: string; rows: [string | number | null, string][][] };
/** 用 openpyxl 讀回來（等於 Excel 相容性檢查）；只回傳值，去掉每列尾端的空格 */
function inspect(bytes: Uint8Array): { name: string; values: (string | number | null)[][]; formats: string[][] }[] {
  const file = path.join(os.tmpdir(), `x${Date.now()}${Math.random().toString(36).slice(2)}.xlsx`);
  fs.writeFileSync(file, bytes);
  try {
    const sheets = JSON.parse(execFileSync("python", [path.join(__dirname, "check_xlsx.py"), file], { encoding: "utf-8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } })) as Sheet[];
    return sheets.map(s => {
      const values = s.rows.map(r => { const v = r.map(c => c[0]); while (v.length && v[v.length - 1] === null) v.pop(); return v; });
      return { name: s.name, values, formats: s.rows.map(r => r.map(c => c[1])) };
    });
  } finally { fs.unlinkSync(file); }
}

describe("PDF 轉 Excel", () => {
  it("金額辨識：千分位、括號負數、幣別、前導零的編號", () => {
    expect(parseNumber("1,234")).toEqual({ n: 1234, fmt: "int" });
    expect(parseNumber("50,000.50")).toEqual({ n: 50000.5, fmt: "dec" });
    expect(parseNumber("(3,500)")).toEqual({ n: -3500, fmt: "int" });
    expect(parseNumber("-1,234.56")).toEqual({ n: -1234.56, fmt: "dec" });
    expect(parseNumber("1,234-")).toEqual({ n: -1234, fmt: "int" });
    expect(parseNumber("NT$1,200")).toEqual({ n: 1200, fmt: "int" });
    expect(parseNumber("1111")).toEqual({ n: 1111, fmt: "plain" });
    expect(parseNumber("0")).toEqual({ n: 0, fmt: "plain" });
    for (const s of ["0001", "2026/01/05", "12,345,6", "1.2.3", "-", "現金", "A123", "1234567890123456"]) expect(parseNumber(s), s).toBeNull();
    // 歐洲寫法（點是千分位、逗號是小數點）
    expect(parseNumber("1.234,50")).toEqual({ n: 1234.5, fmt: "dec" });
    expect(parseNumber("12,50")).toEqual({ n: 12.5, fmt: "dec" });
    expect(parseNumber("1.234.567")).toEqual({ n: 1234567, fmt: "int" });
    expect(parseNumber("1 234,50")).toEqual({ n: 1234.5, fmt: "dec" }); // 法文用空格當千分位
    expect(parseNumber("-1.234,56 €".replace(" €", ""))).toEqual({ n: -1234.56, fmt: "dec" });
    // 兩種寫法都說得通的照美式
    expect(parseNumber("1.234")).toEqual({ n: 1.234, fmt: "plain" });
  });

  it("欄名 A、Z、AA", () => {
    expect([0, 25, 26, 27, 701, 702].map(colName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });

  it("欄界：空白通道；只有一段文字的列（標題）不影響", () => {
    const seg = (x0: number, x1: number) => ({ text: "x", x0, x1, y0: 0, y1: 10 });
    const rows = [[seg(0, 30), seg(50, 80)], [seg(0, 20), seg(60, 80)], [seg(10, 70)]];
    expect(columnBreaks(rows)).toEqual([40.5]);
  });

  it("沒有框線的日記帳：欄對齊、金額是數字、重複的表頭與頁碼拿掉、傳票表格照框線分格", () => {
    const r = pdfToXlsx(load("ledger.pdf"), { mode: "single" });
    expect(r.pages).toBe(3);
    expect(r.tables).toBe(1);
    const [sheet] = inspect(r.bytes);
    const v = sheet.values;
    const header = ["日期", "傳票號碼", "科目代號", "科目名稱", "摘要", "借方金額", "貸方金額"];
    // 表頭只出現一次（第 2 頁重複的表頭、頁首被拿掉）
    expect(v.filter(row => row[0] === "日期")).toHaveLength(1);
    expect(v.find(row => row[0] === "日期")).toEqual(header);
    expect(v.filter(row => row.some(c => typeof c === "string" && c.includes("日記帳")))).toHaveLength(1);
    // 頁碼列不在裡面
    expect(v.flat().some(c => typeof c === "string" && /第 \d+ 頁/.test(c))).toBe(false);
    // 8 筆分錄都在，欄位對齊；借貸只填一邊時另一邊是空的
    const entries = v.filter(row => typeof row[0] === "string" && /^2026\/01\/\d\d$/.test(row[0] as string));
    expect(entries).toHaveLength(8);
    expect(entries[0]).toEqual(["2026/01/05", "0001", 1111, "現金", "業主投資", 500000]);
    expect(entries[1]).toEqual(["2026/01/05", "0001", 3110, "股本", "業主投資", null, 500000]);
    expect(entries[2][4]).toBe("一月租金");
    expect(entries[4][5]).toBe(50000.5);
    expect(entries[7]).toEqual(["2026/01/20", "0005", 2171, "應付薪資", "沖轉", -3500]);
    // 借方合計 = 貸方合計 + 沖轉（數字可以直接加總）
    const sum = (k: number) => entries.reduce((s, row) => s + (typeof row[k] === "number" ? (row[k] as number) : 0), 0);
    expect(sum(5)).toBeCloseTo(500000 + 25000 + 50000.5 + 1280 - 3500);
    expect(sum(6)).toBe(500000 + 25000 + 1280);
    // 千分位格式
    const i = v.indexOf(entries[4]);
    expect(sheet.formats[i][5]).toBe("#,##0.00");
    // 第 3 頁的傳票：有框線的表格
    expect(v).toContainEqual(["傳票編號", "0006", null, "2026/01/31"]);
    expect(v).toContainEqual(["6111 薪資支出", "一月薪資", 60000]);
    expect(v).toContainEqual(["2171 應付薪資", "一月薪資", null, 60000]);
  });

  it("每頁一個工作表：每頁都保留自己的表頭", () => {
    const r = pdfToXlsx(load("ledger.pdf"), { mode: "perPage", pageName: "第 {n} 頁" });
    const sheets = inspect(r.bytes);
    expect(sheets.map(s => s.name)).toEqual(["第 1 頁", "第 2 頁", "第 3 頁"]);
    expect(sheets[1].values.some(row => row[0] === "日期")).toBe(true);
    expect(sheets[1].values.some(row => row[0] === "2026/01/15")).toBe(true);
  });

  it("掃描檔：沒有文字", () => {
    const r = pdfToXlsx(load("scanned.pdf"));
    expect(r.chars).toBe(0);
    expect(inspect(r.bytes)).toHaveLength(1);
  });

  it("工作表名稱：不合法字元、太長、重複", () => {
    const sheets = inspect(buildXlsx([{ name: "a/b:c", rows: [["x"]] }, { name: "a/b:c", rows: [] }, { name: "x".repeat(40), rows: [[{ n: 1, fmt: "int" }]] }]));
    expect(sheets.map(s => s.name)).toEqual(["a b c", "a b c 2", "x".repeat(31)]);
  });

  it("其他測試檔都轉得出來，不會出錯", () => {
    for (const f of ["basic.pdf", "multipage.pdf", "para.pdf", "rotated.pdf", "mixed.pdf"]) {
      const r = pdfToXlsx(load(f));
      expect(r.pages, f).toBeGreaterThan(0);
      expect(inspect(r.bytes).length, f).toBe(1);
    }
  });
});

describe("沒有框線的發票（M1）：上方的標題、買受人資料不會擋住表格的欄界", () => {
  /** 仿 invoice.pdf：標題兩段、資料四段、表頭四欄；品名「（年費）」後面緊接數量（全形括號右邊留白，只隔 6 pt） */
  function invoice(): Uint8Array {
    const f = new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/fonts/NotoSansTC-Regular.ttf"))));
    const doc = new mupdf.PDFDocument();
    const ref = doc.addFont(f);
    const hex = (s: string) => [...s].map(ch => f.encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
    const res = doc.newDictionary(); const fonts = doc.newDictionary(); fonts.put("F1", ref); res.put("Font", fonts);
    const items: [number, number, string, number?][] = [
      [30, 60, "範例科技有限公司", 22], [228, 60, "統一發票", 22],
      [30, 100, "買受人：測試商行"], [138, 100, "統一編號：12345678"], [263, 100, "日期：2026 年"], [413, 100, "發票號碼：AB-12345678"],
      [81, 135, "品名"], [159, 135, "數量"], [194, 135, "單價"], [237, 135, "金額"],
      [32, 169, "雲端主機服務（年費）"], [158, 169, "1"], [187, 169, "12,000"], [228, 169, "12,000"],
      [32, 204, "技術支援服務"], [158, 204, "10"], [187, 204, "1,500"], [228, 204, "15,000"],
      [32, 238, "教育訓練課程"], [158, 238, "3"], [187, 238, "8,000"], [228, 238, "24,000"],
      [32, 272, "銷售額合計"], [228, 272, "51,000"],
    ];
    const body = items.map(([x, y, s, size]) => `BT /F1 ${size ?? 12} Tf ${x} ${841.9 - y} Td <${hex(s)}> Tj ET`).join("\n");
    doc.insertPage(-1, doc.addPage([0, 0, 595.3, 841.9], 0, res, body));
    doc.subsetFonts();
    return doc.saveToBuffer("compress=yes").asUint8Array().slice();
  }

  it("品名、數量、單價、金額各一欄，金額是數字", () => {
    const [sheet] = inspect(pdfToXlsx(invoice(), { mode: "single" }).bytes);
    const v = sheet.values.map(r => r.map(c => (typeof c === "string" ? c.normalize("NFKC") : c)));
    const header = v.findIndex(r => r.includes("品名"));
    expect(v[header]).toEqual(["品名", "數量", "單價", "金額"]);
    expect(v[header + 1]).toEqual(["雲端主機服務（年費）".normalize("NFKC"), 1, 12000, 12000]);
    expect(v[header + 2]).toEqual(["技術支援服務", 10, 1500, 15000]);
    expect(v[header + 4]).toEqual(["銷售額合計", null, null, 51000]);
  });
});
