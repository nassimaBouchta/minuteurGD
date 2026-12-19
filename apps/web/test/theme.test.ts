import { describe, expect, it } from "vitest";
import { readWebFile } from "./source.ts";

const css = readWebFile("src/styles.css");

// SPEC.md "Visual design": the palette, defined once as theme tokens.
const SPEC_PALETTE = {
  bg: "#ffffff",
  ink: "#2c1200",
  accent: "#e4a77c",
  "accent-soft": "#f2d3be",
  "on-ink": "#ffffff",
  accept: "#0b3317",
  decline: "#7e2126",
};

describe("theme", () => {
  it("defines exactly the spec's palette", () => {
    const tokens = Object.fromEntries(
      [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]?.toLowerCase()]),
    );
    expect(tokens).toEqual(SPEC_PALETTE);
  });

  it("removes Tailwind's default colours, so no other colour can be used", () => {
    expect(css).toMatch(/--color-\*:\s*initial;/);
  });

  it("loads no fonts or styles from the network", () => {
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).not.toMatch(/@import\s+url\(/);
  });
});
