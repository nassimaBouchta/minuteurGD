// SPEC.md "State diagrams" › Speech: one test per arrow (one per trigger where
// an arrow has several) and one per note line. Test names quote the diagram.
// Speech 1st Proposition (speaker prop-1) starts at T0 unless a test says otherwise.
import { describe, expect, it } from "vitest";
import {
  ADMIN,
  AUTO,
  canAnswer,
  canRequest,
  currentSlot,
  initialState,
  listPopups,
  nextAutomatic,
  phase,
  questionLeftMs,
  remainingMs,
  safeLeftMs,
  usedMs,
} from "../src/index.ts";
import type { RoundState } from "../src/index.ts";
import {
  CLOSING_MS,
  createRound,
  lastEvent,
  OPENING_MS,
  ok,
  POOL_MS,
  playSpeeches,
  QUESTION_MS,
  rejected,
  REPLY_MS,
  S,
  SPEECH_MS,
  speechOf,
  startSlot,
  T0,
  usedAt,
} from "./helpers.ts";
import type { Round } from "./helpers.ts";

/** Everything a device shows at `now`. */
function view(state: RoundState, now: number) {
  return {
    phase: phase(state, now),
    remaining: remainingMs(state, now),
    question: questionLeftMs(state, now),
    safe: safeLeftMs(state, now),
    popups: listPopups(state, now),
  };
}

const closingAt = T0 + SPEECH_MS - CLOSING_MS; // 0:30 left in an 8:00 speech started at T0

