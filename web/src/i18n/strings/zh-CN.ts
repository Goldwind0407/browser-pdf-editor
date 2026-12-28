// 介面文字：简体中文。新增字串時九個語言的檔都要補（types.ts 加欄位後，tsc 會指出缺漏）。
// 每一頁只載入自己語言的這一份（scripts/gen-pages.mjs）。頁面上的說明文章、FAQ、隱私權與條款在 scripts/i18n/。
import { define } from "../index";
import { rangeExample } from "../range-example";
import type { AnnotStrings, ConvertStrings, MoreStrings, ProcessStrings, ToolStrings, UIStrings } from "../types";

/** 編輯器與每一頁共用 */
const ui: UIStrings = {
  title: "PDF 文字修改", tagline: "免费・文件不上传・改字保留原字体",
  dropTitle: "把 PDF 拖到这里，或", choose: "选择 PDF", dropNote: n => `文件只在你的浏览器里处理，不会上传。上限 ${n} MB。`,
  openOther: "打开其他文件", download: "下载 PDF", undo: "撤销", redo: "重做", prevPage: "上一页", nextPage: "下一页", pageLabel: "页面",
  zoomIn: "放大", zoomOut: "缩小", fitWidth: "适合宽度（Ctrl+0）", pgRotL: "向左旋转", pgRotR: "向右旋转", pgInsert: "在这一页后面插入空白页", pgDelete: "删除这一页", pgMoveHint: "拖动缩略图可以调整页面顺序", pgLastPage: "PDF 至少要保留一页。",
  find: "查找（Ctrl+F）", findPh: "在整个文档中查找", replacePh: "替换为", replaceOne: "替换", replaceAll: "全部替换", findNone: "找不到", findPrev: "上一个（Shift+Enter）", findNext: "下一个（Enter）", findClose: "关闭（Esc）", findCount: (i, n) => `${i} / ${n}`, searching: (p, n) => `正在搜索第 ${p} / ${n} 页…`, replacing: (i, n) => `正在替换第 ${i} / ${n} 处…`, replacedAll: (ok, failed) => `已替换 ${ok} 处。` + (failed ? `另有 ${failed} 处无法替换（新文字放不下或缺字），保持原样。` : ""), spacedSameCount: "字距拉开、每个字分开排的文字，只能替换成同样字数的字。", crossLineNeedsPara: "跨行的字要开启“整段自动重排”才能替换。",
  keys: "快捷键（?）", keyDesc: { undo: "撤销", redo: "重做", find: "查找", replace: "查找和替换", zoom: "放大／缩小", fit: "适合宽度", page: "上一页／下一页", pageEnds: "第一页／最后一页", tools: "切换工具（按工具栏顺序）", delete: "删除选中的对象", nudge: "移动选中的对象（按住 Shift 一次 10 pt）", escape: "回到改文字／取消选择", help: "显示这个列表" },
  blocks: "文字块", pagesTab: "页面", search: "搜索文字…", editTitle: "编辑文字", editHint: "点击页面上有虚线框的文字，或在“文字块”标签中查找。",
  text: "文字内容", size: "字号", textColor: "文字颜色", bgColor: "背景色（自动检测）", range: "替换范围（pt）", reset: "还原",
  left: "左", top: "上", right: "右", bottom: "下", apply: "应用修改",
  editBlock: t => `编辑“${t}”`,
  noMatch: "没有匹配的文字", noTextOnPage: "这一页没有可编辑的文字",
  opening: n => `正在打开：${n}…`, opened: (n, p) => `已打开：${n}（${p} 页）`,
  scanned: below => `这个 PDF 是扫描件（每页都是图片）。点${below ? "页面下方" : "右边"}的“识别这一页的文字”，再点任意一行就能直接改。`,
  noEditable: "找不到可以修改的文字（页面可能是空白的）。仍然可以添加文字、图片或签名。",
  tooLarge: (mb, n) => `文件太大（${mb} MB），上限 ${n} MB`, appliedFirst: "已先应用刚才的修改。", carriedNoUndo: "文件和修改都带过来了；切换语言之前的步骤，在这里不能用“撤销”恢复。", discardUnapplied: "这段文字的修改还没应用，切换后会丢弃。要继续吗？", unappliedLeave: "这段文字的修改还没应用，文件里不会有这个修改。仍要继续吗？", leaveUnsaved: "还有未下载的修改，离开这一页会丢弃这些修改。确定离开吗？", unsaved: "还有未下载的修改，打开新文件会丢弃这些修改。确定继续吗？", unsavedKept: "当前的修改还没下载，所以先不打开新文件。请先下载；或再选一次新文件（会丢弃这些修改）。", tryRepair: "试试“修复 PDF”", noTextHint: "这一页没有可以改的文字。要加字请用上方的“加文字”。",
  loadingPage: "加载页面…", zooming: "缩放中…", applying: "应用中…", applied: "已应用修改", appliedFallback: "已应用修改（部分文字使用替代字体）", appliedWrapped: n => `文字比页面宽，已自动换成 ${n} 行；要保持一行，可以撤销后把字号调小。`,
  undoing: "撤销中…", redoing: "重做中…", generating: "正在生成 PDF…", downloaded: "已下载",
  errEmpty: "文字内容不能为空", willDelete: "ⓘ 清空后应用，会把这段文字从页面上删除。", errSize: "字号必须大于 0", errColor: "颜色格式应类似 #FF0000",
  errRange: "范围数值不正确（右要大于左、下要大于上）", errOverflowHeight: x => `多行文字需要更多空间：请把范围的“下”再加大 ${x} pt`, overlapWarn: t => `⚠ 范围盖到了下面的“${t}”，那段文字会被删除。PDF 不会像 Word 一样自动把下面的内容往下推。`,
  errOpen: m => `打开失败：${m}`, errApply: m => `应用失败：${m}`,
  errEncrypted: "这个 PDF 有密码保护，无法编辑", errNotPdf: "这不是有效的 PDF 文件", errNoPages: "这个 PDF 没有任何页面", errOutOfMemory: "浏览器的内存不够，处理不了这个文件。请关闭其他标签页、刷新后再试，或先把文件拆分成几个小文件。",
  errOverflow: (w, a) => `新文字比范围长了约 ${Math.max(1, Math.round((w / a - 1) * 100))}%。请缩短文字、加大范围或缩小字号。`,
  errOverflowBlocked: (w, a) => `新文字太长，这一行放不下（多出约 ${Math.max(1, Math.round((w / a - 1) * 100))}%）。这一行最多只能写到右边的内容或页面边缘之前，请缩短文字或缩小字号。`,
  errNoFont: m => `找不到可用的字体来写入“${m}”`,
  errScript: "这种文字（阿拉伯文、希伯来文、印地文等印度系文字、高棉文、缅甸文…）需要复杂排版，不支持改字；其他工具都可以正常使用。",
  okOriginal: "✓ 使用原来的字体，完全一致", okKept: (c, n) => `✓ 其他字使用原来的字体；“${c}”是用 ${n} 补上的，保持不变`, okOriginalOther: "✓ 使用原来的字体（部分字取自本文件里另一份同名字体），完全一致", okNearby: f => `✓ 符号保留原样；新输入的字用本文件旁边文字的字体「${f}」，与文件一致`, symbolBox: "符号（例如根号、分数线）：PDF 把它记成字母，所以框里显示字母。保留那个字母符号就不变，新输入的字会用旁边文字的字体。",
  okStandard: "✓ 使用 PDF 标准字体，完全一致", okCatalog: f => `✓ 使用本站提供的同一款开源字体“${f}”，完全一致`, okSame: "✓ 使用同名字体，完全一致",
  warnUserFile: (m, f) => `⚠ 原字体没有“${m}”，这段将改用你选择的字体文件，与原字体“${f}”不同`,
  warnFallback: (m, fb) => `⚠ 原字体没有“${m}”，这段将改用${fb}，与原字体不同。`, warnMixed: (m, fb) => `⚠ 原字体没有“${m}”：只有这几个字改用${fb}，其他字维持原本的字体。`, fitSize: s => `缩小到 ${s} pt 放得下`,
  offerIntro: f => `想要完全一致，可以提供原字体“${f}”：`, useLocal: "使用我电脑上的同名字体",
  localMissing: "你的电脑没有安装这个字体。", localDenied: "没有获得读取本地字体的权限，可在地址栏左侧的网站设置中允许“字体”。",
  pickFile: "选择字体文件（.ttf / .otf / .ttc）", fontPrivacy: "字体只在你的浏览器里使用，不会上传。",
  readingLocal: "正在读取本地字体…", localAsk: "请在浏览器弹出的提示中允许使用本地字体…", localLoaded: n => `已加载本地字体：${n}`, localFailed: m => `读取本地字体失败：${m}`,
  readingFile: "正在读取字体文件…", fileExact: n => `已加载字体“${n}”，与原字体相同`,
  fileMismatch: (n, f) => `已加载“${n}”，但与原字体“${f}”名称不同，补上的字会标记为不一致`, fileFailed: m => `无法读取这个字体文件：${m}`,
  downloadingFont: (n, mb) => `正在下载字体 ${n}（${mb} MB）…`, fontFailed: s => `字体下载失败（${s}）`, planPending: "… 正在准备字体",
  suggest: l => `这个页面也有${/^[A-Za-zÀ-ÿ]/.test(l) ? ` ${l} ` : l}版本。`, suggestYes: "切换", suggestNo: "不用了",
  fbOpen: "意见反馈", fbTitle: "意见反馈", fbIntro: "遇到问题或有建议吗？写信给我们，每封都会看。", fbWrite: "用邮件程序写信", fbCopy: "复制邮箱", fbCopied: "已复制", fbGithub: "在 GitHub 反馈（需要账号）", fbNote: "你的文件不会离开你的设备。是否附上出问题的文件由你决定，请勿发送机密文件。", fbClose: "关闭", fbAsk: "发生了什么事，或希望有什么功能？", fbInfo: "以下信息帮助我们找出问题（可以删除）：",
  styleMatched: "已按原字体的风格与粗细，选用最接近的免费字体，字号也已微调。", fauxBold: "原字体比较粗，已加粗笔画补上粗细。", useOtherLocal: "用我电脑上的其他字体", otherLocalUse: "使用这个字体", otherLocalLoaded: n => `已改用电脑上的“${n}”（与原字体不同）。`, altFontsIntro: "想要更像：可以安装这些免费字体，再点“用我电脑上的其他字体”选择它：",
  lineMode: "整行编辑", lineModeHint: "把同一行被拆开的文字（例如中英文混排）合在一起改",
  paraMode: "整段自动重排", paraModeHint: "整段一起改，后面的行会自动重新排", paraInline: "整段编辑：文字会按段落宽度自动重排；拖右边的拉杆可以改段落宽度。",
  scanPrompt: "这一页是扫描的图片，没有文字。先识别文字，之后点页面上任意一行就能直接改。", scanLang: "识别语言", scanRun: "识别这一页的文字", scanMixedPrompt: "这一页有图片。图片里的字（例如做成图片的表格）也能改：先识别，之后点那一行就能直接改。", scanMixedRun: "识别图片里的文字", scanRedoPrompt: "这一页的字不容易认。如果是其他语言，可以在这里改选语言、重新识别。", scanRedo: "重新识别",
  scanLoading: "正在加载文字识别（第一次比较久）…", scanProgress: (pct) => `正在识别文字…${pct}%`,
  scanDone: (n) => `识别到 ${n} 行。点任意一行就能改；识别可能有错字，改之前请先核对。`,
  scanNone: "这一页没有识别到文字。", scanTurned: "这一页原本是倒着或横躺的，已自动转正（按撤销可以转回去）。", scanLow: "这一页的字不容易认（照片、字太小或扫描不清楚），错字可能比较多。", scanLowLang: "如果这一页是其他语言，请在“识别语言”改选那种语言再试一次。", scanFailed: "文字识别失败，请再试一次。",
  scanNote: (style) => `新字用相近的字体写（${style}），大小、位置、颜色照原字。`,
  scanSame: "改好后看起来和原来的字一样。", scanSimilar: (c) => `“${c}”会用相近的字体写，其他字和原来一样。`,
  scanNoteLocal: (n) => `新字用你电脑上的“${n}”写，大小、位置、颜色照原字。`, scanStyleLocal: "电脑上的字体…",
  scanStyle: "字体风格", scanStyleAuto: "自动（根据原字判断）", scanStyles: { sans: "黑体", serif: "宋体", kai: "楷体" }, scanBold: "粗",
  scanApplied: "已改好。", scanInline: "扫描的一行：直接输入新的字，应用时会擦掉原字、写上新字。",
  scanAsk: (mb) => `这份文件有些字是图片，要让这些字也能改吗？${mb ? `（第一次需要下载约 ${mb} MB）` : ""}`, scanAskYes: "好", scanAskNo: "先不用",
  pushDown: "下方内容往下推", pushNone: "下方有空位，新的行直接写进去，下方内容不会移动。", fullWidthOffer: (c) => `改用全角“${c}”（原字体有）`, pushInfo: pt => `这一行以下的内容会往下移 ${pt} pt。`,
  errPushOverflow: pt => `往下推会超出页面底部 ${pt} pt。请减少行数，或取消“下方内容往下推”。`,
  errPushUnsupported: "这里无法往下推（有图片或文字跨在这一行上，或有字体无法原样重写）。可以取消“下方内容往下推”改为覆盖。", errPushWhy: { image: "这一行上有图片跨过去，下方内容没办法和它分开移动。", text: "这一行上有文字跨过去（例如旁边一栏），下方内容没办法和它分开移动。", font: "下方有文字使用的字体无法原样重写，所以不能移动。", direction: "只有横排文字可以把下方内容往下推。" },
  moveHint: "拖动移动这段文字（Shift：只水平／垂直，Alt：不吸附）", moving: "正在移动…", moved: "已移动。按撤销可以还原。",
  resizeHint: "拖动调整宽度，文字会自动换行",
  inlineHint: "直接在页面上输入。点框外或按 Ctrl+Enter 应用，Esc 取消。",
};

