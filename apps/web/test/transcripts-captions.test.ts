// Live captions from the browser's speech recognition (SPEC.md "Lab
// experiment: live captions from Chrome's speech recognition"), with a fake
// recognition, a fake clock and a round driven through core.
import type { Command, DebateConfig, Language } from "@debate-timer/core";
import { describe, expect, it } from "vitest";
import { createLiveCaptions, FAILURES_BEFORE_FALLBACK, MIN_SESSION_MS, RECOGNITION_LANG } from "../src/transcripts/liveCaptions.ts";
import type { Recognition, RecognitionEvent, RecognitionResult } from "../src/transcripts/liveCaptions.ts";
import {
  CAPTION_MIN_PX,
  CAPTION_WINDOW_MS,
  captionBlocks,
  captionFontBounds,
  captionFontSize,
  lastSentenceStart,
} from "../src/transcripts/captionView.ts";
import { whisperCaptionParts } from "../src/transcripts/transcript.ts";
import type { CaptionPart, TranscriptChunk } from "../src/transcripts/transcript.ts";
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
/** The phrases' text, oldest first. */
const texts = (t: ReturnType<typeof setup>) => t.snapshot().parts.map((p) => p.text);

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

  it("show interim words as they come, replaced by the final text, each phrase timed by when it was recognised", () => {
    const t = setup();
    start(t);
    t.current().hear("good eve");
    expect(t.snapshot().interim).toEqual({ at: t.clock.now, speakerId: "prop-1", text: "good eve" });
    expect(t.snapshot().parts).toEqual([]);
    t.clock.advance(1_500);
    t.current().hear("good evening everyone", true);
    expect(t.snapshot().parts).toEqual([{ at: t.clock.now, speakerId: "prop-1", text: "good evening everyone" }]);
    expect(t.snapshot().interim).toBeNull();
    t.current().hear(" tonight we");
    expect(t.snapshot().interim?.text).toBe("tonight we");
    t.clock.advance(2_000);
    t.current().hear(" tonight we propose", true);
    expect(texts(t)).toEqual(["good evening everyone", "tonight we propose"]);
    expect(t.snapshot().parts[1]?.at).toBe(t.clock.now);
  });

  it("let go of the phrases older than the window", () => {
    const t = setup();
    start(t);
    t.current().hear("first", true);
    t.clock.advance(CAPTION_WINDOW_MS);
    t.current().hear("second", true);
    expect(texts(t)).toEqual(["second"]);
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
    expect(texts(t)).toEqual(["hello", "again"]);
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
    expect(texts(t)).toEqual(["back"]);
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

  it("stop while paused and between speeches, a pause keeping the phrases, and each speech starting afresh", () => {
    const t = setup();
    start(t);
    t.current().hear("first words", true);
    t.send({ type: "PAUSE" });
    expect(t.current().stopped).toBe(true);
    t.current().hear("first words and more", true); // the last final words still come
    t.current().end();
    t.clock.advance(60_000);
    expect(t.sessions).toHaveLength(1);
    expect(texts(t)).toEqual(["first words", "first words and more"]);

    t.send({ type: "RESUME" });
    expect(t.sessions).toHaveLength(2);
    t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    expect(t.current().stopped).toBe(true);
    t.current().end();
    start(t, "opp-1st");
    expect(t.sessions).toHaveLength(3);
    expect(t.snapshot().parts).toEqual([]);
    t.current().hear("bonsoir", true);
    expect(t.snapshot().parts).toEqual([expect.objectContaining({ speakerId: "opp-1", text: "bonsoir" })]);
  });

  it("a late result from an earlier speech is dropped", () => {
    const t = setup();
    start(t);
    const first = t.current();
    t.send({ type: "END_SPEECH", slotId: "prop-1st" });
    start(t, "opp-1st");
    first.hear("too late", true);
    expect(t.snapshot().parts).toEqual([]);
  });

  it("label the asker during question time", () => {
    const t = setup();
    start(t);
    t.clock.advance(70_000); // past the opening protected time
    t.current().hear("my first point", true);
    t.send({ type: "REQUEST_POI", askerId: "opp-2" });
    t.send({ type: "ACCEPT_POI", askerId: "opp-2" });
    t.current().hear("is that true", true);
    expect(t.snapshot().parts.map((p) => [p.speakerId, p.text])).toEqual([
      ["prop-1", "my first point"],
      ["opp-2", "is that true"],
    ]);
  });

  it("are not used without speech recognition in the browser, nor with Record and transcribe off", () => {
    const unsupported = setup({ supported: false });
    start(unsupported);
    expect(unsupported.snapshot()).toEqual({ source: "whisper", speech: unsupported.round.speech, parts: [], interim: null, failing: false });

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

describe("what the captions show", () => {
  const part = (at: number, text: string, speakerId = "prop-1"): CaptionPart => ({ at, speakerId, text });

  it("all the text recognised in the last 15 s, the older text dropping off as it passes them", () => {
    const parts = [part(0, "Good evening."), part(5_000, "We propose"), part(9_000, "tonight.")];
    const shown = (now: number) => captionBlocks(parts, null, now).flatMap((b) => b.segments.map((s) => s.text));
    expect(shown(10_000)).toEqual(["Good evening.", " We propose", " tonight."]);
    expect(shown(CAPTION_WINDOW_MS - 1)).toEqual(["Good evening.", " We propose", " tonight."]);
    expect(shown(CAPTION_WINDOW_MS)).toEqual(["We propose", " tonight."]);
    expect(shown(9_000 + CAPTION_WINDOW_MS)).toEqual([]);
  });

  it("the newest sentence in full colour, older text faded", () => {
    const fresh = (parts: CaptionPart[], interim: CaptionPart | null = null) =>
      captionBlocks(parts, interim, 1_000).flatMap((b) => b.segments.map((s) => [s.text, s.fresh]));
    // Words being said are the newest sentence.
    expect(fresh([part(0, "good evening")], part(500, "we propose"))).toEqual([
      ["good evening", false],
      [" we propose", true],
    ]);
    // Otherwise the last phrase, from its last sentence end.
    expect(fresh([part(0, "Hello."), part(500, "We agree. But not here.")])).toEqual([
      ["Hello.", false],
      [" We agree. ", false],
      ["But not here.", true],
    ]);
    expect(fresh([part(0, "هل هذا صحيح؟ نعم")])).toEqual([
      ["هل هذا صحيح؟ ", false],
      ["نعم", true],
    ]);
    expect(lastSentenceStart("No end here")).toBe(0);
    expect(lastSentenceStart("Ends here.")).toBe(0);
  });

  it("each speaker's text under their name", () => {
    const blocks = captionBlocks([part(0, "my point"), part(100, "is that true", "opp-2"), part(200, "yes it is")], null, 1_000);
    expect(blocks.map((b) => [b.speakerId, b.segments.map((s) => s.text).join("")])).toEqual([
      ["prop-1", "my point"],
      ["opp-2", "is that true"],
      ["prop-1", "yes it is"],
    ]);
  });

  it("a size that lets 15 s of text at a normal pace fit, never under the size readable from 10 m", () => {
    expect(captionFontBounds(1080)).toEqual({ min: 43.2, max: 97.2 });
    expect(captionFontBounds(384).min).toBe(CAPTION_MIN_PX);
    // A 1080p projector's panel: well above the smallest size.
    const projector = captionFontSize({ width: 640, height: 600 }, captionFontBounds(1080));
    expect(projector).toBeGreaterThan(43);
    expect(projector).toBeLessThan(60);
    // A bigger box gets bigger text; a tiny one never goes under the smallest.
    expect(captionFontSize({ width: 1280, height: 1200 }, captionFontBounds(1080))).toBeGreaterThan(projector);
    expect(captionFontSize({ width: 200, height: 100 }, captionFontBounds(1080))).toBe(43);
  });
});

describe("Whisper's captions, where the browser's cannot be used", () => {
  const round = new Round(testConfig(true));
  round.send({ type: "START_SPEECH", slotId: "prop-1st" }, 1_000_000);
  const speech = round.speech;
  const chunk = (seq: number, status: TranscriptChunk["status"], text: string, doneAt?: number): TranscriptChunk => ({
    id: `${speech}-${seq}`,
    speech,
    slotId: "prop-1st",
    seq,
    pieces: [{ offset: 0, at: 1_000_000 + seq * 10_000, length: 10 }],
    duration: 10,
    overlapS: 0,
    cutAt: 1_000_000 + seq * 10_000 + 10_000,
    status,
    late: false,
    segments: [{ text, start: 0, end: 1, words: text.split(" ").map((w, i) => ({ word: ` ${w}`, start: i * 0.3, end: i * 0.3 + 0.2 })) }],
    ...(doneAt === undefined ? {} : { doneAt }),
  });

  it("are each chunk's words, timed by when its text came back", () => {
    const parts = whisperCaptionParts(round.log, round.config, [chunk(0, "done", "Good evening.", 1_014_000), chunk(1, "done", "We propose.", 1_025_000)], speech);
    expect(parts).toEqual([
      { at: 1_014_000, speakerId: "prop-1", text: "Good evening." },
      { at: 1_025_000, speakerId: "prop-1", text: "We propose." },
    ]);
  });

  it("stop at a chunk still on its way, and are only the speech's own", () => {
    const parts = whisperCaptionParts(round.log, round.config, [chunk(0, "done", "One.", 1), chunk(1, "waiting", "Two."), chunk(2, "done", "Three.", 3)], speech);
    expect(parts.map((p) => p.text)).toEqual(["One."]);
    expect(whisperCaptionParts(round.log, round.config, [chunk(0, "done", "One.", 1)], speech + 100)).toEqual([]);
  });
});
