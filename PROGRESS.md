# PDF 文字編輯器（網頁版）開發進度

自動開發用的工作清單。每次喚醒：讀這份 → 做下一個未完成項目 → 測試 → 更新這份 → 本機 git commit。

規格書：https://claude.ai/artifact/1WSEpJSTPSqjRFB8toNa7R

## 界線
- 只動 `c:\Users\User\Desktop\test` 內的檔案。
- 對外 / 花錢動作（GitHub push、部署、註冊帳號、買網域、AdSense）→ 列到「待使用者決定」，不自己做。

## 里程碑
- [x] M0 技術驗證（spike/，6/6 通過）
- [x] M1 專案骨架：`web/` Vite + TypeScript（不用框架）、AGPL LICENSE、README、git init
- [x] M2 核心引擎（Web Worker）：開檔檢查、文字區塊擷取＋同行合併、字型決策（原字型 ToUnicode＋字形墨跡檢查 → 思源黑體 → 標準字型）、背景色偵測、redaction＋寫字、復原/重做、下載（subsetFonts）
- [x] M3 Node 自動測試：把 spike 的關卡變成測試案例（多種測試 PDF：中文子集、英文、底色、密碼、掃描檔、多頁）
- [x] M4 介面：拖放區、頁面渲染與縮放/換頁、文字方框、左側清單、編輯面板、即時預覽、範圍調整、下載與未存提醒
- [x] M5 字型：思源黑體 Regular（靜態字重）按需載入＋快取；評估精簡字集＋完整字型備援
- [x] M5b 同字型補字（使用者 2026-12-02 要求「完全一致」）：字型決策改為 原內嵌字型 → 使用者本機同名字型（Local Font Access API，限 Chrome/Edge，需授權，字型不離開電腦）→ 網站提供的同名開源字型（思源/Noto 等）→ 思源黑體並明確提示「這些字與原字型不同」。不得在網站上提供商用字型。
- [x] M6 瀏覽器自動測試（Playwright）：開檔→改字→下載→驗證；確認零上傳請求
- [x] M7 網站內容：繁中說明/FAQ/隱私權/使用條款（含禁止變造文件）、頁尾原始碼連結、SEO meta
- [ ] M8 驗收：規格書 10 項逐條檢查，寫驗收報告

## 待使用者決定
- 缺字時：整段換思源黑體（目前）vs 只換缺的字（同行混字型）
- 提供一份真實 Word 匯出的中文 PDF 做測試
- 上線前：GitHub 帳號 / Cloudflare 帳號 / 網域

## 紀錄
- 2026-12-02 M0 完成。
- 2026-12-02 M1 完成：web/（Vite 8 + TS、mupdf 1.28.6、vitest）、AGPL LICENSE（取自 mupdf 套件）、README、git init。gnu.org 連不上，授權全文改從 mupdf 套件複製。
- 2026-12-02 M2+M3 完成：`web/src/core/engine.ts`（字型決策 4 層：原字型 → 註冊的同名字型 → 標準字型 → 思源備援並標 exact=false；旋轉頁面以文字方向計算寬度與文字矩陣；放不下丟 overflow 不寫入；復原/重做 30 步；save 在副本上 subsetFonts）、`worker.ts` + `client.ts`（Promise 介面）。測試：`tests/make_fixtures.py` 產生 5 種 PDF，`tests/engine.test.ts` 19 項全過。
  - 已知限制：測試用思源字型暫時讀 `spike/fonts/NotoSansTC.ttf`（可變字型），M5 換成靜態 Regular 並放到 `web/public/fonts/`。
- 2026-12-02 M4+M5+M6 完成：
  - M4 `src/main.ts` 介面：拖放開檔、渲染/縮放/換頁、藍框＋清單（依閱讀順序）、編輯面板（字型一致性提示、背景色自動偵測、範圍調整、即時預覽）、復原/重做（含 Ctrl+Z/Y）、下載、未存提醒、手機版堆疊。
  - M5 字型：官方 CFF OTF 無法被 MuPDF 子集化（會整套 5 MB 嵌入），改用 `scripts/build_font.py` 從 Google Fonts 可變字型取 wght=400 → `public/fonts/NotoSansTC-Regular.ttf`（7.1 MB，OFL）。缺字時才下載；`public/_headers` 設長期快取。精簡字集暫不做（罕用字會再缺字）。
  - M6 Playwright（瀏覽器裝在 `web/.pw-browsers`）：開檔→原字型改字→缺字備援→超寬錯誤→復原重做→下載驗證內容；**零上傳請求**、無 JS 錯誤；密碼/掃描檔提示；375px 寬無水平捲動。3/3 通過。
  - 修正：數字欄位 step 驗證會悄悄擋住送出 → 改 step="any"。
  - 注意（M6）：第一次誤把 Playwright 瀏覽器裝到 %LOCALAPPDATA%\ms-playwright，已刪除我新增的 chromium 兩個資料夾（ffmpeg/webkit/winldd 為原本就有，未動）。
- 2026-12-02 M5b 完成：
  - 引擎 `registerExactFont` 可吃 .ttc 集合並挑出同名字型（msjh.ttc 不會挑錯成 JhengHei UI）；補字後輸出仍子集化。
  - 原文本來就是思源黑體 Regular（Noto Sans TC / Source Han Sans TC 等別名）→ 網站字型即同一套，判定完全一致。
  - 介面：字型不一致時顯示「用我電腦上的『X』補字（完全一致）」按鈕（Local Font Access API，Chrome/Edge，需授權，字型不上傳）；沒裝該字型、沒給權限、不支援的瀏覽器各有說明。
  - `src/core/fontname.ts` 拆出名稱比對，主執行緒不會打包 mupdf。測試：單元 21/21、瀏覽器 4/4（含模擬本機字型流程）。
- 2026-12-02 M7 完成：首頁加入使用步驟、特色、7 題 FAQ、使用須知（禁止變造文件）；`privacy.html`、`terms.html`；SEO meta、Open Graph、JSON-LD（WebApplication + FAQPage）；Vite 多頁輸出。
  - AGPL 合規：`scripts/pack-source.mjs` 在建置時用 `git archive` 產生 `dist/source.zip`（目前 commit 的完整原始碼，約 4 MB），頁尾直接提供下載，不必先有 GitHub。部署前要先 commit。
  - 瀏覽器測試 5/5（新增頁尾連結與 source.zip 檢查）。
