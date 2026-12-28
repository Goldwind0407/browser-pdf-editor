// 介面文字：繁體中文。新增字串時九個語言的檔都要補（types.ts 加欄位後，tsc 會指出缺漏）。
// 每一頁只載入自己語言的這一份（scripts/gen-pages.mjs）。頁面上的說明文章、FAQ、隱私權與條款在 scripts/i18n/。
import { define } from "../index";
import { rangeExample } from "../range-example";
import type { AnnotStrings, ConvertStrings, MoreStrings, ProcessStrings, ToolStrings, UIStrings } from "../types";

/** 編輯器與每一頁共用 */
const ui: UIStrings = {
  title: "PDF 文字修改", tagline: "免費・檔案不上傳・改字保留原字型",
  dropTitle: "把 PDF 拖到這裡，或", choose: "選擇 PDF", dropNote: n => `檔案只在你的瀏覽器裡處理，不會上傳。上限 ${n} MB。`,
  openOther: "開啟其他檔案", download: "下載 PDF", undo: "上一步", redo: "下一步", prevPage: "上一頁", nextPage: "下一頁", pageLabel: "頁面",
  zoomIn: "放大", zoomOut: "縮小", fitWidth: "符合寬度（Ctrl+0）", pgRotL: "向左旋轉", pgRotR: "向右旋轉", pgInsert: "在這一頁後面插入空白頁", pgDelete: "刪除這一頁", pgMoveHint: "拖曳縮圖可以調整頁面順序", pgLastPage: "PDF 至少要保留一頁。",
  find: "尋找（Ctrl+F）", findPh: "在整份文件中尋找", replacePh: "取代為", replaceOne: "取代", replaceAll: "全部取代", findNone: "找不到", findPrev: "上一個（Shift+Enter）", findNext: "下一個（Enter）", findClose: "關閉（Esc）", findCount: (i, n) => `${i} / ${n}`, searching: (p, n) => `正在搜尋第 ${p} / ${n} 頁…`, replacing: (i, n) => `正在取代第 ${i} / ${n} 處…`, replacedAll: (ok, failed) => `已取代 ${ok} 處。` + (failed ? `另有 ${failed} 處無法取代（新文字放不下或缺字），維持原樣。` : ""), spacedSameCount: "字距拉開、每個字分開排的文字，只能換成同樣字數的字。", crossLineNeedsPara: "跨行的字要開啟「整段自動重排」才能取代。",
  keys: "快捷鍵（?）", keyDesc: { undo: "上一步", redo: "下一步", find: "尋找", replace: "尋找與取代", zoom: "放大／縮小", fit: "符合寬度", page: "上一頁／下一頁", pageEnds: "第一頁／最後一頁", tools: "切換工具（依工具列順序）", delete: "刪除選取的物件", nudge: "移動選取的物件（按住 Shift 一次 10 pt）", escape: "回到改文字／取消選取", help: "顯示這個列表" },
  blocks: "文字區塊", pagesTab: "頁面", search: "搜尋文字…", editTitle: "編輯文字", editHint: "點頁面上有虛線框的文字，或在「文字區塊」分頁中尋找。",
  text: "文字內容", size: "字級", textColor: "文字顏色", bgColor: "背景色（自動偵測）", range: "塗改範圍（pt）", reset: "還原",
  left: "左", top: "上", right: "右", bottom: "下", apply: "套用修改",
  editBlock: t => `編輯「${t}」`,
  noMatch: "沒有符合的文字", noTextOnPage: "這一頁沒有可編輯的文字",
  opening: n => `開啟中：${n}…`, opened: (n, p) => `已開啟：${n}（${p} 頁）`,
  scanned: below => `這份 PDF 是掃描檔（每頁都是圖片）。按${below ? "頁面下方" : "右邊"}的「辨識這一頁的文字」，再點任何一行就能直接改。`,
  noEditable: "找不到可以修改的文字（頁面可能是空白的）。仍然可以加文字、圖片或簽名。",
  tooLarge: (mb, n) => `檔案太大（${mb} MB），上限 ${n} MB`, appliedFirst: "已先套用剛才的修改。", carriedNoUndo: "檔案和修改都帶過來了；換語言之前的步驟，在這裡不能用「上一步」復原。", discardUnapplied: "這段文字的修改還沒套用，切換後會捨棄。要繼續嗎？", unappliedLeave: "這段文字的修改還沒套用，檔案裡不會有這個修改。仍要繼續嗎？", leaveUnsaved: "目前有尚未下載的修改，離開這一頁會捨棄這些修改。確定要離開嗎？", unsaved: "目前有尚未下載的修改，開啟新檔案會捨棄這些修改。確定要繼續嗎？", unsavedKept: "目前的修改還沒下載，所以先不開新檔案。請先下載；或再選一次新檔案（會捨棄這些修改）。", tryRepair: "試試「修復 PDF」", noTextHint: "這一頁沒有可以改的文字。要加字請用上方的「加文字」。",
  loadingPage: "載入頁面…", zooming: "縮放中…", applying: "套用中…", applied: "已套用修改", appliedFallback: "已套用修改（部分文字改用替代字型）", appliedWrapped: n => `文字比頁面寬，已自動換成 ${n} 行；要維持一行，可以按上一步再把字級調小。`,
  undoing: "復原中…", redoing: "重做中…", generating: "產生 PDF 中…", downloaded: "已下載",
  errEmpty: "文字內容不能空白", willDelete: "ⓘ 清空後套用，會把這段文字從頁面上刪除。", errSize: "字級要大於 0", errColor: "顏色格式要像 #FF0000",
  errRange: "範圍數值不正確（右要大於左、下要大於上）", errOverflowHeight: x => `多行文字需要更多空間：請把範圍的「下」再加大 ${x} pt`, overlapWarn: t => `⚠ 範圍蓋到了下面的「${t}」，那段文字會被刪除。PDF 不會像 Word 一樣自動把下面的內容往下推。`,
  errOpen: m => `開啟失敗：${m}`, errApply: m => `套用失敗：${m}`,
  errEncrypted: "這份 PDF 有密碼保護，無法編輯", errNotPdf: "這不是有效的 PDF 檔", errNoPages: "這份 PDF 沒有任何頁面", errOutOfMemory: "瀏覽器的記憶體不夠，處理不了這個檔案。請關掉其他分頁、重新整理後再試，或先把檔案分割成幾個小檔。",
  errOverflow: (w, a) => `新文字比範圍長了約 ${Math.max(1, Math.round((w / a - 1) * 100))}%。請縮短文字、加大範圍或縮小字級。`,
  errOverflowBlocked: (w, a) => `新文字太長，這一行放不下（多出約 ${Math.max(1, Math.round((w / a - 1) * 100))}%）。這一行最多只能寫到右邊的內容或頁面邊緣之前，請縮短文字或縮小字級。`,
  errNoFont: m => `找不到可用的字型來寫入「${m}」`,
  errScript: "這種文字（阿拉伯文、希伯來文、印地文等印度系文字、高棉文、緬甸文…）需要複雜排版，不支援改字；其他工具都可以正常使用。",
  okOriginal: "✓ 使用原本的字型，完全一致", okKept: (c, n) => `✓ 其他字使用原本的字型；「${c}」是用 ${n} 補上的，維持不變`, okOriginalOther: "✓ 使用原本的字型（部分字取自本文件裡另一份同名字型），完全一致", okNearby: f => `✓ 符號保留原樣；新打的字用本文件旁邊文字的字型「${f}」，與文件一致`, symbolBox: "符號（例如根號、分數線）：PDF 把它記成字母，所以框裡顯示字母。保留那個字母符號就不變，新打的字會用旁邊文字的字型。",
  okStandard: "✓ 使用 PDF 標準字型，完全一致", okCatalog: f => `✓ 使用網站提供的同一套開源字型「${f}」，完全一致`, okSame: "✓ 使用同名字型，完全一致",
  warnUserFile: (m, f) => `⚠ 原字型沒有「${m}」，這段將改用你選的字型檔，與原字型「${f}」不同`,
  warnFallback: (m, fb) => `⚠ 原字型沒有「${m}」，這段將改用${fb}，與原字型不同。`, warnMixed: (m, fb) => `⚠ 原字型沒有「${m}」：只有這幾個字改用${fb}，其他字維持原本的字型。`, fitSize: s => `縮小到 ${s} pt 放得下`,
  offerIntro: f => `想要完全一致，可以提供原字型「${f}」：`, useLocal: "用我電腦上的同名字型",
  localMissing: "你的電腦沒有安裝這個字型。", localDenied: "沒有取得讀取本機字型的權限，可在網址列左側的網站設定中允許「字型」。",
  pickFile: "選擇字型檔（.ttf / .otf / .ttc）", fontPrivacy: "字型只在你的瀏覽器裡使用，不會上傳。Windows 的字型在 C:\\Windows\\Fonts。",
  readingLocal: "讀取本機字型…", localAsk: "請在瀏覽器跳出的提示中允許使用本機字型…", localLoaded: n => `已載入本機字型：${n}`, localFailed: m => `讀取本機字型失敗：${m}`,
  readingFile: "讀取字型檔…", fileExact: n => `已載入字型「${n}」，與原字型相同`,
  fileMismatch: (n, f) => `已載入「${n}」，但與原字型「${f}」名稱不同，補出的字會標示為不一致`, fileFailed: m => `無法讀取這個字型檔：${m}`,
  downloadingFont: (n, mb) => `下載字型 ${n}（${mb} MB）…`, fontFailed: s => `字型下載失敗（${s}）`, planPending: "… 正在準備字型",
  suggest: l => `這個頁面也有${/^[A-Za-zÀ-ÿ]/.test(l) ? ` ${l} ` : l}版本。`, suggestYes: "切換", suggestNo: "不用了",
  fbOpen: "意見回饋", fbTitle: "意見回饋", fbIntro: "遇到問題或有建議嗎？寫信給我們，每封都會看。", fbWrite: "用郵件程式寫信", fbCopy: "複製信箱", fbCopied: "已複製", fbGithub: "在 GitHub 回報（需要帳號）", fbNote: "你的檔案不會離開你的裝置。要不要附上出問題的檔案由你決定，請勿寄送機密文件。", fbClose: "關閉", fbAsk: "發生了什麼事，或希望有什麼功能？", fbInfo: "以下資訊幫助我們找出問題（可以刪除）：",
  styleMatched: "已依原字型的風格與粗細，挑選最接近的免費字型，字級也已微調。", fauxBold: "原字型比較粗，已加粗筆畫補上粗細。", useOtherLocal: "用我電腦上的其他字型", otherLocalUse: "使用這個字型", otherLocalLoaded: n => `已改用電腦上的「${n}」（與原字型不同）。`, altFontsIntro: "想要更像：可以安裝這些免費字型，再按「用我電腦上的其他字型」選它：",
  lineMode: "整行編輯", lineModeHint: "把同一行被拆開的文字（例如中英文混排）合在一起改",
  paraMode: "整段自動重排", paraModeHint: "整段一起改，後面的行會自動重新排", paraInline: "整段編輯：文字會依段落寬度自動重排；拖右邊的拉桿可以改段落寬度。",
  scanPrompt: "這一頁是掃描的圖片，沒有文字。先辨識文字，之後點頁面上任何一行就能直接改。", scanLang: "辨識語言", scanRun: "辨識這一頁的文字", scanMixedPrompt: "這一頁有圖片。圖片裡的字（例如做成圖片的表格）也能改：先辨識，之後點那一行就能直接改。", scanMixedRun: "辨識圖片裡的文字", scanRedoPrompt: "這一頁的字不容易認。如果是其他語言，可以在這裡改選語言、重新辨識。", scanRedo: "重新辨識",
  scanLoading: "正在載入文字辨識（第一次比較久）…", scanProgress: (pct) => `正在辨識文字…${pct}%`,
  scanDone: (n) => `辨識到 ${n} 行。點任何一行就能改；辨識可能有錯字，改之前請先核對。`,
  scanNone: "這一頁沒有辨識到文字。", scanTurned: "這一頁原本是倒著或橫躺的，已自動轉正（按復原可以轉回去）。", scanLow: "這一頁的字不容易認（照片、字太小或掃描不清楚），錯字可能比較多。", scanLowLang: "如果這一頁是其他語言，請在「辨識語言」改選那種語言再試一次。", scanFailed: "文字辨識失敗，請再試一次。",
  scanNote: (style) => `新字用相近的字型寫（${style}），大小、位置、顏色照原字。`,
  scanSame: "改好後看起來和原本的字一樣。", scanSimilar: (c) => `「${c}」會用相近的字型寫，其他字和原本一樣。`,
  scanNoteLocal: (n) => `新字用你電腦上的「${n}」寫，大小、位置、顏色照原字。`, scanStyleLocal: "電腦上的字型…",
  scanStyle: "字型風格", scanStyleAuto: "自動（依原字判斷）", scanStyles: { sans: "黑體", serif: "明體", kai: "楷書" }, scanBold: "粗",
  scanApplied: "已改好。", scanInline: "掃描的一行：直接打新的字，套用時會擦掉原字、寫上新字。",
  scanAsk: (mb) => `這份檔案有些字是圖片，要讓這些字也能改嗎？${mb ? `（第一次需要下載約 ${mb} MB）` : ""}`, scanAskYes: "好", scanAskNo: "先不用",
  pushDown: "下方內容往下推", pushNone: "下方有空位，新的行直接寫進去，下方內容不會移動。", fullWidthOffer: (c) => `改用全形「${c}」（原字型有）`, pushInfo: pt => `這一行以下的內容會往下移 ${pt} pt。`,
  errPushOverflow: pt => `往下推會超出頁面底部 ${pt} pt。請減少行數，或取消「下方內容往下推」。`,
  errPushUnsupported: "這裡無法往下推（有圖片或文字跨在這一行上，或有字型無法原樣重寫）。可以取消「下方內容往下推」改為覆蓋。", errPushWhy: { image: "這一行上有圖片跨過去，下方內容沒辦法和它分開移動。", text: "這一行上有文字跨過去（例如旁邊一欄），下方內容沒辦法和它分開移動。", font: "下方有文字用的字型無法原樣重寫，所以不能搬動。", direction: "只有橫排文字可以把下方內容往下推。" },
  moveHint: "拖曳移動這段文字（Shift：只水平／垂直，Alt：不吸附）", moving: "正在移動…", moved: "已移動。按上一步可以還原。",
  resizeHint: "拖拉調整寬度，文字會自動換行",
  inlineHint: "直接在頁面上輸入。點框外或按 Ctrl+Enter 套用，Esc 取消。",
};

