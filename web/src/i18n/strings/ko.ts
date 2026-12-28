// 介面文字：韓文。新增字串時九個語言的檔都要補（types.ts 加欄位後，tsc 會指出缺漏）。
// 每一頁只載入自己語言的這一份（scripts/gen-pages.mjs）。頁面上的說明文章、FAQ、隱私權與條款在 scripts/i18n/。
import { define } from "../index";
import { rangeExample } from "../range-example";
import type { AnnotStrings, ConvertStrings, MoreStrings, ProcessStrings, ToolStrings, UIStrings } from "../types";

/** 編輯器與每一頁共用 */
const ui: UIStrings = {
  title: "PDF 텍스트 편집", tagline: "무료 · 업로드 없음 · 원래 글꼴 유지",
  dropTitle: "PDF를 여기에 끌어다 놓거나", choose: "PDF 선택", dropNote: n => `파일은 브라우저 안에서만 처리되며 업로드되지 않습니다. 최대 ${n}MB.`,
  openOther: "다른 파일 열기", download: "PDF 다운로드", undo: "실행 취소", redo: "다시 실행", prevPage: "이전 페이지", nextPage: "다음 페이지", pageLabel: "페이지",
  zoomIn: "확대", zoomOut: "축소", fitWidth: "너비에 맞춤(Ctrl+0)", pgRotL: "왼쪽으로 회전", pgRotR: "오른쪽으로 회전", pgInsert: "이 페이지 뒤에 빈 페이지 삽입", pgDelete: "이 페이지 삭제", pgMoveHint: "썸네일을 끌어 페이지 순서를 바꿉니다", pgLastPage: "PDF에는 최소 한 페이지가 있어야 합니다.",
  find: "찾기(Ctrl+F)", findPh: "문서 전체에서 찾기", replacePh: "바꿀 내용", replaceOne: "바꾸기", replaceAll: "모두 바꾸기", findNone: "결과 없음", findPrev: "이전(Shift+Enter)", findNext: "다음(Enter)", findClose: "닫기(Esc)", findCount: (i, n) => `${i} / ${n}`, searching: (p, n) => `${p} / ${n} 페이지 검색 중…`, replacing: (i, n) => `${i} / ${n}번째 바꾸는 중…`, replacedAll: (ok, failed) => `${ok}곳을 바꿨습니다.` + (failed ? ` ${failed}곳은 바꾸지 못했습니다(새 텍스트가 들어가지 않거나 글자가 없음). 원래대로 둡니다.` : ""), spacedSameCount: "글자 사이를 띄워 한 글자씩 배치한 텍스트는 같은 글자 수로만 바꿀 수 있습니다.", crossLineNeedsPara: "줄을 넘어가는 텍스트는 '문단 자동 재배치'를 켜야 바꿀 수 있습니다.",
  keys: "단축키(?)", keyDesc: { undo: "실행 취소", redo: "다시 실행", find: "찾기", replace: "찾기 및 바꾸기", zoom: "확대/축소", fit: "너비에 맞춤", page: "이전/다음 페이지", pageEnds: "첫/마지막 페이지", tools: "도구 전환(도구 모음 순서)", delete: "선택한 항목 삭제", nudge: "선택한 항목 이동 (Shift: 10pt씩)", escape: "텍스트 수정으로 돌아가기/선택 해제", help: "이 목록 보기" },
  blocks: "텍스트 블록", pagesTab: "페이지", search: "텍스트 검색…", editTitle: "텍스트 편집", editHint: "페이지에서 점선으로 둘러싸인 텍스트를 클릭하거나 ‘텍스트 블록’ 탭에서 찾으세요.",
  text: "텍스트", size: "글자 크기", textColor: "글자 색", bgColor: "배경색(자동 감지)", range: "바꿀 영역(pt)", reset: "되돌리기",
  left: "왼쪽", top: "위", right: "오른쪽", bottom: "아래", apply: "변경 적용",
  editBlock: t => `“${t}” 편집`,
  noMatch: "일치하는 텍스트가 없습니다", noTextOnPage: "이 페이지에는 편집할 수 있는 텍스트가 없습니다",
  opening: n => `${n} 여는 중…`, opened: (n, p) => `${n} 열림(${p}페이지)`,
  scanned: below => `이 PDF는 스캔본(페이지가 이미지)입니다. ${below ? "페이지 아래" : "오른쪽"}의 ‘이 페이지 텍스트 인식’을 누른 뒤 줄을 클릭하면 바로 고칠 수 있습니다.`,
  noEditable: "편집할 수 있는 텍스트가 없습니다(페이지가 비어 있을 수 있습니다). 텍스트, 이미지, 서명은 추가할 수 있습니다.",
  tooLarge: (mb, n) => `파일이 너무 큽니다(${mb}MB). 최대 ${n}MB입니다.`, appliedFirst: "방금 한 수정을 먼저 적용했습니다.", carriedNoUndo: "파일과 수정 내용은 그대로 가져왔습니다. 언어를 바꾸기 전의 작업은 여기서 '실행 취소'로 되돌릴 수 없습니다.", discardUnapplied: "이 텍스트의 변경 내용이 아직 적용되지 않았습니다. 전환하면 사라집니다. 계속할까요?", unappliedLeave: "이 텍스트의 변경 내용이 아직 적용되지 않아 파일에 포함되지 않습니다. 그래도 계속할까요?", leaveUnsaved: "다운로드하지 않은 변경 사항이 있습니다. 이 페이지를 나가면 삭제됩니다. 나갈까요?", unsaved: "다운로드하지 않은 변경 사항이 있습니다. 새 파일을 열면 삭제됩니다. 계속할까요?", unsavedKept: "다운로드하지 않은 변경 사항이 있어 새 파일을 열지 않았습니다. 먼저 다운로드하거나, 파일을 다시 선택하면 변경 사항을 버리고 엽니다.", tryRepair: "'PDF 복구'로 시도하기", noTextHint: "이 페이지에는 바꿀 수 있는 텍스트가 없습니다. 글자를 넣으려면 위쪽의 '텍스트 추가'를 사용하세요.",
  loadingPage: "페이지 불러오는 중…", zooming: "확대/축소 중…", applying: "적용 중…", applied: "변경 사항을 적용했습니다", appliedFallback: "변경 사항을 적용했습니다(일부 글자는 대체 글꼴)", appliedWrapped: n => `페이지 너비보다 길어서 자동으로 ${n}줄로 나눴습니다. 한 줄로 두려면 실행 취소한 뒤 글자 크기를 줄이세요.`,
  undoing: "실행 취소 중…", redoing: "다시 실행 중…", generating: "PDF 만드는 중…", downloaded: "다운로드했습니다",
  errEmpty: "텍스트를 입력하세요", willDelete: "ⓘ 비운 채로 적용하면 이 텍스트가 페이지에서 삭제됩니다.", errSize: "글자 크기는 0보다 커야 합니다", errColor: "색상은 #FF0000 형식이어야 합니다",
  errRange: "영역 값이 올바르지 않습니다(오른쪽 > 왼쪽, 아래 > 위)", errOverflowHeight: x => `여러 줄에는 공간이 더 필요합니다. 영역의 ‘아래’를 ${x}pt 늘리세요`, overlapWarn: t => `⚠ 영역이 아래의 “${t}”까지 덮습니다. 이 텍스트는 삭제됩니다. PDF는 워드처럼 아래 내용을 자동으로 밀어 내리지 않습니다.`,
  errOpen: m => `열 수 없습니다: ${m}`, errApply: m => `적용할 수 없습니다: ${m}`,
  errEncrypted: "암호로 보호된 PDF라서 편집할 수 없습니다", errNotPdf: "올바른 PDF 파일이 아닙니다", errNoPages: "이 PDF에는 페이지가 없습니다", errOutOfMemory: "브라우저 메모리가 부족해 이 파일을 처리할 수 없습니다. 다른 탭을 닫고 페이지를 새로 고친 뒤 다시 시도하거나, 먼저 파일을 작게 분할하세요.",
  errOverflow: (w, a) => `새 텍스트가 영역보다 약 ${Math.max(1, Math.round((w / a - 1) * 100))}% 깁니다. 텍스트를 줄이거나, 영역을 넓히거나, 글자 크기를 줄이세요.`,
  errOverflowBlocked: (w, a) => `새 텍스트가 너무 길어 이 줄에 들어가지 않습니다(약 ${Math.max(1, Math.round((w / a - 1) * 100))}% 넘침). 줄은 오른쪽 내용이나 페이지 여백 앞까지만 늘릴 수 있습니다. 텍스트를 줄이거나 글자 크기를 줄이세요.`,
  errNoFont: m => `“${m}”을(를) 쓸 수 있는 글꼴이 없습니다`,
  errScript: "이 문자(아랍어, 히브리어, 힌디어 등 인도계 문자, 크메르어, 미얀마어 등)는 복잡한 조판이 필요해 텍스트 수정을 지원하지 않습니다. 다른 도구는 정상적으로 사용할 수 있습니다.",
  okOriginal: "✓ 원래 글꼴 사용 — 완전히 동일", okKept: (c, n) => `✓ 나머지 글자는 원래 글꼴을 사용합니다. “${c}”은(는) ${n}(으)로 채운 글자이며 그대로 유지됩니다`, okOriginalOther: "✓ 원래 글꼴 사용(일부 글자는 이 문서 안에 있는 같은 이름의 다른 글꼴에서) — 완전히 동일", okNearby: f => `✓ 기호는 그대로 두고, 새 글자는 문서에서 옆 글자와 같은 글꼴 “${f}” 사용`, symbolBox: "기호(근호, 분수선 등): PDF에 문자로 기록되어 있어 상자에 문자가 표시됩니다. 그 문자를 남기면 기호는 그대로이고, 새 글자는 옆 글자와 같은 글꼴을 씁니다.",
  okStandard: "✓ PDF 표준 글꼴 사용 — 완전히 동일", okCatalog: f => `✓ 이 사이트가 제공하는 같은 오픈 소스 글꼴 “${f}” 사용 — 완전히 동일`, okSame: "✓ 같은 이름의 글꼴 사용 — 완전히 동일",
  warnUserFile: (m, f) => `⚠ 원래 글꼴에 “${m}”이(가) 없습니다. 선택한 글꼴 파일을 사용하며 “${f}”와(과) 다릅니다`,
  warnFallback: (m, fb) => `⚠ 원래 글꼴에 “${m}”이(가) 없습니다. ${fb}을(를) 사용하므로 원래 글꼴과 모양이 다릅니다.`, warnMixed: (m, fb) => `⚠ 원래 글꼴에 “${m}”이(가) 없습니다. 이 글자만 ${fb}을(를) 쓰고, 나머지는 원래 글꼴 그대로입니다.`, fitSize: s => `${s}pt로 줄여서 맞추기`,
  offerIntro: f => `완전히 같게 하려면 원래 글꼴 “${f}”을(를) 제공하세요:`, useLocal: "내 컴퓨터의 같은 글꼴 사용",
  localMissing: "이 글꼴이 컴퓨터에 설치되어 있지 않습니다.", localDenied: "글꼴 접근이 허용되지 않았습니다. 주소창 왼쪽 사이트 설정에서 ‘글꼴’을 허용할 수 있습니다.",
  pickFile: "글꼴 파일 선택(.ttf / .otf / .ttc)", fontPrivacy: "글꼴은 브라우저 안에서만 사용되며 업로드되지 않습니다.",
  readingLocal: "로컬 글꼴 읽는 중…", localAsk: "브라우저에 표시된 안내에서 로컬 글꼴 사용을 허용하세요…", localLoaded: n => `로컬 글꼴을 불러왔습니다: ${n}`, localFailed: m => `로컬 글꼴을 읽지 못했습니다: ${m}`,
  readingFile: "글꼴 파일 읽는 중…", fileExact: n => `“${n}”을(를) 불러왔습니다(원래 글꼴과 동일)`,
  fileMismatch: (n, f) => `“${n}”을(를) 불러왔지만 원래 글꼴 “${f}”와(과) 이름이 다릅니다. 이 글꼴로 쓴 글자는 ‘다름’으로 표시됩니다`, fileFailed: m => `이 글꼴 파일을 읽을 수 없습니다: ${m}`,
  downloadingFont: (n, mb) => `글꼴 ${n}(${mb}MB) 다운로드 중…`, fontFailed: s => `글꼴 다운로드 실패(${s})`, planPending: "… 글꼴 준비 중",
  suggest: l => `이 페이지는 ${l}로도 볼 수 있습니다.`, suggestYes: "전환", suggestNo: "괜찮습니다",
  fbOpen: "의견 보내기", fbTitle: "의견 보내기", fbIntro: "문제가 있거나 제안이 있나요? 이메일을 보내 주세요. 모두 읽어 봅니다.", fbWrite: "이메일 쓰기", fbCopy: "주소 복사", fbCopied: "복사됨", fbGithub: "GitHub에 보고(계정 필요)", fbNote: "파일은 기기 밖으로 나가지 않습니다. 문제가 된 파일을 첨부할지는 직접 결정하세요. 기밀 문서는 보내지 마세요.", fbClose: "닫기", fbAsk: "무슨 일이 있었나요, 또는 어떤 기능을 원하시나요?", fbInfo: "문제를 찾는 데 도움이 되는 정보(삭제해도 됩니다):",
  styleMatched: "원래 글꼴의 스타일과 굵기에 가장 가까운 무료 글꼴을 골랐고, 크기도 미세 조정했습니다.", fauxBold: "원래 글꼴이 더 굵어서 획을 굵게 해 맞췄습니다.", useOtherLocal: "내 컴퓨터의 다른 글꼴 사용", otherLocalUse: "이 글꼴 사용", otherLocalLoaded: n => `컴퓨터의 “${n}” 글꼴을 사용합니다(원래 글꼴과 다름).`, altFontsIntro: "더 비슷하게 하려면 아래 무료 글꼴을 설치한 뒤 “내 컴퓨터의 다른 글꼴 사용”에서 고르세요:",
  lineMode: "줄 단위 편집", lineModeHint: "같은 줄에서 나뉜 텍스트(한글·영문 혼용 등)를 한 번에 편집",
  paraMode: "문단 자동 재배치", paraModeHint: "문단 전체를 편집하고 뒤의 줄을 자동으로 다시 줄바꿈합니다", paraInline: "문단 편집: 문단 너비에 맞춰 자동으로 줄바꿈합니다. 오른쪽 핸들로 너비를 바꿀 수 있습니다.",
  scanPrompt: "이 페이지는 텍스트가 없는 스캔 이미지입니다. 먼저 텍스트를 인식하면 페이지의 줄을 클릭해 바로 고칠 수 있습니다.", scanLang: "인식 언어", scanRun: "이 페이지 텍스트 인식", scanMixedPrompt: "이 페이지에는 이미지가 있습니다. 이미지 안의 글자(이미지로 된 표 등)도 고칠 수 있습니다. 먼저 인식한 다음 그 줄을 클릭해 바로 고치세요.", scanMixedRun: "이미지 속 텍스트 인식", scanRedoPrompt: "이 페이지의 글자는 알아보기 어렵습니다. 다른 언어라면 여기에서 언어를 골라 다시 인식해 보세요.", scanRedo: "다시 인식",
  scanLoading: "텍스트 인식을 불러오는 중(처음에는 조금 걸립니다)…", scanProgress: (pct) => `텍스트 인식 중… ${pct}%`,
  scanDone: (n) => `${n}줄을 인식했습니다. 줄을 클릭하면 고칠 수 있습니다. 인식이 틀릴 수 있으니 고치기 전에 확인하세요.`,
  scanNone: "이 페이지에서 텍스트를 찾지 못했습니다.", scanTurned: "이 페이지는 거꾸로 되었거나 옆으로 누워 있어 자동으로 바로 세웠습니다(실행 취소로 되돌릴 수 있습니다).", scanLow: "이 페이지의 글자는 알아보기 어려워(사진, 작은 글자, 흐린 스캔) 오류가 많을 수 있습니다.", scanLowLang: "이 페이지가 다른 언어라면 ‘인식 언어’에서 그 언어를 골라 다시 해 보세요.", scanFailed: "텍스트 인식에 실패했습니다. 다시 시도하세요.",
  scanNote: (style) => `새 글자는 비슷한 글꼴(${style})로 씁니다. 크기·위치·색은 원래 글자를 따릅니다.`,
  scanSame: "고친 뒤에도 원래 글자와 똑같이 보입니다.", scanSimilar: (c) => `‘${c}’은(는) 비슷한 글꼴로 씁니다. 나머지 글자는 원래 모습 그대로입니다.`,
  scanNoteLocal: (n) => `새 글자는 이 컴퓨터의 ‘${n}’(으)로 씁니다. 크기·위치·색은 원래 글자를 따릅니다.`, scanStyleLocal: "이 컴퓨터의 글꼴…",
  scanStyle: "글꼴 스타일", scanStyleAuto: "자동(원래 글자에 맞춤)", scanStyles: { sans: "고딕", serif: "명조", kai: "해서" }, scanBold: "굵게",
  scanApplied: "고쳤습니다.", scanInline: "스캔된 줄: 새 글자를 입력하세요. 적용하면 원래 글자를 지우고 새로 씁니다.",
  scanAsk: (mb) => `이 파일에는 이미지로 된 글자가 있습니다. 이 글자도 고칠 수 있게 할까요?${mb ? ` (처음에는 약 ${mb}MB를 내려받습니다)` : ""}`, scanAskYes: "예", scanAskNo: "나중에",
  pushDown: "아래 내용을 밀어 내리기", pushNone: "아래에 빈 공간이 있어 새 줄을 그곳에 씁니다. 아래 내용은 움직이지 않습니다.", fullWidthOffer: (c) => `전각 '${c}' 사용(원래 글꼴에 있음)`, pushInfo: pt => `이 줄 아래의 내용이 ${pt}pt 아래로 이동합니다.`,
  errPushOverflow: pt => `밀어 내리면 페이지 아래로 ${pt}pt 넘칩니다. 줄을 줄이거나 ‘아래 내용을 밀어 내리기’를 끄세요.`,
  errPushUnsupported: "여기서는 밀어 내릴 수 없습니다(이미지나 텍스트가 이 줄에 걸쳐 있거나 글꼴을 다시 쓸 수 없음). ‘아래 내용을 밀어 내리기’를 끄면 덮어씁니다.", errPushWhy: { image: "이 줄에 이미지가 걸쳐 있어 아래 내용을 따로 옮길 수 없습니다.", text: "이 줄에 텍스트가 걸쳐 있어(옆 단 등) 아래 내용을 따로 옮길 수 없습니다.", font: "아래 텍스트 중 글꼴을 그대로 다시 쓸 수 없는 것이 있어 옮길 수 없습니다.", direction: "가로쓰기 텍스트만 아래 내용을 밀어 내릴 수 있습니다." },
  moveHint: "끌어서 이 텍스트 이동(Shift: 수평/수직만, Alt: 맞춤 없음)", moving: "이동 중…", moved: "이동했습니다. 실행 취소로 되돌릴 수 있습니다.",
  resizeHint: "끌어서 너비 조정(텍스트 자동 줄바꿈)",
  inlineHint: "페이지에서 바로 입력하세요. 상자 밖을 클릭하거나 Ctrl+Enter로 적용, Esc로 취소합니다.",
};

