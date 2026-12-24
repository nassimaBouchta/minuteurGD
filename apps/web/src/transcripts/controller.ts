// Recording and transcription on the admin laptop (SPEC.md "Transcripts"),
// driven by the round's log. It records while a speech runs (not while
// paused, nor between speeches), cuts at pauses, keeps each chunk's audio
// until its text comes back, sends the chunks oldest first with a timeout and
// retries, and deletes audio and text when the rules say so. When the debate
// ends, the final chunk is sent at once and the audio left is deleted when its
// text comes back or END_GRACE_MS after the end, whichever comes first.
//
// Everything it touches from the outside (the clock, timers, the microphone,
// the endpoint, storage, the wake lock) is passed in, so the tests drive it
// in Node with fakes. It never throws into the round: every failure becomes
// part of its snapshot, which the Transcript panel shows.
import { cancelledVersions } from "@debate-timer/core";
import type { Authority, Language, RoundEvent } from "@debate-timer/core";
import { encodeWav, RATE } from "./audio.ts";
import { filterMadeUp } from "./phrases.ts";
import type { Segment } from "./phrases.ts";
import type { TranscriptChunk } from "./transcript.ts";
import { ChunkCutter, DEFAULT_FLOOR_DB, VAD_SETTINGS } from "./vad.ts";
import type { Chunk, VadSettings } from "./vad.ts";

/** Every request's timeout (SPEC.md "Transcription"): the spike's slowest answer took 15 s. */
export const TIMEOUT_MS = 20_000;
/** Tries before a chunk waits for the connection to return (or a new access code). */
export const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;
/** How long after the debate's end the final chunk may still be transcribed (SPEC.md "Export and deletion"). */
export const END_GRACE_MS = 60_000;

export type MicError = "denied" | "missing" | "lost" | "other";

export interface Microphone {
  close(): void;
}

export interface MicrophoneCallbacks {
  /** 16 kHz mono samples, as they come. */
  onAudio(samples: Float32Array): void;
  /** The microphone stopped or could not start after all. */
  onError(error: MicError): void;
  /** The browser holds the audio until the page gets a click (after a reload). */
  onSuspended(suspended: boolean): void;
}

export interface TranscribeRequest {
  audio: ArrayBuffer;
  language: Language;
  code: string;
  signal: AbortSignal;
}

export type TranscribeAnswer =
  | { kind: "ok"; segments: Segment[]; neurons: number }
  | { kind: "badCode" }
  | { kind: "notConfigured" }
  | { kind: "quota"; resetAt: number }
  | { kind: "offline" }
  | { kind: "failed" };

export interface StoredChunk extends TranscriptChunk {
  /** The round it belongs to: when it was created. */
  round: string;
}

/** The laptop's copy of the chunks (IndexedDB in the browser), so a reload loses at most the chunk being cut. */
export interface TranscriptStore {
  load(): Promise<{ chunks: StoredChunk[]; audio: Map<string, ArrayBuffer> }>;
  putChunk(chunk: StoredChunk): Promise<void>;
  putAudio(id: string, audio: ArrayBuffer): Promise<void>;
  deleteAudio(id: string): Promise<void>;
  deleteChunk(id: string): Promise<void>;
  clear(): Promise<void>;
  /** Lets go of the database once the controller is disposed. */
  close?(): void;
}

export interface WakeLockPort {
  /** False when the browser has no Screen Wake Lock. */
  supported: boolean;
  /** Keeps the screen on, and takes the lock again whenever the page becomes visible. Resolves false if refused. */
  hold(): Promise<boolean>;
  release(): void;
}

export interface TranscriptDeps {
  /** Authority time: the laptop's own clock. */
  now(): number;
  setTimer(delayMs: number, fn: () => void): () => void;
  openMicrophone(callbacks: MicrophoneCallbacks): Promise<Microphone>;
  transcribe(request: TranscribeRequest): Promise<TranscribeAnswer>;
  store: TranscriptStore;
  /** The club's access code on this laptop, or "". */
  accessCode(): string;
  /** Calls `fn` whenever sending may work again: the connection returned, or a new access code was entered. */
  onRetrySignal(fn: () => void): () => void;
  wakeLock: WakeLockPort;
  vad?: VadSettings;
}

