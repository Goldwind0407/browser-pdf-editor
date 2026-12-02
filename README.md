# PDF 文字編輯器（網頁版）

免費、檔案不上傳、改字保留原字型的線上 PDF 文字修改工具。PDF 全程在瀏覽器裡由 [MuPDF.js](https://mupdf.com/) 處理，不經過任何伺服器。

## 專案結構

| 路徑 | 內容 |
| --- | --- |
| `web/` | 網站本體（Vite + TypeScript，不用框架） |
| `spike/` | 第 1 週技術驗證腳本 |
| `PROGRESS.md` | 開發進度 |

## 開發

```bash
cd web
npm install
npm run dev      # 本機開發伺服器
npm test         # 自動測試
npm run build    # 輸出到 web/dist（純靜態檔，可放任何靜態主機）
```

## 授權

本專案以 **GNU AGPL-3.0** 授權（見 `LICENSE`），因為使用的 MuPDF.js 為 AGPL-3.0。
網站上提供的服務必須同時提供完整原始碼。

字型：思源黑體（Noto Sans TC）為 SIL Open Font License 1.1。

## 使用限制

僅限修改你有權修改的文件。禁止用於變造證明、契約、官方文件或任何不實文件。
