# 用本機的 Microsoft Word 產生「真正由 Word 匯出」的中文 PDF 測試檔（規格書驗收第 1 項）。
# 執行：powershell -ExecutionPolicy Bypass -File tests/make_word_fixture.ps1   （在 web/ 底下）
$ErrorActionPreference = "Stop"
$out = Join-Path $PSScriptRoot "fixtures\word.pdf"
$word = New-Object -ComObject Word.Application
$word.Visible = $false
try {
  $doc = $word.Documents.Add()
  $sel = $word.Selection
  $sel.Font.Name = "Microsoft JhengHei"
  $sel.Font.Size = 20
  $sel.Font.Bold = 1
  $sel.TypeText("報價單")
  $sel.TypeParagraph()
  $sel.Font.Bold = 0
  $sel.Font.Size = 12
  $sel.TypeText("客戶名稱：大同文具行　　報價日期：2026 年 12 月 5 日")
  $sel.TypeParagraph()
  $sel.Font.Name = "Arial"
  $sel.TypeText("Quotation No. Q-2026-0412")
  $sel.TypeParagraph()
  $sel.Font.Name = "Microsoft JhengHei"

  $table = $doc.Tables.Add($sel.Range, 3, 3)
  $table.Borders.Enable = 1
  $cells = @(
    @("品名", "數量", "單價"),
    @("原子筆", "120", "15"),
    @("筆記本", "40", "60")
  )
  for ($r = 1; $r -le 3; $r++) {
    for ($c = 1; $c -le 3; $c++) {
      $cell = $table.Cell($r, $c)
      $cell.Range.Text = $cells[$r - 1][$c - 1]
      $cell.Range.Font.Name = "Microsoft JhengHei"
      $cell.Range.Font.Size = 12
      if ($r -eq 1) { $cell.Shading.BackgroundPatternColor = 14348258 }  # 淺綠底色（BGR）
    }
  }
  # 17 = wdExportFormatPDF
  $doc.ExportAsFixedFormat($out, 17)
  $doc.Close([ref]0)
  Write-Output "written $out"
} finally {
  $word.Quit()
}
