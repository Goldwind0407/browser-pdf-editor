// 介面文字有哪些字串（每個語言都要有；少一個 tsc 就會報錯）
export type LocaleCode = "en" | "zh-TW" | "zh-CN" | "ja" | "ko" | "es" | "pt-BR" | "de" | "fr";
export type Mode = "edit" | "text" | "image" | "sign" | "highlight" | "draw" | "shape" | "whiteout" | "redact";

/** 編輯器與每一頁共用 */
export interface UIStrings {
  title: string; tagline: string;
  dropTitle: string; choose: string; dropNote: (limitMb: number) => string;
  openOther: string; download: string; undo: string; redo: string; prevPage: string; nextPage: string; pageLabel: string;
  zoomIn: string; zoomOut: string; fitWidth: string;
  /** 編輯器裡的頁面管理 */
  pgRotL: string; pgRotR: string; pgInsert: string; pgDelete: string; pgMoveHint: string; pgLastPage: string;
  /** 尋找與取代 */
  find: string; findPh: string; replacePh: string; replaceOne: string; replaceAll: string; findNone: string; findPrev: string; findNext: string; findClose: string;
  findCount: (i: number, n: number) => string; searching: (p: number, n: number) => string; replacing: (i: number, n: number) => string; replacedAll: (ok: number, failed: number) => string; spacedSameCount: string; crossLineNeedsPara: string;
  /** 快捷鍵列表 */
  keys: string; keyDesc: Record<"undo" | "redo" | "find" | "replace" | "zoom" | "fit" | "page" | "pageEnds" | "tools" | "delete" | "nudge" | "escape" | "help", string>;
  blocks: string; pagesTab: string; search: string; editTitle: string; editHint: string;
  text: string; size: string; textColor: string; bgColor: string; range: string; reset: string;
  left: string; top: string; right: string; bottom: string; apply: string;
  editBlock: (t: string) => string;
  noMatch: string; noTextOnPage: string;
  opening: (name: string) => string; opened: (name: string, pages: number) => string;
  /** below：側邊面板排在頁面下方（窄畫面），不是右邊 */
  scanned: (below: boolean) => string;
  /** 沒有文字、也沒有掃描圖片（空白頁、內容遺失的頁） */
  noEditable: string;
  tooLarge: (mb: string, limitMb: number) => string; unsaved: string; leaveUnsaved: string; discardUnapplied: string; unappliedLeave: string; appliedFirst: string; carriedNoUndo: string; unsavedKept: string; tryRepair: string; noTextHint: string;
  loadingPage: string; zooming: string; applying: string; applied: string; appliedFallback: string; appliedWrapped: (n: number) => string;
  undoing: string; redoing: string; generating: string; downloaded: string;
  errEmpty: string; willDelete: string; errSize: string; errColor: string; errRange: string;
  errOverflowHeight: (extra: number) => string; overlapWarn: (t: string) => string;
  errOpen: (m: string) => string; errApply: (m: string) => string;
  errEncrypted: string; errNotPdf: string; errNoPages: string; errOutOfMemory: string;
  errOverflow: (w: number, a: number) => string; errOverflowBlocked: (w: number, a: number) => string; errNoFont: (missing: string) => string; errScript: string;
  okOriginal: string; okKept: (chars: string, font: string) => string; okOriginalOther: string; okNearby: (f: string) => string; symbolBox: string; okStandard: string; okCatalog: (f: string) => string; okSame: string;
  warnUserFile: (missing: string, f: string) => string; warnFallback: (missing: string, fb: string) => string; warnMixed: (missing: string, fb: string) => string; fitSize: (size: number) => string;
  offerIntro: (f: string) => string; useLocal: string; localMissing: string; localDenied: string;
  pickFile: string; fontPrivacy: string;
  readingLocal: string; localAsk: string; localLoaded: (n: string) => string; localFailed: (m: string) => string;
  readingFile: string; fileExact: (n: string) => string; fileMismatch: (n: string, f: string) => string; fileFailed: (m: string) => string;
  downloadingFont: (n: string, mb: string) => string; fontFailed: (s: number) => string; planPending: string;
  suggest: (lang: string) => string; suggestYes: string; suggestNo: string;
  /** 意見回饋視窗 */
  fbOpen: string; fbTitle: string; fbIntro: string; fbWrite: string; fbCopy: string; fbCopied: string;
  fbGithub: string; fbNote: string; fbClose: string; fbAsk: string; fbInfo: string;
  /** 替代字型：依風格挑選、電腦上的其他字型、免費字型建議 */
  styleMatched: string; fauxBold: string; useOtherLocal: string; otherLocalUse: string; otherLocalLoaded: (name: string) => string; altFontsIntro: string;
  lineMode: string; lineModeHint: string;
  /** 整段自動重排 */
  paraMode: string; paraModeHint: string; paraInline: string;
  scanPrompt: string; scanLang: string; scanRun: string; scanMixedPrompt: string; scanMixedRun: string; scanRedoPrompt: string; scanRedo: string; scanLoading: string; scanProgress: (pct: number) => string; scanDone: (n: number) => string;
  scanNone: string; scanTurned: string; scanLow: string; scanLowLang: string; scanFailed: string; scanNote: (style: string) => string; scanSame: string; scanSimilar: (chars: string) => string; scanNoteLocal: (name: string) => string; scanStyleLocal: string;
  scanAsk: (mb: number | null) => string; scanAskYes: string; scanAskNo: string; scanStyle: string; scanStyleAuto: string;
  scanStyles: { sans: string; serif: string; kai: string }; scanBold: string; scanApplied: string; scanInline: string;
  inlineHint: string; resizeHint: string; moveHint: string; moving: string; moved: string;
  pushDown: string; pushInfo: (pt: number) => string; pushNone: string; fullWidthOffer: (chars: string) => string; errPushOverflow: (pt: number) => string; errPushUnsupported: string; errPushWhy: Record<"image" | "text" | "font" | "direction", string>;
}