/** 編輯器的新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑） */
const annot: AnnotStrings = {
  modes: { edit: "改文字", text: "加文字", image: "图片", sign: "签名", highlight: "荧光笔", draw: "画笔", shape: "形状", whiteout: "白底遮盖", redact: "涂黑" },
  hints: {
    edit: "点击页面上的任何文字即可修改。", text: "在页面上点击要添加文字的位置。Ctrl+Enter 或点击旁边完成。",
    image: "先选择图片，再在页面上点击或拖出大小放置。", sign: "先制作签名，再在页面上点击或拖出大小放置。",
    highlight: "拖动框出要标记的范围。", draw: "用鼠标、手指或触控笔在页面上画。", shape: "选一种形状，在页面上拖动画出来。",
    whiteout: "拖动框出要用白色盖住的范围。", redact: "拖动框出要涂黑的范围。",
  },
  tools: "工具", color: "颜色", size: "字号", width: "粗细", bold: "粗体",
  pickImage: "选择图片", changeImage: "换一张图片", sigDraw: "手写", sigType: "打字", sigUpload: "上传", sigClear: "清除", sigSaved: "已保存", sigRemember: "记住这个签名（只保存在这台设备的浏览器）", sigNoneSaved: "还没有保存的签名。勾选“记住”后，放到页面上的签名会保存在这里。", sigUse: "使用这个签名", sigForget: "删除这个已保存的签名",
  shapes: { line: "直线", arrow: "箭头", rect: "方框", ellipse: "圆形" }, shapeTip: "按住 Shift 可画水平／垂直／45° 的线，或正方形、正圆。",
  font: "字体", fontAuto: "标准字体（Helvetica／思源黑体）", fontDoc: "这份 PDF 里的字体", fontExact: "✓ 使用这份 PDF 里的“{font}”，和原文完全一致。", fontSubst: "这份 PDF 里的“{font}”没有这些字：{missing}。这几个字改用风格最接近的“{sub}”。", skippedChars: "已略过无法写成 PDF 文字的字符（例如表情符号）：{chars}", willSkip: "{chars} 无法写成 PDF 文字（例如表情符号），会略过。",
  sigName: "输入你的名字", sigReady: "在页面上点击或拖出大小放置。", needImage: "请先选择图片。", needSignature: "请先制作签名。", noSignatureYet: "还没有把签名放到页面上。仍要下载吗？", sigPlaceHere: "放到这一页的右下角（之后可用方向键移动）",
  whiteoutNote: "白底遮盖只是盖住，下面的文字仍可被复制；要真正删除请用“涂黑”。",
  redactNote: "涂黑会永久删除黑框下面的文字和图片；碰到黑框的线条会整条删除（例如穿过的表格框线）。", added: "已添加。", errImage: "这张图片无法读取。", deleteObj: "删除", objHint: "拖动移动・拉角落调整大小・按 Delete 键删除",
};

