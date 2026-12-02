// 轉換工具（圖片轉 PDF、PDF 轉圖片）的介面文字，9 種語言。
import type { LocaleCode } from "./ui";

export interface ConvertStrings {
  chooseImages: string; dropImages: string; imageNote: string;
  pageSize: string; sizeFit: string; sizeA4: string; sizeLetter: string;
  orientation: string; orientAuto: string; orientPortrait: string; orientLandscape: string;
  margin: string; marginNone: string; marginSmall: string; marginBig: string;
  runToPdf: string; errNotImage: (name: string) => string;
  format: string; quality: string; qNormal: string; qHigh: string; qMax: string;
  pagesLabel: string; runToImages: string; resultImages: (n: number) => string; progress: (i: number, n: number) => string;
}

export const CONVERT_UI: Record<LocaleCode, ConvertStrings> = {
  en: {
    chooseImages: "Choose images", dropImages: "or drop JPG, PNG or other images here", imageNote: "JPG photos are placed as-is, with no quality loss.",
    pageSize: "Page size", sizeFit: "Same as image", sizeA4: "A4", sizeLetter: "US Letter",
    orientation: "Orientation", orientAuto: "Automatic", orientPortrait: "Portrait", orientLandscape: "Landscape",
    margin: "Margin", marginNone: "None", marginSmall: "Small", marginBig: "Large",
    runToPdf: "Convert to PDF", errNotImage: n => `“${n}” can’t be read as an image.`,
    format: "Image format", quality: "Resolution", qNormal: "Normal (96 dpi)", qHigh: "High (150 dpi)", qMax: "Very high (300 dpi)",
    pagesLabel: "Pages (leave blank for all)", runToImages: "Convert to images", resultImages: n => `Created ${n} image${n === 1 ? "" : "s"}.`, progress: (i, n) => `Working… ${i} / ${n}`,
  },
  "zh-TW": {
    chooseImages: "選擇圖片", dropImages: "或把 JPG、PNG 等圖片拖到這裡", imageNote: "JPG 照片原封不動放進 PDF，畫質不會變差。",
    pageSize: "頁面大小", sizeFit: "與圖片相同", sizeA4: "A4", sizeLetter: "Letter（美規）",
    orientation: "方向", orientAuto: "自動", orientPortrait: "直式", orientLandscape: "橫式",
    margin: "邊界", marginNone: "無", marginSmall: "小", marginBig: "大",
    runToPdf: "轉成 PDF", errNotImage: n => `「${n}」無法當成圖片讀取。`,
    format: "圖片格式", quality: "解析度", qNormal: "一般（96 dpi）", qHigh: "高（150 dpi）", qMax: "非常高（300 dpi）",
    pagesLabel: "頁面（留空＝全部）", runToImages: "轉成圖片", resultImages: n => `已產生 ${n} 張圖片。`, progress: (i, n) => `處理中… ${i} / ${n}`,
  },
  "zh-CN": {
    chooseImages: "选择图片", dropImages: "或把 JPG、PNG 等图片拖到这里", imageNote: "JPG 照片原样放入 PDF，画质不会变差。",
    pageSize: "页面大小", sizeFit: "与图片相同", sizeA4: "A4", sizeLetter: "Letter（美规）",
    orientation: "方向", orientAuto: "自动", orientPortrait: "纵向", orientLandscape: "横向",
    margin: "边距", marginNone: "无", marginSmall: "小", marginBig: "大",
    runToPdf: "转换为 PDF", errNotImage: n => `“${n}”无法作为图片读取。`,
    format: "图片格式", quality: "分辨率", qNormal: "普通（96 dpi）", qHigh: "高（150 dpi）", qMax: "非常高（300 dpi）",
    pagesLabel: "页面（留空＝全部）", runToImages: "转换为图片", resultImages: n => `已生成 ${n} 张图片。`, progress: (i, n) => `处理中… ${i} / ${n}`,
  },
  ja: {
    chooseImages: "画像を選択", dropImages: "または JPG・PNG などの画像をここにドロップ", imageNote: "JPG 写真はそのまま PDF に入るので画質は落ちません。",
    pageSize: "ページサイズ", sizeFit: "画像と同じ", sizeA4: "A4", sizeLetter: "レター",
    orientation: "向き", orientAuto: "自動", orientPortrait: "縦", orientLandscape: "横",
    margin: "余白", marginNone: "なし", marginSmall: "小", marginBig: "大",
    runToPdf: "PDF に変換", errNotImage: n => `「${n}」は画像として読み込めません。`,
    format: "画像形式", quality: "解像度", qNormal: "標準（96 dpi）", qHigh: "高（150 dpi）", qMax: "最高（300 dpi）",
    pagesLabel: "ページ（空欄ですべて）", runToImages: "画像に変換", resultImages: n => `${n} 枚の画像を作成しました。`, progress: (i, n) => `処理中… ${i} / ${n}`,
  },
  ko: {
    chooseImages: "이미지 선택", dropImages: "또는 JPG, PNG 등 이미지를 여기에 끌어다 놓기", imageNote: "JPG 사진은 그대로 PDF에 들어가 화질이 떨어지지 않습니다.",
    pageSize: "페이지 크기", sizeFit: "이미지와 동일", sizeA4: "A4", sizeLetter: "레터",
    orientation: "방향", orientAuto: "자동", orientPortrait: "세로", orientLandscape: "가로",
    margin: "여백", marginNone: "없음", marginSmall: "작게", marginBig: "크게",
    runToPdf: "PDF로 변환", errNotImage: n => `“${n}”은(는) 이미지로 읽을 수 없습니다.`,
    format: "이미지 형식", quality: "해상도", qNormal: "보통(96dpi)", qHigh: "높음(150dpi)", qMax: "매우 높음(300dpi)",
    pagesLabel: "페이지(비워 두면 전체)", runToImages: "이미지로 변환", resultImages: n => `이미지 ${n}개를 만들었습니다.`, progress: (i, n) => `처리 중… ${i} / ${n}`,
  },
  es: {
    chooseImages: "Elegir imágenes", dropImages: "o suelta aquí imágenes JPG, PNG u otras", imageNote: "Las fotos JPG se insertan tal cual, sin perder calidad.",
    pageSize: "Tamaño de página", sizeFit: "Igual que la imagen", sizeA4: "A4", sizeLetter: "Carta (EE. UU.)",
    orientation: "Orientación", orientAuto: "Automática", orientPortrait: "Vertical", orientLandscape: "Horizontal",
    margin: "Margen", marginNone: "Ninguno", marginSmall: "Pequeño", marginBig: "Grande",
    runToPdf: "Convertir a PDF", errNotImage: n => `No se puede leer “${n}” como imagen.`,
    format: "Formato de imagen", quality: "Resolución", qNormal: "Normal (96 ppp)", qHigh: "Alta (150 ppp)", qMax: "Muy alta (300 ppp)",
    pagesLabel: "Páginas (en blanco = todas)", runToImages: "Convertir a imágenes", resultImages: n => `Se crearon ${n} imagen${n === 1 ? "" : "es"}.`, progress: (i, n) => `Procesando… ${i} / ${n}`,
  },
  "pt-BR": {
    chooseImages: "Escolher imagens", dropImages: "ou solte aqui imagens JPG, PNG e outras", imageNote: "Fotos JPG são inseridas como estão, sem perder qualidade.",
    pageSize: "Tamanho da página", sizeFit: "Igual à imagem", sizeA4: "A4", sizeLetter: "Carta (EUA)",
    orientation: "Orientação", orientAuto: "Automática", orientPortrait: "Retrato", orientLandscape: "Paisagem",
    margin: "Margem", marginNone: "Nenhuma", marginSmall: "Pequena", marginBig: "Grande",
    runToPdf: "Converter para PDF", errNotImage: n => `Não foi possível ler “${n}” como imagem.`,
    format: "Formato da imagem", quality: "Resolução", qNormal: "Normal (96 dpi)", qHigh: "Alta (150 dpi)", qMax: "Muito alta (300 dpi)",
    pagesLabel: "Páginas (em branco = todas)", runToImages: "Converter para imagens", resultImages: n => `${n} imagem${n === 1 ? "" : "ns"} criada${n === 1 ? "" : "s"}.`, progress: (i, n) => `Processando… ${i} / ${n}`,
  },
  de: {
    chooseImages: "Bilder auswählen", dropImages: "oder JPG-, PNG- und andere Bilder hier ablegen", imageNote: "JPG-Fotos werden unverändert eingefügt – ohne Qualitätsverlust.",
    pageSize: "Seitengröße", sizeFit: "Wie das Bild", sizeA4: "A4", sizeLetter: "US Letter",
    orientation: "Ausrichtung", orientAuto: "Automatisch", orientPortrait: "Hochformat", orientLandscape: "Querformat",
    margin: "Rand", marginNone: "Kein", marginSmall: "Klein", marginBig: "Groß",
    runToPdf: "In PDF umwandeln", errNotImage: n => `„${n}“ kann nicht als Bild gelesen werden.`,
    format: "Bildformat", quality: "Auflösung", qNormal: "Normal (96 dpi)", qHigh: "Hoch (150 dpi)", qMax: "Sehr hoch (300 dpi)",
    pagesLabel: "Seiten (leer = alle)", runToImages: "In Bilder umwandeln", resultImages: n => `${n} Bild${n === 1 ? "" : "er"} erstellt.`, progress: (i, n) => `Wird verarbeitet… ${i} / ${n}`,
  },
  fr: {
    chooseImages: "Choisir des images", dropImages: "ou déposez ici des images JPG, PNG ou autres", imageNote: "Les photos JPG sont insérées telles quelles, sans perte de qualité.",
    pageSize: "Format de page", sizeFit: "Identique à l’image", sizeA4: "A4", sizeLetter: "Lettre US",
    orientation: "Orientation", orientAuto: "Automatique", orientPortrait: "Portrait", orientLandscape: "Paysage",
    margin: "Marge", marginNone: "Aucune", marginSmall: "Petite", marginBig: "Grande",
    runToPdf: "Convertir en PDF", errNotImage: n => `Impossible de lire « ${n} » comme image.`,
    format: "Format d’image", quality: "Résolution", qNormal: "Normale (96 ppp)", qHigh: "Haute (150 ppp)", qMax: "Très haute (300 ppp)",
    pagesLabel: "Pages (vide = toutes)", runToImages: "Convertir en images", resultImages: n => `${n} image${n === 1 ? "" : "s"} créée${n === 1 ? "" : "s"}.`, progress: (i, n) => `Traitement… ${i} / ${n}`,
  },
};
