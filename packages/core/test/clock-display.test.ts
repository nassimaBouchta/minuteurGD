// SPEC.md "Visual design" › Clock display: time left is rounded up to the whole
// second, so the clock shows 0:01 until the last second is over and 0:00
// appears exactly when time runs out. Western digits only.
import { describe, expect, it } from "vitest";
import { formatClock } from "../src/index.ts";

describe("formatClock", () => {
  it.each<[number, string]>([
    [0, "0:00"],
    [1, "0:01"],
    [999, "0:01"],
    [1_000, "0:01"],
    [1_001, "0:02"],
    [59_001, "1:00"],
    [60_000, "1:00"],
    [60_001, "1:01"],
    [8 * 60_000, "8:00"],
    [28 * 60_000, "28:00"],
  ])("formatClock(%i) is %s", (ms, shown) => {
    expect(formatClock(ms)).toBe(shown);
  });

  it("uses Western digits 0–9 only", () => {
    for (const ms of [0, 7_250, 59_999, 465_123, 28 * 60_000]) {
      expect(formatClock(ms)).toMatch(/^[0-9]+:[0-5][0-9]$/);
    }
  });
});
