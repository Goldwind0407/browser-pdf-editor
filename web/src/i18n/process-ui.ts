// 處理工具（壓縮、浮水印、頁碼、加密、解除密碼）的介面文字，9 種語言。
import type { LocaleCode } from "./ui";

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

export const PROCESS_UI: Record<LocaleCode, ProcessStrings> = {
  en: {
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
  },
  "zh-TW": {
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
  },
  "zh-CN": {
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
  },
  ja: {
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
  },
  ko: {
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
  },
  es: {
    level: "Nivel de compresión", levelLow: "Bajo: máxima calidad", levelMedium: "Recomendado: buena calidad, mucho más pequeño", levelHigh: "Alto: archivo más pequeño", runCompress: "Comprimir PDF",
    compressProgress: (p, i, n) => n > 1 ? `Comprimiendo archivo ${i} de ${n}… ${p} %` : `Comprimiendo… ${p} %`, compressCancel: "Cancelar", compressCancelled: "Compresión cancelada. No se creó ningún archivo.", resultCompressed: (b, a, p) => `Reducido de ${b} a ${a} (−${p} %).`, resultNoGain: "Este PDF ya está bien comprimido, así que no se redujo.", noGainTitle: "El archivo no se redujo", littleGainTitle: "El archivo apenas se redujo",
    wmText: "Texto de la marca de agua", wmDefault: "CONFIDENCIAL", wmUseImage: "Usar una imagen", wmImage: "Imagen", wmSize: "Tamaño", wmOpacity: "Opacidad", wmAngle: "Ángulo", wmColor: "Color",
    position: "Posición", posCenter: "Centro", posTile: "Repetir en toda la página", posTopLeft: "Arriba a la izquierda", posTopCenter: "Arriba al centro", posTopRight: "Arriba a la derecha",
    posBottomLeft: "Abajo a la izquierda", posBottomCenter: "Abajo al centro", posBottomRight: "Abajo a la derecha", runWatermark: "Añadir marca de agua", errNoWatermark: "Escribe un texto o elige una imagen.",
    wmFont: "Fuente", fontSans: "Sans serif", fontSerif: "Serif", fontKai: "Pincel (Kai)", fontMono: "Monoespaciada", wmBold: "Negrita", wmItalic: "Cursiva", wmFontSize: "Tamaño de letra", posLeft: "Centro izquierda", posRight: "Centro derecha", wmGapX: "Espaciado horizontal", wmGapY: "Espaciado vertical", wmStagger: "Desplazar filas alternas", wmDragHint: "También puedes arrastrar la marca de agua en la vista previa para colocarla donde quieras.",
    pnFormat: "Formato", pnStart: "Primer número", pnSize: "Tamaño de letra", pnSkipFirst: "Omitir la primera página (portada)", runNumbers: "Numerar páginas",
    password: "Contraseña", confirm: "Repite la contraseña", mismatch: "Las contraseñas no coinciden.", badChars: "La contraseña no puede contener comas.", allowPrint: "Permitir imprimir", allowCopy: "Permitir copiar texto", allowEdit: "Permitir editar",
    runProtect: "Proteger PDF", protectNote: "Guarda bien la contraseña: si la olvidas no se puede recuperar.",
    unlockPassword: "Contraseña", runUnlock: "Desbloquear PDF", errBadPassword: "Contraseña incorrecta.", errNotEncrypted: "Este PDF no está protegido con contraseña.", noPasswordNeeded: "Este archivo se abre sin contraseña; se quitarán sus restricciones.",
  },
  "pt-BR": {
    level: "Nível de compressão", levelLow: "Leve: melhor qualidade", levelMedium: "Recomendado: boa qualidade, bem menor", levelHigh: "Forte: menor arquivo", runCompress: "Comprimir PDF",
    compressProgress: (p, i, n) => n > 1 ? `Comprimindo arquivo ${i} de ${n}… ${p}%` : `Comprimindo… ${p}%`, compressCancel: "Cancelar", compressCancelled: "Compressão cancelada. Nenhum arquivo foi criado.", resultCompressed: (b, a, p) => `Reduzido de ${b} para ${a} (−${p}%).`, resultNoGain: "Este PDF já está bem comprimido, então não ficou menor.", noGainTitle: "O arquivo não ficou menor", littleGainTitle: "O arquivo quase não ficou menor",
    wmText: "Texto da marca d’água", wmDefault: "CONFIDENCIAL", wmUseImage: "Usar uma imagem", wmImage: "Imagem", wmSize: "Tamanho", wmOpacity: "Opacidade", wmAngle: "Ângulo", wmColor: "Cor",
    position: "Posição", posCenter: "Centro", posTile: "Repetir na página toda", posTopLeft: "Superior esquerdo", posTopCenter: "Superior central", posTopRight: "Superior direito",
    posBottomLeft: "Inferior esquerdo", posBottomCenter: "Inferior central", posBottomRight: "Inferior direito", runWatermark: "Adicionar marca d’água", errNoWatermark: "Digite um texto ou escolha uma imagem.",
    wmFont: "Fonte", fontSans: "Sem serifa", fontSerif: "Serifa", fontKai: "Pincel (Kai)", fontMono: "Monoespaçada", wmBold: "Negrito", wmItalic: "Itálico", wmFontSize: "Tamanho da fonte", posLeft: "Centro à esquerda", posRight: "Centro à direita", wmGapX: "Espaçamento horizontal", wmGapY: "Espaçamento vertical", wmStagger: "Deslocar linhas alternadas", wmDragHint: "Você também pode arrastar a marca d’água na prévia para colocá-la onde quiser.",
    pnFormat: "Formato", pnStart: "Primeiro número", pnSize: "Tamanho da fonte", pnSkipFirst: "Pular a primeira página (capa)", runNumbers: "Numerar páginas",
    password: "Senha", confirm: "Repita a senha", mismatch: "As senhas não coincidem.", badChars: "A senha não pode conter vírgulas.", allowPrint: "Permitir imprimir", allowCopy: "Permitir copiar texto", allowEdit: "Permitir editar",
    runProtect: "Proteger PDF", protectNote: "Guarde bem a senha: se esquecer, não é possível recuperá-la.",
    unlockPassword: "Senha", runUnlock: "Desbloquear PDF", errBadPassword: "Senha incorreta.", errNotEncrypted: "Este PDF não está protegido por senha.", noPasswordNeeded: "Este arquivo abre sem senha; as restrições serão removidas.",
  },
  de: {
    level: "Komprimierungsstufe", levelLow: "Leicht – beste Qualität", levelMedium: "Empfohlen – gute Qualität, viel kleiner", levelHigh: "Stark – kleinste Datei", runCompress: "PDF komprimieren",
    compressProgress: (p, i, n) => n > 1 ? `Datei ${i} von ${n} wird komprimiert… ${p} %` : `Wird komprimiert… ${p} %`, compressCancel: "Abbrechen", compressCancelled: "Komprimierung abgebrochen. Es wurde keine Datei erstellt.", resultCompressed: (b, a, p) => `Von ${b} auf ${a} verkleinert (−${p} %).`, resultNoGain: "Dieses PDF ist bereits gut komprimiert und wurde nicht kleiner.", noGainTitle: "Die Datei wurde nicht kleiner", littleGainTitle: "Die Datei wurde kaum kleiner",
    wmText: "Wasserzeichen-Text", wmDefault: "VERTRAULICH", wmUseImage: "Stattdessen ein Bild verwenden", wmImage: "Bild", wmSize: "Größe", wmOpacity: "Deckkraft", wmAngle: "Winkel", wmColor: "Farbe",
    position: "Position", posCenter: "Mitte", posTile: "Über die ganze Seite wiederholen", posTopLeft: "Oben links", posTopCenter: "Oben Mitte", posTopRight: "Oben rechts",
    posBottomLeft: "Unten links", posBottomCenter: "Unten Mitte", posBottomRight: "Unten rechts", runWatermark: "Wasserzeichen hinzufügen", errNoWatermark: "Text eingeben oder ein Bild wählen.",
    wmFont: "Schrift", fontSans: "Serifenlos", fontSerif: "Serifen", fontKai: "Pinsel (Kai)", fontMono: "Festbreite", wmBold: "Fett", wmItalic: "Kursiv", wmFontSize: "Schriftgröße", posLeft: "Mitte links", posRight: "Mitte rechts", wmGapX: "Horizontaler Abstand", wmGapY: "Vertikaler Abstand", wmStagger: "Jede zweite Reihe versetzen", wmDragHint: "Du kannst das Wasserzeichen auch in der Vorschau an jede beliebige Stelle ziehen.",
    pnFormat: "Format", pnStart: "Erste Nummer", pnSize: "Schriftgröße", pnSkipFirst: "Erste Seite (Deckblatt) auslassen", runNumbers: "Seitenzahlen hinzufügen",
    password: "Passwort", confirm: "Passwort wiederholen", mismatch: "Die Passwörter stimmen nicht überein.", badChars: "Das Passwort darf keine Kommas enthalten.", allowPrint: "Drucken erlauben", allowCopy: "Kopieren von Text erlauben", allowEdit: "Bearbeiten erlauben",
    runProtect: "PDF schützen", protectNote: "Bewahre das Passwort gut auf – es kann nicht wiederhergestellt werden.",
    unlockPassword: "Passwort", runUnlock: "PDF entsperren", errBadPassword: "Falsches Passwort.", errNotEncrypted: "Dieses PDF ist nicht passwortgeschützt.", noPasswordNeeded: "Diese Datei öffnet ohne Passwort; ihre Einschränkungen werden entfernt.",
  },
  fr: {
    level: "Niveau de compression", levelLow: "Léger : qualité maximale", levelMedium: "Recommandé : bonne qualité, bien plus léger", levelHigh: "Fort : fichier le plus petit", runCompress: "Compresser le PDF",
    compressProgress: (p, i, n) => n > 1 ? `Compression du fichier ${i} sur ${n}… ${p} %` : `Compression… ${p} %`, compressCancel: "Annuler", compressCancelled: "Compression annulée. Aucun fichier n’a été créé.", resultCompressed: (b, a, p) => `Réduit de ${b} à ${a} (−${p} %).`, resultNoGain: "Ce PDF est déjà bien compressé ; il n’a pas été réduit.", noGainTitle: "Le fichier n’a pas été réduit", littleGainTitle: "Le fichier a à peine été réduit",
    wmText: "Texte du filigrane", wmDefault: "CONFIDENTIEL", wmUseImage: "Utiliser une image", wmImage: "Image", wmSize: "Taille", wmOpacity: "Opacité", wmAngle: "Angle", wmColor: "Couleur",
    position: "Position", posCenter: "Centre", posTile: "Répéter sur toute la page", posTopLeft: "En haut à gauche", posTopCenter: "En haut au centre", posTopRight: "En haut à droite",
    posBottomLeft: "En bas à gauche", posBottomCenter: "En bas au centre", posBottomRight: "En bas à droite", runWatermark: "Ajouter le filigrane", errNoWatermark: "Saisissez un texte ou choisissez une image.",
    wmFont: "Police", fontSans: "Sans empattement", fontSerif: "Avec empattement", fontKai: "Pinceau (Kai)", fontMono: "Chasse fixe", wmBold: "Gras", wmItalic: "Italique", wmFontSize: "Taille du texte", posLeft: "Milieu gauche", posRight: "Milieu droit", wmGapX: "Espacement horizontal", wmGapY: "Espacement vertical", wmStagger: "Décaler une ligne sur deux", wmDragHint: "Vous pouvez aussi faire glisser le filigrane sur l’aperçu pour le placer où vous voulez.",
    pnFormat: "Format", pnStart: "Premier numéro", pnSize: "Taille du texte", pnSkipFirst: "Ignorer la première page (couverture)", runNumbers: "Numéroter les pages",
    password: "Mot de passe", confirm: "Confirmer le mot de passe", mismatch: "Les mots de passe ne correspondent pas.", badChars: "Le mot de passe ne peut pas contenir de virgule.", allowPrint: "Autoriser l’impression", allowCopy: "Autoriser la copie du texte", allowEdit: "Autoriser la modification",
    runProtect: "Protéger le PDF", protectNote: "Conservez bien le mot de passe : il est impossible de le récupérer.",
    unlockPassword: "Mot de passe", runUnlock: "Déverrouiller le PDF", errBadPassword: "Mot de passe incorrect.", errNotEncrypted: "Ce PDF n’est pas protégé par un mot de passe.", noPasswordNeeded: "Ce fichier s’ouvre sans mot de passe ; ses restrictions seront supprimées.",
  },
};
