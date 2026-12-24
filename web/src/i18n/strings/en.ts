// 介面文字：英文。新增字串時九個語言的檔都要補（types.ts 加欄位後，tsc 會指出缺漏）。
// 每一頁只載入自己語言的這一份（scripts/gen-pages.mjs）。頁面上的說明文章、FAQ、隱私權與條款在 scripts/i18n/。
import { define } from "../index";
import { rangeExample } from "../range-example";
import type { AnnotStrings, ConvertStrings, MoreStrings, ProcessStrings, ToolStrings, UIStrings } from "../types";

/** 編輯器與每一頁共用 */
const ui: UIStrings = {
  title: "Edit PDF Text", tagline: "Free · No upload · Keeps the original font",
  dropTitle: "Drop a PDF here, or", choose: "Choose PDF", dropNote: n => `Your file is processed only in your browser and never uploaded. Max ${n} MB.`,
  openOther: "Open another file", download: "Download PDF", undo: "Undo", redo: "Redo", prevPage: "Previous page", nextPage: "Next page", pageLabel: "Page",
  zoomIn: "Zoom in", zoomOut: "Zoom out", fitWidth: "Fit width (Ctrl+0)", pgRotL: "Rotate left", pgRotR: "Rotate right", pgInsert: "Insert a blank page after this one", pgDelete: "Delete page", pgMoveHint: "Drag thumbnails to reorder pages", pgLastPage: "A PDF needs at least one page.",
  find: "Find (Ctrl+F)", findPh: "Find in document", replacePh: "Replace with", replaceOne: "Replace", replaceAll: "Replace all", findNone: "No results", findPrev: "Previous (Shift+Enter)", findNext: "Next (Enter)", findClose: "Close (Esc)", findCount: (i, n) => `${i} of ${n}`, searching: (p, n) => `Searching page ${p} of ${n}…`, replacing: (i, n) => `Replacing ${i} of ${n}…`, replacedAll: (ok, failed) => `Replaced ${ok}.` + (failed ? ` ${failed} could not be replaced (the new text doesn’t fit or a font is missing) — they’re left as they were.` : ""), spacedSameCount: "Letter-spaced text where each character stands on its own can only be replaced with the same number of characters.", crossLineNeedsPara: "Matches that run across a line break can only be replaced with “Reflow paragraphs” turned on.",
  keys: "Keyboard shortcuts (?)", keyDesc: { undo: "Undo", redo: "Redo", find: "Find", replace: "Find and replace", zoom: "Zoom in / out", fit: "Fit width", page: "Previous / next page", pageEnds: "First / last page", tools: "Switch tool (in toolbar order)", delete: "Delete the selected item", nudge: "Move the selected item (Shift: 10 pt)", escape: "Back to Edit text / deselect", help: "Show this list" },
  blocks: "Text blocks", pagesTab: "Pages", search: "Search text…", editTitle: "Edit text", editHint: "Click any outlined text on the page, or find it in the Text blocks tab.",
  text: "Text", size: "Font size", textColor: "Text color", bgColor: "Background (auto-detected)", range: "Area to replace (pt)", reset: "Reset",
  left: "Left", top: "Top", right: "Right", bottom: "Bottom", apply: "Apply change",
  editBlock: t => `Edit “${t}”`,
  noMatch: "No matching text", noTextOnPage: "No editable text on this page",
  opening: n => `Opening ${n}…`, opened: (n, p) => `Opened ${n} (${p} page${p === 1 ? "" : "s"})`,
  scanned: below => `This PDF is a scan (just images of pages). Click “Recognize text on this page” ${below ? "below the page" : "on the right"}, then click any line to change it.`,
  noEditable: "No text to edit was found (the pages may be blank). You can still add text, images or a signature.",
  tooLarge: (mb, n) => `File is too large (${mb} MB). The limit is ${n} MB.`, appliedFirst: "Your last change was applied first.", carriedNoUndo: "Your file and changes came along to this language. Steps from before the switch can’t be undone here with “Undo”.", discardUnapplied: "Your change to this text hasn’t been applied yet. Switching will discard it. Continue?", unappliedLeave: "The change to this text hasn’t been applied yet, so the file won’t include it. Continue anyway?", leaveUnsaved: "You have changes you haven’t downloaded. Leaving this page will discard them. Leave anyway?", unsaved: "You have changes you haven’t downloaded. Opening a new file will discard them. Continue?", unsavedKept: "Kept the current file because it has changes you haven’t downloaded. Download first, or choose the new file again to discard them.", tryRepair: "Try “Repair PDF”", noTextHint: "This page has no text to change. To add text, use “Add text” in the toolbar.",
  loadingPage: "Loading page…", zooming: "Zooming…", applying: "Applying…", applied: "Change applied", appliedFallback: "Change applied (some text uses a substitute font)", appliedWrapped: n => `The text was wider than the page, so it was wrapped onto ${n} lines. To keep it on one line, undo and choose a smaller font size.`,
  undoing: "Undoing…", redoing: "Redoing…", generating: "Creating PDF…", downloaded: "Downloaded",
  errEmpty: "Text can’t be empty", willDelete: "ⓘ Applying with no text deletes this text from the page.", errSize: "Font size must be greater than 0", errColor: "Colors must look like #FF0000",
  errRange: "Invalid area (right must be greater than left, bottom greater than top)", errOverflowHeight: x => `Multiple lines need more room: increase “Bottom” by ${x} pt.`, overlapWarn: t => `⚠ The area now covers “${t}” below. That text will be deleted — PDFs don’t push content down like a word processor.`,
  errOpen: m => `Couldn’t open the file: ${m}`, errApply: m => `Couldn’t apply the change: ${m}`,
  errEncrypted: "This PDF is password-protected and can’t be edited.", errNotPdf: "This isn’t a valid PDF file.", errNoPages: "This PDF has no pages.", errOutOfMemory: "Your browser ran out of memory processing this file. Close other tabs, reload the page and try again, or split the file into smaller parts first.",
  errOverflow: (w, a) => `The new text is about ${Math.max(1, Math.round((w / a - 1) * 100))}% too long for the area. Shorten it, widen the area or use a smaller size.`,
  errOverflowBlocked: (w, a) => `The new text is about ${Math.max(1, Math.round((w / a - 1) * 100))}% too long for this line, which can’t extend into the content on its right or past the page margin. Shorten it or use a smaller size.`,
  errNoFont: m => `No font available to write “${m}”.`,
  errScript: "Editing text in this script (Arabic, Hebrew, Hindi and other Indic scripts, Khmer, Myanmar…) isn’t supported (it needs complex text layout). The other tools work normally.",
  okOriginal: "✓ Uses the original font — identical", okKept: (c, n) => `(“${c}” was filled in earlier with ${n} and stays that way)`, okOriginalOther: "✓ Uses the original font (some characters from another copy of it in this file) — identical", okNearby: f => `✓ The symbol stays as it is; new characters use “${f}”, the font of the text next to it in this document`, symbolBox: "Symbol (e.g. a root sign or fraction bar). The PDF stores it as a letter, so the box shows a letter. Keep that letter to keep the symbol; new characters use the font of the nearby text.",
  okStandard: "✓ Uses the standard PDF font — identical", okCatalog: f => `✓ Uses the same open-source font “${f}” provided by this site — identical`, okSame: "✓ Uses a font with the same name — identical",
  warnUserFile: (m, f) => `⚠ The original font has no “${m}”. This line will use the font file you chose, which differs from “${f}”.`,
  warnFallback: (m, fb) => `⚠ The original font has no “${m}”. This line will use ${fb}, which looks different from the original.`, warnMixed: (m, fb) => `⚠ The original font has no “${m}”. Only these characters use ${fb}; everything else keeps its original font.`, fitSize: s => `Shrink to ${s} pt to fit`,
  offerIntro: f => `For an identical result, provide the original font “${f}”:`, useLocal: "Use the same font from my computer",
  localMissing: "This font isn’t installed on your computer.", localDenied: "Font access wasn’t allowed. You can allow “Fonts” in the site settings next to the address bar.",
  pickFile: "Choose a font file (.ttf / .otf / .ttc)", fontPrivacy: "Fonts are used only in your browser and never uploaded.",
  readingLocal: "Reading local fonts…", localAsk: "Allow access to local fonts in the browser prompt to continue…", localLoaded: n => `Loaded local font: ${n}`, localFailed: m => `Couldn’t read local fonts: ${m}`,
  readingFile: "Reading font file…", fileExact: n => `Loaded “${n}” — same as the original font`,
  fileMismatch: (n, f) => `Loaded “${n}”, but its name differs from “${f}”. Text written with it will be marked as different.`, fileFailed: m => `Couldn’t read this font file: ${m}`,
  downloadingFont: (n, mb) => `Downloading font ${n} (${mb} MB)…`, fontFailed: s => `Font download failed (${s})`, planPending: "… Checking the font",
  suggest: l => `This page is also available in ${l}.`, suggestYes: "Switch", suggestNo: "No thanks",
  fbOpen: "Feedback", fbTitle: "Send feedback", fbIntro: "Found a problem or have an idea? Email us — we read every message.", fbWrite: "Write an email", fbCopy: "Copy address", fbCopied: "Copied", fbGithub: "Report on GitHub (needs an account)", fbNote: "Your files never leave your device. If you want to attach a file that shows the problem, that’s your choice — please don’t send confidential documents.", fbClose: "Close", fbAsk: "What happened, or what would you like?", fbInfo: "Details that help us find the problem (you can delete them):",
  styleMatched: "Picked the free font closest to the original's style and weight, and fine-tuned the size.", fauxBold: "The original is heavier, so the strokes were thickened to match.", useOtherLocal: "Use another font on my computer", otherLocalUse: "Use this font", otherLocalLoaded: n => `Using “${n}” from your computer (not the original font).`, altFontsIntro: "For a closer match, install one of these free fonts, then choose it with “Use another font on my computer”:",
  lineMode: "Edit whole lines", lineModeHint: "Join pieces of the same line (e.g. mixed Chinese/English) into one block",
  paraMode: "Reflow paragraphs", paraModeHint: "Edit a whole paragraph; the following lines re-wrap automatically", paraInline: "Paragraph: lines re-wrap to the paragraph width. Drag the right handle to change the width.",
  scanPrompt: "This page is a scanned image with no text. Recognize the text first, then click any line on the page to change it.", scanLang: "Language", scanRun: "Recognize text on this page", scanMixedPrompt: "This page has images. Text inside them (such as tables saved as pictures) can be changed too: recognize it first, then click a line to edit it.", scanMixedRun: "Recognize text in images", scanRedoPrompt: "The text on this page was hard to read. If it is in another language, choose it here and recognize again.", scanRedo: "Recognize again",
  scanLoading: "Loading text recognition (first time takes a little longer)…", scanProgress: (pct) => `Recognizing text… ${pct}%`,
  scanDone: (n) => `Found ${n} line${n === 1 ? "" : "s"}. Click a line to change it. Recognition can make mistakes, so check the text before you edit.`,
  scanNone: "No text was found on this page.", scanTurned: "This page was upside down or on its side, so it was turned upright (undo puts it back).", scanLow: "The text was hard to read (a photo, small print or a poor scan), so expect mistakes.", scanLowLang: "If this page is in another language, choose it under the recognition language and try again.", scanFailed: "Text recognition failed. Please try again.",
  scanNote: (style) => `New text uses a similar font (${style}). Size, position and color follow the original letters.`,
  scanSame: "The new text will look just like the original.", scanSimilar: (c) => `“${c}” will use a similar font. Everything else looks just like the original.`,
  scanNoteLocal: (n) => `New text uses “${n}” from this computer. Size, position and color follow the original letters.`, scanStyleLocal: "A font on this computer…",
  scanStyle: "Font style", scanStyleAuto: "Automatic (match the original)", scanStyles: { sans: "Sans-serif", serif: "Serif", kai: "Kai (brush)" }, scanBold: "bold",
  scanApplied: "Changed.", scanInline: "Scanned line: type the new text; the old letters are erased when you apply.",
  scanAsk: (mb) => `Some text in this file is part of an image. Make it editable too?${mb ? ` (the first time downloads about ${mb} MB)` : ""}`, scanAskYes: "Yes", scanAskNo: "Not now",
  pushDown: "Push the content below down", pushNone: "There’s empty space below, so the new lines go there; nothing below moves.", fullWidthOffer: (c) => `Use full-width “${c}” (the original font has it)`, pushInfo: pt => `Everything below this line will move down ${pt} pt.`,
  errPushOverflow: pt => `Pushing down would run ${pt} pt past the bottom of the page. Remove a line or untick “Push the content below down”.`,
  errPushUnsupported: "This page can’t be pushed down here (an image or text block crosses the line, or a font can’t be rewritten). Untick “Push the content below down” to overwrite instead.", errPushWhy: { image: "An image crosses this line, so the content below can’t be moved apart from it.", text: "A text block crosses this line (for example, a side column), so the content below can’t be moved apart from it.", font: "Some text below uses a font that can’t be rewritten exactly, so it can’t be moved.", direction: "Only horizontal text can push the content below down." },
  moveHint: "Drag to move this text (Shift: straight, Alt: no snapping)", moving: "Moving…", moved: "Moved. Undo puts it back.",
  resizeHint: "Drag to change the width; text wraps automatically",
  inlineHint: "Type right on the page. Click outside or press Ctrl+Enter to apply, Esc to cancel.",
};

