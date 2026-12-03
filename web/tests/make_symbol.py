"""產生符號字型測試檔 tests/fixtures/symbol.pdf（PyMuPDF）。

模擬排版軟體輸出的數學講義：根號用「符號字型」畫（FontDescriptor 標成 Symbolic，PDF 裡的文字是字母 a），
旁邊的 a、b 與一行 xyz 用一般的斜體字型。兩套都是內嵌的 TrueType 子集。
執行：python tests/make_symbol.py
"""
import os
import fitz

HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "fixtures", "symbol.pdf")
FONTS = os.path.join(HERE, "..", "public", "fonts")

doc = fitz.open()
page = doc.new_page(width=595, height=842)
page.insert_font(fontname="SymF", fontfile=os.path.join(FONTS, "NotoSans-Regular.ttf"))
page.insert_font(fontname="TxtF", fontfile=os.path.join(FONTS, "NotoSerif-Italic.ttf"))
page.insert_text((100, 142), "a", fontname="SymF", fontsize=24)  # 「根號」
page.insert_text((130, 130), "a", fontname="TxtF", fontsize=12)
page.insert_text((130, 146), "b", fontname="TxtF", fontsize=12)
page.insert_text((100, 242), "xyz b", fontname="TxtF", fontsize=12)
# 符號正上方的字：在符號字型的字框（依字型設定算，比畫出來的高很多）裡面、但不在實際筆畫範圍內，改符號時不能被刪掉
page.insert_text((100, 122), "q", fontname="TxtF", fontsize=10)
doc.subset_fonts()

# 符號字型：改名、FontDescriptor 標成 Symbolic（Flags = 4）
for xref in range(1, doc.xref_length()):
    keys = doc.xref_get_keys(xref)
    if "FontName" in keys and "Noto Sans" in doc.xref_get_key(xref, "FontName")[1] and "Serif" not in doc.xref_get_key(xref, "FontName")[1]:
        doc.xref_set_key(xref, "Flags", "4")
        doc.xref_set_key(xref, "FontName", "/ABCDEF+HLLineKin")
    if "BaseFont" in keys:
        name = doc.xref_get_key(xref, "BaseFont")[1]
        if "Noto Sans" in name and "Serif" not in name:
            doc.xref_set_key(xref, "BaseFont", "/ABCDEF+HLLineKin")

doc.save(OUT, garbage=3, deflate=True)
print("wrote", OUT)
