// Recording and transcription on the admin laptop (SPEC.md "Transcripts"),
// with a fake microphone, a fake endpoint, a fake clock and memory storage.
// The first group is SPEC.md "Acceptance tests", Transcripts, in its wording.
import { SLOT_IDS } from "@debate-timer/core";
import type { Command } from "@debate-timer/core";
import { describe, expect, it } from "vitest";
import { defaultForm, recordingSwitch } from "../src/admin/setupModel.ts";
import { createTranscripts, END_GRACE_MS, TIMEOUT_MS } from "../src/transcripts/controller.ts";
import type {
  MicrophoneCallbacks,
  StoredChunk,
  TranscribeAnswer,
  TranscribeRequest,
  TranscriptDeps,
  TranscriptStore,
} from "../src/transcripts/controller.ts";
import { buildTranscript } from "../src/transcripts/transcript.ts";
import { hasRecorded } from "../src/transcripts/useTranscripts.ts";
import { blocks, join, quiet, voice } from "./audio-fixtures.ts";
import { Driver, T0, testConfig } from "./round-fixtures.ts";

/** A round the controller follows, as it follows the round host. */
class Round extends Driver {
  private readonly listeners = new Set<() => void>();
  getSnapshot = () => ({ authority: this.authority });
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  override send(command: Command, at: number): void {
    super.send(command, at);
    this.listeners?.forEach((listener) => listener());
  }
}

class Clock {
  now = T0;
  private timers: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 0;
  setTimer = (delayMs: number, fn: () => void) => {
    const id = this.nextId++;
    this.timers.push({ at: this.now + delayMs, fn, id });
    return () => {
      this.timers = this.timers.filter((t) => t.id !== id);
    };
  };
  /** Moves time forward, firing every timer that falls due on the way. */
  advance(ms: number) {
    const target = this.now + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (due === undefined) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.now = due.at;
      due.fn();
    }
    this.now = target;
  }
}

class Mic {
  opened = 0;
  closed = 0;
  refuse = false;
  callbacks: MicrophoneCallbacks | null = null;
  open = async (callbacks: MicrophoneCallbacks) => {
    this.opened++;
    if (this.refuse) throw "denied";
    this.callbacks = callbacks;
    return {
      close: () => {
        this.closed++;
        this.callbacks = null;
      },
    };
  };
  hear(audio: Float32Array) {
    for (const block of blocks(audio)) this.callbacks?.onAudio(block);
  }
}

class Endpoint {
  requests: { request: TranscribeRequest; answer: (a: TranscribeAnswer) => void }[] = [];
  /** Answer every request at once with this, unless null. */
  auto: TranscribeAnswer | null = null;
  transcribe = (request: TranscribeRequest) =>
    new Promise<TranscribeAnswer>((resolve) => {
      this.requests.push({ request, answer: resolve });
      if (this.auto !== null) resolve(this.auto);
    });
}

class MemoryStore implements TranscriptStore {
  chunks = new Map<string, StoredChunk>();
  audio = new Map<string, ArrayBuffer>();
  cleared = 0;
  async load() {
    return { chunks: [...this.chunks.values()].map((c) => structuredClone(c)), audio: new Map(this.audio) };
  }
  async putChunk(chunk: StoredChunk) {
    this.chunks.set(chunk.id, structuredClone(chunk));
  }
  async putAudio(id: string, audio: ArrayBuffer) {
    this.audio.set(id, audio);
  }
  async deleteAudio(id: string) {
    this.audio.delete(id);
  }
  async deleteChunk(id: string) {
    this.chunks.delete(id);
  }
  async clear() {
    this.cleared++;
    this.chunks.clear();
    this.audio.clear();
  }
}

const ok = (text: string, neurons = 4): TranscribeAnswer => ({ kind: "ok", segments: [{ text, start: 0, end: 1, words: [{ word: text, start: 0.2, end: 0.8 }] }], neurons });

/** Speech with a long pause after 7 s: one chunk, cut at 7.7 s. */
const ONE_CHUNK = join(voice(3), quiet(1), voice(3), quiet(1));
/** Two chunks: the first cut at 7.7 s, the second at its next long pause. */
const TWO_CHUNKS = join(ONE_CHUNK, voice(6), quiet(1));

