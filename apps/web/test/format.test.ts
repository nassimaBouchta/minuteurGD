import { describe, expect, it } from "vitest";
import { formatSeconds, formatTimeOfDay, parseDuration, parseSeconds, westernDigits } from "../src/format.ts";

describe("parseDuration", () => {
  it("reads m:ss and whole minutes", () => {
    expect(parseDuration("8:00")).toBe(480_000);
    expect(parseDuration("0:30")).toBe(30_000);
    expect(parseDuration("28:00")).toBe(1_680_000);
    expect(parseDuration(" 4 ")).toBe(240_000);
  });

  it("reads Arabic-Indic digits typed on an Arabic keyboard", () => {
    expect(parseDuration("٨:٠٠")).toBe(480_000);
    expect(parseDuration("۴:۳۰")).toBe(270_000);
  });

  it("rejects anything that is not a time", () => {
    for (const text of ["", "8:60", "8:5", "-1", "1.5", "abc", "8:00:00"]) expect(parseDuration(text), text).toBeNull();
  });
});

describe("parseSeconds", () => {
  it("reads whole seconds", () => {
    expect(parseSeconds("15")).toBe(15_000);
    expect(parseSeconds("0")).toBe(0);
    expect(parseSeconds("١٥")).toBe(15_000);
  });

  it("rejects anything else", () => {
    for (const text of ["", "1.5", "-1", "15s", "1:00"]) expect(parseSeconds(text), text).toBeNull();
  });
});

describe("formatting", () => {
  it("writes seconds and times of day with Western digits", () => {
    expect(formatSeconds(15_000)).toBe("15");
    expect(formatTimeOfDay(new Date(2026, 11, 19, 9, 5, 7).getTime())).toBe("09:05:07");
    expect(westernDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
  });
});
