import { describe, expect, it } from "vitest";

// packages/core must run unchanged on the admin device, the relay and phones:
// no I/O, no timers, no real clock, no randomness, no framework imports.
// Time always arrives as a `now` parameter or as `event.at`.
// If this test fails, pass the value in instead of reaching for the global.

const sources = import.meta.glob<string>("../src/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const FORBIDDEN: [RegExp, string][] = [
  [/\bDate\.now\s*\(/, "Date.now()"],
  [/\bnew\s+Date\s*\(/, "new Date()"],
  [/\bperformance\.now\s*\(/, "performance.now()"],
  [/\bMath\.random\s*\(/, "Math.random()"],
  [/\b(setTimeout|setInterval|requestAnimationFrame|queueMicrotask)\s*\(/, "timers"],
  [/\b(fetch|WebSocket|localStorage|sessionStorage|indexedDB|crypto)\b/, "I/O or platform APIs"],
  [/\bconsole\./, "console"],
];

// Relative imports and zod (shared message schemas) only.
const IMPORT_SPECIFIER = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const isAllowedImport = (spec: string) => spec.startsWith(".") || spec === "zod";

const stripComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("core purity", () => {
  it("finds the core sources", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(0);
  });

  for (const [file, raw] of Object.entries(sources)) {
    it(`${file} uses no clock, timers, I/O or outside imports`, () => {
      const code = stripComments(raw);
      for (const [pattern, label] of FORBIDDEN) {
        expect(code, `${file} uses ${label}`).not.toMatch(pattern);
      }
      const imports = [...code.matchAll(IMPORT_SPECIFIER)].map((m) => m[1] ?? "");
      expect(imports.filter((s) => !isAllowedImport(s)), `${file} imports`).toEqual([]);
    });
  }
});
