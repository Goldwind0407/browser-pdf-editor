"""產生大檔實測用的 PDF：1000 頁、約 200 MB（每頁一張無法壓縮的雜訊圖片＋文字）。不放進 git。
執行（在 web/ 底下）：python tests/make_big200.py
"""
import os
import fitz

OUT = os.path.join(os.path.dirname(__file__), "fixtures", "big200.pdf")
MSJH = "C:/Windows/Fonts/msjh.ttc"
doc = fitz.open()
for i in range(1000):
    page = doc.new_page(width=595, height=842)
    w, h = 270, 250  # 約 200 KB 的原始像素，雜訊圖片幾乎壓不小
    pix = fitz.Pixmap(fitz.csRGB, w, h, os.urandom(w * h * 3), False)
    page.insert_image(fitz.Rect(72, 300, 523, 720), pixmap=pix)
    page.insert_font(fontname="jh", fontfile=MSJH)
    page.insert_text((72, 100), f"第 {i + 1} 頁 報告", fontname="jh", fontsize=18)
    page.insert_text((72, 130), f"Page {i + 1} total: 1,200 USD", fontname="helv", fontsize=12)
doc.subset_fonts()
doc.save(OUT, garbage=1, deflate=True)
print(OUT, round(os.path.getsize(OUT) / 1048576, 1), "MB")
