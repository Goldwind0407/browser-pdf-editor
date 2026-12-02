# 測試版驗收報告

日期：2026-12-02　對照：[企劃規格書](https://claude.ai/artifact/1WSEpJSTPSqjRFB8toNa7R)「驗收標準」10 項

**結論：9 項通過，1 項部分通過（需要一份真正由 Word 匯出的 PDF 才能完整確認）。**

| # | 驗收項目 | 結果 | 證據 |
|---|---|---|---|
| 1 | Word 匯出的中文 PDF，改成原文沒有的字 → 不出現方框，自動改用其他字型 | ⚠ 部分 | 用 PyMuPDF 產生的子集字型 PDF 通過（`engine.test.ts`「原字型缺字」、e2e「缺字備援」）。嘗試用本機 Word 自動匯出時，Word 在背景跳出需要手動按的對話框而卡住，未取得真正的 Word 檔。腳本已備好：`web/tests/make_word_fixture.ps1` |
| 2 | 英文報表改數字 → 字型、字級一致，基線偏差 ≤ 0.5 pt | ✅ | `engine.test.ts`「新文字位置與原文一致」 |
| 3 | 有底色的表格改字 → 看不到白色補丁 | ✅ | 背景色偵測單元測試＋e2e（淺藍底 ±2 色階）＋截圖 |
| 4 | 修改後搜尋舊文字 → 搜不到 | ✅ | 單元與 e2e 都以 MuPDF 重新讀取輸出檔確認舊字不存在；縮小範圍時也會完整刪除 |
| 5 | 有密碼的 PDF → 錯誤訊息、不當機 | ✅ | 單元測試＋4 個瀏覽器 e2e |
| 6 | 掃描檔 → 「無文字層」提示 | ✅ | 單元測試＋4 個瀏覽器 e2e |
| 7 | 20 頁、約 10 MB → 5 秒內顯示第一頁 | ✅ | 9.6 MB 檔：Chromium 0.23 s、Edge 0.36 s、Firefox 0.53 s、WebKit 0.22 s（本機測試，不含首次造訪下載引擎約 4.8 MB 的時間） |
| 8 | Chrome、Edge、Firefox、Safari 都能開檔、修改、下載 | ✅ | Playwright 4 個專案 × 全部 e2e 通過。Safari 以 WebKit 引擎測試，未在實體 Mac 上測 |
| 9 | 開檔到下載之間沒有任何上傳請求 | ✅ | e2e 記錄所有網路請求：只有對本站的 GET，沒有 POST/PUT，也沒有連到其他網站 |
| 10 | 與 Python 版同檔同修改並排比對 → 看不出差異 | ✅ | `web/tests/compare/`：像素差異 **0%**（見 `compare.png`） |

## 比對時的附帶發現

Python 版判斷「原字型有沒有這個字」用的是 `has_glyph`，對子集字型不準，所以第 1 個修改其實改用了系統字型，不是原字型（這次剛好兩者都是微軟正黑體，所以看不出來）。網頁版改用「ToUnicode 對照表＋實際畫出字形」判斷，正確沿用了原字型。

## 測試總表

- 單元測試（Node）：22 項全過 `cd web && npm test`
- 瀏覽器測試（Chromium / Edge / Firefox / WebKit）：6 項 × 4 = 24 項全過 `cd web && npm run test:e2e`

## 尚待使用者處理

見 `PROGRESS.md`「待使用者決定」。