/** 編輯器的新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑） */
export interface AnnotStrings {
  modes: Record<Mode, string>;
  hints: Record<Mode, string>;
  tools: string; color: string; size: string; width: string; bold: string;
  pickImage: string; changeImage: string; sigDraw: string; sigType: string; sigUpload: string; sigClear: string; sigSaved: string; sigRemember: string; sigNoneSaved: string; sigUse: string; sigForget: string;
  shapes: { line: string; arrow: string; rect: string; ellipse: string }; shapeTip: string;
  font: string; fontAuto: string; fontDoc: string; fontExact: string; fontSubst: string; skippedChars: string; willSkip: string;
  sigName: string; sigReady: string; needImage: string; needSignature: string; noSignatureYet: string; sigPlaceHere: string;
  whiteoutNote: string; redactNote: string; added: string; errImage: string; deleteObj: string; objHint: string;
}

/** 工具頁共用（合併、分割、整理…） */
export interface ToolStrings {
  chooseFiles: string; chooseFile: string; dropFiles: string; dropFile: string; addMore: string; remove: string;
  pages: (n: number) => string; pdfCount: (n: number) => string; processing: string; loading: string; done: string; download: string; downloadAs: (kind: string) => string;
  downloadZip: (n: number) => string; startOver: string; dragHint: string;
  errNotPdf: (name: string) => string; errEmptyPdf: (name: string) => string; errEncrypted: (name: string) => string; errNoPages: string; errOutOfMemory: string;
  errNeedFiles: string; errBadRange: (detail: string) => string; errOutOfRange: (part: string, pages: number) => string; errGeneric: (m: string) => string;
  mergeTotalWarn: (total: string) => string; mergeTotalTooBig: (total: string, limit: number) => string;
  runMerge: string; runSplit: string; runOrganize: string; runRotate: string; runDelete: string;
  splitByRanges: string; splitEvery: string; rangesLabel: string; rangesHint: (n: number) => string;
  rotateLeft: string; rotateRight: string; rotateAllLeft: string; rotateAllRight: string;
  deletePage: string; restorePage: string; moveEarlier: string; moveLater: string; movedTo: (k: number, n: number) => string; wasPage: (n: number) => string; deleteHint: string; deletingCount: (n: number, total: number) => string;
  /** 第三階段：加密檔的動作、帶檔失敗、掃描檔沒有文字、倒序範圍 */
  goUnlock: string; lockedTitle: (name: string) => string; lockedNote: string; cancel: string; dismiss: string; handoffLost: string; noTextTitle: string; ocrFirst: string; downloadAnyway: string; reverseRange: (part: string, a: number, b: number) => string;
  keepOne: string; resultMerged: (pages: number) => string; resultFiles: (n: number) => string; resultPages: (pages: number) => string;
}

