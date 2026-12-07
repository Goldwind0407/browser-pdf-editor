import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as mupdf from "mupdf";
import forge from "node-forge";
import { signPdf, verifySignature, readP12, SignError } from "../src/core/digisign";

const FIX = path.join(__dirname, "fixtures");
const load = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));

/** 測試用的自簽憑證（.p12，密碼 test1234），憑證名稱用中文測試編碼 */
let P12: Uint8Array;
beforeAll(() => {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
  const attrs = [{ name: "commonName", value: forge.util.encodeUtf8("王小明") }, { name: "organizationName", value: "Test Co" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "test1234", { algorithm: "3des" });
  const der = forge.asn1.toDer(asn1).getBytes();
  P12 = Uint8Array.from(der, c => c.charCodeAt(0));
}, 60_000);

describe("數位憑證簽章", () => {
  it("讀憑證：名字、自簽", () => {
    const { info } = readP12(P12, "test1234");
    expect(info.name).toBe("王小明");
    expect(info.selfSigned).toBe(true);
  });

  it("密碼錯誤、不是憑證檔：明確的錯誤", () => {
    expect(() => readP12(P12, "wrong")).toThrow(SignError);
    try { readP12(P12, "wrong"); } catch (e) { expect((e as SignError).code).toBe("bad-password"); }
    try { readP12(new Uint8Array([1, 2, 3, 4]), "x"); } catch (e) { expect((e as SignError).code).toBe("bad-certificate"); }
  });

  it("不顯示的簽章：簽章涵蓋整份檔案、雜湊與 RSA 簽章正確，文件內容不變", () => {
    const src = load("basic.pdf");
    const r = signPdf(src, { p12: P12, password: "test1234", reason: "核准", location: "台北" });
    const v = verifySignature(r.bytes);
    expect(v).toEqual({ ok: true, coversWholeFile: true, signer: "王小明" });
    const doc = mupdf.Document.openDocument(r.bytes, "application/pdf") as mupdf.PDFDocument;
    expect(doc.countPages()).toBe(1);
    expect(doc.loadPage(0).toStructuredText().asText()).toContain("報價單");
    const sigField = doc.getTrailer().get("Root").get("AcroForm").get("Fields").get(0).resolve();
    expect(sigField.get("FT").asName()).toBe("Sig");
    expect(sigField.get("V").resolve().get("SubFilter").asName()).toBe("adbe.pkcs7.detached");
  });

  it("簽完後改任何一個位元組，驗證就失敗", () => {
    const r = signPdf(load("basic.pdf"), { p12: P12, password: "test1234" });
    const bad = r.bytes.slice();
    bad[200] ^= 1;
    expect(verifySignature(bad).ok).toBe(false);
  });

  it("顯示在頁面上的簽章：外觀圖放在指定位置", () => {
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, 200, 60], false);
    pix.clear(0);
    const r = signPdf(load("basic.pdf"), { p12: P12, password: "test1234", appearance: { page: 0, rect: [350, 700, 550, 760], png: pix.asPNG() } });
    expect(verifySignature(r.bytes).ok).toBe(true);
    const page = mupdf.Document.openDocument(r.bytes, "application/pdf").loadPage(0);
    const out = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true);
    const o = (730 * out.getWidth() + 450) * 3;
    expect(out.getPixels()[o]).toBeLessThan(50); // 黑色外觀圖在 (450, 730)
  });

  it("已經簽過的 PDF 不能再簽（整份重寫會讓原本的簽章失效）", () => {
    const once = signPdf(load("basic.pdf"), { p12: P12, password: "test1234" });
    try { signPdf(once.bytes, { p12: P12, password: "test1234" }); expect.unreachable(); }
    catch (e) { expect((e as SignError).code).toBe("already-signed"); }
  });
});
