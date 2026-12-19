// Guards in the spirit of core's purity test (SPEC.md "Languages" and
// "Visual design"). If one fails, fix the code; never weaken the guard.
import { describe, expect, it } from "vitest";
import { readWebFile, webSources } from "./source.ts";

const code = webSources("src", [".ts", ".tsx", ".css"]);
const components = code.filter(([path]) => path.endsWith(".tsx"));

const stripComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** Physical left/right utilities and properties; Arabic needs the logical ones (ms-*, ps-*, start-*, text-start, ...). */
const PHYSICAL: [RegExp, string][] = [
  [
    /(?<![\w-])-?(?:m[lr]|p[lr]|scroll-[mp][lr]|left|right|inset-[lr])-[\w[]/,
    "a left/right margin, padding or position utility",
  ],
  [/(?<![\w-])(?:text|float|clear)-(?:left|right)(?![\w-])/, "a left/right alignment or float utility"],
  [/(?<![\w-])(?:border|rounded)-(?:[lr]|tl|tr|bl|br)(?![\w])/, "a left/right border or corner utility"],
  [/(?<![\w-])(?:space|divide)-x(?![\w])/, "space-x or divide-x"],
  [/\b(?:margin|padding|border|inset)-(?:left|right)\b/, "a left/right CSS property"],
  [/\b(?:margin|padding|border)(?:Left|Right)\b/, "a left/right inline style"],
  [/(?<![\w-])(?:left|right)\s*:/, "a left/right position"],
  [/text-align\s*:\s*(?:left|right)|textAlign\s*:\s*["'](?:left|right)/, "left/right text alignment"],
];

describe("right-to-left layout", () => {
  for (const [path, text] of code) {
    it(`${path} uses logical CSS only`, () => {
      const clean = stripComments(text);
      for (const [pattern, label] of PHYSICAL) expect(clean, `${path} uses ${label}`).not.toMatch(pattern);
    });
  }
});

/**
 * Text written straight into JSX, or into a text attribute, instead of coming
 * from the translation files. A heuristic: a run of text between a tag's `>`
 * and the next `<` that contains a letter and no code punctuation.
 */
function hardCodedText(text: string): string[] {
  const clean = stripComments(text).replace(/=>|>=|<=/g, "  ");
  const found: string[] = [];
  for (const m of clean.matchAll(/>([^<>{}]*)</g)) {
    const run = m[1] ?? "";
    if (/\p{L}/u.test(run) && !/[;=()[\]&|?]|\b(?:return|const|extends|keyof|typeof)\b/.test(run)) found.push(run.trim());
  }
  for (const m of clean.matchAll(/\b(?:aria-label|title|placeholder|alt)=["']([^"']*)["']/g)) {
    if (/\p{L}/u.test(m[1] ?? "")) found.push(m[0]);
  }
  return found;
}

describe("UI text comes from the translation files", () => {
  it("the heuristic finds hard-coded text", () => {
    expect(hardCodedText(`<button className="x">Accept</button>`)).toEqual(["Accept"]);
    expect(hardCodedText(`<input placeholder="Name" />`)).toEqual([`placeholder="Name"`]);
    expect(hardCodedText(`<p>{t.live.next} · {name}</p>`)).toEqual([]);
  });

  for (const [path, text] of components) {
    it(`${path} writes no UI text`, () => {
      expect(hardCodedText(text)).toEqual([]);
    });
  }
});

describe("Western digits", () => {
  for (const [path, text] of code) {
    it(`${path} never formats numbers with the locale`, () => {
      const clean = stripComments(text);
      expect(clean).not.toMatch(/\bIntl\.|\.toLocale(?:String|DateString|TimeString)\s*\(/);
      expect(clean).not.toMatch(/[\u0660-\u0669\u06f0-\u06f9]/);
    });
  }
});

describe("offline", () => {
  for (const [path, text] of [...code, ["index.html", readWebFile("index.html")] as [string, string]]) {
    it(`${path} loads nothing from another site`, () => {
      expect(stripComments(text)).not.toMatch(/(?:src|href|url)\s*[=(]\s*["']?(?:https?:)?\/\//);
      expect(stripComments(text)).not.toMatch(/\bfonts\.googleapis\.com|\bcdn\./);
    });
  }
});
