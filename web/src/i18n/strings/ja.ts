// 介面文字：日文。新增字串時九個語言的檔都要補（types.ts 加欄位後，tsc 會指出缺漏）。
// 每一頁只載入自己語言的這一份（scripts/gen-pages.mjs）。頁面上的說明文章、FAQ、隱私權與條款在 scripts/i18n/。
import { define } from "../index";
import { rangeExample } from "../range-example";
import type { AnnotStrings, ConvertStrings, MoreStrings, ProcessStrings, ToolStrings, UIStrings } from "../types";

/** 編輯器與每一頁共用 */
const ui: UIStrings = {
  title: "PDF テキスト編集", tagline: "無料・アップロード不要・元のフォントのまま",
  dropTitle: "PDF をここにドロップ、または", choose: "PDF を選択", dropNote: n => `ファイルはブラウザ内だけで処理され、アップロードされません。最大 ${n} MB。`,
  openOther: "別のファイルを開く", download: "PDF をダウンロード", undo: "元に戻す", redo: "やり直す", prevPage: "前のページ", nextPage: "次のページ", pageLabel: "ページ",
  zoomIn: "拡大", zoomOut: "縮小", fitWidth: "幅に合わせる（Ctrl+0）", pgRotL: "左に回転", pgRotR: "右に回転", pgInsert: "このページの後に白紙ページを挿入", pgDelete: "このページを削除", pgMoveHint: "サムネイルをドラッグしてページの順番を変更", pgLastPage: "PDF には少なくとも 1 ページ必要です。",
  find: "検索（Ctrl+F）", findPh: "文書全体を検索", replacePh: "置換後", replaceOne: "置換", replaceAll: "すべて置換", findNone: "見つかりません", findPrev: "前へ（Shift+Enter）", findNext: "次へ（Enter）", findClose: "閉じる（Esc）", findCount: (i, n) => `${i} / ${n}`, searching: (p, n) => `${p} / ${n} ページを検索中…`, replacing: (i, n) => `${i} / ${n} 件目を置換中…`, replacedAll: (ok, failed) => `${ok} 件を置換しました。` + (failed ? `${failed} 件は置換できませんでした（入りきらない、または文字がない）。元のままです。` : ""), spacedSameCount: "字間を空けて 1 文字ずつ配置された文字は、同じ文字数の文字にしか置換できません。", crossLineNeedsPara: "行をまたぐ文字は「段落を自動で再配置」をオンにすると置換できます。",
  keys: "キーボードショートカット（?）", keyDesc: { undo: "元に戻す", redo: "やり直す", find: "検索", replace: "検索と置換", zoom: "拡大／縮小", fit: "幅に合わせる", page: "前／次のページ", pageEnds: "最初／最後のページ", tools: "ツールを切り替え（ツールバーの順）", delete: "選択した項目を削除", nudge: "選択した項目を移動（Shift で 10 pt ずつ）", escape: "文字の編集に戻る／選択解除", help: "この一覧を表示" },
  blocks: "テキスト", pagesTab: "ページ", search: "テキストを検索…", editTitle: "テキストを編集", editHint: "ページ上の点線で囲まれた文字をクリックするか、「テキスト」タブで探してください。",
  text: "テキスト", size: "文字サイズ", textColor: "文字色", bgColor: "背景色（自動検出）", range: "置き換える範囲（pt）", reset: "元に戻す",
  left: "左", top: "上", right: "右", bottom: "下", apply: "変更を適用",
  editBlock: t => `「${t}」を編集`,
  noMatch: "一致するテキストはありません", noTextOnPage: "このページに編集できるテキストはありません",
  opening: n => `${n} を開いています…`, opened: (n, p) => `${n} を開きました（${p} ページ）`,
  scanned: below => `この PDF はスキャン画像です。${below ? "ページの下" : "右"}の「このページの文字を認識」を押してから、行をクリックすると直接編集できます。`,
  noEditable: "編集できる文字が見つかりません（ページが白紙の可能性があります）。文字・画像・署名の追加はできます。",
  tooLarge: (mb, n) => `ファイルが大きすぎます（${mb} MB）。上限は ${n} MB です。`, appliedFirst: "直前の変更を先に適用しました。", carriedNoUndo: "ファイルと変更内容は引き継ぎました。言語を切り替える前の操作は、ここでは「元に戻す」で取り消せません。", discardUnapplied: "この文字の変更はまだ適用されていません。切り替えると破棄されます。続けますか？", unappliedLeave: "この文字の変更はまだ適用されていないため、ファイルには含まれません。このまま続けますか？", leaveUnsaved: "ダウンロードしていない変更があります。このページを離れると破棄されます。移動しますか？", unsaved: "ダウンロードしていない変更があります。新しいファイルを開くと破棄されます。続けますか？", unsavedKept: "ダウンロードしていない変更があるため、新しいファイルは開きませんでした。先にダウンロードするか、もう一度ファイルを選ぶと変更を破棄して開きます。", tryRepair: "「PDF 修復」を試す", noTextHint: "このページには変更できるテキストがありません。文字を追加するには上の「文字を追加」を使ってください。",
  loadingPage: "ページを読み込み中…", zooming: "拡大縮小中…", applying: "適用中…", applied: "変更を適用しました", appliedFallback: "変更を適用しました（一部の文字は代替フォント）", appliedWrapped: n => `ページの幅に収まらないため、自動で ${n} 行に折り返しました。1 行のままにするには、元に戻してから文字サイズを小さくしてください。`,
  undoing: "元に戻しています…", redoing: "やり直しています…", generating: "PDF を作成中…", downloaded: "ダウンロードしました",
  errEmpty: "テキストを入力してください", willDelete: "ⓘ 空のまま適用すると、このテキストをページから削除します。", errSize: "文字サイズは 0 より大きくしてください", errColor: "色は #FF0000 の形式で入力してください",
  errRange: "範囲が正しくありません（右は左より、下は上より大きく）", errOverflowHeight: x => `複数行にはさらに余白が必要です。範囲の「下」を ${x} pt 大きくしてください`, overlapWarn: t => `⚠ 範囲が下の「${t}」に重なっています。この文字は削除されます。PDF は Word のように下の内容を自動で押し下げません。`,
  errOpen: m => `開けませんでした：${m}`, errApply: m => `適用できませんでした：${m}`,
  errEncrypted: "この PDF はパスワードで保護されているため編集できません", errNotPdf: "有効な PDF ファイルではありません", errNoPages: "この PDF にはページがありません", errOutOfMemory: "ブラウザのメモリが足りず、このファイルを処理できませんでした。ほかのタブを閉じ、ページを再読み込みしてからもう一度試すか、先にファイルを小さく分割してください。",
  errOverflow: (w, a) => `新しいテキストが範囲より約 ${Math.max(1, Math.round((w / a - 1) * 100))}% 長くなっています。文字を短くするか、範囲を広げるか、文字サイズを小さくしてください。`,
  errOverflowBlocked: (w, a) => `新しいテキストが長すぎて、この行に収まりません（約 ${Math.max(1, Math.round((w / a - 1) * 100))}% はみ出します）。行は右側の内容やページの余白の手前までしか延ばせません。文字を短くするか文字サイズを小さくしてください。`,
  errNoFont: m => `「${m}」を書き込めるフォントがありません`,
  errScript: "この文字（アラビア語、ヘブライ語、ヒンディー語などのインド系文字、クメール語、ミャンマー語など）は複雑な組版が必要なため、文字の編集には対応していません。ほかのツールは通常どおり使えます。",
  okOriginal: "✓ 元のフォントを使用 — 完全に一致", okKept: (c, n) => `✓ ほかの文字は元のフォントを使用。「${c}」は ${n} で補った文字で、そのまま使います`, okOriginalOther: "✓ 元のフォントを使用（一部の文字はこの文書内にある同名フォントの別のコピーから）— 完全に一致", okNearby: f => `✓ 記号はそのまま。新しい文字は文書内の近くの文字と同じフォント「${f}」を使用`, symbolBox: "記号（根号や分数線など）：PDF では文字として記録されているため、枠には文字が表示されます。その文字を残せば記号はそのまま、新しい文字は近くの文字と同じフォントになります。",
  okStandard: "✓ PDF 標準フォントを使用 — 完全に一致", okCatalog: f => `✓ 当サイトが提供する同じオープンソースフォント「${f}」を使用 — 完全に一致`, okSame: "✓ 同名のフォントを使用 — 完全に一致",
  warnUserFile: (m, f) => `⚠ 元のフォントに「${m}」がありません。選択したフォントファイルを使用しますが、「${f}」とは異なります`,
  warnFallback: (m, fb) => `⚠ 元のフォントに「${m}」がありません。${fb} を使用するため、元のフォントとは見た目が異なります。`, warnMixed: (m, fb) => `⚠ 元のフォントに「${m}」がありません。この文字だけ ${fb} を使い、ほかの文字は元のフォントのままです。`, fitSize: s => `${s} pt に縮小して収める`,
  offerIntro: f => `完全に一致させるには、元のフォント「${f}」を指定してください：`, useLocal: "パソコンの同名フォントを使う",
  localMissing: "このフォントはパソコンにインストールされていません。", localDenied: "フォントへのアクセスが許可されませんでした。アドレスバー左のサイト設定で「フォント」を許可できます。",
  pickFile: "フォントファイルを選択（.ttf / .otf / .ttc）", fontPrivacy: "フォントはブラウザ内でのみ使用され、アップロードされません。",
  readingLocal: "ローカルフォントを読み込み中…", localAsk: "ブラウザに表示された確認で、ローカルフォントの使用を許可してください…", localLoaded: n => `ローカルフォントを読み込みました：${n}`, localFailed: m => `ローカルフォントを読み込めませんでした：${m}`,
  readingFile: "フォントファイルを読み込み中…", fileExact: n => `「${n}」を読み込みました（元のフォントと同じ）`,
  fileMismatch: (n, f) => `「${n}」を読み込みましたが、元のフォント「${f}」と名前が異なります。補った文字は「異なる」と表示されます`, fileFailed: m => `このフォントファイルを読み込めません：${m}`,
  downloadingFont: (n, mb) => `フォント ${n}（${mb} MB）をダウンロード中…`, fontFailed: s => `フォントのダウンロードに失敗しました（${s}）`, planPending: "… フォントを準備しています",
  suggest: l => `このページは${l}でもご覧いただけます。`, suggestYes: "切り替える", suggestNo: "今はしない",
  fbOpen: "ご意見・お問い合わせ", fbTitle: "ご意見・お問い合わせ", fbIntro: "不具合やご要望があればメールでお知らせください。すべて目を通します。", fbWrite: "メールを書く", fbCopy: "アドレスをコピー", fbCopied: "コピーしました", fbGithub: "GitHub で報告（アカウントが必要）", fbNote: "ファイルがお使いの端末から出ることはありません。問題のファイルを添付するかはご自身でご判断ください。機密文書は送らないでください。", fbClose: "閉じる", fbAsk: "何が起きましたか？ご要望は？", fbInfo: "問題の特定に役立つ情報（削除してもかまいません）：",
  styleMatched: "元のフォントのスタイルと太さに最も近い無料フォントを選び、サイズも微調整しました。", fauxBold: "元のフォントのほうが太いため、線を太くして合わせました。", useOtherLocal: "パソコンの別のフォントを使う", otherLocalUse: "このフォントを使う", otherLocalLoaded: n => `パソコンの「${n}」を使用しています（元のフォントとは異なります）。`, altFontsIntro: "もっと近づけたい場合は、これらの無料フォントをインストールし、「パソコンの別のフォントを使う」で選んでください：",
  lineMode: "行単位で編集", lineModeHint: "同じ行で分かれた文字（和文と欧文の混在など）をまとめて編集",
  paraMode: "段落を自動で再配置", paraModeHint: "段落全体を編集し、後ろの行を自動で折り返し直します", paraInline: "段落編集：段落の幅に合わせて自動で折り返します。右のハンドルで幅を変更できます。",
  scanPrompt: "このページはスキャン画像で、テキストがありません。文字を認識すると、ページ上の行をクリックして直接編集できます。", scanLang: "認識する言語", scanRun: "このページの文字を認識", scanMixedPrompt: "このページには画像があります。画像の中の文字（画像になった表など）も編集できます。先に認識すると、その行をクリックして直接編集できます。", scanMixedRun: "画像の中の文字を認識", scanRedoPrompt: "このページの文字は読み取りにくいようです。別の言語の場合は、ここで言語を選んでもう一度認識してください。", scanRedo: "もう一度認識する",
  scanLoading: "文字認識を読み込み中（初回は少し時間がかかります）…", scanProgress: (pct) => `文字を認識中… ${pct}%`,
  scanDone: (n) => `${n} 行を認識しました。行をクリックすると編集できます。誤認識があるかもしれないので、編集前に確認してください。`,
  scanNone: "このページでは文字が見つかりませんでした。", scanTurned: "このページは逆さまか横向きだったため、自動で正しい向きにしました（元に戻すで戻せます）。", scanLow: "このページの文字は読み取りにくい（写真、小さな文字、不鮮明なスキャン）ため、誤認識が多いかもしれません。", scanLowLang: "このページが別の言語の場合は、「認識する言語」でその言語を選んでもう一度お試しください。", scanFailed: "文字認識に失敗しました。もう一度お試しください。",
  scanNote: (style) => `新しい文字は近いフォント（${style}）で書きます。大きさ・位置・色は元の文字に合わせます。`,
  scanSame: "元の文字と同じ見た目で書き換えます。", scanSimilar: (c) => `「${c}」は近いフォントで書きます。ほかの文字は元のままの見た目です。`,
  scanNoteLocal: (n) => `新しい文字はこのパソコンの「${n}」で書きます。大きさ・位置・色は元の文字に合わせます。`, scanStyleLocal: "このパソコンのフォント…",
  scanStyle: "書体", scanStyleAuto: "自動（元の文字に合わせる）", scanStyles: { sans: "ゴシック", serif: "明朝", kai: "楷書" }, scanBold: "太字",
  scanApplied: "変更しました。", scanInline: "スキャンの行：新しい文字を入力してください。適用すると元の文字を消して書き直します。",
  scanAsk: (mb) => `このファイルには画像になっている文字があります。これらの文字も編集できるようにしますか？${mb ? `（初回は約 ${mb} MB をダウンロードします）` : ""}`, scanAskYes: "はい", scanAskNo: "今はしない",
  pushDown: "下の内容を押し下げる", pushNone: "下に空きがあるので新しい行はそこに書きます。下の内容は動きません。", fullWidthOffer: (c) => `全角の「${c}」を使う（元のフォントにあります）`, pushInfo: pt => `この行より下の内容が ${pt} pt 下に移動します。`,
  errPushOverflow: pt => `押し下げるとページ下端を ${pt} pt 超えます。行を減らすか「下の内容を押し下げる」をオフにしてください。`,
  errPushUnsupported: "ここでは押し下げられません（画像や文字がこの行にまたがっている、またはフォントを再現できません）。「下の内容を押し下げる」をオフにすると上書きになります。", errPushWhy: { image: "この行に画像がまたがっているため、下の内容を切り離して動かせません。", text: "この行に文字がまたがっているため（隣の段など）、下の内容を切り離して動かせません。", font: "下にある文字のフォントをそのまま書き直せないため、動かせません。", direction: "下の内容を押し下げられるのは横書きの文字だけです。" },
  moveHint: "ドラッグでこの文字を移動（Shift：水平・垂直のみ、Alt：スナップなし）", moving: "移動中…", moved: "移動しました。元に戻すで戻せます。",
  resizeHint: "ドラッグで幅を変更（文字は自動で折り返します）",
  inlineHint: "ページ上で直接入力できます。枠の外をクリックするか Ctrl+Enter で適用、Esc で取り消し。",
};