/** 編輯器的新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑） */
const annot: AnnotStrings = {
  modes: { edit: "Edit text", text: "Add text", image: "Image", sign: "Sign", highlight: "Highlight", draw: "Draw", shape: "Shapes", whiteout: "White-out", redact: "Redact" },
  hints: {
    edit: "Click any text on the page to edit it.", text: "Click on the page where you want to add text. Ctrl+Enter or click outside to finish.",
    image: "Choose an image, then click or drag on the page to place it.", sign: "Create your signature, then click or drag on the page to place it.",
    highlight: "Drag over the area you want to highlight.", draw: "Draw on the page with your mouse, finger or pen.", shape: "Pick a shape, then drag on the page to draw it.",
    whiteout: "Drag over the area you want to cover with white.", redact: "Drag over the area you want to black out.",
  },
  tools: "Tools", color: "Color", size: "Font size", width: "Line width", bold: "Bold",
  pickImage: "Choose image", changeImage: "Change image", sigDraw: "Draw", sigType: "Type", sigUpload: "Upload", sigClear: "Clear", sigSaved: "Saved", sigRemember: "Remember this signature (stored only in this browser)", sigNoneSaved: "No saved signatures yet. Signatures you place are saved here when “Remember” is ticked.", sigUse: "Use this signature", sigForget: "Delete saved signature",
  shapes: { line: "Line", arrow: "Arrow", rect: "Rectangle", ellipse: "Ellipse" }, shapeTip: "Hold Shift for straight angles or a perfect square/circle.",
  font: "Font", fontAuto: "Standard (Helvetica / Noto Sans)", fontDoc: "Fonts in this PDF", fontExact: "✓ Uses “{font}” from this PDF — identical to the original text.", fontSubst: "“{font}” in this PDF doesn’t have: {missing}. Those characters use {sub}, the closest match in style.", skippedChars: "Skipped characters that can’t be written as PDF text (such as emoji): {chars}", willSkip: "{chars} can’t be written as PDF text (such as emoji) and will be left out.",
  sigName: "Type your name", sigReady: "Now click or drag on the page to place it.", needImage: "Choose an image first.", needSignature: "Create your signature first.", noSignatureYet: "You haven’t placed a signature on the page yet. Download anyway?", sigPlaceHere: "Place at the bottom right of this page (then move it with the arrow keys)",
  whiteoutNote: "White-out only covers what’s underneath — the text can still be copied. Use Redact to delete it for good.",
  redactNote: "Redact permanently deletes the text and images under the black box. Any line it touches is deleted in full (for example a table border running through it).", added: "Added.", errImage: "This image can’t be read.", deleteObj: "Delete", objHint: "Drag to move · drag a corner to resize · Delete key removes it",
};

