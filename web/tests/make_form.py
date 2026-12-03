"""產生表單測試檔 tests/fixtures/form.pdf（PyMuPDF）。

第 1 頁：姓名（文字）、地址（多行）、同意（勾選框）、方案（單選：basic / pro）、國家（下拉選單）、編號（唯讀）
第 2 頁：備註（文字）
執行：python tests/make_form.py
"""
import os
import fitz

OUT = os.path.join(os.path.dirname(__file__), "fixtures", "form.pdf")

doc = fitz.open()
p1 = doc.new_page(width=595, height=842)
p1.insert_text((72, 80), "Application form", fontsize=18)
labels = [("Name", 130), ("Address", 180), ("I agree", 270), ("Plan", 320), ("Country", 380), ("ID", 430)]
for text, y in labels:
    p1.insert_text((72, y), text, fontsize=11)


def add(page, **kw):
    w = fitz.Widget()
    for k, v in kw.items():
        setattr(w, k, v)
    page.add_widget(w)
    return w


add(p1, field_type=fitz.PDF_WIDGET_TYPE_TEXT, field_name="name", rect=fitz.Rect(160, 115, 420, 137), field_value="", text_fontsize=11)
add(p1, field_type=fitz.PDF_WIDGET_TYPE_TEXT, field_name="address", rect=fitz.Rect(160, 165, 420, 225), field_value="",
    field_flags=fitz.PDF_TX_FIELD_IS_MULTILINE, text_fontsize=10)
add(p1, field_type=fitz.PDF_WIDGET_TYPE_CHECKBOX, field_name="agree", rect=fitz.Rect(160, 258, 176, 274), field_value=False)
add(p1, field_type=fitz.PDF_WIDGET_TYPE_RADIOBUTTON, field_name="plan", rect=fitz.Rect(160, 308, 176, 324), field_value=False, button_caption="basic")
add(p1, field_type=fitz.PDF_WIDGET_TYPE_RADIOBUTTON, field_name="plan", rect=fitz.Rect(240, 308, 256, 324), field_value=False, button_caption="pro")
p1.insert_text((180, 320), "Basic", fontsize=10)
p1.insert_text((260, 320), "Pro", fontsize=10)
add(p1, field_type=fitz.PDF_WIDGET_TYPE_COMBOBOX, field_name="country", rect=fitz.Rect(160, 366, 320, 388),
    choice_values=["Taiwan", "Japan", "United States"], field_value="Taiwan", text_fontsize=10)
add(p1, field_type=fitz.PDF_WIDGET_TYPE_TEXT, field_name="id", rect=fitz.Rect(160, 416, 320, 438), field_value="A-001",
    field_flags=fitz.PDF_FIELD_IS_READ_ONLY, text_fontsize=11)

p2 = doc.new_page(width=595, height=842)
p2.insert_text((72, 80), "Notes", fontsize=14)
add(p2, field_type=fitz.PDF_WIDGET_TYPE_TEXT, field_name="notes", rect=fitz.Rect(72, 100, 500, 124), field_value="", text_fontsize=11)

doc.save(OUT, garbage=3, deflate=True)
print("wrote", OUT)
