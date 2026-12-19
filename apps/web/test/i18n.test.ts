import { describe, expect, it } from "vitest";
import { browserLanguage, dirOf, fillText, LANGUAGES, MESSAGES } from "../src/i18n/index.tsx";

/** Every string in a messages object, by its dotted key. */
function leaves(value: unknown, prefix = ""): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      for (const [k, v] of leaves(child, prefix === "" ? key : `${prefix}.${key}`)) out.set(k, v);
    }
  } else {
    out.set(prefix, value);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const english = leaves(MESSAGES.en);

describe("translation files", () => {
  for (const language of LANGUAGES) {
    const messages = leaves(MESSAGES[language]);

    it(`${language} has exactly the English keys`, () => {
      expect([...messages.keys()].sort()).toEqual([...english.keys()].sort());
    });

    it(`${language} has a non-empty string for every key`, () => {
      for (const [key, value] of messages) {
        expect(typeof value, key).toBe("string");
        expect((value as string).trim(), key).not.toBe("");
      }
    });

    it(`${language} uses the same placeholders as English`, () => {
      for (const [key, value] of messages) {
        expect(placeholders(value as string), key).toEqual(placeholders(english.get(key) as string));
      }
    });

    it(`${language} writes numbers with Western digits only`, () => {
      for (const [key, value] of messages) {
        expect(value as string, key).not.toMatch(/[\u0660-\u0669\u06f0-\u06f9]/);
      }
    });
  }

  it("uses the agreed Arabic terms", () => {
    expect(MESSAGES.ar.side).toEqual({ prop: "الحكومة", opp: "المعارضة" });
    expect(MESSAGES.ar.live.requestPoi).toBe("طلب مداخلة");
    expect(MESSAGES.ar.band.noPois).toContain("مداخلات");
  });

  it("keeps Proposition in English and French", () => {
    expect(MESSAGES.en.side.prop).toBe("Proposition");
    expect(MESSAGES.fr.side.prop).toBe("Proposition");
  });
});

describe("browserLanguage", () => {
  it("picks the first supported language the browser prefers", () => {
    expect(browserLanguage(["ar-MA", "fr-FR", "en"])).toBe("ar");
    expect(browserLanguage(["de-DE", "fr-CA"])).toBe("fr");
    expect(browserLanguage(["EN-gb"])).toBe("en");
  });

  it("falls back to English", () => {
    expect(browserLanguage(["de-DE", "es"])).toBe("en");
    expect(browserLanguage([])).toBe("en");
  });
});

describe("direction", () => {
  it("is right-to-left for Arabic only", () => {
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("fr")).toBe("ltr");
    expect(dirOf("en")).toBe("ltr");
  });
});

describe("fillText", () => {
  it("fills every placeholder", () => {
    expect(fillText("Must be more than {time}, {time}", { time: "5:00" })).toBe("Must be more than 5:00, 5:00");
  });
});
