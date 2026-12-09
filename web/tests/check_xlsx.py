"""用 openpyxl 讀 .xlsx（等於 Excel 相容性檢查），輸出每個工作表的名稱與儲存格值、數字格式。
用法：python tests/check_xlsx.py file.xlsx
"""
import json
import sys

import openpyxl

wb = openpyxl.load_workbook(sys.argv[1])
out = []
for ws in wb.worksheets:
    rows = []
    for row in ws.iter_rows():
        rows.append([[c.value, c.number_format] for c in row])
    out.append({"name": ws.title, "rows": rows})
print(json.dumps(out, ensure_ascii=False))
