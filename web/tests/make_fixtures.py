"""產生自動測試用的 PDF（用 PyMuPDF，只是測資產生器，不進入產品）。
執行：python tests/make_fixtures.py   （在 web/ 底下）
"""
import os
import fitz

OUT = os.path.join(os.path.dirname(__file__), "fixtures")
os.makedirs(OUT, exist_ok=True)
MSJH = "C:/Windows/Fonts/msjh.ttc"


def basic():
    """中文子集字型 + 英文標準字型 + 有底色的中文 + 跨欄的同一行"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="msjh", fontfile=MSJH)
    page.insert_text((72, 100), "報價單 編號 A123", fontname="msjh", fontsize=20)
    page.insert_text((72, 150), "Total: 1,200 USD", fontname="helv", fontsize=14, color=(0.8, 0, 0))
    page.draw_rect(fitz.Rect(60, 190, 400, 240), color=None, fill=(0.85, 0.92, 1.0))
    page.insert_text((72, 222), "交貨日期：十二月五日", fontname="msjh", fontsize=16, color=(0, 0, 0.5))
    # 同一行兩欄，間距很大 → 應拆成兩個區塊
    page.insert_text((72, 300), "品名", fontname="msjh", fontsize=12)
    page.insert_text((300, 300), "數量", fontname="msjh", fontsize=12)
    page.insert_text((72, 340), "Bold Title", fontname="hebo", fontsize=14)
    doc.subset_fonts()
    doc.save(os.path.join(OUT, "basic.pdf"), garbage=4, deflate=True)


def multipage():
    doc = fitz.open()
    for i in range(20):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 100), f"Page {i + 1} heading", fontname="helv", fontsize=18)
        for k in range(30):
            page.insert_text((72, 140 + k * 20), f"Line {k + 1}: lorem ipsum dolor sit amet", fontname="helv", fontsize=11)
    doc.save(os.path.join(OUT, "multipage.pdf"), garbage=4, deflate=True)


def encrypted():
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 100), "secret", fontname="helv", fontsize=14)
    doc.save(os.path.join(OUT, "encrypted.pdf"), encryption=fitz.PDF_ENCRYPT_AES_256, user_pw="1234", owner_pw="5678")


def scanned():
    """只有圖片、沒有文字層"""
    src = fitz.open()
    p = src.new_page(width=300, height=100)
    p.insert_text((20, 60), "Scanned text", fontname="helv", fontsize=24)
    pix = p.get_pixmap(dpi=72)
    doc = fitz.open()
    page = doc.new_page(width=300, height=100)
    page.insert_image(page.rect, pixmap=pix)
    doc.save(os.path.join(OUT, "scanned.pdf"), garbage=4, deflate=True)


def rotated():
    """頁面旋轉 90 度：座標轉換必須正確"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "Rotated page text", fontname="helv", fontsize=14)
    page.set_rotation(90)
    doc.save(os.path.join(OUT, "rotated.pdf"), garbage=4, deflate=True)


def noto():
    """原文就是用思源黑體 Regular（網站提供的同一套字型）"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="noto", fontfile=os.path.join(os.path.dirname(__file__), "../public/fonts/NotoSansTC-Regular.ttf"))
    page.insert_text((72, 100), "會議時間：週一上午", fontname="noto", fontsize=16)
    doc.subset_fonts()
    doc.save(os.path.join(OUT, "noto.pdf"), garbage=4, deflate=True)


def multisubset():
    """兩頁各自內嵌一份微軟正黑體子集：第 1 頁沒有「八」，第 2 頁有（驗證「從同份 PDF 其他頁補字」）"""
    def one(text):
        d = fitz.open()
        p = d.new_page(width=595, height=842)
        p.insert_font(fontname="jh", fontfile=MSJH)
        p.insert_text((72, 100), text, fontname="jh", fontsize=16)
        d.subset_fonts()
        return fitz.open("pdf", d.tobytes(garbage=4, deflate=True))

    doc = one("交貨日期：十二月五日")
    doc.insert_pdf(one("附註：八月起調整"))  # 分別子集化後再合併 → 兩份不同的子集
    doc.save(os.path.join(OUT, "multisubset.pdf"), deflate=True)


def roboto():
    """原文用開源字型 Roboto（網站有提供同一套）：驗證「方法 4」自動補字"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="rob", fontfile=os.path.join(os.path.dirname(__file__), "../public/fonts/Roboto-Regular.ttf"))
    page.insert_text((72, 100), "Invoice 2024", fontname="rob", fontsize=16)
    doc.subset_fonts()
    doc.save(os.path.join(OUT, "roboto.pdf"), garbage=4, deflate=True)