/** 編輯器的新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑） */
const annot: AnnotStrings = {
  modes: { edit: "文字を編集", text: "文字を追加", image: "画像", sign: "署名", highlight: "マーカー", draw: "ペン", shape: "図形", whiteout: "白塗り", redact: "墨消し" },
  hints: {
    edit: "ページ上の文字をクリックすると編集できます。", text: "文字を追加したい位置をクリック。Ctrl+Enter または外側をクリックで確定。",
    image: "画像を選んでから、ページをクリックまたはドラッグして配置します。", sign: "署名を作成してから、ページをクリックまたはドラッグして配置します。",
    highlight: "マーカーを引きたい範囲をドラッグします。", draw: "マウス、指、ペンでページに書き込みます。", shape: "図形を選んで、ページ上をドラッグして描きます。",
    whiteout: "白で隠したい範囲をドラッグします。", redact: "墨消ししたい範囲をドラッグします。",
  },
  tools: "ツール", color: "色", size: "文字サイズ", width: "太さ", bold: "太字",
  pickImage: "画像を選択", changeImage: "画像を変更", sigDraw: "手書き", sigType: "入力", sigUpload: "画像", sigClear: "クリア", sigSaved: "保存済み", sigRemember: "この署名を記憶する（このブラウザだけに保存）", sigNoneSaved: "保存された署名はまだありません。「記憶する」をオンにすると、配置した署名がここに保存されます。", sigUse: "この署名を使う", sigForget: "保存した署名を削除",
  shapes: { line: "直線", arrow: "矢印", rect: "四角", ellipse: "円" }, shapeTip: "Shift キーを押しながらで水平・垂直・45° の線、正方形・正円になります。",
  font: "フォント", fontAuto: "標準（Helvetica／Noto Sans）", fontDoc: "この PDF のフォント", fontExact: "✓ この PDF の「{font}」を使用（元の文字と同じ）。", fontSubst: "この PDF の「{font}」にない文字：{missing}。これらは雰囲気が最も近い「{sub}」で書きます。", skippedChars: "PDF の文字として書き込めない文字（絵文字など）は省きました：{chars}", willSkip: "{chars} は PDF の文字として書き込めないため（絵文字など）、省きます。",
  sigName: "名前を入力", sigReady: "ページをクリックまたはドラッグして配置してください。", needImage: "先に画像を選んでください。", needSignature: "先に署名を作成してください。", noSignatureYet: "まだページに署名を配置していません。このままダウンロードしますか？", sigPlaceHere: "このページの右下に配置（矢印キーで移動できます）",
  whiteoutNote: "白塗りは上から隠すだけで、下の文字はコピーできます。完全に削除するには「墨消し」を使ってください。",
  redactNote: "墨消しは黒い枠の下の文字と画像を完全に削除します。枠にかかる線は線全体が削除されます（通り抜ける表の罫線など）。", added: "追加しました。", errImage: "この画像は読み込めません。", deleteObj: "削除", objHint: "ドラッグで移動・角をドラッグでサイズ変更・Delete キーで削除",
};

