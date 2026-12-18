/**
 * 長訊息的最後一個字和前一個字黏在一起（不換行空格）：換行時最後一行不會只剩一個字（法文「… 12 Mo.」）。
 * text-wrap: pretty 只有 Chrome 有，而且短的段落不一定會調。中日文沒有空格，不受影響。
 */
export function noWidow(msg: string): string {
  return msg.length > 40 ? msg.replace(/ (\S{1,14})$/, "\u00a0$1") : msg;
}