def generic():
    """BaseFont 只寫代號「CIDFont+F2」（瀏覽器列印成 PDF 常見），真實名稱只存在嵌入字型檔裡；
    第二段緊接在下方，用來測試多行文字會不會蓋到下一行"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="jh", fontfile=MSJH)
    page.insert_text((72, 100), "實施目的：", fontname="jh", fontsize=12)
    page.insert_text((90, 116), "激勵雙向對話溝通", fontname="jh", fontsize=12)
    doc.subset_fonts()
    for xref in range(1, doc.xref_length()):
        if doc.xref_get_key(xref, "BaseFont")[0] == "name":
            doc.xref_set_key(xref, "BaseFont", "/CIDFont+F2")
    doc.save(os.path.join(OUT, "generic.pdf"), garbage=4, deflate=True)


def mixed():
    """同一行混用中英文字型與不同顏色（像使用者的「保密 CONFIDENTIAL」），以及同一行但距離很遠的表格欄位"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="jh", fontfile=MSJH)
    page.insert_text((72, 100), "保密", fontname="jh", fontsize=12)
    page.insert_text((100, 100), "CONFIDENTIAL", fontname="hebo", fontsize=12, color=(0.1, 0.3, 0.8))
    page.insert_text((72, 140), "被考評人姓名", fontname="jh", fontsize=11)
    page.insert_text((138, 140), ":", fontname="helv", fontsize=11)
    page.insert_text((142, 140), "李金峰", fontname="jh", fontsize=11, color=(0.1, 0.3, 0.8))
    page.insert_text((360, 140), "開始日期", fontname="jh", fontsize=11)
    doc.subset_fonts()
    doc.save(os.path.join(OUT, "mixed.pdf"), garbage=4, deflate=True)


def pushdown():
    """往下推：標題下方有文字、橫線、色塊、圖片、簽名線，全部都要一起往下移"""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "Software Information", fontname="helv", fontsize=12)
    page.insert_text((72, 118), "OS Name: macOS", fontname="helv", fontsize=10)
    page.draw_line((72, 130), (520, 130), color=(0, 0, 0), width=1)
    page.draw_rect(fitz.Rect(72, 140, 200, 160), color=None, fill=(0.9, 0.9, 0.2))
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 8, 8), False)
    pix.set_rect(pix.irect, (200, 30, 30))
    page.insert_image(fitz.Rect(300, 140, 340, 180), pixmap=pix)
    page.draw_line((72, 700), (250, 700), color=(0, 0, 0), width=0.5)
    page.insert_text((120, 712), "OPERATOR", fontname="helv", fontsize=8)
    doc.save(os.path.join(OUT, "pushdown.pdf"), garbage=4, deflate=True)
    # 同一份，但最下面的內容貼近頁底：往下推會超出頁面
    page.insert_text((72, 835), "Footer near the bottom", fontname="helv", fontsize=8)
    doc.save(os.path.join(OUT, "pushdown-full.pdf"), garbage=4, deflate=True)


def outline():
    """有書籤（目錄）的 3 頁 PDF：確認整理頁面後書籤仍在"""
    doc = fitz.open()
    for i in range(3):
        doc.new_page(width=595, height=842).insert_text((72, 100), f"Chapter {i + 1}", fontname="helv", fontsize=18)
    doc.set_toc([[1, "Chapter 1", 1], [1, "Chapter 2", 2], [1, "Chapter 3", 3]])
    doc.save(os.path.join(OUT, "outline.pdf"), garbage=4, deflate=True)


def big():
    """20 頁、約 10 MB（每頁一張難壓縮的雜訊圖片＋文字）：驗收第 7 項開檔速度。不放進 git。"""
    import random
    random.seed(1)
    doc = fitz.open()
    for i in range(20):
        page = doc.new_page(width=595, height=842)
        w, h = 400, 420
        noise = bytes(random.getrandbits(8) for _ in range(w * h * 3))
        pix = fitz.Pixmap(fitz.csRGB, w, h, noise, False)
        page.insert_image(fitz.Rect(72, 300, 523, 760), pixmap=pix)
        page.insert_text((72, 100), f"Report page {i + 1}", fontname="helv", fontsize=18)
    doc.save(os.path.join(OUT, "big.pdf"), deflate=True)


for fn in (basic, multipage, encrypted, scanned, rotated, noto, multisubset, roboto, generic, mixed, pushdown, outline, big):
    fn()
print("fixtures written to", OUT)