/** Lets promises settle (the fake microphone, the store, the endpoint). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Moves the fake clock forward a second at a time, letting each answer arrive before the next timer. */
async function pass(clock: Clock, ms: number, step = 1_000) {
  for (let left = ms; left > 0; left -= step) {
    clock.advance(Math.min(step, left));
    await settle();
  }
}

function setup(options: { recording?: boolean; code?: string; wakeLock?: boolean } = {}) {
  const round = new Round(testConfig(options.recording ?? true));
  const clock = new Clock();
  const mic = new Mic();
  const endpoint = new Endpoint();
  const store = new MemoryStore();
  let retry: () => void = () => undefined;
  const wake = { held: 0, released: 0 };
  const deps: TranscriptDeps = {
    now: () => clock.now,
    setTimer: clock.setTimer,
    openMicrophone: mic.open,
    transcribe: endpoint.transcribe,
    store,
    accessCode: () => options.code ?? "a-club-code-of-16-chars",
    onRetrySignal: (fn) => {
      retry = fn;
      return () => undefined;
    },
    wakeLock: {
      supported: options.wakeLock ?? true,
      hold: async () => {
        wake.held++;
        return true;
      },
      release: () => wake.released++,
    },
  };
  const controller = createTranscripts(round, deps);
  const send = async (command: Command) => {
    round.send(command, clock.now);
    await settle();
  };
  return { round, clock, mic, endpoint, store, controller, send, wake, retry: () => retry(), snapshot: () => controller.getSnapshot() };
}

/** The same laptop after a reload: a new controller on the same storage. */
function reload(t: ReturnType<typeof setup>) {
  t.controller.dispose();
  return createTranscripts(t.round, {
    now: () => t.clock.now,
    setTimer: t.clock.setTimer,
    openMicrophone: t.mic.open,
    transcribe: t.endpoint.transcribe,
    store: t.store,
    accessCode: () => "a-club-code-of-16-chars",
    onRetrySignal: () => () => undefined,
    wakeLock: { supported: true, hold: async () => true, release: () => undefined },
  });
}

/** Runs every speech but the last, and starts the last. */
async function lastSpeech(t: ReturnType<typeof setup>) {
  await t.controller.ready;
  for (const slotId of SLOT_IDS.slice(0, -1)) {
    await t.send({ type: "START_SPEECH", slotId });
    await t.send({ type: "END_SPEECH", slotId });
  }
  await t.send({ type: "START_SPEECH", slotId: "prop-reply" });
  return t;
}

/** One chunk cut and sent, and 3 s of speech not cut yet. */
const CHUNK_AND_MORE = join(ONE_CHUNK, voice(3));

const gapsOf = (t: ReturnType<typeof setup>) => buildTranscript(t.round.log, t.round.config, t.snapshot().chunks).items.filter((i) => i.kind === "gap");

/** Starts the first speech and waits for the microphone. */
async function speaking(t: ReturnType<typeof setup>) {
  await t.controller.ready;
  await settle();
  await t.send({ type: "START_SPEECH", slotId: "prop-1st" });
  return t;
}