/** 工具頁共用（合併、分割、整理…） */
const tools: ToolStrings = {
  goUnlock: "Remove the password", lockedTitle: (n) => `“${n}” is password-protected`, lockedNote: "Enter the password to open it. It is removed only in this browser; nothing is uploaded.", cancel: "Cancel", dismiss: "Close", handoffLost: "The file couldn’t be brought over from the last page. Please choose it again.", noTextTitle: "No text found", ocrFirst: "Recognize text with OCR", downloadAnyway: "Download anyway", reverseRange: (p, a, b) => `“${p}” gives pages ${a} to ${b} in reverse order.`,
  chooseFiles: "Choose PDF files", chooseFile: "Choose PDF file", dropFiles: "or drop PDFs here", dropFile: "or drop a PDF here", addMore: "Add more files", remove: "Remove",
  pdfCount: n => `${n} PDF${n === 1 ? "" : "s"}`, pages: n => `${n} page${n === 1 ? "" : "s"}`, processing: "Working…", loading: "Reading file…", done: "Done!", download: "Download PDF", downloadAs: k => `Download ${k}`,
  downloadZip: n => `Download ${n} files (ZIP)`, startOver: "Start over", dragHint: "Drag to reorder.",
  errNotPdf: n => `“${n}” isn’t a valid PDF.`, errEmptyPdf: n => `“${n}” has no pages.`, errEncrypted: n => `“${n}” is password-protected. Unlock it first.`, errNoPages: "Keep at least one page.", errOutOfMemory: "Your browser ran out of memory processing this file. Close other tabs, reload the page and try again, or split the file into smaller parts first.",
  errNeedFiles: "Add at least two PDF files.", errBadRange: d => `Can’t read the page range: ${d}`, errOutOfRange: (d, n) => `“${d}” is beyond the last page (this file has ${n} page${n === 1 ? "" : "s"}).`, errGeneric: m => `Something went wrong: ${m}`,
  mergeTotalWarn: t => `Total ${t} MB. Large merges use a lot of memory; if the browser slows down or crashes, merge in smaller batches.`, mergeTotalTooBig: (t, l) => `Total ${t} MB is more than this device can merge at once (${l} MB). Merge in smaller batches, then merge the results.`,
  runMerge: "Merge PDF", runSplit: "Split PDF", runOrganize: "Save PDF", runRotate: "Rotate PDF", runDelete: "Delete pages",
  splitByRanges: "Custom ranges", splitEvery: "Every page as its own file", rangesLabel: "Page ranges (each comma = one file)", rangesHint: n => `For example ${rangeExample(n)}`,
  rotateLeft: "Rotate left", rotateRight: "Rotate right", rotateAllLeft: "All left", rotateAllRight: "All right",
  deletePage: "Delete", restorePage: "Restore", moveEarlier: "Move earlier", moveLater: "Move later", movedTo: (k, n) => `Now ${k} of ${n}.`, wasPage: n => `was p. ${n}`, deleteHint: "Click the pages you want to remove.", deletingCount: (n, t) => `${n} of ${t} pages will be removed`,
  keepOne: "Keep at least one page.", resultMerged: p => `Merged into one PDF with ${p} page${p === 1 ? "" : "s"}.`, resultFiles: n => `Created ${n} file${n === 1 ? "" : "s"}.`, resultPages: p => `The resulting PDF has ${p} page${p === 1 ? "" : "s"}.`,
};

