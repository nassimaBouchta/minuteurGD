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

/** The index just past the string literal that starts at `i`. */
function skipString(s: string, i: number): number {
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === "\\") j++;
    else if (s[j] === s[i]) return j + 1;
  }
  return s.length;
}

/** The index of the next `stop` outside strings and braces opened after `i`. */
function indexOutside(s: string, i: number, stop: ">" | "}"): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || c === "`") {
      j = skipString(s, j) - 1;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") depth--;
    if (depth === 0 && c === stop) return j;
  }
  return s.length;
}

/** A JSX tag's start: `<Name`, `</Name`, `<>` or `</>`, not a generic (`Record<`) or a comparison (`a < b`). */
const TAG = /(?<![\w$.)\]])<(\/?)(?:[A-Za-z][\w.]*(?=[\s/>])|(?=>))/g;

/**
 * Text written straight into JSX, or into a text attribute, instead of coming
 * from the translation files. A heuristic: it follows the nesting of JSX tags
 * and reads each element's text children, skipping {expressions}; any run
 * with a letter is UI text, whatever punctuation it holds.
 */
function hardCodedText(text: string): string[] {
  const s = stripComments(text).replace(/=>|>=|<=/g, "  ");
  const runs: string[] = [];
  let depth = 0;
  for (const m of s.matchAll(TAG)) {
    const end = indexOutside(s, m.index + m[0].length, ">");
    depth += m[1] === "/" ? -1 : s[end - 1] === "/" ? 0 : 1;
    if (depth <= 0) continue; // after the outermost element: code
    for (let i = end + 1; i < s.length; ) {
      const run = /^[^<{}]*/.exec(s.slice(i))?.[0] ?? "";
      const next = s[i + run.length];
      if (next === "}") break; // the tag sat inside an {expression}: what follows is code
      runs.push(run);
      if (next !== "{") break;
      i = indexOutside(s, i + run.length, "}") + 1;
    }
  }
  const found = runs.filter((run) => /\p{L}/u.test(run)).map((run) => run.trim());
  for (const m of s.matchAll(/\b(?:aria-label|aria-description|title|placeholder|alt|label|note)=["']([^"']*)["']/g)) {
    if (/\p{L}/u.test(m[1] ?? "")) found.push(m[0]);
  }
  return found;
}

describe("UI text comes from the translation files", () => {
  it("the heuristic finds hard-coded text", () => {
    expect(hardCodedText(`<button className="x">Accept</button>`)).toEqual(["Accept"]);
    expect(hardCodedText(`<input placeholder="Name" />`)).toEqual([`placeholder="Name"`]);
    expect(hardCodedText(`<Field label="Team name" note={t.setup.durationHint} />`)).toEqual([`label="Team name"`]);
    expect(hardCodedText(`<span>End this speech?</span>`)).toEqual(["End this speech?"]);
    expect(hardCodedText(`<th>Time (s)</th>`)).toEqual(["Time (s)"]);
    expect(hardCodedText(`<p>{count} speeches left; {name} & co.</p>`)).toEqual(["speeches left;", "& co."]);
    expect(hardCodedText(`<div onClick={() => go(a > b)}>{ok ? <b>Yes!</b> : null}</div>`)).toEqual(["Yes!"]);
    expect(hardCodedText(`<p>علي يتكلم</p>`)).toEqual(["علي يتكلم"]);
  });

  it("the heuristic ignores code around JSX", () => {
    const code = `
      function Row({ items }: { items: Record<string, number> }) {
        if (items.length < 2 && a > b) return null;
        const first = <Name>{items[0]}</Name>;
        return (
          <ul className="flex">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
            {items.length > 3 ? <Reason>{t.more}</Reason> : t.none}
            <>{first}</>
          </ul>
        );
      }
      const two = useState<Panel>(null);`;
    expect(hardCodedText(code)).toEqual([]);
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
