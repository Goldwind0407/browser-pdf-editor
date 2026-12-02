# PDF 文字編輯器（網頁版）開發進度

自動開發用的工作清單。每次喚醒：讀這份 → 做下一個未完成項目 → 測試 → 更新這份 → 本機 git commit。

規格書：https://claude.ai/artifact/1WSEpJSTPSqjRFB8toNa7R

## 界線
- 只動 `c:\Users\User\Desktop\test` 內的檔案。
- 對外 / 花錢動作（GitHub push、部署、註冊帳號、買網域、AdSense）→ 列到「待使用者決定」，不自己做。

## 里程碑
- [x] M0 技術驗證（spike/，6/6 通過）
- [x] M1 專案骨架：`web/` Vite + TypeScript（不用框架）、AGPL LICENSE、README、git init
- [ ] M2 核心引擎（Web Worker）：開檔檢查、文字區塊擷取＋同行合併、字型決策（原字型 ToUnicode＋字形墨跡檢查 → 思源黑體 → 標準字型）、背景色偵測、redaction＋寫字、復原/重做、下載（subsetFonts）
- [ ] M3 Node 自動測試：把 spike 的關卡變成測試案例（多種測試 PDF：中文子集、英文、底色、密碼、掃描檔、多頁）
- [ ] M4 介面：拖放區、頁面渲染與縮放/換頁、文字方框、左側清單、編輯面板、即時預覽、範圍調整、下載與未存提醒
- [ ] M5 字型：思源黑體 Regular（靜態字重）按需載入＋快取；評估精簡字集＋完整字型備援
- [ ] M6 瀏覽器自動測試（Playwright）：開檔→改字→下載→驗證；確認零上傳請求
- [ ] M7 網站內容：繁中說明/FAQ/隱私權/使用條款（含禁止變造文件）、頁尾原始碼連結、SEO meta
- [ ] M8 驗收：規格書 10 項逐條檢查，寫驗收報告

## 待使用者決定
- 缺字時：整段換思源黑體（目前）vs 只換缺的字（同行混字型）
- 提供一份真實 Word 匯出的中文 PDF 做測試
- 上線前：GitHub 帳號 / Cloudflare 帳號 / 網域

## 紀錄
- 2026-12-02 M0 完成。
- 2026-12-02 M1 完成：web/（Vite 8 + TS、mupdf 1.28.6、vitest）、AGPL LICENSE（取自 mupdf 套件）、README、git init。gnu.org 連不上，授權全文改從 mupdf 套件複製。
