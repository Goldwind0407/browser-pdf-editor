/**
 * 數位憑證簽章（PAdES／adbe.pkcs7.detached）：用使用者的 .p12／.pfx 憑證檔簽署 PDF。
 *
 * MuPDF.js 沒有簽章 API，所以：
 * 1. 用 MuPDF 加一個簽章欄位與簽章字典（/ByteRange 與 /Contents 先放固定長度的佔位）並存檔；
 * 2. 在存出的位元組裡找到佔位，填入實際的 ByteRange；
 * 3. 對「/Contents 以外的全部位元組」算雜湊，組出分離式 PKCS#7（CMS）簽章：
 *    RSA 金鑰用 node-forge 簽（SHA-256）；ECC 金鑰（P-256／P-384／P-521）用瀏覽器內建的 WebCrypto 簽
 *    （雜湊依曲線用 SHA-256／384／512）。CMS 結構自己組，憑證照原始位元組放進去；
 * 4. 把簽章的十六進位寫進 /Contents 的佔位。
 * 憑證、私鑰、密碼都只在瀏覽器（Worker）裡使用，不會上傳。
 */
import * as mupdf from "mupdf";
import { addImage } from "./pdf-image";
import forge from "node-forge";
import { openPdf } from "./ops";

export type SignErrorCode = "bad-password" | "bad-certificate" | "no-key" | "unsupported-key" | "not-for-signing" | "already-signed" | "too-big";
export class SignError extends Error {
  code: SignErrorCode;
  constructor(code: SignErrorCode, message: string) { super(message); this.code = code; this.name = "SignError"; }
}

/** 簽章欄位的外觀（顯示在頁面上時）：頁碼、位置（頁面座標，左上原點）與畫好的 PNG */
export interface SignAppearance { page: number; rect: [number, number, number, number]; png: Uint8Array }
export interface SignOptions {
  p12: Uint8Array; password: string;
  reason?: string; location?: string; contact?: string;
  appearance?: SignAppearance;
  /** 簽章時間（測試用；預設現在） */
  date?: Date;
}
export interface CertInfo { name: string; issuer: string; notBefore: Date; notAfter: Date; selfSigned: boolean }
export interface SignResult { bytes: Uint8Array; cert: CertInfo }

/** /Contents 佔位的大小（位元組）：放得下簽章＋憑證鏈（一般 3–6 KB） */
const CONTENTS_BYTES = 16384;
/** ByteRange 佔位：四個數字各 10 位，之後原地換成實際數字（不足補空白） */
const BR_PLACEHOLDER = [0, 1111111111, 1111111112, 1111111113]; // MuPDF 的整數是 32 位元：不能超過 2147483647

const toBinary = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return s; };
const latin1 = (u: Uint8Array) => toBinary(u);

// ---------------- 最小的 DER 讀寫 ----------------
// forge 只認得 RSA：ECC 憑證解不開、PKCS#7 也只會用 RSA 簽，所以 CMS 自己組（憑證照原始位元組放進去）。
interface Tlv { tag: number; start: number; hdr: number; end: number }
function readTlv(b: Uint8Array, at: number): Tlv {
  if (at + 2 > b.length) throw new Error("DER 截斷");
  let p = at + 1, len = b[p++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n > 4) throw new Error("DER 長度太長");
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[p++];
  }
  if (p + len > b.length) throw new Error("DER 截斷");
  return { tag: b[at], start: at, hdr: p - at, end: p + len };
}
function kids(b: Uint8Array, t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let p = t.start + t.hdr; p < t.end;) { const c = readTlv(b, p); out.push(c); p = c.end; }
  return out;
}
const whole = (b: Uint8Array, t: Tlv) => b.subarray(t.start, t.end);
const inner = (b: Uint8Array, t: Tlv) => b.subarray(t.start + t.hdr, t.end);
function der(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((a, x) => a + x.length, 0);
  const lb: number[] = [];
  if (len < 128) lb.push(len);
  else { for (let n = len; n > 0; n = Math.floor(n / 256)) lb.unshift(n & 255); lb.unshift(0x80 | lb.length); }
  const out = new Uint8Array(1 + lb.length + len);
  out[0] = tag; out.set(lb, 1);
  let p = 1 + lb.length;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}
