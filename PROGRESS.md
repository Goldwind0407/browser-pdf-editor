# PDF 文字編輯器（網頁版）開發進度

自動開發用的工作清單。每次喚醒：讀這份 → 做下一個未完成項目 → 測試 → 更新這份 → 本機 git commit。

規格書：https://claude.ai/artifact/1WSEpJSTPSqjRFB8toNa7R

## 界線
- 只動 `c:\Users\User\Desktop\test` 內的檔案。
- 對外 / 花錢動作（GitHub push、部署、註冊帳號、買網域、AdSense）→ 列到「待使用者決定」，不自己做。
- **OCR（掃描檔辨識文字）要不要做？**（第二階段 P7 評估）
  - 可行做法：tesseract.js（Apache-2.0，純瀏覽器執行，不上傳）。程式本體＋WASM 幾 MB；每種語言另需辨識資料，快速版約數 MB、精準版可到數十 MB（中日韓較大）。
  - 速度：電腦上一頁約數秒到十幾秒，手機更慢；中文準確度明顯不如英文。
  - 部署注意：Cloudflare Pages 單檔上限 25 MiB，精準版中文資料可能超過，需改用快速版或拆檔；或從第三方 CDN 載入（不傳使用者資料，但多一個外部連線，隱私權政策要寫）。
  - 建議：先上線不含 OCR 的版本，看「掃描檔」相關搜尋流量再決定；要做的話先支援英文＋繁中快速版。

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
- [x] M8 驗收：規格書 10 項逐條檢查，寫驗收報告（`ACCEPTANCE.md`：9 通過、1 部分）

## 第二階段（2026-12-02 使用者：「該有的功能全部做一做，並重新設計 UI」）
參考 iLovePDF / Sejda / Smallpdf / PDF24 的免費與付費功能。全部在瀏覽器處理、不上傳、不限次數。
- [x] P1 架構與 UI 重新設計：共用版型（頂部導覽＋工具選單＋語言切換＋頁尾）、首頁改為工具總覽（卡片格狀）、每個工具獨立頁面 `/{語言}/{工具}/`（例：/zh-tw/merge-pdf/）、設計系統（色彩、按鈕、卡片、深色模式）。編輯器搬到 /edit-pdf/。
- [x] P2 共用工具頁框架：多檔選取／拖放、檔案清單（縮圖、拖曳排序、移除）、選項面板、執行進度、結果下載（單檔或 ZIP）。（`src/tools/framework.ts`；「接著用下一個工具」連結併入 P8）
- [x] P3 頁面工具（引擎 `ops.ts`＋單元測試）：合併、分割（範圍／每頁一檔）、整理頁面（縮圖拖曳排序、旋轉、刪除）、旋轉、刪除頁面。（`src/tools/page-tools.ts`、`src/core/ops-worker.ts`；e2e `e2e/page-tools.spec.ts` 4 瀏覽器全過）
- [x] P4 轉換工具：圖片（JPG/PNG/WebP）轉 PDF、PDF 轉 JPG／PNG（ZIP）。（`src/tools/convert-tools.ts`；JPEG 原檔放入不重壓、依 EXIF 轉正；WebP／HEIC 等交給瀏覽器解碼）
- [x] P5 處理工具：壓縮（圖片重新編碼降解析度＋清理）、浮水印（文字／角度／透明度）、加頁碼、加密（AES-256）、解除密碼（需原密碼）。
  - [x] P5a 引擎 `src/core/process.ts`＋單元測試（壓縮、浮水印、頁碼、加密、解除密碼）
  - [x] P5b 介面（5 個工具頁）＋e2e（`src/tools/process-tools.ts`）
- [x] P6 編輯器新增：加文字方塊、插入圖片、簽名（手寫／打字／上傳圖）、螢光筆、畫筆、白底遮蓋、塗黑（真正刪除底下內容）。
  - [x] P6a 引擎 `addObject`（文字方塊、圖片／簽名、畫筆、螢光筆、白底遮蓋、塗黑）＋單元測試；與改字共用復原／重做與存檔後重放
  - [x] P6b 編輯器介面：工具列模式切換、在頁面上拖拉放置、簽名板（手寫／打字／上傳）＋e2e
- [x] P7 PDF 轉 Word（文字型 PDF → .docx）；OCR 評估（tesseract.js，資料檔大，可能延後）。
  - 做法：MuPDF 結構化文字逐字取字型／字級／粗斜體／顏色 → 段落（對齊、縮排、段前距）＋圖片＋每頁分頁；自寫 .docx 產生器（`src/core/docx.ts`，不加套件）。
  - OCR：評估後暫緩，列入「待使用者決定」。
- [x] P8 每個工具 9 種語言的頁面內容（標題、描述、步驟、FAQ）、sitemap、工具間互相連結。
  - [x] P8a 架構：每個工具「接著處理」清單（NEXT）、結果畫面顯示、更多工具優先排序；簽署 PDF 頁（開檔直接進簽名模式）；內容格式＋共用 FAQ；英文、繁中、簡中內容
  - [x] P8b 日文、韓文內容
  - [x] P8c 西、葡、德、法內容
