"""產生 OCR 測試檔 tests/fixtures/ocr.pdf（PyMuPDF）：頁面只有圖片、沒有文字層，模擬掃描檔。

第 1 頁：A4，英文兩行＋中文一行，以 200 dpi 畫成圖片
第 2 頁：掃描圖存成橫的、靠頁面 /Rotate 90 轉正（常見的掃描檔；檢查文字層方向）
執行：python tests/make_ocr.py
"""
import os
import fitz

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "fixtures", "ocr.pdf")
FONT = os.path.join(HERE, "../public/fonts/NotoSansTC-Regular.ttf")


def scan_image():
    src = fitz.open()
    p = src.new_page(width=595, height=842)
    p.insert_font(fontname="tc", fontfile=FONT)
    p.insert_text((72, 120), "Invoice number 2024-117", fontname="helv", fontsize=20)
    p.insert_text((72, 160), "Total amount due: 3,480 USD", fontname="helv", fontsize=20)
    p.insert_text((72, 210), "台北市信義區市府路一號", fontname="tc", fontsize=22)
    return p.get_pixmap(dpi=200, colorspace=fitz.csGRAY)


pix = scan_image()
doc = fitz.open()
page = doc.new_page(width=595, height=842)
page.insert_image(page.rect, pixmap=pix)
# 第 2 頁：頁面本身是橫的（842×595），圖片逆時針轉 90° 放入，再以 /Rotate 90 順時針轉回來 → 畫面上是正的
page = doc.new_page(width=842, height=595)
page.insert_image(page.rect, pixmap=pix, rotate=90)
page.set_rotation(90)
doc.save(OUT, garbage=4, deflate=True)
print("wrote", OUT)