const SEQ = 0x30, SET = 0x31;
const bin = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
const oid = (o: string) => der(0x06, bin(forge.asn1.oidToDer(o).getBytes()));
const oidOf = (b: Uint8Array, t: Tlv) => forge.asn1.derToOid(toBinary(inner(b, t)));
const NULL = new Uint8Array([5, 0]);
/** 無號大端整數 → DER INTEGER（去掉前導 0、最高位元是 1 時補 0） */
function uint(x: Uint8Array): Uint8Array {
  let i = 0;
  while (i < x.length - 1 && x[i] === 0) i++;
  const v = x.subarray(i);
  return v[0] & 0x80 ? der(0x02, new Uint8Array([0]), v) : der(0x02, v);
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
/** DER 的 SET OF 要依編碼排序 */
function sortDer(xs: Uint8Array[]): Uint8Array[] {
  return [...xs].sort((a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; });
}

const OID = {
  data: "1.2.840.113549.1.7.1", signedData: "1.2.840.113549.1.7.2",
  contentType: "1.2.840.113549.1.9.3", messageDigest: "1.2.840.113549.1.9.4", signingTime: "1.2.840.113549.1.9.5",
  rsa: "1.2.840.113549.1.1.1", ecPublicKey: "1.2.840.10045.2.1",
};
type Hash = "SHA-256" | "SHA-384" | "SHA-512";
const HASH_OID: Record<Hash, string> = { "SHA-256": "2.16.840.1.101.3.4.2.1", "SHA-384": "2.16.840.1.101.3.4.2.2", "SHA-512": "2.16.840.1.101.3.4.2.3" };
const ECDSA_OID: Record<Hash, string> = { "SHA-256": "1.2.840.10045.4.3.2", "SHA-384": "1.2.840.10045.4.3.3", "SHA-512": "1.2.840.10045.4.3.4" };
const RSA_SIG_OID: Record<string, Hash> = { "1.2.840.113549.1.1.11": "SHA-256", "1.2.840.113549.1.1.12": "SHA-384", "1.2.840.113549.1.1.13": "SHA-512" };
/** WebCrypto 支援的曲線；雜湊跟著曲線大小走（P-256 配 SHA-256…） */
const CURVES: Record<string, { name: "P-256" | "P-384" | "P-521"; hash: Hash; size: number }> = {
  "1.2.840.10045.3.1.7": { name: "P-256", hash: "SHA-256", size: 32 },
  "1.3.132.0.34": { name: "P-384", hash: "SHA-384", size: 48 },
  "1.3.132.0.35": { name: "P-521", hash: "SHA-512", size: 66 },
};

/** 憑證的原始位元組與 forge 讀得懂的版本（名稱、期限、用途） */
interface Cert { der: Uint8Array; view: forge.pki.Certificate }
let dummySpki: Uint8Array | null = null;
function certView(d: Uint8Array): forge.pki.Certificate {
  try { return forge.pki.certificateFromAsn1(forge.asn1.fromDer(toBinary(d))); } catch { /* 不是 RSA 公鑰 */ }
  // 公開金鑰換成假的 RSA 金鑰給 forge 讀名稱、期限、用途（簽章與放進 CMS 都用原始位元組）
  dummySpki ??= bin(forge.asn1.toDer(forge.pki.publicKeyToAsn1(forge.pki.setRsaPublicKey(new forge.jsbn.BigInteger("3"), new forge.jsbn.BigInteger("3")))).getBytes());
  const c = readTlv(d, 0), [tbs, ...rest] = kids(d, c), f = kids(d, tbs);
  const at = f[0].tag === 0xa0 ? 6 : 5; // [0] 版本、序號、演算法、簽發者、期限、主體、公開金鑰
  const fixed = der(SEQ, der(SEQ, ...f.map((t, i) => (i === at ? dummySpki! : whole(d, t)))), ...rest.map(t => whole(d, t)));
  return forge.pki.certificateFromAsn1(forge.asn1.fromDer(toBinary(fixed)));
}
/** 憑證裡的簽發者、序號、公開金鑰（原始 DER） */
function certParts(d: Uint8Array) {
  const [tbs] = kids(d, readTlv(d, 0)), f = kids(d, tbs);
  const o = f[0].tag === 0xa0 ? 1 : 0;
  return { serial: whole(d, f[o]), issuer: whole(d, f[o + 2]), spki: whole(d, f[o + 5]) };
}
/** 公開金鑰的種類：RSA，或 ECC 與它的曲線 */
function spkiKind(spki: Uint8Array): { kind: "rsa" } | { kind: "ec"; curve: string; point: Uint8Array } | { kind: "other" } {
  const [alg, bits] = kids(spki, readTlv(spki, 0)), a = kids(spki, alg);
  const k = oidOf(spki, a[0]);
  if (k === OID.rsa) return { kind: "rsa" };
  if (k === OID.ecPublicKey && a[1]?.tag === 0x06) return { kind: "ec", curve: oidOf(spki, a[1]), point: inner(spki, bits).subarray(1) };
  return { kind: "other" };
}

/** 簽署用的私鑰：RSA 用 forge 簽；ECC 交給瀏覽器內建的 WebCrypto（PKCS#8） */
type SignKey = { kind: "rsa"; key: forge.pki.rsa.PrivateKey } | { kind: "ec"; pkcs8: Uint8Array; curve: string; point: Uint8Array | null };

/** PKCS#8 的 ECC 私鑰：曲線與（若有附上）公開金鑰點 */
function ecKeyOf(pkcs8: Uint8Array): { curve: string; point: Uint8Array | null } | null {
  try {
    const [, alg, octet] = kids(pkcs8, readTlv(pkcs8, 0)), a = kids(pkcs8, alg);
    if (oidOf(pkcs8, a[0]) !== OID.ecPublicKey) return null;
    const ecpk = inner(pkcs8, octet), parts = kids(ecpk, readTlv(ecpk, 0));
    // ECPrivateKey ::= SEQUENCE { 1, 私鑰, [0] 曲線（選填）, [1] 公開金鑰（選填） }
    const curveTlv = a[1]?.tag === 0x06 ? { b: pkcs8, t: a[1] } : (() => { const p0 = parts.find(t => t.tag === 0xa0); return p0 ? { b: ecpk, t: kids(ecpk, p0)[0] } : null; })();
    if (!curveTlv) return null;
    const p1 = parts.find(t => t.tag === 0xa1);
    const point = p1 ? inner(ecpk, kids(ecpk, p1)[0]).subarray(1) : null;
    return { curve: oidOf(curveTlv.b, curveTlv.t), point };
  } catch { return null; }
}

/** 讀 .p12／.pfx：取出私鑰、對應的憑證與憑證鏈 */
export function readP12(p12: Uint8Array, password: string) {
  let p: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(toBinary(p12));
    p = forge.pkcs12.pkcs12FromAsn1(asn1, password);
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    // 密碼錯誤時 forge 會在解密或驗 MAC 時丟錯
    if (/mac|password|decrypt|invalid/i.test(msg)) throw new SignError("bad-password", "憑證密碼錯誤");
    throw new SignError("bad-certificate", "這不是有效的 .p12／.pfx 憑證檔");
  }
  const oids = forge.pki.oids;
  type Bag = forge.pkcs12.Bag & { asn1?: forge.asn1.Asn1 };
  const keyBags = [...(p.getBags({ bagType: oids.pkcs8ShroudedKeyBag })[oids.pkcs8ShroudedKeyBag] ?? []), ...(p.getBags({ bagType: oids.keyBag })[oids.keyBag] ?? [])] as Bag[];
  const certBags = (p.getBags({ bagType: oids.certBag })[oids.certBag] ?? []) as Bag[];
  // forge 解不開的（非 RSA）私鑰與憑證會留下原始的 ASN.1
  const certs: (Cert & { bag: Bag })[] = [];
  for (const b of certBags) {
    try {
      const d = b.cert ? bin(forge.asn1.toDer(forge.pki.certificateToAsn1(b.cert)).getBytes()) : b.asn1 ? bin(forge.asn1.toDer(b.asn1).getBytes()) : null;
      if (d) certs.push({ der: d, view: b.cert ?? certView(d), bag: b });
    } catch { /* 讀不懂的憑證略過 */ }
  }
  let key: SignKey | null = null, keyBag: Bag | undefined;
  for (const b of keyBags) {
    if (b.key) { key = { kind: "rsa", key: b.key as forge.pki.rsa.PrivateKey }; keyBag = b; break; }
    if (!b.asn1) continue;
    const pk8 = bin(forge.asn1.toDer(b.asn1).getBytes());
    const ec = ecKeyOf(pk8);
    if (ec && CURVES[ec.curve]) { key = { kind: "ec", pkcs8: pk8, ...ec }; keyBag = b; break; }
  }
  // 私鑰袋存在但不是 RSA 也不是支援的 ECC 曲線（例如 secp256k1、Ed25519），要和「真的沒有私鑰」分開說
  if (!key && keyBags.length) throw new SignError("unsupported-key", "這種金鑰還不支援（支援 RSA 與 ECC P-256／P-384／P-521）");
  if (!key) throw new SignError("no-key", "憑證檔裡沒有私鑰（可能只匯出了公開憑證）");
  if (!certs.length) throw new SignError("bad-certificate", "憑證檔裡沒有憑證");
  // 和私鑰配對的憑證：先看 localKeyId，再比公開金鑰
  const kid = keyBag?.attributes?.localKeyId?.[0];
  const pub = (c: Cert) => spkiKind(certParts(c.der).spki);
  const k = key;
  const cert = (kid ? certs.find(c => c.bag.attributes?.localKeyId?.[0] === kid) : undefined)
    ?? certs.find(c => {
      const s = pub(c);
      return k.kind === "rsa" ? s.kind === "rsa" && !!(c.view.publicKey as forge.pki.rsa.PublicKey).n?.equals?.(k.key.n)
        : s.kind === "ec" && !!k.point && same(s.point, k.point);
    })
    ?? certs[0];
  // 憑證寫明了用途（keyUsage）卻不包含簽章用途（例如只能加密）：簽出來的檔案在 Acrobat 會被判無效，先擋下
  const ku = cert.view.getExtension("keyUsage") as { digitalSignature?: boolean; nonRepudiation?: boolean } | undefined;
  if (ku && !ku.digitalSignature && !ku.nonRepudiation) throw new SignError("not-for-signing", "這張憑證不能用來簽章（用途只限加密等）");
  const info: CertInfo = {
    name: nameOf(cert.view.subject), issuer: nameOf(cert.view.issuer),
    notBefore: cert.view.validity.notBefore, notAfter: cert.view.validity.notAfter,
    selfSigned: cert.view.subject.hash === cert.view.issuer.hash,
  };
  return { key, cert: { der: cert.der, view: cert.view } as Cert, chain: certs.filter(c => c !== cert).map(c => ({ der: c.der, view: c.view }) as Cert), info };
}