/** 編輯器的新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑） */
const annot: AnnotStrings = {
  modes: { edit: "텍스트 수정", text: "텍스트 추가", image: "이미지", sign: "서명", highlight: "형광펜", draw: "펜", shape: "도형", whiteout: "흰색 가리기", redact: "검게 지우기" },
  hints: {
    edit: "페이지의 텍스트를 클릭하면 수정할 수 있습니다.", text: "텍스트를 추가할 위치를 클릭하세요. Ctrl+Enter 또는 바깥을 클릭하면 완료됩니다.",
    image: "이미지를 선택한 뒤 페이지를 클릭하거나 끌어서 배치하세요.", sign: "서명을 만든 뒤 페이지를 클릭하거나 끌어서 배치하세요.",
    highlight: "표시할 영역을 끌어서 지정하세요.", draw: "마우스, 손가락, 펜으로 페이지에 그리세요.", shape: "도형을 고른 뒤 페이지에서 끌어서 그리세요.",
    whiteout: "흰색으로 가릴 영역을 끌어서 지정하세요.", redact: "검게 지울 영역을 끌어서 지정하세요.",
  },
  tools: "도구", color: "색상", size: "글자 크기", width: "굵기", bold: "굵게",
  pickImage: "이미지 선택", changeImage: "이미지 변경", sigDraw: "손글씨", sigType: "입력", sigUpload: "업로드", sigClear: "지우기", sigSaved: "저장됨", sigRemember: "이 서명 기억하기(이 브라우저에만 저장)", sigNoneSaved: "저장된 서명이 아직 없습니다. ‘기억하기’를 켜면 배치한 서명이 여기에 저장됩니다.", sigUse: "이 서명 사용", sigForget: "저장된 서명 삭제",
  shapes: { line: "직선", arrow: "화살표", rect: "사각형", ellipse: "원" }, shapeTip: "Shift 키를 누르면 수평·수직·45° 선, 정사각형·정원을 그립니다.",
  font: "글꼴", fontAuto: "기본(Helvetica/Noto Sans)", fontDoc: "이 PDF의 글꼴", fontExact: "✓ 이 PDF의 '{font}' 사용 — 원문과 동일합니다.", fontSubst: "이 PDF의 '{font}'에 없는 글자: {missing}. 이 글자들은 스타일이 가장 비슷한 '{sub}'(으)로 씁니다.", skippedChars: "PDF 텍스트로 쓸 수 없는 문자(이모지 등)는 건너뛰었습니다: {chars}", willSkip: "{chars}은(는) PDF 텍스트로 쓸 수 없어(이모지 등) 건너뜁니다.",
  sigName: "이름 입력", sigReady: "페이지를 클릭하거나 끌어서 배치하세요.", needImage: "먼저 이미지를 선택하세요.", needSignature: "먼저 서명을 만드세요.", noSignatureYet: "아직 페이지에 서명을 넣지 않았습니다. 그래도 다운로드할까요?", sigPlaceHere: "이 페이지 오른쪽 아래에 넣기(방향키로 옮길 수 있음)",
  whiteoutNote: "흰색 가리기는 덮기만 하므로 아래 텍스트는 복사될 수 있습니다. 완전히 지우려면 ‘검게 지우기’를 사용하세요.",
  redactNote: "검게 지우기는 검은 상자 아래의 텍스트와 이미지를 영구 삭제합니다. 상자에 닿은 선은 선 전체가 삭제됩니다(지나가는 표 테두리 등).", added: "추가했습니다.", errImage: "이 이미지를 읽을 수 없습니다.", deleteObj: "삭제", objHint: "드래그해 이동 · 모서리를 끌어 크기 조절 · Delete 키로 삭제",
};

