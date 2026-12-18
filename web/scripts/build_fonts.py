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
    ("Noto Sans TC", "NotoSansTC", [(w, "notosanstc/NotoSansTC[wght].ttf") for w in ("Light", "Regular", "Medium", "Bold")],
     ["Noto Sans CJK TC", "Source Han Sans TC", "思源黑體"]),
    ("Noto Serif TC", "NotoSerifTC", [(w, "notoseriftc/NotoSerifTC[wght].ttf") for w in ("Light", "Regular", "Medium", "Bold")],
     ["Noto Serif CJK TC", "Source Han Serif TC", "思源宋體"]),
    ("Noto Sans SC", "NotoSansSC", [("Regular", "notosanssc/NotoSansSC[wght].ttf"), ("Bold", "notosanssc/NotoSansSC[wght].ttf")],
     ["Noto Sans CJK SC", "Source Han Sans SC", "Source Han Sans CN", "思源黑体"]),
    ("Noto Sans JP", "NotoSansJP", [("Regular", "notosansjp/NotoSansJP[wght].ttf"), ("Bold", "notosansjp/NotoSansJP[wght].ttf")],
     ["Noto Sans CJK JP", "Source Han Sans JP", "Source Han Sans", "源ノ角ゴシック"]),
    # 日文明體：日文文件、圖片裡的明朝體缺字或改字時用（2026-12-10 加入）
    ("Noto Serif JP", "NotoSerifJP", [(w, "notoserifjp/NotoSerifJP[wght].ttf") for w in ("Regular", "Medium", "Bold")],
     ["Noto Serif CJK JP", "Source Han Serif JP", "Source Han Serif", "源ノ明朝"]),
    ("Noto Sans KR", "NotoSansKR", [("Regular", "notosanskr/NotoSansKR[wght].ttf"), ("Bold", "notosanskr/NotoSansKR[wght].ttf")],
     ["Noto Sans CJK KR", "Source Han Sans KR", "Source Han Sans K", "본고딕"]),
    # 韓文明朝體（바탕）：韓文文件的明朝體標題、內文缺字或改字時用，否則會變成黑體（2026-12-18 加入）
    ("Noto Serif KR", "NotoSerifKR", [("Regular", "notoserifkr/NotoSerifKR[wght].ttf"), ("Bold", "notoserifkr/NotoSerifKR[wght].ttf")],
     ["Noto Serif CJK KR", "Source Han Serif KR", "Source Han Serif K", "본명조"]),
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


WEIGHTS = {"Light": 300, "Regular": 400, "Medium": 500, "Bold": 700}
# 繁中替代字型的風格：原字型是商用字型、電腦也沒有時，依原字型的風格（黑體／明體／楷書／圓體）挑最像的
KIND = {"Noto Sans TC": "sans", "Noto Serif TC": "serif", "Noto Serif JP": "serif", "Noto Serif KR": "serif", "TW-Kai": "kai", "jf open huninn": "rounded"}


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
                axes["wght"] = WEIGHTS[style.replace(" Italic", "").replace("Italic", "Regular")]
                if "wdth" in axes:
                    axes["wdth"] = 100
                if "opsz" in axes:
                    axes["opsz"] = 14
                font = instantiateVariableFont(font, axes, updateFontNames=True)
            font.save(out_path)
        face = {
            "file": out_name, "family": family, "style": style,
            "aliases": [f"{a} {style}" for a in aliases],
            "bytes": os.path.getsize(out_path),
        }
        if family in KIND:
            face.update(kind=KIND[family], weight=WEIGHTS[style])
        catalog.append(face)
        print(f"{out_name}: {os.path.getsize(out_path) / 1048576:.1f} MB")

# ---- 不在 Google Fonts 的繁中替代字型（下載後放在 .font-cache/） ----
# 全字庫正楷體 TW-Kai（國家發展委員會「全字庫」，政府資料開放授權條款－第1版，可商用、需註明出處）
#   https://www.cns11643.gov.tw/opendata/Fonts_Kai.zip 內的 TW-Kai-98_1.ttf（37 MB，超過 Cloudflare 單檔 25 MB 上限）
#   → 只保留 Big5 字集（台灣文件常用的 1.3 萬字）＋標點、全形字元
# jf open 粉圓 2.1（justfont，SIL OFL 1.1）https://github.com/justfont/open-huninn-font/releases
import zipfile
from fontTools import subset as ftsubset

def big5_codepoints(font):
    keep = set(range(0x20, 0x7F)) | set(range(0x3000, 0x3040)) | set(range(0xFF00, 0xFFF0))
    for cp in font.getBestCmap():
        try:
            chr(cp).encode("cp950")
            keep.add(cp)
        except UnicodeEncodeError:
            pass
    return keep

kai_out = os.path.join(OUT, "TWKai-Regular.ttf")
if not os.path.exists(kai_out):
    src = os.path.join(CACHE, "TW-Kai-98_1.ttf")
    if not os.path.exists(src):
        with zipfile.ZipFile(os.path.join(CACHE, "Fonts_Kai.zip")) as z:
            with open(src, "wb") as f:
                f.write(z.read("TW-Kai-98_1.ttf"))
    font = TTFont(src)
    opts = ftsubset.Options()
    opts.name_IDs = ["*"]; opts.name_languages = ["*"]; opts.notdef_outline = True; opts.layout_features = ["*"]
    sub = ftsubset.Subsetter(opts)
    sub.populate(unicodes=big5_codepoints(font))
    sub.subset(font)
    font.save(kai_out)
huninn_out = os.path.join(OUT, "JfOpenHuninn-Regular.ttf")
if not os.path.exists(huninn_out):
    import shutil
    shutil.copy(os.path.join(CACHE, "jf-openhuninn-2.1.ttf"), huninn_out)
for out_name, family, aliases in [("TWKai-Regular.ttf", "TW-Kai", ["全字庫正楷體", "TW-Kai-98_1"]),
                                  ("JfOpenHuninn-Regular.ttf", "jf open huninn", ["jf-openhuninn-2.1", "jf open 粉圓", "jf-openhuninn"])]:
    path = os.path.join(OUT, out_name)
    catalog.append({"file": out_name, "family": family, "style": "Regular", "aliases": aliases,
                    "bytes": os.path.getsize(path), "kind": KIND[family], "weight": 400})
    print(f"{out_name}: {os.path.getsize(path) / 1048576:.1f} MB")

with open(os.path.join(OUT, "catalog.json"), "w", encoding="utf-8") as f:
    json.dump(catalog, f, ensure_ascii=False, indent=1)
print("written", os.path.join(OUT, "catalog.json"), len(catalog), "faces")
