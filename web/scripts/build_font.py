"""產生網站用的備援字型：思源黑體 Regular（TrueType 靜態字重）。

為什麼不用官方 OTF：MuPDF 無法子集化 CFF 字型，會把整套 5 MB 字型嵌進 PDF。
TrueType（glyf）可以正常子集化，所以從 Google Fonts 的可變字型取出 wght=400。

用法（在 web/ 底下）：
  python -m venv .venv && .venv/Scripts/pip install fonttools
  .venv/Scripts/python scripts/build_font.py <NotoSansTC[wght].ttf 路徑>
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

src = sys.argv[1] if len(sys.argv) > 1 else "../spike/fonts/NotoSansTC.ttf"
out = "public/fonts/NotoSansTC-Regular.ttf"

font = TTFont(src)
static = instantiateVariableFont(font, {"wght": 400}, updateFontNames=True)
static.save(out)
print("written", out)
