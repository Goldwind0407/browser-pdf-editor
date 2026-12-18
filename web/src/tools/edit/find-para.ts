/**
 * 尋找：段落裡被換行切開的字（第八輪：日文、韓文、繁中段落裡跨兩行的詞找不到）。
 * 搜尋本來是一行一行找的；能重排的段落（兩行以上）再把整段接起來找一次，只留跨兩行以上的結果，
 * 每一行各一段（parts），反白照各行分開畫。接法和整段編輯一樣（中日韓直接相連，英文中間一個空白、行尾連字號拿掉）。
 * 取代：整段模式改那一段（交給段落重排）；逐行模式沒辦法跨行改（呼叫端說明要開「整段自動重排」）。
 */
import type { Span, TextBlock } from "../../core/engine";
import { matchesIn } from "../../core/find-text";
import type { FindHit } from "./find";

const cpLen = (s: string) => [...s].length;

/** page 這一頁的段落 blocks、這一頁的行 lines（逐行模式的清單）：跨行的結果 */
export function paraHits(page: number, blocks: readonly TextBlock[], lines: readonly Span[], q: string): FindHit[] {
  const byId = new Map(lines.map(l => [l.id, l]));
  const out: FindHit[] = [];
  for (const b of blocks) {
    if (!b.para || b.lineIds.length < 2) continue;
    const ls = b.lineIds.map(id => byId.get(id));
    if (ls.some(l => !l)) continue;
    const text = [...b.text];
    for (const [start, match] of matchesIn(b.text, q)) {
      // 段落文字裡的位置（以字計）→ 各行裡的位置
      const s = cpLen(b.text.slice(0, start)), e = s + cpLen(match);
      const parts = ls.flatMap((l, k) => {
        const a = b.para!.starts[k], z = a + cpLen(l!.text);
        const from = Math.max(s, a), to = Math.min(e, z);
        if (to <= from) return [];
        const sub = text.slice(from, to).join("");
        if (!sub.trim()) return [];
        const lineChars = [...l!.text];
        return [{ id: l!.id, text: l!.text, origin: l!.origin, bbox: l!.bbox, start: lineChars.slice(0, from - a).join("").length, match: sub }];
      });
      if (parts.length < 2) continue; // 在同一行裡的，一行一行找已經找到了
      const p0 = parts[0];
      const bbox = [Math.min(...parts.map(p => p.bbox[0])), Math.min(...parts.map(p => p.bbox[1])), Math.max(...parts.map(p => p.bbox[2])), Math.max(...parts.map(p => p.bbox[3]))] as FindHit["bbox"];
      out.push({ page, id: p0.id, text: p0.text, origin: p0.origin, bbox, start: p0.start, match, rect: null, parts, para: true });
    }
  }
  return out;
}
