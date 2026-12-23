// Google AdSense 設定。兩個都留空 = 完全沒有廣告（目前的狀態）。
//
// 開啟步驟：
//   1. 使用者申請 AdSense，拿到發布商 ID（ca-pub- 開頭的 16 位數字），填到 CLIENT。
//      → 每一頁加上 AdSense 程式碼（Google 審核網站要用）、產生 public/ads.txt、
//        隱私權政策換成廣告說明（記得同時更新 content.mjs 的「最後更新」日期）。
//      同時要在 public/_headers 的 Content-Security-Policy 加上 Google 的來源（沒加會建置失敗，因為廣告會被擋）。
//      歐洲經濟區／英國／瑞士的同意視窗：在 AdSense 後台「隱私權與訊息」建立 GDPR 訊息，
//      由同一段 AdSense 程式碼顯示，這裡不用另外寫。
//      後台的「自動廣告」請關閉，免得廣告被放進編輯畫面。
//   2. 審核通過後，在後台建立一個「多媒體廣告」單元，把它的 data-ad-slot 數字填到 SLOT。
//      → 工具頁說明下方、說明頁結尾、首頁工具列表下方各放一個廣告位置（不放在編輯畫面裡）。
// 也可以用環境變數 ADSENSE_CLIENT / ADSENSE_SLOT 覆寫（測試用）。
export const ADSENSE_CLIENT = process.env.ADSENSE_CLIENT ?? "";
export const ADSENSE_SLOT = process.env.ADSENSE_SLOT ?? "";
