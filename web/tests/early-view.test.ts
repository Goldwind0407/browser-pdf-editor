import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EARLY_MS, whenSlow } from "../src/early-view";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("開得慢才先換畫面；要在瀏覽器算成「亂跳」的 500 毫秒之前", () => {
  expect(EARLY_MS).toBeLessThan(500);
  const show = vi.fn();
  whenSlow(show);
  vi.advanceTimersByTime(EARLY_MS - 1);
  expect(show).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(show).toHaveBeenCalledTimes(1);
});
test("很快就開好（或開不了）：不換畫面，不會閃一下", () => {
  const show = vi.fn();
  whenSlow(show)();
  vi.advanceTimersByTime(5000);
  expect(show).not.toHaveBeenCalled();
});
test("從別頁帶檔案過來：不等，馬上換", () => {
  const show = vi.fn();
  whenSlow(show, true);
  expect(show).toHaveBeenCalledTimes(1);
});
