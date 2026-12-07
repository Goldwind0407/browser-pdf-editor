"""產生「依原字型風格挑替代字型」的測試檔 tests/fixtures/style.pdf（PyMuPDF＋fontTools）。

模擬商用字型：拿開源字型改名成華康／文鼎的名稱（字型檔內部名稱也改），讓網站以為原字型是商用字型、
找不到同名字型，只能依風格與粗細挑替代字型。
  第 1 行 明體 DFMingStd-W5（Noto Serif TC 改名）
  第 2 行 楷書 DFKai-SB（全字庫正楷體改名）
  第 3 行 圓體 DFYuanStd-W5（jf open 粉圓改名）
  第 4 行 黑體 DFHeiStd-W3（Noto Sans TC 改名）
  第 5、6 行 粗楷 DFKaiStd-W7、粗圓 DFYuanStd-W9（字型只有一種粗細 → 仿粗體）
執行（web/ 底下）：.venv/Scripts/python tests/make_style.py
"""
import os
import tempfile
import fitz
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "..", "public", "fonts")
OUT = os.path.join(HERE, "fixtures", "style.pdf")
LINES = [
    ("NotoSerifTC-Regular.ttf", "DFMingStd-W5", "明體測試文字"),
    ("TWKai-Regular.ttf", "DFKai-SB", "楷書測試文字"),
    ("JfOpenHuninn-Regular.ttf", "DFYuanStd-W5", "圓體測試文字"),
    ("NotoSansTC-Regular.ttf", "DFHeiStd-W3", "黑體測試文字"),
    ("TWKai-Regular.ttf", "DFKaiStd-W7", "粗楷測試文字"),
    ("JfOpenHuninn-Regular.ttf", "DFYuanStd-W9", "粗圓測試文字"),
]


def renamed(src, name):
    """先只留這一行用到的字（檔案小），再把字型檔內部的名稱全部改成 name"""
    from fontTools import subset
    font = TTFont(src)
    opts = subset.Options()
    opts.name_IDs = ["*"]
    sub = subset.Subsetter(opts)
    sub.populate(text="".join(t for _, _, t in LINES) + "0123456789")
    sub.subset(font)
    for rec in font["name"].names:
        if rec.nameID in (1, 3, 4, 6, 16, 17, 18, 21, 22):
            rec.string = name
    out = os.path.join(tempfile.gettempdir(), name + ".ttf")
    font.save(out)
    return out


doc = fitz.open()
page = doc.new_page(width=595, height=842)
for k, (file, name, text) in enumerate(LINES):
    path = renamed(os.path.join(FONTS, file), name)
    page.insert_font(fontname=f"F{k}", fontfile=path)
    page.insert_text((72, 100 + k * 40), text, fontname=f"F{k}", fontsize=16)
doc.subset_fonts()
# PDF 裡的字型名稱也改成商用字型的名稱
for xref in range(1, doc.xref_length()):
    keys = doc.xref_get_keys(xref)
    for key in ("BaseFont", "FontName"):
        if key in keys:
            val = doc.xref_get_key(xref, key)[1]
            for _, name, _ in LINES:
                if name in val:
                    prefix = val[1:7] if val[7:8] == "+" else "ABCDEF"
                    doc.xref_set_key(xref, key, f"/{prefix}+{name}")
doc.save(OUT, garbage=3, deflate=True)
print("wrote", OUT)