/** 工具頁共用（合併、分割、整理…） */
const tools: ToolStrings = {
  goUnlock: "암호 해제하러 가기", lockedTitle: (n) => `‘${n}’은(는) 암호로 보호되어 있습니다`, lockedNote: "열기 암호를 입력하면 계속할 수 있습니다. 이 브라우저 안에서만 해제되며 업로드되지 않습니다.", cancel: "취소", dismiss: "닫기", handoffLost: "이전 페이지의 파일을 가져오지 못했습니다. 파일을 다시 선택하세요.", noTextTitle: "텍스트를 찾을 수 없음", ocrFirst: "먼저 OCR로 글자 인식", downloadAnyway: "그래도 다운로드", reverseRange: (p, a, b) => `‘${p}’은(는) ${a}~${b}페이지를 거꾸로 배열합니다.`,
  chooseFiles: "PDF 파일 선택", chooseFile: "PDF 파일 선택", dropFiles: "또는 여러 PDF를 여기에 끌어다 놓기", dropFile: "또는 PDF를 여기에 끌어다 놓기", addMore: "파일 추가", remove: "제거",
  pdfCount: n => `PDF ${n}개`, pages: n => `${n}페이지`, processing: "처리 중…", loading: "파일 읽는 중…", done: "완료!", download: "PDF 다운로드", downloadAs: k => `${k} 다운로드`,
  downloadZip: n => `파일 ${n}개 다운로드(ZIP)`, startOver: "처음부터 다시", dragHint: "끌어서 순서를 바꿀 수 있습니다.",
  errNotPdf: n => `“${n}”은(는) 올바른 PDF가 아닙니다.`, errEmptyPdf: n => `“${n}”에는 페이지가 없습니다.`, errEncrypted: n => `“${n}”은(는) 암호로 보호되어 있습니다. 먼저 암호를 해제하세요.`, errNoPages: "최소 한 페이지는 남겨야 합니다.", errOutOfMemory: "브라우저 메모리가 부족해 이 파일을 처리할 수 없습니다. 다른 탭을 닫고 페이지를 새로 고친 뒤 다시 시도하거나, 먼저 파일을 작게 분할하세요.",
  errNeedFiles: "PDF 파일을 두 개 이상 추가하세요.", errBadRange: d => `페이지 범위를 읽을 수 없습니다: ${d}`, errOutOfRange: (d, n) => `“${d}”은(는) 페이지 수를 넘습니다(이 파일은 총 ${n}페이지).`, errGeneric: m => `오류가 발생했습니다: ${m}`,
  mergeTotalWarn: t => `합계 ${t} MB. 파일이 클수록 메모리를 많이 씁니다. 브라우저가 느려지거나 멈추면 나눠서 병합하세요.`, mergeTotalTooBig: (t, l) => `합계 ${t} MB로, 이 기기에서 한 번에 병합할 수 있는 ${l} MB를 넘습니다. 여러 번 나눠 병합한 뒤 결과를 다시 병합하세요.`,
  runMerge: "PDF 병합", runSplit: "PDF 분할", runOrganize: "PDF 저장", runRotate: "PDF 회전", runDelete: "페이지 삭제",
  splitByRanges: "범위 지정", splitEvery: "페이지마다 따로 저장", rangesLabel: "페이지 범위(쉼표마다 파일 하나)", rangesHint: n => `예: ${rangeExample(n)}`,
  rotateLeft: "왼쪽으로 회전", rotateRight: "오른쪽으로 회전", rotateAllLeft: "모두 왼쪽", rotateAllRight: "모두 오른쪽",
  deletePage: "삭제", restorePage: "되돌리기", moveEarlier: "앞으로 이동", moveLater: "뒤로 이동", movedTo: (k, n) => `${n}개 중 ${k}번째로 이동했습니다.`, wasPage: n => `원래 ${n}쪽`, deleteHint: "삭제할 페이지를 클릭하세요.", deletingCount: (n, t) => `${t}페이지 중 ${n}페이지 삭제`,
  keepOne: "최소 한 페이지는 남겨야 합니다.", resultMerged: p => `${p}페이지 PDF 하나로 병합했습니다.`, resultFiles: n => `파일 ${n}개를 만들었습니다.`, resultPages: p => `결과 PDF는 ${p}페이지입니다.`,
};

