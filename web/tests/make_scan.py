"""掃描檔編輯的測試檔 fixtures/scan.pdf ＋ fixtures/scan.json（在 web/ 底下執行：.venv/Scripts/python tests/make_scan.py）

模擬真實掃描：200 dpi、紙張偏黃帶雜點、字是深灰色、存成 JPEG。頁面只有一張圖，沒有文字層。
scan.json 記下每一行的正確答案（給單元測試用，不必在 Node 裡跑 OCR）：
  text、ink（墨跡外框，pt，模擬 OCR 給的行外框）、size、kind（sans/serif/kai）、bold、
  baseline、x（文字起點）、rule（這一行有底線／表格線，擦字時要留著）
"""
import json
import os

import fitz
import numpy as np

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "fixtures")
F = "C:/Windows/Fonts/"
DPI = 200
PAPER = np.array([246, 240, 222], dtype=np.float64)
INK = np.array([38, 38, 46], dtype=np.float64)

# (文字, 字型檔, 字級, x, 基線 y, 風格, 粗體, 字距)
LINES = [
    ("一、申請人資料", "msjhbd.ttc", 14, 72, 90, "sans", True, 0),
    ("申請人姓名：王小明", "msjh.ttc", 12, 72, 130, "sans", False, 0),
    ("本公司同意依照合約條款辦理退款事宜。", "mingliu.ttc", 12, 72, 165, "serif", False, 0),
    ("Invoice number 2024-117", "arial.ttf", 12, 72, 200, "sans", False, 0),
    ("The quick brown fox jumps over the lazy dog.", "times.ttf", 12, 72, 232, "serif", False, 0),
    ("數量", "msjh.ttc", 11, 80, 272, "sans", False, 0),
    ("120 件", "msjh.ttc", 11, 190, 272, "sans", False, 0),
    ("中華民國一一五年十二月八日", "kaiu.ttf", 12, 72, 320, "kai", False, 0),
    ("核准日期", "msjh.ttc", 12, 72, 355, "sans", False, 6),
]


def draw(page, text, font, size, x, y, spacing):
    name = "f" + "".join(c for c in font.split(".")[0] if c.isalnum())
    page.insert_font(fontname=name, fontfile=F + font)
    if not spacing:
        page.insert_text((x, y), text, fontname=name, fontsize=size)
        return
    fo = fitz.Font(fontfile=F + font)
    for ch in text:
        page.insert_text((x, y), ch, fontname=name, fontsize=size)
        x += fo.text_length(ch, fontsize=size) + spacing


def rules(page):
    """底線（姓名欄）與表格框線"""
    page.draw_line((144, 133), (260, 133), color=(0, 0, 0), width=0.8)
    page.draw_rect(fitz.Rect(72, 255, 300, 280), color=(0, 0, 0), width=0.8)
    page.draw_line((180, 255), (180, 280), color=(0, 0, 0), width=0.8)


def gray(page):
    pix = page.get_pixmap(dpi=DPI, colorspace=fitz.csGRAY)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width).astype(np.float64) / 255


def ink_box(text, font, size, x, y, spacing):
    """只畫這一行（不含框線）量墨跡外框"""
    d = fitz.open()
    p = d.new_page(width=595, height=842)
    draw(p, text, font, size, x, y, spacing)
    g = gray(p)
    ys, xs = np.where(g < 0.5)
    k = 72 / DPI
    return [round(xs.min() * k, 2), round(ys.min() * k, 2), round((xs.max() + 1) * k, 2), round((ys.max() + 1) * k, 2)]


def main():
    src = fitz.open()
    page = src.new_page(width=595, height=842)
    for text, font, size, x, y, _, _, sp in LINES:
        draw(page, text, font, size, x, y, sp)
    rules(page)
    g = gray(page)[..., None]
    rng = np.random.default_rng(7)
    img = PAPER * g + INK * (1 - g)
    # 紙張由上往下稍微變暗（掃描常見的不均勻）＋雜點
    img *= np.linspace(1.0, 0.97, img.shape[0])[:, None, None]
    img += rng.normal(0, 4, img.shape)
    img = np.clip(img, 0, 255).astype(np.uint8)
    h, w = img.shape[:2]
    pix = fitz.Pixmap(fitz.csRGB, w, h, img.tobytes(), False)
    jpg = pix.tobytes("jpg", jpg_quality=85)

    doc = fitz.open()
    out = doc.new_page(width=595, height=842)
    out.insert_image(out.rect, stream=jpg)
    doc.save(os.path.join(OUT, "scan.pdf"), garbage=4, deflate=True)

    # scan_ocr.pdf：同一張圖，加上看不見的文字層（Tesseract 的 GlyphLessFont、Tr 3），模擬已經 OCR 過的掃描檔
    ocr = fitz.open()
    pg = ocr.new_page(width=595, height=842)
    pg.insert_image(pg.rect, stream=jpg)
    font = ocr.get_new_xref()
    ocr.update_object(font, "<< /Type /Font /Subtype /Type1 /BaseFont /GlyphLessFont /Encoding /WinAnsiEncoding >>")
    ops = []
    for text, _, size, x, y, _, _, _ in LINES:
        if text.isascii():
            esc = text.replace("\\", "\\\\").replace("(", r"\(").replace(")", r"\)")
            ops.append(f"BT 3 Tr /GLF {size} Tf 1 0 0 1 {x} {842 - y} Tm ({esc}) Tj ET")
    xref = pg.get_contents()[0]
    ocr.update_stream(xref, ocr.xref_stream(xref) + ("\n" + "\n".join(ops) + "\n").encode())
    kind, val = ocr.xref_get_key(pg.xref, "Resources")
    res = int(val.split()[0]) if kind == "xref" else pg.xref
    ocr.xref_set_key(res, "Font" if kind == "xref" else "Resources/Font", f"<< /GLF {font} 0 R >>")
    ocr.save(os.path.join(OUT, "scan_ocr.pdf"), garbage=4, deflate=True)

    truth = []
    for text, font, size, x, y, kind, bold, sp in LINES:
        truth.append({"text": text, "ink": ink_box(text, font, size, x, y, sp), "size": size, "kind": kind, "bold": bold,
                      "baseline": y, "x": x, "spacing": sp, "rule": text.startswith("申請人姓名") or text in ("數量", "120 件")})
    with open(os.path.join(OUT, "scan.json"), "w", encoding="utf-8") as f:
        json.dump(truth, f, ensure_ascii=False, indent=1)
    print("wrote scan.pdf", len(jpg) // 1024, "KB")


if __name__ == "__main__":
    main()