/** 工具頁共用（合併、分割、整理…） */
const tools: ToolStrings = {
  goUnlock: "前往解除密码", lockedTitle: (n) => `“${n}”有密码保护`, lockedNote: "输入打开密码即可继续。只在这台设备的浏览器中解除，不会上传。", cancel: "取消", dismiss: "关闭", handoffLost: "上一页的文件没能带过来，请重新选择文件。", noTextTitle: "找不到文字", ocrFirst: "先用 OCR 识别文字", downloadAnyway: "仍要下载", reverseRange: (p, a, b) => `“${p}”会把第 ${a} 到 ${b} 页倒过来排。`,
  chooseFiles: "选择 PDF 文件", chooseFile: "选择 PDF 文件", dropFiles: "或把多个 PDF 拖到这里", dropFile: "或把 PDF 拖到这里", addMore: "添加更多文件", remove: "移除",
  pdfCount: n => `${n} 个 PDF`, pages: n => `${n} 页`, processing: "处理中…", loading: "读取文件中…", done: "完成！", download: "下载 PDF", downloadAs: k => `下载 ${k}`,
  downloadZip: n => `下载 ${n} 个文件（ZIP）`, startOver: "重新开始", dragHint: "拖动可以调整顺序。",
  errNotPdf: n => `“${n}”不是有效的 PDF 文件。`, errEmptyPdf: n => `“${n}”没有任何页面。`, errEncrypted: n => `“${n}”有密码保护，请先解除密码。`, errNoPages: "至少要保留一页。", errOutOfMemory: "浏览器的内存不够，处理不了这个文件。请关闭其他标签页、刷新后再试，或先把文件拆分成几个小文件。",
  errNeedFiles: "请至少添加两个 PDF 文件。", errBadRange: d => `无法识别页面范围：${d}`, errOutOfRange: (d, n) => `“${d}”超出页数（这份文件共 ${n} 页）。`, errGeneric: m => `发生错误：${m}`,
  mergeTotalWarn: t => `合计 ${t} MB。文件越大越占内存，如果浏览器变慢或崩溃，请分批合并。`, mergeTotalTooBig: (t, l) => `合计 ${t} MB，超过这台设备一次能合并的 ${l} MB。请分成几批合并，再把结果合并起来。`,
  runMerge: "合并 PDF", runSplit: "拆分 PDF", runOrganize: "保存 PDF", runRotate: "旋转 PDF", runDelete: "删除页面",
  splitByRanges: "自定义范围", splitEvery: "每一页各存一个文件", rangesLabel: "页面范围（每个逗号分隔一个文件）", rangesHint: n => `例如 ${rangeExample(n)}`,
  rotateLeft: "向左转", rotateRight: "向右转", rotateAllLeft: "全部向左", rotateAllRight: "全部向右",
  deletePage: "删除", restorePage: "恢复", moveEarlier: "往前移", moveLater: "往后移", movedTo: (k, n) => `移到第 ${k} 个（共 ${n} 个）。`, wasPage: n => `原第 ${n} 页`, deleteHint: "点击要删除的页面。", deletingCount: (n, t) => `${t} 页中将删除 ${n} 页`,
  keepOne: "至少要保留一页。", resultMerged: p => `已合并成一份 ${p} 页的 PDF。`, resultFiles: n => `已生成 ${n} 个文件。`, resultPages: p => `生成的 PDF 共 ${p} 页。`,
};