/** 編輯器的新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑） */
const annot: AnnotStrings = {
  modes: { edit: "改文字", text: "加文字", image: "圖片", sign: "簽名", highlight: "螢光筆", draw: "畫筆", shape: "形狀", whiteout: "白底遮蓋", redact: "塗黑" },
  hints: {
    edit: "點頁面上的任何文字就能修改。", text: "在頁面上點要加文字的位置。Ctrl+Enter 或點旁邊完成。",
    image: "先選圖片，再到頁面上點一下或拖拉出大小放置。", sign: "先做好簽名，再到頁面上點一下或拖拉出大小放置。",
    highlight: "拖拉框出要標記的範圍。", draw: "用滑鼠、手指或觸控筆在頁面上畫。", shape: "選一種形狀，在頁面上拖拉畫出來。",
    whiteout: "拖拉框出要用白色蓋住的範圍。", redact: "拖拉框出要塗黑的範圍。",
  },
  tools: "工具", color: "顏色", size: "字級", width: "粗細", bold: "粗體",
  pickImage: "選擇圖片", changeImage: "換一張圖片", sigDraw: "手寫", sigType: "打字", sigUpload: "上傳", sigClear: "清除", sigSaved: "已儲存", sigRemember: "記住這個簽名（只存在這台裝置的瀏覽器）", sigNoneSaved: "還沒有儲存的簽名。勾選「記住」後，放到頁面上的簽名會存在這裡。", sigUse: "使用這個簽名", sigForget: "刪除這個已儲存的簽名",
  shapes: { line: "直線", arrow: "箭頭", rect: "方框", ellipse: "圓形" }, shapeTip: "按住 Shift 可畫水平／垂直／45° 的線，或正方形、正圓。",
  font: "字型", fontAuto: "標準字型（Helvetica／思源黑體）", fontDoc: "這份 PDF 裡的字型", fontExact: "✓ 使用這份 PDF 裡的「{font}」，和原文完全一致。", fontSubst: "這份 PDF 裡的「{font}」沒有這些字：{missing}。這幾個字改用風格最接近的「{sub}」。", skippedChars: "已略過無法寫成 PDF 文字的字（例如表情符號）：{chars}", willSkip: "{chars} 無法寫成 PDF 文字（例如表情符號），會略過。",
  sigName: "輸入你的名字", sigReady: "到頁面上點一下或拖拉出大小放置。", needImage: "請先選擇圖片。", needSignature: "請先做好簽名。", noSignatureYet: "還沒有把簽名放到頁面上。仍要下載嗎？", sigPlaceHere: "放到這一頁的右下角（之後可用方向鍵移動）",
  whiteoutNote: "白底遮蓋只是蓋住，底下的文字仍可被複製；要真正刪除請用「塗黑」。",
  redactNote: "塗黑會永久刪除黑框底下的文字與圖片；碰到黑框的線條會整條刪除（例如穿過的表格框線）。", added: "已加入。", errImage: "這張圖片無法讀取。", deleteObj: "刪除", objHint: "拖曳移動・拉角落調整大小・按 Delete 鍵刪除",
};