- [x] P9 全部工具的瀏覽器測試（4 種瀏覽器）、截圖檢查、驗收紀錄。
注意：mupdf 用選項存檔會改到目前文件（加密設定會殘留）→ 每個工具都在新開的副本上處理。

## 待使用者決定
0. **品牌名稱與網域**：名稱已定為 **SameFontPDF**（2026-12-03，9 語系統一使用，改 `web/scripts/i18n/tools.mjs` 的 `site` 即可）。網域待購買（建議 samefontpdf.com）。
1. ~~**真正的 Word 匯出 PDF**~~：2026-12-02 已用 Word 實際匯出的檔案補測通過（見 ACCEPTANCE.md）。
2. **缺字時的策略**：整段換字型（目前，同一段字型一致）vs 只換缺的那幾個字（其餘保留原字型，但同一行混兩種字型）。
3. **上線（對外動作，需要你的帳號）**：
   - Cloudflare 帳號 → 部署 `web/dist`（免費，`*.pages.dev` 網址可先用）
   - 網域（約 NT$300–500/年）→ 申請 AdSense 必須要有
   - GitHub（選用）→ 原始碼已用 `source.zip` 滿足 AGPL，GitHub 只是方便
4. **加廣告前**：隱私權政策要加上 Cookie／廣告說明，並依 AdSense 規定提供同意選項（9 種語言都要改）。
5. **部署時設定 `SITE_URL`**（例如 `SITE_URL=https://你的網域 npm run build`）：才會輸出 hreflang、canonical、sitemap.xml、robots.txt，多語系 SEO 才完整。
6. **翻譯審閱**：9 種語言的介面、FAQ、隱私權政策、使用條款是我翻的，正式上線前建議找母語者（至少法律頁面）看過。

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
- 2026-12-02 M8 完成：`ACCEPTANCE.md`。
  - 瀏覽器測試擴充到 Chromium / Edge（本機）/ Firefox / WebKit：24/24；單元 22/22。
  - 9.6 MB、20 頁檔第一頁 0.2–0.5 秒（本機）。
  - 與 Python 版並排：像素差異 0%（`web/tests/compare/`）。順便發現 Python 版的 has_glyph 對子集字型不準。
  - 引擎改進：刪除範圍取「使用者範圍 ∪ 原始範圍」（沿用 Python 版），縮小範圍也不會殘留舊字。
  - Word 自動匯出卡在背景對話框，已只結束我啟動的那個 WINWORD 程序；改列待使用者決定。
  - 註：`npx vite-node` 第一次執行時把 vite-node 下載到 npm 的全域快取（AppData），只是快取，未安裝到系統。
- 2026-12-02 補字方法 2/3/4（使用者要求）：
  - 方法 2：缺字時翻遍整份文件同家族同樣式的內嵌子集；一句話可混用同一套字型的不同子集（分段 Tj），仍判定完全一致。區塊合併改為比對去掉子集前綴的名稱，借字後仍是同一個區塊。
  - 方法 3：「選擇字型檔」（所有瀏覽器）。自己讀 OpenType name 表（TTF/OTF/TTC）挑出同名的 face；名稱不符時可用但標示不一致。發現 mupdf `Font.getName()` 只回傳呼叫端傳入的名稱，先前 .ttc 測試是碰巧通過，已修正。
  - 方法 4：`scripts/build_fonts.py` 從 Google Fonts GitHub 產生 40 個開源字重（Noto Sans/Serif TC、Roboto、Open Sans、Lato、Montserrat、Inter、Source Sans 3、Noto Sans/Serif、Poppins；Regular/Bold，拉丁另有斜體）+ `catalog.json`，共約 46 MB，原字型相符時自動下載補字。source.zip 排除字型檔（另由 /fonts/ 提供，可重新產生）。
  - 測試：單元 27/27、瀏覽器 9×4=36/36。FAQ 與隱私權政策同步更新。
  - 方法 5（Google Fonts 即時下載）：使用者考慮中，未做。
- 2026-12-02 多語系（9 種）：en（/）、zh-TW、zh-CN、ja、ko、es、pt-BR、de、fr。
  - `src/i18n/ui.ts` 介面字串（9×約 80 條）；`scripts/i18n/content.mjs` 頁面內容（步驟、特色、7 題 FAQ、隱私權、條款）；`scripts/gen-pages.mjs` 產生 27 個靜態頁＋JSON-LD（WebApplication、FAQPage），設 SITE_URL 時加 hreflang/canonical/sitemap/robots。產生的頁面不進 git。
  - 依瀏覽器語言顯示「切換語言」提示條，不自動轉址（SEO 友善），選擇記在 localStorage。
  - 備援字型依書寫系統挑選：韓文→Noto Sans KR、假名→JP、漢字→依頁面語言（繁中 TC、日文 JP、韓文 KR、其他 SC）、拉丁→Noto Sans；粗體用 Bold。新增 Noto Sans SC/JP/KR（Regular/Bold，約 43 MB）。中日文介面顯示當地通稱（思源黑體／源ノ角ゴシック）。
  - 引擎：多套備援字型、錯誤帶 detail 讓介面翻譯（overflow 寬度、no-font 缺字）。
  - 修正：字型順序依語言（英文版先用中文字型會讓引號變全形；日文頁用繁中字型會出現中文字形）。
  - 測試：單元 31/31（含翻譯完整性）、瀏覽器 22×4=88/88（9 語言頁面、英文完整流程、日文備援、語言建議）。
