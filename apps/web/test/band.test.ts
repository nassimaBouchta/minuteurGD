import { describe, expect, it } from "vitest";
import type { Phase } from "@debate-timer/core";
import { BAND_CLASSES, bandOf } from "../src/live/band.ts";

const info = (phase: Phase, flags: { safe?: boolean; paused?: boolean } = {}) => ({
  phase,
  safe: flags.safe ?? false,
  paused: flags.paused ?? false,
});

describe("bandOf", () => {
  it("shows one band per phase, with opening and closing protected time as one", () => {
    expect(bandOf(info("waiting"))).toBe("waiting");
    expect(bandOf(info("openingProtected"))).toBe("protected");
    expect(bandOf(info("closingProtected"))).toBe("protected");
    expect(bandOf(info("open"))).toBe("open");
    expect(bandOf(info("open", { safe: true }))).toBe("safe");
    expect(bandOf(info("question"))).toBe("question");
    expect(bandOf(info("noPois"))).toBe("noPois");
    expect(bandOf(info("finished"))).toBe("finished");
  });

  it("shows Paused over whatever the speech was doing", () => {
    for (const phase of ["openingProtected", "open", "closingProtected", "question", "noPois"] as const) {
      expect(bandOf(info(phase, { paused: true }))).toBe("paused");
    }
    expect(bandOf(info("open", { safe: true, paused: true }))).toBe("paused");
  });
});

// SPEC.md "Phase colours".
describe("band colours", () => {
  const classes = (kind: keyof typeof BAND_CLASSES) => BAND_CLASSES[kind].split(" ");

  it("protected, no POIs and finished: ink with on-ink text", () => {
    for (const kind of ["protected", "noPois", "finished"] as const) {
      expect(classes(kind)).toEqual(expect.arrayContaining(["bg-ink", "text-on-ink"]));
    }
  });

  it("open: white with an ink border", () => {
    expect(classes("open")).toEqual(expect.arrayContaining(["bg-bg", "text-ink", "border-ink"]));
    expect(classes("open")).not.toContain("border-dashed");
  });

  it("safe: accent-soft; question: accent; both with ink text", () => {
    expect(classes("safe")).toEqual(expect.arrayContaining(["bg-accent-soft", "text-ink"]));
    expect(classes("question")).toEqual(expect.arrayContaining(["bg-accent", "text-ink"]));
  });

  it("waiting: white, no visible border, ink at 60%", () => {
    expect(classes("waiting")).toEqual(expect.arrayContaining(["bg-bg", "text-ink/60", "border-bg"]));
  });

  it("paused: white with a dashed ink border", () => {
    expect(classes("paused")).toEqual(expect.arrayContaining(["bg-bg", "text-ink", "border-ink", "border-dashed"]));
  });
});