/** 工具頁共用（合併、分割、整理…） */
const tools: ToolStrings = {
  goUnlock: "前往解除密碼", lockedTitle: (n) => `「${n}」有密碼保護`, lockedNote: "輸入開啟密碼即可繼續。只在這台裝置的瀏覽器解除，不會上傳。", cancel: "取消", dismiss: "關閉", handoffLost: "上一頁的檔案沒能帶過來，請重新選擇檔案。", noTextTitle: "找不到文字", ocrFirst: "先用 OCR 辨識文字", downloadAnyway: "仍要下載", reverseRange: (p, a, b) => `「${p}」會把第 ${a} 到 ${b} 頁倒過來排。`,
  chooseFiles: "選擇 PDF 檔案", chooseFile: "選擇 PDF 檔案", dropFiles: "或把多個 PDF 拖到這裡", dropFile: "或把 PDF 拖到這裡", addMore: "加入更多檔案", remove: "移除",
  pdfCount: n => `${n} 個 PDF`, pages: n => `${n} 頁`, processing: "處理中…", loading: "讀取檔案中…", done: "完成！", download: "下載 PDF", downloadAs: k => `下載 ${k}`,
  downloadZip: n => `下載 ${n} 個檔案（ZIP）`, startOver: "重新開始", dragHint: "拖曳可以調整順序。",
  errNotPdf: n => `「${n}」不是有效的 PDF 檔。`, errEmptyPdf: n => `「${n}」沒有任何頁面。`, errEncrypted: n => `「${n}」有密碼保護，請先解除密碼。`, errNoPages: "至少要保留一頁。", errOutOfMemory: "瀏覽器的記憶體不夠，處理不了這個檔案。請關掉其他分頁、重新整理後再試，或先把檔案分割成幾個小檔。",
  errNeedFiles: "請至少加入兩個 PDF 檔。", errBadRange: d => `頁面範圍看不懂：${d}`, errOutOfRange: (d, n) => `「${d}」超出頁數（這份檔案共 ${n} 頁）。`, errGeneric: m => `發生錯誤：${m}`,
  mergeTotalWarn: t => `合計 ${t} MB。檔案越大越吃記憶體，如果瀏覽器變慢或當掉，請分批合併。`, mergeTotalTooBig: (t, l) => `合計 ${t} MB，超過這台裝置一次能合併的 ${l} MB。請分成幾批合併，再把結果合併起來。`,
  runMerge: "合併 PDF", runSplit: "分割 PDF", runOrganize: "儲存 PDF", runRotate: "旋轉 PDF", runDelete: "刪除頁面",
  splitByRanges: "自訂範圍", splitEvery: "每一頁各存一個檔", rangesLabel: "頁面範圍（每個逗號分隔一個檔案）", rangesHint: n => `例如 ${rangeExample(n)}`,
  rotateLeft: "向左轉", rotateRight: "向右轉", rotateAllLeft: "全部向左", rotateAllRight: "全部向右",
  deletePage: "刪除", restorePage: "復原", moveEarlier: "往前移", moveLater: "往後移", movedTo: (k, n) => `移到第 ${k} 個（共 ${n} 個）。`, wasPage: n => `原第 ${n} 頁`, deleteHint: "點選要刪除的頁面。", deletingCount: (n, t) => `${t} 頁中將刪除 ${n} 頁`,
  keepOne: "至少要保留一頁。", resultMerged: p => `已合併成一份 ${p} 頁的 PDF。`, resultFiles: n => `已產生 ${n} 個檔案。`, resultPages: p => `產生的 PDF 共 ${p} 頁。`,
};

