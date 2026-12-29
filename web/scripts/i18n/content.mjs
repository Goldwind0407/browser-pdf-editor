// 各語言的頁面內容（首頁說明、FAQ、隱私權政策、使用條款）。由 scripts/gen-pages.mjs 產生靜態 HTML。
// 法律文字為一般性說明，正式上線前建議請熟悉當地法規的人審閱。

export const LOCALES = [
  { code: "en", dir: "", html: "en", og: "en_US", name: "English" },
  { code: "zh-TW", dir: "zh-tw/", html: "zh-Hant-TW", og: "zh_TW", name: "繁體中文" },
  { code: "zh-CN", dir: "zh-cn/", html: "zh-Hans-CN", og: "zh_CN", name: "简体中文" },
  { code: "ja", dir: "ja/", html: "ja", og: "ja_JP", name: "日本語" },
  { code: "ko", dir: "ko/", html: "ko", og: "ko_KR", name: "한국어" },
  { code: "es", dir: "es/", html: "es", og: "es_ES", name: "Español" },
  { code: "pt-BR", dir: "pt-br/", html: "pt-BR", og: "pt_BR", name: "Português (Brasil)" },
  { code: "de", dir: "de/", html: "de", og: "de_DE", name: "Deutsch" },
  { code: "fr", dir: "fr/", html: "fr", og: "fr_FR", name: "Français" },
];

