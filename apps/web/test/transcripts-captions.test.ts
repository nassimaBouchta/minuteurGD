// Live captions from the browser's speech recognition (SPEC.md "Lab
// experiment: live captions from Chrome's speech recognition"), with a fake
// recognition, a fake clock and a round driven through core.
import type { Command, DebateConfig, Language } from "@debate-timer/core";
import { describe, expect, it } from "vitest";
import { createLiveCaptions, FAILURES_BEFORE_FALLBACK, MIN_SESSION_MS, RECOGNITION_LANG } from "../src/transcripts/liveCaptions.ts";
import type { Recognition, RecognitionEvent, RecognitionResult } from "../src/transcripts/liveCaptions.ts";
import { latestCaption } from "../src/transcripts/transcript.ts";
import type { TranscriptItem } from "../src/transcripts/transcript.ts";
import { Clock, Round, testConfig } from "./round-fixtures.ts";

/** One recognition session, as Chrome runs it. */
class FakeRecognition implements Recognition {
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onresult: ((event: RecognitionEvent) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  stopped = false;
  aborted = false;
  private readonly results: RecognitionResult[] = [];
  private readonly refuse: boolean;
  constructor(refuse: boolean) {
    this.refuse = refuse;
  }
  start() {
    if (this.refuse) throw new Error("InvalidStateError");
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
  abort() {
    this.aborted = true;
  }
  /** Words heard: the latest result, interim until final. */
  hear(transcript: string, final = false) {
    const result: RecognitionResult = { isFinal: final, 0: { transcript } };
    const last = this.results[this.results.length - 1];
    if (last !== undefined && !last.isFinal) this.results[this.results.length - 1] = result;
    else this.results.push(result);
    this.onresult?.({ results: this.results });
  }
  /** The session ends by itself, after an error or not. */
  end(error?: string) {
    if (error !== undefined) this.onerror?.({ error });
    this.onend?.();
  }
}

function setup(options: { config?: DebateConfig; supported?: boolean } = {}) {
  const round = new Round(options.config ?? testConfig(true));
  const clock = new Clock();
  const sessions: FakeRecognition[] = [];
  const browser = { refuse: false };
  const captions = createLiveCaptions(round, {
    createRecognition:
      options.supported === false
        ? null
        : () => {
            const recognition = new FakeRecognition(browser.refuse);
            sessions.push(recognition);
            return recognition;
          },
    now: () => clock.now,
    setTimer: clock.setTimer,
  });
  const send = (command: Command) => round.send(command, clock.now);
  const current = () => {
    const last = sessions[sessions.length - 1];
    if (last === undefined) throw new Error("no session");
    return last;
  };
  return { round, clock, sessions, browser, captions, send, current, snapshot: () => captions.getSnapshot() };
}

const start = (t: ReturnType<typeof setup>, slotId = "prop-1st") => t.send({ type: "START_SPEECH", slotId });

describe("live captions from the browser's speech recognition", () => {
  it("run during a speech, in the round's language, with continuous and interim results", () => {
    expect(RECOGNITION_LANG).toEqual({ fr: "fr-FR", en: "en-US", ar: "ar-SA" });
    for (const language of ["fr", "en", "ar"] as Language[]) {
      const t = setup({ config: { ...testConfig(true), language } });
      expect(t.sessions).toHaveLength(0);
      start(t);
      expect(t.current()).toMatchObject({ lang: RECOGNITION_LANG[language], continuous: true, interimResults: true, started: true });
      expect(t.snapshot()).toMatchObject({ source: "browser", failing: false });
    }
  });

  it("show interim words as they come, replaced by the final text", () => {
    const t = setup();
    start(t);
    t.current().hear("good eve");
    expect(t.snapshot().caption).toMatchObject({ speakerId: "prop-1", text: "", interim: "good eve" });
    t.current().hear("good evening everyone", true);
    expect(t.snapshot().caption).toMatchObject({ text: "good evening everyone", interim: "" });
    t.current().hear(" tonight we");
    expect(t.snapshot().caption).toMatchObject({ text: "good evening everyone", interim: "tonight we" });
    t.current().hear(" tonight we propose", true);
    expect(t.snapshot().caption).toMatchObject({ text: "good evening everyone tonight we propose", interim: "" });
  });

  it("keep only the end of a long speech", () => {
    const t = setup();
    start(t);
    for (let i = 0; i < 100; i++) t.current().hear(`word${i}`, true);
    const text = t.snapshot().caption?.text ?? "";
    expect(text.length).toBeLessThanOrEqual(300);
    expect(text.endsWith("word99")).toBe(true);
    expect(text.split(" ")[0]).toMatch(/^word\d+$/);
  });

  it("restart by themselves after a silence or a network error, without a message", () => {
    const t = setup();
    start(t);
    t.clock.advance(8_000);
    t.current().end("no-speech");
    t.clock.advance(0);
    expect(t.sessions).toHaveLength(2);
    t.current().hear("hello", true);
    t.current().end("network");
    t.clock.advance(0);
    expect(t.sessions).toHaveLength(3);
    // The words already said stay; the new session adds to them.
    t.current().hear("again", true);
    expect(t.snapshot().caption?.text).toBe("hello again");
    expect(t.snapshot()).toMatchObject({ source: "browser", failing: false });
  });

  it("fall back to Whisper's captions with a message when they keep failing, and come back once words come", () => {
    const t = setup();
    start(t);
    for (let i = 0; i < FAILURES_BEFORE_FALLBACK; i++) {
      expect(t.snapshot().failing).toBe(false);
      t.current().end("network");
      t.clock.advance(30_000);
    }
    expect(t.snapshot()).toMatchObject({ source: "whisper", failing: true });
    // It keeps trying, less often.
    const tried = t.sessions.length;
    t.current().end("network");
    t.clock.advance(60_000);
    expect(t.sessions.length).toBeGreaterThan(tried);
    t.current().hear("back", true);
    expect(t.snapshot()).toMatchObject({ source: "browser", failing: false });
    expect(t.snapshot().caption?.text).toBe("back");
  });

  it("never restart in a tight loop: a session that ends at once without a word counts as a failure", () => {
    const t = setup();
    start(t);
    for (let i = 0; i < FAILURES_BEFORE_FALLBACK; i++) {
      if (i > 0) t.clock.advance(1_000 * 2 ** (i - 1)); // the wait after the previous failure
      t.clock.advance(MIN_SESSION_MS / 2);
      t.current().end();
    }
    expect(t.sessions).toHaveLength(FAILURES_BEFORE_FALLBACK);
    expect(t.snapshot().failing).toBe(true);
    // The next try waits.
    const tried = t.sessions.length;
    t.clock.advance(100);
    expect(t.sessions).toHaveLength(tried);
  });

  it("a start the browser refuses counts as a failure, and is tried again later", () => {
    const t = setup();
    t.browser.refuse = true;
    start(t);
    expect(t.sessions).toHaveLength(1);
    t.browser.refuse = false;
    t.clock.advance(1_000);
    expect(t.sessions).toHaveLength(2);
    expect(t.current().started).toBe(true);
  });

  it("a refused permission falls back for the rest of the speech, and is tried again at the next", () => {
    const t = setup();
    start(t);
    t.current().end("not-allowed");
    t.clock.advance(5 * 60_000);
    expect(t.sessions).toHaveLength(1);
    expect(t.snapshot()).toMatchObject({ source: "whisper", failing: true });
    t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    start(t, "opp-1st");
    expect(t.sessions).toHaveLength(2);
    expect(t.snapshot()).toMatchObject({ source: "browser", failing: false });
  });

  it("stop while paused and between speeches, a pause keeping the last caption, and each speech starting afresh", () => {
    const t = setup();
    start(t);
    t.current().hear("first words", true);
    t.send({ type: "PAUSE" });
    expect(t.current().stopped).toBe(true);
    t.current().hear("first words and more", true); // the last final words still come
    t.current().end();
    t.clock.advance(60_000);
    expect(t.sessions).toHaveLength(1);
    expect(t.snapshot().caption?.text).toBe("first words first words and more");

    t.send({ type: "RESUME" });
    expect(t.sessions).toHaveLength(2);
    t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    expect(t.current().stopped).toBe(true);
    t.current().end();
    start(t, "opp-1st");
    expect(t.sessions).toHaveLength(3);
    expect(t.snapshot().caption).toBeNull();
    t.current().hear("bonsoir", true);
    expect(t.snapshot().caption).toMatchObject({ speakerId: "opp-1", text: "bonsoir" });
  });

  it("a late result from an earlier speech is dropped", () => {
    const t = setup();
    start(t);
    const first = t.current();
    t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    start(t, "opp-1st");
    first.hear("too late", true);
    expect(t.snapshot().caption).toBeNull();
  });

  it("label the asker during question time, as a new caption", () => {
    const t = setup();
    start(t);
    t.current().hear("my first point", true);
    t.clock.advance(70_000); // past the opening protected time
    t.send({ type: "REQUEST_POI", askerId: "opp-2" });
    t.send({ type: "ACCEPT_POI", askerId: "opp-2" });
    t.current().hear("is that true", true);
    expect(t.snapshot().caption).toMatchObject({ speakerId: "opp-2", text: "is that true" });
  });

  it("are not used without speech recognition in the browser, nor with Record and transcribe off", () => {
    const unsupported = setup({ supported: false });
    start(unsupported);
    expect(unsupported.snapshot()).toEqual({ source: "whisper", caption: null, failing: false });

    const off = setup({ config: testConfig(false) });
    start(off);
    expect(off.sessions).toHaveLength(0);
  });

  it("a recognition that never says it has ended is dropped, so the captions can start again", () => {
    const t = setup();
    start(t);
    t.send({ type: "PAUSE" });
    const stuck = t.current();
    t.send({ type: "RESUME" });
    expect(t.sessions).toHaveLength(1);
    t.clock.advance(5_000);
    expect(stuck.aborted).toBe(true);
    expect(t.sessions).toHaveLength(2);
  });

  it("stop for good when disposed", () => {
    const t = setup();
    start(t);
    const session = t.current();
    t.captions.dispose();
    expect(session.aborted).toBe(true);
    t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    start(t, "opp-1st");
    expect(t.sessions).toHaveLength(1);
  });
});

describe("Whisper's captions, where the browser's cannot be used", () => {
  const items: TranscriptItem[] = [
    { kind: "speech", key: "s1", slotId: "prop-1st", speakerId: "prop-1" },
    { kind: "text", key: "t1", speakerId: "prop-1", text: "Good evening." },
    { kind: "poi", key: "p1", askerId: "opp-2", mark: "requested" },
    { kind: "text", key: "t2", speakerId: "prop-1", text: "We propose." },
  ];

  it("show the running speech's latest text by one speaker, without POI markers", () => {
    expect(latestCaption(items, "prop-1st")).toEqual({ speakerId: "prop-1", text: "Good evening. We propose." });
    const question: TranscriptItem[] = [...items, { kind: "text", key: "t3", speakerId: "opp-2", text: "Really?" }];
    expect(latestCaption(question, "prop-1st")).toEqual({ speakerId: "opp-2", text: "Really?" });
  });

  it("show nothing before the running speech has any text", () => {
    expect(latestCaption(items, "opp-1st")).toBeNull();
    expect(latestCaption([], "prop-1st")).toBeNull();
  });
});

