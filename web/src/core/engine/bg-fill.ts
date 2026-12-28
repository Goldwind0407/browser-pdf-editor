/**
 * 改字時補底色（writeLines 用）：要不要補、底色畫在哪裡、範圍內哪些舊圖形要畫回去、產生底色的內容串流指令。
 * 舊字刪掉後原本的位置會露出來，要先補一塊底色再寫新字；底色的規則都集中在這裡。
 */
import { toRGB } from "./geom";
import { curvedBaseOnTop, underDropped } from "./bg-extent";
import { pdfColor } from "./pdf-color";
import type { MovedPath, RGB, Rect } from "./types";

/** 一塊範圍的底色：color＝出現最多的顏色、spread＝亮度的變化範圍（純色是 0，漸層、照片比較大） */
export interface BgStats { color: RGB; spread: number }

/** 兩個顏色差超過 16 階（0–255）算不同色 */
export const colorDiffers = (a: RGB, b: RGB) => a.some((v, k) => Math.abs(v - b[k]) > 16 / 255);

/**
 * 要不要補實心底色。底色不均勻（漸層、照片）而且用的就是偵測到的底色：不補（舊字已經刪掉，原本的背景會露出來；
 * 補一塊實心色在漸層上看得出方塊）。使用者自己選了別的底色就照畫
 * （介面傳來的底色是用字框取樣的，這裡用整個範圍取樣，會差一點點：落在背景的變化範圍內就算偵測到的底色）。
 * inside：範圍（含框外 2 pt）；ring：框外 2～4 pt 那一圈（頁面本來的顏色）
 */
export function shouldFillBackground(bg: RGB, inside: BgStats, ring: BgStats, chosen: boolean): boolean {
  const tol = (chosen ? 16 : Math.max(16, inside.spread * 1.5)) / 255;
  return !(inside.spread > 6 && ring.spread > 6 && bg.every((v, k) => Math.abs(v - inside.color[k]) <= tol));
}

/**
 * 底色只蓋在字後面（框外是另一個純色）而新字比原本短：底色只畫在新字後面（回傳那一塊），舊範圍先補回框外的顏色，
 * 不會在右邊或下面留一條空的色塊；置中的字變短時左邊也會空出來，一樣收回來（第十二輪，Muse：標題左邊留下大片綠底）。框外也是同一個底色（表格儲存格、色塊）、或不能這樣做（allowed=false）就回傳 null（整塊照舊）。
 * text：新字的左緣、右緣與最後一行的下緣（頁面座標）
 */
export function hugRect(paint: Rect, text: { left: number; right: number; bottom: number }, bg: RGB, ring: BgStats, allowed: boolean): Rect | null {
  if (!allowed || ring.spread > 6 || !colorDiffers(bg, ring.color)) return null;
  // 左邊差不到 1 pt 是字框和起點的誤差，不收
  const left = text.left - 0.5 > paint[0] + 1 ? text.left - 0.5 : paint[0];
  const r: Rect = [left, paint[1], Math.min(paint[2], text.right + 0.5), Math.min(paint[3], text.bottom + 0.5)];
  return left > paint[0] || r[2] < paint[2] - 1 || r[3] < paint[3] - 1 ? r : null;
}

