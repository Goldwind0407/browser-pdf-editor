# SameFontPDF

**Edit the text already in a PDF — in its own font — right in your browser. Nothing is uploaded.**

[**Try it at samefontpdf.com →**](https://samefontpdf.com)

Why do most editors change the font when you fix a typo? [How PDF fonts work and how SameFontPDF keeps them →](https://samefontpdf.com/edit-pdf-text-same-font/)

[![Live site](https://img.shields.io/badge/live-samefontpdf.com-1c3370)](https://samefontpdf.com)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
![No upload](https://img.shields.io/badge/files-never%20uploaded-2e7d32)
![9 languages](https://img.shields.io/badge/languages-9-6a1b9a)
![MuPDF.js + WebAssembly](https://img.shields.io/badge/engine-MuPDF.js%20%2B%20WASM-555)

![Editing a date in a PDF: the edit box sits on the original line and the new text uses the PDF's own font](docs/screenshots/editor.png)

**Built for CJK documents.** Chinese, Japanese and Korean text is where most online editors fall apart — lines get reflowed, characters disappear, or the whole line is rewritten in a generic sans-serif. SameFontPDF was tested on mixed Chinese/Japanese/Korean PDFs and on Canva-exported files: changing a character in a Canva title keeps the rest of the line in its original font (only a genuinely missing glyph is substituted), and the downloaded file stays searchable. The interface itself is available in 9 languages, including Traditional Chinese, Simplified Chinese, Japanese and Korean.

Free PDF tools that run **entirely in your browser** — edit text in its original font, edit scanned pages, sign, merge, split, convert, compress and protect PDFs. All processing happens locally with [MuPDF.js](https://mupdf.com/) compiled to WebAssembly, so your files never leave your device. No account, no watermark, no usage limits.

> 繁體中文說明在[下方](#繁體中文)。

## Screenshots

| Click any line and type — the new text keeps the original font | Scanned page: recognize, then edit a line in a matching font |
| --- | --- |
| ![Edited text next to untouched text, same font](docs/screenshots/editor-applied.png) | ![A scanned page after editing one line](docs/screenshots/scan.png) |
| **26 tools in 9 languages** | **Organize pages by dragging thumbnails** |
| ![Home page with the tool list](docs/screenshots/home.png) | ![Page thumbnails for reordering, rotating and deleting](docs/screenshots/organize.png) |

<p align="center"><img src="docs/screenshots/mobile.png" width="260" alt="The editor on a phone"><br><sub>Works on phones too (files up to 60–100 MB).</sub></p>

## Features

| Category | Tools |
| --- | --- |
| Edit & sign | **Edit PDF** (change existing text, keeping the original embedded font whenever possible; paragraph reflow; edit scanned pages after recognizing their text; resizable edit box with auto-wrap; drag text to move it with alignment guides and line-spacing measurements; find & replace across pages), add text (in any font already used in the PDF), images, signatures (draw / type / upload, saved in your browser, placed at a size that matches the page's body text), highlighter, pen, shapes (line / arrow / rectangle / ellipse), white-out, true redaction, page management (rotate / insert / delete / reorder), keyboard shortcuts · Sign PDF · Fill PDF form · Compare PDF · Watermark · Page numbers |
| Pages | Merge · Split (ranges / every page) · Organize (drag or move-earlier/later buttons to reorder, rotate, delete) · Rotate · Delete pages · Crop · Resize (A4, Letter…) · Extract pages |
| Convert | JPG/PNG/WebP → PDF · PDF → JPG/PNG · PDF → Word (.docx) · PDF → Excel (.xlsx) · OCR (searchable PDF, 9 languages) |
| Optimize & secure | Compress (batch) · Protect (AES-256) · Unlock · Redact · Edit / remove metadata and hidden data · Repair |

- **No upload, no account, no usage limits.** Files up to 200 MB on desktop (60–100 MB on phones).
- **Same-font text editing.** Reuses the glyphs already embedded in the PDF (including other subsets of the same font elsewhere in the document), then matching local / user-supplied / bundled open fonts, and only falls back to Noto fonts when a character truly isn't available — and says so in the UI. Even then, only the missing characters are substituted (say a "5" that the embedded subset never contained); the rest of the line stays in the original font.
- **Closest-style substitutes.** When the original is a commercial font you don't have, the fallback follows its style and weight (sans → Noto Sans TC, Ming/Song/Myeongjo → Noto Serif TC, Noto Serif JP or Noto Serif KR, Kai → TW-Kai, rounded → jf open huninn; Light/Regular/Medium/Bold), and the size is tuned so the new characters match the old ones' height. The Chinese/Japanese/Korean glyph style follows the document's language, even when a Japanese or Korean file uses a font whose name says Simplified Chinese.
- **Layout-aware editing.** Paragraphs are edited as a whole: add or delete words in the middle and the following lines re-wrap like a word processor (first-line indent and justification are kept, untouched lines are left alone). The edit box can be widened or narrowed and wraps text using the real font metrics. Adding a line pushes the content below down only when it would overlap something, and a picture in the next column stays where it is. When a number or word gets longer, whatever follows it on the same line (a superscript, a unit, the rest of a formula, an underline) moves right with it instead of being overwritten; a separate table column further away stays put, and if there is no room the edit is refused rather than deleting anything. Pause while typing and the page shows the real result in the PDF's own font (including anything pushed right or down, or a re-wrapped paragraph) before you apply it. Dragging a text block snaps to other text's edges and baselines and shows the distances to neighbouring lines, so you can see whether the line spacing matches. Paragraph background colors stay with the text: shorten a highlighted paragraph and the color shrinks with it, while a colored box or table cell that was already in the PDF stays as it was.
- **Editing scanned pages.** On a scanned page the editor recognizes the text (in the browser, with the same OCR as the OCR tool), and each line becomes clickable. Changing a line erases only the old letters' pixels (paper texture, underlines and table borders stay) and writes the new text in a similar font: sans/serif and bold are judged from the stroke shapes, and size, position, letter spacing and color are measured from the original letters. Pages that were already OCR'd can be edited right away, and their hidden text layer is updated too, so search finds the new text.
- **OCR that copes with real scans.** Pages scanned upside down or sideways are detected and turned upright before reading (the saved PDF shows them upright too), skewed scans are straightened first, and pages that were hard to read are flagged instead of getting a green check. Fast mode uses Tesseract; Accurate mode uses PaddleOCR, with a separate Korean model and phone-photo clean-up for Korean; Korean mixed with Chinese or Japanese runs both models and combines them line by line.
- **Forms that other readers can show.** Filled fields get their own appearances with embedded fonts (so Chinese, Japanese and Korean values display and search correctly in other readers), multi-select lists show which rows are picked, and date fields check their format.
- **Keyboard and screen-reader friendly.** File pickers, page reordering, signature placement and nudging selected objects all work from the keyboard; buttons and fields have accessible names.
- **Real redaction.** "Redact" deletes the text, image pixels and vector art under the box; "White-out" only covers (the UI explains the difference).
- **Tolerant of damaged files.** Truncated or partly corrupted PDFs still open, render and save in the editor and the other tools (tested against 29 kinds of broken files); files that can't be read get a clear message, never a crash. Repeatedly opening a 200 MB file doesn't pile up memory.
- **Digital signatures with your own certificate** (.p12/.pfx, RSA or ECC P-256/P-384/P-521). The certificate and password stay in the browser; expired, encryption-only and unsupported-key certificates are refused with an explanation.
- **9 languages:** English, 繁體中文, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch, Français — UI, tool pages, FAQ and legal pages.

## Tech stack

- [MuPDF.js](https://www.npmjs.com/package/mupdf) (WASM) in Web Workers — the UI never blocks, even on 1,000-page files
- Vite + TypeScript, no UI framework
- [fflate](https://github.com/101arrowz/fflate) for ZIP / DOCX packaging
- [tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0) for fast OCR and for Korean mixed with a European language, with [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) and [tessdata_best](https://github.com/tesseract-ocr/tessdata_best) language data served from the site itself (`web/public/ocr/`)
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv6 models (Apache-2.0, ONNX conversion by [RapidOCR](https://github.com/RapidAI/RapidOCR)) and the PP-OCRv5 Korean recognition model (Apache-2.0, converted to ONNX with [Paddle2ONNX](https://github.com/PaddlePaddle/Paddle2ONNX), see `web/scripts/convert_korean_rec.py`) on [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT) for accurate OCR; simplified→traditional/Japanese character tables from [OpenCC](https://github.com/BYVoid/OpenCC) (Apache-2.0) fix 题→題 when reading Traditional Chinese or Japanese
- Static output: deploy `web/dist` to any static host (Cloudflare Pages, GitHub Pages, Netlify…)

## Project layout

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the engine, workers, font fallback chain, undo model and page generation fit together.

| Path | Contents |
| --- | --- |
| `web/src/core/` | PDF engine: `engine.ts` (text editing, new objects, undo/redo), `scan.ts` (scanned-page editing), `digisign.ts` (digital signatures), `mupdf-patch.ts` (MuPDF.js robustness/memory fixes), `ops.ts` (page tools, image↔PDF), `process.ts` (compress, watermark, page numbers, encryption), `pagebox.ts` (crop, resize), `docinfo.ts` (metadata, hidden data, repair), `forms.ts`, `compare.ts`, `ocr.ts` (text layer), `to-word.ts` + `docx.ts` (PDF → Word), `to-excel.ts` + `xlsx.ts` (PDF → Excel), workers and client |
| `web/src/tools/` | Tool pages: editor, page tools, conversion and processing tools, shared framework |
| `web/src/i18n/` | UI strings for 9 languages (one file per language; each page loads only its own) |
| `web/scripts/` | Static page generator (`gen-pages.mjs`), SEO content per tool and language, font catalog builder, source-zip packer |
| `web/tests/` | Unit tests (Vitest) and fixtures |
| `web/e2e/` | Browser tests (Playwright: Chromium, Edge, Firefox, WebKit) |
| `docs/screenshots/` | README screenshots and the sample PDF they use (`make_demo.py`; regenerate with `SHOTS=1 npx playwright test e2e/screenshots.spec.ts --project=chromium`) |
| `spike/` | Week-1 technical spike |
| `PROGRESS.md`, `ACCEPTANCE.md` | Development log and acceptance reports (Chinese) |

## Development

Requires Node.js 20+.

```bash
cd web
npm install
npm run dev        # local dev server
npm run build      # static site → web/dist (also packs the AGPL source zip)
npm run typecheck  # types, including the tests
npm test           # unit tests
npm run test:e2e   # browser tests (first run: npx playwright install)
```

Optional checks:

```bash
# Test your own PDFs end-to-end (files are only read; output goes to REAL_OUT)
REAL_PDFS="a.pdf;b.pdf" REAL_OUT=./real-out npx vitest run tests/real.test.ts

# 1,000-page / 200 MB performance test (python tests/make_big200.py first)
BIG=1 npx vitest run tests/big.test.ts

# Browser memory (Chromium, peak of the tab's renderer process) → test-results/memory.txt
MEM=1 npx playwright test e2e/memory.spec.ts --project=chromium
```

PDF → Word tests also open the generated `.docx` with python-docx when `web/.venv-docx` exists
(`python -m venv web/.venv-docx && web/.venv-docx/Scripts/pip install python-docx`).

### Deploying

```bash
SITE_URL=https://your-domain.example npm run build
```

Setting `SITE_URL` adds `hreflang` / canonical links, `sitemap.xml` and `robots.txt` for all 9 languages. English lives at `/`, other languages under `/zh-tw/`, `/ja/`, etc.

## Known limitations

- Text watermarks are rendered as images (any language works, but the text isn't selectable).
- OCR on photos (receipts, perspective-distorted pages) is less accurate than on flat scans, especially for blurry or strongly distorted shots; Korean photos get extra clean-up. Low-confidence pages are flagged.
- PDF → Word re-flows text into editable paragraphs; complex tables and multi-column layouts may differ. Scanned PDFs should go through the OCR tool first.
- Text on scanned pages is rewritten in a similar open font, not the original typeface (a scan has no font to reuse). OCR can misread characters, so check the recognized text before changing a line.
- Text that the original PDF draws with a "faux bold" outline (a technique Word uses) is re-written without the outline, so it can look slightly thinner.
- Digital signatures need a .p12/.pfx certificate with an RSA or ECC (P-256, P-384, P-521) key. Other keys (secp256k1, Ed25519) and certificates not issued for signing are refused with a clear message.
- Safari support is tested with Playwright's WebKit build, not on physical Apple devices. Phones are not tested on real hardware either.

## License

**GNU AGPL-3.0** (see [`LICENSE`](LICENSE)), because MuPDF.js is AGPL-3.0. If you run this as a public service, you must offer the complete source code — the build already produces `source.zip` and the site footer links to it.

Bundled fonts (Noto Sans / Serif, Roboto, Open Sans, Lato, Montserrat, Inter, Source Sans 3, Poppins, jf open huninn) are under the SIL Open Font License 1.1. TW-Kai (全字庫正楷體, subset to Big5) is provided by Taiwan's National Development Council (CNS11643) under the Open Government Data License, version 1.0.

## Acceptable use

Only edit documents you have the right to modify. Do not use this project to alter certificates, contracts, official records or any document in a misleading way.

---

## 繁體中文

**[立即使用：samefontpdf.com →](https://samefontpdf.com/zh-tw/)**

![掃描檔辨識後直接改一行](docs/screenshots/scan.png)

**為中日韓文文件而做。** 多數線上編輯器改中文、日文、韓文時會整段重排、掉字，或把整行換成通用黑體。SameFontPDF 以中日韓混排與 Canva 匯出的 PDF 實測：改 Canva 標題的一個字，其餘文字保留原字型，只有真的缺的字才替換，下載後文字仍可搜尋。

完全在瀏覽器裡執行的免費 PDF 工具：保留原字型改字、簽名、填寫表單、比較、OCR、合併、分割、裁切、轉檔、壓縮、加密、塗黑。**檔案不會上傳**，所有處理都在你的裝置上用 MuPDF.js（WebAssembly）完成，免註冊、不限次數，電腦最大 200 MB。

**工具（26 個）**：編輯 PDF（改原有文字並盡量保留原字型；整段自動重排；掃描檔辨識後直接改字；編輯框可拉寬縮窄、依實際字型自動換行；拖曳移動文字，顯示對齊參考線與上下行距、左右間距；跨頁尋找與取代，另可加文字（可選用 PDF 裡原有的字型）、圖片、簽名（可存在瀏覽器重複使用，預設大小跟著內文字級）、螢光筆、畫筆、形狀（直線／箭頭／方框／圓形）、白底遮蓋、真正刪除內容的塗黑，頁面旋轉／插入／刪除／排序，快捷鍵）、簽署、數位憑證簽章（.p12／.pfx，PAdES 分離式簽章）、浮水印、頁碼、填寫表單（中日韓字在其他閱讀器也顯示正常、可複選清單、日期格式檢查）、比較、合併、分割、整理頁面（可拖曳或用往前／往後移按鈕排序）、旋轉、刪除頁面、擷取頁面、裁切、調整尺寸、圖片轉 PDF、PDF 轉圖片、PDF 轉 Word（有框線的表格轉成 Word 表格）、PDF 轉 Excel（有框線或只靠對齊的表格都能分欄，金額轉成數字）、OCR（快速／精準；倒著或橫躺的掃描頁自動轉正，辨識不清的頁面會提醒；韓文有專用模型與手機照片前處理，韓文夾中文或日文時兩個模型一起辨識）、壓縮（圖片＋字型子集化）、加密、解除密碼、塗黑、文件資訊、修復。介面與說明頁共 9 種語言。

**開發**：見上方 [Development](#development)（`cd web && npm install && npm run dev`）。開發紀錄與驗收報告在 `PROGRESS.md`、`ACCEPTANCE.md`。

**授權**：AGPL-3.0（因為使用 MuPDF.js）。公開提供服務時必須同時提供完整原始碼，網站頁尾已附原始碼下載。內附字型：思源黑體／宋體、jf open 粉圓等為 SIL OFL 1.1；全字庫正楷體（裁成 Big5 字集）由國家發展委員會「全字庫」提供，依政府資料開放授權條款－第1版。

**原字型是商用字型、電腦也沒有時**：依原字型的風格與粗細挑最像的免費字型（黑體→思源黑體、明體／宋體→思源宋體（日文、韓文文件用日文、韓文明體）、楷書→全字庫正楷體、圓體→jf open 粉圓；細／一般／中／粗），字級也會依實際字高微調；字型名稱標的是簡中、內容其實是日文或韓文時，照內容挑；也可以選電腦上已安裝的其他字型。

**使用限制**：僅限修改你有權修改的文件；禁止用於變造證明、契約、官方文件或任何不實文件。