/** 轉換工具（圖片轉 PDF、PDF 轉圖片／Word／Excel） */
const convert: ConvertStrings = {
  orientFitNote: "각 페이지가 이미지 모양을 따르므로 방향도 이미지에 맞춰집니다.",
  chooseImages: "이미지 선택", dropImages: "또는 JPG, PNG 등 이미지를 여기에 끌어다 놓기", imageNote: "JPG 사진은 그대로 PDF에 들어가 화질이 떨어지지 않습니다.",
  pageSize: "페이지 크기", sizeFit: "이미지와 동일", sizeA4: "A4", sizeLetter: "레터",
  orientation: "방향", orientAuto: "자동", orientPortrait: "세로", orientLandscape: "가로",
  margin: "여백", marginNone: "없음", marginSmall: "작게", marginBig: "크게",
  runToPdf: "PDF로 변환", errNotImage: n => `“${n}”은(는) 이미지로 읽을 수 없습니다.`,
  format: "이미지 형식", quality: "해상도", qNormal: "보통(96dpi)", qHigh: "높음(150dpi)", qMax: "매우 높음(300dpi)",
  pagesLabel: "페이지(비워 두면 전체)", runToImages: "이미지로 변환", resultImages: n => `이미지 ${n}개를 만들었습니다.`, progress: (i, n) => `처리 중… ${i} / ${n}`,
  runToWord: "Word로 변환", wordNote: "텍스트 기반 PDF에 가장 적합합니다. 테두리가 있는 표는 Word 표로 바뀌고, 나머지 텍스트는 편집 가능한 문단으로 다시 배치되므로 테두리 없는 표나 다단 레이아웃은 원본과 다를 수 있습니다.", resultWord: p => `${p}페이지를 Word 문서로 변환했습니다.`, warnNoText: "스캔한 PDF로 보입니다. 페이지 이미지는 포함했지만 텍스트는 편집할 수 없습니다.",
  runToExcel: "Excel로 변환", excelNote: "보고서, 명세서, 분개장, 원장 같은 텍스트 기반 PDF에 가장 적합합니다. 열은 테두리선이나 글자 정렬로 판단하고, 금액은 숫자로 바뀌어 바로 합계를 낼 수 있습니다.", sheetMode: "워크시트", sheetSingle: "모든 페이지를 한 시트에", sheetPerPage: "페이지마다 한 시트", pageSheet: "{n}페이지", resultExcel: (p, r) => `${p}페이지를 Excel로 변환했습니다(${r}행).`, warnNoTextExcel: "스캔한 PDF로 보입니다. 먼저 ‘PDF OCR’로 글자를 인식한 뒤 Excel로 변환하세요.",
};