/** 轉換工具（圖片轉 PDF、PDF 轉圖片／Word／Excel） */
const convert: ConvertStrings = {
  orientFitNote: "Each page takes the shape of its image, so the orientation follows the image.",
  chooseImages: "Choose images", dropImages: "or drop JPG, PNG or other images here", imageNote: "JPG photos are placed as-is, with no quality loss.",
  pageSize: "Page size", sizeFit: "Same as image", sizeA4: "A4", sizeLetter: "US Letter",
  orientation: "Orientation", orientAuto: "Automatic", orientPortrait: "Portrait", orientLandscape: "Landscape",
  margin: "Margin", marginNone: "None", marginSmall: "Small", marginBig: "Large",
  runToPdf: "Convert to PDF", errNotImage: n => `“${n}” can’t be read as an image.`,
  format: "Image format", quality: "Resolution", qNormal: "Normal (96 dpi)", qHigh: "High (150 dpi)", qMax: "Very high (300 dpi)",
  pagesLabel: "Pages (leave blank for all)", runToImages: "Convert to images", resultImages: n => `Created ${n} image${n === 1 ? "" : "s"}.`, progress: (i, n) => `Working… ${i} / ${n}`,
  runToWord: "Convert to Word", wordNote: "Works best with text-based PDFs. Tables with ruled borders become real Word tables; other text is re-flowed into editable paragraphs, so borderless tables and multi-column layouts may look different.", resultWord: p => `Created a Word document from ${p} page${p === 1 ? "" : "s"}.`, warnNoText: "This looks like a scanned PDF. The page images were included, but the text can’t be edited.",
  runToExcel: "Convert to Excel", excelNote: "Works best with text-based PDFs such as reports, statements and ledgers. Columns are found from ruled lines or from how the text lines up; amounts become real numbers you can add up.", sheetMode: "Worksheets", sheetSingle: "All pages in one sheet", sheetPerPage: "One sheet per page", pageSheet: "Page {n}", resultExcel: (p, r) => `Converted ${p} page${p === 1 ? "" : "s"} to Excel (${r} rows).`, warnNoTextExcel: "This looks like a scanned PDF. Run OCR on it first, then convert it to Excel.",
};

