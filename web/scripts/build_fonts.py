"""產生網站提供的開源字型（方法 4：原文用的就是這些開源字型時，可以補出完全相同的字）。

來源：Google Fonts 的 GitHub 原始檔（全部為 SIL OFL 1.1）。
可變字型會裁成 Regular / Bold（拉丁字型另有 Italic / Bold Italic）的 TrueType 靜態字重，
因為 MuPDF 無法子集化 CFF，也不會自己套用可變字型的字重。

用法（在 web/ 底下）：.venv/Scripts/python scripts/build_fonts.py
輸出：public/fonts/*.ttf 與 public/fonts/catalog.json
"""
import json
import os
import urllib.request

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

BASE = "https://raw.githubusercontent.com/google/fonts/main/ofl/"
OUT = "public/fonts"
CACHE = ".font-cache"
os.makedirs(OUT, exist_ok=True)
os.makedirs(CACHE, exist_ok=True)

# family, 檔名前綴, [(style, 來源檔, 是否可變, 斜體)]，aliases = 其他常見的 PDF 字型名稱
FAMILIES = [
    ("Noto Sans TC", "NotoSansTC", [("Regular", "notosanstc/NotoSansTC[wght].ttf"), ("Bold", "notosanstc/NotoSansTC[wght].ttf")],
     ["Noto Sans CJK TC", "Source Han Sans TC", "思源黑體"]),
    ("Noto Serif TC", "NotoSerifTC", [("Regular", "notoseriftc/NotoSerifTC[wght].ttf"), ("Bold", "notoseriftc/NotoSerifTC[wght].ttf")],
     ["Noto Serif CJK TC", "Source Han Serif TC", "思源宋體"]),
    ("Noto Sans SC", "NotoSansSC", [("Regular", "notosanssc/NotoSansSC[wght].ttf"), ("Bold", "notosanssc/NotoSansSC[wght].ttf")],
     ["Noto Sans CJK SC", "Source Han Sans SC", "Source Han Sans CN", "思源黑体"]),
    ("Noto Sans JP", "NotoSansJP", [("Regular", "notosansjp/NotoSansJP[wght].ttf"), ("Bold", "notosansjp/NotoSansJP[wght].ttf")],
     ["Noto Sans CJK JP", "Source Han Sans JP", "Source Han Sans", "源ノ角ゴシック"]),
    ("Noto Sans KR", "NotoSansKR", [("Regular", "notosanskr/NotoSansKR[wght].ttf"), ("Bold", "notosanskr/NotoSansKR[wght].ttf")],
     ["Noto Sans CJK KR", "Source Han Sans KR", "Source Han Sans K", "본고딕"]),
    ("Roboto", "Roboto", [("Regular", "roboto/Roboto[wdth,wght].ttf"), ("Bold", "roboto/Roboto[wdth,wght].ttf"),
                          ("Italic", "roboto/Roboto-Italic[wdth,wght].ttf"), ("Bold Italic", "roboto/Roboto-Italic[wdth,wght].ttf")], []),
    ("Open Sans", "OpenSans", [("Regular", "opensans/OpenSans[wdth,wght].ttf"), ("Bold", "opensans/OpenSans[wdth,wght].ttf"),
                               ("Italic", "opensans/OpenSans-Italic[wdth,wght].ttf"), ("Bold Italic", "opensans/OpenSans-Italic[wdth,wght].ttf")], []),
    ("Lato", "Lato", [("Regular", "lato/Lato-Regular.ttf"), ("Bold", "lato/Lato-Bold.ttf"),
                      ("Italic", "lato/Lato-Italic.ttf"), ("Bold Italic", "lato/Lato-BoldItalic.ttf")], []),
    ("Montserrat", "Montserrat", [("Regular", "montserrat/Montserrat[wght].ttf"), ("Bold", "montserrat/Montserrat[wght].ttf"),
                                  ("Italic", "montserrat/Montserrat-Italic[wght].ttf"), ("Bold Italic", "montserrat/Montserrat-Italic[wght].ttf")], []),
    ("Inter", "Inter", [("Regular", "inter/Inter[opsz,wght].ttf"), ("Bold", "inter/Inter[opsz,wght].ttf"),
                        ("Italic", "inter/Inter-Italic[opsz,wght].ttf"), ("Bold Italic", "inter/Inter-Italic[opsz,wght].ttf")], []),
    ("Source Sans 3", "SourceSans3", [("Regular", "sourcesans3/SourceSans3[wght].ttf"), ("Bold", "sourcesans3/SourceSans3[wght].ttf"),
                                      ("Italic", "sourcesans3/SourceSans3-Italic[wght].ttf"), ("Bold Italic", "sourcesans3/SourceSans3-Italic[wght].ttf")],
     ["Source Sans Pro"]),
    ("Noto Sans", "NotoSans", [("Regular", "notosans/NotoSans[wdth,wght].ttf"), ("Bold", "notosans/NotoSans[wdth,wght].ttf"),
                               ("Italic", "notosans/NotoSans-Italic[wdth,wght].ttf"), ("Bold Italic", "notosans/NotoSans-Italic[wdth,wght].ttf")], []),
    ("Noto Serif", "NotoSerif", [("Regular", "notoserif/NotoSerif[wdth,wght].ttf"), ("Bold", "notoserif/NotoSerif[wdth,wght].ttf"),
                                 ("Italic", "notoserif/NotoSerif-Italic[wdth,wght].ttf"), ("Bold Italic", "notoserif/NotoSerif-Italic[wdth,wght].ttf")], []),
    ("Poppins", "Poppins", [("Regular", "poppins/Poppins-Regular.ttf"), ("Bold", "poppins/Poppins-Bold.ttf"),
                            ("Italic", "poppins/Poppins-Italic.ttf"), ("Bold Italic", "poppins/Poppins-BoldItalic.ttf")], []),
]


def fetch(path):
    local = os.path.join(CACHE, path.replace("/", "_"))
    if not os.path.exists(local):
        url = BASE + urllib.parse.quote(path)
        print("download", url)
        urllib.request.urlretrieve(url, local)
    return local


catalog = []
for family, prefix, styles, aliases in FAMILIES:
    for style, src in styles:
        out_name = f"{prefix}-{style.replace(' ', '')}.ttf"
        out_path = os.path.join(OUT, out_name)
        if not os.path.exists(out_path):
            font = TTFont(fetch(src))
            if "fvar" in font:
                axes = {a.axisTag: a.defaultValue for a in font["fvar"].axes}
                axes["wght"] = 700 if "Bold" in style else 400
                if "wdth" in axes:
                    axes["wdth"] = 100
                if "opsz" in axes:
                    axes["opsz"] = 14
                font = instantiateVariableFont(font, axes, updateFontNames=True)
            font.save(out_path)
        catalog.append({
            "file": out_name, "family": family, "style": style,
            "aliases": [f"{a} {style}" for a in aliases],
            "bytes": os.path.getsize(out_path),
        })
        print(f"{out_name}: {os.path.getsize(out_path) / 1048576:.1f} MB")

with open(os.path.join(OUT, "catalog.json"), "w", encoding="utf-8") as f:
    json.dump(catalog, f, ensure_ascii=False, indent=1)
print("written", os.path.join(OUT, "catalog.json"), len(catalog), "faces")
