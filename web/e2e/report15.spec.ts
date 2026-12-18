// 12/17 Muse 第六輪報告：合併工具用鍵盤把檔案「往後移」到最後一個，焦點框不能跟著按鈕一起變淡
import { test, expect } from "./test";
import path from "node:path";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const pdf = (f: string) => path.join(ROOT, "tests/fixtures", f);

test("合併：鍵盤往後移到最後，焦點留在按鈕上、焦點框清楚（停用只淡化圖示）", async ({ page }) => {
  await page.goto("/zh-tw/merge-pdf/");
  await page.setInputFiles("#file", [pdf("multipage.pdf"), pdf("basic.pdf")]);
  const first = page.locator(".file-card").first();
  const later = first.locator(".pg-later");
  await later.focus();
  await page.keyboard.press("Enter");
  // 移到最後一個：按鈕標成停用、焦點還在它上面
  const moved = page.locator(".file-card").last().locator(".pg-later");
  await expect(moved).toHaveAttribute("aria-disabled", "true");
  await expect(moved).toBeFocused();
  const look = await moved.evaluate(el => {
    const cs = getComputedStyle(el);
    return { opacity: cs.opacity, outline: cs.outlineStyle, width: cs.outlineWidth, icon: getComputedStyle(el.firstElementChild!).opacity };
  });
  expect(look.opacity).toBe("1");
  expect(look.outline).toBe("solid");
  expect(look.width).toBe("2px");
  expect(Number(look.icon)).toBeLessThan(0.5);
});
