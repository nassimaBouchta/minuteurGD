// The controller's outside world in the browser: the microphone through an
// AudioWorklet, IndexedDB, the app's transcription endpoint, the Screen Wake
// Lock and the signals that sending may work again. Loaded only while
// Record and transcribe is on (lab.ts), never with the rest of the app.
import { openDB } from "idb";
import type { Language } from "@debate-timer/core";
import { loadAccessCode, onAccessCodeChange } from "./accessCode.ts";
import { Downsampler } from "./audio.ts";
import type { MicError, Microphone, MicrophoneCallbacks, StoredChunk, TranscribeAnswer, TranscribeRequest, TranscriptStore, WakeLockPort } from "./controller.ts";
import type { Segment } from "./phrases.ts";
import { TRANSCRIPTS_DB } from "./forget.ts";
import type { Recognition } from "./liveCaptions.ts";

// ── The microphone ────────────────────────────────────────────────────────────

/** Runs on the audio thread: hands the samples to the page about ten times a second. */
const WORKLET = `
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.length = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      if (this.length + channel.length > this.buffer.length) {
        this.port.postMessage(this.buffer.slice(0, this.length));
        this.length = 0;
      }
      this.buffer.set(channel, this.length);
      this.length += channel.length;
    }
    return true;
  }
}
registerProcessor("debate-timer-capture", CaptureProcessor);
`;

function micErrorOf(error: unknown): MicError {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError") return "missing";
  return "other";
}

export async function openMicrophone(callbacks: MicrophoneCallbacks): Promise<Microphone> {
  if (navigator.mediaDevices?.getUserMedia === undefined) throw "missing" satisfies MicError;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // Noise suppression and gain control help in a room; there is nothing to cancel echo from.
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    throw micErrorOf(error);
  }
  const context = new AudioContext();
  const cleanups: (() => void)[] = [];
  const close = () => {
    cleanups.forEach((cleanup) => cleanup());
    stream.getTracks().forEach((track) => track.stop());
    context.close().catch(() => undefined);
  };
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "debate-timer-capture", { channelCount: 1, channelCountMode: "explicit" });
    // Connected to the output through a muted gain, so the browser keeps it running; nothing is heard.
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(context.destination);
    const down = new Downsampler(context.sampleRate);
    node.port.onmessage = (event: MessageEvent<Float32Array>) => callbacks.onAudio(down.push(event.data));
    cleanups.push(() => {
      node.port.onmessage = null;
      source.disconnect();
    });

    for (const track of stream.getAudioTracks()) {
      const ended = () => callbacks.onError("lost");
      track.addEventListener("ended", ended);
      cleanups.push(() => track.removeEventListener("ended", ended));
    }

    // After a reload, the browser may hold the audio until the page gets a click.
    const resume = () => void context.resume().catch(() => undefined);
    const onState = () => {
      const suspended = context.state === "suspended";
      callbacks.onSuspended(suspended);
      if (suspended) {
        window.addEventListener("pointerdown", resume, { once: true });
        window.addEventListener("keydown", resume, { once: true });
      }
    };
    context.addEventListener("statechange", onState);
    cleanups.push(() => {
      context.removeEventListener("statechange", onState);
      window.removeEventListener("pointerdown", resume);
      window.removeEventListener("keydown", resume);
    });
    resume();
    onState();
    return { close };
  } catch {
    close();
    throw "other" satisfies MicError;
  }
}

// ── Storage ───────────────────────────────────────────────────────────────────

const CHUNKS = "chunks";
const AUDIO = "audio";