describe("Acceptance tests: Transcripts", () => {
  it("One switch, Record and transcribe, turns recording and transcription on and off together: while it is off, the microphone is not used and nothing is sent; while it is on, every chunk recorded is sent for transcription.", async () => {
    // Off: the app does not even load the transcripts (hasRecorded), and if it did, the microphone stays off.
    const t = setup({ recording: false });
    expect(hasRecorded(t.round.log)).toBe(false);
    await speaking(t);
    t.mic.hear(TWO_CHUNKS);
    expect(t.mic.opened).toBe(0);
    expect(t.endpoint.requests).toHaveLength(0);
    expect(t.snapshot().capturing).toBe(false);

    // On, during the speech: it records and every chunk is sent, oldest first.
    t.endpoint.auto = ok(" Bonsoir");
    await t.send({ type: "UPDATE_CONFIG", config: testConfig(true) });
    expect(hasRecorded(t.round.log)).toBe(true);
    expect(t.mic.opened).toBe(1);
    expect(t.snapshot().capturing).toBe(true);
    t.mic.hear(TWO_CHUNKS);
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["done", "done"]);
    expect(t.endpoint.requests.map((r) => r.request.language)).toEqual(["en", "en"]);
    expect(new TextDecoder().decode(t.endpoint.requests[0]!.request.audio.slice(0, 4))).toBe("RIFF");

    // Off again: the microphone stops, and nothing more is recorded or sent.
    await t.send({ type: "UPDATE_CONFIG", config: testConfig(false) });
    expect(t.mic.closed).toBe(1);
    t.mic.hear(TWO_CHUNKS);
    await settle();
    expect(t.endpoint.requests).toHaveLength(2);
    expect(t.snapshot().capturing).toBe(false);
    // What was transcribed stays.
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["done", "done"]);
  });

  it("Without the club's access code on the laptop, Record and transcribe is disabled, with its reason.", async () => {
    const form = { ...defaultForm("en"), recording: true };
    expect(recordingSwitch(form, "")).toEqual({ enabled: false, checked: false, reason: "needsCode" });
    expect(recordingSwitch(form, "a-club-code-of-16-chars")).toEqual({ enabled: true, checked: true, reason: null });
    expect(recordingSwitch(defaultForm("en"), "a-club-code-of-16-chars")).toEqual({ enabled: true, checked: false, reason: null });

    // And should the code be removed during the round, nothing is sent without it.
    const t = await speaking(setup({ code: "" }));
    t.mic.hear(ONE_CHUNK);
    await settle();
    expect(t.endpoint.requests).toHaveLength(0);
    expect(t.snapshot().problem).toEqual({ kind: "badCode" });
  });

  it("A chunk's audio is deleted as soon as its transcript arrives.", async () => {
    const t = await speaking(setup());
    t.mic.hear(ONE_CHUNK);
    await settle();
    const [chunk] = t.snapshot().chunks;
    expect(chunk?.status).toBe("waiting");
    // Saved before it is sent.
    expect(t.store.audio.has(chunk!.id)).toBe(true);
    expect(t.endpoint.requests).toHaveLength(1);

    t.endpoint.requests[0]!.answer(ok(" Bonsoir à tous"));
    await settle();
    expect(t.store.audio.has(chunk!.id)).toBe(false);
    expect(t.snapshot().chunks[0]?.status).toBe("done");
    expect(t.store.chunks.get(chunk!.id)?.status).toBe("done");
  });

  it("When the debate ends (the last speech ends and the round is finished), the final chunk is cut and sent at once, and as soon as its text comes back all the audio left is deleted, even chunks not yet transcribed, except a request already on its way, which may still finish; the deleted passages are marked as gaps in the transcript.", async () => {
    const t = await lastSpeech(setup());
    t.mic.hear(CHUNK_AND_MORE);
    await settle();
    // The first chunk fails once and waits to be sent again.
    expect(t.endpoint.requests).toHaveLength(1);
    t.endpoint.requests[0]!.answer({ kind: "failed" });
    await settle();

    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    expect(t.round.authority.state.finished).toBe(true);
    // The 3 s left are cut into the final chunk, sent at once; the microphone stops.
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["waiting", "waiting"]);
    expect(t.endpoint.requests).toHaveLength(2);
    expect(t.store.audio.size).toBe(2);
    expect(t.mic.callbacks).toBeNull();

    t.endpoint.requests[1]!.answer(ok(" Merci"));
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["lost", "done"]);
    expect(t.store.audio.size).toBe(0);
    expect(gapsOf(t)).toEqual([expect.objectContaining({ reason: "lost" })]);
    // Nothing more is sent.
    await pass(t.clock, 2 * END_GRACE_MS, 5_000);
    expect(t.endpoint.requests).toHaveLength(2);
  });

  it("If the final chunk's text has not come back 60 s after the debate ends, all the audio left is deleted then, the final chunk's included, and their passages are marked as gaps in the transcript.", async () => {
    // The endpoint never answers: every request times out and is sent again.
    const t = await lastSpeech(setup());
    t.mic.hear(CHUNK_AND_MORE);
    await settle();
    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    expect(t.endpoint.requests).toHaveLength(2);

    await pass(t.clock, END_GRACE_MS - 1_000);
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["waiting", "waiting"]);
    expect(t.store.audio.size).toBe(2);
    const sent = t.endpoint.requests.length;
    expect(sent).toBeGreaterThan(2);

    await pass(t.clock, 1_000);
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["lost", "lost"]);
    expect(t.store.audio.size).toBe(0);
    expect(t.endpoint.requests.every((r) => r.request.signal.aborted)).toBe(true);
    expect(gapsOf(t)).toEqual([expect.objectContaining({ reason: "lost" }), expect.objectContaining({ reason: "lost" })]);
    await pass(t.clock, 10 * 60_000, 30_000);
    expect(t.endpoint.requests).toHaveLength(sent);
  });

  it("The transcript stays after the debate ends, until the round closes; closing the round deletes it with the log.", async () => {
    const t = setup();
    await t.controller.ready;
    t.endpoint.auto = ok(" Merci");
    for (const slotId of SLOT_IDS) {
      await t.send({ type: "START_SPEECH", slotId });
      if (slotId === "prop-reply") {
        t.mic.hear(ONE_CHUNK);
        await settle();
      }
      await t.send({ type: "END_SPEECH", slotId });
    }
    expect(t.round.authority.state.finished).toBe(true);
    t.clock.advance(60 * 60_000);
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["done"]);
    expect(t.store.chunks.size).toBe(1);

    await t.send({ type: "CLOSE_ROUND" });
    expect(t.snapshot().chunks).toEqual([]);
    expect(t.store.cleared).toBe(1);
    expect(t.store.chunks.size + t.store.audio.size).toBe(0);
  });
});