export type Problem =
  | { kind: "offline" }
  | { kind: "badCode" }
  | { kind: "notConfigured" }
  | { kind: "quota"; resetAt: number }
  | { kind: "failed" };

export interface TranscriptSnapshot {
  /** This round's chunks, in order. */
  chunks: readonly TranscriptChunk[];
  mic: "off" | "opening" | "open" | "failed";
  micError: MicError | null;
  /** The browser is holding the microphone's audio until the page gets a click. */
  suspended: boolean;
  /** A speech is running and its audio is being recorded. */
  capturing: boolean;
  /** Why the chunks are not being transcribed right now, if they are not. */
  problem: Problem | null;
  /** The laptop could not save a chunk: a reload would lose the waiting ones. */
  storageFailed: boolean;
  wakeLock: "off" | "held" | "unavailable";
}

export interface RoundSource {
  getSnapshot(): { authority: Authority };
  subscribe(listener: () => void): () => void;
}

export interface TranscriptController {
  getSnapshot(): TranscriptSnapshot;
  subscribe(listener: () => void): () => void;
  /** Resolves once the stored chunks are loaded (tests wait for it). */
  ready: Promise<void>;
  dispose(): void;
}

/** The version of the SPEECH_STARTED that began the running speech, if one runs. */
export function runningStart(log: readonly RoundEvent[], slotId: string, cancelled: ReadonlySet<number>): number | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const event = log[i];
    if (event?.type === "SPEECH_STARTED" && event.slotId === slotId && !cancelled.has(event.version)) return event.version;
  }
  return null;
}

/** The debate's end: the last speech end not undone. */
function lastEnd(log: readonly RoundEvent[], cancelled: ReadonlySet<number>): { version: number; at: number } | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const event = log[i];
    if (event?.type === "SPEECH_ENDED" && !cancelled.has(event.version)) return { version: event.version, at: event.at };
  }
  return null;
}

const byOrder = (a: TranscriptChunk, b: TranscriptChunk) => a.speech - b.speech || a.seq - b.seq;

interface Sending {
  abort: AbortController;
  cancelTimeout: () => void;
}