- 2026-12-02 使用者實測回饋（真實 PDF，BaseFont 為 CIDFont+F2）：
  - 支援多行：每行各自決定字型，行距 = 字級 × 1.2；範圍不夠高時引擎丟 overflow-height（附需要加大多少）。介面輸入換行時自動把「下」延伸，並在範圍蓋到其他文字時警告「那段會被刪除」（PDF 不會自動往下推內容）。
  - 修正：換行被當成缺字。
  - BaseFont 只是代號時，從嵌入字型檔的 name 表讀真實名稱（span.realName），用於本機字型、開源字型、自選字型檔的比對與顯示。readStream 必須在間接參照上呼叫（resolve 後讀不到）。
  - 測試：單元 36/36、瀏覽器 23×4=92/92（含重現使用者情境的 generic.pdf）。
  - 已知：同一行中英文混排、不同字型時會被拆成好幾個區塊（例如「保密」「CONFIDENTIAL」），目前要分開改。
- 2026-12-02 整行編輯（使用者要求，預設開啟、可切回逐區塊、選擇記在 localStorage）：
  - 引擎 `getLines`：同一行、同方向、基線差 < 0.35 字級、間距 ≤ max(4pt, 1.2 字級) 的區塊合成一行；兩段間有空隙補一個空白。表格裡距離遠的欄位不會合併。
  - `applyLineEdit`：以 LCS 比對修改前後文字，沒改到的字保留原區塊的字型、字級、顏色；新插入的字優先沿用「同一種文字（中日韓／其他）」的鄰近區塊（避免中文子集字型寫不出半形標點）。有動字級／顏色才整行覆蓋。
  - 共用寫入 `writeLines`：每段各自 rg / Tf，支援多行。plan.font 標出最不一致那一段的字型，介面據此提示要提供哪個字型。missing 只計入非原字型／非標準字型的段落。
  - 修正 Safari 風險：字型提示區內容沒變就不重建；選到字型檔立刻開始讀（WebKit 在 input 被移除後讀不到檔案）。Playwright Windows 版 WebKit 讀 C:\Windows\Fonts 的檔案偶爾失敗 → 測試改用記憶體內容。
  - 測試：單元 40/40、瀏覽器 24×4=96/96。
- 2026-12-02 多行「往下推」（使用者要求：像文書處理器把下方內容往下推，而不是覆蓋刪除）：
  - 引擎 `captureBelow`：用自訂 mupdf Device（runPageContents，不含註解）記錄切線以下的線條（路徑＋描邊樣式）、圖片，並取得切線以下的文字區塊；文字用原字型重寫（必須是原字型或標準字型），線條與圖片用原本的矩陣 × 往下平移重畫。圖片矩陣要先上下翻轉 [1 0 0 -1 0 1]（MuPDF 與 PDF 的圖片座標方向相反）。
  - 安全檢查（在動文件之前）：內容會超出頁底 → push-overflow（附超出多少）；有圖片或文字跨在切線上、有字型無法原樣重寫、文字不是橫排 → push-unsupported。
  - 介面：多行時出現「下方內容往下推」勾選框（預設開啟、記住），開啟時範圍不延伸、顯示會往下移多少 pt；關閉則回到覆蓋模式（含覆蓋警告）。9 種語言字串。
  - 已知限制：只推同一頁、不會流到下一頁；多欄版面會整頁（所有欄）一起往下；跨切線的表格直線不會被拉長。
  - 測試：單元 44/44（文字、橫線、色塊、圖片、簽名線全部位移一個行距且沒有遺失；超出頁底不改文件）、瀏覽器 25×4=100/100。
- 2026-12-02 直接在頁面上編輯（使用者參考 iLovePDF）：
  - 點頁面上的文字 → 原位置出現編輯框（textarea），用原文外框推出字的上下高度，讓第一行基線落在原基線；字型清單＝真實名稱／BaseFont 清理後（電腦有同名字型就完全一樣）＋網站有的同名開源字型（FontFace 載入）＋語言預設字型；顏色、背景色、粗斜體同原文；輸入時自動變寬、Enter 換行。
  - 點框外或 Ctrl+Enter 套用、Esc 取消、點另一段文字會先套用目前這段；文字變長時範圍右緣自動延伸到編輯框寬度。側邊面板與編輯框雙向同步（字級、顏色即時反映）。換頁、縮放、復原、下載、開新檔前先等套用完成。
  - 修正競態：編輯框要等字型檢查完才出現，若使用者已在其他欄位打字就不搶游標（原本會把字打進錯的欄位）。
  - 測試：單元 44/44、瀏覽器 28×4=112/112（含對齊、Ctrl+Enter、點框外、Esc、切換文字、自動變寬；並重複 5 次確認沒有競態）。