/** 轉換工具（圖片轉 PDF、PDF 轉圖片／Word／Excel） */
const convert: ConvertStrings = {
  orientFitNote: "每一页都按图片的形状，方向跟随图片，不用另外选择。",
  chooseImages: "选择图片", dropImages: "或把 JPG、PNG 等图片拖到这里", imageNote: "JPG 照片原样放入 PDF，画质不会变差。",
  pageSize: "页面大小", sizeFit: "与图片相同", sizeA4: "A4", sizeLetter: "Letter（美规）",
  orientation: "方向", orientAuto: "自动", orientPortrait: "纵向", orientLandscape: "横向",
  margin: "边距", marginNone: "无", marginSmall: "小", marginBig: "大",
  runToPdf: "转换为 PDF", errNotImage: n => `“${n}”无法作为图片读取。`,
  format: "图片格式", quality: "分辨率", qNormal: "普通（96 dpi）", qHigh: "高（150 dpi）", qMax: "非常高（300 dpi）",
  pagesLabel: "页面（留空＝全部）", runToImages: "转换为图片", resultImages: n => `已生成 ${n} 张图片。`, progress: (i, n) => `处理中… ${i} / ${n}`,
  runToWord: "转换为 Word", wordNote: "最适合文字型 PDF。有框线的表格会转成 Word 表格；其他文字会重新排成可编辑的段落，所以没有框线的表格、多栏版面可能与原来不同。", resultWord: p => `已把 ${p} 页转换为 Word 文档。`, warnNoText: "这看起来是扫描件。页面图片已放入文档，但文字无法编辑。",
  runToExcel: "转换为 Excel", excelNote: "最适合文字型 PDF，例如报表、对账单、日记账、分类账。分列根据框线或文字的对齐方式判断；金额会转成数字，可以直接求和。", sheetMode: "工作表", sheetSingle: "所有页面放在同一个工作表", sheetPerPage: "每页一个工作表", pageSheet: "第 {n} 页", resultExcel: (p, r) => `已把 ${p} 页转换为 Excel（共 ${r} 行）。`, warnNoTextExcel: "这看起来是扫描件。请先用“OCR 文字识别”识别文字，再转换为 Excel。",
};

