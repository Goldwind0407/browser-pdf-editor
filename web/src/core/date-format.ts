/**
 * 表單日期欄的格式（例如 yyyy-mm-dd）：從欄位的格式化腳本（AFDate_FormatEx）或欄位說明（「日期 (YYYY-MM-DD)」）看出來，
 * 填的時候檢查是不是真的日期（2026/13/45 不行）。不需要 MuPDF，介面也能直接用。
 */

/** 從格式化腳本或欄位說明找出日期格式（小寫）；看不出來回傳 undefined */
export function dateFormatOf(script: string, label: string): string | undefined {
  const js = /AFDate_Format(?:Ex)?\(\s*["']([^"']+)["']/.exec(script)?.[1];
  if (js && /^[ymd]+(?:[^ymdA-Za-z]+[ymd]+){2}$/i.test(js)) return js.toLowerCase();
  const m = /(y{4}|m{1,2}|d{1,2})([-/.])(y{4}|m{1,2}|d{1,2})\2(y{4}|m{1,2}|d{1,2})/i.exec(label);
  if (m && new Set([m[1], m[3], m[4]].map(x => x[0].toLowerCase())).size === 3) return `${m[1]}${m[2]}${m[3]}${m[2]}${m[4]}`.toLowerCase();
  return undefined;
}

/** 值是否符合格式而且是真的日期；空白算對（沒填） */
export function validDate(value: string, fmt: string): boolean {
  const v = value.trim();
  if (!v) return true;
  const order: string[] = [];
  const re = new RegExp("^" + fmt.replace(/yyyy|yy|mm?|dd?|[^ymd]/g, tok => {
    if (/^y/.test(tok)) { order.push("y"); return tok.length === 4 ? "(\\d{4})" : "(\\d{2})"; }
    if (/^[md]/.test(tok)) { order.push(tok[0]); return "(\\d{1,2})"; }
    return tok.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }) + "$");
  const m = re.exec(v);
  if (!m) return false;
  const get = (k: string) => Number(m[order.indexOf(k) + 1]);
  let y = get("y");
  if (y < 100) y += 2000;
  const mo = get("m"), d = get("d");
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