/** 工具頁共用（合併、分割、整理…） */
const tools: ToolStrings = {
  goUnlock: "パスワードを解除する", lockedTitle: (n) => `「${n}」はパスワードで保護されています`, lockedNote: "開くためのパスワードを入力してください。解除はこのブラウザ内だけで行われ、アップロードされません。", cancel: "キャンセル", dismiss: "閉じる", handoffLost: "前のページのファイルを引き継げませんでした。もう一度選んでください。", noTextTitle: "文字が見つかりません", ocrFirst: "先に OCR で文字を認識", downloadAnyway: "このままダウンロード", reverseRange: (p, a, b) => `「${p}」は ${a}〜${b} ページを逆順に並べます。`,
  chooseFiles: "PDF ファイルを選択", chooseFile: "PDF ファイルを選択", dropFiles: "または複数の PDF をここにドロップ", dropFile: "または PDF をここにドロップ", addMore: "ファイルを追加", remove: "削除",
  pdfCount: n => `${n} 個の PDF`, pages: n => `${n} ページ`, processing: "処理中…", loading: "ファイルを読み込み中…", done: "完了！", download: "PDF をダウンロード", downloadAs: k => `${k} をダウンロード`,
  downloadZip: n => `${n} 個のファイルをダウンロード（ZIP）`, startOver: "最初からやり直す", dragHint: "ドラッグで順番を変更できます。",
  errNotPdf: n => `「${n}」は有効な PDF ではありません。`, errEmptyPdf: n => `「${n}」にはページがありません。`, errEncrypted: n => `「${n}」はパスワードで保護されています。先に解除してください。`, errNoPages: "少なくとも 1 ページは残してください。", errOutOfMemory: "ブラウザのメモリが足りず、このファイルを処理できませんでした。ほかのタブを閉じ、ページを再読み込みしてからもう一度試すか、先にファイルを小さく分割してください。",
  errNeedFiles: "PDF を 2 つ以上追加してください。", errBadRange: d => `ページ範囲を読み取れません：${d}`, errOutOfRange: (d, n) => `「${d}」はページ数を超えています（このファイルは全 ${n} ページ）。`, errGeneric: m => `エラーが発生しました：${m}`,
  mergeTotalWarn: t => `合計 ${t} MB。大きいほどメモリを多く使います。ブラウザが重くなったり落ちたりする場合は、分けて結合してください。`, mergeTotalTooBig: (t, l) => `合計 ${t} MB は、この端末で一度に結合できる ${l} MB を超えています。何回かに分けて結合し、その結果をさらに結合してください。`,
  runMerge: "PDF を結合", runSplit: "PDF を分割", runOrganize: "PDF を保存", runRotate: "PDF を回転", runDelete: "ページを削除",
  splitByRanges: "範囲を指定", splitEvery: "1 ページずつ別ファイルに", rangesLabel: "ページ範囲（カンマごとに 1 ファイル）", rangesHint: n => `例：${rangeExample(n)}`,
  rotateLeft: "左に回転", rotateRight: "右に回転", rotateAllLeft: "すべて左へ", rotateAllRight: "すべて右へ",
  deletePage: "削除", restorePage: "元に戻す", moveEarlier: "前へ移動", moveLater: "後ろへ移動", movedTo: (k, n) => `${n} 件中 ${k} 番目に移動しました。`, wasPage: n => `元 ${n} ページ`, deleteHint: "削除するページをクリックしてください。", deletingCount: (n, t) => `${t} ページ中 ${n} ページを削除`,
  keepOne: "少なくとも 1 ページは残してください。", resultMerged: p => `${p} ページの PDF に結合しました。`, resultFiles: n => `${n} 個のファイルを作成しました。`, resultPages: p => `出力した PDF は ${p} ページです。`,
};