/** 轉換工具（圖片轉 PDF、PDF 轉圖片／Word／Excel） */
const convert: ConvertStrings = {
  orientFitNote: "每一頁都照圖片的形狀，方向跟著圖片，不用另外選。",
  chooseImages: "選擇圖片", dropImages: "或把 JPG、PNG 等圖片拖到這裡", imageNote: "JPG 照片原封不動放進 PDF，畫質不會變差。",
  pageSize: "頁面大小", sizeFit: "與圖片相同", sizeA4: "A4", sizeLetter: "Letter（美規）",
  orientation: "方向", orientAuto: "自動", orientPortrait: "直式", orientLandscape: "橫式",
  margin: "邊界", marginNone: "無", marginSmall: "小", marginBig: "大",
  runToPdf: "轉成 PDF", errNotImage: n => `「${n}」無法當成圖片讀取。`,
  format: "圖片格式", quality: "解析度", qNormal: "一般（96 dpi）", qHigh: "高（150 dpi）", qMax: "非常高（300 dpi）",
  pagesLabel: "頁面（留空＝全部）", runToImages: "轉成圖片", resultImages: n => `已產生 ${n} 張圖片。`, progress: (i, n) => `處理中… ${i} / ${n}`,
  runToWord: "轉成 Word", wordNote: "最適合文字型 PDF。有框線的表格會轉成 Word 表格；其他文字會重新排成可編輯的段落，所以沒有框線的表格、多欄版面可能和原本不同。", resultWord: p => `已把 ${p} 頁轉成 Word 文件。`, warnNoText: "這看起來是掃描檔。頁面圖片已放進文件，但文字無法編輯。",
  runToExcel: "轉成 Excel", excelNote: "最適合文字型 PDF，例如報表、對帳單、日記帳、分類帳。欄位依框線或文字的對齊方式判斷；金額會轉成數字，可以直接加總。", sheetMode: "工作表", sheetSingle: "全部頁面放同一個工作表", sheetPerPage: "每頁一個工作表", pageSheet: "第 {n} 頁", resultExcel: (p, r) => `已把 ${p} 頁轉成 Excel（共 ${r} 列）。`, warnNoTextExcel: "這看起來是掃描檔。請先用「OCR 文字辨識」辨識文字，再轉成 Excel。",
};