- 2026-12-02 大檔與檔案上限（使用者：Sejda 免費版限 50 MB／200 頁／每小時 3 次，我們能不能做到）：
  - 上一步改用 mupdf journal（只記錄變動物件，不再每次複製整份檔案）。發現：對目前文件存檔（任何選項，含 incremental）都會讓 journal 之後還原錯版本；PDFDocument 的 clone 建構子其實是同一份文件。解法：保留「原始檔＋修改指令清單」，存過檔後的復原／重做改為重開原檔並重放前 n 個修改（之後 journal 又可用）。
  - 記憶體：存檔的副本、緩衝區、渲染圖用完立即 destroy()。
  - 實測 194 MB／1000 頁（tests/make_big200.py 產生，不進 git）。Node：開檔 0.15 秒、改字約 0.04 秒、復原／重做即時、下載 0.7 秒、存檔後復原 0.17 秒；下載時暫時多用約 0.7 GB。Chromium 實際介面：開檔 0.85 秒、跳到第 1000 頁 0.07 秒、改字 0.25 秒、下載 1.8 秒。
  - 上限：電腦 200 MB；手機 60 MB（回報 6 GB 以上記憶體的手機 100 MB）。不限次數、不限頁數。9 種語言的上限文字改成依裝置顯示，首頁特色改為「免費、沒有限制：不限次數、不限頁數，最大 200 MB」。
  - 「切割分次處理再合併」評估後不做：會弄壞書籤、頁內連結、表單與簽章，字型重複使檔案變大，且跨頁補字做不到；記憶體問題的根因是上一步的複製，已解決。
  - 測試：單元 45/45（新增連續 5 次修改→存檔→全部復原、journal 重放）、瀏覽器 114/114；大檔測試 BIG=1 npx vitest run tests/big.test.ts、e2e/big.spec.ts（chromium）。
  - 未驗證：實體手機上的大檔表現（目前只依保守估計設上限）。
- 2026-12-02 P1 完成：`scripts/i18n/tools.mjs`（15 個工具的網址、分類、圖示、9 語言名稱與說明，ready 旗標控制是否上線）、`gen-pages.mjs` 改為首頁（工具總覽）＋各工具頁 `/{語言}/{工具}/`＋隱私權／條款，共用頂部導覽（所有工具下拉選單、檔案不上傳標章、語言選單）與頁尾；`src/shell.ts`（下拉選單、語言建議）、`src/home.ts`、`src/main.ts` 改為依 data-tool 動態載入工具；編輯器搬到 `src/tools/edit.ts` 與 /edit-pdf/。新設計系統（靛藍主色、分類色、卡片、深色模式、手機版）。品牌名暫用「PDF 工具箱／PDF Toolbox」。測試：單元 45、瀏覽器 Chromium 29／Edge 29／Firefox 28／WebKit 28 全過。

### 2026-12-02 第二階段 P2＋P3
- 頁面工具在獨立 Worker（ops-worker）執行；檔案用「轉移」送進去只送一次，之後以編號參照；縮圖捲到才分批畫（上千頁不卡）。
- 修正：模組型 Worker 在 WASM 初始化（頂層 await）期間收到的訊息會遺失 → client 一律等 ready 才送（正式版才會出現，開發模式沒事）。
- 合併保留第一個檔的書籤；分割／整理在原文件副本上 rearrangePages，書籤連結盡量保留；旋轉累加原本的 /Rotate。
- 測試：單元 55 過（1 個大檔測試略過）；e2e 142 過（Chromium／Edge／Firefox／WebKit）。
- 注意：Git Bash 下路徑是小寫 `c:` 時 vitest 會載入兩份而全部失敗，請用 PowerShell 或 `C:` 路徑執行。

### 2026-12-02 第二階段 P4
- 圖片轉 PDF：頁面＝圖片大小／A4／Letter、方向、邊界；JPEG 直接放入（DCTDecode，不失真）；讀 EXIF 方向（手機直拍照片會轉正）；mupdf 不認得的格式（WebP、HEIC、AVIF）先由瀏覽器解碼成 PNG。
- PDF 轉圖片：JPG／PNG、96／150／300 dpi、可指定頁面；每 4 頁一批並顯示進度；多張打包 ZIP。
- 測試：單元 61 過；e2e 150 過（4 種瀏覽器）。

### 2026-12-02 第二階段 P5a（引擎）
- 壓縮：逐一找圖片物件，解碼後依等級縮小（長邊 2400／1600／1100 px）存成 JPEG（品質 82／70／55），只有明顯變小才替換；跳過 1-bit 掃描圖、遮罩、SMask；結果比原檔大就回傳原檔。
- 浮水印：以圖片疊加（文字浮水印將由瀏覽器畫成透明 PNG，任何語言都能用、免下載字型）；透明度用 ExtGState；置中／上／下／平鋪、任意角度；旋轉過的頁面也是正的（viewFrame）。
- 頁碼：內建 Helvetica（不必嵌入字型）、格式 {n}／{total}、6 個位置、起始號碼、指定頁。
- 加密：AES-256；有限制（列印／複製／編輯）時自動產生隨機擁有者密碼。密碼不能含逗號（mupdf 存檔選項以逗號分隔）。
- 解除：要開啟密碼（擁有者密碼也可）；只有權限限制的檔可直接解除。
- 單元測試 72 過。

