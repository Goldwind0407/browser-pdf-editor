// 工具頁（合併、分割、整理…）共用的介面文字，9 種語言。tests/i18n.test.ts 檢查缺漏。
import type { LocaleCode } from "./ui";

/** 頁面範圍的例子：配合實際頁數（3 頁的檔案不會出現「8-3」） */
const rangeExample = (n: number) => n >= 9 ? `1-3, 5, 8-${n}` : n >= 4 ? `1-2, 4-${n}` : n >= 2 ? `1, ${n}` : "1";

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

const en: ToolStrings = {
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

const zhTW: ToolStrings = {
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

const zhCN: ToolStrings = {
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

const ja: ToolStrings = {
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

const ko: ToolStrings = {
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

const es: ToolStrings = {
  goUnlock: "Quitar la contraseña", lockedTitle: (n) => `«${n}» está protegido con contraseña`, lockedNote: "Escribe la contraseña para abrirlo. Se quita solo en este navegador; no se sube nada.", cancel: "Cancelar", dismiss: "Cerrar", handoffLost: "No se pudo traer el archivo de la página anterior. Vuelve a elegirlo.", noTextTitle: "No se encontró texto", ocrFirst: "Reconocer el texto con OCR", downloadAnyway: "Descargar igualmente", reverseRange: (p, a, b) => `«${p}» pone las páginas ${a} a ${b} en orden inverso.`,
  chooseFiles: "Elegir archivos PDF", chooseFile: "Elegir archivo PDF", dropFiles: "o arrastra los PDF aquí", dropFile: "o arrastra un PDF aquí", addMore: "Añadir más archivos", remove: "Quitar",
  pdfCount: n => `${n} PDF`, pages: n => `${n} página${n === 1 ? "" : "s"}`, processing: "Procesando…", loading: "Leyendo archivo…", done: "¡Listo!", download: "Descargar PDF", downloadAs: k => `Descargar ${k}`,
  downloadZip: n => `Descargar ${n} archivos (ZIP)`, startOver: "Empezar de nuevo", dragHint: "Arrastra para cambiar el orden.",
  errNotPdf: n => `«${n}» no es un PDF válido.`, errEmptyPdf: n => `«${n}» no tiene páginas.`, errEncrypted: n => `«${n}» está protegido con contraseña. Desbloquéalo primero.`, errNoPages: "Deja al menos una página.", errOutOfMemory: "El navegador se quedó sin memoria al procesar este archivo. Cierre otras pestañas, recargue la página y vuelva a intentarlo, o divida antes el archivo en partes más pequeñas.",
  errNeedFiles: "Añade al menos dos archivos PDF.", errBadRange: d => `No se entiende el rango de páginas: ${d}`, errOutOfRange: (d, n) => `«${d}» supera el número de páginas (este archivo tiene ${n}).`, errGeneric: m => `Algo salió mal: ${m}`,
  mergeTotalWarn: t => `Total: ${t} MB. Las uniones grandes usan mucha memoria; si el navegador se ralentiza o se cierra, únelos en lotes más pequeños.`, mergeTotalTooBig: (t, l) => `El total (${t} MB) supera lo que este dispositivo puede unir de una vez (${l} MB). Únelos en lotes y luego une los resultados.`,
  runMerge: "Unir PDF", runSplit: "Dividir PDF", runOrganize: "Guardar PDF", runRotate: "Girar PDF", runDelete: "Eliminar páginas",
  splitByRanges: "Rangos personalizados", splitEvery: "Cada página en un archivo", rangesLabel: "Rangos de páginas (cada coma = un archivo)", rangesHint: n => `Por ejemplo ${rangeExample(n)}`,
  rotateLeft: "Girar a la izquierda", rotateRight: "Girar a la derecha", rotateAllLeft: "Todas a la izquierda", rotateAllRight: "Todas a la derecha",
  deletePage: "Eliminar", restorePage: "Restaurar", moveEarlier: "Mover antes", moveLater: "Mover después", movedTo: (k, n) => `Ahora es ${k} de ${n}.`, wasPage: n => `antes p. ${n}`, deleteHint: "Haz clic en las páginas que quieres quitar.", deletingCount: (n, t) => `Se quitarán ${n} de ${t} páginas`,
  keepOne: "Deja al menos una página.", resultMerged: p => `Unido en un PDF de ${p} página${p === 1 ? "" : "s"}.`, resultFiles: n => (n === 1 ? "Se creó 1 archivo." : `Se crearon ${n} archivos.`), resultPages: p => `El PDF resultante tiene ${p} página${p === 1 ? "" : "s"}.`,
};

const ptBR: ToolStrings = {
  goUnlock: "Remover a senha", lockedTitle: (n) => `“${n}” está protegido por senha`, lockedNote: "Digite a senha para abri-lo. Ela é removida só neste navegador; nada é enviado.", cancel: "Cancelar", dismiss: "Fechar", handoffLost: "Não foi possível trazer o arquivo da página anterior. Escolha-o de novo.", noTextTitle: "Nenhum texto encontrado", ocrFirst: "Reconhecer o texto com OCR", downloadAnyway: "Baixar mesmo assim", reverseRange: (p, a, b) => `“${p}” coloca as páginas ${a} a ${b} em ordem inversa.`,
  chooseFiles: "Escolher arquivos PDF", chooseFile: "Escolher arquivo PDF", dropFiles: "ou arraste os PDFs para cá", dropFile: "ou arraste um PDF para cá", addMore: "Adicionar mais arquivos", remove: "Remover",
  pdfCount: n => `${n} PDF${n === 1 ? "" : "s"}`, pages: n => `${n} página${n === 1 ? "" : "s"}`, processing: "Processando…", loading: "Lendo arquivo…", done: "Pronto!", download: "Baixar PDF", downloadAs: k => `Baixar ${k}`,
  downloadZip: n => `Baixar ${n} arquivos (ZIP)`, startOver: "Começar de novo", dragHint: "Arraste para mudar a ordem.",
  errNotPdf: n => `“${n}” não é um PDF válido.`, errEmptyPdf: n => `“${n}” não tem páginas.`, errEncrypted: n => `“${n}” está protegido por senha. Desbloqueie primeiro.`, errNoPages: "Mantenha pelo menos uma página.", errOutOfMemory: "O navegador ficou sem memória ao processar este arquivo. Feche outras abas, recarregue a página e tente de novo, ou divida o arquivo em partes menores antes.",
  errNeedFiles: "Adicione pelo menos dois arquivos PDF.", errBadRange: d => `Não foi possível entender o intervalo: ${d}`, errOutOfRange: (d, n) => `“${d}” passa do número de páginas (este arquivo tem ${n}).`, errGeneric: m => `Algo deu errado: ${m}`,
  mergeTotalWarn: t => `Total: ${t} MB. Junções grandes usam muita memória; se o navegador ficar lento ou travar, junte em lotes menores.`, mergeTotalTooBig: (t, l) => `O total (${t} MB) passa do que este dispositivo consegue juntar de uma vez (${l} MB). Junte em lotes e depois junte os resultados.`,
  runMerge: "Juntar PDF", runSplit: "Dividir PDF", runOrganize: "Salvar PDF", runRotate: "Girar PDF", runDelete: "Excluir páginas",
  splitByRanges: "Intervalos personalizados", splitEvery: "Cada página em um arquivo", rangesLabel: "Intervalos de páginas (cada vírgula = um arquivo)", rangesHint: n => `Por exemplo ${rangeExample(n)}`,
  rotateLeft: "Girar para a esquerda", rotateRight: "Girar para a direita", rotateAllLeft: "Todas à esquerda", rotateAllRight: "Todas à direita",
  deletePage: "Excluir", restorePage: "Restaurar", moveEarlier: "Mover para antes", moveLater: "Mover para depois", movedTo: (k, n) => `Agora é ${k} de ${n}.`, wasPage: n => `antes p. ${n}`, deleteHint: "Clique nas páginas que deseja remover.", deletingCount: (n, t) => `${n} de ${t} páginas serão removidas`,
  keepOne: "Mantenha pelo menos uma página.", resultMerged: p => `Juntado em um PDF de ${p} página${p === 1 ? "" : "s"}.`, resultFiles: n => (n === 1 ? "1 arquivo criado." : `${n} arquivos criados.`), resultPages: p => `O PDF gerado tem ${p} página${p === 1 ? "" : "s"}.`,
};

const de: ToolStrings = {
  goUnlock: "PDF entsperren", lockedTitle: (n) => `„${n}“ ist passwortgeschützt`, lockedNote: "Gib das Passwort ein, um sie zu öffnen. Es wird nur in diesem Browser entfernt; nichts wird hochgeladen.", cancel: "Abbrechen", dismiss: "Schließen", handoffLost: "Die Datei konnte nicht von der vorigen Seite übernommen werden. Bitte wähle sie noch einmal aus.", noTextTitle: "Kein Text gefunden", ocrFirst: "Text zuerst per OCR erkennen", downloadAnyway: "Trotzdem herunterladen", reverseRange: (p, a, b) => `„${p}“ ordnet die Seiten ${a} bis ${b} rückwärts an.`,
  chooseFiles: "PDF-Dateien auswählen", chooseFile: "PDF-Datei auswählen", dropFiles: "oder PDFs hierher ziehen", dropFile: "oder PDF hierher ziehen", addMore: "Weitere Dateien hinzufügen", remove: "Entfernen",
  pdfCount: n => `${n} PDF${n === 1 ? "" : "s"}`, pages: n => `${n} Seite${n === 1 ? "" : "n"}`, processing: "Wird verarbeitet…", loading: "Datei wird gelesen…", done: "Fertig!", download: "PDF herunterladen", downloadAs: k => `${k} herunterladen`,
  downloadZip: n => `${n} Dateien herunterladen (ZIP)`, startOver: "Neu beginnen", dragHint: "Zum Sortieren ziehen.",
  errNotPdf: n => `„${n}“ ist keine gültige PDF.`, errEmptyPdf: n => `„${n}“ hat keine Seiten.`, errEncrypted: n => `„${n}“ ist passwortgeschützt. Zuerst entsperren.`, errNoPages: "Mindestens eine Seite behalten.", errOutOfMemory: "Dem Browser ist beim Verarbeiten dieser Datei der Speicher ausgegangen. Schließe andere Tabs, lade die Seite neu und versuche es erneut, oder teile die Datei vorher in kleinere Teile.",
  errNeedFiles: "Mindestens zwei PDF-Dateien hinzufügen.", errBadRange: d => `Seitenbereich nicht lesbar: ${d}`, errOutOfRange: (d, n) => `„${d}“ liegt außerhalb der Seitenzahl (diese Datei hat ${n} Seite${n === 1 ? "" : "n"}).`, errGeneric: m => `Etwas ist schiefgelaufen: ${m}`,
  mergeTotalWarn: t => `Gesamt ${t} MB. Große Zusammenführungen brauchen viel Speicher; wird der Browser langsam oder stürzt ab, in kleineren Gruppen zusammenführen.`, mergeTotalTooBig: (t, l) => `Gesamt ${t} MB ist mehr, als dieses Gerät auf einmal zusammenführen kann (${l} MB). Bitte in Gruppen zusammenführen und danach die Ergebnisse.`,
  runMerge: "PDF zusammenfügen", runSplit: "PDF teilen", runOrganize: "PDF speichern", runRotate: "PDF drehen", runDelete: "Seiten löschen",
  splitByRanges: "Eigene Bereiche", splitEvery: "Jede Seite als eigene Datei", rangesLabel: "Seitenbereiche (jedes Komma = eine Datei)", rangesHint: n => `Zum Beispiel ${rangeExample(n)}`,
  rotateLeft: "Nach links drehen", rotateRight: "Nach rechts drehen", rotateAllLeft: "Alle nach links", rotateAllRight: "Alle nach rechts",
  deletePage: "Löschen", restorePage: "Wiederherstellen", moveEarlier: "Nach vorne", moveLater: "Nach hinten", movedTo: (k, n) => `Jetzt ${k} von ${n}.`, wasPage: n => `vorher S. ${n}`, deleteHint: "Seiten anklicken, die entfernt werden sollen.", deletingCount: (n, t) => `${n} von ${t} Seiten werden entfernt`,
  keepOne: "Mindestens eine Seite behalten.", resultMerged: p => `Zu einer PDF mit ${p} Seite${p === 1 ? "" : "n"} zusammengefügt.`, resultFiles: n => (n === 1 ? "1 Datei erstellt." : `${n} Dateien erstellt.`), resultPages: p => `Die erzeugte PDF hat ${p} Seite${p === 1 ? "" : "n"}.`,
};

const fr: ToolStrings = {
  goUnlock: "Retirer le mot de passe", lockedTitle: (n) => `« ${n} » est protégé par un mot de passe`, lockedNote: "Saisissez le mot de passe pour l’ouvrir. Il est retiré uniquement dans ce navigateur ; rien n’est envoyé.", cancel: "Annuler", dismiss: "Fermer", handoffLost: "Le fichier n’a pas pu être repris de la page précédente. Choisissez-le à nouveau.", noTextTitle: "Aucun texte trouvé", ocrFirst: "Reconnaître le texte avec l’OCR", downloadAnyway: "Télécharger quand même", reverseRange: (p, a, b) => `« ${p} » met les pages ${a} à ${b} dans l’ordre inverse.`,
  chooseFiles: "Choisir des fichiers PDF", chooseFile: "Choisir un fichier PDF", dropFiles: "ou déposez des PDF ici", dropFile: "ou déposez un PDF ici", addMore: "Ajouter des fichiers", remove: "Retirer",
  pdfCount: n => `${n} PDF`, pages: n => `${n} page${n === 1 ? "" : "s"}`, processing: "Traitement…", loading: "Lecture du fichier…", done: "Terminé !", download: "Télécharger le PDF", downloadAs: k => `Télécharger le fichier ${k}`,
  downloadZip: n => `Télécharger ${n} fichiers (ZIP)`, startOver: "Recommencer", dragHint: "Faites glisser pour changer l’ordre.",
  errNotPdf: n => `« ${n} » n’est pas un PDF valide.`, errEmptyPdf: n => `« ${n} » ne contient aucune page.`, errEncrypted: n => `« ${n} » est protégé par un mot de passe. Déverrouillez-le d’abord.`, errNoPages: "Gardez au moins une page.", errOutOfMemory: "Le navigateur manque de mémoire pour traiter ce fichier. Fermez d’autres onglets, rechargez la page et réessayez, ou divisez d’abord le fichier en parties plus petites.",
  errNeedFiles: "Ajoutez au moins deux fichiers PDF.", errBadRange: d => `Plage de pages illisible : ${d}`, errOutOfRange: (d, n) => `« ${d} » dépasse le nombre de pages (ce fichier en a ${n}).`, errGeneric: m => `Une erreur s’est produite : ${m}`,
  mergeTotalWarn: t => `Total : ${t} Mo. Les grosses fusions utilisent beaucoup de mémoire ; si le navigateur ralentit ou plante, fusionnez par lots plus petits.`, mergeTotalTooBig: (t, l) => `Le total (${t} Mo) dépasse ce que cet appareil peut fusionner d’un coup (${l} Mo). Fusionnez par lots, puis fusionnez les résultats.`,
  runMerge: "Fusionner les PDF", runSplit: "Diviser le PDF", runOrganize: "Enregistrer le PDF", runRotate: "Faire pivoter", runDelete: "Supprimer les pages",
  splitByRanges: "Plages personnalisées", splitEvery: "Chaque page dans un fichier", rangesLabel: "Plages de pages (chaque virgule = un fichier)", rangesHint: n => `Par exemple ${rangeExample(n)}`,
  rotateLeft: "Pivoter à gauche", rotateRight: "Pivoter à droite", rotateAllLeft: "Toutes à gauche", rotateAllRight: "Toutes à droite",
  deletePage: "Supprimer", restorePage: "Restaurer", moveEarlier: "Déplacer avant", moveLater: "Déplacer après", movedTo: (k, n) => `Maintenant ${k} sur ${n}.`, wasPage: n => `avant p. ${n}`, deleteHint: "Cliquez sur les pages à retirer.", deletingCount: (n, t) => `${n} pages sur ${t} seront retirées`,
  keepOne: "Gardez au moins une page.", resultMerged: p => `Fusionné en un PDF de ${p} page${p === 1 ? "" : "s"}.`, resultFiles: n => (n === 1 ? "1 fichier créé." : `${n} fichiers créés.`), resultPages: p => `Le PDF obtenu compte ${p} page${p === 1 ? "" : "s"}.`,
};

export const TOOLS_UI: Record<LocaleCode, ToolStrings> = { en, "zh-TW": zhTW, "zh-CN": zhCN, ja, ko, es, "pt-BR": ptBR, de, fr };
