"""產生技術驗證用的測試 PDF（PyMuPDF，只在本機產生測資用，不會進入產品）。

頁面內容：
  1. 中文標題（微軟正黑體，之後會做成子集字型，模擬 Word 匯出的 PDF）
  2. 英文金額（Helvetica 標準字型）
  3. 淺藍底色區塊上的中文（測背景色偵測與 redaction 填色）
"""
import fitz

doc = fitz.open()
page = doc.new_page(width=595, height=842)  # A4

page.insert_font(fontname="msjh", fontfile="C:/Windows/Fonts/msjh.ttc")

page.insert_text((72, 100), "報價單 編號 A123", fontname="msjh", fontsize=20, color=(0, 0, 0))
page.insert_text((72, 150), "Total: 1,200 USD", fontname="helv", fontsize=14, color=(0.8, 0, 0))

page.draw_rect(fitz.Rect(60, 190, 400, 240), color=None, fill=(0.85, 0.92, 1.0))
page.insert_text((72, 222), "交貨日期：十二月五日", fontname="msjh", fontsize=16, color=(0, 0, 0.5))

doc.subset_fonts()  # 讓中文字型變成子集，只保留用到的字
doc.save("test.pdf", garbage=4, deflate=True)
print("written test.pdf")