/** 轉換工具（圖片轉 PDF、PDF 轉圖片／Word／Excel） */
export interface ConvertStrings {
  chooseImages: string; dropImages: string; imageNote: string;
  pageSize: string; orientFitNote: string; sizeFit: string; sizeA4: string; sizeLetter: string;
  orientation: string; orientAuto: string; orientPortrait: string; orientLandscape: string;
  margin: string; marginNone: string; marginSmall: string; marginBig: string;
  runToPdf: string; errNotImage: (name: string) => string;
  format: string; quality: string; qNormal: string; qHigh: string; qMax: string;
  pagesLabel: string; runToImages: string; resultImages: (n: number) => string; progress: (i: number, n: number) => string;
  runToWord: string; wordNote: string; resultWord: (pages: number) => string; warnNoText: string;
  runToExcel: string; excelNote: string; sheetMode: string; sheetSingle: string; sheetPerPage: string; pageSheet: string;
  resultExcel: (pages: number, rows: number) => string; warnNoTextExcel: string;
}

/** 處理工具（壓縮、浮水印、頁碼、加密、解除密碼） */
export interface ProcessStrings {
  level: string; levelLow: string; levelMedium: string; levelHigh: string; runCompress: string;
  resultCompressed: (before: string, after: string, pct: number) => string; compressProgress: (pct: number, i: number, n: number) => string; compressCancel: string; compressCancelled: string; resultNoGain: string; noGainTitle: string; littleGainTitle: string;
  wmText: string; wmDefault: string; wmUseImage: string; wmImage: string; wmSize: string; wmOpacity: string; wmAngle: string; wmColor: string;
  position: string; posCenter: string; posTile: string; posTopLeft: string; posTopCenter: string; posTopRight: string;
  posBottomLeft: string; posBottomCenter: string; posBottomRight: string; runWatermark: string; errNoWatermark: string;
  wmFont: string; fontSans: string; fontSerif: string; fontKai: string; fontMono: string; wmBold: string; wmItalic: string; wmFontSize: string;
  posLeft: string; posRight: string; wmGapX: string; wmGapY: string; wmStagger: string; wmDragHint: string;
  pnFormat: string; pnStart: string; pnSize: string; pnSkipFirst: string; runNumbers: string;
  password: string; confirm: string; mismatch: string; badChars: string; allowPrint: string; allowCopy: string; allowEdit: string;
  runProtect: string; protectNote: string;
  unlockPassword: string; runUnlock: string; errBadPassword: string; errNotEncrypted: string; noPasswordNeeded: string;
}

