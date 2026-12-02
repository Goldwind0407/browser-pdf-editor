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

---

# 第二階段驗收（全部功能＋UI 重新設計）

日期：2026-12-02　對照：PROGRESS.md「第二階段」P1–P9

**結論：P1–P9 全部完成。單元測試 98 過（1 個 200 MB 大檔測試需 BIG=1 才跑）、瀏覽器端到端測試 198 過（Chromium／Edge／Firefox／WebKit 各 4 輪全過）。**

| 工具 | 網址 | 端到端測試（4 瀏覽器） | 主要驗證點 |
|---|---|---|---|
| 編輯 PDF（改字＋加文字／圖片／簽名／螢光筆／畫筆／白底／塗黑） | /edit-pdf/ | edit、annot | 原字型改字、缺字備援、往下推、塗黑真的刪字、復原／重做 |
| 簽署 PDF | /sign-pdf/ | page-tools、annot | 開檔直接進簽名模式；手寫／打字／上傳 |
| 加浮水印 | /watermark-pdf/ | process | 文字浮水印、指定頁、即時預覽 |
| 加頁碼 | /add-page-numbers/ | process | 格式、跳過封面、旋轉頁面方向 |
| 合併 PDF | /merge-pdf/ | page-tools | 拖曳排序、保留第一個檔書籤、非 PDF 錯誤 |
| 分割 PDF | /split-pdf/ | page-tools | 自訂範圍、每頁一檔 ZIP、範圍錯誤 |
| 整理頁面 | /organize-pdf/ | page-tools | 拖曳排序＋旋轉＋刪除、縮圖真的畫出 |
| 旋轉 PDF | /rotate-pdf/ | page-tools | 已旋轉頁面累加、結果畫面「接著處理」 |
| 刪除頁面 | /delete-pages/ | page-tools | 點選／鍵盤選取、全刪不可執行 |
| JPG 轉 PDF | /jpg-to-pdf/ | convert | JPEG 不重壓、EXIF 轉正、WebP 由瀏覽器解碼 |
| PDF 轉 JPG | /pdf-to-jpg/ | convert | JPG／PNG、dpi、指定頁、ZIP |
| PDF 轉 Word | /pdf-to-word/ | convert | .docx 可被 python-docx 開啟、掃描檔提示 |
| 壓縮 PDF | /compress-pdf/ | process | 照片 PDF 縮小 > 50%、文字不變 |
| 加密 PDF | /protect-pdf/ | process | AES-256、禁止複製、兩次密碼確認 |
| 解除密碼 | /unlock-pdf/ | process | 錯誤密碼提示、沒加密的檔提示 |

## 版面檢查（自動）
- 9 種語言 × 16 頁（首頁＋15 工具）× 桌面 1280 px／手機 375 px：**沒有橫向捲動、沒有被截斷的按鈕或標題、沒有 JavaScript 錯誤**。
- 繁中 15 個工具開檔後的工作畫面：桌面、手機、深色模式各截圖人工檢視。

## 這一輪檢查找到並修正的問題
1. **整理／分割頁面的縮圖一直是空白**：新 canvas 預設寬 300，「沒畫過」的判斷用寬度 = 0 永遠不成立；舊測試也用寬度判斷所以沒抓到。改用 `data-loaded` 標記，測試改成確認縮圖真的畫出來。
2. 語言提示列中文版「也有English版本」缺空格 → 拉丁字母語言名稱前後加空格。
3. 編輯器在非「改文字」模式時仍顯示文字區塊藍框，容易誤會 → 其他模式隱藏。

## 已知限制（不影響驗收，已在 PROGRESS.md 記錄）
- 頁碼只支援拉丁字元格式；文字浮水印是圖片（任何語言都能用，但不能選取文字）。
- PDF 轉 Word 為重新排版的流動文字，複雜表格／多欄可能不同；掃描檔需要 OCR（暫緩，待使用者決定）。
- Safari 以 WebKit 引擎測試，未在實體 Mac／iPhone 上測。
- 外語內容為自行撰寫，上線前建議母語者校對。