export function indexedDbTranscriptStore(): TranscriptStore & { close(): void } {
  let db: ReturnType<typeof openDB> | null = null;
  const open = () => {
    db ??= openDB(TRANSCRIPTS_DB, 1, {
      upgrade(database) {
        database.createObjectStore(CHUNKS, { keyPath: "id" });
        database.createObjectStore(AUDIO);
      },
    });
    return db;
  };
  return {
    async load() {
      const database = await open();
      const chunks = (await database.getAll(CHUNKS)) as StoredChunk[];
      const keys = (await database.getAllKeys(AUDIO)) as string[];
      const values = (await database.getAll(AUDIO)) as ArrayBuffer[];
      return { chunks, audio: new Map(keys.map((key, i) => [key, values[i] ?? new ArrayBuffer(0)])) };
    },
    async putChunk(chunk) {
      await (await open()).put(CHUNKS, chunk);
    },
    async putAudio(id, audio) {
      await (await open()).put(AUDIO, audio, id);
    },
    async deleteAudio(id) {
      await (await open()).delete(AUDIO, id);
    },
    async deleteChunk(id) {
      await (await open()).delete(CHUNKS, id);
    },
    async clear() {
      const database = await open();
      await Promise.all([database.clear(CHUNKS), database.clear(AUDIO)]);
    },
    close() {
      db?.then((database) => database.close()).catch(() => undefined);
      db = null;
    },
  };
}

// ── The endpoint ──────────────────────────────────────────────────────────────

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** The endpoint's segments, checked: anything malformed is left out. */
export function readSegments(value: unknown): Segment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): Segment[] => {
    if (raw === null || typeof raw !== "object") return [];
    const { text, start, end, words } = raw as Record<string, unknown>;
    if (typeof text !== "string" || !isNumber(start) || !isNumber(end)) return [];
    const timed = Array.isArray(words)
      ? words.flatMap((w) => {
          const { word, start: a, end: b } = (w ?? {}) as Record<string, unknown>;
          return typeof word === "string" && isNumber(a) && isNumber(b) ? [{ word, start: a, end: b }] : [];
        })
      : [];
    return [{ text, start, end, words: timed }];
  });
}

export async function transcribeOverHttp(request: TranscribeRequest): Promise<TranscribeAnswer> {
  let response: Response;
  try {
    response = await fetch(`/api/transcribe?language=${request.language satisfies Language}`, {
      method: "POST",
      headers: { "content-type": "audio/wav", authorization: `Bearer ${request.code}` },
      body: request.audio,
      signal: request.signal,
      cache: "no-store",
    });
  } catch {
    return navigator.onLine === false ? { kind: "offline" } : { kind: "failed" };
  }
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.status === 401) return { kind: "badCode" };
  if (response.status === 503 && body?.error === "NOT_CONFIGURED") return { kind: "notConfigured" };
  if (response.status === 429 && body?.error === "QUOTA_EXHAUSTED") {
    return { kind: "quota", resetAt: isNumber(body.resetAt) ? body.resetAt : Date.now() + 60 * 60_000 };
  }
  if (!response.ok || body === null) return { kind: "failed" };
  return { kind: "ok", segments: readSegments(body.segments), neurons: isNumber(body.neurons) ? body.neurons : 0 };
}

// ── Signals and the wake lock ─────────────────────────────────────────────────

/** How often waiting chunks are tried again when the browser cannot tell that the connection returned. */
const RETRY_EVERY_MS = 60_000;

export function browserRetrySignal(fn: () => void): () => void {
  window.addEventListener("online", fn);
  const stopCode = onAccessCodeChange(fn);
  const id = setInterval(fn, RETRY_EVERY_MS);
  return () => {
    window.removeEventListener("online", fn);
    stopCode();
    clearInterval(id);
  };
}

export function browserWakeLock(): WakeLockPort {
  const supported = "wakeLock" in navigator;
  let sentinel: WakeLockSentinel | null = null;
  let wanted = false;
  const request = async (): Promise<boolean> => {
    try {
      sentinel = await navigator.wakeLock.request("screen");
      return true;
    } catch {
      return false;
    }
  };
  // The browser releases the lock when the page is hidden: take it again when it is back.
  const onVisible = () => {
    if (wanted && document.visibilityState === "visible" && (sentinel === null || sentinel.released)) void request();
  };
  return {
    supported,
    hold() {
      wanted = true;
      document.addEventListener("visibilitychange", onVisible);
      return request();
    },
    release() {
      wanted = false;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release().catch(() => undefined);
      sentinel = null;
    },
  };
}

export { loadAccessCode };

/** The browser's speech recognition (Chrome's sends the audio to Google), or null where there is none. */
export function browserRecognition(): (() => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Recognizer = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Recognizer === undefined ? null : () => new Recognizer();
}