/** 處理工具（壓縮、浮水印、頁碼、加密、解除密碼） */
const process: ProcessStrings = {
  level: "압축 수준", levelLow: "약하게: 화질 우선", levelMedium: "권장: 좋은 화질, 훨씬 작은 파일", levelHigh: "강하게: 가장 작은 파일", runCompress: "PDF 압축",
  compressProgress: (p, i, n) => n > 1 ? `파일 ${i}/${n} 압축 중… ${p}%` : `압축 중… ${p}%`, compressCancel: "취소", compressCancelled: "압축을 취소했습니다. 파일은 만들어지지 않았습니다.", resultCompressed: (b, a, p) => `${b}에서 ${a}로 줄였습니다(−${p}%).`, resultNoGain: "이 PDF는 이미 충분히 압축되어 더 작아지지 않았습니다.", noGainTitle: "파일이 작아지지 않았습니다", littleGainTitle: "파일이 거의 작아지지 않았습니다",
  wmText: "워터마크 문구", wmDefault: "대외비", wmUseImage: "이미지 사용", wmImage: "이미지", wmSize: "크기", wmOpacity: "불투명도", wmAngle: "각도", wmColor: "색상",
  position: "위치", posCenter: "가운데", posTile: "페이지 전체에 반복", posTopLeft: "왼쪽 위", posTopCenter: "위쪽 가운데", posTopRight: "오른쪽 위",
  posBottomLeft: "왼쪽 아래", posBottomCenter: "아래쪽 가운데", posBottomRight: "오른쪽 아래", runWatermark: "워터마크 추가", errNoWatermark: "문구를 입력하거나 이미지를 선택하세요.",
  wmFont: "글꼴", fontSans: "고딕", fontSerif: "명조", fontKai: "해서체", fontMono: "고정폭", wmBold: "굵게", wmItalic: "기울임", wmFontSize: "글자 크기", posLeft: "왼쪽 가운데", posRight: "오른쪽 가운데", wmGapX: "가로 간격", wmGapY: "세로 간격", wmStagger: "한 줄씩 엇갈리게", wmDragHint: "미리보기에서 워터마크를 끌어 원하는 위치에 놓을 수도 있습니다.",
  pnFormat: "형식", pnStart: "시작 번호", pnSize: "글자 크기", pnSkipFirst: "첫 페이지(표지) 제외", runNumbers: "페이지 번호 추가",
  password: "암호", confirm: "암호 확인", mismatch: "암호가 일치하지 않습니다.", badChars: "암호에 쉼표는 사용할 수 없습니다.", allowPrint: "인쇄 허용", allowCopy: "텍스트 복사 허용", allowEdit: "편집 허용",
  runProtect: "PDF 보호", protectNote: "암호를 잊어버리면 복구할 수 없으니 잘 보관하세요.",
  unlockPassword: "암호", runUnlock: "암호 해제", errBadPassword: "암호가 틀렸습니다.", errNotEncrypted: "이 PDF는 암호로 보호되어 있지 않습니다.", noPasswordNeeded: "이 파일은 암호 없이 열립니다. 사용 제한만 해제합니다.",
};

