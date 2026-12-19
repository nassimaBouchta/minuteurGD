// Numbers on screen and in form fields. Western digits 0-9 in every language
// (SPEC.md "Clock display"): nothing here uses Intl or toLocaleString, whose
// Arabic output can use Arabic-Indic digits.
import { formatClock } from "@debate-timer/core";

export { formatClock };

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

/** Turns Arabic-Indic digits typed on an Arabic keyboard into Western ones. */
export function westernDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => {
    const code = d.charCodeAt(0);
    const zero = code >= EXTENDED_ARABIC_INDIC_ZERO ? EXTENDED_ARABIC_INDIC_ZERO : ARABIC_INDIC_ZERO;
    return String(code - zero);
  });
}

/** "8:00" or "8" (whole minutes) to milliseconds; null if it is not a time. */
export function parseDuration(text: string): number | null {
  const match = /^(\d{1,3})(?::([0-5]\d))?$/.exec(westernDigits(text.trim()));
  if (match === null) return null;
  return (Number(match[1]) * 60 + Number(match[2] ?? 0)) * 1000;
}

/** Whole seconds ("15") to milliseconds; null if it is not a whole number. */
export function parseSeconds(text: string): number | null {
  const trimmed = westernDigits(text.trim());
  return /^\d{1,4}$/.test(trimmed) ? Number(trimmed) * 1000 : null;
}

/** Milliseconds as whole seconds, for a form field. */
export function formatSeconds(ms: number): string {
  return String(Math.round(ms / 1000));
}

/** The local time of day as HH:MM:SS, for the event log. */
export function formatTimeOfDay(at: number): string {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}
