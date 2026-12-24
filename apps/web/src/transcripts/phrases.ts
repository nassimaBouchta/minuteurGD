// Made-up phrases (SPEC.md "Made-up phrases"): Whisper sometimes writes text
// nobody said, mostly stock subtitle phrases over silence or a sentence
// repeated in a loop. The laptop drops them before any text is shown or kept.
import type { Language } from "@debate-timer/core";

/**
 * Known phrases per language: data, not code. It grows with what real
 * recordings show. A segment whose whole text is one of them is dropped.
 */
export const MADE_UP_PHRASES: Record<Language, readonly string[]> = {
  ar: [
    "اشتركوا في القناة",
    "اشتركوا في القناة ليصلكم كل جديد",
    "ترجمة نانسي قنقر",
    "شكرا للمشاهدة",
    "شكرا على المشاهدة",
    "شكرا لكم على المشاهدة",
    "لا تنسوا الاشتراك في القناة",
    "موسيقى",
  ],
  fr: [
    "Sous-titrage ST' 501",
    "Sous-titrage Société Radio-Canada",
    "Sous-titres réalisés par la communauté d'Amara.org",
    "Sous-titres réalisés para la communauté d'Amara.org",
    "Merci d'avoir regardé cette vidéo",
    "Merci d'avoir regardé",
    "Abonnez-vous",
    "N'oubliez pas de vous abonner",
    "Musique",
  ],
  en: [
    "Thanks for watching",
    "Thank you for watching",
    "Thanks for watching!",
    "Subtitles by the Amara.org community",
    "Please subscribe",
    "Please like and subscribe",
    "Don't forget to subscribe",
    "Music",
  ],
};

/**
 * Text as compared (SPEC.md "Made-up phrases", and the highlight check):
 * case, punctuation and spacing ignored, and in Arabic the short vowels and
 * the tatweel too.
 */
export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const KNOWN: Record<Language, ReadonlySet<string>> = {
  ar: new Set(MADE_UP_PHRASES.ar.map(normalize)),
  fr: new Set(MADE_UP_PHRASES.fr.map(normalize)),
  en: new Set(MADE_UP_PHRASES.en.map(normalize)),
};

/** A segment as Whisper returns it: its text and, when given, its words with their times in seconds. */
export interface Segment {
  text: string;
  start: number;
  end: number;
  words: readonly { word: string; start: number; end: number }[];
}

/**
 * The segments with the made-up ones dropped: a segment whose whole text is a
 * known phrase of the round's language (or of any language: Whisper
 * sometimes answers in the wrong one), an empty one, and the repeats of a
 * segment said three or more times in a row, which is kept once.
 */
export function filterMadeUp(segments: readonly Segment[], language: Language): Segment[] {
  const known = (text: string) => KNOWN[language].has(text) || KNOWN.ar.has(text) || KNOWN.fr.has(text) || KNOWN.en.has(text);
  const kept = segments.filter((segment) => {
    const text = normalize(segment.text);
    return text !== "" && !known(text);
  });
  const out: Segment[] = [];
  for (let i = 0; i < kept.length; ) {
    const text = normalize(kept[i]?.text ?? "");
    let j = i + 1;
    while (j < kept.length && normalize(kept[j]?.text ?? "") === text) j++;
    // Twice in a row may be the speaker repeating themselves; three times is a loop.
    const run = kept.slice(i, j);
    out.push(...(run.length >= 3 ? run.slice(0, 1) : run));
    i = j;
  }
  return out;
}