/** 憑證裡的名字（CN，沒有就用 O）；名字是 UTF-8 位元組，轉回文字（中文名字才不會亂碼） */
function nameOf(c: forge.pki.Certificate["subject"]): string {
  const s = String(c.getField("CN")?.value ?? c.getField("O")?.value ?? "");
  try { return forge.util.decodeUtf8(s); } catch { return s; }
}

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("這個瀏覽器沒有內建的加密功能（WebCrypto），無法簽章");
  return s;
};
const digest = async (hash: Hash, data: Uint8Array) => new Uint8Array(await subtle().digest(hash, data as BufferSource));

/** 組出分離式 CMS SignedData（RFC 5652）：內容雜湊放在簽署屬性裡，對屬性簽章 */
async function buildCms(signed: Uint8Array, key: SignKey, cert: Cert, chain: Cert[], date: Date): Promise<Uint8Array> {
  const curve = key.kind === "ec" ? CURVES[key.curve] : null;
  const hash: Hash = curve?.hash ?? "SHA-256";
  const hashAlg = der(SEQ, oid(HASH_OID[hash]));
  const attr = (type: string, value: Uint8Array) => der(SEQ, oid(type), der(SET, value));
  const attrs = sortDer([
    attr(OID.contentType, oid(OID.data)),
    attr(OID.signingTime, der(0x17, bin(forge.asn1.dateToUtcTime(date)))),
    attr(OID.messageDigest, der(0x04, await digest(hash, signed))),
  ]);
  // 簽的是屬性以 SET 編碼的結果；放進 SignerInfo 時標籤改成 [0]
  const toSign = der(SET, ...attrs);
  let sigAlg: Uint8Array, sig: Uint8Array;
  if (key.kind === "rsa") {
    const md = forge.md.sha256.create(); md.update(toBinary(toSign));
    sig = bin(key.key.sign(md));
    sigAlg = der(SEQ, oid(OID.rsa), NULL);
  } else {
    let k: CryptoKey;
    try { k = await subtle().importKey("pkcs8", key.pkcs8 as BufferSource, { name: "ECDSA", namedCurve: curve!.name }, false, ["sign"]); }
    catch { throw new SignError("unsupported-key", "這個瀏覽器無法使用這把 ECC 私鑰"); }
    const raw = new Uint8Array(await subtle().sign({ name: "ECDSA", hash }, k, toSign as BufferSource));
    // WebCrypto 給的是 r‖s，CMS 要 DER 的 SEQUENCE { r, s }
    const n = raw.length / 2;
    sig = der(SEQ, uint(raw.subarray(0, n)), uint(raw.subarray(n)));
    sigAlg = der(SEQ, oid(ECDSA_OID[hash]));
  }
  const { issuer, serial } = certParts(cert.der);
  const signerInfo = der(SEQ, der(0x02, new Uint8Array([1])), der(SEQ, issuer, serial), hashAlg, der(0xa0, ...attrs), sigAlg, der(0x04, sig));
  const signedData = der(SEQ,
    der(0x02, new Uint8Array([1])),
    der(SET, hashAlg),
    der(SEQ, oid(OID.data)), // 分離式：不含內容
    der(0xa0, cert.der, ...chain.map(c => c.der)),
    der(SET, signerInfo));
  return der(SEQ, oid(OID.signedData), der(0xa0, signedData));
}

