"""產生 PDF 轉 Excel 的測試檔（用 PyMuPDF，只是測資產生器，不進入產品）。
執行：python tests/make_ledger.py   （在 web/ 底下）

ledger.pdf：
  第 1、2 頁：沒有框線的日記帳（只靠對齊排版），每頁重複頁首、表頭，頁尾有頁碼；
             金額靠右對齊、借貸只填一邊、傳票號碼有前導零、摘要的字間有全形空白。
  第 3 頁：有框線的傳票（表格），含合併儲存格。
"""
import os
import fitz

OUT = os.path.join(os.path.dirname(__file__), "fixtures")
MSJH = "C:/Windows/Fonts/msjh.ttc"

COLS = [  # (標題, 左緣 x, 右緣 x, 對齊)
    ("日期", 40, 100, "l"),
    ("傳票號碼", 110, 165, "l"),
    ("科目代號", 175, 225, "l"),
    ("科目名稱", 235, 320, "l"),
    ("摘　　要", 330, 430, "l"),
    ("借方金額", 440, 495, "r"),
    ("貸方金額", 505, 560, "r"),
]

ROWS = [
    [
        ("2026/01/05", "0001", "1111", "現金", "業主投資", "500,000", ""),
        ("2026/01/05", "0001", "3110", "股本", "業主投資", "", "500,000"),
        ("2026/01/08", "0002", "6112", "租金支出", "一月　租金", "25,000", ""),
        ("2026/01/08", "0002", "1111", "現金", "一月　租金", "", "25,000"),
        ("2026/01/12", "0003", "1191", "存出保證金", "押金", "50,000.50", ""),
    ],
    [
        ("2026/01/15", "0004", "6113", "文具用品", "影印紙", "1,280", ""),
        ("2026/01/15", "0004", "1111", "現金", "影印紙", "", "1,280"),
        ("2026/01/20", "0005", "2171", "應付薪資", "沖轉", "(3,500)", ""),
    ],
]


page_font = fitz.Font(fontfile=MSJH)


def text(page, x, y, s, size=9, right=None):
    """right：靠右對齊到這個 x"""
    if right is not None:
        x = right - page_font.text_length(s, fontsize=size)
    page.insert_text((x, y), s, fontname="msjh", fontsize=size)


def journal_page(doc, rows, n, total):
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="msjh", fontfile=MSJH)
    text(page, 250, 50, "測試商行 日記帳", size=14)
    text(page, 40, 75, "期間：2026/01/01 ~ 2026/01/31")
    y = 105
    for title, x0, x1, al in COLS:
        text(page, x0, y, title, right=x1 if al == "r" else None)
    page.draw_line((40, y + 5), (560, y + 5), width=0.6)  # 表頭底線（只有橫線，不是表格）
    y += 22
    for r in rows:
        for (title, x0, x1, al), v in zip(COLS, r):
            if v:
                text(page, x0, y, v, right=x1 if al == "r" else None)
        y += 18
    text(page, 270, 810, f"第 {n} 頁／共 {total} 頁", size=8)


def voucher_page(doc):
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="msjh", fontfile=MSJH)
    text(page, 250, 60, "轉帳傳票", size=14)
    xs = [40, 140, 330, 445, 560]
    ys = [80, 100, 120, 140, 160]
    for y in ys:
        page.draw_line((xs[0], y), (xs[-1], y), width=0.8)
    for x in xs:
        # 第一列的「傳票編號」跨兩欄：第 3 條直線在第一列不畫
        if x == 330:
            page.draw_line((x, ys[1]), (x, ys[-1]), width=0.8)
        else:
            page.draw_line((x, ys[0]), (x, ys[-1]), width=0.8)
    cells = [
        ["傳票編號", "0006", None, "2026/01/31"],
        ["科目", "摘要", "借方", "貸方"],
        ["6111 薪資支出", "一月薪資", "60,000", ""],
        ["2171 應付薪資", "一月薪資", "", "60,000"],
    ]
    for r, row in enumerate(cells):
        for c, v in enumerate(row):
            if v:
                text(page, xs[c] + 4, ys[r] + 14, v)


def main():
    doc = fitz.open()
    total = len(ROWS) + 1
    for i, rows in enumerate(ROWS):
        journal_page(doc, rows, i + 1, total)
    voucher_page(doc)
    doc.subset_fonts()
    doc.save(os.path.join(OUT, "ledger.pdf"), garbage=4, deflate=True)


if __name__ == "__main__":
    main()