describe("recording", () => {
  it("records while a speech runs, not while paused nor between speeches", async () => {
    const t = await speaking(setup());
    expect(t.snapshot().capturing).toBe(true);
    t.mic.hear(join(voice(3), quiet(0.2))); // under 5 s: not cut yet
    await t.send({ type: "PAUSE" });
    // A pause cuts what is left; nothing heard while paused is recorded.
    expect(t.snapshot().chunks).toHaveLength(1);
    expect(t.snapshot().capturing).toBe(false);
    t.mic.hear(TWO_CHUNKS);
    expect(t.snapshot().chunks).toHaveLength(1);
    await t.send({ type: "RESUME" });
    expect(t.snapshot().capturing).toBe(true);
    t.mic.hear(ONE_CHUNK);
    expect(t.snapshot().chunks.map((c) => c.seq)).toEqual([0, 1]);
    await t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    t.mic.hear(TWO_CHUNKS);
    expect(t.snapshot().chunks).toHaveLength(2);
    expect(t.snapshot().capturing).toBe(false);
  });

  it("an undone Start discards the chunks recorded since that Start, and their text", async () => {
    const t = await speaking(setup());
    t.endpoint.auto = ok(" Oups");
    t.mic.hear(ONE_CHUNK);
    await settle();
    expect(t.store.chunks.size).toBe(1);
    await t.send({ type: "UNDO" });
    expect(t.snapshot().chunks).toEqual([]);
    expect(t.store.chunks.size).toBe(0);
  });

  it("a refused microphone is said in the snapshot, and the round carries on", async () => {
    const t = setup();
    t.mic.refuse = true;
    await speaking(t);
    expect(t.snapshot().mic).toBe("failed");
    expect(t.snapshot().micError).toBe("denied");
    await t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    expect(t.round.authority.state.speechIndex).toBe(1);
  });

  it("keeps the laptop awake while recording is on, and warns where it cannot", async () => {
    const t = await speaking(setup());
    expect(t.wake.held).toBe(1);
    expect(t.snapshot().wakeLock).toBe("held");
    await t.send({ type: "UPDATE_CONFIG", config: testConfig(false) });
    expect(t.wake.released).toBe(1);
    expect(t.snapshot().wakeLock).toBe("off");

    const u = await speaking(setup({ wakeLock: false }));
    expect(u.snapshot().wakeLock).toBe("unavailable");
  });

  it("finds its chunks again after a reload, and sends those still waiting", async () => {
    const t = await speaking(setup());
    t.mic.hear(ONE_CHUNK);
    await settle();
    const reloaded = reload(t);
    t.endpoint.auto = ok(" Bonsoir");
    await reloaded.ready;
    await settle();
    expect(reloaded.getSnapshot().chunks.map((c) => c.status)).toEqual(["done"]);
    expect(t.store.audio.size).toBe(0);
  });
});

