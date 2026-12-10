// 廣告相關文字（只在 scripts/ads.config.mjs 設定了 AdSense 發布商 ID 時才會用到）
//   label：廣告位置上方的小字標示
//   privacy：取代隱私權政策裡「本網站沒有廣告…」那段（<!--noads-->…<!--/noads-->）
const GOOGLE_PARTNER = "https://policies.google.com/technologies/partner-sites";
const ADS_SETTINGS = "https://adssettings.google.com";
const ABOUT_ADS = "https://www.aboutads.info/choices/";

export const ADS = {
  en: {
    label: "Advertisement",
    privacy: `This site shows ads through <strong>Google AdSense</strong>. Google and its partners use cookies or similar technologies to show ads and measure them, which may include ads based on your visits to this and other websites. Ads never receive your PDFs or anything you type; they run separately from the PDF tools. You can turn off personalized ads in <a href="${ADS_SETTINGS}" rel="noopener">Google Ads Settings</a> or at <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a>. Visitors in the European Economic Area, the UK and Switzerland are asked for consent before personalized ads are shown, and can change their choice at any time through the privacy and cookie settings link on the page. Learn <a href="${GOOGLE_PARTNER}" rel="noopener">how Google uses information from sites that use its services</a>.`,
  },
  "zh-TW": {
    label: "廣告",
    privacy: `本網站透過 <strong>Google AdSense</strong> 顯示廣告。Google 及其合作夥伴會使用 Cookie 或類似技術來顯示和評估廣告，可能會依據你造訪本網站及其他網站的紀錄顯示廣告。廣告看不到你的 PDF，也看不到你輸入的任何內容，它和 PDF 工具是分開運作的。你可以在 <a href="${ADS_SETTINGS}" rel="noopener">Google 廣告設定</a> 或 <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a> 關閉個人化廣告。來自歐洲經濟區、英國和瑞士的訪客，在顯示個人化廣告前會先被詢問是否同意，之後也可以隨時從頁面上的隱私權與 Cookie 設定連結更改選擇。了解 <a href="${GOOGLE_PARTNER}" rel="noopener">Google 如何使用合作網站的資訊</a>。`,
  },
  "zh-CN": {
    label: "广告",
    privacy: `本网站通过 <strong>Google AdSense</strong> 展示广告。Google 及其合作伙伴会使用 Cookie 或类似技术来展示和评估广告，可能会根据你访问本网站及其他网站的记录展示广告。广告看不到你的 PDF，也看不到你输入的任何内容，它与 PDF 工具是分开运行的。你可以在 <a href="${ADS_SETTINGS}" rel="noopener">Google 广告设置</a> 或 <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a> 关闭个性化广告。来自欧洲经济区、英国和瑞士的访客，在展示个性化广告前会先被询问是否同意，之后也可以随时通过页面上的隐私与 Cookie 设置链接更改选择。了解 <a href="${GOOGLE_PARTNER}" rel="noopener">Google 如何使用合作网站的信息</a>。`,
  },
  ja: {
    label: "広告",
    privacy: `当サイトは <strong>Google AdSense</strong> による広告を表示しています。Google とそのパートナーは、広告の表示と効果測定のために Cookie などの技術を使用し、当サイトや他のサイトへのアクセス履歴に基づく広告を表示することがあります。広告が PDF や入力した内容を受け取ることはなく、PDF ツールとは別に動作します。パーソナライズド広告は <a href="${ADS_SETTINGS}" rel="noopener">Google の広告設定</a> または <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a> で無効にできます。欧州経済領域、英国、スイスからの訪問者には、パーソナライズド広告を表示する前に同意を確認し、ページ上のプライバシーと Cookie の設定リンクからいつでも選択を変更できます。<a href="${GOOGLE_PARTNER}" rel="noopener">Google によるパートナーサイトの情報の使用</a>についてもご覧ください。`,
  },
  ko: {
    label: "광고",
    privacy: `이 사이트는 <strong>Google AdSense</strong>를 통해 광고를 표시합니다. Google과 파트너는 광고를 표시하고 측정하기 위해 쿠키 또는 유사한 기술을 사용하며, 이 사이트와 다른 사이트 방문 기록을 바탕으로 광고를 표시할 수 있습니다. 광고는 PDF나 입력한 내용을 받지 않으며 PDF 도구와 별도로 동작합니다. 맞춤 광고는 <a href="${ADS_SETTINGS}" rel="noopener">Google 광고 설정</a> 또는 <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a>에서 끌 수 있습니다. 유럽 경제 지역, 영국, 스위스 방문자에게는 맞춤 광고를 표시하기 전에 동의를 묻고, 페이지의 개인정보 및 쿠키 설정 링크에서 언제든지 선택을 바꿀 수 있습니다. <a href="${GOOGLE_PARTNER}" rel="noopener">Google이 파트너 사이트의 정보를 사용하는 방식</a>도 확인하세요.`,
  },
  es: {
    label: "Publicidad",
    privacy: `Este sitio muestra anuncios mediante <strong>Google AdSense</strong>. Google y sus socios usan cookies o tecnologías similares para mostrar y medir anuncios, que pueden basarse en tus visitas a este y otros sitios web. Los anuncios nunca reciben tus PDF ni nada de lo que escribes; funcionan por separado de las herramientas PDF. Puedes desactivar los anuncios personalizados en la <a href="${ADS_SETTINGS}" rel="noopener">configuración de anuncios de Google</a> o en <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a>. A los visitantes del Espacio Económico Europeo, el Reino Unido y Suiza se les pide su consentimiento antes de mostrar anuncios personalizados, y pueden cambiar su elección en cualquier momento desde el enlace de configuración de privacidad y cookies de la página. Consulta <a href="${GOOGLE_PARTNER}" rel="noopener">cómo usa Google la información de los sitios que usan sus servicios</a>.`,
  },
  "pt-BR": {
    label: "Publicidade",
    privacy: `Este site exibe anúncios por meio do <strong>Google AdSense</strong>. O Google e seus parceiros usam cookies ou tecnologias semelhantes para exibir e medir anúncios, que podem se basear nas suas visitas a este e a outros sites. Os anúncios nunca recebem seus PDFs nem nada do que você digita; eles funcionam separados das ferramentas de PDF. Você pode desativar os anúncios personalizados nas <a href="${ADS_SETTINGS}" rel="noopener">configurações de anúncios do Google</a> ou em <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a>. Visitantes do Espaço Econômico Europeu, do Reino Unido e da Suíça recebem um pedido de consentimento antes de anúncios personalizados serem exibidos e podem mudar a escolha a qualquer momento pelo link de configurações de privacidade e cookies da página. Veja <a href="${GOOGLE_PARTNER}" rel="noopener">como o Google usa informações de sites que usam seus serviços</a>.`,
  },
  de: {
    label: "Anzeige",
    privacy: `Diese Website zeigt Werbung über <strong>Google AdSense</strong>. Google und seine Partner verwenden Cookies oder ähnliche Technologien, um Anzeigen auszuliefern und zu messen; dabei können Anzeigen auf deinen Besuchen dieser und anderer Websites beruhen. Die Werbung erhält nie deine PDFs oder deine Eingaben; sie läuft getrennt von den PDF-Werkzeugen. Personalisierte Werbung kannst du in den <a href="${ADS_SETTINGS}" rel="noopener">Google-Anzeigeneinstellungen</a> oder unter <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a> deaktivieren. Besucher aus dem Europäischen Wirtschaftsraum, dem Vereinigten Königreich und der Schweiz werden vor der Anzeige personalisierter Werbung um ihre Einwilligung gebeten und können ihre Wahl jederzeit über den Link zu den Datenschutz- und Cookie-Einstellungen auf der Seite ändern. Mehr dazu, <a href="${GOOGLE_PARTNER}" rel="noopener">wie Google Informationen von Websites verwendet, die seine Dienste nutzen</a>.`,
  },
  fr: {
    label: "Publicité",
    privacy: `Ce site affiche des publicités via <strong>Google AdSense</strong>. Google et ses partenaires utilisent des cookies ou des technologies similaires pour diffuser et mesurer les annonces, qui peuvent être basées sur vos visites sur ce site et d’autres sites. Les publicités ne reçoivent jamais vos PDF ni ce que vous saisissez ; elles fonctionnent séparément des outils PDF. Vous pouvez désactiver les annonces personnalisées dans les <a href="${ADS_SETTINGS}" rel="noopener">paramètres des annonces Google</a> ou sur <a href="${ABOUT_ADS}" rel="noopener">aboutads.info</a>. Les visiteurs de l’Espace économique européen, du Royaume-Uni et de la Suisse sont invités à donner leur consentement avant l’affichage d’annonces personnalisées et peuvent modifier leur choix à tout moment via le lien des paramètres de confidentialité et de cookies de la page. Découvrez <a href="${GOOGLE_PARTNER}" rel="noopener">comment Google utilise les informations des sites qui utilisent ses services</a>.`,
  },
};
