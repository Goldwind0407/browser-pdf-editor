/**
 * 數位憑證簽章（PAdES／adbe.pkcs7.detached）：用使用者的 .p12／.pfx 憑證檔簽署 PDF。
 *
 * MuPDF.js 沒有簽章 API，所以：
 * 1. 用 MuPDF 加一個簽章欄位與簽章字典（/ByteRange 與 /Contents 先放固定長度的佔位）並存檔；
 * 2. 在存出的位元組裡找到佔位，填入實際的 ByteRange；
 * 3. 對「/Contents 以外的全部位元組」算 SHA-256，用 node-forge 產生分離式 PKCS#7（CMS）簽章；
 * 4. 把簽章的十六進位寫進 /Contents 的佔位。
 * 憑證、私鑰、密碼都只在瀏覽器（Worker）裡使用，不會上傳。
 */
import * as mupdf from "mupdf";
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
  const keys = [...(p.getBags({ bagType: oids.pkcs8ShroudedKeyBag })[oids.pkcs8ShroudedKeyBag] ?? []), ...(p.getBags({ bagType: oids.keyBag })[oids.keyBag] ?? [])];
  const certs = (p.getBags({ bagType: oids.certBag })[oids.certBag] ?? []).map(b => b.cert).filter((c): c is forge.pki.Certificate => !!c);
  const key = keys.find(k => k.key)?.key as forge.pki.rsa.PrivateKey | undefined;
  // forge 只認得 RSA：ECC 等其他金鑰的私鑰袋存在但解不出 key（憑證也一樣），要和「真的沒有私鑰」分開說
  if (!key && keys.length) throw new SignError("unsupported-key", "目前只支援 RSA 金鑰的憑證（ECC 等其他金鑰還不支援）");
  if (!key) throw new SignError("no-key", "憑證檔裡沒有私鑰（可能只匯出了公開憑證）");
  if (!certs.length) throw new SignError("bad-certificate", "憑證檔裡沒有憑證");
  // 和私鑰配對的憑證（比對公開金鑰的模數）
  const cert = certs.find(c => (c.publicKey as forge.pki.rsa.PublicKey).n?.equals?.(key.n)) ?? certs[0];
  // 憑證寫明了用途（keyUsage）卻不包含簽章用途（例如只能加密）：簽出來的檔案在 Acrobat 會被判無效，先擋下
  const ku = cert.getExtension("keyUsage") as { digitalSignature?: boolean; nonRepudiation?: boolean } | undefined;
  if (ku && !ku.digitalSignature && !ku.nonRepudiation) throw new SignError("not-for-signing", "這張憑證不能用來簽章（用途只限加密等）");
  const cn = (c: forge.pki.Certificate["subject"]) => String(c.getField("CN")?.value ?? c.getField("O")?.value ?? "");
  // 憑證裡的名字是 UTF-8 位元組，轉回文字（中文名字才不會亂碼）
  const utf8 = (s: string) => { try { return forge.util.decodeUtf8(s); } catch { return s; } };
  const info: CertInfo = {
    name: utf8(cn(cert.subject)), issuer: utf8(cn(cert.issuer)),
    notBefore: cert.validity.notBefore, notAfter: cert.validity.notAfter,
    selfSigned: cert.subject.hash === cert.issuer.hash,
  };
  return { key, cert, chain: certs.filter(c => c !== cert), info };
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

export function signPdf(pdf: Uint8Array, opt: SignOptions): SignResult {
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
      const img = doc.addImage(new mupdf.Image(opt.appearance.png));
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

  // ---- 4. 對 /Contents 以外的位元組簽章（分離式 PKCS#7，SHA-256）----
  const signed = new Uint8Array(range[1] + range[3]);
  signed.set(saved.subarray(0, cStart), 0);
  signed.set(saved.subarray(cEnd), cStart);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(toBinary(signed));
  p7.addCertificate(cert);
  for (const c of chain) p7.addCertificate(c);
  p7.addSigner({
    key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: (opt.date ?? new Date()) as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  if (der.length > CONTENTS_BYTES) throw new SignError("too-big", "憑證鏈太長，簽章放不下");
  const hex = forge.util.bytesToHex(der).toUpperCase().padEnd(CONTENTS_BYTES * 2, "0");
  for (let i = 0; i < hex.length; i++) saved[cStart + 1 + i] = hex.charCodeAt(i);
  return { bytes: saved, cert: info };
}

/** 檢查簽章（測試與介面「簽好了」用）：ByteRange 涵蓋整份檔案、內容雜湊與簽章都正確 */
export function verifySignature(pdf: Uint8Array): { ok: boolean; coversWholeFile: boolean; signer: string } {
  const text = latin1(pdf);
  const m = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text);
  if (!m) return { ok: false, coversWholeFile: false, signer: "" };
  const [a, b, c, d] = m.slice(1).map(Number);
  const contents = text.slice(b + 1, c - 1).replace(/0+$/, "");
  const data = new Uint8Array(b + d);
  data.set(pdf.subarray(a, a + b), 0);
  data.set(pdf.subarray(c, c + d), b);
  const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.hexToBytes(contents.length % 2 ? contents + "0" : contents))) as forge.pkcs7.PkcsSignedData & {
    rawCapture: { authenticatedAttributes: forge.asn1.Asn1[]; signature: string; digestAlgorithm: string };
  };
  const cert = p7.certificates[0];
  const attrs = p7.rawCapture.authenticatedAttributes;
  // messageDigest 屬性要等於內容的 SHA-256
  const md = forge.md.sha256.create(); md.update(toBinary(data));
  let digestOk = false;
  for (const attr of attrs) {
    const oid = forge.asn1.derToOid((attr.value as forge.asn1.Asn1[])[0].value as string);
    if (oid === forge.pki.oids.messageDigest) {
      const v = ((attr.value as forge.asn1.Asn1[])[1].value as forge.asn1.Asn1[])[0].value as string;
      digestOk = v === md.digest().bytes();
    }
  }
  // 簽章是對「authenticatedAttributes 以 SET 編碼」的 SHA-256
  const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrs);
  const amd = forge.md.sha256.create(); amd.update(forge.asn1.toDer(set).getBytes());
  let sigOk = false;
  try { sigOk = (cert.publicKey as forge.pki.rsa.PublicKey).verify(amd.digest().bytes(), p7.rawCapture.signature); } catch { sigOk = false; }
  const signer = forge.util.decodeUtf8(String(cert.subject.getField("CN")?.value ?? ""));
  return { ok: digestOk && sigOk, coversWholeFile: a === 0 && c + d === pdf.length, signer };
}