describe("sending", () => {
  it("a request with no answer after 20 s is cancelled, its chunk shown late, and sent again later", async () => {
    const t = await speaking(setup());
    t.mic.hear(ONE_CHUNK);
    await settle();
    expect(t.snapshot().chunks[0]?.late).toBe(false);
    t.clock.advance(TIMEOUT_MS);
    await settle();
    expect(t.endpoint.requests[0]!.request.signal.aborted).toBe(true);
    expect(t.snapshot().chunks[0]?.late).toBe(true);
    expect(t.snapshot().problem).toEqual({ kind: "failed" });
    t.clock.advance(5_000);
    await settle();
    expect(t.endpoint.requests).toHaveLength(2);
    t.endpoint.requests[1]!.answer(ok(" Enfin"));
    await settle();
    expect(t.snapshot().chunks[0]).toMatchObject({ status: "done", late: false });
    expect(t.snapshot().problem).toBeNull();
  });

  it("after three failures a chunk waits for the connection to return", async () => {
    const t = await speaking(setup());
    t.endpoint.auto = { kind: "failed" };
    t.mic.hear(ONE_CHUNK);
    await settle();
    await pass(t.clock, 60_000);
    expect(t.endpoint.requests).toHaveLength(3);
    await pass(t.clock, 10 * 60_000, 30_000);
    expect(t.endpoint.requests).toHaveLength(3);
    t.endpoint.auto = ok(" Revenu");
    t.retry();
    await settle();
    expect(t.endpoint.requests).toHaveLength(4);
    expect(t.snapshot().chunks[0]?.status).toBe("done");
  });

  it("a refused access code stops sending until a new code is entered, and keeps the chunks", async () => {
    const t = await speaking(setup());
    t.endpoint.auto = { kind: "badCode" };
    t.mic.hear(TWO_CHUNKS);
    await settle();
    expect(t.endpoint.requests).toHaveLength(1);
    expect(t.snapshot().problem).toEqual({ kind: "badCode" });
    expect(t.store.audio.size).toBe(2);
    t.endpoint.auto = ok(" Bon");
    t.retry();
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["done", "done"]);
  });

  it("when the daily quota is used up, sending stops until the reset, and recording carries on", async () => {
    const t = await speaking(setup());
    const resetAt = T0 + 3 * 60 * 60_000;
    t.endpoint.auto = { kind: "quota", resetAt };
    t.mic.hear(ONE_CHUNK);
    await settle();
    expect(t.snapshot().problem).toEqual({ kind: "quota", resetAt });
    t.mic.hear(ONE_CHUNK);
    expect(t.snapshot().chunks).toHaveLength(2);
    expect(t.snapshot().capturing).toBe(true);
    expect(t.endpoint.requests).toHaveLength(1);
    t.endpoint.auto = ok(" Reprise");
    t.clock.advance(resetAt - t.clock.now);
    await settle();
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["done", "done"]);
  });
});

