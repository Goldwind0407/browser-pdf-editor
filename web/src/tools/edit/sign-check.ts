/**
 * 簽署工具：按下載時要不要先問「還沒有把簽名放到頁面上」。
 * 以前沒放簽名就一定問，在簽署工具裡只改了文字、已經套用好了，下載時也會跳出來（第十四輪；第十三輪的「都套用了還跳視窗」也是這個）。
 * 現在只在真的可能忘了時才問：簽名做好了卻沒放上去，或這份檔什麼都還沒改。
 */
import { opts } from "./annot";
import { loadSavedSigs } from "./sign";
import { engine, S } from "./state";

/** 簽名板上有沒有畫東西 */
function drawn(pad: HTMLCanvasElement | null): boolean {
  if (!pad) return false;
  const d = pad.getContext("2d")!.getImageData(0, 0, pad.width, pad.height).data;
  for (let k = 3; k < d.length; k += 4) if (d[k] > 8) return true;
  return false;
}

/** 做好了簽名（不管在哪一個分頁），還沒放到頁面上 */
const signatureWaiting = () => drawn(S.sigPad) || !!opts.sigName.trim() || !!S.upload || !!loadSavedSigs()[opts.sigSavedPick];

export async function signatureForgotten(): Promise<boolean> {
  if (S.signedOnce) return false;
  return signatureWaiting() || !(await engine.state()).canUndo;
}