/** 第三批工具（裁切、調整尺寸、擷取、文件資訊、修復、表單、比較、OCR、憑證簽章） */
const more: MoreStrings = {
  noScaleNote: "내용은 원래 크기를 유지하며, 새 페이지를 벗어나는 부분은 잘립니다.",
  cropModeMargins: "모든 페이지에서 같은 여백 자르기", cropModeAuto: "페이지마다 흰 여백 자동으로 자르기", top: "위", right: "오른쪽", bottom: "아래", left: "왼쪽", unitMm: "mm",
  detect: "이 페이지에서 감지", padding: "남길 여백(mm)", previewPage: "미리 볼 페이지", runCrop: "PDF 자르기",
  cropNote: "자르기는 상자 밖을 숨길 뿐 내용을 지우지 않습니다. 내용을 완전히 지우려면 ‘PDF 가리기’를 사용하세요.",
  errCropTooSmall: "페이지가 너무 조금만 남습니다. 여백을 줄여 주세요.", errNothingToCrop: "자를 흰 여백을 찾지 못했습니다.",
  resultCropped: n => `${n}페이지를 잘랐습니다.`,
  paper: "용지 크기", custom: "사용자 지정", width: "너비(mm)", height: "높이(mm)", orientation: "방향", oriAuto: "각 페이지 방향 유지", portrait: "세로", landscape: "가로",
  scaleFit: "내용을 새 크기에 맞게 확대·축소", runResize: "페이지 크기 변경", resultResized: (n, p) => `${n}페이지를 ${p}(으)로 바꿨습니다.`,
  extractHint: "새 PDF에 넣을 페이지를 클릭하세요.", selected: (n, t) => `${t}페이지 중 ${n}페이지 선택`, selectAll: "모두 선택", selectNone: "선택 해제",
  separate: "선택한 페이지를 각각 별도 PDF로 저장", runExtract: "페이지 추출", errPickPages: "한 페이지 이상 선택하세요.",
  fTitle: "제목", fAuthor: "작성자", fSubject: "주제", fKeywords: "키워드", fCreator: "작성 프로그램", fProducer: "PDF 생성 프로그램", created: "만든 날짜", modified: "수정한 날짜",
  hiddenTitle: "이 파일에 숨어 있는 정보", hidXmp: "XMP 메타데이터(문서 정보의 또 다른 사본)", hidAttachments: n => `첨부 파일 ${n}개`,
  hidScripts: "JavaScript", hidPrivate: "앱 전용 데이터 또는 페이지 미리보기", hidComments: n => `주석·형광펜 ${n}개`, hidNone: "숨은 정보를 찾지 못했습니다.",
  removeTitle: "제거", rmMetadata: "모든 문서 정보와 날짜(제목, 작성자 등)", rmAttachments: "첨부 파일", rmScripts: "JavaScript", rmPrivate: "앱 전용 데이터와 미리보기", rmComments: "주석과 형광펜",
  runMeta: "PDF 저장", metaNote: "파일 전체를 다시 쓰기 때문에 이전 정보가 파일 안에 남지 않습니다.", resultMeta: "새 문서 정보로 저장했습니다.",
  runRepair: "PDF 복구", repairIntro: "손상된 파일 구조를 다시 만들고 깨끗한 사본을 저장합니다. 열리지 않거나, 페이지가 비어 보이거나, 오류가 나는 PDF에 사용하세요.",
  resultRepaired: p => `복구했습니다. 손상된 구조를 다시 만들어 ${p}페이지를 되살렸습니다.`,
  resultHealthy: p => `손상을 찾지 못했습니다. 파일(${p}페이지)을 정리해 다시 저장했습니다.`,
  badPages: l => `다음 페이지는 읽을 수 없어 비어 보일 수 있습니다: ${l}`, errRepair: "손상이 심해 복구할 수 없거나 PDF가 아닙니다.", repairLostTitle: "파일은 열리지만 일부 내용은 복구하지 못했습니다", lostPages: l => `${l}페이지의 내용은 파일에 남아 있지 않아 빈 페이지로 남겼습니다.`,
  batchHint: "파일을 더 추가하면 한 번에 모두 압축할 수 있습니다.", runCompressAll: n => `PDF ${n}개 압축`,
  resultBatch: (n, b, a, p) => `파일 ${n}개 압축 완료: ${b} → ${a}(−${p}%).`,
  badDate: (l, f) => `‘${l}’에 올바른 날짜를 입력하세요. 형식: ${f.toUpperCase()}`, dateExample: (d) => `예: ${d}`, multiHint: "여러 개를 고를 수 있는 목록은 Ctrl(Mac은 ⌘)을 누른 채 클릭하세요.",
  formCount: n => `입력할 수 있는 항목이 ${n}개 있습니다. 항목을 클릭해 입력하세요.`, noFields: "이 PDF에는 입력할 수 있는 양식 항목이 없습니다.", noFieldsHint: "편집기의 ‘텍스트 추가’로 페이지 어디에나 입력할 수 있습니다.", noFieldsLink: "PDF 편집 열기", flatten: "양식 평탄화(입력한 내용을 페이지에 고정해 나중에 바꿀 수 없음)", runFill: "입력한 PDF 저장", resultFilled: "입력한 PDF가 준비되었습니다.", sigField: "서명 항목: ‘PDF 서명’으로 서명하세요",
  cmpOld: "원본", cmpNew: "새 버전", cmpChooseOld: "원본 PDF 선택", cmpChooseNew: "새 버전 선택", cmpWorking: "비교 중…", cmpIdentical: "두 문서의 텍스트에 차이가 없습니다.", cmpSummary: (a, r, c) => `추가 ${a}곳, 삭제 ${r}곳, 변경 ${c}곳`, cmpAdded: "추가", cmpRemoved: "삭제", cmpChanged: "변경", cmpDownload: "표시한 파일 다운로드(ZIP)", cmpNote: "텍스트를 비교합니다. 이미지나 레이아웃만 다른 부분은 찾지 못합니다.", cmpNoText: "한 파일에 텍스트가 없어(스캔본일 수 있음) 비교할 수 없습니다. 먼저 OCR로 텍스트를 인식하세요.", cmpAgain: "다른 파일 비교",
  ocrLangs: "문서의 언어", ocrLangHint: "문서에 쓰인 언어만 고르세요. 하나 늘 때마다 1–2MB를 내려받고 시간도 더 걸립니다.", ocrSkipText: "이미 텍스트가 있는 페이지는 건너뛰기", ocrSaveText: "인식한 텍스트를 .txt 파일로도 저장", runOcr: "텍스트 인식", ocrLoading: "OCR 엔진을 불러오는 중…", ocrProgress: (i, n, p) => `${n}페이지 중 ${i}페이지 인식 중… ${p}%`, ocrDone: n => `${n}페이지의 텍스트를 인식했습니다. 이제 검색하고 복사할 수 있습니다.`, ocrNothing: "모든 페이지에 이미 텍스트가 있어 인식할 것이 없습니다.", ocrNoLang: "언어를 하나 이상 고르세요.", ocrCancel: "취소", ocrCancelled: "텍스트 인식을 취소했습니다. 파일은 만들어지지 않았습니다.", ocrFailed: "OCR 엔진을 불러오지 못했습니다. 연결을 확인하고 다시 시도하세요.", ocrNote: "인식은 기기에서 진행되므로 페이지가 많으면 시간이 걸립니다.", ocrNoTextFound: "텍스트를 인식하지 못했습니다. 스캔이 선명한지, 언어가 맞는지 확인하세요.",
  dsCert: "인증서 파일(.p12/.pfx)", dsPassword: "인증서 비밀번호", dsReason: "서명 사유(선택)", dsLocation: "장소(선택)", dsVisible: "마지막 페이지 오른쪽 아래에 서명 정보 표시", dsRun: "디지털 서명", dsNote: "인증서와 비밀번호는 브라우저 안에서만 사용되며 업로드되지 않습니다. 보안 토큰·IC 카드 인증서는 웹 페이지에서 읽을 수 없으니 내보낼 수 있는 .p12/.pfx 파일을 사용하세요.", dsNeedCert: "먼저 인증서 파일을 선택하세요.", dsDone: n => `“${n}” 인증서로 디지털 서명했습니다. 서명 후 파일을 바꾸면(다른 도구로 처리하는 것 포함) 서명이 무효가 됩니다.`, dsSelfSigned: "자체 서명 인증서입니다. Acrobat에서는 서명자 신원을 알 수 없다고 표시되지만, 서명 후 문서가 바뀌지 않았다는 것은 확인할 수 있습니다.", dsBadPassword: "인증서 비밀번호가 틀렸습니다.", dsBadCert: "올바른 .p12/.pfx 인증서 파일이 아닙니다.", dsNoKey: "인증서 파일에 개인 키가 없어(공개 인증서만 내보냈을 수 있음) 서명할 수 없습니다.", dsUnsupportedKey: "이 인증서의 키 유형은 지원하지 않습니다. RSA 키와 ECC 키(P-256, P-384, P-521)를 지원합니다.", dsNotForSigning: "이 인증서는 서명에 사용할 수 없습니다(용도가 암호화 등으로 제한됨). 서명용 인증서를 사용하세요.", dsAlready: "이 PDF에는 이미 디지털 서명이 있습니다. 다시 서명하면 기존 서명이 무효가 되므로 여기서는 서명할 수 없습니다.", dsTooBig: "인증서 체인이 너무 길어 서명에 들어가지 않습니다.", dsExpired: (a, b) => `인증서가 지금은 유효하지 않습니다(유효 기간 ${a} ~ ${b}).`, dsStampTitle: "디지털 서명", dsStampBy: n => `서명자: ${n}`, dsStampDate: d => `일시: ${d}`, dsStampReason: r => `사유: ${r}`,
  ocrQuality: "인식 품질", ocrFast: "빠름(다운로드 작음)", ocrBest: "정확(느림, 처음에 약 30 MB)", ocrQualityHint: "‘정확’은 PaddleOCR로 인식해 중국어·일본어, 서식, 품질이 나쁜 스캔에서 오인식이 크게 줄어듭니다. 다운로드는 처음 한 번뿐이고 이후에는 브라우저 캐시에서 불러옵니다. 한국어는 한국어 전용 모델(처음에 약 20 MB)을 사용합니다. 한국어를 중국어·일본어와 함께 고르면 두 모델로 함께 인식해 줄마다 결과를 합칩니다(처음에 약 38 MB).", previewLoading: "미리보기 불러오는 중…", ocrRotate: "먼저 페이지 방향 바로잡기", rotNone: "이미 바른 방향", rotRight: "오른쪽으로 90° 회전", rot180: "180° 회전", rotLeft: "왼쪽으로 90° 회전", ocrRotateHint: "거꾸로 되었거나 옆으로 누운 페이지는 자동으로 바로 세웁니다. 여기서는 모든 페이지를 한꺼번에 회전합니다. 미리보기에서 글자가 바로 보이는지 확인한 뒤 시작하세요. 저장되는 PDF도 회전된 방향으로 저장됩니다.", ocrTurned: p => `${p}페이지가 거꾸로 되었거나 옆으로 누워 있어 자동으로 바로 세운 뒤 인식했습니다(저장되는 PDF도 바로 선 방향입니다).`, ocrLowQuality: p => `${p}페이지의 글자는 알아보기 어려워(사진, 작은 글자, 흐린 스캔) 결과에 오류가 많을 수 있습니다.`, ocrTryBest: "‘정확’으로 다시 해 보세요.", ocrLowTitle: "완료했지만 일부 페이지는 정확하지 않을 수 있습니다",
};

export default define("ko", { ui, annot, tools, convert, process, more });