describe("the debate's end", () => {
  it("the final chunk is sent even while another request is on its way, and that request may still finish", async () => {
    const t = await lastSpeech(setup());
    t.mic.hear(CHUNK_AND_MORE);
    await settle();
    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    expect(t.endpoint.requests).toHaveLength(2);

    t.endpoint.requests[1]!.answer(ok(" Merci"));
    await settle();
    expect(t.endpoint.requests[0]!.request.signal.aborted).toBe(false);
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["waiting", "done"]);

    t.endpoint.requests[0]!.answer(ok(" Bonsoir"));
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["done", "done"]);
    expect(t.store.audio.size).toBe(0);
  });

  it("once the final chunk's text is back, a request on its way that fails is not sent again", async () => {
    const t = await lastSpeech(setup());
    t.mic.hear(CHUNK_AND_MORE);
    await settle();
    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    t.endpoint.requests[1]!.answer(ok(" Merci"));
    await settle();
    t.endpoint.requests[0]!.answer({ kind: "failed" });
    await settle();
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["lost", "done"]);
    expect(t.store.audio.size).toBe(0);
    await pass(t.clock, 2 * END_GRACE_MS, 5_000);
    expect(t.endpoint.requests).toHaveLength(2);
  });

  it("when the final chunk's text is already back, the audio left is deleted at once", async () => {
    const t = await lastSpeech(setup());
    t.mic.hear(TWO_CHUNKS);
    await settle();
    // The first fails and waits; the second is sent meanwhile and comes back.
    t.endpoint.requests[0]!.answer({ kind: "failed" });
    await settle();
    expect(t.endpoint.requests).toHaveLength(2);
    t.endpoint.requests[1]!.answer(ok(" Merci"));
    await settle();

    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    // Nothing was left to cut: the final chunk is the second, already transcribed.
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["lost", "done"]);
    expect(t.store.audio.size).toBe(0);
    expect(t.endpoint.requests).toHaveLength(2);
  });

  it("a reload during the 60 s does not extend them, and one after them deletes the audio left at once", async () => {
    const t = await lastSpeech(setup());
    t.endpoint.auto = { kind: "offline" };
    t.mic.hear(CHUNK_AND_MORE);
    await settle();
    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    await pass(t.clock, END_GRACE_MS / 2);
    expect(t.store.audio.size).toBe(2);

    const reloaded = reload(t);
    await reloaded.ready;
    await settle();
    expect(reloaded.getSnapshot().chunks.map((c) => c.status)).toEqual(["waiting", "waiting"]);
    await pass(t.clock, END_GRACE_MS / 2 - 1_000);
    expect(t.store.audio.size).toBe(2);
    await pass(t.clock, 1_000);
    expect(reloaded.getSnapshot().chunks.map((c) => c.status)).toEqual(["lost", "lost"]);
    expect(t.store.audio.size).toBe(0);

    // Reloaded after the 60 s, with audio still stored (the laptop was off): deleted at once.
    const u = await lastSpeech(setup());
    u.endpoint.auto = { kind: "offline" };
    u.mic.hear(CHUNK_AND_MORE);
    await settle();
    await u.send({ type: "END_SPEECH", slotId: "prop-reply" });
    u.controller.dispose();
    u.clock.advance(2 * END_GRACE_MS);
    expect(u.store.audio.size).toBe(2);
    const late = reload(u);
    await late.ready;
    await settle();
    expect(late.getSnapshot().chunks.map((c) => c.status)).toEqual(["lost", "lost"]);
    expect(u.store.audio.size).toBe(0);
  });

  it("an undo that reopens the last speech keeps the audio waiting, and recording resumes", async () => {
    const t = await lastSpeech(setup());
    t.endpoint.auto = { kind: "offline" };
    t.mic.hear(CHUNK_AND_MORE);
    await settle();
    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    await t.send({ type: "UNDO" });
    expect(t.round.authority.state.finished).toBe(false);
    await pass(t.clock, 2 * END_GRACE_MS, 5_000);
    expect(t.snapshot().chunks.map((c) => c.status)).toEqual(["waiting", "waiting"]);
    expect(t.store.audio.size).toBe(2);
    expect(t.snapshot().capturing).toBe(true);

    // It ends again: a new 60 s from the new end.
    await t.send({ type: "END_SPEECH", slotId: "prop-reply" });
    await pass(t.clock, END_GRACE_MS - 1_000);
    expect(t.store.audio.size).toBe(2);
    await pass(t.clock, 1_000);
    expect(t.store.audio.size).toBe(0);
  });
});
