"""驗收第 10 項（Python 版這一半＋比對）：
用原 Python 桌面版 apply_edit() 的同一套邏輯（redaction 聯集範圍＋底色、內嵌字型 has_glyph 判斷、
CJK 缺字改用系統字型、英文改用 base14）對 basic.pdf 做相同 3 個修改，輸出 python.pdf，
再把 web.pdf 與 python.pdf 渲染後並排，算出像素差異。
執行（在 web/ 底下）：python tests/compare/python_edit.py
"""
import os
import fitz

HERE = os.path.dirname(__file__)
SRC = os.path.join(HERE, "../fixtures/basic.pdf")
MSJH = "C:/Windows/Fonts/msjh.ttc"


def norm(name):
    if len(name) > 7 and name[6] == "+":
        name = name[7:]
    return name.lower().replace(" ", "").replace("-", "").replace(",", "")


def extract_original_font(doc, page, span_font):
    target = norm(span_font)
    for xref, ext, ftype, basefont, name, enc, *_ in page.get_fonts(full=True):
        if norm(basefont) == target or target in norm(basefont) or norm(basefont) in target:
            _n, _e, _t, buf = doc.extract_font(xref)
            if buf:
                return buf
    return None


def covers(buf, text):
    f = fitz.Font(fontbuffer=buf)
    return all(ch.isspace() or f.has_glyph(ord(ch)) for ch in text)


def sample_bg(page, rect):
    pix = page.get_pixmap(matrix=fitz.Matrix(3, 3), clip=(rect + (-2, -2, 2, 2)) & page.rect)
    from collections import Counter
    c = Counter()
    for i in range(0, pix.width * pix.height, max(1, pix.width * pix.height // 3000)):
        o = i * pix.n
        c[tuple(pix.samples[o:o + 3])] += 1
    r, g, b = c.most_common(1)[0][0]
    return (r / 255, g / 255, b / 255)


def spans(page):
    out = []
    for b in page.get_text("rawdict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                t = "".join(ch["c"] for ch in s["chars"])
                if t.strip():
                    out.append(dict(text=t, bbox=fitz.Rect(s["bbox"]), font=s["font"], size=s["size"],
                                    color=s["color"], origin=s["chars"][0]["origin"], flags=s["flags"]))
    return out


doc = fitz.open(SRC)
page = doc[0]
report = []
for frm, to in [("報價單", "報價單 編號 A321"), ("交貨", "交貨日期：十二月八日"), ("Total", "Total: 2,100 USD")]:
    s = next(x for x in spans(page) if frm in x["text"])
    fill = sample_bg(page, s["bbox"])
    page.add_redact_annot(s["bbox"], fill=fill)
    page.apply_redactions()
    c = s["color"]
    color = ((c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255)
    buf = extract_original_font(doc, page, s["font"])
    if buf and covers(buf, to):
        key = "EF%d" % len(report)
        page.insert_font(fontname=key, fontbuffer=buf)
        page.insert_text(s["origin"], to, fontsize=s["size"], color=color, fontname=key)
        report.append(f"{to} → 原內嵌字型")
    elif any("\u4e00" <= ch <= "\u9fff" for ch in to):
        page.insert_text(s["origin"], to, fontsize=s["size"], color=color, fontfile=MSJH, fontname="AutoCJK")
        report.append(f"{to} → 系統字型 msjh.ttc")
    else:
        page.insert_text(s["origin"], to, fontsize=s["size"], color=color, fontname="hebo" if s["flags"] & 16 else "helv")
        report.append(f"{to} → base14")
doc.save(os.path.join(HERE, "python.pdf"), garbage=4, deflate=True)
print("\n".join(report))

# ---- 並排比對 ----
def render(path):
    return fitz.open(path)[0].get_pixmap(matrix=fitz.Matrix(2, 2), clip=fitz.Rect(40, 60, 420, 260))

a, b = render(os.path.join(HERE, "web.pdf")), render(os.path.join(HERE, "python.pdf"))
diff = sum(1 for i in range(0, len(a.samples), 3) if abs(a.samples[i] - b.samples[i]) > 40)
total = a.width * a.height
print(f"像素差異：{diff} / {total}（{diff / total:.3%}）")

out = fitz.open()
p = out.new_page(width=a.width * 2 + 30, height=a.height + 40)
p.insert_text((10, 24), "網頁版 (MuPDF.js)", fontname="cjk", fontfile=MSJH, fontsize=16)
p.insert_text((a.width + 40, 24), "Python 版 (PyMuPDF)", fontname="cjk", fontfile=MSJH, fontsize=16)
p.insert_image(fitz.Rect(10, 36, 10 + a.width, 36 + a.height), pixmap=a)
p.insert_image(fitz.Rect(a.width + 40, 36, a.width * 2 + 40, 36 + a.height), pixmap=b)
p.get_pixmap().save(os.path.join(HERE, "compare.png"))
print("written tests/compare/compare.png")