/** PDF 日期字串 D:YYYYMMDDHHmmSS+08'00' */
function pdfDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${sign}${p(Math.floor(Math.abs(off) / 60))}'${p(Math.abs(off) % 60)}'`;
}

/** 文件裡是否已經有簽過名的簽章欄位（整份重寫會讓舊簽章失效，所以先擋下） */
function hasSignatures(doc: mupdf.PDFDocument): boolean {
  const acro = doc.getTrailer().get("Root").get("AcroForm");
  if (acro.isNull()) return false;
  const seen = new Set<number>();
  const walk = (arr: mupdf.PDFObject): boolean => {
    if (!arr.isArray()) return false;
    for (let i = 0; i < arr.length; i++) {
      const ref = arr.get(i);
      if (ref.isIndirect()) { if (seen.has(ref.asIndirect())) continue; seen.add(ref.asIndirect()); }
      const f = ref.resolve();
      if (f.get("FT").asName?.() === "Sig" && !f.get("V").isNull()) return true;
      if (walk(f.get("Kids"))) return true;
    }
    return false;
  };
  return walk(acro.get("Fields"));
}

export async function signPdf(pdf: Uint8Array, opt: SignOptions): Promise<SignResult> {
  const { key, cert, chain, info } = readP12(opt.p12, opt.password);
  const doc = openPdf(pdf);
  let saved: Uint8Array;
  try {
    if (hasSignatures(doc)) throw new SignError("already-signed", "這份 PDF 已經有數位簽章，再簽一次會讓原本的簽章失效");
    const date = opt.date ?? new Date();
    // ---- 1. 簽章字典（佔位）----
    const sig = doc.newDictionary();
    sig.put("Type", doc.newName("Sig"));
    sig.put("Filter", doc.newName("Adobe.PPKLite"));
    sig.put("SubFilter", doc.newName("adbe.pkcs7.detached"));
    const br = doc.newArray();
    for (const n of BR_PLACEHOLDER) br.push(doc.newInteger(n));
    sig.put("ByteRange", br);
    sig.put("Contents", doc.newByteString(new Uint8Array(CONTENTS_BYTES)));
    sig.put("M", doc.newString(pdfDate(date)));
    if (info.name) sig.put("Name", doc.newString(info.name));
    if (opt.reason) sig.put("Reason", doc.newString(opt.reason));
    if (opt.location) sig.put("Location", doc.newString(opt.location));
    if (opt.contact) sig.put("ContactInfo", doc.newString(opt.contact));
    const sigRef = doc.addObject(sig);

    // ---- 2. 簽章欄位（Widget）：不顯示時 Rect 為 0，顯示時放使用者畫好的外觀圖 ----
    const pageNo = opt.appearance ? Math.min(Math.max(0, opt.appearance.page), doc.countPages() - 1) : 0;
    const page = doc.loadPage(pageNo) as mupdf.PDFPage;
    const pageObj = page.getObject();
    const widget = doc.newDictionary();
    widget.put("Type", doc.newName("Annot"));
    widget.put("Subtype", doc.newName("Widget"));
    widget.put("FT", doc.newName("Sig"));
    widget.put("T", doc.newString(`Signature${Date.now() % 100000}`));
    widget.put("V", sigRef);
    widget.put("F", 132); // 列印＋鎖定
    widget.put("P", pageObj);
    let rect = [0, 0, 0, 0];
    if (opt.appearance) {
      // 頁面座標（左上原點）→ PDF 座標
      const inv = mupdf.Matrix.invert(page.getTransform());
      const [x0, y0, x1, y1] = opt.appearance.rect;
      const tp = (x: number, y: number) => [x * inv[0] + y * inv[2] + inv[4], x * inv[1] + y * inv[3] + inv[5]];
      const a = tp(x0, y1), b = tp(x1, y0);
      rect = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const w = rect[2] - rect[0], h = rect[3] - rect[1];
      const img = addImage(doc, new mupdf.Image(opt.appearance.png));
      const res = doc.newDictionary(), xo = doc.newDictionary();
      xo.put("Im0", img); res.put("XObject", xo);
      const ap = doc.addStream(`q ${w.toFixed(3)} 0 0 ${h.toFixed(3)} 0 0 cm /Im0 Do Q`, { Type: doc.newName("XObject"), Subtype: doc.newName("Form"), BBox: [0, 0, w, h], Resources: res });
      const apd = doc.newDictionary(); apd.put("N", ap);
      widget.put("AP", apd);
    }
    widget.put("Rect", rect);
    const widgetRef = doc.addObject(widget);
    let annots = pageObj.get("Annots");
    if (annots.isNull()) { annots = doc.newArray(); pageObj.put("Annots", annots); }
    annots.push(widgetRef);
    const root = doc.getTrailer().get("Root");
    let acro = root.get("AcroForm");
    if (acro.isNull()) { acro = doc.addObject(doc.newDictionary()); root.put("AcroForm", acro); }
    let fields = acro.get("Fields");
    if (fields.isNull()) { fields = doc.newArray(); acro.put("Fields", fields); }
    fields.push(widgetRef);
    acro.put("SigFlags", 3); // 有簽章、只能增量修改
    const buf = doc.saveToBuffer("garbage=1,compress=yes");
    try { saved = buf.asUint8Array().slice(); } finally { buf.destroy(); }
  } finally { doc.destroy(); }

  // ---- 3. 找佔位、填 ByteRange ----
  const text = latin1(saved);
  const brText = `[${BR_PLACEHOLDER.join(" ")}]`;
  const brAt = text.indexOf(brText);
  const zeros = "0".repeat(CONTENTS_BYTES * 2);
  const cAt = text.indexOf(`<${zeros}>`);
  if (brAt < 0 || cAt < 0) throw new Error("簽章佔位寫入失敗");
  const cStart = cAt, cEnd = cAt + zeros.length + 2;
  const range = [0, cStart, cEnd, saved.length - cEnd];
  const brNew = `[${range.join(" ")}]`.padEnd(brText.length, " ");
  if (brNew.length > brText.length) throw new Error("ByteRange 太長");
  for (let i = 0; i < brNew.length; i++) saved[brAt + i] = brNew.charCodeAt(i);

  // ---- 4. 對 /Contents 以外的位元組簽章（分離式 CMS；RSA 用 SHA-256，ECC 依曲線用 SHA-256／384／512）----
  const signed = new Uint8Array(range[1] + range[3]);
  signed.set(saved.subarray(0, cStart), 0);
  signed.set(saved.subarray(cEnd), cStart);
  const cms = await buildCms(signed, key, cert, chain, opt.date ?? new Date());
  if (cms.length > CONTENTS_BYTES) throw new SignError("too-big", "憑證鏈太長，簽章放不下");
  const hex = Array.from(cms, v => v.toString(16).padStart(2, "0")).join("").toUpperCase().padEnd(CONTENTS_BYTES * 2, "0");
  for (let i = 0; i < hex.length; i++) saved[cStart + 1 + i] = hex.charCodeAt(i);
  return { bytes: saved, cert: info };
}

/** 檢查簽章（測試用）：ByteRange 涵蓋整份檔案、內容雜湊與簽章都正確（RSA 與 ECC） */
export async function verifySignature(pdf: Uint8Array): Promise<{ ok: boolean; coversWholeFile: boolean; signer: string; algorithm: string }> {
  const text = latin1(pdf);
  const m = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text);
  if (!m) return { ok: false, coversWholeFile: false, signer: "", algorithm: "" };
  const [a, b, c, d] = m.slice(1).map(Number);
  const data = new Uint8Array(b + d);
  data.set(pdf.subarray(a, a + b), 0);
  data.set(pdf.subarray(c, c + d), b);
  const cms = bin(forge.util.hexToBytes(text.slice(b + 1, c - 1)));
  // ContentInfo → SignedData → 憑證、SignerInfo
  const ci = readTlv(cms, 0), [, wrap] = kids(cms, ci), sd = kids(cms, kids(cms, wrap)[0]);
  const certs = kids(cms, sd.find(t => t.tag === 0xa0)!).map(t => whole(cms, t));
  const si = kids(cms, kids(cms, sd[sd.length - 1])[0]);
  const [, sid, dAlg, sAttrs, sAlg, sigT] = si;
  const [issuer, serial] = kids(cms, sid).map(t => whole(cms, t));
  const certDer = certs.find(x => { const p = certParts(x); return same(p.issuer, issuer) && same(p.serial, serial); }) ?? certs[0];
  const hash = (Object.keys(HASH_OID) as Hash[]).find(h => HASH_OID[h] === oidOf(cms, kids(cms, dAlg)[0]));
  if (!hash || sAttrs.tag !== 0xa0) return { ok: false, coversWholeFile: false, signer: "", algorithm: "" };
  // messageDigest 屬性要等於內容的雜湊
  const md = await digest(hash, data);
  let digestOk = false;
  for (const at of kids(cms, sAttrs)) {
    const [t, v] = kids(cms, at);
    if (oidOf(cms, t) === OID.messageDigest) digestOk = same(inner(cms, kids(cms, v)[0]), md);
  }
  // 簽章是對「簽署屬性以 SET 編碼」算的
  const toVerify = whole(cms, sAttrs).slice(); toVerify[0] = SET;
  const sig = inner(cms, sigT), alg = oidOf(cms, kids(cms, sAlg)[0]);
  const spki = certParts(certDer).spki, kind = spkiKind(spki);
  let sigOk = false, algorithm = "";
  try {
    if (kind.kind === "rsa" && (alg === OID.rsa || RSA_SIG_OID[alg])) {
      algorithm = `RSA ${hash}`;
      const k = await subtle().importKey("spki", spki as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash }, false, ["verify"]);
      sigOk = await subtle().verify("RSASSA-PKCS1-v1_5", k, sig as BufferSource, toVerify as BufferSource);
    } else if (kind.kind === "ec" && CURVES[kind.curve] && (Object.values(ECDSA_OID) as string[]).includes(alg)) {
      const cv = CURVES[kind.curve];
      algorithm = `ECDSA ${cv.name} ${hash}`;
      const k = await subtle().importKey("spki", spki as BufferSource, { name: "ECDSA", namedCurve: cv.name }, false, ["verify"]);
      // DER 的 SEQUENCE { r, s } → WebCrypto 要的 r‖s（各補到曲線長度）
      const [r, s2] = kids(sig, readTlv(sig, 0)).map(t => inner(sig, t));
      const pad = (x: Uint8Array) => { const y = x.subarray(Math.max(0, x.length - cv.size)); const o = new Uint8Array(cv.size); o.set(y, cv.size - y.length); return o; };
      const raw = new Uint8Array(cv.size * 2); raw.set(pad(r), 0); raw.set(pad(s2), cv.size);
      sigOk = await subtle().verify({ name: "ECDSA", hash }, k, raw as BufferSource, toVerify as BufferSource);
    }
  } catch { sigOk = false; }
  return { ok: digestOk && sigOk, coversWholeFile: a === 0 && c + d === pdf.length, signer: nameOf(certView(certDer).subject), algorithm };
}
