// Live captions from the browser's own speech recognition (SPEC.md
// "Lab experiment: live captions from Chrome's speech recognition"): words on
// screen as they are said, during a speech, for the captions only. Nothing
// here is saved, and none of it reaches the transcript or its export, which
// stay Whisper's. Where the browser has no speech recognition, or it keeps
// failing, the captions are Whisper's, as before.
//
// Chrome's recognition stops by itself after a silence or a network error; it
// is started again at once, then less and less often while it keeps failing.
// Like the transcripts, everything it touches from the outside is passed in,
// so the tests drive it in Node with a fake recognition.
import { cancelledVersions } from "@debate-timer/core";
import type { Language } from "@debate-timer/core";
import { CAPTION_WINDOW_MS } from "./captionView.ts";
import type { RoundSource } from "./controller.ts";
import { runningStart } from "./controller.ts";
import type { CaptionPart } from "./transcript.ts";

/** The recognition language for each round language: Arabic rounds are debated in Modern Standard Arabic. */
export const RECOGNITION_LANG: Record<Language, string> = { fr: "fr-FR", en: "en-US", ar: "ar-SA" };
/** Failed starts in a row, without a word, before the captions fall back to Whisper's and the panel says so. */
export const FAILURES_BEFORE_FALLBACK = 3;
/** A session that ends sooner than this without a word counts as a failure, so it never restarts in a tight loop. */
export const MIN_SESSION_MS = 1_000;
const MAX_RETRY_DELAY_MS = 30_000;
/** How long a stopped recognition has to end before it is dropped. */
const STOP_GRACE_MS = 2_000;
/** Errors that will not go away by trying again during this speech. */
const FATAL = new Set(["not-allowed", "service-not-allowed", "language-not-supported"]);
/** Errors that are part of normal use: a silence, or a stop asked for. */
const HARMLESS = new Set(["no-speech", "aborted"]);

/** The part of the Web Speech API's SpeechRecognition used here. */
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface RecognitionEvent {
  readonly results: { readonly length: number; readonly [index: number]: RecognitionResult | undefined };
}

export interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string } | undefined;
}

export interface CaptionDeps {
  /** Null when the browser has no speech recognition: the captions are then Whisper's. */
  createRecognition: (() => Recognition) | null;
  now(): number;
  setTimer(delayMs: number, fn: () => void): () => void;
}

export interface CaptionSnapshot {
  /** Where the captions come from right now. */
  source: "browser" | "whisper";
  /** The version of the SPEECH_STARTED of the speech on now, paused or not; null between speeches. */
  speech: number | null;
  /** The speech's recognised phrases, each timed by when it was recognised: the last CAPTION_WINDOW_MS of them, at least. */
  parts: readonly CaptionPart[];
  /** Words not final yet, after the parts: replaced as they firm up. */
  interim: CaptionPart | null;
  /** The browser's recognition keeps failing: the panel says so, and Whisper's captions stand in. */
  failing: boolean;
}

