// 找不到網頁（404）時的說明：每種語言一頁（/404.html、/zh-tw/404.html…），Cloudflare 用最接近的那一頁回應
/** 404 頁上列出的常用工具 */
export const NOT_FOUND_TOOLS = ["edit-pdf", "merge-pdf", "compress-pdf", "split-pdf", "sign-pdf", "pdf-to-word"];
export const NOT_FOUND = {
  en: { title: "Page not found", text: "The address may be mistyped, or the page has moved.", home: "Go to the homepage", tools: "Popular tools" },
  "zh-TW": { title: "找不到這個網頁", text: "網址可能打錯了，或這個網頁已經搬走。", home: "回首頁", tools: "常用工具" },
  "zh-CN": { title: "找不到这个网页", text: "网址可能输错了，或者这个网页已经移走。", home: "回首页", tools: "常用工具" },
  ja: { title: "ページが見つかりません", text: "URL が間違っているか、ページが移動した可能性があります。", home: "ホームに戻る", tools: "よく使うツール" },
  ko: { title: "페이지를 찾을 수 없습니다", text: "주소가 잘못되었거나 페이지가 이동했을 수 있습니다.", home: "홈으로 이동", tools: "자주 쓰는 도구" },
  es: { title: "Página no encontrada", text: "Puede que la dirección esté mal escrita o que la página haya cambiado de sitio.", home: "Ir al inicio", tools: "Herramientas más usadas" },
  "pt-BR": { title: "Página não encontrada", text: "O endereço pode estar errado ou a página mudou de lugar.", home: "Ir para o início", tools: "Ferramentas mais usadas" },
  de: { title: "Seite nicht gefunden", text: "Vielleicht ist die Adresse falsch geschrieben oder die Seite wurde verschoben.", home: "Zur Startseite", tools: "Beliebte Tools" },
  fr: { title: "Page introuvable", text: "L’adresse est peut-être mal saisie, ou la page a été déplacée.", home: "Aller à l’accueil", tools: "Outils les plus utilisés" },
};
