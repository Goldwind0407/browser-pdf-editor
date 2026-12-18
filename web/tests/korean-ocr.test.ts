// 韓文 OCR 改用 PaddleOCR 韓文模型（PP-OCRv5 korean mobile，本站自己從官方模型轉成 ONNX，見 scripts/convert_korean_rec.py），
// 手機照片先拉平光線。測試圖都在這裡自己產生：韓文收據 → 模擬手機拍照（斜、模糊、光線不均、雜訊、拍到桌面）
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as mupdf from "mupdf";
import { flattenLighting, looksLikePhoto, PaddleOcr, restoreSpaces, type Img } from "../src/core/paddle-ocr";
import { photo, RECEIPT, RECEIPT2, receipt, receiptText } from "./korean-receipt";
import { paddleModelFor } from "../src/core/paddle-client";
import { linesToText } from "../src/core/paddle-text";
import { mergeReads, type RecRead } from "../src/core/paddle-mix";

describe("選哪個辨識模型", () => {
  it("韓文（可加英文）用韓文模型；韓文混中日文兩個模型一起用；韓文混歐洲語言用 tesseract；其他照舊用多語模型", () => {
    expect(paddleModelFor(["kor"])).toBe("korean");
    expect(paddleModelFor(["kor", "eng"])).toBe("korean");
    expect(paddleModelFor(["kor", "chi_tra"])).toBe("mixed");
    expect(paddleModelFor(["kor", "jpn", "eng"])).toBe("mixed");
    expect(paddleModelFor(["kor", "chi_sim", "jpn"])).toBe("mixed");
    expect(paddleModelFor(["kor", "spa"])).toBeNull();
    expect(paddleModelFor(["kor", "chi_tra", "fra"])).toBeNull();
    expect(paddleModelFor(["chi_tra", "eng"])).toBe("multi");
    expect(paddleModelFor(["eng"])).toBe("multi");
    expect(paddleModelFor([])).toBeNull();
  });
});

describe("照片前處理", () => {
  it("掃描檔、PDF 轉出的圖不算照片；拍到桌面、光線不均的算", () => {
    expect(looksLikePhoto(receipt())).toBe(false);
    const src = mupdf.Document.openDocument(fs.readFileSync(path.join(__dirname, "fixtures/ocr.pdf")), "application/pdf");
    const pix = src.loadPage(0).toPixmap(mupdf.Matrix.scale(200 / 72, 200 / 72), mupdf.ColorSpace.DeviceRGB, false);
    expect(looksLikePhoto({ data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 })).toBe(false);
    expect(looksLikePhoto(photo(receipt(), 3))).toBe(true);
  });

  it("拉平光線：紙張變成接近白色（左上、右下一樣亮），字仍是深色，大小不變", () => {
    const p = photo(receipt(), 3);
    const f = flattenLighting(p);
    expect([f.width, f.height]).toEqual([p.width, p.height]);
    // 紙張上光線最亮與最暗的兩處（避開字）：原本差很多，拉平後都接近白色
    // 一小塊裡最亮的像素＝紙（避開字）
    const at = (img: Img, x: number, y: number) => {
      let m = 0;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) m = Math.max(m, img.data[(Math.round(y + dy) * img.width + Math.round(x + dx)) * 3]);
      return m;
    };
    const bright = [p.width * 0.2, p.height * 0.16], dark = [p.width * 0.8, p.height * 0.84];
    expect(at(p, bright[0], bright[1]) - at(p, dark[0], dark[1])).toBeGreaterThan(30);
    expect(at(f, bright[0], bright[1])).toBeGreaterThan(225);
    expect(at(f, dark[0], dark[1])).toBeGreaterThan(225);
  });
});

