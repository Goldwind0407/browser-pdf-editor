"""段落重排的測試檔 fixtures/para.pdf（在 web/ 底下執行：.venv/Scripts/python tests/make_para.py）

版面（A4，pt，基線）：
  標題「一、計畫目的」                                  y=80
  P1 中文段落（首行縮排兩字、每行 30 字、行距 20）       y=110,130,150,170
  （段落間距 50：下面有空位）
  P2 中文段落（不縮排、3 行）                            y=220,240,260
  P3 英文段落（靠左、自動換行，緊接在 P2 下面）          約 y=291 起
  編號清單兩項（不能合成一段）                           y=420,440
  有上標的兩行（不能重排）                               y=480,495
  有底線的兩行（不能重排）                               y=530,545
  頁尾                                                    y=800
"""
import os
import fitz

OUT = os.path.join(os.path.dirname(__file__), "fixtures")
MSJH = "C:/Windows/Fonts/msjh.ttc"
NO_START = "，。、；：！？）」』》"

P1 = ("本計畫旨在提升學生的閱讀能力與寫作技巧，透過多元的課程設計與實作活動，培養學生主動學習的態度，"
      "並建立良好的學習習慣。同時結合社區資源，讓學生在真實情境中應用所學，進一步發展解決問題的能力與團隊合作的精神。")
P2 = "第二段說明實施方式：每週安排兩節課進行閱讀討論，並由教師帶領學生完成小組報告，期末舉辦成果發表會展示學習成果。"
P3 = ("The program helps students read more widely and write with confidence. Each week the class meets "
      "twice for discussion, and at the end of the term every group presents its work to parents and teachers.")


def cjk_lines(text, first, full):
    """依字數切行（全形字寬 1em）；行首不放標點：放不下時前一個字一起帶下去"""
    out, k, n = [], 0, first
    while k < len(text):
        cut = min(len(text), k + n)
        while cut < len(text) and text[cut] in NO_START:
            cut -= 1
        out.append(text[k:cut])
        k, n = cut, full
    return out


def main():
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="jh", fontfile=MSJH)
    page.insert_text((72, 80), "一、計畫目的", fontname="jh", fontsize=14)

    lines = cjk_lines(P1, 28, 30)
    assert len(lines) == 4 and all(len(l) == 30 for l in lines[1:3]) and len(lines[0]) == 28, [len(l) for l in lines]
    for k, l in enumerate(lines):
        page.insert_text((96 if k == 0 else 72, 110 + 20 * k), l, fontname="jh", fontsize=12)

    lines = cjk_lines(P2, 30, 30)
    assert len(lines) == 2, [len(l) for l in lines]
    for k, l in enumerate(lines):
        page.insert_text((72, 220 + 20 * k), l, fontname="jh", fontsize=12)
    page.insert_text((72, 260), "第三行。", fontname="jh", fontsize=12)

    page.insert_textbox(fitz.Rect(72, 282, 432, 400), P3, fontname="helv", fontsize=11)

    page.insert_text((72, 420), "1. First item of the list that is fairly long", fontname="helv", fontsize=11)
    page.insert_text((72, 440), "2. Second item", fontname="helv", fontsize=11)

    page.insert_text((72, 480), "The area of a circle equals pi times r", fontname="helv", fontsize=11)
    page.insert_text((72 + fitz.get_text_length("The area of a circle equals pi times r", "helv", 11), 477), "2", fontname="helv", fontsize=7)
    page.insert_text((72, 495), "for every radius.", fontname="helv", fontsize=11)

    page.insert_text((72, 530), "This line has an underlined word somewhere in it", fontname="helv", fontsize=11)
    page.draw_line((150, 532), (200, 532), color=(0, 0, 0), width=0.6)
    page.insert_text((72, 545), "and goes on here.", fontname="helv", fontsize=11)

    page.insert_text((72, 800), "Footer line", fontname="helv", fontsize=10)
    doc.subset_fonts()
    doc.save(os.path.join(OUT, "para.pdf"), garbage=4, deflate=True)


if __name__ == "__main__":
    main()