describe("Speech state diagram", () => {
  it("speech: [*] --> Waiting", () => {
    expect(phase(initialState(), T0).phase).toBe("waiting");

    const round = createRound();
    expect(round.state.speech).toBeNull();
    expect(round.state.finished).toBe(false);
    expect(currentSlot(round.state)?.id).toBe("prop-1st");
    expect(phase(round.state, T0)).toEqual({ phase: "waiting", safe: false, paused: false });
  });

  describe("speech: Waiting --> Running: Start (speaker or admin)", () => {
    it("Start by the speaker", () => {
      const round = createRound();
      const started = lastEvent(ok(round.start("prop-1st", T0)));
      expect(started).toMatchObject({ type: "SPEECH_STARTED", slotId: "prop-1st", at: T0, by: "prop-1" });
      expect(speechOf(round.state).slotId).toBe("prop-1st");
      expect(phase(round.state, T0).phase).toBe("openingProtected");
      expect(remainingMs(round.state, T0 + 1_000)).toBe(SPEECH_MS - 1_000);
    });

    it("Start by the admin", () => {
      const round = createRound();
      const started = lastEvent(ok(round.adminStart("prop-1st", T0)));
      expect(started).toMatchObject({ type: "SPEECH_STARTED", slotId: "prop-1st", at: T0, by: ADMIN });
      expect(speechOf(round.state).slotId).toBe("prop-1st");
      expect(remainingMs(round.state, T0 + 1_000)).toBe(SPEECH_MS - 1_000);
    });

    it("Start by any other debater is rejected with NOT_SPEAKER", () => {
      const round = createRound();
      rejected(round.debater("prop-2", { type: "START_SPEECH", slotId: "prop-1st" }, T0), "NOT_SPEAKER");
      rejected(round.debater("opp-1", { type: "START_SPEECH", slotId: "prop-1st" }, T0), "NOT_SPEAKER");
      expect(round.state.speech).toBeNull();
    });
  });

  it("speech: Running --> Paused: pause (admin)", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const paused = lastEvent(ok(round.pause(T0 + 100_000)));
    expect(paused).toMatchObject({ type: "PAUSED", at: T0 + 100_000, by: ADMIN });

    const speech = speechOf(round.state);
    expect(speech.pausedByAdmin).toBe(true);
    expect(speech.clock.runningSince).toBeNull();
    expect(phase(round.state, T0 + 150_000)).toEqual({ phase: "open", safe: false, paused: true });
    expect(remainingMs(round.state, T0 + 200_000)).toBe(SPEECH_MS - 100_000);
  });

  describe("speech: Paused --> Running: resume (admin), back to the exact inner state", () => {
    // Each setup brings the speech to one inner state and returns when to pause.
    const innerStates: [string, (round: Round) => number][] = [
      ["OpeningProtected", (round) => {
        ok(round.start("prop-1st", T0));
        return T0 + 30_000;
      }],
      ["Free", (round) => {
        ok(round.start("prop-1st", T0));
        ok(round.request("opp-1", T0 + 60_000));
        return T0 + 100_000;
      }],
      ["Safe", (round) => {
        ok(round.start("prop-1st", T0));
        ok(round.request("opp-1", T0 + 60_000));
        ok(round.request("opp-2", T0 + 60_500));
        ok(round.decline("opp-1", T0 + 61_000));
        return T0 + 62_000;
      }],
      ["Question", (round) => {
        ok(round.start("prop-1st", T0));
        ok(round.request("opp-1", T0 + 60_000));
        ok(round.request("opp-2", T0 + 60_500));
        ok(round.accept("opp-1", T0 + 61_000));
        return T0 + 66_000;
      }],
      ["ClosingProtected", (round) => {
        ok(round.start("prop-1st", T0));
        return T0 + SPEECH_MS - 20_000;
      }],
      ["NoPOIs", (round) => startSlot(round, "opp-reply", T0) + 60_000],
    ];

    it.each(innerStates)("from %s", (_name, setup) => {
      const round = createRound();
      const pauseAt = setup(round);
      const before = view(round.state, pauseAt);

      ok(round.pause(pauseAt));
      expect(view(round.state, pauseAt + 50_000)).toEqual({ ...before, phase: { ...before.phase, paused: true } });

      const resumed = lastEvent(ok(round.resume(pauseAt + 100_000)));
      expect(resumed).toMatchObject({ type: "RESUMED", at: pauseAt + 100_000, by: ADMIN });
      expect(speechOf(round.state).pausedByAdmin).toBe(false);
      expect(view(round.state, pauseAt + 100_000)).toEqual(before);
    });
  });

  describe("speech: Running --> Ended: Done, time reaches 0:00, or admin ends", () => {
    it("Done", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const ended = lastEvent(ok(round.done(T0 + 200_000)));
      expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 200_000, by: "prop-1" });
      expect(round.state.speech).toBeNull();
    });

    it("time reaches 0:00", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const { events } = round.tick(T0 + SPEECH_MS);
      expect(events).toEqual([expect.objectContaining({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + SPEECH_MS, by: AUTO })]);
      expect(round.state.speech).toBeNull();
    });

    it("admin ends", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const ended = lastEvent(ok(round.adminEnd(T0 + 200_000)));
      expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 200_000, by: ADMIN });
      expect(round.state.speech).toBeNull();
    });
  });

  it("speech: Paused --> Ended: admin ends", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.pause(T0 + 100_000));
    const ended = lastEvent(ok(round.adminEnd(T0 + 150_000)));
    expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 150_000, by: ADMIN });
    expect(round.state.speech).toBeNull();
    expect(phase(round.state, T0 + 150_000)).toEqual({ phase: "waiting", safe: false, paused: false });
  });

  it("speech: Ended --> [*]", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.done(T0 + 200_000));

    expect(round.state.speech).toBeNull();
    expect(round.state.speechIndex).toBe(1);
    expect(currentSlot(round.state)?.id).toBe("opp-1st");
    expect(phase(round.state, T0 + 210_000).phase).toBe("waiting");
    // An ended speech does not run again.
    rejected(round.debater("prop-1", { type: "START_SPEECH", slotId: "prop-1st" }, T0 + 210_000), "INVALID_COMMAND");
    rejected(round.admin({ type: "START_SPEECH", slotId: "prop-1st" }, T0 + 210_000), "INVALID_COMMAND");
    expect(round.state.speech).toBeNull();
  });

  it("speech: [*] --> entry", () => {
    // Start enters Running through the choice, with the settings copied from the config.
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const speech = speechOf(round.state);
    expect(speech.settings).toEqual({
      poiAllowed: true,
      limitMs: SPEECH_MS,
      usedBeforeMs: 0,
      openingProtectedMs: OPENING_MS,
      closingProtectedMs: CLOSING_MS,
      questionMs: QUESTION_MS,
      safeMs: S,
    });
    expect(speech.pausedByAdmin).toBe(false);
    expect(speech.safe).toBeNull();
    expect(speech.question).toBeNull();
    expect(speech.popups).toEqual({});
    expect(usedMs(speech, T0 + 1_000)).toBe(1_000);
    expect(["noPois", "openingProtected", "open"]).toContain(phase(round.state, T0).phase);
  });

  it("speech: entry --> NoPOIs: [POIs not allowed in this speech]", () => {
    const round = createRound();
    const replyAt = startSlot(round, "opp-reply", T0);
    expect(speechOf(round.state).settings.poiAllowed).toBe(false);

    // One no-POI phase from Start to the end: no protected, open or safe phases.
    for (const t of [replyAt, replyAt + 30_000, replyAt + 120_000, replyAt + REPLY_MS - 15_000]) {
      expect(phase(round.state, t), `at reply start + ${t - replyAt}`).toEqual({ phase: "noPois", safe: false, paused: false });
    }
    rejected(round.request("prop-2", replyAt + 120_000), "POI_NOT_ALLOWED");
  });

  it("speech: entry --> OpeningProtected: [opening protected time not used up]", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    expect(phase(round.state, T0)).toEqual({ phase: "openingProtected", safe: false, paused: false });
    rejected(round.request("opp-1", T0), "PROTECTED_TIME");
  });

  describe("speech: entry --> ClosingProtected: [time left at or below closing protected]", () => {
    it("individual mode: a speech no longer than closing protected time", () => {
      const round = createRound({ speechMs: CLOSING_MS });
      ok(round.start("prop-1st", T0));
      expect(phase(round.state, T0)).toEqual({ phase: "closingProtected", safe: false, paused: false });
      rejected(round.request("opp-1", T0), "PROTECTED_TIME");
    });

    it("interactive mode: a speaker who starts with 0:30 of the pool left, inside the pool's opening protected time", () => {
      // Closing protected time wins: the pool's opening protected time is not used up, but only 0:30 is left.
      const round = createRound({ timeMode: "interactive", teamPoolMs: OPENING_MS });
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + OPENING_MS - CLOSING_MS)); // 0:30 of the Proposition pool used, 0:30 left
      playSpeeches(round, ["opp-1st"], T0 + 40_000);

      const startAt = T0 + 60_000;
      ok(round.start("prop-2nd", startAt));
      expect(remainingMs(round.state, startAt)).toBe(CLOSING_MS);
      expect(phase(round.state, startAt)).toEqual({ phase: "closingProtected", safe: false, paused: false });
      rejected(round.request("opp-1", startAt), "PROTECTED_TIME");
    });
  });

  describe("speech: entry --> Free: [opening protected time used up or set to 0]", () => {
    it("interactive mode: the pool's opening protected time is used up", () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 100_000)); // 1:40 of the Proposition pool used
      playSpeeches(round, ["opp-1st"], T0 + 110_000);

      const startAt = T0 + 130_000;
      ok(round.start("prop-2nd", startAt));
      expect(remainingMs(round.state, startAt)).toBe(POOL_MS - 100_000);
      expect(phase(round.state, startAt)).toEqual({ phase: "open", safe: false, paused: false });
      ok(round.request("opp-1", startAt));
    });

    it("individual mode: opening protected time set to 0", () => {
      const round = createRound({ openingProtectedMs: 0 });
      ok(round.start("prop-1st", T0));
      expect(phase(round.state, T0)).toEqual({ phase: "open", safe: false, paused: false });
      ok(round.request("opp-1", T0));
    });
  });

  it("speech: OpeningProtected --> Free: opening time over", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    expect(phase(round.state, T0 + OPENING_MS - 1)).toEqual({ phase: "openingProtected", safe: false, paused: false });
    expect(phase(round.state, T0 + OPENING_MS)).toEqual({ phase: "open", safe: false, paused: false });
    ok(round.request("opp-1", T0 + OPENING_MS));
  });

  it("speech: OpeningProtected --> ClosingProtected: closing time reached first (short time left)", () => {
    const round = createRound({ speechMs: 80_000 }); // closing protected from 0:50, before opening ends at 1:00
    ok(round.start("prop-1st", T0));
    expect(phase(round.state, T0 + 49_999).phase).toBe("openingProtected");
    expect(phase(round.state, T0 + 50_000)).toEqual({ phase: "closingProtected", safe: false, paused: false });
    expect(phase(round.state, T0 + OPENING_MS).phase).toBe("closingProtected");
    rejected(round.request("opp-1", T0 + OPENING_MS), "PROTECTED_TIME");
  });

  describe("speech: Free --> Safe: decline or later", () => {
    it("decline", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "open", safe: false, paused: false });
      ok(round.decline("opp-1", T0 + 61_000));
      expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "open", safe: true, paused: false });
      expect(safeLeftMs(round.state, T0 + 61_000)).toBe(S);
    });

    it("later", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "open", safe: false, paused: false });
      ok(round.later("opp-1", T0 + 61_000));
      expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "open", safe: true, paused: false });
      expect(safeLeftMs(round.state, T0 + 61_000)).toBe(S);
    });
  });

  it("speech: Safe --> Free: safe time over", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    const declineAt = T0 + 61_000;
    ok(round.decline("opp-1", declineAt));

    expect(phase(round.state, declineAt + S - 1)).toEqual({ phase: "open", safe: true, paused: false });
    rejected(round.request("opp-2", declineAt + S - 1), "SAFE_TIME");
    expect(phase(round.state, declineAt + S)).toEqual({ phase: "open", safe: false, paused: false });
    expect(safeLeftMs(round.state, declineAt + S)).toBe(0);
    ok(round.request("opp-2", declineAt + S));
  });

  it("speech: Free --> Question: accept", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "open", safe: false, paused: false });
    ok(round.accept("opp-1", T0 + 61_000));
    expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "question", safe: false, paused: false });
    expect(questionLeftMs(round.state, T0 + 61_000)).toBe(QUESTION_MS);
  });

  it("speech: Safe --> Question: accept", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 60_500));
    ok(round.decline("opp-2", T0 + 61_000));
    expect(phase(round.state, T0 + 62_000)).toEqual({ phase: "open", safe: true, paused: false });
    ok(round.accept("opp-1", T0 + 62_000));
    expect(phase(round.state, T0 + 62_000)).toEqual({ phase: "question", safe: false, paused: false });
    expect(questionLeftMs(round.state, T0 + 62_000)).toBe(QUESTION_MS);
  });

  it("speech: Question --> Safe: question time over (clock resumes)", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.accept("opp-1", T0 + 65_000));
    const end = T0 + 65_000 + QUESTION_MS;
    expect(nextAutomatic(round.state)).toEqual({ type: "QUESTION_ENDED", at: end });

    const { events } = round.tick(end);
    expect(events).toEqual([expect.objectContaining({ type: "QUESTION_ENDED", at: end, by: AUTO })]);
    expect(phase(round.state, end)).toEqual({ phase: "open", safe: true, paused: false });
    expect(speechOf(round.state).question).toBeNull();
    expect(safeLeftMs(round.state, end)).toBe(S);
    expect(usedMs(speechOf(round.state), end + 5_000)).toBe(65_000 + 5_000);
  });

  it("speech: Free --> ClosingProtected: closing time reached, all popups cleared", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    expect(phase(round.state, closingAt - 1)).toEqual({ phase: "open", safe: false, paused: false });

    const { events } = round.tick(closingAt);
    expect(events).toEqual([expect.objectContaining({ type: "POPUPS_CLEARED", at: closingAt, by: AUTO })]);
    expect(phase(round.state, closingAt)).toEqual({ phase: "closingProtected", safe: false, paused: false });
    expect(speechOf(round.state).popups).toEqual({});
  });

  it("speech: Safe --> ClosingProtected: closing time reached, all popups cleared", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.later("opp-2", closingAt - 1_000)); // safe time runs past the start of closing protected time
    expect(phase(round.state, closingAt - 1)).toEqual({ phase: "open", safe: true, paused: false });

    const { events } = round.tick(closingAt);
    expect(events).toEqual([expect.objectContaining({ type: "POPUPS_CLEARED", at: closingAt, by: AUTO })]);
    expect(phase(round.state, closingAt)).toEqual({ phase: "closingProtected", safe: false, paused: false });
    expect(speechOf(round.state).popups).toEqual({});
  });

  describe("speech: note right of Paused", () => {
    it("Everything freezes: speaking clock, question time and safe time.", () => {
      // Safe time and the speaking clock.
      const safeRound = createRound();
      ok(safeRound.start("prop-1st", T0));
      ok(safeRound.request("opp-1", T0 + 60_000));
      ok(safeRound.decline("opp-1", T0 + 61_000));
      ok(safeRound.pause(T0 + 62_000));
      expect(nextAutomatic(safeRound.state)).toBeNull();
      for (const t of [T0 + 62_000, T0 + 100_000, T0 + 1_000_000]) {
        expect(remainingMs(safeRound.state, t)).toBe(SPEECH_MS - 62_000);
        expect(safeLeftMs(safeRound.state, t)).toBe(S - 1_000);
      }

      // Question time and the speaking clock.
      const questionRound = createRound();
      ok(questionRound.start("prop-1st", T0));
      ok(questionRound.request("opp-1", T0 + 60_000));
      ok(questionRound.accept("opp-1", T0 + 61_000));
      ok(questionRound.pause(T0 + 66_000));
      expect(nextAutomatic(questionRound.state)).toBeNull();
      expect(questionRound.tick(T0 + 1_000_000).events).toEqual([]);
      for (const t of [T0 + 66_000, T0 + 100_000, T0 + 1_000_000]) {
        expect(remainingMs(questionRound.state, t)).toBe(SPEECH_MS - 61_000);
        expect(questionLeftMs(questionRound.state, t)).toBe(QUESTION_MS - 5_000);
      }
    });

    it("Requests and answers are rejected with PAUSED.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.pause(T0 + 61_000));

      expect(canRequest(round.state, T0 + 62_000, "opp-2")).toEqual({ ok: false, reason: "PAUSED" });
      rejected(round.request("opp-2", T0 + 62_000), "PAUSED");
      expect(canAnswer(round.state, T0 + 62_000, "opp-1", "accept")).toEqual({ ok: false, reason: "PAUSED" });
      rejected(round.accept("opp-1", T0 + 62_000), "PAUSED");
      rejected(round.later("opp-1", T0 + 62_000), "PAUSED");
      rejected(round.decline("opp-1", T0 + 62_000), "PAUSED");
    });
  });

  describe("speech: note left of Running", () => {
    it("The speaking clock is paused only in Question.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      expect(usedAt(round.state, T0 + 30_000)).toBe(30_000); // OpeningProtected
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.request("opp-2", T0 + 61_000));
      expect(usedAt(round.state, T0 + 62_000)).toBe(62_000); // Free
      ok(round.decline("opp-2", T0 + 62_000));
      expect(phase(round.state, T0 + 63_000).safe).toBe(true);
      expect(usedAt(round.state, T0 + 63_000)).toBe(63_000); // Safe
      ok(round.accept("opp-1", T0 + 64_000));
      expect(usedAt(round.state, T0 + 70_000)).toBe(64_000); // Question: stopped
      expect(usedAt(round.state, T0 + 79_000)).toBe(64_000);
      expect(usedAt(round.state, T0 + 80_000)).toBe(65_000); // Safe again, running
      // Closing protected starts at 7:30 of speaking time: T0 + 450_000 + 15 s of question time.
      expect(phase(round.state, T0 + 470_000).phase).toBe("closingProtected");
      expect(usedAt(round.state, T0 + 470_000)).toBe(455_000); // ClosingProtected

      const reply = createRound();
      const replyAt = startSlot(reply, "opp-reply", T0);
      expect(phase(reply.state, replyAt + 30_000).phase).toBe("noPois");
      expect(usedAt(reply.state, replyAt + 30_000)).toBe(30_000); // NoPOIs
    });

    it("Closing protected can never start during Question.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.request("opp-2", T0 + 61_000));
      const acceptAt = T0 + SPEECH_MS - 40_000; // 0:40 left
      ok(round.accept("opp-1", acceptAt)); // question time until 0:40 left + 15 s
      const end = acceptAt + QUESTION_MS;

      // 7:30 after Start passes during the question, but only 7:20 has been spoken.
      expect(phase(round.state, closingAt).phase).toBe("question");
      expect(phase(round.state, end - 1).phase).toBe("question");
      expect(nextAutomatic(round.state)).toEqual({ type: "QUESTION_ENDED", at: end });
      expect(round.tick(end - 1).events).toEqual([]);
      expect(speechOf(round.state).popups).toEqual({ "opp-2": { status: "pending", requestedAt: T0 + 61_000 } });

      expect(round.tick(end).events).toEqual([expect.objectContaining({ type: "QUESTION_ENDED", at: end })]);
      expect(phase(round.state, end).phase).toBe("open");
      // The clock resumes with 0:40 left, so closing protected time starts 10 s later.
      expect(round.tick(end + 9_999).events).toEqual([]);
      expect(round.tick(end + 10_000).events).toEqual([
        expect.objectContaining({ type: "POPUPS_CLEARED", at: end + 10_000, by: AUTO }),
      ]);
      expect(phase(round.state, end + 10_000).phase).toBe("closingProtected");
    });

    it("In Question, the speaker's Done is rejected with QUESTION_ACTIVE.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.accept("opp-1", T0 + 61_000));
      expect(phase(round.state, T0 + 70_000).phase).toBe("question");
      rejected(round.done(T0 + 70_000), "QUESTION_ACTIVE");
      expect(phase(round.state, T0 + 70_000).phase).toBe("question");

      // From every other inner state, Done ends the speech.
      const others: [string, (r: Round) => number][] = [
        ["OpeningProtected", (r) => (ok(r.start("prop-1st", T0)), T0 + 30_000)],
        ["Free", (r) => (ok(r.start("prop-1st", T0)), T0 + 100_000)],
        ["Safe", (r) => {
          ok(r.start("prop-1st", T0));
          ok(r.request("opp-1", T0 + 60_000));
          ok(r.decline("opp-1", T0 + 61_000));
          return T0 + 62_000;
        }],
        ["ClosingProtected", (r) => (ok(r.start("prop-1st", T0)), T0 + SPEECH_MS - 20_000)],
        ["NoPOIs", (r) => startSlot(r, "opp-reply", T0) + 60_000],
      ];
      for (const [name, setup] of others) {
        const r = createRound();
        const at = setup(r);
        expect(r.done(at).rejection, name).toBeNull();
        expect(r.state.speech, name).toBeNull();
      }
    });
  });
});
