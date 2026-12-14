// 轉換工具（圖片轉 PDF、PDF 轉圖片、PDF 轉 Word／Excel）的介面文字，9 種語言。
import type { LocaleCode } from "./ui";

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

export const CONVERT_UI: Record<LocaleCode, ConvertStrings> = {
  en: {
    orientFitNote: "Each page takes the shape of its image, so the orientation follows the image.",
    chooseImages: "Choose images", dropImages: "or drop JPG, PNG or other images here", imageNote: "JPG photos are placed as-is, with no quality loss.",
    pageSize: "Page size", sizeFit: "Same as image", sizeA4: "A4", sizeLetter: "US Letter",
    orientation: "Orientation", orientAuto: "Automatic", orientPortrait: "Portrait", orientLandscape: "Landscape",
    margin: "Margin", marginNone: "None", marginSmall: "Small", marginBig: "Large",
    runToPdf: "Convert to PDF", errNotImage: n => `“${n}” can’t be read as an image.`,
    format: "Image format", quality: "Resolution", qNormal: "Normal (96 dpi)", qHigh: "High (150 dpi)", qMax: "Very high (300 dpi)",
    pagesLabel: "Pages (leave blank for all)", runToImages: "Convert to images", resultImages: n => `Created ${n} image${n === 1 ? "" : "s"}.`, progress: (i, n) => `Working… ${i} / ${n}`,
    runToWord: "Convert to Word", wordNote: "Works best with text-based PDFs. Tables with ruled borders become real Word tables; other text is re-flowed into editable paragraphs, so borderless tables and multi-column layouts may look different.", resultWord: p => `Created a Word document from ${p} page${p === 1 ? "" : "s"}.`, warnNoText: "No text was found — this looks like a scanned PDF. The page images were included, but the text can’t be edited.",
    runToExcel: "Convert to Excel", excelNote: "Works best with text-based PDFs such as reports, statements and ledgers. Columns are found from ruled lines or from how the text lines up; amounts become real numbers you can add up.", sheetMode: "Worksheets", sheetSingle: "All pages in one sheet", sheetPerPage: "One sheet per page", pageSheet: "Page {n}", resultExcel: (p, r) => `Converted ${p} page${p === 1 ? "" : "s"} to Excel (${r} rows).`, warnNoTextExcel: "No text was found — this looks like a scanned PDF. Run OCR on it first, then convert it to Excel.",
  },
  "zh-TW": {
    orientFitNote: "每一頁都照圖片的形狀，方向跟著圖片，不用另外選。",
    chooseImages: "選擇圖片", dropImages: "或把 JPG、PNG 等圖片拖到這裡", imageNote: "JPG 照片原封不動放進 PDF，畫質不會變差。",
    pageSize: "頁面大小", sizeFit: "與圖片相同", sizeA4: "A4", sizeLetter: "Letter（美規）",
    orientation: "方向", orientAuto: "自動", orientPortrait: "直式", orientLandscape: "橫式",
    margin: "邊界", marginNone: "無", marginSmall: "小", marginBig: "大",
    runToPdf: "轉成 PDF", errNotImage: n => `「${n}」無法當成圖片讀取。`,
    format: "圖片格式", quality: "解析度", qNormal: "一般（96 dpi）", qHigh: "高（150 dpi）", qMax: "非常高（300 dpi）",
    pagesLabel: "頁面（留空＝全部）", runToImages: "轉成圖片", resultImages: n => `已產生 ${n} 張圖片。`, progress: (i, n) => `處理中… ${i} / ${n}`,
    runToWord: "轉成 Word", wordNote: "最適合文字型 PDF。有框線的表格會轉成 Word 表格；其他文字會重新排成可編輯的段落，所以沒有框線的表格、多欄版面可能和原本不同。", resultWord: p => `已把 ${p} 頁轉成 Word 文件。`, warnNoText: "找不到文字，這看起來是掃描檔。頁面圖片已放進文件，但文字無法編輯。",
    runToExcel: "轉成 Excel", excelNote: "最適合文字型 PDF，例如報表、對帳單、日記帳、分類帳。欄位依框線或文字的對齊方式判斷；金額會轉成數字，可以直接加總。", sheetMode: "工作表", sheetSingle: "全部頁面放同一個工作表", sheetPerPage: "每頁一個工作表", pageSheet: "第 {n} 頁", resultExcel: (p, r) => `已把 ${p} 頁轉成 Excel（共 ${r} 列）。`, warnNoTextExcel: "找不到文字，這看起來是掃描檔。請先用「OCR 文字辨識」辨識文字，再轉成 Excel。",
  },
  "zh-CN": {
    orientFitNote: "每一页都按图片的形状，方向跟随图片，不用另外选择。",
    chooseImages: "选择图片", dropImages: "或把 JPG、PNG 等图片拖到这里", imageNote: "JPG 照片原样放入 PDF，画质不会变差。",
    pageSize: "页面大小", sizeFit: "与图片相同", sizeA4: "A4", sizeLetter: "Letter（美规）",
    orientation: "方向", orientAuto: "自动", orientPortrait: "纵向", orientLandscape: "横向",
    margin: "边距", marginNone: "无", marginSmall: "小", marginBig: "大",
    runToPdf: "转换为 PDF", errNotImage: n => `“${n}”无法作为图片读取。`,
    format: "图片格式", quality: "分辨率", qNormal: "普通（96 dpi）", qHigh: "高（150 dpi）", qMax: "非常高（300 dpi）",
    pagesLabel: "页面（留空＝全部）", runToImages: "转换为图片", resultImages: n => `已生成 ${n} 张图片。`, progress: (i, n) => `处理中… ${i} / ${n}`,
    runToWord: "转换为 Word", wordNote: "最适合文字型 PDF。有框线的表格会转成 Word 表格；其他文字会重新排成可编辑的段落，所以没有框线的表格、多栏版面可能与原来不同。", resultWord: p => `已把 ${p} 页转换为 Word 文档。`, warnNoText: "找不到文字，这看起来是扫描件。页面图片已放入文档，但文字无法编辑。",
    runToExcel: "转换为 Excel", excelNote: "最适合文字型 PDF，例如报表、对账单、日记账、分类账。分列根据框线或文字的对齐方式判断；金额会转成数字，可以直接求和。", sheetMode: "工作表", sheetSingle: "所有页面放在同一个工作表", sheetPerPage: "每页一个工作表", pageSheet: "第 {n} 页", resultExcel: (p, r) => `已把 ${p} 页转换为 Excel（共 ${r} 行）。`, warnNoTextExcel: "找不到文字，这看起来是扫描件。请先用“OCR 文字识别”识别文字，再转换为 Excel。",
  },
  ja: {
    orientFitNote: "各ページは画像と同じ形になるので、向きは画像に合わせます。",
    chooseImages: "画像を選択", dropImages: "または JPG・PNG などの画像をここにドロップ", imageNote: "JPG 写真はそのまま PDF に入るので画質は落ちません。",
    pageSize: "ページサイズ", sizeFit: "画像と同じ", sizeA4: "A4", sizeLetter: "レター",
    orientation: "向き", orientAuto: "自動", orientPortrait: "縦", orientLandscape: "横",
    margin: "余白", marginNone: "なし", marginSmall: "小", marginBig: "大",
    runToPdf: "PDF に変換", errNotImage: n => `「${n}」は画像として読み込めません。`,
    format: "画像形式", quality: "解像度", qNormal: "標準（96 dpi）", qHigh: "高（150 dpi）", qMax: "最高（300 dpi）",
    pagesLabel: "ページ（空欄ですべて）", runToImages: "画像に変換", resultImages: n => `${n} 枚の画像を作成しました。`, progress: (i, n) => `処理中… ${i} / ${n}`,
    runToWord: "Word に変換", wordNote: "テキスト形式の PDF に最適です。罫線のある表は Word の表になります。それ以外の文字は編集できる段落として再配置されるため、罫線のない表や段組みは元と異なる場合があります。", resultWord: p => `${p} ページを Word 文書に変換しました。`, warnNoText: "文字が見つかりません。スキャンされた PDF のようです。ページ画像は含めましたが、文字は編集できません。",
    runToExcel: "Excel に変換", excelNote: "帳票、明細書、仕訳帳、元帳などテキスト形式の PDF に最適です。列は罫線または文字の並びから判断し、金額は数値になるのでそのまま合計できます。", sheetMode: "シート", sheetSingle: "全ページを 1 つのシートに", sheetPerPage: "1 ページごとに 1 シート", pageSheet: "{n} ページ", resultExcel: (p, r) => `${p} ページを Excel に変換しました（${r} 行）。`, warnNoTextExcel: "文字が見つかりません。スキャンした PDF のようです。先に「PDF の OCR」で文字を認識してから Excel に変換してください。",
  },
  ko: {
    orientFitNote: "각 페이지가 이미지 모양을 따르므로 방향도 이미지에 맞춰집니다.",
    chooseImages: "이미지 선택", dropImages: "또는 JPG, PNG 등 이미지를 여기에 끌어다 놓기", imageNote: "JPG 사진은 그대로 PDF에 들어가 화질이 떨어지지 않습니다.",
    pageSize: "페이지 크기", sizeFit: "이미지와 동일", sizeA4: "A4", sizeLetter: "레터",
    orientation: "방향", orientAuto: "자동", orientPortrait: "세로", orientLandscape: "가로",
    margin: "여백", marginNone: "없음", marginSmall: "작게", marginBig: "크게",
    runToPdf: "PDF로 변환", errNotImage: n => `“${n}”은(는) 이미지로 읽을 수 없습니다.`,
    format: "이미지 형식", quality: "해상도", qNormal: "보통(96dpi)", qHigh: "높음(150dpi)", qMax: "매우 높음(300dpi)",
    pagesLabel: "페이지(비워 두면 전체)", runToImages: "이미지로 변환", resultImages: n => `이미지 ${n}개를 만들었습니다.`, progress: (i, n) => `처리 중… ${i} / ${n}`,
    runToWord: "Word로 변환", wordNote: "텍스트 기반 PDF에 가장 적합합니다. 테두리가 있는 표는 Word 표로 바뀌고, 나머지 텍스트는 편집 가능한 문단으로 다시 배치되므로 테두리 없는 표나 다단 레이아웃은 원본과 다를 수 있습니다.", resultWord: p => `${p}페이지를 Word 문서로 변환했습니다.`, warnNoText: "텍스트를 찾지 못했습니다. 스캔한 PDF로 보입니다. 페이지 이미지는 포함했지만 텍스트는 편집할 수 없습니다.",
    runToExcel: "Excel로 변환", excelNote: "보고서, 명세서, 분개장, 원장 같은 텍스트 기반 PDF에 가장 적합합니다. 열은 테두리선이나 글자 정렬로 판단하고, 금액은 숫자로 바뀌어 바로 합계를 낼 수 있습니다.", sheetMode: "워크시트", sheetSingle: "모든 페이지를 한 시트에", sheetPerPage: "페이지마다 한 시트", pageSheet: "{n}페이지", resultExcel: (p, r) => `${p}페이지를 Excel로 변환했습니다(${r}행).`, warnNoTextExcel: "텍스트를 찾을 수 없습니다. 스캔한 PDF로 보입니다. 먼저 ‘PDF OCR’로 글자를 인식한 뒤 Excel로 변환하세요.",
  },
  es: {
    orientFitNote: "Cada página toma la forma de su imagen, así que la orientación sigue a la imagen.",
    chooseImages: "Elegir imágenes", dropImages: "o suelta aquí imágenes JPG, PNG u otras", imageNote: "Las fotos JPG se insertan tal cual, sin perder calidad.",
    pageSize: "Tamaño de página", sizeFit: "Igual que la imagen", sizeA4: "A4", sizeLetter: "Carta (EE. UU.)",
    orientation: "Orientación", orientAuto: "Automática", orientPortrait: "Vertical", orientLandscape: "Horizontal",
    margin: "Margen", marginNone: "Ninguno", marginSmall: "Pequeño", marginBig: "Grande",
    runToPdf: "Convertir a PDF", errNotImage: n => `No se puede leer “${n}” como imagen.`,
    format: "Formato de imagen", quality: "Resolución", qNormal: "Normal (96 ppp)", qHigh: "Alta (150 ppp)", qMax: "Muy alta (300 ppp)",
    pagesLabel: "Páginas (en blanco = todas)", runToImages: "Convertir a imágenes", resultImages: n => `Se crearon ${n} imagen${n === 1 ? "" : "es"}.`, progress: (i, n) => `Procesando… ${i} / ${n}`,
    runToWord: "Convertir a Word", wordNote: "Funciona mejor con PDF de texto. Las tablas con bordes se convierten en tablas de Word; el resto del texto se reorganiza en párrafos editables, así que las tablas sin bordes y los diseños en columnas pueden verse distintos.", resultWord: p => `Se creó un documento de Word a partir de ${p} página${p === 1 ? "" : "s"}.`, warnNoText: "No se encontró texto: parece un PDF escaneado. Se incluyeron las imágenes de las páginas, pero el texto no se puede editar.",
    runToExcel: "Convertir a Excel", excelNote: "Funciona mejor con PDF de texto, como informes, extractos y libros contables. Las columnas se detectan por los bordes o por la alineación del texto; los importes pasan a ser números que puedes sumar.", sheetMode: "Hojas", sheetSingle: "Todas las páginas en una hoja", sheetPerPage: "Una hoja por página", pageSheet: "Página {n}", resultExcel: (p, r) => `${p === 1 ? "1 página convertida" : `${p} páginas convertidas`} a Excel (${r} filas).`, warnNoTextExcel: "No se encontró texto: parece un PDF escaneado. Aplícale primero el OCR y luego conviértelo a Excel.",
  },
  "pt-BR": {
    orientFitNote: "Cada página fica com o formato da imagem, então a orientação acompanha a imagem.",
    chooseImages: "Escolher imagens", dropImages: "ou solte aqui imagens JPG, PNG e outras", imageNote: "Fotos JPG são inseridas como estão, sem perder qualidade.",
    pageSize: "Tamanho da página", sizeFit: "Igual à imagem", sizeA4: "A4", sizeLetter: "Carta (EUA)",
    orientation: "Orientação", orientAuto: "Automática", orientPortrait: "Retrato", orientLandscape: "Paisagem",
    margin: "Margem", marginNone: "Nenhuma", marginSmall: "Pequena", marginBig: "Grande",
    runToPdf: "Converter para PDF", errNotImage: n => `Não foi possível ler “${n}” como imagem.`,
    format: "Formato da imagem", quality: "Resolução", qNormal: "Normal (96 dpi)", qHigh: "Alta (150 dpi)", qMax: "Muito alta (300 dpi)",
    pagesLabel: "Páginas (em branco = todas)", runToImages: "Converter para imagens", resultImages: n => `${n} imagem${n === 1 ? "" : "ns"} criada${n === 1 ? "" : "s"}.`, progress: (i, n) => `Processando… ${i} / ${n}`,
    runToWord: "Converter para Word", wordNote: "Funciona melhor com PDFs de texto. Tabelas com bordas viram tabelas do Word; o resto do texto é reorganizado em parágrafos editáveis, então tabelas sem bordas e layouts em colunas podem ficar diferentes.", resultWord: p => `Documento do Word criado a partir de ${p} página${p === 1 ? "" : "s"}.`, warnNoText: "Nenhum texto encontrado: parece um PDF digitalizado. As imagens das páginas foram incluídas, mas o texto não pode ser editado.",
    runToExcel: "Converter para Excel", excelNote: "Funciona melhor com PDFs de texto, como relatórios, extratos e livros contábeis. As colunas são detectadas pelas bordas ou pelo alinhamento do texto; os valores viram números que você pode somar.", sheetMode: "Planilhas", sheetSingle: "Todas as páginas em uma planilha", sheetPerPage: "Uma planilha por página", pageSheet: "Página {n}", resultExcel: (p, r) => `${p === 1 ? "1 página convertida" : `${p} páginas convertidas`} para Excel (${r} linhas).`, warnNoTextExcel: "Nenhum texto encontrado: parece um PDF digitalizado. Faça o OCR primeiro e depois converta para Excel.",
  },
  de: {
    orientFitNote: "Jede Seite übernimmt die Form ihres Bildes, die Ausrichtung folgt also dem Bild.",
    chooseImages: "Bilder auswählen", dropImages: "oder JPG-, PNG- und andere Bilder hier ablegen", imageNote: "JPG-Fotos werden unverändert eingefügt – ohne Qualitätsverlust.",
    pageSize: "Seitengröße", sizeFit: "Wie das Bild", sizeA4: "A4", sizeLetter: "US Letter",
    orientation: "Ausrichtung", orientAuto: "Automatisch", orientPortrait: "Hochformat", orientLandscape: "Querformat",
    margin: "Rand", marginNone: "Kein", marginSmall: "Klein", marginBig: "Groß",
    runToPdf: "In PDF umwandeln", errNotImage: n => `„${n}“ kann nicht als Bild gelesen werden.`,
    format: "Bildformat", quality: "Auflösung", qNormal: "Normal (96 dpi)", qHigh: "Hoch (150 dpi)", qMax: "Sehr hoch (300 dpi)",
    pagesLabel: "Seiten (leer = alle)", runToImages: "In Bilder umwandeln", resultImages: n => `${n} Bild${n === 1 ? "" : "er"} erstellt.`, progress: (i, n) => `Wird verarbeitet… ${i} / ${n}`,
    runToWord: "In Word umwandeln", wordNote: "Am besten für textbasierte PDFs. Tabellen mit Rahmenlinien werden zu echten Word-Tabellen; übriger Text wird als bearbeitbare Absätze neu umbrochen, daher können Tabellen ohne Linien und mehrspaltige Layouts abweichen.", resultWord: p => `Word-Dokument aus ${p} Seite${p === 1 ? "" : "n"} erstellt.`, warnNoText: "Kein Text gefunden – das scheint ein gescanntes PDF zu sein. Die Seitenbilder wurden übernommen, der Text ist aber nicht bearbeitbar.",
    runToExcel: "In Excel umwandeln", excelNote: "Am besten für textbasierte PDFs wie Berichte, Kontoauszüge und Journale. Spalten werden anhand von Rahmenlinien oder der Textausrichtung erkannt; Beträge werden zu echten Zahlen, die sich summieren lassen.", sheetMode: "Tabellenblätter", sheetSingle: "Alle Seiten in einem Blatt", sheetPerPage: "Ein Blatt pro Seite", pageSheet: "Seite {n}", resultExcel: (p, r) => `${p} ${p === 1 ? "Seite" : "Seiten"} in Excel umgewandelt (${r} Zeilen).`, warnNoTextExcel: "Kein Text gefunden – das scheint ein gescanntes PDF zu sein. Führe zuerst die Texterkennung (OCR) aus und wandle es dann in Excel um.",
  },
  fr: {
    orientFitNote: "Chaque page prend la forme de son image : l’orientation suit donc l’image.",
    chooseImages: "Choisir des images", dropImages: "ou déposez ici des images JPG, PNG ou autres", imageNote: "Les photos JPG sont insérées telles quelles, sans perte de qualité.",
    pageSize: "Format de page", sizeFit: "Identique à l’image", sizeA4: "A4", sizeLetter: "Lettre US",
    orientation: "Orientation", orientAuto: "Automatique", orientPortrait: "Portrait", orientLandscape: "Paysage",
    margin: "Marge", marginNone: "Aucune", marginSmall: "Petite", marginBig: "Grande",
    runToPdf: "Convertir en PDF", errNotImage: n => `Impossible de lire « ${n} » comme image.`,
    format: "Format d’image", quality: "Résolution", qNormal: "Normale (96 ppp)", qHigh: "Haute (150 ppp)", qMax: "Très haute (300 ppp)",
    pagesLabel: "Pages (vide = toutes)", runToImages: "Convertir en images", resultImages: n => `${n} image${n === 1 ? "" : "s"} créée${n === 1 ? "" : "s"}.`, progress: (i, n) => `Traitement… ${i} / ${n}`,
    runToWord: "Convertir en Word", wordNote: "Idéal pour les PDF contenant du texte. Les tableaux à bordures deviennent de vrais tableaux Word ; le reste du texte est remis en paragraphes modifiables, donc les tableaux sans bordures et les mises en page en colonnes peuvent différer.", resultWord: p => `Document Word créé à partir de ${p} page${p === 1 ? "" : "s"}.`, warnNoText: "Aucun texte trouvé : il semble s’agir d’un PDF numérisé. Les images des pages ont été incluses, mais le texte n’est pas modifiable.",
    runToExcel: "Convertir en Excel", excelNote: "Idéal pour les PDF contenant du texte : rapports, relevés, journaux comptables. Les colonnes sont détectées grâce aux bordures ou à l’alignement du texte ; les montants deviennent de vrais nombres que vous pouvez additionner.", sheetMode: "Feuilles", sheetSingle: "Toutes les pages dans une feuille", sheetPerPage: "Une feuille par page", pageSheet: "Page {n}", resultExcel: (p, r) => `${p} page${p === 1 ? " convertie" : "s converties"} en Excel (${r} lignes).`, warnNoTextExcel: "Aucun texte trouvé : il semble s’agir d’un PDF numérisé. Lancez d’abord l’OCR, puis convertissez-le en Excel.",
  },
};