/** 轉換工具（圖片轉 PDF、PDF 轉圖片／Word／Excel） */
const convert: ConvertStrings = {
  orientFitNote: "各ページは画像と同じ形になるので、向きは画像に合わせます。",
  chooseImages: "画像を選択", dropImages: "または JPG・PNG などの画像をここにドロップ", imageNote: "JPG 写真はそのまま PDF に入るので画質は落ちません。",
  pageSize: "ページサイズ", sizeFit: "画像と同じ", sizeA4: "A4", sizeLetter: "レター",
  orientation: "向き", orientAuto: "自動", orientPortrait: "縦", orientLandscape: "横",
  margin: "余白", marginNone: "なし", marginSmall: "小", marginBig: "大",
  runToPdf: "PDF に変換", errNotImage: n => `「${n}」は画像として読み込めません。`,
  format: "画像形式", quality: "解像度", qNormal: "標準（96 dpi）", qHigh: "高（150 dpi）", qMax: "最高（300 dpi）",
  pagesLabel: "ページ（空欄ですべて）", runToImages: "画像に変換", resultImages: n => `${n} 枚の画像を作成しました。`, progress: (i, n) => `処理中… ${i} / ${n}`,
  runToWord: "Word に変換", wordNote: "テキスト形式の PDF に最適です。罫線のある表は Word の表になります。それ以外の文字は編集できる段落として再配置されるため、罫線のない表や段組みは元と異なる場合があります。", resultWord: p => `${p} ページを Word 文書に変換しました。`, warnNoText: "スキャンされた PDF のようです。ページ画像は含めましたが、文字は編集できません。",
  runToExcel: "Excel に変換", excelNote: "帳票、明細書、仕訳帳、元帳などテキスト形式の PDF に最適です。列は罫線または文字の並びから判断し、金額は数値になるのでそのまま合計できます。", sheetMode: "シート", sheetSingle: "全ページを 1 つのシートに", sheetPerPage: "1 ページごとに 1 シート", pageSheet: "{n} ページ", resultExcel: (p, r) => `${p} ページを Excel に変換しました（${r} 行）。`, warnNoTextExcel: "スキャンした PDF のようです。先に「PDF の OCR」で文字を認識してから Excel に変換してください。",
};