/** 處理工具（壓縮、浮水印、頁碼、加密、解除密碼） */
const process: ProcessStrings = {
  level: "Compression level", levelLow: "Light — best quality", levelMedium: "Recommended — good quality, much smaller", levelHigh: "Strong — smallest file", runCompress: "Compress PDF",
  compressProgress: (p, i, n) => n > 1 ? `Compressing file ${i} of ${n}… ${p}%` : `Compressing… ${p}%`, compressCancel: "Cancel", compressCancelled: "Compression cancelled. No file was created.", resultCompressed: (b, a, p) => `Reduced from ${b} to ${a} (−${p}%).`, resultNoGain: "This PDF is already well compressed, so the file wasn’t made smaller.", noGainTitle: "The file didn’t get smaller", littleGainTitle: "The file barely got smaller",
  wmText: "Watermark text", wmDefault: "CONFIDENTIAL", wmUseImage: "Use an image instead", wmImage: "Image", wmSize: "Size", wmOpacity: "Opacity", wmAngle: "Angle", wmColor: "Color",
  position: "Position", posCenter: "Center", posTile: "Repeat across page", posTopLeft: "Top left", posTopCenter: "Top center", posTopRight: "Top right",
  posBottomLeft: "Bottom left", posBottomCenter: "Bottom center", posBottomRight: "Bottom right", runWatermark: "Add watermark", errNoWatermark: "Enter text or choose an image.",
  wmFont: "Font", fontSans: "Sans-serif", fontSerif: "Serif", fontKai: "Brush (Kai)", fontMono: "Monospace", wmBold: "Bold", wmItalic: "Italic", wmFontSize: "Font size", posLeft: "Middle left", posRight: "Middle right", wmGapX: "Horizontal spacing", wmGapY: "Vertical spacing", wmStagger: "Offset every other row", wmDragHint: "Tip: drag the watermark on the preview to put it anywhere.",
  pnFormat: "Format", pnStart: "First number", pnSize: "Font size", pnSkipFirst: "Skip the first page (cover)", runNumbers: "Add page numbers",
  password: "Password", confirm: "Repeat password", mismatch: "The passwords don’t match.", badChars: "The password can’t contain commas.", allowPrint: "Allow printing", allowCopy: "Allow copying text", allowEdit: "Allow editing",
  runProtect: "Protect PDF", protectNote: "Keep the password safe — it can’t be recovered if you forget it.",
  unlockPassword: "Password", runUnlock: "Unlock PDF", errBadPassword: "Wrong password.", errNotEncrypted: "This PDF isn’t password-protected.", noPasswordNeeded: "This file opens without a password; its restrictions will be removed.",
};