/**
 * 範圍內原有的線條、色塊，補完底色後要畫回去的（畫在底色上面）：
 * - 底色只畫在新字後面時，原本那塊同色的底（之前補的底色）不畫回去，否則又蓋回整個舊範圍。
 * - 幾乎橫跨整個範圍寬度、顏色是頁面底色或段落底色的色塊，是「底」不是圖形（之前改短時補回頁面顏色的那一塊、
 *   整頁的白底）：底色已經重新補過，不畫回去。以前會把它畫在新補的底色上面，底色整個不見（第八輪：韓文取代後底色消失）。
 * 這一次沒有補底色（fill 為 false）時全部畫回去：拿掉了就沒有東西補上，原本的底色會不見
 * （段落只重寫其中一行、上下是別的顏色時不補底色：以前那一行的黃底被拿掉、之前蓋的白色露出來）。
 * - 使用者自己選了新底色（chosen）：蓋住補色範圍一半以上的色塊是這一段原本的底（之前選的底色、表格儲存格），
 *   不管什麼顏色都不畫回去，見 replacedBackground（第九輪：第二次換底色，舊的黃底畫回去蓋住新的綠底）。
 * - 不畫回去的底，墊在它下面的色塊也不畫回去；圓形徽章照原本的順序整疊畫回去（見 bg-extent.ts，第十一輪）。
 * - 蓋住舊字一半以上、頁面顏色或底色的矩形，是上一次補在舊字後面的底（改短時補回的白色比新字寬很多）：
 *   再改長時它不到新範圍的九成寬，以前會畫回去，底色中間缺一大段（第十三輪，Duet），見 behindOldText。
 * page：頁面本來的顏色（框外那圈是純色時才有）；paint：補底色的範圍；old：舊字的範圍
 */
export function artToRedraw(keep: MovedPath[], fill: boolean, bg: RGB, hug: Rect | null, page: RGB | null = null, paint: Rect | null = null, chosen = false, old: Rect | null = null): MovedPath[] {
  if (!fill) return keep;
  const sameAs = (p: MovedPath, c: RGB | null) => !!c && !colorDiffers(toRGB(p.color), c);
  const spansWidth = (p: MovedPath) => !!paint && !!p.box && Math.min(p.box[2], paint[2]) - Math.max(p.box[0], paint[0]) >= 0.9 * (paint[2] - paint[0]);
  if (!hug && !chosen && curvedBaseOnTop(keep, paint, p => sameAs(p, bg))) return keep;
  const hidden = hiddenFills(keep, paint);
  const dropped = new Set(keep.filter(p => p.fill && ((hug && sameAs(p, bg)) || ((sameAs(p, bg) || sameAs(p, page)) && (spansWidth(p) || behindOldText(p, old))) || (chosen && replacedBackground(p, paint)))));
  const under = underDropped(keep, dropped, paint);
  return keep.filter(p => !hidden.has(p) && !dropped.has(p) && !under.has(p));
}

/** 墊在舊字後面的矩形：蓋住舊字範圍的一半以上（圖形、小方塊不會） */
export const behindOldText = (p: MovedPath, old: Rect | null): boolean => isAxisRect(p) && replacedBackground(p, old);

/** 路徑是不是一個軸對齊的矩形（m＋三到四個 l，可能有 h；座標轉換沒有旋轉，也沒有被裁成別的形狀）：外框就是它蓋住的範圍 */
export function isAxisRect(p: Pick<MovedPath, "fill" | "ops" | "ctm" | "clip">): boolean {
  if (!p.fill || p.clip?.shapes.length || typeof p.ops !== "string" || !p.ctm || Math.abs(p.ctm[1]) > 1e-6 || Math.abs(p.ctm[2]) > 1e-6) return false;
  const m = p.ops.trim().match(/^(\S+) (\S+) m((?: \S+ \S+ l){3,4})(?: h)?$/);
  if (!m) return false;
  const pts = [[+m[1], +m[2]], ...[...m[3].matchAll(/(\S+) (\S+) l/g)].map(x => [+x[1], +x[2]])];
  if (pts.length === 5 && (Math.abs(pts[4][0] - pts[0][0]) > 0.01 || Math.abs(pts[4][1] - pts[0][1]) > 0.01)) return false;
  // 每一邊都是水平或垂直
  return pts.slice(0, 4).every((a, k) => { const b = pts[(k + 1) % 4]; return Math.abs(a[0] - b[0]) < 0.01 || Math.abs(a[1] - b[1]) < 0.01; });
}