/** 處理工具（壓縮、浮水印、頁碼、加密、解除密碼） */
const process: ProcessStrings = {
  level: "壓縮程度", levelLow: "輕度：畫質最好", levelMedium: "建議：畫質佳、檔案小很多", levelHigh: "強力：檔案最小", runCompress: "壓縮 PDF",
  compressProgress: (p, i, n) => n > 1 ? `壓縮第 ${i}／${n} 個檔案… ${p}%` : `壓縮中… ${p}%`, compressCancel: "取消", compressCancelled: "已取消壓縮，沒有產生檔案。", resultCompressed: (b, a, p) => `從 ${b} 縮小到 ${a}（−${p}%）。`, resultNoGain: "這份 PDF 已經壓縮得很好，檔案沒有再變小。", noGainTitle: "檔案沒有變小", littleGainTitle: "檔案幾乎沒有變小",
  wmText: "浮水印文字", wmDefault: "機密", wmUseImage: "改用圖片", wmImage: "圖片", wmSize: "大小", wmOpacity: "透明度", wmAngle: "角度", wmColor: "顏色",
  position: "位置", posCenter: "中間", posTile: "整頁重複", posTopLeft: "左上", posTopCenter: "上方中間", posTopRight: "右上",
  posBottomLeft: "左下", posBottomCenter: "下方中間", posBottomRight: "右下", runWatermark: "加上浮水印", errNoWatermark: "請輸入文字或選擇圖片。",
  wmFont: "字型", fontSans: "黑體", fontSerif: "明體", fontKai: "楷體", fontMono: "等寬", wmBold: "粗體", wmItalic: "斜體", wmFontSize: "字級", posLeft: "左側中間", posRight: "右側中間", wmGapX: "水平間距", wmGapY: "垂直間距", wmStagger: "隔行錯開", wmDragHint: "也可以直接在預覽圖上拖曳浮水印，放到任何位置。",
  pnFormat: "格式", pnStart: "起始號碼", pnSize: "字級", pnSkipFirst: "第一頁（封面）不加", runNumbers: "加上頁碼",
  password: "密碼", confirm: "再輸入一次", mismatch: "兩次輸入的密碼不一樣。", badChars: "密碼不能包含逗號。", allowPrint: "允許列印", allowCopy: "允許複製文字", allowEdit: "允許編輯",
  runProtect: "加密 PDF", protectNote: "請記好密碼，忘記了就無法找回。",
  unlockPassword: "密碼", runUnlock: "解除密碼", errBadPassword: "密碼不正確。", errNotEncrypted: "這份 PDF 沒有密碼保護。", noPasswordNeeded: "這個檔案不用密碼就能開啟，會直接移除它的使用限制。",
};