describe("PaddleOCR 韓文模型實際辨識", () => {
  it("收據照片（斜 7°／-4°、模糊、光線不均、拍到桌面）：拉平光線、轉正後整張一字不差（價格和品名同一行、詞之間有空格）", async () => {
    const MODELS = path.join(__dirname, "../public/ocr/paddle");
    const model = (n: string) => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(MODELS, n))));
    const wasm = new Uint8Array(fs.readFileSync(path.join(__dirname, "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")));
    const ocr = await PaddleOcr.create(model("PP-OCRv6_det_small.onnx.gz"), model("korean_PP-OCRv5_mobile_rec.onnx.gz"), { binary: wasm });
    for (const [rows, deg] of [[RECEIPT, 7], [RECEIPT2, -4]] as const) {
      const p = photo(receipt(rows as [string, string?][]), deg);
      expect(looksLikePhoto(p)).toBe(true);
      // 和背景執行緒一樣：照片先拉平光線，韓文補空格
      const r = await ocr.recognizePage(flattenLighting(p), undefined, { spaces: true });
      expect(linesToText(r.lines)).toBe(receiptText(rows as [string, string?][]));
    }
    await ocr.release();
  }, 180_000);
});

describe("補回空格", () => {
  it("兩個字之間有一段沒墨跡、比行高 0.17 倍寬的空白才補；字與字之間的小空隙不補", () => {
    // 一行 48 高、200 寬：四個「字」（黑色方塊）在 x 10–40、44–74、100–130、134–164；第二、三個之間空 26 px
    const h = 48, rw = 200, padW = 200, data = new Float32Array(3 * h * padW).fill(1);
    for (const [a, b] of [[10, 40], [44, 74], [100, 130], [134, 164]]) for (let y = 10; y < 38; y++) for (let x = a; x < b; x++) data[y * padW + x] = -1;
    // 每個字在第幾步（共 50 步，每步 4 px）：在方塊中間
    const at = [6, 15, 29, 37];
    expect(restoreSpaces("가나다라", at, 50, data, rw, padW, h)).toBe("가나 다라");
    // 已經有空格的不重複補
    expect(restoreSpaces("가나 다라", [6, 15, 20, 29, 37], 50, data, rw, padW, h)).toBe("가나 다라");
    // 兩邊都是拉丁字母／數字不補（「1」很細、兩旁空白很寬，看起來像空格）
    expect(restoreSpaces("1117", at, 50, data, rw, padW, h)).toBe("1117");
    expect(restoreSpaces("가나1다", at, 50, data, rw, padW, h)).toBe("가나 1다");
  });

  it("斜的照片轉正後分的列：換回原圖座標的框高低不一，仍照列號排", () => {
    const lines = [
      { text: "사과 3개", box: [10, 100, 80, 120] as [number, number, number, number], row: 0 },
      { text: "4,500", box: [300, 135, 360, 155] as [number, number, number, number], row: 0 },
      { text: "우유 1개", box: [12, 130, 82, 150] as [number, number, number, number], row: 1 },
    ];
    expect(linesToText(lines)).toBe("사과 3개 4,500\n우유 1개");
    // 沒有列號（一般掃描）：照框的位置分列
    expect(linesToText(lines.map(({ row: _r, ...l }) => l))).toBe("사과 3개\n우유 1개 4,500");
  });
});