export function createTranscripts(round: RoundSource, deps: TranscriptDeps): TranscriptController {
  const listeners = new Set<() => void>();
  let chunks: StoredChunk[] = [];
  const audio = new Map<string, ArrayBuffer>();
  const tries = new Map<string, { attempts: number; nextTryAt: number; once: boolean }>();
  const lateTimers = new Map<string, () => void>();
  let roundKey: string | null = null;
  let loaded = false;
  let disposed = false;
  /** Chunks may be sent: recording is on and the debate is not over, or its final chunk still has time. */
  let active = false;
  /**
   * The debate has ended and its final chunk (`finalId`) still has time. Once
   * its text is back (`finalDone`), nothing new is sent and the requests on
   * their way may finish; the window ends with the last of them, or at the
   * deadline, and then every chunk still waiting is lost.
   */
  let ending: { key: number; finalId: string; finalDone: boolean; cancelDeadline: () => void } | null = null;
  /** The end (its SPEECH_ENDED version) whose window is over. */
  let endedKey: number | null = null;

  let mic: Microphone | null = null;
  let micState: TranscriptSnapshot["mic"] = "off";
  let micError: MicError | null = null;
  let micFailedAtSpeech: number | null = null;
  let micToken = 0;
  let suspended = false;

  let cutter: ChunkCutter | null = null;
  let segment: { speech: number; slotId: string; baseAt: number } | null = null;
  let floorDb = DEFAULT_FLOOR_DB;

  /** One request at a time, plus one for the final chunk at the debate's end. */
  const sending = new Map<string, Sending>();
  let blocked: Problem | null = null;
  let lastFailed = false;
  let cancelRetry: (() => void) | null = null;
  let cancelQuota: (() => void) | null = null;
  let storageFailed = false;
  let wakeLock: TranscriptSnapshot["wakeLock"] = "off";
  let wakeWanted = false;

  const snapshotOf = (): TranscriptSnapshot => ({
    chunks: chunks.slice().sort(byOrder),
    mic: micState,
    micError,
    suspended,
    capturing: segment !== null && micState === "open" && !suspended,
    problem: blocked ?? (lastFailed ? { kind: "failed" } : null),
    storageFailed,
    wakeLock,
  });
  let snapshot = snapshotOf();
  const notify = () => {
    if (disposed) return;
    snapshot = snapshotOf();
    listeners.forEach((listener) => listener());
  };

  /** Runs `fn`, turning any exception into a visible problem rather than letting it reach the round. */
  const guard = (fn: () => void) => {
    try {
      fn();
    } catch {
      lastFailed = true;
      notify();
    }
  };

  const persist = (promise: Promise<void>) => {
    promise.catch(() => {
      if (!storageFailed) {
        storageFailed = true;
        notify();
      }
    });
  };

  const save = (chunk: StoredChunk) => persist(deps.store.putChunk(chunk));

  const clearLate = (id: string) => {
    lateTimers.get(id)?.();
    lateTimers.delete(id);
  };

  const dropAudio = (id: string) => {
    if (audio.delete(id)) persist(deps.store.deleteAudio(id));
    clearLate(id);
    const request = sending.get(id);
    if (request !== undefined) {
      request.cancelTimeout();
      request.abort.abort();
      sending.delete(id);
    }
  };

  /** Audio not yet transcribed is deleted, and its request cancelled; its passage stays a gap. */
  const lose = (chunk: StoredChunk) => {
    dropAudio(chunk.id);
    chunk.status = "lost";
    chunk.late = false;
    save(chunk);
  };

  const loseWaiting = () => {
    for (const chunk of chunks) if (chunk.status === "waiting") lose(chunk);
  };

  // ── The debate's end ────────────────────────────────────────────────────────

  /** The window is over: all the audio left is deleted. */
  const endWindow = () => {
    if (ending === null) return;
    ending.cancelDeadline();
    endedKey = ending.key;
    ending = null;
    active = false;
    loseWaiting();
  };

  /** Opens the window for the final chunk, unless its text is already back or its time is over (after a reload). */
  const openWindow = (end: { version: number; at: number }) => {
    const final = chunks.slice().sort(byOrder).at(-1);
    const left = end.at + END_GRACE_MS - deps.now();
    if (final === undefined || final.status !== "waiting" || !audio.has(final.id) || left <= 0) {
      endedKey = end.version;
      loseWaiting();
      return;
    }
    ending = {
      key: end.version,
      finalId: final.id,
      finalDone: false,
      cancelDeadline: deps.setTimer(left, () =>
        guard(() => {
          endWindow();
          notify();
        }),
      ),
    };
  };

  /** After each answer during the window: once the final chunk's text is back, only the requests on their way may still finish. */
  const drainWindow = () => {
    if (ending === null) return;
    if (!ending.finalDone) {
      const finalId = ending.finalId;
      if (chunks.find((c) => c.id === finalId)?.status === "waiting") return;
      ending.finalDone = true;
      active = false;
    }
    for (const chunk of chunks) if (chunk.status === "waiting" && !sending.has(chunk.id)) lose(chunk);
    if (sending.size === 0) endWindow();
  };

  /** An undo reopened the last speech, or the round closed: the window is gone. */
  const dropWindow = () => {
    ending?.cancelDeadline();
    ending = null;
  };

  const ctx = () => round.getSnapshot().authority;

  // ── The microphone ──────────────────────────────────────────────────────────

  const closeMic = () => {
    micToken++;
    mic?.close();
    mic = null;
    if (micState !== "failed") micState = "off";
    suspended = false;
  };

  const openMic = () => {
    const token = ++micToken;
    micState = "opening";
    micError = null;
    deps
      .openMicrophone({
        onAudio: (samples) => token === micToken && guard(() => hear(samples)),
        onError: (error) => {
          if (token !== micToken) return;
          guard(() => {
            fail(error);
            sync();
          });
        },
        onSuspended: (value) => {
          if (token !== micToken) return;
          suspended = value;
          notify();
        },
      })
      .then(
        (opened) => {
          if (token !== micToken || disposed) {
            opened.close();
            return;
          }
          mic = opened;
          micState = "open";
          guard(sync);
        },
        (error: unknown) => {
          if (token !== micToken) return;
          fail(isMicError(error) ? error : "other");
          guard(sync);
        },
      );
  };

  const fail = (error: MicError) => {
    mic?.close();
    mic = null;
    micToken++;
    micState = "failed";
    micError = error;
    const { state, log } = ctx();
    micFailedAtSpeech = state.speech === null ? null : runningStart(log, state.speech.slotId, cancelledVersions(log));
    endSegment(true);
  };

  // ── Cutting ─────────────────────────────────────────────────────────────────

  const hear = (samples: Float32Array) => {
    if (cutter === null || segment === null) return;
    for (const chunk of cutter.push(samples)) addChunk(chunk);
  };

  const endSegment = (flush: boolean) => {
    if (cutter !== null && segment !== null && flush) for (const chunk of cutter.end()) addChunk(chunk);
    if (cutter !== null) floorDb = cutter.floorDb;
    cutter = null;
    segment = null;
  };

  const addChunk = (cut: Chunk) => {
    const seg = segment;
    if (seg === null || roundKey === null) return;
    const seq = chunks.filter((c) => c.speech === seg.speech).reduce((max, c) => Math.max(max, c.seq + 1), 0);
    const id = `${seg.speech}-${seq}`;
    const wav = encodeWav(cut.samples);
    const chunk: StoredChunk = {
      id,
      round: roundKey,
      speech: seg.speech,
      slotId: seg.slotId,
      seq,
      pieces: cut.pieces.map((p) => ({ offset: p.offset, at: seg.baseAt + p.source * 1000, length: p.length })),
      duration: cut.samples.length / RATE,
      overlapS: cut.overlapS,
      cutAt: deps.now(),
      status: "waiting",
      late: false,
    };
    chunks.push(chunk);
    audio.set(id, wav);
    // Saved before it is sent (SPEC.md "Recording on the admin laptop").
    persist(deps.store.putAudio(id, wav));
    save(chunk);
    watchLate(chunk);
    notify();
    pump();
  };

  /** A chunk whose text is not back after the timeout shows as a gap until it comes. */
  const watchLate = (chunk: StoredChunk) => {
    const id = chunk.id;
    const delay = Math.max(0, chunk.cutAt + TIMEOUT_MS - deps.now());
    lateTimers.set(
      id,
      deps.setTimer(delay, () =>
        guard(() => {
          lateTimers.delete(id);
          const late = chunks.find((c) => c.id === id);
          if (late?.status === "waiting" && !late.late) {
            late.late = true;
            notify();
          }
        }),
      ),
    );
  };

  // ── Sending ─────────────────────────────────────────────────────────────────

  const pump = () => {
    if (disposed || !loaded || !active || blocked !== null) return;
    const config = ctx().state.config;
    if (config === null) return;
    const code = deps.accessCode();
    if (code === "") {
      blocked = { kind: "badCode" };
      notify();
      return;
    }
    const now = deps.now();
    const isReady = (c: StoredChunk) => {
      const t = tries.get(c.id);
      return t === undefined || (t.attempts < MAX_ATTEMPTS ? t.nextTryAt <= now : t.once);
    };
    const finalId = ending?.finalId ?? null;
    const waiting = () => chunks.filter((c) => c.status === "waiting" && audio.has(c.id) && !sending.has(c.id)).sort(byOrder);
    // At the debate's end the final chunk has a slot of its own, so it goes at once.
    const final = waiting().find((c) => c.id === finalId);
    if (final !== undefined && isReady(final)) send(final, config.language, code);
    if (![...sending.keys()].some((id) => id !== finalId)) {
      const next = waiting().find((c) => c.id !== finalId && isReady(c));
      if (next !== undefined) send(next, config.language, code);
    }
    const retries = waiting()
      .filter((c) => !isReady(c))
      .map((c) => tries.get(c.id))
      .filter((t) => t !== undefined && t.attempts < MAX_ATTEMPTS)
      .map((t) => t!.nextTryAt);
    cancelRetry?.();
    cancelRetry = retries.length > 0 ? deps.setTimer(Math.max(0, Math.min(...retries) - now), () => guard(pump)) : null;
  };

  const send = (chunk: StoredChunk, language: Language, code: string) => {
    const wav = audio.get(chunk.id);
    if (wav === undefined) return;
    const abort = new AbortController();
    let settled = false;
    let cancelTimeout: () => void = () => undefined;
    const current: Sending = { abort, cancelTimeout: () => cancelTimeout() };
    /** The answer, the failure or the timeout, whichever comes first. */
    const finish = (answer: TranscribeAnswer) =>
      guard(() => {
        if (settled) return;
        settled = true;
        cancelTimeout();
        if (sending.get(chunk.id) !== current) return; // cancelled meanwhile: its audio was deleted
        sending.delete(chunk.id);
        if (disposed) return;
        receive(chunk.id, answer, language);
        drainWindow();
        notify();
        pump();
      });
    // The timeout ends the request itself, whether or not the request notices the abort.
    cancelTimeout = deps.setTimer(TIMEOUT_MS, () => {
      abort.abort();
      finish({ kind: "failed" });
    });
    sending.set(chunk.id, current);
    deps
      .transcribe({ audio: wav, language, code, signal: abort.signal })
      .catch((): TranscribeAnswer => ({ kind: "failed" }))
      .then(finish);
  };

  const receive = (id: string, answer: TranscribeAnswer, language: Language) => {
    const chunk = chunks.find((c) => c.id === id);
    if (chunk === undefined || chunk.status !== "waiting") return;
    switch (answer.kind) {
      case "ok":
        chunk.segments = filterMadeUp(answer.segments, language);
        chunk.neurons = answer.neurons;
        chunk.status = "done";
        chunk.doneAt = deps.now();
        chunk.late = false;
        // Audio is kept only until its text comes back.
        dropAudio(id);
        tries.delete(id);
        save(chunk);
        lastFailed = false;
        return;
      case "badCode":
      case "notConfigured":
      case "offline":
        blocked = answer;
        return;
      case "quota": {
        blocked = answer;
        cancelQuota?.();
        cancelQuota = deps.setTimer(Math.max(0, answer.resetAt - deps.now()), () =>
          guard(() => {
            if (blocked?.kind === "quota") blocked = null;
            notify();
            pump();
          }),
        );
        return;
      }
      case "failed": {
        const t = tries.get(id) ?? { attempts: 0, nextTryAt: 0, once: false };
        t.attempts++;
        t.nextTryAt = deps.now() + RETRY_DELAY_MS * t.attempts;
        t.once = false;
        tries.set(id, t);
        chunk.late = true;
        lastFailed = true;
        return;
      }
    }
  };

  const retrySignal = () =>
    guard(() => {
      if (blocked?.kind !== "quota") blocked = null;
      for (const t of tries.values()) if (t.attempts >= MAX_ATTEMPTS) t.once = true;
      notify();
      pump();
    });

  // ── Following the round ─────────────────────────────────────────────────────

  const closeRound = () => {
    dropWindow();
    endSegment(false);
    closeMic();
    for (const id of [...audio.keys()]) dropAudio(id);
    for (const cancel of lateTimers.values()) cancel();
    lateTimers.clear();
    chunks = [];
    tries.clear();
    persist(deps.store.clear());
    holdWakeLock(false);
    notify();
  };

  const holdWakeLock = (wanted: boolean) => {
    if (wanted === wakeWanted) return;
    wakeWanted = wanted;
    if (!wanted) {
      deps.wakeLock.release();
      wakeLock = "off";
      return;
    }
    if (!deps.wakeLock.supported) {
      wakeLock = "unavailable";
      return;
    }
    deps.wakeLock.hold().then(
      (held) => {
        if (!wakeWanted) return;
        wakeLock = held ? "held" : "unavailable";
        notify();
      },
      () => {
        if (!wakeWanted) return;
        wakeLock = "unavailable";
        notify();
      },
    );
  };

  function sync() {
    if (disposed || !loaded) return;
    const { state, log } = ctx();
    if (state.closed) {
      closeRound();
      return;
    }
    const config = state.config;
    if (config === null) return;
    const cancelled = cancelledVersions(log);

    // An undone Start discards the chunks recorded since that Start, and their text.
    const undone = chunks.filter((c) => cancelled.has(c.speech));
    if (undone.length > 0) {
      if (segment !== null && cancelled.has(segment.speech)) endSegment(false);
      for (const chunk of undone) {
        dropAudio(chunk.id);
        persist(deps.store.deleteChunk(chunk.id));
      }
      chunks = chunks.filter((c) => !cancelled.has(c.speech));
    }

    const recording = config.recording === true;
    const wanted = recording && !state.finished;
    const speech = state.speech;
    const start = speech !== null && !speech.pausedByAdmin ? runningStart(log, speech.slotId, cancelled) : null;
    if (!wanted) active = false;

    // A failed microphone is tried again at the next speech, unless access was refused.
    if (wanted && micState === "failed" && micError !== "denied" && start !== null && start !== micFailedAtSpeech) {
      micState = "off";
      micError = null;
    }
    if (wanted && micState === "off") openMic();

    const capture = wanted && start !== null && micState === "open" && speech !== null ? { speech: start, slotId: speech.slotId } : null;
    if (segment !== null && (capture === null || capture.speech !== segment.speech)) {
      // A pause, an end, or the debate's end cuts what is left. Turning recording off discards it.
      endSegment(recording);
    }
    if (capture !== null && segment === null) {
      segment = { ...capture, baseAt: deps.now() };
      cutter = new ChunkCutter(deps.vad ?? VAD_SETTINGS, floorDb);
    }

    // The debate has ended: its final chunk (just cut) still has time; the window
    // counts from the end in the log, so a reload does not extend it.
    const end = recording && state.finished ? lastEnd(log, cancelled) : null;
    if (ending !== null && ending.key !== end?.version) dropWindow();
    if (end === null) endedKey = null;
    else if (ending === null && endedKey !== end.version) openWindow(end);
    active = wanted || (ending !== null && !ending.finalDone);

    // Off, or the debate's end once its window is over: the audio not yet transcribed is deleted.
    if (!wanted) {
      if (ending === null) loseWaiting();
      closeMic();
      if (!recording) micError = null;
      if (!recording && micState === "failed") micState = "off";
    }
    holdWakeLock(wanted);
    notify();
    pump();
  }

  // ── Start ───────────────────────────────────────────────────────────────────

  const unsubscribeRound = round.subscribe(() => guard(sync));
  const unsubscribeRetry = deps.onRetrySignal(retrySignal);

  const ready = deps.store
    .load()
    .catch(() => {
      storageFailed = true;
      return { chunks: [] as StoredChunk[], audio: new Map<string, ArrayBuffer>() };
    })
    .then((stored) => {
      if (disposed) return;
      const first = ctx().log[0];
      roundKey = first === undefined ? null : String(first.at);
      for (const chunk of stored.chunks) {
        if (chunk.round !== roundKey) {
          // Another round's leftovers: deleted (SPEC.md "Export and deletion").
          persist(deps.store.deleteChunk(chunk.id));
          persist(deps.store.deleteAudio(chunk.id));
          continue;
        }
        const wav = stored.audio.get(chunk.id);
        if (chunk.status === "waiting" && wav === undefined) {
          chunk.status = "lost";
          save(chunk);
        }
        chunks.push(chunk);
        if (chunk.status === "waiting" && wav !== undefined) {
          audio.set(chunk.id, wav);
          watchLate(chunk);
        }
      }
      for (const id of stored.audio.keys()) if (!chunks.some((c) => c.id === id && c.status === "waiting")) persist(deps.store.deleteAudio(id));
      loaded = true;
      guard(sync);
    });

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ready,
    dispose() {
      if (disposed) return;
      endSegment(false);
      closeMic();
      dropWindow();
      for (const request of sending.values()) {
        request.cancelTimeout();
        request.abort.abort();
      }
      sending.clear();
      cancelRetry?.();
      cancelQuota?.();
      for (const cancel of lateTimers.values()) cancel();
      holdWakeLock(false);
      disposed = true;
      deps.store.close?.();
      unsubscribeRound();
      unsubscribeRetry();
      listeners.clear();
    },
  };
}

function isMicError(value: unknown): value is MicError {
  return value === "denied" || value === "missing" || value === "lost" || value === "other";
}
