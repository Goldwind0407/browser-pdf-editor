#!/bin/sh
# 數位簽章的測試憑證（只供測試，金鑰沒有任何用途）：在 web/ 底下執行 sh tests/make_certs.sh
# 產生 tests/fixtures/certs/*.p12（密碼都是 test1234，nopass.p12 沒有密碼）
set -e
# Git Bash（Windows）會把 /CN=… 當成路徑改寫，關掉
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/fixtures/certs"
S=/CN=Test\ Signer/O=SameFontPDF\ Test
day() { date -u -d "$1" +%Y%m%d%H%M%SZ 2>/dev/null || date -u -v"$1" +%Y%m%d%H%M%SZ; }
# 根 CA → 中繼 CA → 簽署人（憑證鏈）
openssl req -x509 -newkey rsa:2048 -nodes -keyout root.key -out root.crt -days 3650 -subj "/CN=Test Root CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout mid.key -out mid.csr -subj "/CN=Test Intermediate CA" 2>/dev/null
printf "basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n" > ca.ext
openssl x509 -req -in mid.csr -CA root.crt -CAkey root.key -CAcreateserial -out mid.crt -days 3650 -extfile ca.ext 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout leaf.key -out leaf.csr -subj "$S" 2>/dev/null
printf "keyUsage=critical,digitalSignature,nonRepudiation\n" > leaf.ext
openssl x509 -req -in leaf.csr -CA mid.crt -CAkey mid.key -CAcreateserial -out leaf.crt -days 3650 -extfile leaf.ext 2>/dev/null
# 1. OpenSSL 3 預設（AES-256-CBC＋PBKDF2、SHA-256 MAC；Windows 新版匯出也是這種），含整條憑證鏈（簽署人不是第一張）
cat root.crt mid.crt > chain.crt
openssl pkcs12 -export -inkey leaf.key -in leaf.crt -certfile chain.crt -out aes.p12 -passout pass:test1234
# 2. 舊格式（3DES／RC2、SHA-1 MAC；舊版 Windows、Java keytool）
openssl pkcs12 -export -legacy -inkey leaf.key -in leaf.crt -out legacy.p12 -passout pass:test1234
# 3. 沒有密碼
openssl pkcs12 -export -inkey leaf.key -in leaf.crt -out nopass.p12 -passout pass:
# 4. ECC 金鑰（P-256）
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout ec.key -out ec.crt -days 3650 -subj "$S" 2>/dev/null
openssl pkcs12 -export -inkey ec.key -in ec.crt -out ec.p12 -passout pass:test1234
# 5. 只能用來加密、不能簽章的憑證（keyUsage 沒有 digitalSignature）
openssl req -x509 -newkey rsa:2048 -nodes -keyout enc.key -out enc.crt -days 3650 -subj "$S" -addext "keyUsage=critical,keyEncipherment" 2>/dev/null
openssl pkcs12 -export -inkey enc.key -in enc.crt -out encrypt-only.p12 -passout pass:test1234
# 6. 只有憑證、沒有私鑰
openssl pkcs12 -export -nokeys -in leaf.crt -out nokey.p12 -passout pass:test1234
# 7. 已過期
openssl req -x509 -newkey rsa:2048 -nodes -keyout exp.key -out exp.crt -subj "$S" -not_before 20200101000000Z -not_after 20210101000000Z 2>/dev/null
openssl pkcs12 -export -inkey exp.key -in exp.crt -out expired.p12 -passout pass:test1234
rm -f *.key *.csr *.srl *.ext chain.crt mid.crt leaf.crt ec.crt enc.crt exp.crt
echo ok
