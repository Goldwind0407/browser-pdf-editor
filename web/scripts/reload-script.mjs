// 每一頁 <head> 裡的一小段程式：這一頁的程式檔（/assets/…）載入失敗時，繞過快取重抓一次再重新整理。
// 會碰到的情況：部署切換的那幾秒拿到 404，或瀏覽器記住了以前的 404（見 asset-headers.mjs）。以前頁面會一直是壞的。
// - 要在其他程式之前執行，所以直接寫在頁面裡；改了內容，public/_headers 的 CSP 雜湊值要一起改（tests/site-headers.test.ts 會檢查）。
// - 5 分鐘內最多三次（隔 0.5、2、5 秒），記在 sessionStorage；不能用 sessionStorage 就不重新整理，免得停不下來。
// - 工具載入完成後（main.ts、home.ts 設定 data-ready）不再動作：之後才下載的東西（OCR 引擎…）失敗時，重新整理會弄丟使用者的檔案。
export const RELOAD_SCRIPT = `(function(){var d=document,on=0;function go(){if(on||d.documentElement.dataset.ready)return;on=1;var s=[];`
  + `try{s=JSON.parse(sessionStorage.getItem("sfp-reload")||"[]").filter(function(t){return Date.now()-t<3e5});if(s.length>2)return;s.push(Date.now());sessionStorage.setItem("sfp-reload",JSON.stringify(s))}catch(e){return}`
  + `setTimeout(function(){Promise.all([].map.call(d.querySelectorAll('[src*="/assets/"],[href*="/assets/"]'),function(x){return fetch(x.src||x.href,{cache:"reload"}).catch(function(){})})).then(function(){location.reload()})},[500,2e3,5e3][s.length-1])}`
  + `addEventListener("error",function(e){var t=e.target,u=t&&(t.src||t.href);if(u&&String(u).indexOf("/assets/")>0)go()},true);addEventListener("vite:preloadError",go)})()`;