/** 第三批工具（裁切、調整尺寸、擷取、文件資訊、修復、表單、比較、OCR、憑證簽章） */
const more: MoreStrings = {
  noScaleNote: "內容維持原本大小，超出新頁面的部分會被切掉。",
  cropModeMargins: "每頁裁掉相同的邊距", cropModeAuto: "自動裁掉每頁的白邊", top: "上", right: "右", bottom: "下", left: "左", unitMm: "公釐",
  detect: "從這一頁偵測", padding: "保留邊框（公釐）", previewPage: "預覽頁面", runCrop: "裁切 PDF",
  cropNote: "裁切只是隱藏框外的範圍，內容並沒有刪除。要永久刪除內容，請用「塗黑 PDF」。",
  errCropTooSmall: "這樣頁面剩下的範圍太小了，請把邊距調小。", errNothingToCrop: "沒有找到可以裁掉的白邊。",
  resultCropped: n => `已裁切 ${n} 頁。`,
  paper: "紙張大小", custom: "自訂", width: "寬（公釐）", height: "高（公釐）", orientation: "方向", oriAuto: "跟著每頁原本的方向", portrait: "直式", landscape: "橫式",
  scaleFit: "內容等比例縮放，放進新的紙張", runResize: "調整頁面尺寸", resultResized: (n, p) => `已把 ${n} 頁改成 ${p}。`,
  extractHint: "點選要放進新 PDF 的頁面。", selected: (n, t) => `已選 ${n} 頁（共 ${t} 頁）`, selectAll: "全選", selectNone: "清除",
  separate: "每個選取的頁面各存成一個 PDF", runExtract: "擷取頁面", errPickPages: "請至少選一頁。",
  fTitle: "標題", fAuthor: "作者", fSubject: "主旨", fKeywords: "關鍵字", fCreator: "建立程式", fProducer: "PDF 產生程式", created: "建立時間", modified: "修改時間",
  hiddenTitle: "這份檔案裡的隱藏資訊", hidXmp: "XMP 中繼資料（文件資訊的另一份副本）", hidAttachments: n => `${n} 個附加檔案`,
  hidScripts: "JavaScript 程式", hidPrivate: "應用程式私有資料或頁面縮圖", hidComments: n => `${n} 個註解或螢光標記`, hidNone: "沒有找到隱藏資訊。",
  removeTitle: "移除", rmMetadata: "所有文件資訊與日期（標題、作者…）", rmAttachments: "附加檔案", rmScripts: "JavaScript 程式", rmPrivate: "應用程式私有資料與縮圖", rmComments: "註解與螢光標記",
  runMeta: "儲存 PDF", metaNote: "整份檔案會重新寫過，舊的資訊不會殘留在檔案裡。", resultMeta: "已用新的文件資訊儲存。",
  runRepair: "修復 PDF", repairIntro: "重建損壞的檔案結構並另存一份乾淨的檔案。適用於打不開、頁面空白或一直顯示錯誤的 PDF。",
  resultRepaired: p => `已修復：損壞的結構已重建，救回 ${p} 頁。`,
  resultHealthy: p => `沒有發現損壞。檔案（${p} 頁）已整理並重新儲存。`,
  badPages: l => `這幾頁讀不到內容，可能會是空白：${l}`, errRepair: "這個檔案損壞太嚴重無法修復，或者它不是 PDF。", repairLostTitle: "檔案修好了，但有些內容救不回來", lostPages: l => `第 ${l} 頁的內容已經不在檔案裡，以空白頁保留。`,
  batchHint: "可以再加入更多檔案，一次全部壓縮。", runCompressAll: n => `壓縮 ${n} 個 PDF`,
  resultBatch: (n, b, a, p) => `已壓縮 ${n} 個檔案：${b} → ${a}（−${p}%）。`,
  badDate: (l, f) => `「${l}」不是有效的日期，請照 ${f.toUpperCase()} 的格式填。`, dateExample: (d) => `例如 ${d}`, multiHint: "可以複選的清單：按住 Ctrl（Mac 是 ⌘）再點選項。",
  formCount: n => `共有 ${n} 個可填欄位，點欄位就能輸入。`, noFields: "這份 PDF 沒有可填寫的表單欄位。", noFieldsHint: "仍然可以用編輯器的「加文字」在頁面任何位置打字。", noFieldsLink: "開啟編輯 PDF", flatten: "平面化表單（填好的內容變成頁面的一部分，之後不能再改）", runFill: "儲存填好的 PDF", resultFilled: "填好的 PDF 已完成。", sigField: "簽名欄位：請用「簽署 PDF」簽名",
  cmpOld: "原始版本", cmpNew: "新版本", cmpChooseOld: "選擇原始 PDF", cmpChooseNew: "選擇新版本", cmpWorking: "比較中…", cmpIdentical: "兩份文件的文字沒有差異。", cmpSummary: (a, r, c) => `新增 ${a} 處、刪除 ${r} 處、修改 ${c} 處`, cmpAdded: "新增", cmpRemoved: "刪除", cmpChanged: "修改", cmpDownload: "下載加上標記的檔案（ZIP）", cmpNote: "比較的是文字。只有圖片或版面不同的地方不會被找出來。", cmpNoText: "其中一份檔案沒有文字（可能是掃描檔），無法比較。請先用 OCR 辨識文字。", cmpAgain: "比較其他檔案",
  ocrLangs: "文件使用的語言", ocrLangHint: "只勾選文件裡有的語言，每多一種要多下載 1–2 MB，也會比較慢。", ocrSkipText: "略過已經有文字的頁面", ocrSaveText: "另外把辨識出的文字存成 .txt 檔", runOcr: "辨識文字", ocrLoading: "正在載入 OCR 引擎…", ocrProgress: (i, n, p) => `正在辨識第 ${i} / ${n} 頁… ${p}%`, ocrDone: n => `已辨識 ${n} 頁的文字，現在可以搜尋和複製了。`, ocrNothing: "每一頁都已經有文字，不需要辨識。", ocrNoLang: "請至少選一種語言。", ocrCancel: "取消", ocrCancelled: "已取消辨識，沒有產生檔案。", ocrFailed: "OCR 引擎載入失敗，請檢查網路後再試一次。", ocrNote: "辨識在你的裝置上進行，頁數多會需要一些時間。", ocrNoTextFound: "辨識不到任何文字。請確認掃描清楚，並選對語言。",
  dsCert: "憑證檔（.p12／.pfx）", dsPassword: "憑證密碼", dsReason: "簽署原因（選填）", dsLocation: "地點（選填）", dsVisible: "在最後一頁右下角顯示簽章資訊", dsRun: "數位簽署", dsNote: "憑證和密碼只在你的瀏覽器裡使用，不會上傳。自然人憑證、工商憑證這類 IC 卡憑證網頁無法讀取，請使用可匯出的 .p12／.pfx 憑證檔。", dsNeedCert: "請先選擇憑證檔。", dsDone: n => `已用「${n}」的憑證完成數位簽章。簽章後若再修改檔案（包括用其他工具處理），簽章就會失效。`, dsSelfSigned: "這是自簽憑證：Acrobat 會顯示「簽署者身分不明」，但仍能確認文件在簽署後沒有被修改。", dsBadPassword: "憑證密碼錯誤。", dsBadCert: "這不是有效的 .p12／.pfx 憑證檔。", dsNoKey: "憑證檔裡沒有私鑰（可能只匯出了公開憑證），無法簽章。", dsUnsupportedKey: "這張憑證的金鑰類型還不支援。支援 RSA 與 ECC（P-256、P-384、P-521）金鑰。", dsNotForSigning: "這張憑證不能用來簽章（用途只限加密等）。請改用簽章用的憑證。", dsAlready: "這份 PDF 已經有數位簽章，再簽一次會讓原本的簽章失效，所以不能再簽。", dsTooBig: "憑證鏈太長，簽章放不下。", dsExpired: (a, b) => `憑證目前不在有效期間內（有效期間 ${a} 至 ${b}）。`, dsStampTitle: "數位簽章", dsStampBy: n => `簽署者：${n}`, dsStampDate: d => `時間：${d}`, dsStampReason: r => `原因：${r}`,
  ocrQuality: "辨識品質", ocrFast: "快速（下載小）", ocrBest: "精準（較慢，第一次約下載 30 MB）", ocrQualityHint: "精準模式用 PaddleOCR 辨識，中日文、表單、掃描品質差的文件錯字少很多。只有第一次要下載，之後從瀏覽器快取讀取。韓文改用專門的韓文模型（第一次約 20 MB）；韓文和中文或日文一起選時，兩個模型一起用、每一行合併結果（第一次約 38 MB）。", previewLoading: "預覽載入中…", ocrRotate: "先把頁面轉正", rotNone: "已經是正的", rotRight: "向右轉 90°", rot180: "轉 180°", rotLeft: "向左轉 90°", ocrRotateHint: "倒著或橫躺的頁面會自動轉正；這裡是整份一起轉。看預覽確認文字是正的再開始；存出的 PDF 也會是轉正後的方向。", ocrTurned: p => `第 ${p} 頁原本是倒著或橫躺的，已自動轉正再辨識（存出的 PDF 也是轉正的）。`, ocrLowQuality: p => `第 ${p} 頁的字不容易認（照片、字太小或掃描不清楚），結果可能有不少錯字。`, ocrTryBest: "可以改用「精準」再試一次。", ocrLowTitle: "完成了，但有些頁面可能不準",
};

export default define("zh-TW", { ui, annot, tools, convert, process, more });
