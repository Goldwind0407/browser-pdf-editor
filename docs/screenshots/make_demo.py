"""README 截圖用的示範 PDF（內容全是虛構的）：python docs/screenshots/make_demo.py → docs/screenshots/demo.pdf
字型用專案附的開源字型（Montserrat、Lato、Noto Sans TC），而且做成子集，跟一般軟體輸出的 PDF 一樣。"""
import os
import pymupdf

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, "..", "..", "web", "public", "fonts")
f = lambda n: os.path.join(FONTS, n)

doc = pymupdf.open()
page = doc.new_page(width=595, height=842)
page.insert_font(fontname="mb", fontfile=f("Montserrat-Bold.ttf"))
page.insert_font(fontname="lr", fontfile=f("Lato-Regular.ttf"))
page.insert_font(fontname="lb", fontfile=f("Lato-Bold.ttf"))
page.insert_font(fontname="tc", fontfile=f("NotoSansTC-Regular.ttf"))
page.insert_font(fontname="tcb", fontfile=f("NotoSansTC-Bold.ttf"))

navy, gray, ink = (0.11, 0.2, 0.42), (0.42, 0.45, 0.5), (0.13, 0.13, 0.15)
page.draw_rect(pymupdf.Rect(0, 0, 595, 8), color=None, fill=navy)
page.insert_text((56, 80), "Northwind Design Workshop", fontname="mb", fontsize=22, color=navy)
page.insert_text((56, 98), "A free afternoon of hands-on sessions for local makers and small studios", fontname="lr", fontsize=10, color=gray)

y = 150
for label, value in [("Date", "Saturday, January 17, 2027"), ("Time", "1:00 PM - 5:30 PM"), ("Venue", "Harbor Library, Room 204")]:
    page.insert_text((56, y), label, fontname="lb", fontsize=10, color=gray)
    page.insert_text((150, y), value, fontname="lr", fontsize=11, color=ink)
    y += 20

y = 240
page.draw_line((56, y - 14), (539, y - 14), color=(0.85, 0.86, 0.88), width=0.8)
page.insert_text((56, y), "Time", fontname="lb", fontsize=10, color=gray)
page.insert_text((150, y), "Session", fontname="lb", fontsize=10, color=gray)
y += 26
for t, desc in [("1:00 PM", "Welcome and introductions"), ("1:30 PM", "Designing a simple brand kit"), ("3:00 PM", "Coffee break"), ("3:30 PM", "Packaging that tells a story"), ("5:00 PM", "Show and tell")]:
    page.insert_text((56, y), t, fontname="lr", fontsize=11, color=ink)
    page.insert_text((150, y), desc, fontname="lr", fontsize=11, color=ink)
    y += 22
page.draw_line((56, y - 8), (539, y - 8), color=(0.85, 0.86, 0.88), width=0.8)

y += 40
page.insert_text((56, y), "報名方式", fontname="tcb", fontsize=13, color=ink)
y += 22
for line in ["名額有限，請在一月十日前到圖書館服務台或網站報名。", "當天請自備筆電，現場提供飲料與點心。歡迎攜伴參加！"]:
    page.insert_text((56, y), line, fontname="tc", fontsize=11, color=ink)
    y += 19

y += 30
page.insert_text((56, y), "Everyone is welcome. No experience needed.", fontname="lb", fontsize=11, color=navy)
page.insert_text((56, 800), "Northwind Design Workshop  ·  This is a sample document.", fontname="lr", fontsize=8, color=gray)

doc.subset_fonts()
doc.save(os.path.join(HERE, "demo.pdf"), garbage=4, deflate=True)
print("ok")