describe("韓文混中文／日文：兩個模型合起來（paddle-mix.ts）", () => {
  const read = (text: string, ps: number[], at: number[], steps = 40): RecRead =>
    ({ text, ps, at, steps, score: ps.reduce((a, b) => a + b, 0) / Math.max(1, ps.length) });
  const multi = new Set([..."大韓民國特別市江南區0123456789:,. "]);
  const korean = new Set([..."서울특별시합계금액원0123456789:,. "]);

  it("認出比較多字的那個當主體：韓文的行用韓文模型，中文的行用多語模型", () => {
    const ko = mergeReads(read(".", [0.7], [10]), multi, read("합계 금액", [1, 1, 1, 1, 1], [2, 4, 6, 8, 10]), korean);
    expect(ko.text).toBe("합계 금액");
    const zh = mergeReads(read("大韓民國", [1, 1, 1, 1], [2, 4, 6, 8]), multi, read("", [], []), korean);
    expect(zh.text).toBe("大韓民國");
  });

  it("另一個模型認得、主體字典沒有的字，照位置插進去；信心太低的不插", () => {
    // 「大韓民國 서울特別市」：多語模型漏了「서울」，韓文模型只認出「서울」
    const m = mergeReads(read("大韓民國特別市", [1, 1, 1, 1, 1, 1, 1], [2, 4, 6, 8, 18, 20, 22]), multi, read("서울", [0.9, 0.57], [12, 15]), korean);
    expect(m.text).toBe("大韓民國서울特別市");
    expect(m.at).toEqual([...m.at].sort((a, b) => a - b));
    const low = mergeReads(read("大韓民國特別市", [1, 1, 1, 1, 1, 1, 1], [2, 4, 6, 8, 18, 20, 22]), multi, read("서울", [0.9, 0.3], [12, 15]), korean);
    expect(low.text).toBe("大韓民國서特別市");
    // 兩個字典都有的字（數字、標點）只用主體的
    const d = mergeReads(read("大韓 2024", [1, 1, 1, 1, 1, 1, 1], [2, 4, 6, 8, 9, 10, 11]), multi, read("2024", [1, 1, 1, 1], [8, 9, 10, 11]), korean);
    expect(d.text).toBe("大韓 2024");
  });

  it("實際辨識：韓文、中文、日文、英文混在同一頁，每一行都對；韓文夾漢字的行兩邊合起來", async () => {
    const MODELS = path.join(__dirname, "../public/ocr/paddle");
    const model = (n: string) => new Uint8Array(zlib.gunzipSync(fs.readFileSync(path.join(MODELS, n))));
    const wasm = new Uint8Array(fs.readFileSync(path.join(__dirname, "../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm")));
    const FONTS = path.join(__dirname, "../public/fonts");
    const rows: [string, string][] = [
      ["NotoSansKR-Regular.ttf", "분기 운영 보고서"],
      ["NotoSansKR-Regular.ttf", "이번 분기 매출은 꾸준히 성장했습니다."],
      ["NotoSansTC-Regular.ttf", "本季營收成長百分之十二，主要來自訂閱服務。"],
      ["NotoSansJP-Regular.ttf", "ありがとうございました。"],
      ["NotoSansKR-Regular.ttf", "합계 금액: 1,280,000원 (부가세 포함)"],
      ["NotoSans-Regular.ttf", "Invoice total: 3,480 USD"],
      ["NotoSansKR-Regular.ttf", "大韓民國 서울特別市 江南區"],
      ["NotoSansKR-Regular.ttf", "감사합니다"],
    ];
    const doc = new mupdf.PDFDocument();
    const res = doc.newDictionary(), fonts = doc.newDictionary();
    const loaded: string[] = [], fos: mupdf.Font[] = [];
    let ops = "";
    rows.forEach(([file, text], k) => {
      let i = loaded.indexOf(file);
      if (i < 0) { i = loaded.push(file) - 1; fos.push(new mupdf.Font("F", new Uint8Array(fs.readFileSync(path.join(FONTS, file))))); fonts.put(`F${i}`, doc.addFont(fos[i])); }
      const hex = [...text].map(ch => fos[i].encodeCharacter(ch.codePointAt(0)!).toString(16).padStart(4, "0")).join("");
      ops += `BT /F${i} 11 Tf 20 ${300 - k * 22} Td <${hex}> Tj ET\n`;
    });
    res.put("Font", fonts);
    doc.insertPage(-1, doc.addPage([0, 0, 360, 330], 0, res, ops));
    const pix = doc.loadPage(0).toPixmap(mupdf.Matrix.scale(200 / 72, 200 / 72), mupdf.ColorSpace.DeviceRGB, false);
    const img: Img = { data: new Uint8Array(pix.getPixels()), width: pix.getWidth(), height: pix.getHeight(), channels: 3 };
    const ocr = await PaddleOcr.create(model("PP-OCRv6_det_small.onnx.gz"), model("PP-OCRv6_rec_small.onnx.gz"), { binary: wasm }, model("korean_PP-OCRv5_mobile_rec.onnx.gz"));
    const got = (await ocr.recognize(img)).map(l => l.text);
    await ocr.release();
    expect(got).toEqual([
      "분기 운영 보고서",
      "이번 분기 매출은 꾸준히 성장했습니다.",
      "本季營收成長百分之十二，主要來自訂閱服務。",
      "ありがとうございました。",
      "합계 금액:1,280,000원 (부가세 포함)",
      "Invoice total: 3,480 USD",
      "大韓民國 서울特別市江南區",
      "감사합니다",
    ]);
  }, 120_000);
});
