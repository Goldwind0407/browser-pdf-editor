/** 編輯器：引擎、目前開的檔案與頁面、各種模式的狀態 */
import { createEngineClient } from "../../core/client";
import type { Span, TextBlock } from "../../core/engine";
import type { HanRegion } from "../../core/script-hint";
import type { ObjInfo } from "./objects";
import type { DocFont } from "./textbox";

// ---------------- 狀態 ----------------
export const engine = createEngineClient();

// 整行編輯（預設開啟，記住使用者選擇）
export const LINE_MODE_KEY = "pdfedit-line-mode";

/** 整段自動重排（整行編輯時才有作用）：文字框是段落，改字後後面的行自動重排 */
export const PARA_MODE_KEY = "pdfedit-para-mode";

export const blockMode = () => S.lineMode && S.paraMode;
/** 這個文字框是能重排的段落（兩行以上） */
export const isPara = (s: Span | null | undefined): s is TextBlock => !!s && !!(s as TextBlock).para;
/** 編輯框的左緣：段落取首行與其他行較左的那個（首行縮排或凸排），其他取文字起點 */
/** 直書的一行（字一個個由上往下疊）：頁面上的編輯框也直著寫 */
export const vertOf = (s: Span | null | undefined) => (s as TextBlock | null | undefined)?.vertical;
export const boxLeft = (s: Span) => (isPara(s) ? Math.min(s.para!.first, s.para!.left) : s.origin[0]);

// 多行時把下方內容往下推（預設開啟，記住使用者選擇）
export const PUSH_KEY = "pdfedit-push-down";

/** 編輯器裡會被好幾個模組改到的狀態（一般變數只能在宣告它的模組裡改，所以集中放在這裡） */
export const S = {
  /**
   * 訊息叫使用者取消「下方內容往下推」時，那個選項要看得到：在頁面上直接改、自動換行成多行時，
   * 面板裡的文字只有一行，選項原本是藏起來的
   */
  pushOffered: false,
  fileName: "document.pdf",
  pageCount: 0,
  pageIndex: 0,
  pageW: 595,
  pageH: 842,
  zoom: 1,
  spans: [] as Span[],
  /** 這一頁的漢字是哪一區的寫法（看假名、韓文、原字型名稱、繁簡常用字）；缺字時補字的字型跟著它，看不出來才看介面語言 */
  pageHan: null as HanRegion | null,
  selected: null as Span | null,
  dirty: false,
  /** 簽署工具：這份檔案放過簽名沒有（沒放就下載先確認，檔名也不叫 _signed） */
  signedOnce: false,
  busy: 0,
  lineMode: (() => { try { return localStorage.getItem(LINE_MODE_KEY) !== "0"; } catch { return true; } })(),
  paraMode: (() => { try { return localStorage.getItem(PARA_MODE_KEY) !== "0"; } catch { return true; } })(),
  /** 這一頁是掃描頁、還沒辨識 */
  scanPending: false,
  /** 使用者辨識過一頁 → 換到其他還沒辨識的掃描頁時自動辨識 */
  scanAuto: false,
  /**
   * 這一頁有看得見的文字、也有大張圖片（表格、講義做成圖片，Canva 匯出）：文字照常改，圖片裡的字辨識後也能改。
   * scanPending 同時為 true 時，右側顯示「辨識圖片裡的文字」。scanAutoMixed：辨識過一頁這種頁，換頁時自動辨識
   */
  scanMixed: false,
  scanAutoMixed: false,
  /** 使用者選的字型風格（空字串 = 依原字判斷） */
  scanStyle: "",
  // 整行編輯時：使用者有動過字級／顏色才統一覆蓋，否則每段保留原樣式
  sizeTouched: false,
  colorTouched: false,
  /** 使用者自己改過背景色（套用時一定照這個顏色補底色） */
  bgTouched: false,
  /** 頁面上直接改的字比頁面寬、套用時自動換成的行數（套用成功的訊息要說，不然使用者不知道為什麼變兩行）；0＝沒有自動換行 */
  wrapLines: 0,
  pushDown: (() => { try { return localStorage.getItem(PUSH_KEY) !== "0"; } catch { return true; } })(),
  /** 這份檔案問過了（按了「好」、「先不用」，或自己按了辨識）：之後只有點到圖片裡才再問 */
  scanAsked: false,
  /** 側邊面板選到這一段時的文字（Esc 回到這裡；頁面上的編輯框要等背景色量好才開，這之前就可能已經在面板打字） */
  panelOriginal: "",
  inlineW: null as number | null,
  /**
   * 使用者正在用側邊面板（最後是在面板裡點或打字、或沒在頁面上直接改），而且面板在畫面上：
   * 錯誤只寫在面板上；在頁面上直接改、或面板不在畫面上（手機）時只用頁面下方的提示。
   * 不能只看焦點：Safari 點按鈕不會把焦點移到按鈕上
   */
  lastInPanel: false,
  image: null as { bytes: Uint8Array; width: number; height: number; url: string } | null,
  upload: null as { bytes: Uint8Array; width: number; height: number; url: string } | null,
  sigPad: null as HTMLCanvasElement | null,
  textBox: null as { el: HTMLTextAreaElement; x: number; y: number } | null,
  docFontList: null as DocFont[] | null,
  drag: null as { start: [number, number]; box?: HTMLElement; path?: [number, number][]; svg?: SVGPolylineElement; shapeSvg?: SVGSVGElement } | null,
  objects: [] as ObjInfo[],
  selectedObj: null as number | null,
  /** 下載前剛自動套用了頁面上編輯框的修改：下載完成的訊息補一句 */
  justApplied: false,
  findDirty: true, // 文件改過（套用、復原）之後要重新搜尋
  findTimer: 0,
};