/** 處理工具（壓縮、浮水印、頁碼、加密、解除密碼） */
const process: ProcessStrings = {
  level: "压缩程度", levelLow: "轻度：画质最好", levelMedium: "推荐：画质佳、文件小很多", levelHigh: "强力：文件最小", runCompress: "压缩 PDF",
  compressProgress: (p, i, n) => n > 1 ? `压缩第 ${i}／${n} 个文件… ${p}%` : `压缩中… ${p}%`, compressCancel: "取消", compressCancelled: "已取消压缩，没有生成文件。", resultCompressed: (b, a, p) => `从 ${b} 缩小到 ${a}（−${p}%）。`, resultNoGain: "这份 PDF 已经压缩得很好，文件没有再变小。", noGainTitle: "文件没有变小", littleGainTitle: "文件几乎没有变小",
  wmText: "水印文字", wmDefault: "机密", wmUseImage: "改用图片", wmImage: "图片", wmSize: "大小", wmOpacity: "透明度", wmAngle: "角度", wmColor: "颜色",
  position: "位置", posCenter: "居中", posTile: "整页重复", posTopLeft: "左上", posTopCenter: "顶部居中", posTopRight: "右上",
  posBottomLeft: "左下", posBottomCenter: "底部居中", posBottomRight: "右下", runWatermark: "添加水印", errNoWatermark: "请输入文字或选择图片。",
  wmFont: "字体", fontSans: "黑体", fontSerif: "宋体", fontKai: "楷体", fontMono: "等宽", wmBold: "粗体", wmItalic: "斜体", wmFontSize: "字号", posLeft: "左侧居中", posRight: "右侧居中", wmGapX: "水平间距", wmGapY: "垂直间距", wmStagger: "隔行错开", wmDragHint: "也可以直接在预览图上拖动水印，放到任意位置。",
  pnFormat: "格式", pnStart: "起始页码", pnSize: "字号", pnSkipFirst: "第一页（封面）不加", runNumbers: "添加页码",
  password: "密码", confirm: "再次输入", mismatch: "两次输入的密码不一致。", badChars: "密码不能包含逗号。", allowPrint: "允许打印", allowCopy: "允许复制文字", allowEdit: "允许编辑",
  runProtect: "加密 PDF", protectNote: "请记好密码，忘记后无法找回。",
  unlockPassword: "密码", runUnlock: "解除密码", errBadPassword: "密码不正确。", errNotEncrypted: "这份 PDF 没有密码保护。", noPasswordNeeded: "这个文件无需密码即可打开，将直接移除其使用限制。",
};

