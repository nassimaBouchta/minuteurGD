// The club's access code (SPEC.md "Club access code"): entered once per
// laptop, in a masked field, and kept in the laptop's own storage, outside any
// round. It never enters the event log or an export. Part of the main bundle:
// the setup form needs it to enable Record and transcribe.
import { useSyncExternalStore } from "react";

const KEY = "debate-timer.club-access-code";
const CHANGED = "debate-timer:access-code";

export function loadAccessCode(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAccessCode(code: string): void {
  try {
    if (code === "") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, code);
  } catch {
    // Storage refused (a private window): the code lasts until the page closes.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Calls `fn` whenever the code changes on this page. Returns the unsubscribe function. */
export function onAccessCodeChange(fn: () => void): () => void {
  window.addEventListener(CHANGED, fn);
  return () => window.removeEventListener(CHANGED, fn);
}

/** The code on this laptop, re-rendering when it changes. */
export function useAccessCode(): string {
  return useSyncExternalStore(onAccessCodeChange, loadAccessCode, () => "");
}