### 2026-12-02 第二階段 P5b（介面）
- 壓縮（3 級，結果顯示縮小比例）、浮水印（文字或圖片、大小／透明度／角度／位置、指定頁、第一頁即時預覽）、加頁碼（5 種格式、6 個位置、跳過封面、起始號碼）、加密（兩次輸入確認、列印／複製／編輯權限）、解除密碼（加密檔另走流程，先檢查是否需要密碼）。
- 測試：單元 72 過；e2e 174 過（4 種瀏覽器）。
- 已知限制：頁碼只支援拉丁字元格式（內建 Helvetica）；文字浮水印是圖片（無法選取文字），換來任何語言都能用。

### 2026-12-02 第二階段 P6a（編輯器新物件引擎）
- 新物件直接寫進頁面內容（不是註解），任何閱讀器都一樣；座標用頁面座標，旋轉過的頁面也正確。
- 文字方塊：Latin-1 用內建 Helvetica（免嵌入），其他文字用已載入的備援字型（缺字回 no-font，介面先下載字型再重試）。
- 塗黑用 redaction 真正刪除底下文字、圖片像素、線條；白底遮蓋只是蓋住（文字仍可被擷取，介面會說明差別）。
- 螢光筆用 Multiply 混合＋透明度，不會蓋掉字。
- 單元測試 81 過。

### 2026-12-02 第二階段 P6b（編輯器介面）
- 編輯器多一排工具：改文字／加文字／圖片／簽名／螢光筆／畫筆／白底遮蓋／塗黑；非「改文字」模式時頁面上蓋一層繪圖層接收滑鼠、觸控、觸控筆。
- 加文字：點哪裡就在哪裡打字（字級、顏色、粗體），中日韓文字自動下載備援字型；圖片／簽名：點一下放預設大小，或拖拉出框等比例放入。
- 簽名板：手寫（畫布，自動裁切成透明 PNG）、打字（草寫字型）、上傳圖片。
- 白底遮蓋旁邊註明「只是蓋住」，塗黑註明「永久刪除」。
- 新檔 `src/i18n/annot-ui.ts`（9 語言）、`src/tools/img-util.ts`（圖片讀取、裁切，編輯器與轉換工具共用）。
- 測試：單元 81 過；e2e 186 過（4 種瀏覽器；新增 annot.spec 3 個 × 4）。

### 2026-12-02 第二階段 P7（PDF 轉 Word）
- 新工具頁 /pdf-to-word/：文字型 PDF → .docx（字型、字級、粗斜體、顏色、置中／靠右、縮排、段落間距、圖片、分頁）；掃描檔會提示「找不到文字」並只放頁面圖片。
- 產生的檔案用 python-docx 驗證能正常開啟（測試用 venv 在 `web/.venv-docx`，已列入 .gitignore；沒有 venv 時單元測試只檢查 XML）。
- 測試：單元 86 過；e2e 190 過（4 種瀏覽器）。
- OCR 評估結果寫在「待使用者決定」。

### 2026-12-02 第二階段 P8a
- 每個工具頁：標題、描述、3 步驟、專屬 FAQ＋共用 FAQ（不上傳／免費無限制）；FAQ 也輸出 FAQPage 結構化資料。
- 「接著處理」：每個工具指定 4 個最常接著用的工具，處理完在結果畫面顯示，頁尾「更多工具」也優先排它們。
- 新上線「簽署 PDF」頁（/sign-pdf/）：同一個編輯器，開檔後直接進簽名模式。
- 修正：Word 測試在某些主控台編碼下讀到亂碼（python 輸出改固定 UTF-8），先前偶發失敗就是這個原因。
- 測試：單元 91 過。
- P8b：日文、韓文工具頁內容完成（tool-content-2.mjs），內容檢查測試涵蓋 5 種語言。

### 2026-12-02 第二階段 P8c
- 西、葡、德、法工具頁內容完成（tool-content-3/4.mjs）；9 種語言 × 15 個工具都有標題、描述、步驟、FAQ。
- 測試會檢查每個語言、每個工具都有內容，且標題 < 70 字、描述 30–170 字（搜尋結果顯示長度）。
- 設定 SITE_URL 時 sitemap 有 162 個網址（18 頁 × 9 語言）並含 hreflang；未設定時不產生（網域仍待決定）。
- 測試：單元 98 過；e2e 198 過（4 種瀏覽器）。
- 翻譯為自行撰寫，正式上線前建議找母語者快速校對（已在「待使用者決定」的翻譯校對項目內）。

### 2026-12-02 第二階段 P9（驗收）— 第二階段完成
- 9 語言 × 16 頁 × 桌面／手機自動版面檢查全過；繁中各工具工作畫面截圖（桌面、手機、深色）人工檢視。
- 修正：整理／分割縮圖空白（canvas 預設寬 300 導致判斷失效）、中文語言提示列空格、非編輯模式隱藏文字區塊框。
- 測試：單元 98 過；e2e 198 過（4 種瀏覽器）。驗收紀錄見 ACCEPTANCE.md「第二階段驗收」。

