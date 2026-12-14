import { it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * MuPDF.js 的版本鎖死在 1.28.6（package.json 不用 ^）：下面這些修正與繞道依賴這一版的內部行為，
 * 換版本時可能默默失效或變成多做。升級時：
 * 1. 改這裡的版本，跑完整單元測試與 4 種瀏覽器的 e2e；
 * 2. 逐項確認（各自都有測試）：
 *    - mupdf-patch.ts：Null 鏈式讀取、文件 destroy 時釋放頁面、loadImage 多 keep 一次、openDocument 多複製一份
 *      （tests/mupdf-patch.test.ts、tests/loadimage.test.ts）
 *    - 對圖片串流 resolve() 後用 garbage≥3 存檔會丟掉圖的資料（process.ts 壓縮；tests/process.test.ts「掃描檔不能變白」）
 *    - addFont 的字會把「行」記成 U+FA08（fixFontToUnicode；頁碼、表單的測試）
 *    - 表單：setChoiceValue／update 的外觀、V 寫成陣列時不產生外觀（forms.ts；e2e/report8.spec.ts）
 */
const PINNED = "1.28.6";

it(`MuPDF.js 是鎖定的 ${PINNED}（升級前先看這個檔案的說明）`, () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../node_modules/mupdf/package.json"), "utf8"));
  expect(pkg.version).toBe(PINNED);
  const own = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
  expect(own.dependencies.mupdf).toBe(PINNED);
});
