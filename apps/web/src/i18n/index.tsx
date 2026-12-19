// The round's language (SPEC.md "Languages"): one language for every screen,
// taken from the config, with the page direction set to match.
import type { Language } from "@debate-timer/core";
import { createContext, Fragment, useContext, useEffect } from "react";
import type { ReactNode } from "react";
import { ar } from "./ar.ts";
import { en } from "./en.ts";
import type { Messages } from "./en.ts";
import { fr } from "./fr.ts";

export type { Messages, SlotId } from "./en.ts";

export const MESSAGES: Record<Language, Messages> = { en, fr, ar };

export const LANGUAGES: readonly Language[] = ["fr", "en", "ar"];

export function dirOf(language: Language): "ltr" | "rtl" {
  return language === "ar" ? "rtl" : "ltr";
}

/** The first of the browser's languages that the app supports, else English. */
export function browserLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "fr" || base === "en" || base === "ar") return base;
  }
  return "en";
}

const LanguageContext = createContext<Language>("en");

/** Shows `children` in `language` and sets the page's lang, dir and title to match. */
export function LanguageScope({ language, children }: { language: Language; children: ReactNode }) {
  useEffect(() => {
    const html = document.documentElement;
    html.lang = language;
    html.dir = dirOf(language);
    document.title = MESSAGES[language].appTitle;
  }, [language]);
  return <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): Language {
  return useContext(LanguageContext);
}

/** The UI text in the current language. */
export function useT(): Messages {
  return MESSAGES[useContext(LanguageContext)];
}

const PLACEHOLDER = /\{(\w+)\}/;

/** Fills `{key}` placeholders with React nodes, such as a <Name>. */
export function fill(template: string, values: Readonly<Record<string, ReactNode>>): ReactNode {
  const parts = template.split(PLACEHOLDER);
  return parts.map((part, i) => (i % 2 === 0 ? part : <Fragment key={i}>{values[part]}</Fragment>));
}

/** Fills `{key}` placeholders with plain text. */
export function fillText(template: string, values: Readonly<Record<string, string>>): string {
  return template.split(PLACEHOLDER).map((part, i) => (i % 2 === 0 ? part : (values[part] ?? ""))).join("");
}
