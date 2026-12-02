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
- [ ] P6 編輯器新增：加文字方塊、插入圖片、簽名（手寫／打字／上傳圖）、螢光筆、畫筆、白底遮蓋、塗黑（真正刪除底下內容）。
- [ ] P7 PDF 轉 Word（文字型 PDF → .docx）；OCR 評估（tesseract.js，資料檔大，可能延後）。
- [ ] P8 每個工具 9 種語言的頁面內容（標題、描述、步驟、FAQ）、sitemap、工具間互相連結。
- [ ] P9 全部工具的瀏覽器測試（4 種瀏覽器）、截圖檢查、驗收紀錄。
注意：mupdf 用選項存檔會改到目前文件（加密設定會殘留）→ 每個工具都在新開的副本上處理。

## 待使用者決定
0. **品牌名稱與網域**：目前暫用「PDF 工具箱／PDF Toolbox」（通用名稱，可能和其他網站撞名），上線前要決定正式名稱與網域。
1. **真正的 Word 匯出 PDF**（驗收第 1 項）：提供一份，或在 Word 裡把首次啟動的對話框按掉後，讓我重跑 `web/tests/make_word_fixture.ps1`。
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

