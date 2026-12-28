// 選了檔案、還在開檔時的畫面：開得慢就先切換版面，不要等開好了才突然跳一下。
// 瀏覽器把使用者操作後 500 毫秒內的移動當成預期的，之後才動就算「畫面亂跳」（CLS）；
// 12/8～12/28 的瀏覽統計裡，編輯器約一半的瀏覽因此是「差」。

/** 等多久還沒開好就先換畫面（毫秒）：要小於 500，又不能太短，免得很快就開好的檔案畫面閃一下 */
export const EARLY_MS = 250;

/** 過了 EARLY_MS 還沒好就先執行 show；now＝不等（從別頁帶檔案過來，一進來就知道要開檔）。回傳「好了」：還沒執行的就不執行了 */
export function whenSlow(show: () => void, now = false): () => void {
  if (now) { show(); return () => {}; }
  const id = setTimeout(show, EARLY_MS);
  return () => clearTimeout(id);
}

/** 工具頁（編輯器以外）：開檔期間先把下方的說明移到畫面外（style.css 的 body.opening-file）。回傳「開完了」 */
export function openingFile(now = false): () => void {
  const stop = whenSlow(() => document.body.classList.add("opening-file"), now);
  return () => { stop(); document.body.classList.remove("opening-file"); };
}