export interface CaptionController {
  getSnapshot(): CaptionSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

interface Session {
  recognition: Recognition;
  speech: number;
  startedAt: number;
  heard: boolean;
  error: string | null;
  /** Results before this index are final and already written. */
  committed: number;
}

export function createLiveCaptions(round: RoundSource, deps: CaptionDeps): CaptionController {
  const listeners = new Set<() => void>();
  let disposed = false;
  let parts: CaptionPart[] = [];
  let interim: CaptionPart | null = null;
  let failures = 0;
  /** The speech in which a fatal error came: tried again at the next one. */
  let fatalAt: number | null = null;
  let session: Session | null = null;
  let cancelRestart: (() => void) | null = null;
  /** The speech on now, paused or not. */
  let speechNow: number | null = null;
  /** The speech the parts belong to. */
  let shownFor: number | null = null;
  /** The speech to caption now: recording is on and it runs (not paused). */
  let running: number | null = null;

  const ctx = () => round.getSnapshot().authority;
  const failing = () => deps.createRecognition !== null && (fatalAt !== null || failures >= FAILURES_BEFORE_FALLBACK);
  const snapshotOf = (): CaptionSnapshot => ({
    source: deps.createRecognition === null || failing() ? "whisper" : "browser",
    speech: speechNow,
    parts,
    interim,
    failing: failing(),
  });
  let snapshot = snapshotOf();
  const notify = () => {
    if (disposed) return;
    snapshot = snapshotOf();
    listeners.forEach((listener) => listener());
  };
  /** Nothing here may reach the round: a failure only means fewer captions. */
  const guard = (fn: () => void) => {
    try {
      fn();
    } catch {
      // The captions fall behind or fall back; the round carries on.
    }
  };

  const wanted = () => deps.createRecognition !== null && !disposed && running !== null && fatalAt !== running;

  const who = (): string | null => {
    const { state } = ctx();
    const speech = state.speech;
    if (speech === null || state.config === null) return null;
    return speech.question?.askerId ?? state.config.speeches.find((s) => s.id === speech.slotId)?.speakerId ?? null;
  };

  /** Each final result is a phrase, timed by when it was recognised; older ones than the window are let go. */
  const write = (speech: number, final: string, pending: string) => {
    if (speech !== speechNow) return; // a late result from an earlier speech
    const speakerId = who();
    if (speakerId === null) return;
    const at = deps.now();
    const text = clean(final);
    if (text !== "") parts = [...parts.filter((p) => at - p.at < CAPTION_WINDOW_MS), { at, speakerId, text }];
    const rest = clean(pending);
    interim = rest === "" ? null : { at, speakerId, text: rest };
  };

  const schedule = () => {
    cancelRestart?.();
    cancelRestart = null;
    if (!wanted()) return;
    const delay = failures === 0 ? 0 : Math.min(MAX_RETRY_DELAY_MS, 1_000 * 2 ** (failures - 1));
    cancelRestart = deps.setTimer(delay, () =>
      guard(() => {
        cancelRestart = null;
        start();
      }),
    );
  };

  const start = () => {
    const create = deps.createRecognition;
    const config = ctx().state.config;
    if (session !== null || !wanted() || running === null || create === null || config === null) return;
    const speech = running;
    try {
      const recognition = create();
      const s: Session = { recognition, speech, startedAt: deps.now(), heard: false, error: null, committed: 0 };
      recognition.lang = RECOGNITION_LANG[config.language];
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) =>
        guard(() => {
          if (session !== s) return;
          let final = "";
          let interim = "";
          for (let i = s.committed; i < event.results.length; i++) {
            const result = event.results[i];
            const text = result?.[0]?.transcript ?? "";
            if (result?.isFinal === true && i === s.committed) {
              final += ` ${text}`;
              s.committed = i + 1;
            } else interim += ` ${text}`;
          }
          if (clean(final + interim) === "") return;
          s.heard = true;
          failures = 0;
          write(s.speech, final, interim);
          notify();
        });
      recognition.onerror = (event) => {
        if (session === s) s.error = event.error;
      };
      recognition.onend = () =>
        guard(() => {
          if (session !== s) return;
          session = null;
          // Words not final yet go with their session.
          interim = null;
          if (s.error !== null && FATAL.has(s.error)) fatalAt = s.speech;
          else if (!s.heard && ((s.error !== null && !HARMLESS.has(s.error)) || deps.now() - s.startedAt < MIN_SESSION_MS)) failures++;
          notify();
          schedule();
        });
      session = s;
      recognition.start();
    } catch {
      session = null;
      failures++;
      notify();
      schedule();
    }
  };

  /** Drops a session without waiting for its end. */
  const drop = (s: Session) => {
    if (session === s) session = null;
    s.recognition.onresult = null;
    s.recognition.onerror = null;
    s.recognition.onend = null;
    guard(() => s.recognition.abort());
  };

  /** Pause, end of speech: the recognition stops, and its last final words may still come. */
  const stop = () => {
    cancelRestart?.();
    cancelRestart = null;
    const s = session;
    if (s === null) return;
    try {
      s.recognition.stop();
    } catch {
      // Already stopped.
    }
    // Should it never say it has ended, it is dropped, so the captions can start again.
    deps.setTimer(STOP_GRACE_MS, () =>
      guard(() => {
        if (session !== s) return;
        drop(s);
        interim = null;
        notify();
        schedule();
      }),
    );
  };

  function sync() {
    if (disposed) return;
    const { state, log } = ctx();
    const speech = state.speech;
    const started = speech === null ? null : runningStart(log, speech.slotId, cancelledVersions(log));
    speechNow = state.closed ? null : started;
    running =
      state.config?.recording === true && !state.finished && !state.closed && speech !== null && !speech.pausedByAdmin ? started : null;
    // Each speech starts with no captions.
    if (speechNow !== shownFor) {
      shownFor = speechNow;
      parts = [];
      interim = null;
    }
    if (fatalAt !== null && running !== null && fatalAt !== running) fatalAt = null;
    if (running === null) stop();
    else if (session === null && cancelRestart === null) start();
    notify();
  }

  const unsubscribe = round.subscribe(() => guard(sync));
  guard(sync);

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelRestart?.();
      cancelRestart = null;
      if (session !== null) drop(session);
      unsubscribe();
      listeners.clear();
    },
  };
}