### 2026-12-02 真實檔案實測與修正
- 用 7 份真實 PDF（含 Word 匯出中文表單）全面實測，修正 8 個問題（空白缺字、字距略窄、新字分配、WinAnsi 同名字型、ToUnicode 陣列解析、底線被蓋、線寬遺失變粗、直接編輯中按上一步）。詳見 ACCEPTANCE.md「真實檔案實測」。
- 驗收第 1 項改為通過。單元 101 過；e2e 198 過（4 種瀏覽器）。
- README 改寫（英文＋繁中）；推上 GitHub（Goldwind0407/browser-pdf-editor）。

### 2026-12-03 備援字型背景預載、快取設定
- 編輯器開檔後，在瀏覽器空閒時背景下載「這份文件文字」對應的備援字型（繁中 4.1／簡中 6.0／日 3.2／韓 2.9／拉丁 0.3 MB，壓縮後）；之後打原檔沒有的字就不必等。省流量模式或 2G 不預載；失敗不提示，需要時照常下載。只在編輯器開檔後才做，其他工具與一般瀏覽不受影響。
- PDF 引擎本來就在打開工具頁時開始下載（使用者選檔期間載入）。
- 新增 `web/public/_headers`（Cloudflare Pages／Netlify）：/assets/* 快取一年（檔名含雜湊）、/fonts/* 快取 30 天，加 nosniff 與 Referrer-Policy。
- 測試：單元 101 過；e2e 206 過（4 種瀏覽器）。

### 2026-12-03 多語系實測與修正
- 網路下載 15 份 12 種語言的公開 PDF＋7 份使用者檔案實測；修正 Type1/CFF 字寬、零寬字元、相容表意字 ToUnicode、複雜排版文字明確拒絕、換檔記憶體釋放。詳見 ACCEPTANCE.md「多語系實測」。
- 測試：單元 103 過；e2e 206 過（4 種瀏覽器）。
- ~~待決定：是否支援阿拉伯文／印度系／泰文等的改字~~ → 2026-12-03 使用者決定不支援（不加排版引擎）。改字時明確拒絕，訊息改為「不支援」（拿掉「目前還」），其他工具照常可用。


### 2026-12-03 品牌名稱
- 品牌名稱定為 SameFontPDF（取「改字保留原字型」的特色；撞名搜尋未發現同名產品）。9 語系頁首、頁尾、標題、結構化資料都改用此名；README 標題同步。

### 2026-12-03 上線：samefontpdf.com
- 網域 samefontpdf.com（Cloudflare Registrar，自動續約）；Cloudflare Workers（靜態資源）從 GitHub main 自動建置部署，設定在 `web/wrangler.jsonc`（綁定 samefontpdf.com 與 www，不開 workers.dev／預覽網址）。
- 上線檢查：9 語系首頁與工具頁 200、sitemap／robots／source.zip／字型正常、快取與安全標頭生效、canonical／hreflang 指向正式網域。
- 修正：隱私權／條款頁改成 `/privacy/`、`/terms/`（原本 `.html` 在 Workers 會多一次 307 轉址，sitemap 也受影響）。
- e2e 可用 `BASE_URL=https://samefontpdf.com npx playwright test` 直接測正式網站；「沒有上傳」檢查改為只允許對目標網站的 GET。
- 發現：Cloudflare 自動插入 Web Analytics（static.cloudflareinsights.com beacon＋POST /cdn-cgi/rum），與隱私權政策「沒有分析工具」不符 → `_headers` 全站加 `Cache-Control: no-transform`，Cloudflare 不再改寫網頁；上線後確認已無 beacon。
- 正式網站 e2e（4 種瀏覽器）：206 個全過（同時 4 個瀏覽器連線時偶有逾時，降低並行數重跑即過）。
- 注意：Windows 上若工作目錄的磁碟代號是小寫 `c:\`，vitest 會載入兩份模組而全部失敗（"failed to find the current suite"）；用 `C:\` 進入即可。
- 2026-12-03 使用者以實機 Safari 測試正式網站：OK。
- 2026-12-03 Google Search Console：網域資源 samefontpdf.com 驗證完成；已提交 https://samefontpdf.com/sitemap.xml（剛送出顯示 Couldn't fetch，Googlebot UA 實測可讀、XML 正確 162 網址）；首頁已申請索引。
- 2026-12-03 Bing Webmaster Tools：從 GSC 匯入 samefontpdf.com 完成（Yahoo／DuckDuckGo 也用 Bing 索引）。
- 2026-12-03 Bing 已提交 sitemap。搜尋引擎設定完成；下一步：約一週後看 GSC Pages／sitemap 狀態，有流量後處理 AdSense（隱私權政策＋同意選項）。

## 第三階段 A（2026-12-03）：新工具
依競品比較（iLovePDF、Smallpdf、PDF24、Sejda、PDFgear）補上實用功能；網址維持「一個工作一頁」（搜尋入口），不合併成大型工作中心。
- [x] 塗黑 PDF（/redact-pdf/）：沿用編輯器的真正塗黑（刪除底下的文字、圖片像素、線條），開檔直接進塗黑模式。
- [x] 裁切 PDF（/crop-pdf/）：相同邊距或自動裁白邊（低解析度畫頁找內容範圍），可「從這一頁偵測」、預覽框；設定 CropBox，處理 /Rotate。`src/core/pagebox.ts`
- [x] 調整頁面尺寸（/resize-pdf/）：A3/A4/A5/B5/Letter/Legal/Tabloid/自訂，等比例縮放置中或不縮放；保留 /Rotate，註解 Rect／QuadPoints 一起轉換。
- [x] 擷取頁面（/extract-pages/）：縮圖點選（勾選樣式），合成一份或各存一檔（ZIP）。
- [x] PDF 文件資訊（/pdf-metadata/）：讀取／修改標題、作者等；列出隱藏資訊（XMP、附件、JavaScript、私有資料、縮圖、註解），可移除；整份重寫不留舊版本。`src/core/docinfo.ts`
- [x] 修復 PDF（/repair-pdf/）：MuPDF 重建 xref 後整份重寫，回報是否修復、畫不出來的頁面。
- [x] 批次壓縮：壓縮工具可一次加入多個檔，結果打包 ZIP（單檔時介面不變）。
- 介面文字 `src/i18n/more-ui.ts`、SEO 內容 `scripts/i18n/tool-content-5.mjs`（9 語言）；頁面 162 → 216。
- 順便修正：頁面範圍提示依實際頁數（3 頁的檔案不再出現「8-3」）。
- 發現：mupdf.js 對空物件呼叫 resolve() 會丟錯 → `res()` 先檢查（已加單元測試）。
- 測試：單元 122 過；e2e 242 過（4 種瀏覽器，新增 e2e/more.spec.ts 9 項）。
- 下一步（B 階段）：OCR、填寫表單、比較兩份 PDF；之後 C：處理完直接接下一步。

## 第三階段 B（2026-12-03 起）：OCR、填寫表單、比較 PDF
- [x] 填寫 PDF 表單（/fill-pdf-form/）：`src/core/forms.ts` 列出欄位（文字、多行、勾選、單選、下拉／清單、唯讀、簽名欄）、填入後更新外觀、可平面化（只 bake 表單欄位，其他註解保留）。介面：頁面圖片上原位置放輸入框（百分比定位、字級跟著縮放）；頁面圖片不畫欄位外觀（runPageContents＋runPageAnnots），避免字疊兩次。沒有表單時引導到編輯器「加文字」。中文值 MuPDF 會用內建 CJK 字型產生外觀。測試檔 `tests/make_form.py`（PyMuPDF）→ fixtures/form.pdf。單元 5 項、e2e 2 項。
- [x] 比較 PDF（/compare-pdf/）：`src/core/compare.ts` 先逐行（Myers diff，去頭尾相同部分、超過上限退化成整段替換）再逐詞比對（中日韓逐字），整份文件一起比，內容跨頁移動不算修改。結果並排顯示兩版頁面並標紅（刪除）／綠（新增）／橘（修改），清單點選跳到位置；下載兩份加螢光筆註解的檔案（ZIP）。沒有文字（掃描檔）時提示先 OCR。單元 5 項、e2e 2 項。
- [x] OCR（/ocr-pdf/）：tesseract.js 7（Apache-2.0）＋ tessdata_fast（9 種語言，壓縮後共約 11 MB，`public/ocr/lang/`，用 `scripts/fetch_ocr_lang.mjs` 下載、進版本控制）；Worker 與 WASM 核心（LSTM 三種：一般／SIMD／Relaxed SIMD）建置時由 `scripts/copy-ocr.mjs` 從 node_modules 複製到 `public/ocr/`。全部由本站提供，不連外部 CDN、不存 IndexedDB。
  - 流程：頁面以 200 dpi 畫成 PNG（長邊上限約 3500 px）→ Tesseract 輸出「只有文字」的 PDF（GlyphLessFont、Tr 3）→ `src/core/ocr.ts` 把該頁內容包成 Form XObject、依 viewFrame 縮放疊到原頁（/Rotate 轉正的掃描也對得上），掃描圖完全不變。
  - 中日韓：Tesseract 在每個詞後加空白，搜尋「台北市」會找不到 → 拿掉夾在兩個中日韓字之間的空白，同時依比例加大 Tz，詞寬不變（否則閱讀器把空隙當斷行）。
  - 預設語言依頁面語言（繁中頁＝繁中＋英文）；略過已有文字的頁面；可另存 .txt。
  - 已知限制：畫面上橫躺的頁面要先旋轉（沒有自動偵測方向，需要額外的 OSD 資料）；準確度取決於掃描品質（tessdata_fast 換取小檔案）。
  - 測試檔 `tests/make_ocr.py`；單元 3 項（Node 實際跑 Tesseract）、e2e 2 項（4 種瀏覽器皆過）。頁尾與 README 加上 Tesseract 授權。
- 測試：單元 135 過；e2e 266 過（4 種瀏覽器）。頁面 216 → 243。
- B 階段完成（2026-12-03）。下一步 C：處理完直接接下一步（不重新選檔）。

## 第三階段 D（2026-12-03）：編輯器改版、首頁拖放、接著處理
參考 PDF House 的區塊編輯版面（使用者提供截圖）。
- [x] 編輯器改版：上方工具列（檔名、開其他檔、復原／重做、下載）＋圖示在上的模式列；左側「頁面」縮圖（捲到才畫、目前頁在每次重畫後從主畫面縮小複製，改字後也會更新）／「文字區塊」清單兩個分頁（記在 localStorage）；頁面區佔滿畫面高度自己捲動；下方浮動的換頁／縮放列；文字區塊一律顯示虛線框；開檔後收起工具標題區。手機：上方列單行可左右捲、不固定，縮圖改成橫向。所有元素 id 不變，編輯功能沒動。
  - 舊的編輯器 e2e 用 addInitScript 預設「文字區塊」分頁（測試會點清單）；「點框外套用」改點上方檔名。
  - 注意：scrollIntoView 會連整個網頁一起捲（手機版縮圖在下方時畫面會跳），縮圖改成只捲清單本身。
- [x] 首頁拖放區＋接著處理（C）：`src/handoff.ts` 用 IndexedDB 在頁面之間暫存檔案（存 ArrayBuffer：WebKit／Firefox 私密環境不能存 Blob），下一頁讀取後立刻刪除、10 分鐘過期，網址的 ?handoff=1 讀完就拿掉（重新整理不會再取）。
  - 首頁：大拖放區（PDF 或圖片，整頁都能放），依檔案顯示適合的工具（1 個 PDF＝全部 PDF 工具、2 個＝合併／壓縮／比較、圖片＝JPG 轉 PDF），點了帶著檔案開啟。
  - 工具頁：第一個選檔區自動收下（多檔全收、單檔收一個，剩下的給下一個，例如比較的兩個欄位）；編輯器直接開檔。
  - 結果畫面「接著處理」：把這次的 PDF 結果直接帶到下一個工具。
  - 隱私權政策 9 語言補一句「暫存在本機瀏覽器、開啟後刪除、不傳到任何地方」。
  - e2e：首頁 2 項、接著處理 1 項、編輯器版面 1 項；中途換頁的 WebKit 錯誤（Aborted(NetworkError)）是測試換頁造成，watch() 忽略。
- 測試：單元 135 過；e2e 282 過（4 種瀏覽器；並行時 Firefox 偶有連線被拒，單獨重跑皆過）。
- [x] 編輯器下載後的「接著處理」列（上方工具列下面）：沿用頁面的 next-tools 清單（簽署、壓縮、加密、合併），點了當下重新存檔（下載後又改的也帶過去）再帶到下一個工具。e2e 1 項（4 種瀏覽器）。測試：單元 135、e2e 286 全過。
- [x] 使用者數學講義（80 頁，排版軟體輸出）：原推測「字型沒內嵌」錯誤——實際有內嵌（子集），但中文 CID 字型（Identity-H、Adobe-CNS1）**沒有 ToUnicode**，引擎找不到字碼 → 每個字都判定缺字、整段換思源黑體、變寬超出範圍。
  - 修正：`scripts/build_cmaps.mjs` 把 Adobe cmap-resources（BSD-3）的 Uni*-UTF16-H 轉成精簡 JSON（`public/cmaps/Adobe-CNS1/GB1/Japan1/Korea1.json`，140–320 KB，含授權檔）；引擎 `neededOrderings()`／`addOrderingMap()`，沒有 ToUnicode 的 Identity-H CID 字型用標準順序對應字碼；編輯器開檔時只下載需要的表。`/cmaps/*` 快取 30 天。
  - 實測該講義：前 10 頁 106/106 行中文原樣可沿用原字型（原本幾乎 0）；改字、換順序、加字（文件其他頁有的字）都完全一致；罕用字（龘鬱）仍正確判定缺字。
  - 順便修的舊問題：(1) CIDToGIDMap 用 asUint8Array() 只拿到 WASM 記憶體檢視，瀏覽器裡被回收後讀到錯的字形編號 → 改複製；(2) 字形 0（.notdef）有些字型畫得出方框，會被誤判為「有這個字」→ 一律視為缺字。
  - 單元 `tests/cidorder.test.ts` 3 項（模擬檔）、e2e 1 項。
- [x] 使用者回報：在該講義「加文字／圖片／螢光筆」都出錯（Cannot read properties of null (reading '_fromPDFObjectKeep')）。重現：加物件 → 上一步 → 再加。原因：MuPDF 依內容快取加過的字型／圖片，上一步撤銷物件後快取仍回傳舊編號（指向不存在的物件）；ToUnicode 修正讀到空物件丟錯，且失敗時沒清掉待處理清單 → 之後每個操作都失敗。修正：`safeRef()`（舊編號已不存在就在暫存文件建立再 graft 進來）、fixToUnicode 跳過不存在的物件、addObject 失敗時清掉清單。圖片讀不到時原本顯示「這不是有效的 PDF 檔」→ 新錯誤碼 bad-image，顯示「這張圖片無法讀取」。單元 1 項（加 → 上一步 → 再加，檢查沒有懸空參照）。
- 測試：單元 139、e2e 290 全過（4 種瀏覽器）。