/**
 * 被後面畫的不透明矩形完全蓋住的色塊（只看補色範圍裡面）：畫回去也看不到，但如果蓋住它的那塊因為是「底」而不畫回去，
 * 它就會跑到最上面（第十輪：黃底換成綠底後再改字，被綠底蓋住的舊黃底又畫回最上面，底色跳回黃色）。
 * 蓋住它的那塊不管畫不畫回去都安全：不畫回去時那裡一定補了底色（fill 為 true）。
 */
export function hiddenFills(keep: MovedPath[], paint: Rect | null): Set<MovedPath> {
  return coveredByLater(keep, p => p.fill, isAxisRect, paint);
}

/**
 * items 依畫的順序排列：哪些填色（isFill）在 clip 範圍裡被後面畫的矩形（isRect）完全蓋住，看不到。
 * 前後兩次補的底色範圍常差零點幾 pt（取樣範圍、新字右緣＋0.5）：差 1 pt 以內算蓋住
 */
export function coveredByLater<T extends { box?: Rect }>(items: T[], isFill: (t: T) => boolean, isRect: (t: T) => boolean, clip: Rect | null): Set<T> {
  const out = new Set<T>();
  const e = 1;
  items.forEach((p, k) => {
    if (!isFill(p) || !p.box) return;
    const own: Rect = clip ? [Math.max(p.box[0], clip[0]), Math.max(p.box[1], clip[1]), Math.min(p.box[2], clip[2]), Math.min(p.box[3], clip[3])] : p.box;
    if (own[2] <= own[0] || own[3] <= own[1]) return;
    if (items.slice(k + 1).some(q => q.box && isRect(q) && q.box[0] <= own[0] + e && q.box[1] <= own[1] + e && q.box[2] >= own[2] - e && q.box[3] >= own[3] - e)) out.add(p);
  });
  return out;
}

/** 這個色塊是不是段落的底：和補色範圍重疊的面積超過範圍的一半（自己選了新底色時，這種色塊被新底色取代） */
export function replacedBackground(p: MovedPath, paint: Rect | null): boolean {
  if (!paint || !p.box) return false;
  const w = Math.min(p.box[2], paint[2]) - Math.max(p.box[0], paint[0]);
  const h = Math.min(p.box[3], paint[3]) - Math.max(p.box[1], paint[1]);
  return w > 0 && h > 0 && w * h >= 0.5 * (paint[2] - paint[0]) * (paint[3] - paint[1]);
}

/**
 * 底色的內容串流指令（PDF 座標）。開頭的「Q」結束包住舊內容的 q。
 * box：補色範圍 [x, y, 寬, 高]；hugBox：只畫在新字後面時那一塊；tilted：斜排文字的四邊形路徑（m／l 指令）
 */
export function backgroundOps(o: { fill: boolean; bg: RGB; page: RGB; box: [number, number, number, number]; hugBox: [number, number, number, number] | null; tilted: string | null; f: (v: number) => string }): string {
  const { f } = o;
  const rect = (b: [number, number, number, number]) => `${f(b[0])} ${f(b[1])} ${f(b[2])} ${f(b[3])} re f`;
  if (!o.fill) return "Q\n";
  if (o.tilted) return `Q\nq ${pdfColor(o.bg)} rg ${o.tilted} h f Q\n`;
  if (o.hugBox) {
    // 框外顏色往外多補 0.5 pt：舊色塊的邊和新補的邊疊在同一處，反鋸齒會留一條淡淡的框線（框外 2 pt 已確認是純色）
    const e = 0.5, [x, y, w, h] = o.box;
    return `Q\nq ${pdfColor(o.page)} rg ${rect([x - e, y - e, w + 2 * e, h + 2 * e])} Q\n` +
      `q ${pdfColor(o.bg)} rg ${rect(o.hugBox)} Q\n`;
  }
  return `Q\nq ${pdfColor(o.bg)} rg ${rect(o.box)} Q\n`;
}