/** 第三批工具（裁切、調整尺寸、擷取、文件資訊、修復、表單、比較、OCR、憑證簽章） */
const more: MoreStrings = {
  noScaleNote: "内容保持原来大小，超出新页面的部分会被裁掉。",
  cropModeMargins: "每页裁掉相同的边距", cropModeAuto: "自动裁掉每页的白边", top: "上", right: "右", bottom: "下", left: "左", unitMm: "毫米",
  detect: "从这一页检测", padding: "保留边框（毫米）", previewPage: "预览页面", runCrop: "裁剪 PDF",
  cropNote: "裁剪只是隐藏框外的范围，内容并没有删除。要永久删除内容，请用“涂黑 PDF”。",
  errCropTooSmall: "这样页面剩下的范围太小了，请把边距调小。", errNothingToCrop: "没有找到可以裁掉的白边。",
  resultCropped: n => `已裁剪 ${n} 页。`,
  paper: "纸张大小", custom: "自定义", width: "宽（毫米）", height: "高（毫米）", orientation: "方向", oriAuto: "跟随每页原来的方向", portrait: "纵向", landscape: "横向",
  scaleFit: "内容等比例缩放，放进新的纸张", runResize: "调整页面尺寸", resultResized: (n, p) => `已把 ${n} 页改成 ${p}。`,
  extractHint: "点选要放进新 PDF 的页面。", selected: (n, t) => `已选 ${n} 页（共 ${t} 页）`, selectAll: "全选", selectNone: "清除",
  separate: "每个选中的页面各存成一个 PDF", runExtract: "提取页面", errPickPages: "请至少选一页。",
  fTitle: "标题", fAuthor: "作者", fSubject: "主题", fKeywords: "关键词", fCreator: "创建程序", fProducer: "PDF 生成程序", created: "创建时间", modified: "修改时间",
  hiddenTitle: "这份文件里的隐藏信息", hidXmp: "XMP 元数据（文档信息的另一份副本）", hidAttachments: n => `${n} 个附件`,
  hidScripts: "JavaScript 脚本", hidPrivate: "应用程序私有数据或页面缩略图", hidComments: n => `${n} 个注释或高亮`, hidNone: "没有找到隐藏信息。",
  removeTitle: "删除", rmMetadata: "所有文档信息与日期（标题、作者…）", rmAttachments: "附件", rmScripts: "JavaScript 脚本", rmPrivate: "应用程序私有数据与缩略图", rmComments: "注释与高亮",
  runMeta: "保存 PDF", metaNote: "整份文件会重新写入，旧的信息不会残留在文件里。", resultMeta: "已用新的文档信息保存。",
  runRepair: "修复 PDF", repairIntro: "重建损坏的文件结构并另存一份干净的文件。适用于打不开、页面空白或一直报错的 PDF。",
  resultRepaired: p => `已修复：损坏的结构已重建，恢复了 ${p} 页。`,
  resultHealthy: p => `没有发现损坏。文件（${p} 页）已整理并重新保存。`,
  badPages: l => `这几页读不到内容，可能会是空白：${l}`, errRepair: "这个文件损坏太严重无法修复，或者它不是 PDF。", repairLostTitle: "文件修好了，但有些内容无法恢复", lostPages: l => `第 ${l} 页的内容已经不在文件里，以空白页保留。`,
  batchHint: "可以再添加更多文件，一次全部压缩。", runCompressAll: n => `压缩 ${n} 个 PDF`,
  resultBatch: (n, b, a, p) => `已压缩 ${n} 个文件：${b} → ${a}（−${p}%）。`,
  badDate: (l, f) => `“${l}”不是有效的日期，请按 ${f.toUpperCase()} 的格式填写。`, dateExample: (d) => `例如 ${d}`, multiHint: "可以多选的列表：按住 Ctrl（Mac 为 ⌘）再点选项。",
  formCount: n => `共有 ${n} 个可填字段，点击字段即可输入。`, noFields: "这份 PDF 没有可填写的表单字段。", noFieldsHint: "仍然可以用编辑器的“添加文字”在页面任何位置打字。", noFieldsLink: "打开编辑 PDF", flatten: "扁平化表单（填好的内容变成页面的一部分，之后不能再改）", runFill: "保存填好的 PDF", resultFilled: "填好的 PDF 已完成。", sigField: "签名字段：请用“签署 PDF”签名",
  cmpOld: "原始版本", cmpNew: "新版本", cmpChooseOld: "选择原始 PDF", cmpChooseNew: "选择新版本", cmpWorking: "比较中…", cmpIdentical: "两份文件的文字没有差异。", cmpSummary: (a, r, c) => `新增 ${a} 处、删除 ${r} 处、修改 ${c} 处`, cmpAdded: "新增", cmpRemoved: "删除", cmpChanged: "修改", cmpDownload: "下载加上标记的文件（ZIP）", cmpNote: "比较的是文字。只有图片或版面不同的地方不会被找出来。", cmpNoText: "其中一份文件没有文字（可能是扫描件），无法比较。请先用 OCR 识别文字。", cmpAgain: "比较其他文件",
  ocrLangs: "文件使用的语言", ocrLangHint: "只勾选文件里有的语言，每多一种要多下载 1–2 MB，也会比较慢。", ocrSkipText: "跳过已经有文字的页面", ocrSaveText: "另外把识别出的文字保存为 .txt 文件", runOcr: "识别文字", ocrLoading: "正在加载 OCR 引擎…", ocrProgress: (i, n, p) => `正在识别第 ${i} / ${n} 页… ${p}%`, ocrDone: n => `已识别 ${n} 页的文字，现在可以搜索和复制了。`, ocrNothing: "每一页都已经有文字，不需要识别。", ocrNoLang: "请至少选一种语言。", ocrCancel: "取消", ocrCancelled: "已取消识别，没有生成文件。", ocrFailed: "OCR 引擎加载失败，请检查网络后再试一次。", ocrNote: "识别在你的设备上进行，页数多会需要一些时间。", ocrNoTextFound: "识别不到任何文字。请确认扫描清晰，并选对语言。",
  dsCert: "证书文件（.p12／.pfx）", dsPassword: "证书密码", dsReason: "签署原因（选填）", dsLocation: "地点（选填）", dsVisible: "在最后一页右下角显示签名信息", dsRun: "数字签名", dsNote: "证书和密码只在你的浏览器里使用，不会上传。U 盾、智能卡等硬件证书网页无法读取，请使用可导出的 .p12／.pfx 证书文件。", dsNeedCert: "请先选择证书文件。", dsDone: n => `已用“${n}”的证书完成数字签名。签名后如果再修改文件（包括用其他工具处理），签名就会失效。`, dsSelfSigned: "这是自签名证书：Acrobat 会显示“签名者身份未知”，但仍能确认文件在签名后没有被修改。", dsBadPassword: "证书密码错误。", dsBadCert: "这不是有效的 .p12／.pfx 证书文件。", dsNoKey: "证书文件里没有私钥（可能只导出了公开证书），无法签名。", dsUnsupportedKey: "这张证书的密钥类型暂不支持。支持 RSA 与 ECC（P-256、P-384、P-521）密钥。", dsNotForSigning: "这张证书不能用来签名（用途仅限加密等）。请改用签名用的证书。", dsAlready: "这份 PDF 已经有数字签名，再签一次会让原来的签名失效，所以不能再签。", dsTooBig: "证书链太长，签名放不下。", dsExpired: (a, b) => `证书目前不在有效期内（有效期 ${a} 至 ${b}）。`, dsStampTitle: "数字签名", dsStampBy: n => `签名者：${n}`, dsStampDate: d => `时间：${d}`, dsStampReason: r => `原因：${r}`,
  ocrQuality: "识别质量", ocrFast: "快速（下载小）", ocrBest: "精准（较慢，第一次约下载 30 MB）", ocrQualityHint: "精准模式用 PaddleOCR 识别，中日文、表单、扫描质量差的文件错字少很多。只有第一次需要下载，之后从浏览器缓存读取。韩文改用专门的韩文模型（第一次约 20 MB）；韩文和中文或日文一起选时，两个模型一起用、每一行合并结果（第一次约 38 MB）。", previewLoading: "预览加载中…", ocrRotate: "先把页面转正", rotNone: "已经是正的", rotRight: "向右转 90°", rot180: "转 180°", rotLeft: "向左转 90°", ocrRotateHint: "倒着或横躺的页面会自动转正；这里是整份一起转。看预览确认文字是正的再开始；保存的 PDF 也会是转正后的方向。", ocrTurned: p => `第 ${p} 页原本是倒着或横躺的，已自动转正再识别（保存的 PDF 也是转正的）。`, ocrLowQuality: p => `第 ${p} 页的字不容易认（照片、字太小或扫描不清楚），结果可能有不少错字。`, ocrTryBest: "可以改用“精准”再试一次。", ocrLowTitle: "完成了，但有些页面可能不准",
};

export default define("zh-CN", { ui, annot, tools, convert, process, more });