/** 第三批工具（裁切、調整尺寸、擷取、文件資訊、修復、表單、比較、OCR、憑證簽章） */
const more: MoreStrings = {
  noScaleNote: "Content keeps its size; anything that doesn’t fit on the new page is cut off.",
  cropModeMargins: "Same margins on every page", cropModeAuto: "Trim white margins automatically", top: "Top", right: "Right", bottom: "Bottom", left: "Left", unitMm: "mm",
  detect: "Detect from this page", padding: "Keep a border of (mm)", previewPage: "Preview page", runCrop: "Crop PDF",
  cropNote: "Cropping hides the area outside the box; it isn’t deleted. To remove content for good, use Redact PDF.",
  errCropTooSmall: "That would leave too little of the page. Use smaller margins.", errNothingToCrop: "No white margins were found to trim.",
  resultCropped: n => `Cropped ${n} page${n === 1 ? "" : "s"}.`,
  paper: "Paper size", custom: "Custom", width: "Width (mm)", height: "Height (mm)", orientation: "Orientation", oriAuto: "Match each page", portrait: "Portrait", landscape: "Landscape",
  scaleFit: "Scale the content to fit the new size", runResize: "Resize pages", resultResized: (n, p) => `${n} page${n === 1 ? "" : "s"} set to ${p}.`,
  extractHint: "Click the pages you want in the new PDF.", selected: (n, t) => `${n} of ${t} pages selected`, selectAll: "Select all", selectNone: "Clear",
  separate: "Save each selected page as a separate PDF", runExtract: "Extract pages", errPickPages: "Select at least one page.",
  fTitle: "Title", fAuthor: "Author", fSubject: "Subject", fKeywords: "Keywords", fCreator: "Created with", fProducer: "PDF producer", created: "Created", modified: "Modified",
  hiddenTitle: "Hidden information in this file", hidXmp: "XMP metadata (a second copy of the document info)", hidAttachments: n => `${n} attached file${n === 1 ? "" : "s"}`,
  hidScripts: "JavaScript", hidPrivate: "Private app data or page thumbnails", hidComments: n => `${n} comment${n === 1 ? "" : "s"} or highlight${n === 1 ? "" : "s"}`, hidNone: "Nothing hidden was found.",
  removeTitle: "Remove", rmMetadata: "All document info and dates (title, author…)", rmAttachments: "Attached files", rmScripts: "JavaScript", rmPrivate: "Private app data and thumbnails", rmComments: "Comments and highlights",
  runMeta: "Save PDF", metaNote: "The whole file is rewritten, so old copies of this information don’t stay inside it.", resultMeta: "Saved with the new document info.",
  runRepair: "Repair PDF", repairIntro: "Rebuilds a damaged file structure and saves a clean copy. Works when a PDF won’t open, shows blank pages or reports errors.",
  resultRepaired: p => `Repaired: the damaged structure was rebuilt and ${p} page${p === 1 ? " was" : "s were"} recovered.`,
  resultHealthy: p => `No damage was found. The file (${p} page${p === 1 ? "" : "s"}) was cleaned and saved again.`,
  badPages: l => `These pages couldn’t be read and may appear blank: ${l}`, errRepair: "This file is too damaged to repair, or it isn’t a PDF.", repairLostTitle: "The file opens again, but some content couldn’t be recovered", lostPages: l => `Pages whose content is no longer in the file (kept as blank pages): ${l}`,
  batchHint: "Add more files to compress them all at once.", runCompressAll: n => `Compress ${n} PDFs`,
  resultBatch: (n, b, a, p) => `Compressed ${n} files: ${b} → ${a} (−${p}%).`,
  badDate: (l, f) => `“${l}” isn’t a valid date. Use the format ${f.toUpperCase()}.`, dateExample: (d) => `e.g. ${d}`, multiHint: "To pick more than one item in a list, hold Ctrl (⌘ on a Mac) and click.",
  formCount: n => `${n} fillable field${n === 1 ? "" : "s"}. Click a field to type.`, noFields: "This PDF has no fillable form fields.", noFieldsHint: "You can still type anywhere on the page with “Add text” in the editor.", noFieldsLink: "Open Edit PDF", flatten: "Flatten the form (the answers become part of the page and can’t be changed)", runFill: "Save filled PDF", resultFilled: "Your filled PDF is ready.", sigField: "Signature field — use Sign PDF to sign",
  cmpOld: "Original", cmpNew: "New version", cmpChooseOld: "Choose the original PDF", cmpChooseNew: "Choose the new version", cmpWorking: "Comparing…", cmpIdentical: "No differences in the text.", cmpSummary: (a, r, c) => `${a} added, ${r} removed, ${c} changed`, cmpAdded: "Added", cmpRemoved: "Removed", cmpChanged: "Changed", cmpDownload: "Download marked copies (ZIP)", cmpNote: "Compares the text. Changes that are only in images or layout aren’t detected.", cmpNoText: "One of the files has no text (it may be a scan), so it can’t be compared. Run OCR on it first.", cmpAgain: "Compare other files",
  ocrLangs: "Languages in the document", ocrLangHint: "Pick only the languages the document uses — each adds a 1–2 MB download and some time.", ocrSkipText: "Skip pages that already have text", ocrSaveText: "Also save the recognized text as a .txt file", runOcr: "Recognize text", ocrLoading: "Loading the OCR engine…", ocrProgress: (i, n, p) => `Recognizing page ${i} of ${n}… ${p}%`, ocrDone: n => `Text recognized on ${n} page${n === 1 ? "" : "s"}. You can now search and copy it.`, ocrNothing: "Every page already has text, so there was nothing to recognize.", ocrNoLang: "Choose at least one language.", ocrCancel: "Cancel", ocrCancelled: "Text recognition cancelled. No file was created.", ocrFailed: "The OCR engine couldn’t be loaded. Check your connection and try again.", ocrNote: "Recognition runs on your device, so long documents take a while.", ocrNoTextFound: "No text could be recognized. Check that the scan is readable and the right language is selected.",
  dsCert: "Certificate file (.p12 / .pfx)", dsPassword: "Certificate password", dsReason: "Reason (optional)", dsLocation: "Location (optional)", dsVisible: "Show the signature details at the bottom right of the last page", dsRun: "Sign digitally", dsNote: "Your certificate and password are used only in your browser and never uploaded. Smart-card certificates (for example national ID cards) can’t be read by a web page; use an exportable .p12 / .pfx file.", dsNeedCert: "Choose your certificate file first.", dsDone: n => `Signed with the certificate of “${n}”. Changing the file afterwards (including with other tools) will invalidate the signature.`, dsSelfSigned: "This is a self-signed certificate: Acrobat will show the signer’s identity as unknown, but can still confirm the document hasn’t changed since it was signed.", dsBadPassword: "Wrong certificate password.", dsBadCert: "This isn’t a valid .p12 / .pfx certificate file.", dsNoKey: "The certificate file has no private key (perhaps only the public certificate was exported), so it can’t sign.", dsUnsupportedKey: "This certificate's key type isn't supported. RSA and ECC (P-256, P-384, P-521) keys are supported.", dsNotForSigning: "This certificate isn’t allowed to sign (its key usage is limited to things like encryption). Use a certificate meant for digital signatures.", dsAlready: "This PDF already has a digital signature. Signing again would invalidate it, so it can’t be signed here.", dsTooBig: "The certificate chain is too long to fit in the signature.", dsExpired: (a, b) => `The certificate isn’t valid right now (valid ${a} – ${b}).`, dsStampTitle: "Digitally signed", dsStampBy: n => `Signer: ${n}`, dsStampDate: d => `Date: ${d}`, dsStampReason: r => `Reason: ${r}`,
  ocrQuality: "Recognition quality", ocrFast: "Fast (smaller download)", ocrBest: "Accurate (slower, about 30 MB the first time)", ocrQualityHint: "Accurate uses PaddleOCR, which makes far fewer mistakes on Chinese, Japanese, forms and poor scans. The download happens once; after that it loads from your browser cache. Korean uses its own Korean model (about 20 MB the first time); Korean together with Chinese or Japanese uses both models and combines them line by line (about 38 MB the first time).", previewLoading: "Loading preview…", ocrRotate: "Turn pages upright first", rotNone: "Already upright", rotRight: "Rotate right 90°", rot180: "Rotate 180°", rotLeft: "Rotate left 90°", ocrRotateHint: "Pages that are upside down or on their side are turned automatically; this setting turns every page. Check the preview: the text should read normally. The saved PDF keeps the new rotation.", ocrTurned: (p, n) => n > 1 ? `Pages ${p} were upside down or on their side, so they were turned upright before reading (the saved PDF shows them upright).` : `Page ${p} was upside down or on its side, so it was turned upright before reading (the saved PDF shows it upright).`, ocrLowQuality: (p, n) => `The text on ${n > 1 ? "pages" : "page"} ${p} was hard to read (a photo, small print or a poor scan), so the result may have many mistakes.`, ocrTryBest: "Try again with Accurate.", ocrLowTitle: "Done, but some pages may be wrong",
};

export default define("en", { ui, annot, tools, convert, process, more });