/** 第三批工具（裁切、調整尺寸、擷取、文件資訊、修復、表單、比較、OCR、憑證簽章） */
export interface MoreStrings {
  // 裁切
  cropModeMargins: string; cropModeAuto: string; top: string; right: string; bottom: string; left: string; unitMm: string;
  detect: string; padding: string; previewPage: string; runCrop: string; cropNote: string;
  errCropTooSmall: string; errNothingToCrop: string; resultCropped: (n: number) => string;
  // 調整尺寸
  paper: string; custom: string; width: string; height: string; orientation: string; oriAuto: string; portrait: string; landscape: string;
  scaleFit: string; runResize: string; resultResized: (n: number, paper: string) => string;
  // 擷取頁面
  extractHint: string; noScaleNote: string; selected: (n: number, total: number) => string; selectAll: string; selectNone: string;
  separate: string; runExtract: string; errPickPages: string;
  // 文件資訊
  fTitle: string; fAuthor: string; fSubject: string; fKeywords: string; fCreator: string; fProducer: string; created: string; modified: string;
  hiddenTitle: string; hidXmp: string; hidAttachments: (n: number) => string; hidScripts: string; hidPrivate: string; hidComments: (n: number) => string; hidNone: string;
  removeTitle: string; rmMetadata: string; rmAttachments: string; rmScripts: string; rmPrivate: string; rmComments: string;
  runMeta: string; metaNote: string; resultMeta: string;
  // 修復
  runRepair: string; repairIntro: string; resultRepaired: (pages: number) => string; resultHealthy: (pages: number) => string;
  badPages: (list: string) => string; errRepair: string; repairLostTitle: string; lostPages: (list: string) => string;
  // 批次壓縮
  batchHint: string; runCompressAll: (n: number) => string; resultBatch: (n: number, before: string, after: string, pct: number) => string;
  // 填寫表單
  formCount: (n: number) => string; badDate: (label: string, fmt: string) => string; dateExample: (d: string) => string; multiHint: string; noFields: string; noFieldsHint: string; noFieldsLink: string; flatten: string;
  runFill: string; resultFilled: string; sigField: string;
  // 比較 PDF
  cmpOld: string; cmpNew: string; cmpChooseOld: string; cmpChooseNew: string; cmpWorking: string;
  cmpIdentical: string; cmpSummary: (added: number, removed: number, changed: number) => string;
  cmpAdded: string; cmpRemoved: string; cmpChanged: string; cmpDownload: string; cmpNote: string; cmpNoText: string; cmpAgain: string;
  // OCR
  ocrLangs: string; ocrLangHint: string; ocrSkipText: string; ocrSaveText: string; runOcr: string; ocrLoading: string;
  ocrProgress: (i: number, n: number, pct: number) => string; ocrDone: (n: number) => string; ocrNothing: string; ocrNoLang: string;
  ocrFailed: string; ocrNote: string; ocrNoTextFound: string; ocrCancel: string; ocrCancelled: string;
  // 預覽載入中、OCR 前先轉正
  ocrQuality: string; ocrFast: string; ocrBest: string; ocrQualityHint: string;
  // 數位憑證簽章
  dsCert: string; dsPassword: string; dsReason: string; dsLocation: string; dsVisible: string; dsRun: string; dsNote: string; dsNeedCert: string;
  dsDone: (name: string) => string; dsSelfSigned: string; dsBadPassword: string; dsBadCert: string; dsNoKey: string; dsUnsupportedKey: string; dsNotForSigning: string; dsAlready: string; dsTooBig: string;
  dsExpired: (from: string, to: string) => string; dsStampTitle: string; dsStampBy: (n: string) => string; dsStampDate: (d: string) => string; dsStampReason: (r: string) => string;
  previewLoading: string; ocrRotate: string; rotNone: string; rotRight: string; rot180: string; rotLeft: string; ocrRotateHint: string;
  ocrTurned: (pages: string, n: number) => string; ocrLowQuality: (pages: string, n: number) => string; ocrTryBest: string; ocrLowTitle: string;
}

/** 一種語言的全部介面文字 */
export interface Strings {
  ui: UIStrings;
  annot: AnnotStrings;
  tools: ToolStrings;
  convert: ConvertStrings;
  process: ProcessStrings;
  more: MoreStrings;
}
