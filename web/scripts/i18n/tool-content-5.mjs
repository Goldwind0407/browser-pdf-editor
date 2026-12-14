// 第三批工具頁（以及之後新增的工具，例如 PDF 轉 Excel）的 SEO 內容（9 種語言）。格式同 tool-content.mjs 的 tools[slug]。
export const TOOL_CONTENT_5 = {
  en: {
    "pdf-to-excel": {
          "title": "PDF to Excel – convert PDF tables to XLSX free",
          "desc": "Convert tables, reports and statements in a PDF to an Excel spreadsheet (.xlsx). Amounts become numbers you can add up. Free and private — no upload.",
          "steps": [
                "Choose your PDF.",
                "Pick one sheet for all pages or one sheet per page.",
                "Click “Convert to Excel” and download the .xlsx."
          ],
          "faq": [
                [
                      "Does it work with tables that have no borders?",
                      "Yes. Columns are found from how the text lines up, so reports printed by accounting software usually land in the right columns."
                ],
                [
                      "Can it convert scanned PDFs?",
                      "Scanned pages are images with no text. Run OCR PDF first, then convert the result to Excel."
                ],
                [
                      "Are amounts real numbers?",
                      "Yes. Values like 1,234.50 or (3,500) become numbers you can add up; codes with leading zeros such as 0001 stay as text."
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "Fill PDF forms online – free, no upload",
          "desc": "Fill in PDF forms right on the page: type in fields, tick checkboxes, pick options, then save. Optionally flatten the form. Free and private, no sign-up.",
          "steps": [
                "Choose your PDF form.",
                "Click each field and type, tick or choose.",
                "Click “Save filled PDF” and download."
          ],
          "faq": [
                [
                      "My PDF has no fields to click. What now?",
                      "It isn’t an interactive form. Use “Add text” in Edit PDF to type anywhere on the page."
                ],
                [
                      "What does “flatten” do?",
                      "It turns your answers into part of the page, so they look the same everywhere and can’t be changed later."
                ]
          ]
    },
    "compare-pdf": {
          "title": "Compare PDF files – find text differences free",
          "desc": "Compare two versions of a PDF and see every added, removed and changed word, marked side by side. Download marked copies. Free and private — no upload.",
          "steps": [
                "Choose the original PDF.",
                "Choose the new version — the comparison starts by itself.",
                "Click a change to jump to it, or download marked copies."
          ],
          "faq": [
                [
                      "What exactly is compared?",
                      "The text, word by word (Chinese, Japanese and Korean character by character). Changes only in images or layout aren’t detected."
                ],
                [
                      "Does it work if pages moved around?",
                      "Yes. Text is compared across the whole document, so content that moved to another page isn’t reported as changed."
                ]
          ]
    },
    "ocr-pdf": {
          "title": "OCR PDF online – make scanned PDFs searchable, free",
          "desc": "Turn scanned PDFs into searchable, copyable text. Supports English, Chinese, Japanese, Korean and more. Runs in your browser — files are never uploaded.",
          "steps": [
                "Choose your scanned PDF.",
                "Pick the languages used in the document.",
                "Click “Recognize text” and download the searchable PDF."
          ],
          "faq": [
                [
                      "Does OCR change how my PDF looks?",
                      "No. An invisible text layer is added on top of each page; the scanned image stays exactly as it was."
                ],
                [
                      "Why is it slower than other tools?",
                      "Recognition runs on your own device instead of a server, which keeps the file private. Long documents can take a few minutes."
                ],
                [
                      "The scan is unclear and there are many mistakes. What can I do?",
                      "Choose the “Accurate” quality. It uses PaddleOCR, which makes far fewer mistakes on Chinese, Japanese, forms and poor scans. The first time, it downloads about 30 MB."
                ]
          ]
    },
    "crop-pdf": {
      title: "Crop PDF online – trim margins, free and private",
      desc: "Crop PDF pages: cut the same margins from every page or trim white borders automatically. Preview before saving. Free, no upload, no sign-up.",
      steps: ["Choose your PDF.", "Set the margins or pick automatic trimming, and check the preview.", "Click “Crop PDF” and download."],
      faq: [["Is the cropped area deleted?", "No. Cropping hides it, like most PDF apps do. To remove sensitive content for good, use Redact PDF."],
        ["Can I crop only some pages?", "Yes. Enter ranges such as 1-3, 8 in the Pages box."]],
    },
    "resize-pdf": {
      title: "Resize PDF pages to A4, Letter or custom size",
      desc: "Change the page size of a PDF to A4, A3, Letter, Legal or a custom size. Content is scaled to fit and centered. Free, in your browser, no upload.",
      steps: ["Choose your PDF.", "Pick a paper size and orientation.", "Click “Resize pages” and download."],
      faq: [["Will my text get blurry?", "No. Text and vector graphics are scaled, not turned into images, so they stay sharp."],
        ["What about pages in landscape?", "With “Match each page”, landscape pages get the landscape version of the new size."]],
    },
    "extract-pages": {
      title: "Extract pages from PDF – save selected pages free",
      desc: "Pick the pages you need with thumbnails and save them as a new PDF, or each as its own file. Free, private and fast — files never leave your device.",
      steps: ["Choose your PDF.", "Click the pages you want to keep.", "Click “Extract pages” and download."],
      faq: [["How is this different from Split PDF?", "Split cuts a PDF into parts by ranges. Extract lets you click any pages, even scattered ones, and combine them."],
        ["Is the original changed?", "No. You get a new file; the original stays as it is."]],
    },
    "redact-pdf": {
      title: "Redact PDF – permanently remove text and images",
      desc: "Black out sensitive text, images and drawings in a PDF. Redaction deletes what’s underneath, so it can’t be copied or recovered. Free, no upload.",
      steps: ["Choose your PDF.", "Drag a box over each area to remove.", "Download the redacted PDF."],
      faq: [["Is it real redaction or just a black box?", "Real redaction. The text, image pixels and lines under the box are deleted from the file; only the black box remains. A line that touches the box is removed in full, so a table border running through it disappears too."],
        ["Can I undo it?", "Yes, before you download — use Undo. After saving, the removed content is gone for good."]],
    },
    "pdf-metadata": {
      title: "Edit or remove PDF metadata – free, no upload",
      desc: "See and change a PDF’s title, author, subject and keywords, or strip all metadata, attachments, scripts and hidden data before sharing. Free and private.",
      steps: ["Choose your PDF.", "Edit the fields, or tick what to remove.", "Click “Save PDF” and download."],
      faq: [["What hidden data can a PDF contain?", "Author names, dates, the app used, an extra XMP copy of this info, attached files, scripts and private app data."],
        ["Does this delete old copies of the info?", "Yes. The whole file is rewritten, so earlier versions don’t remain inside it."]],
    },
    "repair-pdf": {
      title: "Repair PDF online – fix damaged or corrupt files",
      desc: "Repair a damaged PDF that won’t open, shows blank pages or reports errors. Rebuilds the file structure and saves a clean copy. Free, no upload.",
      steps: ["Choose the damaged PDF.", "Click “Repair PDF”.", "Download the repaired file."],
      faq: [["Can every PDF be repaired?", "Not always. Broken file structures can usually be rebuilt, but content that is missing from the file can’t be brought back."], ["What if repair doesn’t help?", "Open the original in another PDF viewer, export it again from the app that made it, or download it again in case the download was cut off."]]
    },
    "digital-sign-pdf": {
      title: "Digitally sign PDF with a certificate – free, no upload",
      desc: "Sign a PDF with your own .p12 / .pfx certificate. PDF readers show who signed it and warn if it changed afterwards. Runs in your browser; your key stays with you.",
      steps: ["Choose your PDF.", "Pick your .p12 / .pfx certificate file and enter its password.", "Click “Sign digitally” and download the signed PDF."],
      faq: [["How is this different from Sign PDF?", "Sign PDF places a picture of your signature. A digital signature uses your certificate to seal the file: PDF readers show who signed it and warn if anything changed afterwards."], ["Can I use a smart-card certificate?", "Not directly: web pages can’t read smart cards or USB tokens. Use a certificate you can export as a .p12 / .pfx file. Your certificate and password are never uploaded."], ["Why does my PDF reader say the signature isn’t trusted?", "The signature is valid, but the reader doesn’t know your certificate yet. Self-signed certificates and ones from unknown authorities show as not trusted until the recipient chooses to trust them; certificates from a recognized authority are trusted automatically."]],
    },
  },
  "zh-TW": {
    "pdf-to-excel": {
          "title": "PDF 轉 Excel 線上免費｜表格、報表轉 XLSX",
          "desc": "把 PDF 裡的表格、報表、對帳單轉成 Excel 試算表（.xlsx），金額會轉成數字，可以直接加總。免費、檔案不上傳。",
          "steps": [
                "選擇 PDF。",
                "選擇全部頁面放同一個工作表，或每頁一個工作表。",
                "按「轉成 Excel」並下載 .xlsx。"
          ],
          "faq": [
                [
                      "沒有框線的表格也能轉嗎？",
                      "可以。欄位會依文字的對齊方式判斷，會計軟體印出的日記帳、分類帳通常都能分到正確的欄。"
                ],
                [
                      "掃描檔可以轉嗎？",
                      "掃描檔的頁面是圖片，沒有文字。請先用「OCR 文字辨識」，再把結果轉成 Excel。"
                ],
                [
                      "金額是數字還是文字？",
                      "是數字。1,234.50、(3,500) 這類金額會變成可以加總的數字；0001 這種有前導零的編號會保留成文字。"
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "線上填寫 PDF 表單：免費、不上傳",
          "desc": "直接在頁面上填寫 PDF 表單：在欄位打字、勾選、選擇選項後存檔，也可以平面化表單。免費、隱私、免註冊。",
          "steps": [
                "選擇 PDF 表單。",
                "點每個欄位輸入、勾選或選擇。",
                "按「儲存填好的 PDF」並下載。"
          ],
          "faq": [
                [
                      "我的 PDF 沒有可以點的欄位怎麼辦？",
                      "那不是互動式表單。可以用「編輯 PDF」的「加文字」在頁面任何位置打字。"
                ],
                [
                      "「平面化」是什麼？",
                      "把填好的內容變成頁面的一部分，在任何軟體看起來都一樣，之後也不能再修改。"
                ]
          ]
    },
    "compare-pdf": {
          "title": "比較 PDF：找出兩個版本的文字差異，免費",
          "desc": "比較兩個版本的 PDF，並排標示每一處新增、刪除、修改的文字，還能下載加上標記的檔案。免費、隱私、不上傳。",
          "steps": [
                "選擇原始 PDF。",
                "選擇新版本，會自動開始比較。",
                "點差異清單跳到該處，或下載加上標記的檔案。"
          ],
          "faq": [
                [
                      "比較的是什麼？",
                      "逐詞比較文字（中日韓文字逐字比較）。只有圖片或版面不同的地方不會被找出來。"
                ],
                [
                      "頁面順序變了也可以比較嗎？",
                      "可以。整份文件一起比對，內容移到別頁不會被當成修改。"
                ]
          ]
    },
    "ocr-pdf": {
          "title": "線上 OCR：讓掃描的 PDF 可以搜尋、複製，免費",
          "desc": "把掃描的 PDF 變成可以搜尋、複製的文字，支援繁中、簡中、英文、日文、韓文等。在瀏覽器裡辨識，檔案不會上傳。",
          "steps": [
                "選擇掃描的 PDF。",
                "勾選文件裡使用的語言。",
                "按「辨識文字」，下載可搜尋的 PDF。"
          ],
          "faq": [
                [
                      "OCR 會改變 PDF 的外觀嗎？",
                      "不會。只是在每一頁上加一層看不見的文字，掃描的圖片完全不變。"
                ],
                [
                      "為什麼比其他工具慢？",
                      "辨識是在你自己的裝置上進行，不是在伺服器上，所以檔案不會外流。頁數多可能要幾分鐘。"
                ],
                [
                      "掃描不清楚、錯字很多怎麼辦？",
                      "辨識品質選「精準」。它用 PaddleOCR 辨識，中日文、表單和品質差的掃描錯字少很多；第一次使用要下載約 30 MB。"
                ]
          ]
    },
    "crop-pdf": {
      title: "線上裁切 PDF：裁掉白邊，免費、不上傳",
      desc: "裁切 PDF 頁面：每頁裁掉相同邊距，或自動裁掉白邊，存檔前先預覽。免費、檔案不上傳、免註冊。",
      steps: ["選擇 PDF 檔案。", "設定邊距或選自動裁切，看一下預覽。", "按「裁切 PDF」並下載。"],
      faq: [["裁掉的範圍會被刪除嗎？", "不會。和大部分 PDF 軟體一樣，裁切只是隱藏。要永久刪除敏感內容，請用「塗黑 PDF」。"],
        ["可以只裁某幾頁嗎？", "可以，在「頁面」欄位輸入範圍，例如 1-3, 8。"]],
    },
    "resize-pdf": {
      title: "調整 PDF 頁面尺寸：A4、Letter 或自訂大小",
      desc: "把 PDF 頁面改成 A4、A3、Letter、Legal 或自訂尺寸，內容自動等比例縮放並置中。免費、在瀏覽器完成、不上傳。",
      steps: ["選擇 PDF 檔案。", "選擇紙張大小與方向。", "按「調整頁面尺寸」並下載。"],
      faq: [["文字會變模糊嗎？", "不會。文字和向量圖形是直接縮放，不會轉成圖片，所以一樣清楚。"],
        ["橫的頁面怎麼辦？", "選「跟著每頁原本的方向」，橫的頁面會用新尺寸的橫式。"]],
    },
    "extract-pages": {
      title: "擷取 PDF 頁面：選取頁面另存新檔，免費",
      desc: "用縮圖點選需要的頁面，另存成一個新的 PDF，或每頁各存一個檔。免費、快速，檔案不離開你的裝置。",
      steps: ["選擇 PDF 檔案。", "點選要保留的頁面。", "按「擷取頁面」並下載。"],
      faq: [["和「分割 PDF」有什麼不同？", "分割是依範圍把 PDF 切成幾份；擷取可以任意點選頁面（不連續也可以），再合成一份。"],
        ["原本的檔案會被改到嗎？", "不會，你會得到一個新檔案，原檔維持不變。"]],
    },
    "redact-pdf": {
      title: "塗黑 PDF：永久刪除敏感文字與圖片",
      desc: "把 PDF 裡的敏感文字、圖片、線條塗黑。塗黑會刪除底下的內容，無法再複製或還原。免費、檔案不上傳。",
      steps: ["選擇 PDF 檔案。", "在要刪除的範圍拖出黑框。", "下載塗黑後的 PDF。"],
      faq: [["是真的刪除，還是只蓋一個黑框？", "是真的刪除。黑框底下的文字、圖片像素和線條都會從檔案中移除，只留下黑框。碰到黑框的線條會整條移除，所以穿過的表格框線也會消失。"],
        ["可以復原嗎？", "下載前可以按「上一步」。存檔後，刪掉的內容就無法再找回。"]],
    },
    "pdf-metadata": {
      title: "修改或移除 PDF 文件資訊（中繼資料），免費",
      desc: "查看並修改 PDF 的標題、作者、主旨、關鍵字，或在分享前移除所有文件資訊、附件、程式與隱藏資料。免費、不上傳。",
      steps: ["選擇 PDF 檔案。", "修改欄位，或勾選要移除的項目。", "按「儲存 PDF」並下載。"],
      faq: [["PDF 裡可能藏了哪些資訊？", "作者名稱、建立與修改時間、使用的軟體、另一份 XMP 資訊副本、附加檔案、JavaScript 程式與應用程式私有資料。"],
        ["舊的資訊會留在檔案裡嗎？", "不會。整份檔案會重新寫過，之前的版本不會殘留。"]],
    },
    "repair-pdf": {
      title: "線上修復 PDF：修好損壞、打不開的檔案",
      desc: "修復打不開、頁面空白或一直顯示錯誤的 PDF：重建檔案結構，另存一份乾淨的檔案。免費、不上傳。",
      steps: ["選擇損壞的 PDF。", "按「修復 PDF」。", "下載修好的檔案。"],
      faq: [["每個 PDF 都修得好嗎？", "不一定。結構損壞通常可以重建，但檔案裡本來就遺失的內容無法找回。"], ["修復後還是打不開怎麼辦？", "可以換一個 PDF 閱讀器開原檔、從產生它的軟體重新匯出，或是重新下載一次（下載可能中途中斷了）。"]]
    },
    "digital-sign-pdf": {
      title: "PDF 數位憑證簽章：用 .p12／.pfx 憑證線上簽署，不上傳",
      desc: "用你自己的 .p12／.pfx 憑證數位簽署 PDF，閱讀器會顯示是誰簽的，簽後被改過也會警告。全程在瀏覽器裡完成，私鑰不會離開你的電腦。",
      steps: ["選擇要簽署的 PDF。", "選擇 .p12／.pfx 憑證檔並輸入密碼。", "按「數位簽署」，下載簽好的 PDF。"],
      faq: [["這和「簽署 PDF」有什麼不同？", "「簽署 PDF」是把簽名圖片放到頁面上；數位簽章是用憑證把整份檔案封存起來，閱讀器會顯示簽署者，簽後只要被改過就會出現警告。"], ["可以用自然人憑證嗎？", "不行：自然人憑證、工商憑證是 IC 卡，網頁無法直接讀取。請使用可以匯出成 .p12／.pfx 檔的憑證。憑證和密碼都不會上傳。"], ["為什麼閱讀器顯示簽章「未受信任」？", "簽章本身有效，只是閱讀器還不認得你的憑證。自簽憑證或不知名機構發的憑證，要收件人手動信任後才會顯示為受信任；公認憑證機構發的憑證會自動受信任。"]],
    },
  },
  "zh-CN": {
    "pdf-to-excel": {
          "title": "PDF 转 Excel 在线免费｜表格、报表转 XLSX",
          "desc": "把 PDF 里的表格、报表、对账单转换为 Excel 电子表格（.xlsx），金额会转成数字，可以直接求和。免费、文件不上传。",
          "steps": [
                "选择 PDF。",
                "选择所有页面放在同一个工作表，或每页一个工作表。",
                "点击“转换为 Excel”并下载 .xlsx。"
          ],
          "faq": [
                [
                      "没有框线的表格也能转吗？",
                      "可以。分列会根据文字的对齐方式判断，会计软件打印的日记账、分类账通常都能分到正确的列。"
                ],
                [
                      "扫描件可以转吗？",
                      "扫描件的页面是图片，没有文字。请先用“OCR 文字识别”，再把结果转换为 Excel。"
                ],
                [
                      "金额是数字还是文本？",
                      "是数字。1,234.50、(3,500) 这类金额会变成可以求和的数字；0001 这种有前导零的编号会保留为文本。"
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "在线填写 PDF 表单：免费、不上传",
          "desc": "直接在页面上填写 PDF 表单：在字段输入、勾选、选择选项后保存，也可以扁平化表单。免费、隐私、免注册。",
          "steps": [
                "选择 PDF 表单。",
                "点击每个字段输入、勾选或选择。",
                "点击“保存填好的 PDF”并下载。"
          ],
          "faq": [
                [
                      "我的 PDF 没有可以点的字段怎么办？",
                      "那不是交互式表单。可以用“编辑 PDF”的“添加文字”在页面任何位置打字。"
                ],
                [
                      "“扁平化”是什么？",
                      "把填好的内容变成页面的一部分，在任何软件中看起来都一样，之后也不能再修改。"
                ]
          ]
    },
    "compare-pdf": {
          "title": "比较 PDF：找出两个版本的文字差异，免费",
          "desc": "比较两个版本的 PDF，并排标示每一处新增、删除、修改的文字，还能下载加上标记的文件。免费、隐私、不上传。",
          "steps": [
                "选择原始 PDF。",
                "选择新版本，会自动开始比较。",
                "点击差异列表跳到该处，或下载加上标记的文件。"
          ],
          "faq": [
                [
                      "比较的是什么？",
                      "逐词比较文字（中日韩文字逐字比较）。只有图片或版面不同的地方不会被找出来。"
                ],
                [
                      "页面顺序变了也可以比较吗？",
                      "可以。整份文件一起比对，内容移到别页不会被当成修改。"
                ]
          ]
    },
    "ocr-pdf": {
          "title": "在线 OCR：让扫描的 PDF 可搜索、可复制，免费",
          "desc": "把扫描的 PDF 变成可以搜索、复制的文字，支持简中、繁中、英文、日文、韩文等。在浏览器里识别，文件不会上传。",
          "steps": [
                "选择扫描的 PDF。",
                "勾选文件里使用的语言。",
                "点击“识别文字”，下载可搜索的 PDF。"
          ],
          "faq": [
                [
                      "OCR 会改变 PDF 的外观吗？",
                      "不会。只是在每一页上加一层看不见的文字，扫描的图片完全不变。"
                ],
                [
                      "为什么比其他工具慢？",
                      "识别是在你自己的设备上进行，不是在服务器上，所以文件不会外泄。页数多可能要几分钟。"
                ],
                [
                      "扫描不清楚、错字很多怎么办？",
                      "识别质量选“精准”。它用 PaddleOCR 识别，中日文、表单和质量差的扫描错字少很多；第一次使用需要下载约 30 MB。"
                ]
          ]
    },
    "crop-pdf": {
      title: "在线裁剪 PDF：裁掉白边，免费、不上传",
      desc: "裁剪 PDF 页面：每页裁掉相同边距，或自动裁掉白边，保存前先预览。免费、文件不上传、免注册。",
      steps: ["选择 PDF 文件。", "设置边距或选择自动裁剪，查看预览。", "点击“裁剪 PDF”并下载。"],
      faq: [["裁掉的范围会被删除吗？", "不会。和大多数 PDF 软件一样，裁剪只是隐藏。要永久删除敏感内容，请用“涂黑 PDF”。"],
        ["可以只裁某几页吗？", "可以，在“页面”栏输入范围，例如 1-3, 8。"]],
    },
    "resize-pdf": {
      title: "调整 PDF 页面尺寸：A4、Letter 或自定义大小",
      desc: "把 PDF 页面改成 A4、A3、Letter、Legal 或自定义尺寸，内容自动等比例缩放并居中。免费、在浏览器完成、不上传。",
      steps: ["选择 PDF 文件。", "选择纸张大小与方向。", "点击“调整页面尺寸”并下载。"],
      faq: [["文字会变模糊吗？", "不会。文字和矢量图形是直接缩放，不会转成图片，所以一样清晰。"],
        ["横向页面怎么办？", "选“跟随每页原来的方向”，横向页面会使用新尺寸的横向版本。"]],
    },
    "extract-pages": {
      title: "提取 PDF 页面：选取页面另存新文件，免费",
      desc: "用缩略图点选需要的页面，另存为一个新的 PDF，或每页各存一个文件。免费、快速，文件不离开你的设备。",
      steps: ["选择 PDF 文件。", "点选要保留的页面。", "点击“提取页面”并下载。"],
      faq: [["和“拆分 PDF”有什么不同？", "拆分是按范围把 PDF 切成几份；提取可以任意点选页面（不连续也可以），再合成一份。"],
        ["原文件会被修改吗？", "不会，你会得到一个新文件，原文件保持不变。"]],
    },
    "redact-pdf": {
      title: "涂黑 PDF：永久删除敏感文字与图片",
      desc: "把 PDF 里的敏感文字、图片、线条涂黑。涂黑会删除下面的内容，无法再复制或恢复。免费、文件不上传。",
      steps: ["选择 PDF 文件。", "在要删除的范围拖出黑框。", "下载涂黑后的 PDF。"],
      faq: [["是真的删除，还是只盖一个黑框？", "是真的删除。黑框下面的文字、图片像素和线条都会从文件中移除，只留下黑框。碰到黑框的线条会整条移除，所以穿过的表格框线也会消失。"],
        ["可以撤销吗？", "下载前可以点“撤销”。保存后，删掉的内容就无法再找回。"]],
    },
    "pdf-metadata": {
      title: "修改或删除 PDF 文档信息（元数据），免费",
      desc: "查看并修改 PDF 的标题、作者、主题、关键词，或在分享前删除所有文档信息、附件、脚本与隐藏数据。免费、不上传。",
      steps: ["选择 PDF 文件。", "修改字段，或勾选要删除的项目。", "点击“保存 PDF”并下载。"],
      faq: [["PDF 里可能藏了哪些信息？", "作者名称、创建与修改时间、使用的软件、另一份 XMP 信息副本、附件、JavaScript 脚本与应用程序私有数据。"],
        ["旧的信息会留在文件里吗？", "不会。整份文件会重新写入，之前的版本不会残留。"]],
    },
    "repair-pdf": {
      title: "在线修复 PDF：修好损坏、打不开的文件",
      desc: "修复打不开、页面空白或一直报错的 PDF：重建文件结构，另存一份干净的文件。免费、不上传。",
      steps: ["选择损坏的 PDF。", "点击“修复 PDF”。", "下载修好的文件。"],
      faq: [["每个 PDF 都能修好吗？", "不一定。结构损坏通常可以重建，但文件里本来就丢失的内容无法找回。"], ["修复后还是打不开怎么办？", "可以换一个 PDF 阅读器打开原文件、从生成它的软件重新导出，或者重新下载一次（下载可能中途中断了）。"]]
    },
    "digital-sign-pdf": {
      title: "PDF 数字签名：用 .p12／.pfx 证书在线签名，不上传",
      desc: "用你自己的 .p12／.pfx 证书为 PDF 做数字签名，阅读器会显示是谁签的，签后被改过也会警告。全程在浏览器里完成，私钥不会离开你的电脑。",
      steps: ["选择要签名的 PDF。", "选择 .p12／.pfx 证书文件并输入密码。", "点“数字签名”，下载签好的 PDF。"],
      faq: [["这和“签署 PDF”有什么不同？", "“签署 PDF”是把签名图片放到页面上；数字签名是用证书把整个文件封存起来，阅读器会显示签名者，签后只要被改过就会出现警告。"], ["可以用 U 盾、智能卡证书吗？", "不行：网页无法直接读取硬件证书。请使用可以导出为 .p12／.pfx 文件的证书。证书和密码都不会上传。"], ["为什么阅读器显示签名“不受信任”？", "签名本身有效，只是阅读器还不认识你的证书。自签证书或不知名机构颁发的证书，需要收件人手动信任后才会显示为受信任；公认证书机构颁发的证书会自动受信任。"]],
    },
  },
  ja: {
    "pdf-to-excel": {
          "title": "PDF を Excel に変換｜表・帳票を XLSX に無料で",
          "desc": "PDF の表、帳票、明細書を Excel（.xlsx）に変換。金額は数値になるのでそのまま合計できます。無料で、ファイルはアップロードされません。",
          "steps": [
                "PDF を選びます。",
                "全ページを 1 つのシートにするか、1 ページごとに 1 シートにするかを選びます。",
                "「Excel に変換」を押して .xlsx をダウンロードします。"
          ],
          "faq": [
                [
                      "罫線のない表も変換できますか？",
                      "はい。文字の並びから列を判断するので、会計ソフトで印刷した仕訳帳や元帳も多くの場合正しい列に分かれます。"
                ],
                [
                      "スキャンした PDF は変換できますか？",
                      "スキャンしたページは画像で、文字がありません。先に「PDF の OCR」で文字を認識してから Excel に変換してください。"
                ],
                [
                      "金額は数値になりますか？",
                      "はい。1,234.50 や (3,500) のような金額は合計できる数値になります。0001 のように 0 で始まるコードは文字のまま残ります。"
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "PDF フォームをオンラインで入力｜無料・アップロード不要",
          "desc": "ページ上で PDF フォームに入力：項目に文字を入力、チェック、選択して保存。フォームの平坦化もできます。無料・プライベート・登録不要。",
          "steps": [
                "PDF フォームを選びます。",
                "各項目をクリックして入力・チェック・選択します。",
                "「入力した PDF を保存」を押してダウンロードします。"
          ],
          "faq": [
                [
                      "クリックできる項目がない PDF は？",
                      "対話型フォームではありません。「PDF 編集」の「テキストを追加」でページのどこにでも入力できます。"
                ],
                [
                      "「平坦化」とは？",
                      "入力内容をページの一部にします。どのアプリでも同じように表示され、あとから変更できません。"
                ]
          ]
    },
    "compare-pdf": {
          "title": "PDF 比較｜2 つの版の文字の違いを無料で確認",
          "desc": "2 つの版の PDF を比較し、追加・削除・変更された文字を並べて表示。マーク付きのファイルもダウンロードできます。無料・プライベート・アップロード不要。",
          "steps": [
                "元の PDF を選びます。",
                "新しい版を選ぶと、自動で比較が始まります。",
                "一覧の項目をクリックしてその場所へ移動、またはマーク付きのファイルをダウンロードします。"
          ],
          "faq": [
                [
                      "何を比較しますか？",
                      "文字を単語ごと（日本語・中国語・韓国語は 1 文字ごと）に比較します。画像やレイアウトだけの違いは検出されません。"
                ],
                [
                      "ページの順番が変わっていても比較できますか？",
                      "できます。文書全体で比較するので、別のページに移動した内容は変更として扱われません。"
                ]
          ]
    },
    "ocr-pdf": {
          "title": "PDF の OCR｜スキャン PDF を検索可能に・無料",
          "desc": "スキャンした PDF を検索・コピーできる文字に。日本語、英語、中国語、韓国語などに対応。ブラウザで認識するので、ファイルはアップロードされません。",
          "steps": [
                "スキャンした PDF を選びます。",
                "文書で使われている言語を選びます。",
                "「文字を認識」を押して、検索できる PDF をダウンロードします。"
          ],
          "faq": [
                [
                      "OCR で PDF の見た目は変わりますか？",
                      "変わりません。各ページに見えない文字のレイヤーを重ねるだけで、スキャン画像はそのままです。"
                ],
                [
                      "ほかのツールより時間がかかるのはなぜ？",
                      "サーバーではなくお使いの端末で認識するため、ファイルが外に出ません。ページが多いと数分かかることがあります。"
                ],
                [
                      "スキャンが不鮮明で誤認識が多いときは？",
                      "認識の品質で「高精度」を選んでください。PaddleOCR で認識するため、日本語・中国語、帳票、品質の悪いスキャンでも誤認識が大きく減ります。初回のみ約 30 MB をダウンロードします。"
                ]
          ]
    },
    "crop-pdf": {
      title: "PDF をトリミング｜余白を切り取る・無料",
      desc: "PDF のページをトリミング。全ページ同じ余白を切り取るか、白い余白を自動で切り取ります。保存前にプレビュー。無料・アップロード不要・登録不要。",
      steps: ["PDF を選びます。", "余白を指定するか自動トリミングを選び、プレビューを確認します。", "「PDF をトリミング」を押してダウンロードします。"],
      faq: [["切り取った部分は削除されますか？", "いいえ。多くの PDF アプリと同じく非表示になるだけです。機密情報を完全に消すには「PDF の墨消し」を使ってください。"],
        ["一部のページだけトリミングできますか？", "はい。「ページ」欄に 1-3, 8 のように範囲を入力します。"]],
    },
    "resize-pdf": {
      title: "PDF のページサイズ変更｜A4・Letter・任意サイズ",
      desc: "PDF のページサイズを A4・A3・Letter・Legal・任意のサイズに変更。内容は自動で拡大縮小して中央に配置します。無料・ブラウザで完結・アップロード不要。",
      steps: ["PDF を選びます。", "用紙サイズと向きを選びます。", "「ページサイズを変更」を押してダウンロードします。"],
      faq: [["文字がぼやけませんか？", "ぼやけません。文字やベクター図形は画像にせずそのまま拡大縮小するので、くっきりしたままです。"],
        ["横向きのページは？", "「各ページの向きに合わせる」を選ぶと、横向きのページは新しいサイズの横向きになります。"]],
    },
    "extract-pages": {
      title: "PDF のページ抽出｜選んだページを保存・無料",
      desc: "サムネイルで必要なページを選び、新しい PDF に保存。1 ページずつ別ファイルにもできます。無料・高速で、ファイルは端末の外に出ません。",
      steps: ["PDF を選びます。", "残したいページをクリックします。", "「ページを抽出」を押してダウンロードします。"],
      faq: [["「PDF 分割」との違いは？", "分割は範囲ごとに PDF を切り分けます。抽出は飛び飛びのページでも自由に選んで 1 つにまとめられます。"],
        ["元のファイルは変わりますか？", "変わりません。新しいファイルが作られ、元のファイルはそのままです。"]],
    },
    "redact-pdf": {
      title: "PDF の墨消し｜文字や画像を完全に削除",
      desc: "PDF の機密情報（文字・画像・線）を墨消し。下の内容ごと削除するので、コピーや復元はできません。無料・アップロード不要。",
      steps: ["PDF を選びます。", "消したい範囲をドラッグで囲みます。", "墨消しした PDF をダウンロードします。"],
      faq: [["本当に削除されますか？黒い四角をかぶせるだけ？", "本当に削除されます。黒い枠の下の文字、画像のピクセル、線はファイルから取り除かれ、黒い枠だけが残ります。枠にかかる線は線全体が取り除かれるため、通り抜ける表の罫線も消えます。"],
        ["元に戻せますか？", "ダウンロード前なら「元に戻す」で戻せます。保存後は削除した内容を復元できません。"]],
    },
    "pdf-metadata": {
      title: "PDF のプロパティ編集・メタデータ削除｜無料",
      desc: "PDF のタイトル・作成者・サブタイトル・キーワードを確認・変更。共有前にメタデータ、添付ファイル、スクリプト、隠れたデータをまとめて削除できます。無料・アップロード不要。",
      steps: ["PDF を選びます。", "項目を編集するか、削除するものにチェックします。", "「PDF を保存」を押してダウンロードします。"],
      faq: [["PDF にはどんな情報が隠れていますか？", "作成者名、作成・更新日時、使ったアプリ、XMP によるもう 1 つのコピー、添付ファイル、スクリプト、アプリ固有のデータなどです。"],
        ["古い情報はファイルに残りませんか？", "残りません。ファイル全体を書き直すので、以前のバージョンは含まれません。"]],
    },
    "repair-pdf": {
      title: "PDF 修復｜壊れた・開けない PDF を直す",
      desc: "開けない、ページが真っ白、エラーが出る PDF を修復。ファイル構造を作り直し、きれいなコピーを保存します。無料・アップロード不要。",
      steps: ["壊れた PDF を選びます。", "「PDF を修復」を押します。", "修復したファイルをダウンロードします。"],
      faq: [["どんな PDF でも直せますか？", "必ずではありません。壊れた構造はたいてい作り直せますが、もともとファイルから失われた内容は戻せません。"], ["修復しても開けない場合は？", "別の PDF ビューアで元のファイルを開くか、作成したアプリから書き出し直すか、もう一度ダウンロードしてください（途中で切れている可能性があります）。"]]
    },
    "digital-sign-pdf": {
      title: "PDF にデジタル署名：.p12／.pfx 証明書で署名、アップロード不要",
      desc: "自分の .p12／.pfx 証明書で PDF にデジタル署名します。PDF リーダーに署名者が表示され、署名後に変更されると警告が出ます。ブラウザ内で処理し、秘密鍵は外に出ません。",
      steps: ["署名する PDF を選びます。", ".p12／.pfx 証明書ファイルを選んでパスワードを入力します。", "「デジタル署名する」を押して、署名済みの PDF をダウンロードします。"],
      faq: [["「PDF に署名」とどう違いますか？", "「PDF に署名」は署名の画像を貼り付けます。デジタル署名は証明書でファイル全体を封印し、閲覧ソフトが署名者を表示し、署名後に変更があれば警告します。"], ["IC カードの証明書は使えますか？", "直接は使えません。ウェブページは IC カードや USB トークンを読めないため、.p12／.pfx として書き出せる証明書を使ってください。証明書とパスワードはアップロードされません。"], ["PDF リーダーで「信頼されていない」と表示されるのはなぜですか？", "署名自体は有効ですが、リーダーがまだあなたの証明書を知らないためです。自己署名証明書や無名の認証局の証明書は、受け取った人が信頼するまでそう表示されます。公的な認証局の証明書は自動的に信頼されます。"]],
    },
  },
  ko: {
    "pdf-to-excel": {
          "title": "PDF를 Excel로 변환 | 표·보고서를 XLSX로 무료",
          "desc": "PDF의 표, 보고서, 명세서를 Excel(.xlsx)로 변환합니다. 금액은 숫자로 바뀌어 바로 합계를 낼 수 있습니다. 무료이며 파일을 업로드하지 않습니다.",
          "steps": [
                "PDF를 선택합니다.",
                "모든 페이지를 한 시트에 넣을지, 페이지마다 한 시트로 할지 고릅니다.",
                "‘Excel로 변환’을 누르고 .xlsx를 내려받습니다."
          ],
          "faq": [
                [
                      "테두리가 없는 표도 변환되나요?",
                      "네. 글자 정렬로 열을 판단하므로 회계 프로그램에서 출력한 분개장, 원장도 대부분 올바른 열로 나뉩니다."
                ],
                [
                      "스캔한 PDF도 변환되나요?",
                      "스캔한 페이지는 글자가 없는 이미지입니다. 먼저 ‘PDF OCR’로 글자를 인식한 뒤 Excel로 변환하세요."
                ],
                [
                      "금액이 숫자로 들어가나요?",
                      "네. 1,234.50이나 (3,500) 같은 금액은 합계를 낼 수 있는 숫자가 됩니다. 0001처럼 0으로 시작하는 코드는 텍스트로 남습니다."
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "PDF 양식 온라인 작성 – 무료, 업로드 없음",
          "desc": "페이지에서 바로 PDF 양식을 작성하세요. 항목에 입력하고 체크하거나 옵션을 고른 뒤 저장합니다. 양식 평탄화(고정)도 가능. 무료, 개인정보 보호, 가입 없음.",
          "steps": [
                "PDF 양식을 선택합니다.",
                "각 항목을 클릭해 입력·체크·선택합니다.",
                "‘입력한 PDF 저장’을 누르고 내려받습니다."
          ],
          "faq": [
                [
                      "클릭할 항목이 없는 PDF는요?",
                      "대화형 양식이 아닙니다. ‘PDF 편집’의 ‘텍스트 추가’로 페이지 어디에나 입력하세요."
                ],
                [
                      "‘양식 평탄화’는 무엇인가요?",
                      "입력한 내용을 페이지의 일부로 만듭니다. 어느 앱에서나 똑같이 보이고 나중에 바꿀 수 없습니다."
                ]
          ]
    },
    "compare-pdf": {
          "title": "PDF 비교 – 두 버전의 텍스트 차이 무료 확인",
          "desc": "두 버전의 PDF를 비교해 추가·삭제·변경된 텍스트를 나란히 표시합니다. 표시한 파일도 내려받을 수 있습니다. 무료, 개인정보 보호, 업로드 없음.",
          "steps": [
                "원본 PDF를 선택합니다.",
                "새 버전을 선택하면 자동으로 비교가 시작됩니다.",
                "목록의 변경 사항을 클릭해 이동하거나 표시한 파일을 내려받습니다."
          ],
          "faq": [
                [
                      "무엇을 비교하나요?",
                      "텍스트를 단어 단위(한중일 문자는 글자 단위)로 비교합니다. 이미지나 레이아웃만 다른 부분은 찾지 못합니다."
                ],
                [
                      "페이지 순서가 바뀌어도 비교되나요?",
                      "네. 문서 전체를 비교하므로 다른 페이지로 옮겨진 내용은 변경으로 표시되지 않습니다."
                ]
          ]
    },
    "ocr-pdf": {
          "title": "PDF OCR – 스캔한 PDF를 검색 가능하게, 무료",
          "desc": "스캔한 PDF를 검색하고 복사할 수 있는 텍스트로 바꾸세요. 한국어, 영어, 중국어, 일본어 등 지원. 브라우저에서 인식하므로 파일이 업로드되지 않습니다.",
          "steps": [
                "스캔한 PDF를 선택합니다.",
                "문서에 쓰인 언어를 고릅니다.",
                "‘텍스트 인식’을 누르고 검색 가능한 PDF를 내려받습니다."
          ],
          "faq": [
                [
                      "OCR을 하면 PDF 모양이 바뀌나요?",
                      "아니요. 각 페이지 위에 보이지 않는 텍스트 층을 더할 뿐, 스캔 이미지는 그대로입니다."
                ],
                [
                      "다른 도구보다 느린 이유는요?",
                      "서버가 아니라 사용자의 기기에서 인식하기 때문에 파일이 밖으로 나가지 않습니다. 페이지가 많으면 몇 분 걸릴 수 있습니다."
                ],
                [
                      "스캔이 흐려서 오인식이 많으면 어떻게 하나요?",
                      "인식 품질에서 ‘정확’을 고르세요. 한국어 문서는 Tesseract 정밀 모델을 쓰고, 중국어·일본어·서식 문서는 PaddleOCR로 인식해 오인식이 크게 줄어듭니다."
                ]
          ]
    },
    "crop-pdf": {
      title: "PDF 자르기 – 여백 자르기, 무료·업로드 없음",
      desc: "PDF 페이지 자르기: 모든 페이지에서 같은 여백을 자르거나 흰 여백을 자동으로 자릅니다. 저장 전에 미리보기. 무료, 업로드 없음, 가입 없음.",
      steps: ["PDF를 선택합니다.", "여백을 정하거나 자동 자르기를 선택하고 미리보기를 확인합니다.", "‘PDF 자르기’를 누르고 내려받습니다."],
      faq: [["잘라 낸 부분은 삭제되나요?", "아니요. 대부분의 PDF 앱처럼 숨기기만 합니다. 민감한 내용을 완전히 지우려면 ‘PDF 가리기’를 사용하세요."],
        ["일부 페이지만 자를 수 있나요?", "네. ‘페이지’ 칸에 1-3, 8처럼 범위를 입력하세요."]],
    },
    "resize-pdf": {
      title: "PDF 페이지 크기 변경 – A4·Letter·사용자 지정",
      desc: "PDF 페이지 크기를 A4·A3·Letter·Legal 또는 원하는 크기로 바꿉니다. 내용은 비율에 맞게 축소·확대되어 가운데에 놓입니다. 무료, 브라우저에서 처리, 업로드 없음.",
      steps: ["PDF를 선택합니다.", "용지 크기와 방향을 고릅니다.", "‘페이지 크기 변경’을 누르고 내려받습니다."],
      faq: [["글자가 흐려지나요?", "아니요. 글자와 벡터 그래픽은 이미지로 바꾸지 않고 그대로 크기만 바꾸므로 선명합니다."],
        ["가로 페이지는요?", "‘각 페이지 방향 유지’를 고르면 가로 페이지는 새 크기의 가로 방향이 됩니다."]],
    },
    "extract-pages": {
      title: "PDF 페이지 추출 – 원하는 페이지만 저장, 무료",
      desc: "썸네일로 필요한 페이지를 골라 새 PDF로 저장하거나 페이지마다 따로 저장하세요. 무료이고 빠르며 파일은 기기 밖으로 나가지 않습니다.",
      steps: ["PDF를 선택합니다.", "남길 페이지를 클릭합니다.", "‘페이지 추출’을 누르고 내려받습니다."],
      faq: [["‘PDF 분할’과 무엇이 다른가요?", "분할은 범위대로 PDF를 나눕니다. 추출은 떨어져 있는 페이지도 자유롭게 골라 하나로 모을 수 있습니다."],
        ["원본 파일이 바뀌나요?", "아니요. 새 파일이 만들어지고 원본은 그대로입니다."]],
    },
    "redact-pdf": {
      title: "PDF 가리기 – 텍스트·이미지 영구 삭제",
      desc: "PDF의 민감한 텍스트, 이미지, 선을 검게 가립니다. 아래 내용까지 삭제하므로 복사하거나 복구할 수 없습니다. 무료, 업로드 없음.",
      steps: ["PDF를 선택합니다.", "지울 영역을 드래그해 상자를 만듭니다.", "가린 PDF를 내려받습니다."],
      faq: [["정말 삭제되나요, 검은 상자만 덮나요?", "정말 삭제됩니다. 상자 아래의 텍스트, 이미지 픽셀, 선이 파일에서 제거되고 검은 상자만 남습니다. 상자에 닿은 선은 선 전체가 제거되므로 지나가는 표 테두리도 사라집니다."],
        ["되돌릴 수 있나요?", "다운로드하기 전에는 ‘실행 취소’로 되돌릴 수 있습니다. 저장한 뒤에는 지운 내용을 되찾을 수 없습니다."]],
    },
    "pdf-metadata": {
      title: "PDF 메타데이터 수정·삭제 – 무료, 업로드 없음",
      desc: "PDF의 제목, 작성자, 주제, 키워드를 확인하고 수정하거나, 공유 전에 메타데이터·첨부 파일·스크립트·숨은 데이터를 모두 지우세요. 무료, 업로드 없음.",
      steps: ["PDF를 선택합니다.", "항목을 수정하거나 지울 항목을 체크합니다.", "‘PDF 저장’을 누르고 내려받습니다."],
      faq: [["PDF에는 어떤 정보가 숨어 있나요?", "작성자 이름, 만든·수정한 날짜, 사용한 프로그램, XMP로 된 또 다른 사본, 첨부 파일, 스크립트, 앱 전용 데이터 등입니다."],
        ["이전 정보가 파일에 남나요?", "아니요. 파일 전체를 다시 쓰기 때문에 이전 버전이 남지 않습니다."]],
    },
    "repair-pdf": {
      title: "PDF 복구 – 손상되거나 열리지 않는 파일 고치기",
      desc: "열리지 않거나, 페이지가 비어 보이거나, 오류가 나는 PDF를 복구합니다. 파일 구조를 다시 만들고 깨끗한 사본을 저장합니다. 무료, 업로드 없음.",
      steps: ["손상된 PDF를 선택합니다.", "‘PDF 복구’를 누릅니다.", "복구된 파일을 내려받습니다."],
      faq: [["모든 PDF를 복구할 수 있나요?", "항상 그렇지는 않습니다. 망가진 구조는 대개 다시 만들 수 있지만, 파일에서 이미 사라진 내용은 되살릴 수 없습니다."], ["복구해도 열리지 않으면 어떻게 하나요?", "다른 PDF 뷰어로 원본을 열어 보거나, 만든 프로그램에서 다시 내보내거나, 다운로드가 중간에 끊겼을 수 있으니 다시 받아 보세요."]]
    },
    "digital-sign-pdf": {
      title: "PDF 디지털 서명: .p12/.pfx 인증서로 온라인 서명, 업로드 없음",
      desc: "내 .p12/.pfx 인증서로 PDF에 디지털 서명합니다. PDF 뷰어에 서명자가 표시되고, 서명 후 바뀌면 경고가 나타납니다. 브라우저에서 처리되어 개인 키가 밖으로 나가지 않습니다.",
      steps: ["서명할 PDF를 고릅니다.", ".p12/.pfx 인증서 파일을 고르고 비밀번호를 입력합니다.", "‘디지털 서명’을 눌러 서명된 PDF를 내려받습니다."],
      faq: [["‘PDF 서명’과 무엇이 다른가요?", "‘PDF 서명’은 서명 이미지를 붙입니다. 디지털 서명은 인증서로 파일 전체를 봉인해, 뷰어가 서명자를 보여 주고 서명 후 바뀌면 경고합니다."], ["보안 토큰이나 IC 카드 인증서도 되나요?", "직접은 안 됩니다. 웹 페이지는 보안 토큰·IC 카드를 읽을 수 없으니 .p12/.pfx 파일로 내보낼 수 있는 인증서를 쓰세요. 인증서와 비밀번호는 업로드되지 않습니다."], ["PDF 뷰어에 서명이 ‘신뢰할 수 없음’으로 표시되는 이유는?", "서명 자체는 유효하지만 뷰어가 아직 내 인증서를 모르기 때문입니다. 자체 서명 인증서나 잘 알려지지 않은 기관의 인증서는 받는 사람이 신뢰하기 전까지 그렇게 표시되고, 공인 인증 기관의 인증서는 자동으로 신뢰됩니다."]],
    },
  },
  es: {
    "pdf-to-excel": {
          "title": "PDF a Excel – convierte tablas de PDF a XLSX gratis",
          "desc": "Convierte tablas, informes y extractos de un PDF en una hoja de Excel (.xlsx). Los importes pasan a ser números que puedes sumar. Gratis y sin subir archivos.",
          "steps": [
                "Elige tu PDF.",
                "Elige una hoja para todas las páginas o una hoja por página.",
                "Haz clic en «Convertir a Excel» y descarga el .xlsx."
          ],
          "faq": [
                [
                      "¿Funciona con tablas sin bordes?",
                      "Sí. Las columnas se detectan por la alineación del texto, así que los informes de programas contables suelen quedar en las columnas correctas."
                ],
                [
                      "¿Puede convertir PDF escaneados?",
                      "Las páginas escaneadas son imágenes sin texto. Aplica primero OCR de PDF y luego convierte el resultado a Excel."
                ],
                [
                      "¿Los importes quedan como números?",
                      "Sí. Valores como 1.234,50 o (3.500,00) pasan a ser números que puedes sumar; los códigos con ceros a la izquierda, como 0001, se mantienen como texto."
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "Rellenar formularios PDF online – gratis",
          "desc": "Rellena formularios PDF en la propia página: escribe en los campos, marca casillas, elige opciones y guarda. Puedes aplanar el formulario. Gratis y privado.",
          "steps": [
                "Elige tu formulario PDF.",
                "Haz clic en cada campo para escribir, marcar o elegir.",
                "Haz clic en «Guardar PDF rellenado» y descarga."
          ],
          "faq": [
                [
                      "Mi PDF no tiene campos para hacer clic. ¿Qué hago?",
                      "No es un formulario interactivo. Usa «Añadir texto» en Editar PDF para escribir en cualquier parte."
                ],
                [
                      "¿Qué hace «aplanar»?",
                      "Convierte tus respuestas en parte de la página: se ven igual en cualquier app y no se pueden cambiar después."
                ]
          ]
    },
    "compare-pdf": {
          "title": "Comparar PDF – encuentra diferencias de texto gratis",
          "desc": "Compara dos versiones de un PDF y ve cada palabra añadida, eliminada o cambiada, marcada lado a lado. Descarga copias marcadas. Gratis y privado, sin subir archivos.",
          "steps": [
                "Elige el PDF original.",
                "Elige la versión nueva: la comparación empieza sola.",
                "Haz clic en un cambio para ir a él o descarga las copias marcadas."
          ],
          "faq": [
                [
                      "¿Qué se compara exactamente?",
                      "El texto, palabra por palabra (chino, japonés y coreano carácter por carácter). Los cambios solo en imágenes o diseño no se detectan."
                ],
                [
                      "¿Funciona si las páginas cambiaron de orden?",
                      "Sí. Se compara todo el documento, así que el contenido que pasó a otra página no se marca como cambio."
                ]
          ]
    },
    "ocr-pdf": {
          "title": "OCR de PDF online – PDF escaneados con búsqueda",
          "desc": "Convierte PDF escaneados en texto que se puede buscar y copiar. Español, inglés, chino, japonés, coreano y más. Funciona en tu navegador: no se sube nada.",
          "steps": [
                "Elige tu PDF escaneado.",
                "Marca los idiomas del documento.",
                "Haz clic en «Reconocer texto» y descarga el PDF con búsqueda."
          ],
          "faq": [
                [
                      "¿El OCR cambia el aspecto del PDF?",
                      "No. Se añade una capa de texto invisible sobre cada página; la imagen escaneada queda igual."
                ],
                [
                      "¿Por qué tarda más que otras herramientas?",
                      "El reconocimiento se hace en tu propio dispositivo y no en un servidor, así el archivo sigue siendo privado. Los documentos largos pueden tardar unos minutos."
                ],
                [
                      "El escaneo no es nítido y hay muchos errores. ¿Qué hago?",
                      "Elige la calidad «Preciso». Usa PaddleOCR, que comete muchos menos errores en chino, japonés, formularios y escaneos de mala calidad. La primera vez descarga unos 30 MB."
                ]
          ]
    },
    "crop-pdf": {
      title: "Recortar PDF online – quitar márgenes gratis",
      desc: "Recorta páginas PDF: quita los mismos márgenes en todas o los bordes blancos de forma automática. Con vista previa. Gratis, sin subir archivos ni registro.",
      steps: ["Elige tu PDF.", "Ajusta los márgenes o elige el recorte automático y revisa la vista previa.", "Haz clic en «Recortar PDF» y descarga."],
      faq: [["¿Se borra la zona recortada?", "No. Como en la mayoría de apps PDF, solo se oculta. Para eliminar contenido sensible de verdad, usa Censurar PDF."],
        ["¿Puedo recortar solo algunas páginas?", "Sí. Escribe rangos como 1-3, 8 en el campo Páginas."]],
    },
    "resize-pdf": {
      title: "Cambiar tamaño de PDF a A4, Carta o personalizado",
      desc: "Cambia el tamaño de página de un PDF a A4, A3, Carta, Oficio o uno propio. El contenido se escala para caber y se centra. Gratis, en tu navegador, sin subir archivos.",
      steps: ["Elige tu PDF.", "Elige el tamaño de papel y la orientación.", "Haz clic en «Cambiar tamaño» y descarga."],
      faq: [["¿El texto se verá borroso?", "No. El texto y los gráficos vectoriales se escalan sin convertirse en imágenes, así que siguen nítidos."],
        ["¿Y las páginas horizontales?", "Con «Según cada página», las horizontales usan la versión horizontal del nuevo tamaño."]],
    },
    "extract-pages": {
      title: "Extraer páginas de un PDF – gratis y privado",
      desc: "Elige con miniaturas las páginas que necesitas y guárdalas como un PDF nuevo, o cada una por separado. Gratis, rápido y privado: tus archivos no salen de tu dispositivo.",
      steps: ["Elige tu PDF.", "Haz clic en las páginas que quieres conservar.", "Haz clic en «Extraer páginas» y descarga."],
      faq: [["¿En qué se diferencia de Dividir PDF?", "Dividir corta el PDF por rangos. Extraer te deja elegir cualquier página, aunque estén salteadas, y juntarlas."],
        ["¿Se modifica el original?", "No. Obtienes un archivo nuevo; el original queda igual."]],
    },
    "redact-pdf": {
      title: "Censurar PDF – borrar texto e imágenes para siempre",
      desc: "Tacha texto, imágenes y trazos sensibles de un PDF. La censura elimina lo que hay debajo, así que no se puede copiar ni recuperar. Gratis, sin subir archivos.",
      steps: ["Elige tu PDF.", "Arrastra un recuadro sobre cada zona que quieras eliminar.", "Descarga el PDF censurado."],
      faq: [["¿Es censura real o solo un recuadro negro?", "Es real. El texto, los píxeles de imagen y las líneas bajo el recuadro se eliminan del archivo; solo queda el recuadro negro. Las líneas que tocan el recuadro se eliminan enteras, así que un borde de tabla que lo cruce también desaparece."],
        ["¿Se puede deshacer?", "Sí, antes de descargar, con Deshacer. Después de guardar, el contenido eliminado ya no se puede recuperar."]],
    },
    "pdf-metadata": {
      title: "Editar o eliminar metadatos de PDF – gratis",
      desc: "Cambia el título, autor, asunto y palabras clave de un PDF, o elimina metadatos, adjuntos, scripts y datos ocultos antes de compartirlo. Gratis, sin subir nada.",
      steps: ["Elige tu PDF.", "Edita los campos o marca lo que quieres eliminar.", "Haz clic en «Guardar PDF» y descarga."],
      faq: [["¿Qué datos ocultos puede tener un PDF?", "Nombres de autor, fechas, la app usada, una copia XMP de esa información, archivos adjuntos, scripts y datos privados de aplicaciones."],
        ["¿Quedan copias antiguas de la información?", "No. Se reescribe el archivo completo, así que no quedan versiones anteriores dentro."]],
    },
    "repair-pdf": {
      title: "Reparar PDF online – arreglar archivos dañados",
      desc: "Repara un PDF dañado que no abre, muestra páginas en blanco o da errores. Reconstruye la estructura del archivo y guarda una copia limpia. Gratis, sin subir archivos.",
      steps: ["Elige el PDF dañado.", "Haz clic en «Reparar PDF».", "Descarga el archivo reparado."],
      faq: [["¿Se puede reparar cualquier PDF?", "No siempre. Las estructuras rotas suelen poder reconstruirse, pero el contenido que ya falta en el archivo no se puede recuperar."], ["¿Y si la reparación no funciona?", "Abre el original en otro lector de PDF, vuelve a exportarlo desde la aplicación que lo creó o descárgalo de nuevo por si la descarga se cortó."]]
    },
    "digital-sign-pdf": {
      title: "Firmar PDF con certificado digital – gratis, sin subir archivos",
      desc: "Firma un PDF con tu propio certificado .p12 / .pfx. Los lectores de PDF muestran quién lo firmó y avisan si cambió después. Todo ocurre en tu navegador.",
      steps: ["Elige tu PDF.", "Elige tu archivo de certificado .p12 / .pfx e introduce la contraseña.", "Pulsa «Firmar digitalmente» y descarga el PDF firmado."],
      faq: [["¿En qué se diferencia de «Firmar PDF»?", "«Firmar PDF» coloca una imagen de tu firma. La firma digital sella el archivo con tu certificado: los lectores muestran quién firmó y avisan si algo cambió después."], ["¿Puedo usar un certificado en tarjeta inteligente?", "No directamente: una página web no puede leer tarjetas ni tokens USB. Usa un certificado exportable como archivo .p12 / .pfx. El certificado y la contraseña nunca se suben."], ["¿Por qué mi lector de PDF dice que la firma no es de confianza?", "La firma es válida, pero el lector aún no conoce tu certificado. Los certificados autofirmados o de autoridades desconocidas aparecen como no confiables hasta que el destinatario decide confiar en ellos; los de una autoridad reconocida se aceptan automáticamente."]],
    },
  },
  "pt-BR": {
    "pdf-to-excel": {
          "title": "PDF para Excel – converta tabelas de PDF em XLSX grátis",
          "desc": "Converta tabelas, relatórios e extratos de um PDF em uma planilha do Excel (.xlsx). Os valores viram números que você pode somar. Grátis e sem upload.",
          "steps": [
                "Escolha o PDF.",
                "Escolha uma planilha para todas as páginas ou uma por página.",
                "Clique em “Converter para Excel” e baixe o .xlsx."
          ],
          "faq": [
                [
                      "Funciona com tabelas sem bordas?",
                      "Sim. As colunas são detectadas pelo alinhamento do texto, então relatórios de programas de contabilidade costumam sair nas colunas certas."
                ],
                [
                      "Converte PDFs digitalizados?",
                      "Páginas digitalizadas são imagens sem texto. Use antes o OCR de PDF e depois converta o resultado para Excel."
                ],
                [
                      "Os valores ficam como números?",
                      "Sim. Valores como 1.234,50 ou (3.500,00) viram números que você pode somar; códigos com zeros à esquerda, como 0001, continuam como texto."
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "Preencher formulário PDF online – grátis",
          "desc": "Preencha formulários PDF na própria página: digite nos campos, marque caixas, escolha opções e salve. Também é possível achatar o formulário. Grátis e privado.",
          "steps": [
                "Escolha seu formulário PDF.",
                "Clique em cada campo para digitar, marcar ou escolher.",
                "Clique em “Salvar PDF preenchido” e baixe."
          ],
          "faq": [
                [
                      "Meu PDF não tem campos para clicar. E agora?",
                      "Ele não é um formulário interativo. Use “Adicionar texto” em Editar PDF para digitar em qualquer lugar."
                ],
                [
                      "O que “achatar” faz?",
                      "Transforma as respostas em parte da página: ficam iguais em qualquer app e não podem ser alteradas depois."
                ]
          ]
    },
    "compare-pdf": {
          "title": "Comparar PDF – ache diferenças de texto grátis",
          "desc": "Compare duas versões de um PDF e veja cada palavra adicionada, removida ou alterada, marcada lado a lado. Baixe cópias marcadas. Grátis e privado, sem upload.",
          "steps": [
                "Escolha o PDF original.",
                "Escolha a nova versão — a comparação começa sozinha.",
                "Clique em uma mudança para ir até ela ou baixe as cópias marcadas."
          ],
          "faq": [
                [
                      "O que é comparado?",
                      "O texto, palavra por palavra (chinês, japonês e coreano caractere por caractere). Mudanças só em imagens ou no layout não são detectadas."
                ],
                [
                      "Funciona se as páginas mudaram de ordem?",
                      "Sim. O documento inteiro é comparado, então conteúdo que foi para outra página não conta como alteração."
                ]
          ]
    },
    "ocr-pdf": {
          "title": "OCR de PDF online – PDF digitalizado pesquisável",
          "desc": "Transforme PDFs digitalizados em texto pesquisável e copiável. Português, inglês, chinês, japonês, coreano e mais. Roda no navegador, sem upload.",
          "steps": [
                "Escolha seu PDF digitalizado.",
                "Marque os idiomas do documento.",
                "Clique em “Reconhecer texto” e baixe o PDF pesquisável."
          ],
          "faq": [
                [
                      "O OCR muda a aparência do PDF?",
                      "Não. Uma camada de texto invisível é colocada sobre cada página; a imagem digitalizada continua igual."
                ],
                [
                      "Por que é mais lento que outras ferramentas?",
                      "O reconhecimento roda no seu dispositivo, não em um servidor, então o arquivo continua privado. Documentos longos podem levar alguns minutos."
                ],
                [
                      "A digitalização está ruim e há muitos erros. O que fazer?",
                      "Escolha a qualidade “Preciso”. Ela usa o PaddleOCR, que erra muito menos em chinês, japonês, formulários e digitalizações ruins. Na primeira vez, baixa cerca de 30 MB."
                ]
          ]
    },
    "crop-pdf": {
      title: "Cortar PDF online – remover margens grátis",
      desc: "Corte páginas de PDF: remova as mesmas margens em todas ou corte as bordas brancas automaticamente. Visualize antes de salvar. Grátis, sem upload e sem cadastro.",
      steps: ["Escolha seu PDF.", "Defina as margens ou o corte automático e confira a visualização.", "Clique em “Cortar PDF” e baixe."],
      faq: [["A área cortada é apagada?", "Não. Como na maioria dos apps de PDF, ela só fica escondida. Para remover conteúdo sensível de vez, use Tarjar PDF."],
        ["Posso cortar só algumas páginas?", "Sim. Digite intervalos como 1-3, 8 no campo Páginas."]],
    },
    "resize-pdf": {
      title: "Redimensionar PDF para A4, Carta ou tamanho personalizado",
      desc: "Mude o tamanho das páginas de um PDF para A4, A3, Carta, Ofício ou um tamanho personalizado. O conteúdo é ajustado e centralizado. Grátis, no navegador, sem upload.",
      steps: ["Escolha seu PDF.", "Escolha o tamanho do papel e a orientação.", "Clique em “Alterar tamanho” e baixe."],
      faq: [["O texto fica borrado?", "Não. Texto e gráficos vetoriais são redimensionados sem virar imagem, então continuam nítidos."],
        ["E as páginas em paisagem?", "Com “Igual a cada página”, as páginas em paisagem usam a versão paisagem do novo tamanho."]],
    },
    "extract-pages": {
      title: "Extrair páginas de PDF – salvar páginas escolhidas",
      desc: "Escolha pelas miniaturas as páginas que precisa e salve como um novo PDF, ou cada uma separada. Grátis, rápido e privado: os arquivos não saem do seu dispositivo.",
      steps: ["Escolha seu PDF.", "Clique nas páginas que quer manter.", "Clique em “Extrair páginas” e baixe."],
      faq: [["Qual a diferença para Dividir PDF?", "Dividir corta o PDF por intervalos. Extrair permite escolher qualquer página, mesmo que não sejam seguidas, e juntá-las."],
        ["O original é alterado?", "Não. Você recebe um arquivo novo; o original continua igual."]],
    },
    "redact-pdf": {
      title: "Tarjar PDF – remover texto e imagens de vez",
      desc: "Tarje texto, imagens e traços sensíveis em um PDF. A tarja apaga o que está por baixo, então não dá para copiar nem recuperar. Grátis, sem upload.",
      steps: ["Escolha seu PDF.", "Arraste uma caixa sobre cada área a remover.", "Baixe o PDF tarjado."],
      faq: [["É tarja de verdade ou só uma caixa preta?", "De verdade. O texto, os pixels de imagem e as linhas sob a caixa são removidos do arquivo; só a caixa preta fica. Linhas que tocam a caixa são removidas inteiras, então uma borda de tabela que a atravesse também some."],
        ["Dá para desfazer?", "Sim, antes de baixar, com Desfazer. Depois de salvar, o conteúdo removido não volta."]],
    },
    "pdf-metadata": {
      title: "Editar ou remover metadados de PDF – grátis",
      desc: "Veja e altere título, autor, assunto e palavras-chave de um PDF, ou remova metadados, anexos, scripts e dados ocultos antes de compartilhar. Grátis e sem upload.",
      steps: ["Escolha seu PDF.", "Edite os campos ou marque o que remover.", "Clique em “Salvar PDF” e baixe."],
      faq: [["Que dados ocultos um PDF pode ter?", "Nomes de autor, datas, o app usado, uma cópia XMP dessas informações, anexos, scripts e dados privados de aplicativos."],
        ["Ficam cópias antigas das informações?", "Não. O arquivo inteiro é regravado, então versões anteriores não ficam nele."]],
    },
    "repair-pdf": {
      title: "Reparar PDF online – consertar arquivos danificados",
      desc: "Repare um PDF danificado que não abre, mostra páginas em branco ou dá erro. Reconstrói a estrutura do arquivo e salva uma cópia limpa. Grátis, sem upload.",
      steps: ["Escolha o PDF danificado.", "Clique em “Reparar PDF”.", "Baixe o arquivo reparado."],
      faq: [["Qualquer PDF pode ser reparado?", "Nem sempre. Estruturas quebradas geralmente podem ser reconstruídas, mas o conteúdo que já falta no arquivo não volta."], ["E se o reparo não resolver?", "Abra o original em outro leitor de PDF, exporte de novo no programa que o criou ou baixe outra vez, caso o download tenha sido interrompido."]]
    },
    "digital-sign-pdf": {
      title: "Assinar PDF com certificado digital – grátis, sem upload",
      desc: "Assine um PDF com seu próprio certificado .p12 / .pfx. Os leitores de PDF mostram quem assinou e avisam se algo mudou depois. Tudo acontece no seu navegador.",
      steps: ["Escolha o PDF.", "Escolha o arquivo de certificado .p12 / .pfx e digite a senha.", "Clique em “Assinar digitalmente” e baixe o PDF assinado."],
      faq: [["Qual a diferença para “Assinar PDF”?", "“Assinar PDF” coloca uma imagem da sua assinatura. A assinatura digital lacra o arquivo com seu certificado: os leitores mostram quem assinou e avisam se algo mudou depois."], ["Posso usar certificado A3 (token ou cartão)?", "Não diretamente: páginas web não leem tokens nem cartões. Use um certificado exportável em arquivo .p12 / .pfx (A1). O certificado e a senha nunca são enviados."], ["Por que o leitor de PDF diz que a assinatura não é confiável?", "A assinatura é válida, mas o leitor ainda não conhece seu certificado. Certificados autoassinados ou de autoridades desconhecidas aparecem como não confiáveis até que o destinatário confie neles; os de uma autoridade reconhecida são aceitos automaticamente."]],
    },
  },
  de: {
    "pdf-to-excel": {
          "title": "PDF in Excel umwandeln – PDF-Tabellen als XLSX, kostenlos",
          "desc": "Tabellen, Berichte und Kontoauszüge aus einem PDF in eine Excel-Datei (.xlsx) umwandeln. Beträge werden zu Zahlen, die sich summieren lassen. Kostenlos, ohne Upload.",
          "steps": [
                "PDF auswählen.",
                "Ein Blatt für alle Seiten oder ein Blatt pro Seite wählen.",
                "Auf „In Excel umwandeln“ klicken und die .xlsx herunterladen."
          ],
          "faq": [
                [
                      "Klappt das auch mit Tabellen ohne Rahmenlinien?",
                      "Ja. Spalten werden anhand der Textausrichtung erkannt, daher landen Berichte aus Buchhaltungsprogrammen meist in den richtigen Spalten."
                ],
                [
                      "Lassen sich gescannte PDFs umwandeln?",
                      "Gescannte Seiten sind Bilder ohne Text. Führe zuerst die PDF-Texterkennung (OCR) aus und wandle das Ergebnis dann in Excel um."
                ],
                [
                      "Werden Beträge als Zahlen übernommen?",
                      "Ja. Werte wie 1.234,50 oder (3.500,00) werden zu Zahlen, die sich summieren lassen; Codes mit führenden Nullen wie 0001 bleiben Text."
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "PDF-Formular online ausfüllen – kostenlos",
          "desc": "PDF-Formulare direkt auf der Seite ausfüllen: Felder beschreiben, Kästchen ankreuzen, Optionen wählen und speichern. Formular optional reduzieren. Kostenlos, privat.",
          "steps": [
                "PDF-Formular auswählen.",
                "Jedes Feld anklicken und ausfüllen, ankreuzen oder auswählen.",
                "„Ausgefülltes PDF speichern“ klicken und herunterladen."
          ],
          "faq": [
                [
                      "Mein PDF hat keine anklickbaren Felder. Was nun?",
                      "Dann ist es kein interaktives Formular. Mit „Text hinzufügen“ in „PDF bearbeiten“ überall schreiben."
                ],
                [
                      "Was bedeutet „reduzieren“?",
                      "Die Eingaben werden Teil der Seite: Sie sehen überall gleich aus und lassen sich später nicht ändern."
                ]
          ]
    },
    "compare-pdf": {
          "title": "PDF vergleichen – Textunterschiede kostenlos finden",
          "desc": "Vergleiche zwei Versionen eines PDFs und sieh jedes hinzugefügte, entfernte und geänderte Wort nebeneinander markiert. Markierte Kopien laden. Kostenlos, ohne Upload.",
          "steps": [
                "Original-PDF auswählen.",
                "Neue Version auswählen – der Vergleich startet von selbst.",
                "Eine Änderung anklicken, um hinzuspringen, oder markierte Kopien herunterladen."
          ],
          "faq": [
                [
                      "Was genau wird verglichen?",
                      "Der Text, Wort für Wort (Chinesisch, Japanisch, Koreanisch Zeichen für Zeichen). Änderungen nur an Bildern oder am Layout werden nicht erkannt."
                ],
                [
                      "Klappt es auch, wenn Seiten verschoben wurden?",
                      "Ja. Verglichen wird das ganze Dokument, verschobene Inhalte gelten nicht als Änderung."
                ]
          ]
    },
    "ocr-pdf": {
          "title": "PDF-OCR online – gescannte PDFs durchsuchbar machen",
          "desc": "Mache gescannte PDFs durchsuchbar und kopierbar. Deutsch, Englisch, Chinesisch, Japanisch, Koreanisch und mehr. Läuft im Browser – kein Upload.",
          "steps": [
                "Gescanntes PDF auswählen.",
                "Die Sprachen des Dokuments ankreuzen.",
                "„Text erkennen“ klicken und das durchsuchbare PDF herunterladen."
          ],
          "faq": [
                [
                      "Verändert OCR das Aussehen des PDFs?",
                      "Nein. Über jede Seite wird eine unsichtbare Textebene gelegt; das gescannte Bild bleibt unverändert."
                ],
                [
                      "Warum dauert es länger als andere Werkzeuge?",
                      "Die Erkennung läuft auf deinem Gerät statt auf einem Server, damit die Datei privat bleibt. Lange Dokumente können ein paar Minuten dauern."
                ],
                [
                      "Der Scan ist unscharf und es gibt viele Fehler. Was tun?",
                      "Wähle die Qualität „Genau“. Sie nutzt PaddleOCR und macht bei Chinesisch, Japanisch, Formularen und schlechten Scans deutlich weniger Fehler. Beim ersten Mal werden etwa 30 MB geladen."
                ]
          ]
    },
    "crop-pdf": {
      title: "PDF zuschneiden – Ränder entfernen, kostenlos",
      desc: "PDF-Seiten zuschneiden: gleiche Ränder auf allen Seiten entfernen oder weiße Ränder automatisch abschneiden. Mit Vorschau. Kostenlos, ohne Upload und Anmeldung.",
      steps: ["PDF auswählen.", "Ränder einstellen oder automatisches Zuschneiden wählen und die Vorschau prüfen.", "„PDF zuschneiden“ klicken und herunterladen."],
      faq: [["Wird der abgeschnittene Bereich gelöscht?", "Nein. Wie in den meisten PDF-Programmen wird er nur ausgeblendet. Zum endgültigen Entfernen „PDF schwärzen“ verwenden."],
        ["Kann ich nur einzelne Seiten zuschneiden?", "Ja. Bereiche wie 1-3, 8 im Feld „Seiten“ eingeben."]],
    },
    "resize-pdf": {
      title: "PDF-Seitengröße ändern – A4, Letter oder eigene Größe",
      desc: "Ändere die Seitengröße eines PDFs auf A4, A3, Letter, Legal oder ein eigenes Format. Der Inhalt wird passend skaliert und zentriert. Kostenlos, im Browser, ohne Upload.",
      steps: ["PDF auswählen.", "Papierformat und Ausrichtung wählen.", "„Seitengröße ändern“ klicken und herunterladen."],
      faq: [["Wird der Text unscharf?", "Nein. Text und Vektorgrafiken werden skaliert, nicht in Bilder umgewandelt – sie bleiben scharf."],
        ["Was ist mit Seiten im Querformat?", "Mit „Wie die jeweilige Seite“ bekommen Querformat-Seiten die Querformat-Version der neuen Größe."]],
    },
    "extract-pages": {
      title: "Seiten aus PDF extrahieren – ausgewählte Seiten speichern",
      desc: "Wähle per Miniaturansicht die Seiten, die du brauchst, und speichere sie als neues PDF oder einzeln. Kostenlos, schnell und privat – ohne Upload.",
      steps: ["PDF auswählen.", "Die Seiten anklicken, die du behalten willst.", "„Seiten extrahieren“ klicken und herunterladen."],
      faq: [["Was ist der Unterschied zu „PDF teilen“?", "Teilen schneidet ein PDF nach Bereichen. Extrahieren lässt dich beliebige, auch verstreute Seiten wählen und zusammenführen."],
        ["Wird das Original verändert?", "Nein. Du bekommst eine neue Datei; das Original bleibt unverändert."]],
    },
    "redact-pdf": {
      title: "PDF schwärzen – Text und Bilder dauerhaft entfernen",
      desc: "Schwärze sensible Texte, Bilder und Zeichnungen im PDF. Was darunter liegt, wird gelöscht und lässt sich nicht kopieren oder wiederherstellen. Kostenlos, ohne Upload.",
      steps: ["PDF auswählen.", "Einen Rahmen über jeden Bereich ziehen, der entfernt werden soll.", "Das geschwärzte PDF herunterladen."],
      faq: [["Echte Schwärzung oder nur ein schwarzer Kasten?", "Echte Schwärzung. Text, Bildpixel und Linien unter dem Kasten werden aus der Datei gelöscht; nur der schwarze Kasten bleibt. Linien, die den Kasten berühren, werden vollständig entfernt – auch eine durchlaufende Tabellenlinie."],
        ["Kann ich das rückgängig machen?", "Ja, vor dem Herunterladen mit „Rückgängig“. Nach dem Speichern ist der entfernte Inhalt endgültig weg."]],
    },
    "pdf-metadata": {
      title: "PDF-Metadaten bearbeiten oder entfernen – kostenlos",
      desc: "Titel, Autor, Thema und Stichwörter eines PDFs ändern oder Metadaten, Anhänge, Skripte und versteckte Daten vor dem Teilen entfernen. Kostenlos, ohne Upload.",
      steps: ["PDF auswählen.", "Felder bearbeiten oder ankreuzen, was entfernt werden soll.", "„PDF speichern“ klicken und herunterladen."],
      faq: [["Welche versteckten Daten kann ein PDF enthalten?", "Autorennamen, Datumsangaben, die verwendete App, eine XMP-Kopie dieser Infos, angehängte Dateien, Skripte und private App-Daten."],
        ["Bleiben alte Kopien der Informationen erhalten?", "Nein. Die ganze Datei wird neu geschrieben, frühere Versionen bleiben nicht darin."]],
    },
    "repair-pdf": {
      title: "PDF reparieren – beschädigte Dateien online retten",
      desc: "Repariere ein PDF, das nicht öffnet, leere Seiten zeigt oder Fehler meldet: Die Dateistruktur wird neu aufgebaut, eine saubere Kopie gespeichert. Kostenlos, ohne Upload.",
      steps: ["Das beschädigte PDF auswählen.", "„PDF reparieren“ klicken.", "Die reparierte Datei herunterladen."],
      faq: [["Lässt sich jedes PDF reparieren?", "Nicht immer. Kaputte Strukturen lassen sich meist neu aufbauen, aber Inhalte, die in der Datei fehlen, kommen nicht zurück."], ["Was, wenn die Reparatur nicht hilft?", "Öffne das Original in einem anderen PDF-Reader, exportiere es erneut aus dem Programm, das es erstellt hat, oder lade es noch einmal herunter, falls der Download abgebrochen ist."]]
    },
    "digital-sign-pdf": {
      title: "PDF digital signieren mit Zertifikat – kostenlos, ohne Upload",
      desc: "Signiere ein PDF mit deinem eigenen .p12- / .pfx-Zertifikat. PDF-Reader zeigen, wer signiert hat, und warnen bei späteren Änderungen. Alles läuft im Browser.",
      steps: ["PDF auswählen.", ".p12- / .pfx-Zertifikatsdatei wählen und Passwort eingeben.", "Auf „Digital signieren“ klicken und das signierte PDF herunterladen."],
      faq: [["Was ist der Unterschied zu „PDF unterschreiben“?", "„PDF unterschreiben“ setzt ein Bild deiner Unterschrift ein. Eine digitale Signatur versiegelt die Datei mit deinem Zertifikat: PDF-Reader zeigen den Unterzeichner und warnen bei späteren Änderungen."], ["Kann ich ein Chipkarten-Zertifikat verwenden?", "Nicht direkt: Webseiten können keine Chipkarten oder USB-Token lesen. Verwende ein als .p12 / .pfx exportierbares Zertifikat. Zertifikat und Passwort werden nie hochgeladen."], ["Warum zeigt mein PDF-Reader die Signatur als nicht vertrauenswürdig an?", "Die Signatur ist gültig, aber der Reader kennt dein Zertifikat noch nicht. Selbst signierte Zertifikate und solche von unbekannten Stellen gelten als nicht vertrauenswürdig, bis der Empfänger ihnen vertraut; Zertifikate einer anerkannten Zertifizierungsstelle werden automatisch akzeptiert."]],
    },
  },
  fr: {
    "pdf-to-excel": {
          "title": "PDF en Excel – convertir des tableaux PDF en XLSX gratuit",
          "desc": "Convertissez les tableaux, rapports et relevés d’un PDF en feuille Excel (.xlsx). Les montants deviennent des nombres à additionner. Gratuit, sans envoi.",
          "steps": [
                "Choisissez votre PDF.",
                "Choisissez une feuille pour toutes les pages ou une feuille par page.",
                "Cliquez sur « Convertir en Excel » et téléchargez le .xlsx."
          ],
          "faq": [
                [
                      "Cela fonctionne-t-il avec les tableaux sans bordures ?",
                      "Oui. Les colonnes sont détectées d’après l’alignement du texte : les états imprimés par les logiciels de comptabilité tombent généralement dans les bonnes colonnes."
                ],
                [
                      "Peut-on convertir un PDF numérisé ?",
                      "Les pages numérisées sont des images sans texte. Passez d’abord par l’OCR de PDF, puis convertissez le résultat en Excel."
                ],
                [
                      "Les montants sont-ils des nombres ?",
                      "Oui. Des valeurs comme 1 234,50 ou (3 500,00) deviennent des nombres additionnables ; les codes commençant par des zéros, comme 0001, restent du texte."
                ]
          ]
    },
    "fill-pdf-form": {
          "title": "Remplir un formulaire PDF en ligne – gratuit",
          "desc": "Remplissez un formulaire PDF directement sur la page : saisissez, cochez, choisissez puis enregistrez. Aplatissement possible. Gratuit, privé, sans inscription.",
          "steps": [
                "Choisissez votre formulaire PDF.",
                "Cliquez sur chaque champ pour saisir, cocher ou choisir.",
                "Cliquez sur « Enregistrer le PDF rempli » et téléchargez."
          ],
          "faq": [
                [
                      "Mon PDF n’a aucun champ cliquable. Que faire ?",
                      "Ce n’est pas un formulaire interactif. Utilisez « Ajouter du texte » dans Modifier un PDF pour écrire n’importe où."
                ],
                [
                      "Que fait « aplatir » ?",
                      "Vos réponses deviennent partie de la page : elles s’affichent pareil partout et ne sont plus modifiables."
                ]
          ]
    },
    "compare-pdf": {
          "title": "Comparer deux PDF – trouver les différences gratuitement",
          "desc": "Comparez deux versions d’un PDF : chaque mot ajouté, supprimé ou modifié est marqué côte à côte. Téléchargez des copies annotées. Gratuit, privé, sans envoi.",
          "steps": [
                "Choisissez le PDF original.",
                "Choisissez la nouvelle version : la comparaison démarre seule.",
                "Cliquez sur un changement pour y aller, ou téléchargez les copies annotées."
          ],
          "faq": [
                [
                      "Qu’est-ce qui est comparé ?",
                      "Le texte, mot par mot (chinois, japonais et coréen caractère par caractère). Les changements uniquement dans les images ou la mise en page ne sont pas détectés."
                ],
                [
                      "Cela fonctionne-t-il si les pages ont bougé ?",
                      "Oui. Tout le document est comparé : un contenu déplacé sur une autre page n’est pas compté comme modifié."
                ]
          ]
    },
    "ocr-pdf": {
          "title": "OCR de PDF en ligne – rendre un scan consultable",
          "desc": "Rendez vos PDF numérisés consultables et copiables. Français, anglais, chinois, japonais, coréen et plus. Tout se fait dans le navigateur, sans envoi.",
          "steps": [
                "Choisissez votre PDF numérisé.",
                "Cochez les langues du document.",
                "Cliquez sur « Reconnaître le texte » et téléchargez le PDF consultable."
          ],
          "faq": [
                [
                      "L’OCR modifie-t-il l’aspect du PDF ?",
                      "Non. Une couche de texte invisible est ajoutée sur chaque page ; l’image numérisée reste identique."
                ],
                [
                      "Pourquoi est-ce plus lent que les autres outils ?",
                      "La reconnaissance se fait sur votre appareil et non sur un serveur : le fichier reste privé. Un long document peut prendre quelques minutes."
                ],
                [
                      "Le scan est flou et il y a beaucoup d’erreurs. Que faire ?",
                      "Choisissez la qualité « Précis ». Elle utilise PaddleOCR, qui fait beaucoup moins d’erreurs sur le chinois, le japonais, les formulaires et les scans de mauvaise qualité. La première fois, environ 30 Mo sont téléchargés."
                ]
          ]
    },
    "crop-pdf": {
      title: "Rogner un PDF en ligne – retirer les marges, gratuit",
      desc: "Rognez les pages d’un PDF : mêmes marges sur toutes les pages ou rognage automatique des bords blancs. Aperçu avant d’enregistrer. Gratuit, sans envoi ni inscription.",
      steps: ["Choisissez votre PDF.", "Réglez les marges ou choisissez le rognage automatique, puis vérifiez l’aperçu.", "Cliquez sur « Rogner le PDF » et téléchargez."],
      faq: [["La zone rognée est-elle supprimée ?", "Non. Comme dans la plupart des logiciels PDF, elle est seulement masquée. Pour supprimer un contenu sensible, utilisez Caviarder un PDF."],
        ["Puis-je rogner seulement certaines pages ?", "Oui. Saisissez des plages comme 1-3, 8 dans le champ Pages."]],
    },
    "resize-pdf": {
      title: "Redimensionner un PDF en A4, Letter ou format libre",
      desc: "Changez le format des pages d’un PDF : A4, A3, Letter, Legal ou personnalisé. Le contenu est mis à l’échelle et centré. Gratuit, dans votre navigateur, sans envoi.",
      steps: ["Choisissez votre PDF.", "Choisissez le format du papier et l’orientation.", "Cliquez sur « Redimensionner » et téléchargez."],
      faq: [["Le texte va-t-il devenir flou ?", "Non. Le texte et les graphiques vectoriels sont mis à l’échelle sans être convertis en images : ils restent nets."],
        ["Et les pages en paysage ?", "Avec « Comme chaque page », les pages en paysage reçoivent la version paysage du nouveau format."]],
    },
    "extract-pages": {
      title: "Extraire des pages d’un PDF – gratuit et privé",
      desc: "Choisissez les pages utiles avec les miniatures et enregistrez-les dans un nouveau PDF, ou chacune à part. Gratuit, rapide et privé, sans envoi.",
      steps: ["Choisissez votre PDF.", "Cliquez sur les pages à garder.", "Cliquez sur « Extraire les pages » et téléchargez."],
      faq: [["Quelle différence avec Diviser un PDF ?", "Diviser coupe le PDF par plages. Extraire permet de choisir n’importe quelles pages, même éparses, et de les réunir."],
        ["L’original est-il modifié ?", "Non. Vous obtenez un nouveau fichier ; l’original reste intact."]],
    },
    "redact-pdf": {
      title: "Caviarder un PDF – supprimer texte et images",
      desc: "Caviardez textes, images et tracés sensibles d’un PDF. Ce qui se trouve dessous est supprimé : impossible de le copier ou de le récupérer. Gratuit, sans envoi.",
      steps: ["Choisissez votre PDF.", "Tracez un cadre sur chaque zone à supprimer.", "Téléchargez le PDF caviardé."],
      faq: [["Vrai caviardage ou simple rectangle noir ?", "Vrai caviardage. Le texte, les pixels d’image et les traits sous le cadre sont supprimés du fichier ; seul le rectangle noir reste. Un trait qui touche le cadre est supprimé en entier : une bordure de tableau qui le traverse disparaît aussi."],
        ["Puis-je annuler ?", "Oui, avant le téléchargement, avec Annuler. Une fois enregistré, le contenu supprimé ne peut plus être récupéré."]],
    },
    "pdf-metadata": {
      title: "Modifier ou supprimer les métadonnées d’un PDF",
      desc: "Modifiez le titre, l’auteur, l’objet et les mots-clés d’un PDF, ou supprimez métadonnées, pièces jointes, scripts et données cachées avant de partager. Gratuit.",
      steps: ["Choisissez votre PDF.", "Modifiez les champs ou cochez ce qu’il faut supprimer.", "Cliquez sur « Enregistrer le PDF » et téléchargez."],
      faq: [["Quelles données cachées un PDF peut-il contenir ?", "Noms d’auteur, dates, logiciel utilisé, une copie XMP de ces infos, fichiers joints, scripts et données privées d’applications."],
        ["Reste-t-il d’anciennes copies des informations ?", "Non. Le fichier est entièrement réécrit : les versions précédentes n’y restent pas."]],
    },
    "repair-pdf": {
      title: "Réparer un PDF en ligne – fichiers endommagés",
      desc: "Réparez un PDF qui ne s’ouvre pas, affiche des pages blanches ou des erreurs : la structure est reconstruite et une copie propre enregistrée. Gratuit, sans envoi.",
      steps: ["Choisissez le PDF endommagé.", "Cliquez sur « Réparer le PDF ».", "Téléchargez le fichier réparé."],
      faq: [["Tous les PDF peuvent-ils être réparés ?", "Pas toujours. Une structure cassée peut généralement être reconstruite, mais un contenu déjà absent du fichier ne revient pas."], ["Et si la réparation ne suffit pas ?", "Ouvrez l’original dans un autre lecteur PDF, exportez-le à nouveau depuis l’application qui l’a créé, ou retéléchargez-le si le téléchargement a pu être interrompu."]]
    },
    "digital-sign-pdf": {
      title: "Signer un PDF avec un certificat numérique – gratuit, sans envoi",
      desc: "Signez un PDF avec votre propre certificat .p12 / .pfx. Les lecteurs PDF affichent le signataire et signalent toute modification. Tout se passe dans votre navigateur.",
      steps: ["Choisissez votre PDF.", "Choisissez votre fichier de certificat .p12 / .pfx et saisissez le mot de passe.", "Cliquez sur « Signer numériquement » et téléchargez le PDF signé."],
      faq: [["Quelle différence avec « Signer un PDF » ?", "« Signer un PDF » place une image de votre signature. La signature numérique scelle le fichier avec votre certificat : les lecteurs affichent le signataire et alertent en cas de modification."], ["Puis-je utiliser un certificat sur carte à puce ?", "Pas directement : une page web ne peut pas lire les cartes ni les jetons USB. Utilisez un certificat exportable en fichier .p12 / .pfx. Le certificat et le mot de passe ne sont jamais envoyés."], ["Pourquoi mon lecteur PDF indique-t-il que la signature n’est pas approuvée ?", "La signature est valide, mais le lecteur ne connaît pas encore votre certificat. Les certificats auto-signés ou émis par une autorité inconnue apparaissent comme non approuvés tant que le destinataire ne leur fait pas confiance ; ceux d’une autorité reconnue sont acceptés automatiquement."]],
    },
  },
};