/** 處理工具（壓縮、浮水印、頁碼、加密、解除密碼） */
const process: ProcessStrings = {
  level: "圧縮レベル", levelLow: "弱：画質優先", levelMedium: "推奨：画質を保ちつつ大幅に縮小", levelHigh: "強：ファイルサイズ最小", runCompress: "PDF を圧縮",
  compressProgress: (p, i, n) => n > 1 ? `${n} 個中 ${i} 個目を圧縮中… ${p}%` : `圧縮中… ${p}%`, compressCancel: "キャンセル", compressCancelled: "圧縮をキャンセルしました。ファイルは作成されていません。", resultCompressed: (b, a, p) => `${b} から ${a} に縮小しました（−${p}%）。`, resultNoGain: "この PDF はすでに十分圧縮されているため、小さくなりませんでした。", noGainTitle: "ファイルは小さくなりませんでした", littleGainTitle: "ファイルはほとんど小さくなりませんでした",
  wmText: "透かしの文字", wmDefault: "社外秘", wmUseImage: "画像を使う", wmImage: "画像", wmSize: "サイズ", wmOpacity: "不透明度", wmAngle: "角度", wmColor: "色",
  position: "位置", posCenter: "中央", posTile: "ページ全体に繰り返す", posTopLeft: "左上", posTopCenter: "上中央", posTopRight: "右上",
  posBottomLeft: "左下", posBottomCenter: "下中央", posBottomRight: "右下", runWatermark: "透かしを追加", errNoWatermark: "文字を入力するか画像を選んでください。",
  wmFont: "フォント", fontSans: "ゴシック体", fontSerif: "明朝体", fontKai: "楷書体", fontMono: "等幅", wmBold: "太字", wmItalic: "斜体", wmFontSize: "文字サイズ", posLeft: "左中央", posRight: "右中央", wmGapX: "横の間隔", wmGapY: "縦の間隔", wmStagger: "1 行おきにずらす", wmDragHint: "プレビュー上で透かしをドラッグして、好きな位置に置くこともできます。",
  pnFormat: "書式", pnStart: "開始番号", pnSize: "文字サイズ", pnSkipFirst: "1 ページ目（表紙）には付けない", runNumbers: "ページ番号を追加",
  password: "パスワード", confirm: "もう一度入力", mismatch: "パスワードが一致しません。", badChars: "パスワードにカンマは使えません。", allowPrint: "印刷を許可", allowCopy: "テキストのコピーを許可", allowEdit: "編集を許可",
  runProtect: "PDF を保護", protectNote: "パスワードは忘れると復元できません。大切に保管してください。",
  unlockPassword: "パスワード", runUnlock: "パスワードを解除", errBadPassword: "パスワードが違います。", errNotEncrypted: "この PDF はパスワードで保護されていません。", noPasswordNeeded: "このファイルはパスワードなしで開けます。制限だけを解除します。",
};