export const CONTENT = {
  en: {
    metaTitle: "Edit PDF Text Online Free – Same Font When Possible",
    metaDesc: "Free online PDF text editor. Edits use the same font already in the PDF whenever it has the characters, and you’re told which ones differ if not. No upload, no sign-up.",
    ogDesc: "Fix typos, dates and amounts in a PDF using the font already inside it whenever possible. Your file never leaves your computer.",
    stepsTitle: "Edit PDF text in three steps",
    steps: ["<strong>Open your PDF</strong>: drop it on the area above or click “Choose PDF”.", "<strong>Click the text to change</strong>: type right on the page, or use the panel for text, size, color and background.", "<strong>Apply and download</strong>: click “Apply change”, check the result, then “Download PDF”."],
    featuresTitle: "Why use this tool",
    features: ["<strong>No upload</strong>: your PDF is processed only in your browser. Contracts and invoices never touch a server.", "<strong>Keeps the original font whenever possible</strong>: the font embedded in the PDF is reused first, so edits blend in. When that isn’t possible, you’re told exactly which characters differ.", "<strong>Old text is really removed</strong>: it’s deleted from the file, not hidden under a white box.", "<strong>Matches the background</strong>: no white patches on colored tables.", "<strong>Free, no usage limits</strong>: no sign-up, no paywall, no hourly limit, no page limit, files up to 200 MB."],
    faqTitle: "Frequently asked questions",
    faq: [
      ["Is my PDF uploaded?", "No. From opening to downloading, your PDF stays in your browser. The server only delivers the web page and font files and never receives your document. You can confirm this in the Network tab of your browser’s developer tools."],
      ["Is it really free? Do I have to pay to download?", "Yes, it’s completely free. No payment, no account and no usage limits."],
      ["Will the new text use the same font?", "If the characters you type already exist in the PDF, the original font is reused and the result is identical. PDFs usually embed only the characters they use, so for new characters the tool tries, in order: the same font on other pages of the PDF; the same open-source font provided by this site (Noto, Roboto, Open Sans, Lato, Inter and more); the same font installed on your computer (Chrome and Edge, with your permission); a font file you choose (any browser). If none is available, it uses the free font closest to the original's style (sans, Ming/serif, Kai or rounded) and weight, fine-tunes the size, and shows which characters differ. Fonts are used only in your browser."],
      ["Is the old text really deleted?", "Yes. It’s removed from the PDF’s content, not just covered with a white box. Searching for it in another PDF reader finds nothing."],
      ["What happens if the new text is longer?", "In a paragraph, the lines re-wrap to the same width, and the content below moves down if there isn’t enough empty space. You see how far before applying. A single line wraps when you type right on the page; in the panel, if it’s too long, click “Shrink to N pt to fit”. If you don’t want this, turn off “Reflow paragraphs” or “Push the content below down”."],
      ["Can I edit scanned or password-protected PDFs?", "Yes for scans: the editor first recognizes the text on the page (in your browser), then you click a line to change it. The old letters are erased and the new text is written in a similar font, matched to the original size, position and color. A scan has no font to reuse, so it won’t be the exact original typeface. If a PDF needs a password to open, remove it first with the “Unlock PDF” tool (you need to know the password)."],
      ["I made a mistake. How do I undo it?", "Click ↶ in the toolbar or press Ctrl+Z. You can undo every change, one step at a time. Your original file is never changed."],
    ],
    noticeTitle: "Acceptable use",
    notice: "Only edit documents you have the right to edit. Don’t use this tool to alter certificates, contracts or official documents, or to create false documents. See the <a href=\"{terms}\">Terms of Use</a>.",
    privacy: "Privacy Policy", terms: "Terms of Use", source: "Source code (AGPL-3.0)", feedback: "Feedback",
    credits: "PDF engine: MuPDF (AGPL-3.0). OCR: Tesseract, PaddleOCR, OpenCC (Apache-2.0), ONNX Runtime (MIT). Fonts: Noto and other open-source fonts (SIL OFL 1.1). TW-Kai: National Development Council (CNS11643), Open Government Data License v1.0.",
    langLabel: "Language", back: "← Back to Edit PDF Text", updated: "Last updated: December 8, 2026",
    privacyBody: `<h2>In one sentence</h2><p>Your PDF is processed only in your browser and is never uploaded to us or to any third party.</p><p>When you continue with another tool, or pick a tool after dropping a file on the home page, the file is kept briefly in your browser’s own storage on this device so the next page can open it, and is deleted as soon as it does. It is never sent anywhere.</p><p>If you email us feedback, we receive only what you write (and any file you choose to attach). We use it only to reply and to improve the site, and we don’t share it.</p>
<h2>What we don’t collect</h2><ul><li><strong>Your PDF files and their contents</strong>: opening, editing and downloading all happen on your device. Our server never receives your file.</li><li><strong>Fonts on your computer and font files you choose</strong>: when you use “Use the same font from my computer” or “Choose a font file”, the font is used only in your browser and never uploaded. Reading local fonts requires your permission in the browser prompt.</li><li><strong>Account data</strong>: no sign-up or login is needed.</li></ul>
<h2>What the server provides</h2><p>The server (a static website host) only delivers the web page, the PDF engine and open-source font files. When a font is needed, only that font file is requested from this site; your document is never sent. The hosting provider may keep standard connection logs (such as IP address, browser type and time) for operation and abuse prevention.</p>
<h2>Visitor statistics, cookies and ads</h2><p>We use <strong>Cloudflare Web Analytics</strong> to count visits. It sets no cookies, doesn't track you across sites and doesn't identify you. It records only which page was opened, the referring site, the browser and device type, the country, and page load times. It never sees your PDFs or anything you type. <!--noads-->This site has no ads and no tracking cookies. If that changes, this page will be updated and any required consent options will be provided.<!--/noads--></p>
<h2>Contact</h2><p>For questions about this policy, email us at <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>.</p>`,
    termsBody: `<h2>Permitted use</h2><p>You may use this tool for free to edit PDFs that <strong>you created or have the right to edit</strong>, for example to fix typos, dates or amounts in your own documents.</p>
<h2>Prohibited use</h2><ul><li>Altering or forging certificates, contracts, receipts, invoices, transcripts, or official or government documents.</li><li>Editing other people’s documents to impersonate them, or creating any false document.</li><li>Any use that infringes copyright or breaks the law.</li></ul><p>Altering documents may be a criminal offense. You are solely responsible for how you use this tool.</p>
<h2>Disclaimer</h2><p>This tool is provided “as is”. It may not work with every PDF and results are not guaranteed to be correct. Check the result before downloading and keep your original file for important documents. We are not liable for any loss arising from use of this tool.</p>
<h2>Open-source licenses</h2><ul><li>This website’s code is licensed under the <strong>GNU Affero General Public License v3.0 (AGPL-3.0)</strong>. You can <a href="/source.zip">download the complete source code</a>.</li><li>The MuPDF PDF engine is licensed by Artifex Software under AGPL-3.0.</li><li>The bundled fonts (Noto, Roboto, Open Sans, Lato and others) are licensed under the SIL Open Font License 1.1.</li></ul>`,
  },

  "zh-TW": {
    metaTitle: "PDF 文字修改 – 免費線上改字、盡量沿用原字型、檔案不上傳",
    metaDesc: "直接在瀏覽器修改 PDF 上的文字：PDF 裡有的字就沿用原本內嵌的字型，沒有時會明確告訴你哪些字改用替代字型。檔案不會上傳，免費、不用註冊。",
    ogDesc: "在瀏覽器裡直接改 PDF 上的錯字、日期、金額，盡量沿用原字型，做不到時會告訴你。檔案不離開你的電腦。",
    stepsTitle: "三個步驟修改 PDF 文字",
    steps: ["<strong>開啟 PDF</strong>：把檔案拖進上方區域，或按「選擇 PDF」。", "<strong>點選要改的文字</strong>：直接在頁面上打字，或在側邊欄改內容、字級、顏色與底色。", "<strong>套用並下載</strong>：按「套用修改」，確認無誤後按「下載 PDF」。"],
    featuresTitle: "為什麼用這個工具",
    features: ["<strong>檔案不上傳</strong>：PDF 只在你的瀏覽器裡處理，合約、報價單這類檔案不會經過任何伺服器。", "<strong>盡量沿用原字型</strong>：優先使用 PDF 原本內嵌的字型，改完看不出痕跡；做不到時會明確告訴你哪些字不同。", "<strong>真正刪除舊字</strong>：舊文字從檔案中移除，而不是用白色方塊蓋住。", "<strong>自動配合背景色</strong>：有底色的表格也不會出現白色補丁。", "<strong>免費、不限次數</strong>：免註冊、下載不用付費、不限次數、不限頁數，檔案最大 200 MB。"],
    faqTitle: "常見問題",
    faq: [
      ["我的 PDF 會被上傳嗎？", "不會。PDF 從開啟到下載都只在你的瀏覽器裡處理，網站伺服器只提供網頁程式與字型檔，收不到你的檔案。你可以打開瀏覽器的開發者工具，在「網路」分頁確認沒有任何上傳。"],
      ["真的免費嗎？下載要付錢嗎？", "完全免費，下載不用付費、不用註冊，也沒有次數限制。"],
      ["改完的文字會跟原本的字型一樣嗎？", "新文字用到的字，原本 PDF 裡就有時，會直接沿用原本的字型，完全一致。PDF 通常只內嵌「原文用到的字」，遇到原文沒出現過的字，會依序嘗試：同一份 PDF 其他頁的同一套字型；網站提供的同一套開源字型（思源黑體、思源宋體、Roboto、Open Sans 等）；你電腦上的同名字型（Chrome、Edge，需你同意）；你自己選的字型檔（所有瀏覽器）。都沒有時，依原字型的風格（黑體、明體、楷書、圓體）與粗細改用最接近的免費字型，字級自動微調，並標示哪些字與原字型不同。字型只在你的瀏覽器裡使用，不會上傳。"],
      ["舊的文字真的被刪掉了嗎？", "是。舊文字會從 PDF 內容中真正移除，不是只用白色方塊蓋住，用其他閱讀器搜尋也找不到。"],
      ["新文字比原本長，會怎麼樣？", "一整段文字會照原本的寬度自動重新換行；下方空位不夠時，下面的內容會往下移，套用前就會告訴你移多少。單獨一行直接在頁面上打字時，太長會自動換行；在側邊欄修改時，放不下可以按「縮小到 N pt 放得下」。不想這樣時，可以關掉「整段自動重排」或「下方內容往下推」。"],
      ["掃描檔或有密碼的 PDF 可以改嗎？", "掃描檔可以：編輯器會先辨識頁面上的文字（在你的瀏覽器裡），再點任何一行就能改。原字會擦掉，新字用相近的字型寫上，大小、位置、顏色照原字；掃描檔沒有字型可以沿用，所以不會是原本的那套字型。有開啟密碼的 PDF，請先用「解除密碼」工具解除（需要知道密碼），再來編輯。"],
      ["改錯了怎麼辦？", "按工具列的「↶」或 Ctrl+Z 復原，可以一步一步退回到剛開啟檔案的樣子。原始檔案不會被修改。"],
    ],
    noticeTitle: "使用須知",
    notice: "請只修改你有權修改的文件。不得用於變造證明、契約、官方文件或製作任何不實文件。詳見<a href=\"{terms}\">使用條款</a>。",
    privacy: "隱私權政策", terms: "使用條款", source: "原始碼（AGPL-3.0）", feedback: "意見回饋",
    credits: "PDF 處理引擎：MuPDF（AGPL-3.0）。OCR：Tesseract、PaddleOCR、OpenCC（Apache-2.0）、ONNX Runtime（MIT）。字型：思源黑體、jf open 粉圓等開源字型（SIL OFL 1.1）；全字庫正楷體：國家發展委員會「全字庫」，依政府資料開放授權條款－第1版。",
    langLabel: "語言", back: "← 回到 PDF 文字修改", updated: "最後更新：2026 年 12 月 8 日",
    privacyBody: `<h2>一句話說明</h2><p>你的 PDF 只在你的瀏覽器裡處理，不會上傳到我們或任何第三方的伺服器。</p><p>在工具之間「接著處理」，或在首頁丟檔案後選擇工具時，檔案會暫存在這台裝置的瀏覽器儲存空間，讓下一頁開啟，開啟後立即刪除，不會傳到任何地方。</p><p>你寄來的意見回饋信，我們只會收到你寫的內容（以及你自己選擇附上的檔案），只用來回覆與改善網站，不會提供給他人。</p>
<h2>我們不蒐集的資料</h2><ul><li><strong>PDF 檔案與內容</strong>：開啟、編輯、下載都在你的裝置上完成，伺服器收不到檔案。</li><li><strong>你電腦上的字型與你選的字型檔</strong>：使用「用我電腦上的同名字型」或「選擇字型檔」時，字型只在你的瀏覽器裡使用，不會上傳。讀取本機字型需要你在瀏覽器的提示中同意才會啟用。</li><li><strong>帳號資料</strong>：本網站不需要註冊或登入。</li></ul>
<h2>伺服器提供的內容</h2><p>網站伺服器（靜態網站主機）只提供網頁程式、PDF 引擎與開源字型檔（下載字型時只會向本站請求該字型檔，不會傳送你的文件內容）。主機業者可能依其政策保留一般的連線紀錄（例如 IP 位址、瀏覽器類型、存取時間），用於維運與防止濫用。</p>
<h2>瀏覽統計、Cookie 與廣告</h2><p>本網站使用 <strong>Cloudflare Web Analytics</strong> 統計瀏覽次數。它不使用 Cookie、不跨網站追蹤、也不辨識你的身分，只記錄開啟了哪一頁、從哪個網站連過來、瀏覽器與裝置類型、所在國家，以及頁面載入時間；看不到你的 PDF，也看不到你輸入的任何內容。<!--noads-->本網站沒有廣告，也不使用追蹤 Cookie。若日後有變更，會在這裡更新說明，並依法提供必要的同意選項。<!--/noads--></p>
<h2>聯絡方式</h2><p>對本政策有疑問，請寄信到 <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>。</p>`,
    termsBody: `<h2>允許的用途</h2><p>你可以免費使用本工具，修改<strong>你自己製作、或你有權修改</strong>的 PDF，例如更正自己文件上的錯字、日期、金額。</p>
<h2>禁止的用途</h2><ul><li>變造或偽造證明文件、契約、收據、發票、成績單、官方或公務文件。</li><li>修改他人文件以冒用他人名義，或製作任何不實文件。</li><li>違反著作權或其他法律的用途。</li></ul><p>變造文件可能觸犯偽造文書等刑事責任，相關法律責任由使用者自行承擔。</p>
<h2>免責聲明</h2><p>本工具依「現狀」提供，不保證適用於所有 PDF，也不保證修改結果完全正確。下載前請自行確認內容；重要文件請保留原始檔案。因使用本工具產生的任何損失，本網站不負賠償責任。</p>
<h2>開源授權</h2><ul><li>本網站程式碼以 <strong>GNU Affero General Public License v3.0（AGPL-3.0）</strong> 授權，你可以<a href="/source.zip">下載完整原始碼</a>。</li><li>PDF 處理引擎 MuPDF 由 Artifex Software 以 AGPL-3.0 授權。</li><li>網站提供的字型（思源黑體、Roboto、Open Sans、Lato 等）以 SIL Open Font License 1.1 授權。</li></ul>`,
  },

  "zh-CN": {
    metaTitle: "PDF 文字修改 – 免费在线改字、尽量沿用原字体、文件不上传",
    metaDesc: "直接在浏览器修改 PDF 上的文字：PDF 里有的字就沿用原本内嵌的字体，没有时会明确告诉你哪些字改用替代字体。文件不会上传，免费、无需注册。",
    ogDesc: "在浏览器里直接修改 PDF 上的错字、日期、金额，尽量沿用原字体，做不到时会告诉你。文件不离开你的电脑。",
    stepsTitle: "三步修改 PDF 文字",
    steps: ["<strong>打开 PDF</strong>：把文件拖到上方区域，或点击“选择 PDF”。", "<strong>点击要修改的文字</strong>：直接在页面上输入，或在侧边栏修改内容、字号、颜色和底色。", "<strong>应用并下载</strong>：点击“应用修改”，确认无误后点击“下载 PDF”。"],
    featuresTitle: "为什么用这个工具",
    features: ["<strong>文件不上传</strong>：PDF 只在你的浏览器里处理，合同、报价单这类文件不会经过任何服务器。", "<strong>尽量沿用原字体</strong>：优先使用 PDF 原本内嵌的字体，改完看不出痕迹；做不到时会明确告诉你哪些字不同。", "<strong>真正删除旧字</strong>：旧文字会从文件中移除，而不是用白色方块盖住。", "<strong>自动匹配背景色</strong>：有底色的表格也不会出现白色补丁。", "<strong>免费、不限次数</strong>：免注册、下载不收费、不限次数、不限页数，文件最大 200 MB。"],
    faqTitle: "常见问题",
    faq: [
      ["我的 PDF 会被上传吗？", "不会。PDF 从打开到下载都只在你的浏览器里处理，服务器只提供网页程序和字体文件，收不到你的文件。你可以在浏览器开发者工具的“网络”面板确认没有任何上传。"],
      ["真的免费吗？下载要付费吗？", "完全免费，下载不收费、无需注册，也没有次数限制。"],
      ["改完的文字会和原来的字体一样吗？", "新文字用到的字如果原 PDF 里已有，会直接沿用原字体，完全一致。PDF 通常只内嵌原文用到的字，遇到新字时会依次尝试：同一个 PDF 其他页的同一款字体；本站提供的同一款开源字体（思源黑体、Roboto、Open Sans 等）；你电脑上的同名字体（Chrome、Edge，需你同意）；你自己选择的字体文件（所有浏览器）。都没有时，按原字体的风格（黑体、宋体、楷书、圆体）与粗细改用最接近的免费字体，字号自动微调，并标出哪些字与原字体不同。字体只在你的浏览器里使用，不会上传。"],
      ["旧的文字真的被删除了吗？", "是的。旧文字会从 PDF 内容中真正移除，不只是用白色方块盖住，用其他阅读器搜索也找不到。"],
      ["新文字比原来长，会怎么样？", "一整段文字会按原来的宽度自动重新换行；下方空位不够时，下面的内容会往下移，应用前就会告诉你移多少。单独一行直接在页面上输入时，太长会自动换行；在侧边栏修改时，放不下可以点“缩小到 N pt 放得下”。不想这样时，可以关掉“整段自动重排”或“下方内容往下推”。"],
      ["扫描件或有密码的 PDF 可以修改吗？", "扫描件可以：编辑器会先识别页面上的文字（在你的浏览器里），再点任意一行就能改。原字会擦掉，新字用相近的字体写上，大小、位置、颜色照原字；扫描件没有字体可以沿用，所以不会是原来的那套字体。需要密码才能打开的 PDF，请先用“解除密码”工具解除（需要知道密码），再来编辑。"],
      ["改错了怎么办？", "点击工具栏的“↶”或按 Ctrl+Z 撤销，可以一步一步退回到刚打开文件时的样子。原始文件不会被修改。"],
    ],
    noticeTitle: "使用须知",
    notice: "请只修改你有权修改的文件。不得用于篡改证明、合同、官方文件或制作任何虚假文件。详见<a href=\"{terms}\">使用条款</a>。",
    privacy: "隐私政策", terms: "使用条款", source: "源代码（AGPL-3.0）", feedback: "意见反馈",
    credits: "PDF 处理引擎：MuPDF（AGPL-3.0）。OCR：Tesseract、PaddleOCR、OpenCC（Apache-2.0）、ONNX Runtime（MIT）。字体：思源黑体、jf open 粉圆等开源字体（SIL OFL 1.1）；全字库正楷体：台湾国家发展委员会“全字库”，依政府数据开放授权条款第1版。",
    langLabel: "语言", back: "← 返回 PDF 文字修改", updated: "最后更新：2026 年 12 月 8 日",
    privacyBody: `<h2>一句话说明</h2><p>你的 PDF 只在你的浏览器里处理，不会上传到我们或任何第三方的服务器。</p><p>在工具之间“接着处理”，或在首页拖入文件后选择工具时，文件会暂存在这台设备的浏览器存储空间，让下一页打开，打开后立即删除，不会传到任何地方。</p><p>你发来的意见反馈邮件，我们只会收到你写的内容（以及你自己选择附上的文件），只用于回复和改进网站，不会提供给他人。</p>
<h2>我们不收集的数据</h2><ul><li><strong>PDF 文件及内容</strong>：打开、编辑、下载都在你的设备上完成，服务器收不到文件。</li><li><strong>你电脑上的字体和你选择的字体文件</strong>：使用“使用我电脑上的同名字体”或“选择字体文件”时，字体只在你的浏览器里使用，不会上传。读取本地字体需要你在浏览器提示中同意。</li><li><strong>账号数据</strong>：本网站无需注册或登录。</li></ul>
<h2>服务器提供的内容</h2><p>服务器（静态网站托管）只提供网页程序、PDF 引擎和开源字体文件。需要字体时只会向本站请求该字体文件，不会发送你的文件内容。托管服务商可能按其政策保留一般连接日志（如 IP 地址、浏览器类型、访问时间），用于运维和防止滥用。</p>
<h2>访问统计、Cookie 与广告</h2><p>本网站使用 <strong>Cloudflare Web Analytics</strong> 统计访问次数。它不使用 Cookie、不跨网站追踪、也不识别你的身份，只记录打开了哪一页、从哪个网站链接过来、浏览器与设备类型、所在国家，以及页面加载时间；看不到你的 PDF，也看不到你输入的任何内容。<!--noads-->本网站没有广告，也不使用追踪 Cookie。如有变更，将在此更新说明，并依法提供必要的同意选项。<!--/noads--></p>
<h2>联系方式</h2><p>对本政策有疑问，请发邮件到 <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>。</p>`,
    termsBody: `<h2>允许的用途</h2><p>你可以免费使用本工具，修改<strong>你自己制作或有权修改</strong>的 PDF，例如更正自己文件上的错字、日期、金额。</p>
<h2>禁止的用途</h2><ul><li>篡改或伪造证明、合同、收据、发票、成绩单、官方或公务文件。</li><li>修改他人文件以冒用他人名义，或制作任何虚假文件。</li><li>侵犯著作权或违反法律的用途。</li></ul><p>篡改文件可能构成刑事犯罪，相关法律责任由使用者自行承担。</p>
<h2>免责声明</h2><p>本工具按“现状”提供，不保证适用于所有 PDF，也不保证修改结果完全正确。下载前请自行确认内容；重要文件请保留原始文件。因使用本工具产生的任何损失，本网站不承担赔偿责任。</p>
<h2>开源许可</h2><ul><li>本网站代码以 <strong>GNU Affero General Public License v3.0（AGPL-3.0）</strong> 授权，你可以<a href="/source.zip">下载完整源代码</a>。</li><li>PDF 处理引擎 MuPDF 由 Artifex Software 以 AGPL-3.0 授权。</li><li>本站提供的字体（思源黑体、Roboto、Open Sans、Lato 等）以 SIL Open Font License 1.1 授权。</li></ul>`,
  },

  ja: {
    metaTitle: "PDF テキスト編集 – 無料・元のフォントを最大限維持・アップロード不要",
    metaDesc: "ブラウザ上で PDF の文字を直接編集。PDF に含まれる文字は埋め込みフォントのまま使い、ない文字は代替フォントになることをはっきり表示します。ファイルは送信されず、無料・登録不要。",
    ogDesc: "PDF の誤字・日付・金額を、できる限り元のフォントのまま修正。できない場合は表示します。ファイルはパソコンの外に出ません。",
    stepsTitle: "3 ステップで PDF の文字を編集",
    steps: ["<strong>PDF を開く</strong>：上のエリアにドロップするか「PDF を選択」をクリック。", "<strong>変更したい文字をクリック</strong>：ページ上でそのまま入力するか、パネルで文字・サイズ・色・背景色を変更します。", "<strong>適用してダウンロード</strong>：「変更を適用」を押し、確認してから「PDF をダウンロード」。"],
    featuresTitle: "このツールの特長",
    features: ["<strong>アップロード不要</strong>：PDF はブラウザ内だけで処理されます。契約書や見積書がサーバーを通ることはありません。", "<strong>できる限り元のフォントのまま</strong>：PDF に埋め込まれたフォントを優先して使うため、編集の跡が目立ちません。できない場合は、どの文字が異なるかを明示します。", "<strong>古い文字を本当に削除</strong>：白い四角で隠すのではなく、ファイルから削除します。", "<strong>背景色に自動で合わせる</strong>：色付きの表でも白い跡が残りません。", "<strong>無料・制限なし</strong>：登録不要、ダウンロード無料、回数制限なし、ページ数制限なし、最大 200 MB。"],
    faqTitle: "よくある質問",
    faq: [
      ["PDF はアップロードされますか？", "されません。開いてからダウンロードするまで、PDF はブラウザ内だけで処理されます。サーバーはウェブページとフォントファイルを配信するだけで、文書を受け取ることはありません。ブラウザの開発者ツールの「ネットワーク」タブで確認できます。"],
      ["本当に無料ですか？ダウンロードは有料ですか？", "完全に無料です。支払い、アカウント登録、回数制限はありません。"],
      ["新しい文字は元と同じフォントになりますか？", "入力した文字が PDF 内にすでにあれば、元のフォントをそのまま使うため完全に一致します。PDF には通常、使われている文字だけが埋め込まれているため、新しい文字は次の順に探します：同じ PDF の他のページにある同じフォント／当サイトが提供する同じオープンソースフォント（Noto、Roboto、Open Sans など）／パソコンにインストールされた同名フォント（Chrome・Edge、許可が必要）／自分で選んだフォントファイル（全ブラウザ）。どれもない場合は、元のフォントのスタイル（ゴシック・明朝・楷書・丸ゴシック）と太さに最も近い無料フォントを使い、サイズも微調整して、異なる文字を表示します。フォントはブラウザ内でのみ使用され、アップロードされません。"],
      ["古い文字は本当に削除されますか？", "はい。白い四角で覆うのではなく PDF の内容から削除されるため、他の PDF ビューアーで検索しても見つかりません。"],
      ["新しい文字が元より長いとどうなりますか？", "段落は元の幅で自動的に折り返し直されます。下に十分な空きがなければ下の内容が下へ移動し、どれだけ動くかは適用前に表示されます。1 行だけの文字は、ページ上で入力すると長くなったところで折り返されます。パネルで編集して収まらないときは「N pt に縮小して収める」を押してください。不要な場合は「段落を自動で再配置」や「下の内容を押し下げる」をオフにしてください。"],
      ["スキャンした PDF やパスワード付き PDF は編集できますか？", "スキャンした PDF は編集できます。エディターがページの文字を（ブラウザ内で）認識し、行をクリックすると書き換えられます。元の文字は消され、大きさ・位置・色を合わせた近いフォントで書き直します。スキャンには使えるフォントがないため、元の書体そのものにはなりません。開くのにパスワードが必要な PDF は、先に「パスワード解除」ツールで解除してから（パスワードを知っている必要があります）編集してください。"],
      ["間違えたときは？", "ツールバーの ↶ か Ctrl+Z で、ファイルを開いたときの状態まで 1 つずつ元に戻せます。元のファイルは変更されません。"],
    ],
    noticeTitle: "ご利用にあたって",
    notice: "編集する権利のある文書だけを編集してください。証明書、契約書、公的文書の改ざんや虚偽文書の作成には使用できません。詳しくは<a href=\"{terms}\">利用規約</a>をご覧ください。",
    privacy: "プライバシーポリシー", terms: "利用規約", source: "ソースコード（AGPL-3.0）", feedback: "ご意見・お問い合わせ",
    credits: "PDF エンジン：MuPDF（AGPL-3.0）。OCR：Tesseract、PaddleOCR、OpenCC（Apache-2.0）、ONNX Runtime（MIT）。フォント：Noto ほかオープンソースフォント（SIL OFL 1.1）。TW-Kai：台湾 国家発展委員会「全字庫」（CNS 11643 の漢字フォント）、政府オープンデータライセンス第1版。",
    langLabel: "言語", back: "← PDF テキスト編集に戻る", updated: "最終更新：2026 年 12 月 8 日",
    privacyBody: `<h2>ひとことで言うと</h2><p>PDF はブラウザ内だけで処理され、当サイトや第三者のサーバーにアップロードされることはありません。</p><p>「続けて使う」で別のツールに進むときや、トップページでファイルをドロップしてツールを選んだときは、次のページが開けるようにファイルをこの端末のブラウザ内ストレージに一時保存し、開いた時点ですぐに削除します。どこにも送信されません。</p><p>ご意見をメールでお送りいただいた場合、当方が受け取るのは書かれた内容（とご自身で添付したファイル）だけです。返信とサイトの改善にのみ使い、第三者に提供しません。</p>
<h2>収集しない情報</h2><ul><li><strong>PDF ファイルとその内容</strong>：開く・編集・ダウンロードはすべてお使いの端末上で行われ、サーバーはファイルを受け取りません。</li><li><strong>パソコンのフォントと選択したフォントファイル</strong>：「パソコンの同名フォントを使う」「フォントファイルを選択」を使った場合も、フォントはブラウザ内でのみ使用され、アップロードされません。ローカルフォントの読み込みには、ブラウザの確認画面での許可が必要です。</li><li><strong>アカウント情報</strong>：登録やログインは不要です。</li></ul>
<h2>サーバーが提供するもの</h2><p>サーバー（静的サイトのホスティング）は、ウェブページ、PDF エンジン、オープンソースフォントのファイルを配信するだけです。フォントが必要な場合も当サイトにそのフォントファイルを要求するだけで、文書の内容は送信されません。ホスティング事業者は運用や不正防止のため、一般的な接続ログ（IP アドレス、ブラウザの種類、アクセス日時など）を保存する場合があります。</p>
<h2>アクセス統計、Cookie と広告</h2><p>当サイトは訪問数の集計に <strong>Cloudflare Web Analytics</strong> を使用しています。Cookie を使わず、サイトをまたいだ追跡や個人の特定も行いません。記録するのは、開いたページ、参照元のサイト、ブラウザと端末の種類、国、ページの読み込み時間だけです。PDF や入力した内容が送られることはありません。<!--noads-->当サイトに広告はなく、トラッキング Cookie も使用していません。変更する場合はこのページを更新し、必要な同意の手段を提供します。<!--/noads--></p>
<h2>お問い合わせ</h2><p>本ポリシーに関するご質問は <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a> までメールでお問い合わせください。</p>`,
    termsBody: `<h2>許可される利用</h2><p><strong>ご自身が作成した、または編集する権利のある</strong> PDF を無料で編集できます（自分の文書の誤字・日付・金額の修正など）。</p>
<h2>禁止される利用</h2><ul><li>証明書、契約書、領収書、請求書、成績証明書、公的文書の改ざん・偽造。</li><li>他人の文書を編集してなりすますこと、または虚偽の文書を作成すること。</li><li>著作権を侵害する、または法律に違反する利用。</li></ul><p>文書の改ざんは犯罪となる場合があります。利用に関する責任はすべて利用者が負います。</p>
<h2>免責事項</h2><p>本ツールは「現状のまま」提供され、すべての PDF で動作すること、結果が正しいことは保証されません。ダウンロード前に内容を確認し、重要な文書は元のファイルを保管してください。本ツールの利用によって生じた損害について、当サイトは責任を負いません。</p>
<h2>オープンソースライセンス</h2><ul><li>本サイトのコードは <strong>GNU Affero General Public License v3.0（AGPL-3.0）</strong> でライセンスされています。<a href="/source.zip">ソースコード一式をダウンロード</a>できます。</li><li>PDF エンジン MuPDF は Artifex Software により AGPL-3.0 でライセンスされています。</li><li>当サイトのフォント（Noto、Roboto、Open Sans、Lato など）は SIL Open Font License 1.1 でライセンスされています。</li></ul>`,
  },

  ko: {
    metaTitle: "PDF 텍스트 편집 – 무료, 원래 글꼴 최대한 유지, 업로드 없음",
    metaDesc: "브라우저에서 PDF 텍스트를 바로 수정합니다. PDF에 있는 글자는 포함된 원래 글꼴을 그대로 쓰고, 없는 글자는 대체 글꼴을 쓴다고 분명히 알려 줍니다. 업로드 없음, 무료, 가입 불필요.",
    ogDesc: "PDF의 오타, 날짜, 금액을 가능한 한 원래 글꼴로 수정하고, 안 되면 알려 줍니다. 파일은 내 컴퓨터를 벗어나지 않습니다.",
    stepsTitle: "3단계로 PDF 텍스트 편집",
    steps: ["<strong>PDF 열기</strong>: 위 영역에 파일을 끌어다 놓거나 ‘PDF 선택’을 클릭합니다.", "<strong>바꿀 텍스트 클릭</strong>: 페이지에서 바로 입력하거나, 패널에서 내용, 크기, 색상, 배경색을 바꿉니다.", "<strong>적용 후 다운로드</strong>: ‘변경 적용’을 누르고 확인한 뒤 ‘PDF 다운로드’를 누릅니다."],
    featuresTitle: "이 도구를 쓰는 이유",
    features: ["<strong>업로드 없음</strong>: PDF는 브라우저 안에서만 처리됩니다. 계약서나 견적서가 서버를 거치지 않습니다.", "<strong>원래 글꼴 최대한 유지</strong>: PDF에 포함된 글꼴을 우선 사용해 수정 흔적이 남지 않습니다. 불가능한 경우 어떤 글자가 다른지 정확히 알려 줍니다.", "<strong>이전 텍스트 완전 삭제</strong>: 흰 상자로 가리는 것이 아니라 파일에서 삭제합니다.", "<strong>배경색 자동 맞춤</strong>: 색이 있는 표에도 흰 자국이 생기지 않습니다.", "<strong>무료, 횟수 제한 없음</strong>: 가입 불필요, 다운로드 무료, 횟수 제한·페이지 수 제한 없음, 최대 200MB."],
    faqTitle: "자주 묻는 질문",
    faq: [
      ["PDF가 업로드되나요?", "아니요. 열기부터 다운로드까지 PDF는 브라우저 안에서만 처리됩니다. 서버는 웹페이지와 글꼴 파일만 제공하며 문서를 받지 않습니다. 브라우저 개발자 도구의 ‘네트워크’ 탭에서 확인할 수 있습니다."],
      ["정말 무료인가요? 다운로드에 비용이 드나요?", "완전히 무료입니다. 결제, 계정, 횟수 제한이 없습니다."],
      ["새 텍스트가 원래 글꼴과 같나요?", "입력한 글자가 PDF에 이미 있으면 원래 글꼴을 그대로 사용하므로 완전히 같습니다. PDF에는 보통 사용된 글자만 포함되어 있어 새 글자는 다음 순서로 찾습니다: 같은 PDF의 다른 페이지에 있는 같은 글꼴, 이 사이트가 제공하는 같은 오픈 소스 글꼴(Noto, Roboto, Open Sans 등), 컴퓨터에 설치된 같은 이름의 글꼴(Chrome·Edge, 허용 필요), 직접 선택한 글꼴 파일(모든 브라우저). 모두 없으면 원래 글꼴의 스타일(고딕·명조·해서·둥근 글꼴)과 굵기에 가장 가까운 무료 글꼴을 쓰고 크기도 맞춘 뒤, 어떤 글자가 다른지 표시합니다. 글꼴은 브라우저 안에서만 사용되며 업로드되지 않습니다."],
      ["이전 텍스트가 정말 삭제되나요?", "네. 흰 상자로 덮는 것이 아니라 PDF 내용에서 삭제되므로 다른 PDF 뷰어에서 검색해도 나오지 않습니다."],
      ["새 텍스트가 원래보다 길면 어떻게 되나요?", "문단은 원래 너비에 맞춰 자동으로 다시 줄바꿈됩니다. 아래 빈 공간이 부족하면 아래 내용이 내려가며, 얼마나 움직이는지 적용 전에 알려 줍니다. 한 줄짜리 텍스트는 페이지에서 바로 입력하면 길어질 때 줄이 바뀌고, 패널에서 수정할 때 들어가지 않으면 ‘Npt로 줄여서 맞추기’를 누르면 됩니다. 원하지 않으면 ‘문단 자동 재배치’나 ‘아래 내용을 밀어 내리기’를 끄세요."],
      ["스캔한 PDF나 암호가 있는 PDF도 편집할 수 있나요?", "스캔한 PDF도 편집할 수 있습니다. 편집기가 먼저 페이지의 텍스트를 (브라우저 안에서) 인식하고, 줄을 클릭하면 고칠 수 있습니다. 원래 글자는 지우고 크기·위치·색을 맞춘 비슷한 글꼴로 새로 씁니다. 스캔본에는 다시 쓸 글꼴이 없어서 원래 글꼴과 똑같지는 않습니다. 열 때 암호가 필요한 PDF는 먼저 ‘암호 해제’ 도구로 해제한 뒤(암호를 알아야 합니다) 편집하세요."],
      ["실수했을 때는요?", "도구 모음의 ↶ 또는 Ctrl+Z로 파일을 처음 연 상태까지 한 단계씩 되돌릴 수 있습니다. 원본 파일은 바뀌지 않습니다."],
    ],
    noticeTitle: "이용 안내",
    notice: "편집할 권한이 있는 문서만 편집하세요. 증명서, 계약서, 공문서를 변조하거나 허위 문서를 만드는 데 사용할 수 없습니다. 자세한 내용은 <a href=\"{terms}\">이용약관</a>을 참고하세요.",
    privacy: "개인정보처리방침", terms: "이용약관", source: "소스 코드(AGPL-3.0)", feedback: "의견 보내기",
    credits: "PDF 엔진: MuPDF(AGPL-3.0). OCR: Tesseract, PaddleOCR, OpenCC(Apache-2.0), ONNX Runtime(MIT). 글꼴: Noto 등 오픈 소스 글꼴(SIL OFL 1.1). TW-Kai: 대만 국가발전위원회(CNS11643), 정부 공개 데이터 라이선스 제1판.",
    langLabel: "언어", back: "← PDF 텍스트 편집으로 돌아가기", updated: "최종 업데이트: 2026년 12월 8일",
    privacyBody: `<h2>한 줄 요약</h2><p>PDF는 브라우저 안에서만 처리되며 당사나 제3자의 서버로 업로드되지 않습니다.</p><p>‘이어서 사용’으로 다른 도구로 넘어가거나 홈에서 파일을 놓고 도구를 고르면, 다음 페이지가 열 수 있도록 파일을 이 기기의 브라우저 저장소에 잠시 보관하고 열리는 즉시 삭제합니다. 어디로도 전송되지 않습니다.</p><p>의견을 이메일로 보내 주시면 작성하신 내용(과 직접 첨부한 파일)만 받습니다. 답장과 사이트 개선에만 사용하며 다른 사람에게 제공하지 않습니다.</p>
<h2>수집하지 않는 정보</h2><ul><li><strong>PDF 파일과 내용</strong>: 열기, 편집, 다운로드가 모두 사용자의 기기에서 이루어지며 서버는 파일을 받지 않습니다.</li><li><strong>컴퓨터의 글꼴과 선택한 글꼴 파일</strong>: ‘내 컴퓨터의 같은 글꼴 사용’이나 ‘글꼴 파일 선택’을 사용해도 글꼴은 브라우저 안에서만 사용되며 업로드되지 않습니다. 로컬 글꼴을 읽으려면 브라우저 안내에서 허용해야 합니다.</li><li><strong>계정 정보</strong>: 가입이나 로그인이 필요 없습니다.</li></ul>
<h2>서버가 제공하는 것</h2><p>서버(정적 웹사이트 호스팅)는 웹페이지, PDF 엔진, 오픈 소스 글꼴 파일만 제공합니다. 글꼴이 필요할 때도 이 사이트에 해당 글꼴 파일만 요청하며 문서 내용은 전송되지 않습니다. 호스팅 업체는 운영과 악용 방지를 위해 일반적인 접속 기록(IP 주소, 브라우저 종류, 접속 시간 등)을 보관할 수 있습니다.</p>
<h2>방문 통계, 쿠키와 광고</h2><p>이 사이트는 방문 수를 집계하기 위해 <strong>Cloudflare Web Analytics</strong>를 사용합니다. 쿠키를 쓰지 않고, 사이트 간 추적이나 개인 식별도 하지 않습니다. 기록하는 것은 연 페이지, 유입된 사이트, 브라우저와 기기 종류, 국가, 페이지 로딩 시간뿐입니다. PDF나 입력한 내용은 전송되지 않습니다. <!--noads-->이 사이트에는 광고가 없고 추적 쿠키도 사용하지 않습니다. 변경될 경우 이 페이지를 업데이트하고 필요한 동의 절차를 제공합니다.<!--/noads--></p>
<h2>문의</h2><p>이 방침에 관한 문의는 <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>으로 이메일을 보내 주세요.</p>`,
    termsBody: `<h2>허용되는 이용</h2><p><strong>직접 만들었거나 편집할 권한이 있는</strong> PDF를 무료로 편집할 수 있습니다(본인 문서의 오타, 날짜, 금액 수정 등).</p>
<h2>금지되는 이용</h2><ul><li>증명서, 계약서, 영수증, 청구서, 성적증명서, 공문서의 변조 또는 위조.</li><li>다른 사람의 문서를 편집해 그 사람을 사칭하거나 허위 문서를 만드는 행위.</li><li>저작권을 침해하거나 법을 위반하는 이용.</li></ul><p>문서 변조는 범죄가 될 수 있으며, 이용에 따른 법적 책임은 전적으로 이용자에게 있습니다.</p>
<h2>면책</h2><p>이 도구는 ‘있는 그대로’ 제공되며 모든 PDF에서 작동하거나 결과가 정확하다고 보장하지 않습니다. 다운로드 전에 내용을 확인하고 중요한 문서는 원본을 보관하세요. 이 도구 사용으로 인한 손실에 대해 당사는 책임지지 않습니다.</p>
<h2>오픈 소스 라이선스</h2><ul><li>이 웹사이트의 코드는 <strong>GNU Affero General Public License v3.0(AGPL-3.0)</strong>으로 배포됩니다. <a href="/source.zip">전체 소스 코드를 다운로드</a>할 수 있습니다.</li><li>PDF 엔진 MuPDF는 Artifex Software가 AGPL-3.0으로 배포합니다.</li><li>이 사이트가 제공하는 글꼴(Noto, Roboto, Open Sans, Lato 등)은 SIL Open Font License 1.1로 배포됩니다.</li></ul>`,
  },

  es: {
    metaTitle: "Editar texto de PDF gratis – conserva la fuente original si es posible",
    metaDesc: "Cambia el texto de un PDF en tu navegador. Si el PDF contiene los caracteres, se reutiliza su fuente incrustada; si no, te avisa qué caracteres usan otra fuente. Tu archivo nunca sale de tu dispositivo.",
    ogDesc: "Corrige erratas, fechas e importes de un PDF con su propia fuente siempre que sea posible. Tu archivo nunca sale de tu equipo.",
    stepsTitle: "Edita el texto de un PDF en tres pasos",
    steps: ["<strong>Abre tu PDF</strong>: arrástralo al área de arriba o haz clic en «Elegir PDF».", "<strong>Haz clic en el texto que quieres cambiar</strong>: escribe directamente en la página o usa el panel para cambiar el texto, el tamaño, el color y el fondo.", "<strong>Aplica y descarga</strong>: pulsa «Aplicar cambio», revisa el resultado y luego «Descargar PDF»."],
    featuresTitle: "Por qué usar esta herramienta",
    features: ["<strong>Sin subir archivos</strong>: tu PDF se procesa solo en tu navegador. Contratos y facturas nunca pasan por un servidor.", "<strong>Conserva la fuente original siempre que es posible</strong>: se reutiliza primero la fuente incrustada en el PDF, así que los cambios no se notan. Si no es posible, te indica exactamente qué caracteres son distintos.", "<strong>El texto antiguo se elimina de verdad</strong>: se borra del archivo, no se tapa con un recuadro blanco.", "<strong>Se adapta al fondo</strong>: sin parches blancos en tablas de color.", "<strong>Gratis y sin límite de uso</strong>: sin registro ni pagos, sin límite por hora ni de páginas, archivos de hasta 200 MB."],
    faqTitle: "Preguntas frecuentes",
    faq: [
      ["¿Se sube mi PDF?", "No. Desde que lo abres hasta que lo descargas, tu PDF se queda en tu navegador. El servidor solo entrega la página web y los archivos de fuentes y nunca recibe tu documento. Puedes comprobarlo en la pestaña Red de las herramientas para desarrolladores."],
      ["¿De verdad es gratis? ¿Hay que pagar para descargar?", "Sí, es totalmente gratis. Sin pagos, sin cuenta y sin límites."],
      ["¿El texto nuevo tendrá la misma fuente?", "Si los caracteres que escribes ya existen en el PDF, se reutiliza la fuente original y el resultado es idéntico. Los PDF suelen incrustar solo los caracteres que usan, así que para caracteres nuevos la herramienta prueba, en orden: la misma fuente en otras páginas del PDF; la misma fuente libre que ofrece este sitio (Noto, Roboto, Open Sans, Lato, Inter y más); la misma fuente instalada en tu equipo (Chrome y Edge, con tu permiso); un archivo de fuente que elijas (cualquier navegador). Si no hay ninguna, se usa la fuente gratuita más parecida al estilo (sans, serif, Kai o redondeada) y grosor de la original, con el tamaño ajustado, y el editor indica qué caracteres son distintos. Las fuentes se usan solo en tu navegador."],
      ["¿Se borra de verdad el texto antiguo?", "Sí. Se elimina del contenido del PDF, no solo se cubre con un recuadro blanco. Si lo buscas en otro lector de PDF, no aparece."],
      ["¿Qué pasa si el texto nuevo es más largo?", "Los párrafos se reajustan al mismo ancho y, si no hay espacio libre suficiente, el contenido de abajo baja; antes de aplicar ves cuánto. Una línea suelta se divide en varias cuando escribes en la página; en el panel, si no cabe, haz clic en «Reducir a N pt para que quepa». Si no lo quieres, desactiva «Reajustar párrafos» o «Desplazar hacia abajo el contenido siguiente»."],
      ["¿Puedo editar PDF escaneados o protegidos con contraseña?", "Los escaneados sí: el editor reconoce primero el texto de la página (en tu navegador) y luego haces clic en una línea para cambiarla. Las letras originales se borran y el texto nuevo se escribe con una fuente parecida, con el mismo tamaño, posición y color. Un escaneo no tiene fuentes que reutilizar, así que no será la tipografía original exacta. Si un PDF pide contraseña para abrirse, quítala primero con la herramienta «Desbloquear PDF» (necesitas saber la contraseña)."],
      ["Me he equivocado. ¿Cómo lo deshago?", "Haz clic en ↶ en la barra de herramientas o pulsa Ctrl+Z. Puedes deshacer todos los cambios, uno a uno. Tu archivo original nunca se modifica."],
    ],
    noticeTitle: "Uso aceptable",
    notice: "Edita solo documentos que tengas derecho a editar. No uses esta herramienta para alterar certificados, contratos o documentos oficiales, ni para crear documentos falsos. Consulta los <a href=\"{terms}\">Términos de uso</a>.",
    privacy: "Política de privacidad", terms: "Términos de uso", source: "Código fuente (AGPL-3.0)", feedback: "Comentarios",
    credits: "Motor PDF: MuPDF (AGPL-3.0). OCR: Tesseract, PaddleOCR, OpenCC (Apache-2.0), ONNX Runtime (MIT). Fuentes: Noto y otras fuentes libres (SIL OFL 1.1). TW-Kai: Consejo Nacional de Desarrollo de Taiwán (CNS11643), Licencia de Datos Abiertos del Gobierno v1.0.",
    langLabel: "Idioma", back: "← Volver a Editar texto de PDF", updated: "Última actualización: 8 de diciembre de 2026",
    privacyBody: `<h2>En una frase</h2><p>Tu PDF se procesa solo en tu navegador y nunca se sube a nuestros servidores ni a los de terceros.</p><p>Al continuar con otra herramienta, o al elegir una herramienta tras soltar un archivo en la página de inicio, el archivo se guarda un momento en el almacenamiento de tu navegador en este dispositivo para que la siguiente página lo abra, y se borra en cuanto lo hace. Nunca se envía a ningún sitio.</p><p>Si nos envías comentarios por correo, solo recibimos lo que escribes (y el archivo que decidas adjuntar). Lo usamos solo para responder y mejorar el sitio, y no lo compartimos.</p>
<h2>Lo que no recopilamos</h2><ul><li><strong>Tus archivos PDF y su contenido</strong>: abrir, editar y descargar ocurre en tu dispositivo. Nuestro servidor nunca recibe tu archivo.</li><li><strong>Las fuentes de tu equipo y los archivos de fuente que elijas</strong>: al usar «Usar la misma fuente de mi equipo» o «Elegir archivo de fuente», la fuente se usa solo en tu navegador y nunca se sube. Leer las fuentes locales requiere tu permiso en el aviso del navegador.</li><li><strong>Datos de cuenta</strong>: no hace falta registrarse ni iniciar sesión.</li></ul>
<h2>Lo que entrega el servidor</h2><p>El servidor (un alojamiento web estático) solo entrega la página, el motor PDF y archivos de fuentes libres. Cuando hace falta una fuente, solo se pide ese archivo a este sitio; tu documento nunca se envía. El proveedor de alojamiento puede conservar registros de conexión habituales (como dirección IP, tipo de navegador y hora) para el funcionamiento y la prevención de abusos.</p>
<h2>Estadísticas de visitas, cookies y publicidad</h2><p>Usamos <strong>Cloudflare Web Analytics</strong> para contar las visitas. No usa cookies, no te sigue entre sitios y no te identifica. Solo registra qué página se abrió, el sitio de procedencia, el tipo de navegador y dispositivo, el país y el tiempo de carga. Nunca ve tus PDF ni nada de lo que escribes. <!--noads-->Este sitio no tiene publicidad ni cookies de seguimiento. Si esto cambia, actualizaremos esta página y ofreceremos las opciones de consentimiento necesarias.<!--/noads--></p>
<h2>Contacto</h2><p>Para preguntas sobre esta política, escríbenos a <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>.</p>`,
    termsBody: `<h2>Uso permitido</h2><p>Puedes usar esta herramienta gratis para editar PDF que <strong>hayas creado tú o tengas derecho a editar</strong>, por ejemplo para corregir erratas, fechas o importes en tus propios documentos.</p>
<h2>Uso prohibido</h2><ul><li>Alterar o falsificar certificados, contratos, recibos, facturas, expedientes académicos o documentos oficiales o públicos.</li><li>Editar documentos de otras personas para suplantarlas o crear cualquier documento falso.</li><li>Cualquier uso que infrinja derechos de autor o la ley.</li></ul><p>Alterar documentos puede constituir un delito. Eres el único responsable del uso que hagas de esta herramienta.</p>
<h2>Exención de responsabilidad</h2><p>Esta herramienta se ofrece «tal cual». Puede no funcionar con todos los PDF y no se garantiza que el resultado sea correcto. Revisa el resultado antes de descargarlo y conserva el archivo original de los documentos importantes. No nos hacemos responsables de ninguna pérdida derivada de su uso.</p>
<h2>Licencias de código abierto</h2><ul><li>El código de este sitio se distribuye bajo la <strong>GNU Affero General Public License v3.0 (AGPL-3.0)</strong>. Puedes <a href="/source.zip">descargar el código fuente completo</a>.</li><li>El motor PDF MuPDF está licenciado por Artifex Software bajo AGPL-3.0.</li><li>Las fuentes incluidas (Noto, Roboto, Open Sans, Lato y otras) se distribuyen bajo la SIL Open Font License 1.1.</li></ul>`,
  },

  "pt-BR": {
    metaTitle: "Editar texto de PDF grátis – mantém a fonte original quando possível",
    metaDesc: "Altere o texto de um PDF no navegador. Se o PDF tiver os caracteres, a fonte incorporada é reutilizada; se não, ele avisa quais caracteres usam outra fonte. O arquivo nunca sai do seu dispositivo.",
    ogDesc: "Corrija erros, datas e valores de um PDF com a própria fonte sempre que possível. O arquivo nunca sai do seu computador.",
    stepsTitle: "Edite o texto de um PDF em três passos",
    steps: ["<strong>Abra seu PDF</strong>: arraste-o para a área acima ou clique em “Escolher PDF”.", "<strong>Clique no texto a alterar</strong>: digite direto na página ou use o painel para mudar o texto, o tamanho, a cor e o fundo.", "<strong>Aplique e baixe</strong>: clique em “Aplicar alteração”, confira o resultado e depois em “Baixar PDF”."],
    featuresTitle: "Por que usar esta ferramenta",
    features: ["<strong>Nada é enviado</strong>: seu PDF é processado só no navegador. Contratos e notas fiscais nunca passam por um servidor.", "<strong>Mantém a fonte original sempre que possível</strong>: a fonte incorporada ao PDF é reutilizada primeiro, então as alterações não aparecem. Quando não for possível, você vê exatamente quais caracteres são diferentes.", "<strong>O texto antigo é realmente removido</strong>: ele é apagado do arquivo, não coberto por uma caixa branca.", "<strong>Combina com o fundo</strong>: sem manchas brancas em tabelas coloridas.", "<strong>Grátis e sem limite de uso</strong>: sem cadastro nem cobrança, sem limite por hora nem de páginas, arquivos de até 200 MB."],
    faqTitle: "Perguntas frequentes",
    faq: [
      ["Meu PDF é enviado para algum servidor?", "Não. Do início ao download, seu PDF fica no navegador. O servidor só entrega a página e os arquivos de fonte e nunca recebe o documento. Você pode confirmar isso na aba Rede das ferramentas de desenvolvedor."],
      ["É mesmo grátis? Preciso pagar para baixar?", "Sim, é totalmente grátis. Sem pagamento, sem conta e sem limite de uso."],
      ["O novo texto terá a mesma fonte?", "Se os caracteres digitados já existem no PDF, a fonte original é reutilizada e o resultado é idêntico. Como os PDFs costumam incorporar só os caracteres usados, para caracteres novos a ferramenta tenta, em ordem: a mesma fonte em outras páginas do PDF; a mesma fonte livre oferecida por este site (Noto, Roboto, Open Sans, Lato, Inter e outras); a mesma fonte instalada no seu computador (Chrome e Edge, com sua permissão); um arquivo de fonte escolhido por você (qualquer navegador). Se nenhuma estiver disponível, é usada a fonte gratuita mais próxima do estilo (sans, serif, Kai ou arredondada) e peso da original, com o tamanho ajustado, e o editor mostra quais caracteres são diferentes. As fontes são usadas só no seu navegador."],
      ["O texto antigo é mesmo apagado?", "Sim. Ele é removido do conteúdo do PDF, não apenas coberto por uma caixa branca. Buscando em outro leitor de PDF, ele não aparece."],
      ["O que acontece se o texto novo for maior?", "Os parágrafos são reajustados na mesma largura e, se não houver espaço livre suficiente, o conteúdo abaixo desce; você vê quanto antes de aplicar. Uma linha isolada é dividida em várias quando você digita na página; no painel, se não couber, clique em “Reduzir para N pt para caber”. Se não quiser isso, desative “Reajustar parágrafos” ou “Empurrar o conteúdo abaixo para baixo”."],
      ["Posso editar PDFs digitalizados ou protegidos por senha?", "Digitalizados, sim: o editor reconhece primeiro o texto da página (no seu navegador) e depois você clica em uma linha para alterá-la. As letras originais são apagadas e o texto novo é escrito com uma fonte parecida, no mesmo tamanho, posição e cor. Uma digitalização não tem fontes para reaproveitar, então não será exatamente a fonte original. Se um PDF pedir senha para abrir, remova-a primeiro com a ferramenta “Desbloquear PDF” (é preciso saber a senha)."],
      ["Errei. Como desfaço?", "Clique em ↶ na barra de ferramentas ou pressione Ctrl+Z. É possível desfazer todas as alterações, uma a uma. O arquivo original nunca é alterado."],
    ],
    noticeTitle: "Uso aceitável",
    notice: "Edite apenas documentos que você tem o direito de editar. Não use esta ferramenta para alterar certificados, contratos ou documentos oficiais, nem para criar documentos falsos. Veja os <a href=\"{terms}\">Termos de uso</a>.",
    privacy: "Política de privacidade", terms: "Termos de uso", source: "Código-fonte (AGPL-3.0)", feedback: "Enviar comentários",
    credits: "Motor de PDF: MuPDF (AGPL-3.0). OCR: Tesseract, PaddleOCR, OpenCC (Apache-2.0), ONNX Runtime (MIT). Fontes: Noto e outras fontes livres (SIL OFL 1.1). TW-Kai: Conselho Nacional de Desenvolvimento de Taiwan (CNS11643), Licença de Dados Abertos do Governo v1.0.",
    langLabel: "Idioma", back: "← Voltar para Editar texto de PDF", updated: "Última atualização: 8 de dezembro de 2026",
    privacyBody: `<h2>Em uma frase</h2><p>Seu PDF é processado só no seu navegador e nunca é enviado para nós nem para terceiros.</p><p>Ao continuar com outra ferramenta, ou ao escolher uma ferramenta depois de soltar um arquivo na página inicial, o arquivo fica um instante no armazenamento do seu navegador neste dispositivo para a próxima página abri-lo, e é apagado assim que ela abre. Ele nunca é enviado a lugar nenhum.</p><p>Se você nos enviar feedback por e-mail, recebemos apenas o que escrever (e o arquivo que decidir anexar). Usamos isso só para responder e melhorar o site, e não compartilhamos.</p>
<h2>O que não coletamos</h2><ul><li><strong>Seus arquivos PDF e o conteúdo deles</strong>: abrir, editar e baixar acontece no seu dispositivo. Nosso servidor nunca recebe o arquivo.</li><li><strong>Fontes do seu computador e arquivos de fonte escolhidos</strong>: ao usar “Usar a mesma fonte do meu computador” ou “Escolher arquivo de fonte”, a fonte é usada só no navegador e nunca é enviada. Ler as fontes locais exige sua permissão no aviso do navegador.</li><li><strong>Dados de conta</strong>: não é preciso cadastro nem login.</li></ul>
<h2>O que o servidor fornece</h2><p>O servidor (hospedagem de site estático) só entrega a página, o motor de PDF e arquivos de fontes livres. Quando uma fonte é necessária, só esse arquivo é pedido a este site; seu documento nunca é enviado. O provedor de hospedagem pode manter registros de conexão comuns (como endereço IP, tipo de navegador e horário) para operação e prevenção de abusos.</p>
<h2>Estatísticas de visitas, cookies e anúncios</h2><p>Usamos o <strong>Cloudflare Web Analytics</strong> para contar visitas. Ele não usa cookies, não rastreia você entre sites e não identifica você. Registra apenas qual página foi aberta, o site de origem, o tipo de navegador e dispositivo, o país e o tempo de carregamento. Nunca vê seus PDFs nem nada do que você digita. <!--noads-->Este site não tem anúncios nem cookies de rastreamento. Se isso mudar, esta página será atualizada e as opções de consentimento necessárias serão oferecidas.<!--/noads--></p>
<h2>Contato</h2><p>Para dúvidas sobre esta política, escreva para <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>.</p>`,
    termsBody: `<h2>Uso permitido</h2><p>Você pode usar esta ferramenta gratuitamente para editar PDFs <strong>criados por você ou que você tem o direito de editar</strong>, por exemplo para corrigir erros, datas ou valores nos seus próprios documentos.</p>
<h2>Uso proibido</h2><ul><li>Alterar ou falsificar certificados, contratos, recibos, notas fiscais, históricos escolares ou documentos oficiais ou públicos.</li><li>Editar documentos de outras pessoas para se passar por elas ou criar qualquer documento falso.</li><li>Qualquer uso que viole direitos autorais ou a lei.</li></ul><p>Alterar documentos pode ser crime. Você é o único responsável pelo uso que faz desta ferramenta.</p>
<h2>Isenção de responsabilidade</h2><p>Esta ferramenta é fornecida “no estado em que se encontra”. Ela pode não funcionar com todos os PDFs e não há garantia de que o resultado esteja correto. Confira o resultado antes de baixar e guarde o arquivo original de documentos importantes. Não nos responsabilizamos por perdas decorrentes do uso.</p>
<h2>Licenças de código aberto</h2><ul><li>O código deste site é licenciado sob a <strong>GNU Affero General Public License v3.0 (AGPL-3.0)</strong>. Você pode <a href="/source.zip">baixar o código-fonte completo</a>.</li><li>O motor de PDF MuPDF é licenciado pela Artifex Software sob a AGPL-3.0.</li><li>As fontes incluídas (Noto, Roboto, Open Sans, Lato e outras) são licenciadas sob a SIL Open Font License 1.1.</li></ul>`,
  },

  de: {
    metaTitle: "PDF-Text bearbeiten – Originalschrift wo möglich, ohne Upload",
    metaDesc: "Text in einer PDF direkt im Browser ändern. Vorhandene Zeichen nutzen die eingebettete Originalschrift; fehlt ein Zeichen, zeigt der Editor an, welche Zeichen eine Ersatzschrift brauchen. Kein Upload.",
    ogDesc: "Tippfehler, Daten und Beträge in einer PDF möglichst in der Originalschrift korrigieren. Die Datei verlässt nie deinen Computer.",
    stepsTitle: "PDF-Text in drei Schritten bearbeiten",
    steps: ["<strong>PDF öffnen</strong>: Datei in den Bereich oben ziehen oder auf „PDF auswählen“ klicken.", "<strong>Zu ändernden Text anklicken</strong>: Direkt auf der Seite tippen oder Text, Größe, Farbe und Hintergrund im Bedienfeld ändern.", "<strong>Übernehmen und herunterladen</strong>: „Änderung übernehmen“ klicken, Ergebnis prüfen, dann „PDF herunterladen“."],
    featuresTitle: "Warum dieses Tool",
    features: ["<strong>Kein Upload</strong>: Die PDF wird nur in deinem Browser verarbeitet. Verträge und Rechnungen gelangen nie auf einen Server.", "<strong>Originalschrift, wo immer möglich</strong>: Zuerst wird die in der PDF eingebettete Schrift genutzt, sodass Änderungen nicht auffallen. Geht das nicht, siehst du genau, welche Zeichen abweichen.", "<strong>Alter Text wird wirklich entfernt</strong>: Er wird aus der Datei gelöscht, nicht mit einem weißen Kasten überdeckt.", "<strong>Passt sich dem Hintergrund an</strong>: Keine weißen Flecken auf farbigen Tabellen.", "<strong>Kostenlos, ohne Nutzungsbeschränkung</strong>: keine Anmeldung, keine Bezahlschranke, kein Stundenlimit, kein Seitenlimit, Dateien bis 200 MB."],
    faqTitle: "Häufige Fragen",
    faq: [
      ["Wird meine PDF hochgeladen?", "Nein. Vom Öffnen bis zum Herunterladen bleibt die PDF in deinem Browser. Der Server liefert nur die Webseite und Schriftdateien und erhält dein Dokument nie. Du kannst das im Netzwerk-Tab der Entwicklertools prüfen."],
      ["Ist es wirklich kostenlos? Kostet der Download etwas?", "Ja, es ist komplett kostenlos – ohne Bezahlung, ohne Konto und ohne Nutzungsbeschränkung."],
      ["Hat der neue Text dieselbe Schrift?", "Wenn die eingegebenen Zeichen schon in der PDF vorkommen, wird die Originalschrift verwendet und das Ergebnis ist identisch. PDFs enthalten meist nur die verwendeten Zeichen. Für neue Zeichen probiert das Tool der Reihe nach: dieselbe Schrift auf anderen Seiten der PDF; dieselbe freie Schrift von dieser Website (Noto, Roboto, Open Sans, Lato, Inter u. a.); dieselbe auf deinem Computer installierte Schrift (Chrome und Edge, mit deiner Erlaubnis); eine von dir gewählte Schriftdatei (jeder Browser). Ist nichts davon verfügbar, wird die kostenlose Schrift verwendet, die Stil (Sans, Serif, Kai oder gerundet) und Stärke des Originals am nächsten kommt, die Größe angepasst, und der Editor zeigt, welche Zeichen abweichen. Schriften werden nur in deinem Browser verwendet."],
      ["Wird der alte Text wirklich gelöscht?", "Ja. Er wird aus dem Inhalt der PDF entfernt und nicht nur mit einem weißen Kasten überdeckt. In einem anderen PDF-Reader findet die Suche ihn nicht."],
      ["Was passiert, wenn der neue Text länger ist?", "Absätze werden in derselben Breite neu umbrochen. Reicht der freie Platz darunter nicht, rückt der folgende Inhalt nach unten; wie weit, siehst du vor dem Übernehmen. Eine einzelne Zeile bricht beim Tippen auf der Seite automatisch um, im Bedienfeld klickst du auf „Auf N pt verkleinern, damit es passt“, wenn sie zu lang ist. Wenn du das nicht möchtest, schalte „Absätze neu umbrechen“ oder „Nachfolgenden Inhalt nach unten schieben“ aus."],
      ["Kann ich gescannte oder passwortgeschützte PDFs bearbeiten?", "Gescannte PDFs ja: Der Editor erkennt zuerst den Text der Seite (in deinem Browser), dann klickst du auf eine Zeile, um sie zu ändern. Die alten Buchstaben werden entfernt und der neue Text in einer ähnlichen Schrift mit gleicher Größe, Position und Farbe geschrieben. Ein Scan hat keine Schrift zum Wiederverwenden, daher ist es nicht exakt die Originalschrift. Braucht eine PDF zum Öffnen ein Passwort, entferne es zuerst mit dem Werkzeug „PDF entsperren“ (du musst das Passwort kennen)."],
      ["Ich habe mich vertan. Wie mache ich es rückgängig?", "In der Werkzeugleiste auf ↶ klicken oder Strg+Z drücken. Alle Änderungen lassen sich Schritt für Schritt rückgängig machen. Die Originaldatei wird nie verändert."],
    ],
    noticeTitle: "Zulässige Nutzung",
    notice: "Bearbeite nur Dokumente, die du bearbeiten darfst. Nutze das Tool nicht, um Bescheinigungen, Verträge oder amtliche Dokumente zu verändern oder falsche Dokumente zu erstellen. Siehe <a href=\"{terms}\">Nutzungsbedingungen</a>.",
    privacy: "Datenschutzerklärung", terms: "Nutzungsbedingungen", source: "Quellcode (AGPL-3.0)", feedback: "Feedback",
    credits: "PDF-Engine: MuPDF (AGPL-3.0). OCR: Tesseract, PaddleOCR, OpenCC (Apache-2.0), ONNX Runtime (MIT). Schriften: Noto und andere freie Schriften (SIL OFL 1.1). TW-Kai: National Development Council Taiwan (CNS11643), Open Government Data License v1.0.",
    langLabel: "Sprache", back: "← Zurück zu PDF-Text bearbeiten", updated: "Zuletzt aktualisiert: 8. Dezember 2026",
    privacyBody: `<h2>In einem Satz</h2><p>Deine PDF wird nur in deinem Browser verarbeitet und nie an uns oder Dritte hochgeladen.</p><p>Wenn du mit einem anderen Werkzeug weitermachst oder nach dem Ablegen einer Datei auf der Startseite ein Werkzeug wählst, wird die Datei kurz im Browser-Speicher dieses Geräts abgelegt, damit die nächste Seite sie öffnen kann, und sofort danach gelöscht. Sie wird nirgendwohin gesendet.</p><p>Wenn du uns Feedback per E-Mail sendest, erhalten wir nur, was du schreibst (und eine Datei, die du selbst anhängst). Wir nutzen es nur zum Antworten und zur Verbesserung der Website und geben es nicht weiter.</p>
<h2>Was wir nicht erheben</h2><ul><li><strong>Deine PDF-Dateien und deren Inhalt</strong>: Öffnen, Bearbeiten und Herunterladen geschieht auf deinem Gerät. Unser Server erhält die Datei nie.</li><li><strong>Schriften auf deinem Computer und gewählte Schriftdateien</strong>: Bei „Gleiche Schrift von meinem Computer verwenden“ oder „Schriftdatei wählen“ wird die Schrift nur im Browser verwendet und nie hochgeladen. Das Lesen lokaler Schriften erfordert deine Zustimmung im Browserdialog.</li><li><strong>Kontodaten</strong>: Keine Registrierung oder Anmeldung nötig.</li></ul>
<h2>Was der Server bereitstellt</h2><p>Der Server (statisches Webhosting) liefert nur die Webseite, die PDF-Engine und freie Schriftdateien. Wird eine Schrift benötigt, wird nur diese Datei von dieser Website abgerufen; dein Dokument wird nie gesendet. Der Hosting-Anbieter kann übliche Verbindungsprotokolle (etwa IP-Adresse, Browsertyp, Zeitpunkt) für Betrieb und Missbrauchsabwehr speichern.</p>
<h2>Besucherstatistik, Cookies und Werbung</h2><p>Wir verwenden <strong>Cloudflare Web Analytics</strong>, um Besuche zu zählen. Es setzt keine Cookies, verfolgt dich nicht über Websites hinweg und identifiziert dich nicht. Erfasst werden nur die aufgerufene Seite, die verweisende Website, Browser- und Gerätetyp, das Land und die Ladezeit. Deine PDFs und deine Eingaben sieht es nie. <!--noads-->Diese Website hat keine Werbung und keine Tracking-Cookies. Ändert sich das, wird diese Seite aktualisiert und die erforderlichen Einwilligungsoptionen werden bereitgestellt.<!--/noads--></p>
<h2>Kontakt</h2><p>Fragen zu dieser Erklärung schick uns bitte per E-Mail an <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>.</p>`,
    termsBody: `<h2>Erlaubte Nutzung</h2><p>Du darfst dieses Tool kostenlos nutzen, um PDFs zu bearbeiten, <strong>die du selbst erstellt hast oder bearbeiten darfst</strong> – etwa um Tippfehler, Daten oder Beträge in eigenen Dokumenten zu korrigieren.</p>
<h2>Verbotene Nutzung</h2><ul><li>Verändern oder Fälschen von Bescheinigungen, Verträgen, Quittungen, Rechnungen, Zeugnissen oder amtlichen Dokumenten.</li><li>Bearbeiten fremder Dokumente, um sich als jemand anderes auszugeben, oder Erstellen falscher Dokumente.</li><li>Jede Nutzung, die Urheberrechte oder Gesetze verletzt.</li></ul><p>Das Verändern von Dokumenten kann strafbar sein (z. B. Urkundenfälschung). Für deine Nutzung bist allein du verantwortlich.</p>
<h2>Haftungsausschluss</h2><p>Das Tool wird „wie besehen“ bereitgestellt. Es funktioniert möglicherweise nicht mit jeder PDF, und die Richtigkeit des Ergebnisses wird nicht garantiert. Prüfe das Ergebnis vor dem Herunterladen und bewahre bei wichtigen Dokumenten das Original auf. Für Schäden aus der Nutzung haften wir nicht, soweit gesetzlich zulässig.</p>
<h2>Open-Source-Lizenzen</h2><ul><li>Der Code dieser Website steht unter der <strong>GNU Affero General Public License v3.0 (AGPL-3.0)</strong>. Du kannst den <a href="/source.zip">vollständigen Quellcode herunterladen</a>.</li><li>Die PDF-Engine MuPDF ist von Artifex Software unter der AGPL-3.0 lizenziert.</li><li>Die mitgelieferten Schriften (Noto, Roboto, Open Sans, Lato u. a.) stehen unter der SIL Open Font License 1.1.</li></ul>`,
  },

  fr: {
    metaTitle: "Modifier le texte d’un PDF – police d’origine si possible, sans envoi",
    metaDesc: "Modifiez le texte d’un PDF dans votre navigateur. Les caractères présents réutilisent la police intégrée ; sinon, l’éditeur indique lesquels passent en police de remplacement. Aucun envoi.",
    ogDesc: "Corrigez fautes, dates et montants d’un PDF avec sa propre police chaque fois que possible. Le fichier ne quitte jamais votre ordinateur.",
    stepsTitle: "Modifier le texte d’un PDF en trois étapes",
    steps: ["<strong>Ouvrez votre PDF</strong> : déposez-le dans la zone ci-dessus ou cliquez sur « Choisir un PDF ».", "<strong>Cliquez sur le texte à modifier</strong> : tapez directement sur la page, ou changez le texte, la taille, la couleur et le fond dans le panneau.", "<strong>Appliquez et téléchargez</strong> : cliquez sur « Appliquer », vérifiez le résultat puis « Télécharger le PDF »."],
    featuresTitle: "Pourquoi cet outil",
    features: ["<strong>Aucun envoi</strong> : votre PDF est traité uniquement dans votre navigateur. Contrats et factures ne passent jamais par un serveur.", "<strong>Police d’origine conservée chaque fois que possible</strong> : la police intégrée au PDF est réutilisée en priorité, les modifications passent inaperçues. Sinon, l’outil indique précisément quels caractères diffèrent.", "<strong>L’ancien texte est vraiment supprimé</strong> : il est effacé du fichier, pas masqué par un rectangle blanc.", "<strong>S’adapte au fond</strong> : pas de taches blanches sur les tableaux colorés.", "<strong>Gratuit, sans limites</strong> : sans inscription ni paiement, sans limite horaire ni de pages, fichiers jusqu’à 200 Mo."],
    faqTitle: "Questions fréquentes",
    faq: [
      ["Mon PDF est-il envoyé sur un serveur ?", "Non. De l’ouverture au téléchargement, votre PDF reste dans votre navigateur. Le serveur ne fournit que la page web et les fichiers de polices et ne reçoit jamais votre document. Vous pouvez le vérifier dans l’onglet Réseau des outils de développement."],
      ["Est-ce vraiment gratuit ? Faut-il payer pour télécharger ?", "Oui, c’est entièrement gratuit. Sans paiement, sans compte et sans limite d’utilisation."],
      ["Le nouveau texte aura-t-il la même police ?", "Si les caractères saisis existent déjà dans le PDF, la police d’origine est réutilisée et le résultat est identique. Les PDF n’intègrent généralement que les caractères utilisés ; pour de nouveaux caractères, l’outil essaie dans l’ordre : la même police sur d’autres pages du PDF ; la même police libre fournie par ce site (Noto, Roboto, Open Sans, Lato, Inter, etc.) ; la même police installée sur votre ordinateur (Chrome et Edge, avec votre autorisation) ; un fichier de police que vous choisissez (tous navigateurs). À défaut, la police gratuite la plus proche du style (sans, serif, Kai ou arrondie) et de la graisse d’origine est utilisée, la taille ajustée, et l’éditeur signale les caractères différents. Les polices ne sont utilisées que dans votre navigateur."],
      ["L’ancien texte est-il vraiment supprimé ?", "Oui. Il est retiré du contenu du PDF, pas seulement recouvert d’un rectangle blanc. Une recherche dans un autre lecteur PDF ne le trouve pas."],
      ["Que se passe-t-il si le nouveau texte est plus long ?", "Les paragraphes sont réajustés à la même largeur et, s’il n’y a pas assez d’espace libre, le contenu situé en dessous descend ; vous voyez de combien avant d’appliquer. Une ligne seule se répartit sur plusieurs lignes quand vous tapez sur la page ; dans le panneau, si elle est trop longue, cliquez sur « Réduire à N pt pour que ça tienne ». Pour l’éviter, désactivez « Réajuster les paragraphes » ou « Décaler le contenu suivant vers le bas »."],
      ["Puis-je modifier un PDF scanné ou protégé par mot de passe ?", "Un PDF scanné, oui : l’éditeur reconnaît d’abord le texte de la page (dans votre navigateur), puis vous cliquez sur une ligne pour la modifier. Les anciennes lettres sont effacées et le nouveau texte est écrit dans une police proche, avec la même taille, la même position et la même couleur. Un scan n’a pas de police à réutiliser : ce ne sera donc pas exactement la police d’origine. Si un PDF demande un mot de passe à l’ouverture, retirez-le d’abord avec l’outil « Déverrouiller un PDF » (il faut connaître le mot de passe)."],
      ["Je me suis trompé. Comment annuler ?", "Cliquez sur ↶ dans la barre d’outils ou appuyez sur Ctrl+Z. Vous pouvez annuler toutes les modifications, une par une. Le fichier d’origine n’est jamais modifié."],
    ],
    noticeTitle: "Utilisation autorisée",
    notice: "Ne modifiez que des documents que vous avez le droit de modifier. N’utilisez pas cet outil pour altérer des certificats, des contrats ou des documents officiels, ni pour créer de faux documents. Voir les <a href=\"{terms}\">Conditions d’utilisation</a>.",
    privacy: "Politique de confidentialité", terms: "Conditions d’utilisation", source: "Code source (AGPL-3.0)", feedback: "Donner votre avis",
    credits: "Moteur PDF : MuPDF (AGPL-3.0). OCR : Tesseract, PaddleOCR, OpenCC (Apache-2.0), ONNX Runtime (MIT). Polices : Noto et autres polices libres (SIL OFL 1.1). TW-Kai : Conseil national du développement de Taïwan (CNS11643), licence Open Government Data v1.0.",
    langLabel: "Langue", back: "← Retour à Modifier le texte d’un PDF", updated: "Dernière mise à jour : 8 décembre 2026",
    privacyBody: `<h2>En une phrase</h2><p>Votre PDF est traité uniquement dans votre navigateur et n’est jamais envoyé chez nous ni chez un tiers.</p><p>Quand vous continuez avec un autre outil, ou choisissez un outil après avoir déposé un fichier sur l’accueil, le fichier est gardé un instant dans le stockage de votre navigateur sur cet appareil pour que la page suivante l’ouvre, puis supprimé aussitôt. Il n’est jamais envoyé nulle part.</p><p>Si vous nous envoyez un avis par e-mail, nous recevons uniquement ce que vous écrivez (et le fichier que vous choisissez de joindre). Nous l’utilisons seulement pour répondre et améliorer le site, sans le partager.</p>
<h2>Ce que nous ne collectons pas</h2><ul><li><strong>Vos fichiers PDF et leur contenu</strong> : l’ouverture, la modification et le téléchargement se font sur votre appareil. Notre serveur ne reçoit jamais le fichier.</li><li><strong>Les polices de votre ordinateur et les fichiers de police choisis</strong> : avec « Utiliser la même police de mon ordinateur » ou « Choisir un fichier de police », la police n’est utilisée que dans votre navigateur et n’est jamais envoyée. La lecture des polices locales nécessite votre autorisation dans la fenêtre du navigateur.</li><li><strong>Données de compte</strong> : aucune inscription ni connexion n’est nécessaire.</li></ul>
<h2>Ce que fournit le serveur</h2><p>Le serveur (hébergement de site statique) ne fournit que la page web, le moteur PDF et des fichiers de polices libres. Lorsqu’une police est nécessaire, seul ce fichier est demandé à ce site ; votre document n’est jamais envoyé. L’hébergeur peut conserver des journaux de connexion habituels (adresse IP, type de navigateur, heure) pour l’exploitation et la prévention des abus.</p>
<h2>Statistiques de visite, cookies et publicité</h2><p>Nous utilisons <strong>Cloudflare Web Analytics</strong> pour compter les visites. Il ne dépose aucun cookie, ne vous suit pas d’un site à l’autre et ne vous identifie pas. Il enregistre seulement la page ouverte, le site d’origine, le type de navigateur et d’appareil, le pays et le temps de chargement. Il ne voit jamais vos PDF ni ce que vous saisissez. <!--noads-->Ce site n’a ni publicité ni cookies de suivi. Si cela change, cette page sera mise à jour et les options de consentement requises seront proposées.<!--/noads--></p>
<h2>Contact</h2><p>Pour toute question sur cette politique, écrivez-nous à <a href="mailto:feedback@samefontpdf.com?subject=SameFontPDF">feedback@samefontpdf.com</a>.</p>`,
    termsBody: `<h2>Utilisation autorisée</h2><p>Vous pouvez utiliser gratuitement cet outil pour modifier des PDF <strong>que vous avez créés ou que vous avez le droit de modifier</strong>, par exemple pour corriger des fautes, des dates ou des montants dans vos propres documents.</p>
<h2>Utilisation interdite</h2><ul><li>Altérer ou falsifier des certificats, contrats, reçus, factures, relevés de notes ou documents officiels ou administratifs.</li><li>Modifier les documents d’autrui pour usurper son identité, ou créer tout faux document.</li><li>Toute utilisation qui enfreint le droit d’auteur ou la loi.</li></ul><p>L’altération de documents peut constituer une infraction pénale (faux et usage de faux). Vous êtes seul responsable de l’utilisation que vous faites de cet outil.</p>
<h2>Limitation de responsabilité</h2><p>Cet outil est fourni « en l’état ». Il peut ne pas fonctionner avec tous les PDF et l’exactitude du résultat n’est pas garantie. Vérifiez le résultat avant de le télécharger et conservez l’original des documents importants. Nous déclinons toute responsabilité pour les pertes liées à son utilisation, dans la mesure permise par la loi.</p>
<h2>Licences libres</h2><ul><li>Le code de ce site est distribué sous la <strong>GNU Affero General Public License v3.0 (AGPL-3.0)</strong>. Vous pouvez <a href="/source.zip">télécharger le code source complet</a>.</li><li>Le moteur PDF MuPDF est distribué par Artifex Software sous AGPL-3.0.</li><li>Les polices fournies (Noto, Roboto, Open Sans, Lato, etc.) sont distribuées sous SIL Open Font License 1.1.</li></ul>`,
  },
};
