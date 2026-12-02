"""用 python-docx 打開產生的 .docx（Word 相容性檢查），輸出段落文字與圖片數（JSON）。"""
import json, sys
import docx

d = docx.Document(sys.argv[1])
paras = [p.text for p in d.paragraphs]
runs = [{"text": r.text, "bold": r.bold, "italic": r.italic, "size": r.font.size.pt if r.font.size else None,
         "font": r.font.name, "color": str(r.font.color.rgb) if r.font.color and r.font.color.type else None}
        for p in d.paragraphs for r in p.runs if r.text.strip()]
images = len(d.inline_shapes)
sec = d.sections[0]
print(json.dumps({"paras": paras, "runs": runs, "images": images,
                  "page": [sec.page_width.pt, sec.page_height.pt]}, ensure_ascii=False))