/** 第三批工具（裁切、調整尺寸、擷取、文件資訊、修復、表單、比較、OCR、憑證簽章） */
const more: MoreStrings = {
  noScaleNote: "内容は元のサイズのままです。新しいページに収まらない部分は切れます。",
  cropModeMargins: "全ページ同じ余白を切り取る", cropModeAuto: "各ページの白い余白を自動で切り取る", top: "上", right: "右", bottom: "下", left: "左", unitMm: "mm",
  detect: "このページから検出", padding: "残す余白（mm）", previewPage: "プレビューするページ", runCrop: "PDF をトリミング",
  cropNote: "トリミングは枠の外を非表示にするだけで、内容は削除されません。完全に消すには「PDF の墨消し」を使ってください。",
  errCropTooSmall: "ページがほとんど残りません。余白を小さくしてください。", errNothingToCrop: "切り取れる白い余白が見つかりませんでした。",
  resultCropped: n => `${n} ページをトリミングしました。`,
  paper: "用紙サイズ", custom: "カスタム", width: "幅（mm）", height: "高さ（mm）", orientation: "向き", oriAuto: "各ページの向きに合わせる", portrait: "縦", landscape: "横",
  scaleFit: "内容を新しいサイズに合わせて拡大・縮小", runResize: "ページサイズを変更", resultResized: (n, p) => `${n} ページを ${p} に変更しました。`,
  extractHint: "新しい PDF に入れるページをクリックしてください。", selected: (n, t) => `${t} ページ中 ${n} ページを選択`, selectAll: "すべて選択", selectNone: "クリア",
  separate: "選んだページを 1 ページずつ別の PDF に保存", runExtract: "ページを抽出", errPickPages: "1 ページ以上選んでください。",
  fTitle: "タイトル", fAuthor: "作成者", fSubject: "サブタイトル", fKeywords: "キーワード", fCreator: "作成アプリ", fProducer: "PDF 変換", created: "作成日時", modified: "更新日時",
  hiddenTitle: "このファイルの隠れた情報", hidXmp: "XMP メタデータ（文書情報のもう 1 つのコピー）", hidAttachments: n => `添付ファイル ${n} 件`,
  hidScripts: "JavaScript", hidPrivate: "アプリ固有のデータ・ページのサムネイル", hidComments: n => `注釈・ハイライト ${n} 件`, hidNone: "隠れた情報は見つかりませんでした。",
  removeTitle: "削除", rmMetadata: "すべての文書情報と日時（タイトル・作成者など）", rmAttachments: "添付ファイル", rmScripts: "JavaScript", rmPrivate: "アプリ固有のデータとサムネイル", rmComments: "注釈とハイライト",
  runMeta: "PDF を保存", metaNote: "ファイル全体を書き直すので、古い情報がファイル内に残りません。", resultMeta: "新しい文書情報で保存しました。",
  runRepair: "PDF を修復", repairIntro: "壊れたファイル構造を作り直し、きれいなコピーを保存します。開けない・ページが真っ白・エラーが出る PDF に。",
  resultRepaired: p => `修復しました。壊れた構造を作り直し、${p} ページを復元しました。`,
  resultHealthy: p => `破損は見つかりませんでした。ファイル（${p} ページ）を整理して保存し直しました。`,
  badPages: l => `次のページは読み取れず、白紙になる可能性があります：${l}`, errRepair: "破損がひどく修復できないか、PDF ではありません。", repairLostTitle: "ファイルは開けるようになりましたが、一部の内容は復元できませんでした", lostPages: l => `${l} ページの内容はファイルに残っていないため、白紙のページとして残しました。`,
  batchHint: "ファイルを追加すると、まとめて圧縮できます。", runCompressAll: n => `${n} 個の PDF を圧縮`,
  resultBatch: (n, b, a, p) => `${n} 個のファイルを圧縮しました：${b} → ${a}（−${p}%）。`,
  badDate: (l, f) => `「${l}」は有効な日付ではありません。${f.toUpperCase()} の形式で入力してください。`, dateExample: (d) => `例：${d}`, multiHint: "複数選択できるリストは、Ctrl（Mac は ⌘）を押しながらクリックします。",
  formCount: n => `入力できる項目が ${n} 個あります。項目をクリックして入力してください。`, noFields: "この PDF には入力できるフォーム項目がありません。", noFieldsHint: "エディターの「テキストを追加」で、ページのどこにでも文字を入力できます。", noFieldsLink: "PDF 編集を開く", flatten: "フォームを平坦化（入力内容がページの一部になり、あとから変更できません）", runFill: "入力した PDF を保存", resultFilled: "入力済みの PDF ができました。", sigField: "署名欄：「PDF に署名」で署名してください",
  cmpOld: "元の版", cmpNew: "新しい版", cmpChooseOld: "元の PDF を選ぶ", cmpChooseNew: "新しい版を選ぶ", cmpWorking: "比較中…", cmpIdentical: "2 つの文書の文字に違いはありません。", cmpSummary: (a, r, c) => `追加 ${a} 件・削除 ${r} 件・変更 ${c} 件`, cmpAdded: "追加", cmpRemoved: "削除", cmpChanged: "変更", cmpDownload: "マーク付きのファイルをダウンロード（ZIP）", cmpNote: "文字を比較します。画像やレイアウトだけの違いは検出されません。", cmpNoText: "どちらかのファイルに文字がありません（スキャンの可能性）。先に OCR で文字を認識してください。", cmpAgain: "ほかのファイルを比較",
  ocrLangs: "文書の言語", ocrLangHint: "文書で使われている言語だけを選んでください。1 つ増えるごとに 1〜2 MB のダウンロードと時間がかかります。", ocrSkipText: "すでに文字があるページはスキップ", ocrSaveText: "認識した文字を .txt ファイルにも保存", runOcr: "文字を認識", ocrLoading: "OCR エンジンを読み込み中…", ocrProgress: (i, n, p) => `${n} ページ中 ${i} ページ目を認識中… ${p}%`, ocrDone: n => `${n} ページの文字を認識しました。検索やコピーができます。`, ocrNothing: "すべてのページに文字があるため、認識するものはありませんでした。", ocrNoLang: "言語を 1 つ以上選んでください。", ocrCancel: "キャンセル", ocrCancelled: "文字認識をキャンセルしました。ファイルは作成されていません。", ocrFailed: "OCR エンジンを読み込めませんでした。接続を確認してもう一度お試しください。", ocrNote: "認識は端末上で行うため、ページが多いと時間がかかります。", ocrNoTextFound: "文字を認識できませんでした。スキャンが読み取れる状態か、言語が正しいか確認してください。",
  dsCert: "証明書ファイル（.p12／.pfx）", dsPassword: "証明書のパスワード", dsReason: "署名の理由（任意）", dsLocation: "場所（任意）", dsVisible: "最終ページの右下に署名情報を表示する", dsRun: "デジタル署名する", dsNote: "証明書とパスワードはブラウザ内でのみ使用され、アップロードされません。マイナンバーカードなど IC カードの証明書はウェブページから読めないため、書き出せる .p12／.pfx ファイルを使ってください。", dsNeedCert: "先に証明書ファイルを選んでください。", dsDone: n => `「${n}」の証明書でデジタル署名しました。署名後にファイルを変更すると（他のツールでの処理を含む）署名は無効になります。`, dsSelfSigned: "自己署名証明書です。Acrobat では署名者の身元が不明と表示されますが、署名後に文書が変更されていないことは確認できます。", dsBadPassword: "証明書のパスワードが違います。", dsBadCert: "有効な .p12／.pfx 証明書ファイルではありません。", dsNoKey: "証明書ファイルに秘密鍵が含まれていないため（公開証明書だけを書き出した可能性があります）、署名できません。", dsUnsupportedKey: "この証明書の鍵の種類には対応していません。対応しているのは RSA 鍵と ECC 鍵（P-256・P-384・P-521）です。", dsNotForSigning: "この証明書は署名に使えません（用途が暗号化などに限定されています）。署名用の証明書を使ってください。", dsAlready: "この PDF にはすでにデジタル署名があります。もう一度署名すると元の署名が無効になるため、ここでは署名できません。", dsTooBig: "証明書チェーンが長すぎて署名に入りきりません。", dsExpired: (a, b) => `証明書が現在有効ではありません（有効期間 ${a}～${b}）。`, dsStampTitle: "デジタル署名", dsStampBy: n => `署名者：${n}`, dsStampDate: d => `日時：${d}`, dsStampReason: r => `理由：${r}`,
  ocrQuality: "認識の品質", ocrFast: "高速（ダウンロード小）", ocrBest: "高精度（遅め、初回のみ約 30 MB）", ocrQualityHint: "高精度は PaddleOCR で認識し、日本語・中国語、帳票、品質の悪いスキャンでも誤認識が大きく減ります。ダウンロードは初回だけで、以降はブラウザのキャッシュから読み込みます。韓国語は専用の韓国語モデル（初回約 20 MB）を使います。韓国語を中国語・日本語と一緒に選んだ場合は、両方のモデルで認識して行ごとに結果を合わせます（初回約 38 MB）。", previewLoading: "プレビューを読み込み中…", ocrRotate: "先にページの向きを直す", rotNone: "そのままで正しい向き", rotRight: "右に 90° 回転", rot180: "180° 回転", rotLeft: "左に 90° 回転", ocrRotateHint: "逆さまや横向きのページは自動で正しい向きにします。ここではすべてのページをまとめて回転します。プレビューで文字が正しい向きか確認してから始めてください。保存される PDF も回転後の向きになります。", ocrTurned: p => `${p} ページは逆さまか横向きだったため、自動で正しい向きにしてから認識しました（保存される PDF も正しい向きです）。`, ocrLowQuality: p => `${p} ページの文字は読み取りにくく（写真、小さな文字、不鮮明なスキャン）、誤認識が多い可能性があります。`, ocrTryBest: "「高精度」でもう一度お試しください。", ocrLowTitle: "完了しましたが、一部のページは不正確かもしれません",
};

export default define("ja", { ui, annot, tools, convert, process, more });
