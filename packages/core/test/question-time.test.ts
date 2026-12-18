// SPEC.md "Acceptance tests" › Question time and clock.
import { describe, expect, it } from "vitest";
import { AUTO, currentSlot, initialState, nextAutomatic, phase, poolRemainingMs, remainingMs, safeLeftMs, SLOT_IDS, usedMs } from "../src/index.ts";
import { createRound, ok, playSpeeches, POOL_MS, QUESTION_MS, REPLY_MS, S, SPEECH_MS, speechOf, T0, usedAt } from "./helpers.ts";

describe("Question time and clock", () => {
  it("Time used does not grow during question time.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.accept("opp-1", T0 + 65_000)); // question time until T0 + 80_000

    for (const t of [T0 + 65_000, T0 + 70_000, T0 + 79_999]) {
      expect(usedAt(round.state, t), `at T0 + ${t - T0}`).toBe(65_000);
      expect(remainingMs(round.state, t), `at T0 + ${t - T0}`).toBe(SPEECH_MS - 65_000);
    }
  });

  it("At question end the clock resumes and S of safe time starts at the question’s end.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    const acceptAt = T0 + 65_000;
    ok(round.accept("opp-1", acceptAt));
    const end = acceptAt + QUESTION_MS;

    const { events } = round.tick(end + 2_000); // the timer fires 2 s late
    expect(events).toEqual([expect.objectContaining({ type: "QUESTION_ENDED", at: end, by: AUTO })]);
    const speech = speechOf(round.state);
    expect(speech.question).toBeNull();
    expect(speech.safe).toEqual({ remainingMs: S, since: end });
    expect(speech.clock.runningSince).not.toBeNull();
    expect(usedMs(speech, end + 2_000)).toBe(65_000 + 2_000);
    expect(safeLeftMs(round.state, end + 2_000)).toBe(S - 2_000);
    expect(phase(round.state, end + 2_000)).toEqual({ phase: "open", safe: true, paused: false });
  });

  it("Question time is not charged to either team pool in interactive mode.", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.accept("opp-1", T0 + 65_000)); // question time until T0 + 80_000

    expect(poolRemainingMs(round.state, "prop", T0 + 75_000)).toBe(POOL_MS - 65_000);
    expect(poolRemainingMs(round.state, "opp", T0 + 75_000)).toBe(POOL_MS);

    ok(round.done(T0 + 100_000)); // 65 s + 20 s of speaking time
    expect(round.state.poolUsedMs).toEqual({ prop: 85_000, opp: 0 });
    expect(poolRemainingMs(round.state, "prop", T0 + 100_000)).toBe(POOL_MS - 85_000);
    expect(poolRemainingMs(round.state, "opp", T0 + 100_000)).toBe(POOL_MS);
  });

  describe("Between speeches, the clock shows the time the next speech will have: its length in individual mode, or what is left of its team’s pool in interactive mode.", () => {
    it("individual mode: the next speech's own length", () => {
      const round = createRound();
      expect(remainingMs(round.state, T0)).toBe(SPEECH_MS); // before the first speech
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 100_000)); // 6:20 left unused
      expect(phase(round.state, T0 + 110_000).phase).toBe("waiting");
      expect(remainingMs(round.state, T0 + 110_000)).toBe(SPEECH_MS);

      const t = playSpeeches(round, SLOT_IDS.slice(1, 6), T0 + 200_000);
      expect(currentSlot(round.state)?.id).toBe("opp-reply");
      expect(remainingMs(round.state, t)).toBe(REPLY_MS);
    });

    it("interactive mode: what is left of the next speaker's team pool, frozen while waiting", () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 300_000)); // 5:00 of the Proposition pool used
      const t = playSpeeches(round, ["opp-1st"], T0 + 310_000, 60_000);
      expect(currentSlot(round.state)?.id).toBe("prop-2nd");
      expect(remainingMs(round.state, t)).toBe(POOL_MS - 300_000);
      expect(remainingMs(round.state, t + 600_000)).toBe(POOL_MS - 300_000);
    });

    it("0 before the round is created and once it is finished", () => {
      expect(remainingMs(initialState(), T0)).toBe(0);
      const round = createRound();
      const t = playSpeeches(round, SLOT_IDS, T0);
      expect(round.state.finished).toBe(true);
      expect(remainingMs(round.state, t)).toBe(0);
    });
  });

  it("With one accepted POI, an 8:00 speech ends after exactly 8:00 of speaking time, which is 8:15 after Start in authority time: question time is never charged to the speaker.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.accept("opp-1", T0 + 65_000)); // 15 s of question time, until T0 + 80_000

    // 8:00 after Start, nothing ends: only the question's end was due.
    const at800 = round.tick(T0 + SPEECH_MS);
    expect(at800.events.map((e) => e.type)).toEqual(["QUESTION_ENDED"]);
    expect(at800.events.filter((e) => e.type === "SPEECH_ENDED")).toEqual([]);
    expect(round.state.speech).not.toBeNull();
    expect(usedAt(round.state, T0 + SPEECH_MS)).toBe(SPEECH_MS - QUESTION_MS);
    expect(nextAutomatic(round.state)).toEqual({ type: "SPEECH_ENDED", at: T0 + 495_000 });

    // Speaking time charged when the speech ends: exactly 8:00.
    expect(usedMs(speechOf(round.state), T0 + 495_000 - 1)).toBe(SPEECH_MS - 1);
    expect(usedMs(speechOf(round.state), T0 + 495_000)).toBe(SPEECH_MS);

    // 8:15 after Start in authority time, the speech ends automatically.
    const at815 = round.tick(T0 + 495_000);
    expect(at815.events).toEqual([
      expect.objectContaining({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 495_000, by: AUTO }),
    ]);
    expect(round.state.speech).toBeNull();
  });
});
