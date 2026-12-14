// 編輯器新增工具（文字方塊、圖片、簽名、螢光筆、畫筆、白底遮蓋、塗黑）的介面文字，9 種語言。
import type { LocaleCode } from "./ui";

export type Mode = "edit" | "text" | "image" | "sign" | "highlight" | "draw" | "shape" | "whiteout" | "redact";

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

export const ANNOT_UI: Record<LocaleCode, AnnotStrings> = {
  en: {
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
  },
  "zh-TW": {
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
  },
  "zh-CN": {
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
  },
  ja: {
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
  },
  ko: {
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
  },
  es: {
    modes: { edit: "Editar texto", text: "Añadir texto", image: "Imagen", sign: "Firmar", highlight: "Resaltar", draw: "Dibujar", shape: "Formas", whiteout: "Tapar en blanco", redact: "Censurar" },
    hints: {
      edit: "Haz clic en cualquier texto de la página para editarlo.", text: "Haz clic donde quieras añadir texto. Ctrl+Intro o clic fuera para terminar.",
      image: "Elige una imagen y luego haz clic o arrastra en la página para colocarla.", sign: "Crea tu firma y luego haz clic o arrastra en la página para colocarla.",
      highlight: "Arrastra sobre la zona que quieres resaltar.", draw: "Dibuja en la página con el ratón, el dedo o un lápiz.", shape: "Elige una forma y arrastra sobre la página para dibujarla.",
      whiteout: "Arrastra sobre la zona que quieres tapar en blanco.", redact: "Arrastra sobre la zona que quieres censurar.",
    },
    tools: "Herramientas", color: "Color", size: "Tamaño de letra", width: "Grosor", bold: "Negrita",
    pickImage: "Elegir imagen", changeImage: "Cambiar imagen", sigDraw: "Dibujar", sigType: "Escribir", sigUpload: "Subir", sigClear: "Borrar", sigSaved: "Guardadas", sigRemember: "Recordar esta firma (solo en este navegador)", sigNoneSaved: "Aún no hay firmas guardadas. Si marcas «Recordar», las firmas que coloques se guardan aquí.", sigUse: "Usar esta firma", sigForget: "Eliminar firma guardada",
    shapes: { line: "Línea", arrow: "Flecha", rect: "Rectángulo", ellipse: "Elipse" }, shapeTip: "Mantén Mayús para ángulos rectos o un cuadrado/círculo perfecto.",
    font: "Fuente", fontAuto: "Estándar (Helvetica / Noto Sans)", fontDoc: "Fuentes de este PDF", fontExact: "✓ Usa «{font}» de este PDF: idéntica al texto original.", fontSubst: "«{font}» de este PDF no tiene: {missing}. Esos caracteres usan {sub}, la más parecida en estilo.", skippedChars: "Se omitieron los caracteres que no se pueden escribir como texto PDF (como los emojis): {chars}", willSkip: "{chars} no se puede escribir como texto PDF (como los emojis) y se omitirá.",
    sigName: "Escribe tu nombre", sigReady: "Ahora haz clic o arrastra en la página para colocarla.", needImage: "Primero elige una imagen.", needSignature: "Primero crea tu firma.", noSignatureYet: "Todavía no has colocado ninguna firma en la página. ¿Descargar de todos modos?", sigPlaceHere: "Colocar abajo a la derecha de esta página (luego muévela con las flechas)",
    whiteoutNote: "Tapar en blanco solo cubre el contenido: el texto aún se puede copiar. Usa Censurar para borrarlo definitivamente.",
    redactNote: "Censurar elimina para siempre el texto y las imágenes bajo el recuadro negro. Las líneas que lo tocan se eliminan enteras (por ejemplo, un borde de tabla que lo cruza).", added: "Añadido.", errImage: "No se puede leer esta imagen.", deleteObj: "Eliminar", objHint: "Arrastra para mover · arrastra una esquina para cambiar el tamaño · tecla Supr para eliminar",
  },
  "pt-BR": {
    modes: { edit: "Editar texto", text: "Adicionar texto", image: "Imagem", sign: "Assinar", highlight: "Destacar", draw: "Desenhar", shape: "Formas", whiteout: "Cobrir de branco", redact: "Tarjar" },
    hints: {
      edit: "Clique em qualquer texto da página para editá-lo.", text: "Clique onde quer adicionar texto. Ctrl+Enter ou clique fora para concluir.",
      image: "Escolha uma imagem e clique ou arraste na página para posicioná-la.", sign: "Crie sua assinatura e clique ou arraste na página para posicioná-la.",
      highlight: "Arraste sobre a área que quer destacar.", draw: "Desenhe na página com o mouse, o dedo ou uma caneta.", shape: "Escolha uma forma e arraste na página para desenhá-la.",
      whiteout: "Arraste sobre a área que quer cobrir de branco.", redact: "Arraste sobre a área que quer tarjar.",
    },
    tools: "Ferramentas", color: "Cor", size: "Tamanho da fonte", width: "Espessura", bold: "Negrito",
    pickImage: "Escolher imagem", changeImage: "Trocar imagem", sigDraw: "Desenhar", sigType: "Digitar", sigUpload: "Enviar", sigClear: "Limpar", sigSaved: "Salvas", sigRemember: "Lembrar esta assinatura (só neste navegador)", sigNoneSaved: "Ainda não há assinaturas salvas. Com “Lembrar” marcado, as assinaturas que você colocar ficam salvas aqui.", sigUse: "Usar esta assinatura", sigForget: "Excluir assinatura salva",
    shapes: { line: "Linha", arrow: "Seta", rect: "Retângulo", ellipse: "Elipse" }, shapeTip: "Segure Shift para ângulos retos ou um quadrado/círculo perfeito.",
    font: "Fonte", fontAuto: "Padrão (Helvetica / Noto Sans)", fontDoc: "Fontes deste PDF", fontExact: "✓ Usa “{font}” deste PDF — idêntica ao texto original.", fontSubst: "“{font}” deste PDF não tem: {missing}. Esses caracteres usam {sub}, a mais parecida no estilo.", skippedChars: "Os caracteres que não podem ser gravados como texto do PDF (como emojis) foram ignorados: {chars}", willSkip: "{chars} não pode ser gravado como texto do PDF (como emojis) e será ignorado.",
    sigName: "Digite seu nome", sigReady: "Agora clique ou arraste na página para posicioná-la.", needImage: "Escolha uma imagem primeiro.", needSignature: "Crie sua assinatura primeiro.", noSignatureYet: "Você ainda não colocou nenhuma assinatura na página. Baixar mesmo assim?", sigPlaceHere: "Colocar no canto inferior direito desta página (depois mova com as setas)",
    whiteoutNote: "Cobrir de branco apenas esconde o conteúdo: o texto ainda pode ser copiado. Use Tarjar para apagá-lo de vez.",
    redactNote: "Tarjar apaga para sempre o texto e as imagens sob a tarja preta. Linhas que tocam a tarja são apagadas inteiras (por exemplo, uma borda de tabela que a atravessa).", added: "Adicionado.", errImage: "Não foi possível ler esta imagem.", deleteObj: "Excluir", objHint: "Arraste para mover · arraste um canto para redimensionar · tecla Delete para excluir",
  },
  de: {
    modes: { edit: "Text bearbeiten", text: "Text hinzufügen", image: "Bild", sign: "Unterschreiben", highlight: "Markieren", draw: "Zeichnen", shape: "Formen", whiteout: "Weiß abdecken", redact: "Schwärzen" },
    hints: {
      edit: "Klicke auf einen Text, um ihn zu bearbeiten.", text: "Klicke dorthin, wo Text hinzugefügt werden soll. Strg+Enter oder außerhalb klicken zum Abschließen.",
      image: "Wähle ein Bild und klicke oder ziehe dann auf der Seite, um es zu platzieren.", sign: "Erstelle deine Unterschrift und klicke oder ziehe dann auf der Seite.",
      highlight: "Ziehe über den Bereich, den du markieren möchtest.", draw: "Zeichne mit Maus, Finger oder Stift auf der Seite.", shape: "Wähle eine Form und ziehe auf der Seite, um sie zu zeichnen.",
      whiteout: "Ziehe über den Bereich, der weiß abgedeckt werden soll.", redact: "Ziehe über den Bereich, der geschwärzt werden soll.",
    },
    tools: "Werkzeuge", color: "Farbe", size: "Schriftgröße", width: "Strichstärke", bold: "Fett",
    pickImage: "Bild auswählen", changeImage: "Anderes Bild", sigDraw: "Zeichnen", sigType: "Tippen", sigUpload: "Hochladen", sigClear: "Löschen", sigSaved: "Gespeichert", sigRemember: "Diese Unterschrift merken (nur in diesem Browser)", sigNoneSaved: "Noch keine gespeicherten Unterschriften. Mit „Merken“ werden platzierte Unterschriften hier gespeichert.", sigUse: "Diese Unterschrift verwenden", sigForget: "Gespeicherte Unterschrift löschen",
    shapes: { line: "Linie", arrow: "Pfeil", rect: "Rechteck", ellipse: "Ellipse" }, shapeTip: "Mit gedrückter Umschalttaste: gerade Winkel bzw. Quadrat/Kreis.",
    font: "Schrift", fontAuto: "Standard (Helvetica / Noto Sans)", fontDoc: "Schriften in dieser PDF", fontExact: "✓ Verwendet „{font}“ aus dieser PDF – identisch mit dem Originaltext.", fontSubst: "„{font}“ in dieser PDF enthält nicht: {missing}. Diese Zeichen verwenden {sub}, die im Stil ähnlichste Schrift.", skippedChars: "Zeichen, die sich nicht als PDF-Text schreiben lassen (z. B. Emojis), wurden ausgelassen: {chars}", willSkip: "{chars} lässt sich nicht als PDF-Text schreiben (z. B. Emojis) und wird ausgelassen.",
    sigName: "Namen eingeben", sigReady: "Klicke oder ziehe jetzt auf der Seite, um sie zu platzieren.", needImage: "Wähle zuerst ein Bild.", needSignature: "Erstelle zuerst deine Unterschrift.", noSignatureYet: "Du hast noch keine Unterschrift auf der Seite platziert. Trotzdem herunterladen?", sigPlaceHere: "Unten rechts auf dieser Seite platzieren (danach mit den Pfeiltasten verschieben)",
    whiteoutNote: "Weiß abdecken verdeckt nur – der Text lässt sich weiterhin kopieren. Zum endgültigen Entfernen „Schwärzen“ verwenden.",
    redactNote: "Schwärzen löscht Text und Bilder unter dem schwarzen Balken dauerhaft. Linien, die ihn berühren, werden vollständig gelöscht (z. B. eine durchlaufende Tabellenlinie).", added: "Hinzugefügt.", errImage: "Dieses Bild kann nicht gelesen werden.", deleteObj: "Löschen", objHint: "Ziehen zum Verschieben · Ecke ziehen zum Skalieren · Entf-Taste löscht",
  },
  fr: {
    modes: { edit: "Modifier le texte", text: "Ajouter du texte", image: "Image", sign: "Signer", highlight: "Surligner", draw: "Dessiner", shape: "Formes", whiteout: "Masquer en blanc", redact: "Caviarder" },
    hints: {
      edit: "Cliquez sur un texte de la page pour le modifier.", text: "Cliquez à l’endroit où ajouter du texte. Ctrl+Entrée ou clic à l’extérieur pour terminer.",
      image: "Choisissez une image, puis cliquez ou faites glisser sur la page pour la placer.", sign: "Créez votre signature, puis cliquez ou faites glisser sur la page pour la placer.",
      highlight: "Faites glisser sur la zone à surligner.", draw: "Dessinez sur la page avec la souris, le doigt ou un stylet.", shape: "Choisissez une forme, puis faites glisser sur la page pour la dessiner.",
      whiteout: "Faites glisser sur la zone à masquer en blanc.", redact: "Faites glisser sur la zone à caviarder.",
    },
    tools: "Outils", color: "Couleur", size: "Taille du texte", width: "Épaisseur", bold: "Gras",
    pickImage: "Choisir une image", changeImage: "Changer d’image", sigDraw: "Dessiner", sigType: "Saisir", sigUpload: "Importer", sigClear: "Effacer", sigSaved: "Enregistrées", sigRemember: "Mémoriser cette signature (uniquement dans ce navigateur)", sigNoneSaved: "Aucune signature enregistrée. Avec « Mémoriser » coché, les signatures placées sont enregistrées ici.", sigUse: "Utiliser cette signature", sigForget: "Supprimer la signature enregistrée",
    shapes: { line: "Ligne", arrow: "Flèche", rect: "Rectangle", ellipse: "Ellipse" }, shapeTip: "Maintenez Maj pour des angles droits ou un carré/cercle parfait.",
    font: "Police", fontAuto: "Standard (Helvetica / Noto Sans)", fontDoc: "Polices de ce PDF", fontExact: "✓ Utilise « {font} » de ce PDF — identique au texte d’origine.", fontSubst: "« {font} » dans ce PDF n’a pas : {missing}. Ces caractères utilisent {sub}, la plus proche en style.", skippedChars: "Les caractères qui ne peuvent pas être écrits comme texte PDF (comme les emojis) ont été ignorés : {chars}", willSkip: "{chars} ne peut pas être écrit comme texte PDF (comme les emojis) et sera ignoré.",
    sigName: "Saisissez votre nom", sigReady: "Cliquez ou faites glisser sur la page pour la placer.", needImage: "Choisissez d’abord une image.", needSignature: "Créez d’abord votre signature.", noSignatureYet: "Vous n’avez encore placé aucune signature sur la page. Télécharger quand même ?", sigPlaceHere: "Placer en bas à droite de cette page (puis déplacer avec les flèches)",
    whiteoutNote: "Masquer en blanc ne fait que recouvrir : le texte reste copiable. Utilisez Caviarder pour le supprimer définitivement.",
    redactNote: "Caviarder supprime définitivement le texte et les images sous le rectangle noir. Les traits qui le touchent sont supprimés en entier (par exemple une bordure de tableau qui le traverse).", added: "Ajouté.", errImage: "Impossible de lire cette image.", deleteObj: "Supprimer", objHint: "Glissez pour déplacer · tirez un coin pour redimensionner · touche Suppr pour supprimer",
  },
};
