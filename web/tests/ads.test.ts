import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error 純 JS 模組
import { LOCALES, CONTENT } from "../scripts/i18n/content.mjs";
// @ts-expect-error 純 JS 模組
import { ADS } from "../scripts/i18n/ads.mjs";
// @ts-expect-error 純 JS 模組
import { ADSENSE_CLIENT, ADSENSE_SLOT } from "../scripts/ads.config.mjs";

type Loc = { code: string };

describe("廣告設定（scripts/ads.config.mjs）", () => {
  it("每種語言的隱私權政策都有一段可以替換的「沒有廣告」說明", () => {
    for (const loc of LOCALES as Loc[]) {
      const body: string = CONTENT[loc.code].privacyBody;
      expect(body.match(/<!--noads-->/g), loc.code).toHaveLength(1);
      expect(body.match(/<!--\/noads-->/g), loc.code).toHaveLength(1);
    }
  });

  it("每種語言都有廣告標示和廣告說明（含關閉個人化廣告的連結）", () => {
    for (const loc of LOCALES as Loc[]) {
      expect(ADS[loc.code]?.label, loc.code).toBeTruthy();
      expect(ADS[loc.code].privacy, loc.code).toContain("Google AdSense");
      expect(ADS[loc.code].privacy, loc.code).toContain("https://adssettings.google.com");
      expect(ADS[loc.code].privacy, loc.code).toContain("https://policies.google.com/technologies/partner-sites");
    }
  });

  it("正式設定的發布商 ID 格式正確（還沒設定時是空的）", () => {
    if (ADSENSE_CLIENT) expect(ADSENSE_CLIENT).toMatch(/^ca-pub-\d{16}$/);
    if (ADSENSE_SLOT) expect(ADSENSE_CLIENT).not.toBe("");
  });

  it("格式不對的發布商 ID 會讓產生頁面直接失敗，不會悄悄上線", () => {
    const run = () => execFileSync(process.execPath, [path.join("scripts", "gen-pages.mjs")], {
      env: { ...process.env, ADSENSE_CLIENT: "pub-123" }, stdio: "pipe",
    });
    expect(run).toThrow(/ADSENSE_CLIENT/);
    expect(fs.existsSync(path.join("public", "ads.txt"))).toBe(!!ADSENSE_CLIENT);
  });
});
