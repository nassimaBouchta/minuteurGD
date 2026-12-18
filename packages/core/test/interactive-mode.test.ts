// SPEC.md "Acceptance tests" › Interactive mode. Each team has a 28:00 pool.
import { describe, expect, it } from "vitest";
import { AUTO, currentSlot, phase, poolRemainingMs, remainingMs, replay, SLOT_IDS } from "../src/index.ts";
import type { DebateConfig } from "../src/index.ts";
import { createRound, ok, playSpeeches, POOL_MS, rejected, speechOf, startSlot, T0, testConfig } from "./helpers.ts";
import type { Round } from "./helpers.ts";

/** prop-1st (prop-1) starts at T0 and runs until the whole Proposition pool is used. */
function propEmptiesItsPool(): { round: Round; endAt: number } {
  const round = createRound({ timeMode: "interactive" });
  ok(round.start("prop-1st", T0));
  const endAt = T0 + POOL_MS;
  const { events } = round.tick(endAt);
  expect(events).toEqual([expect.objectContaining({ type: "SPEECH_ENDED", slotId: "prop-1st", at: endAt, by: AUTO })]);
  return { round, endAt };
}

describe("Interactive mode", () => {
  it("Speakers draw from their team’s pool in the fixed order.", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    expect(remainingMs(round.state, T0)).toBe(POOL_MS);
    ok(round.done(T0 + 300_000)); // 5:00
    expect(round.state.poolUsedMs).toEqual({ prop: 300_000, opp: 0 });
    expect(currentSlot(round.state)?.id).toBe("opp-1st");

    ok(round.start("opp-1st", T0 + 310_000));
    expect(remainingMs(round.state, T0 + 310_000)).toBe(POOL_MS);
    ok(round.done(T0 + 670_000)); // 6:00
    expect(round.state.poolUsedMs).toEqual({ prop: 300_000, opp: 360_000 });
    expect(currentSlot(round.state)?.id).toBe("prop-2nd");

    const startAt = T0 + 680_000;
    ok(round.start("prop-2nd", startAt));
    expect(speechOf(round.state).settings).toMatchObject({ limitMs: POOL_MS, usedBeforeMs: 300_000 });
    expect(remainingMs(round.state, startAt)).toBe(POOL_MS - 300_000);
    expect(remainingMs(round.state, startAt + 60_000)).toBe(POOL_MS - 360_000);
    expect(poolRemainingMs(round.state, "prop", startAt + 60_000)).toBe(POOL_MS - 360_000);
    ok(round.done(startAt + 240_000)); // 4:00
    expect(round.state.poolUsedMs).toEqual({ prop: 540_000, opp: 360_000 });
    expect(currentSlot(round.state)?.id).toBe("opp-2nd");
  });

  it("If a speaker empties the pool, the team’s remaining speeches are skipped, including its reply.", () => {
    const { round, endAt } = propEmptiesItsPool();
    expect(round.state.poolUsedMs.prop).toBe(POOL_MS);
    expect(poolRemainingMs(round.state, "prop", endAt)).toBe(0);
    expect(currentSlot(round.state)?.id).toBe("opp-1st");

    let t = playSpeeches(round, ["opp-1st"], endAt + 10_000);
    expect(currentSlot(round.state)?.id).toBe("opp-2nd"); // prop-2nd is skipped
    rejected(round.debater("prop-2", { type: "START_SPEECH", slotId: "prop-2nd" }, t), "INVALID_COMMAND");
    rejected(round.admin({ type: "START_SPEECH", slotId: "prop-2nd" }, t), "INVALID_COMMAND");

    t = playSpeeches(round, ["opp-2nd"], t);
    expect(currentSlot(round.state)?.id).toBe("opp-3rd"); // prop-3rd is skipped
    t = playSpeeches(round, ["opp-3rd"], t);
    expect(currentSlot(round.state)?.id).toBe("opp-reply");
    playSpeeches(round, ["opp-reply"], t);

    // prop-reply is skipped too, so the round is over.
    expect(round.state.finished).toBe(true);
    expect([...round.state.skipped].sort()).toEqual(["prop-2nd", "prop-3rd", "prop-reply"]);
  });

  it("The other team’s pool is unaffected.", () => {
    const { round, endAt } = propEmptiesItsPool();
    expect(round.state.poolUsedMs.opp).toBe(0);
    expect(poolRemainingMs(round.state, "opp", endAt)).toBe(POOL_MS);

    ok(round.start("opp-1st", endAt + 10_000));
    expect(remainingMs(round.state, endAt + 10_000)).toBe(POOL_MS);
  });

  it("Opening protected time covers the first 60 s of the team’s pool: a speaker who starts after 40 s of the pool are used gets 20 s, and one who starts after 60 s gets none.", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    ok(round.done(T0 + 40_000)); // 40 s of the Proposition pool used
    playSpeeches(round, ["opp-1st"], T0 + 50_000);

    const second = T0 + 70_000;
    ok(round.start("prop-2nd", second));
    expect(phase(round.state, second).phase).toBe("openingProtected");
    rejected(round.request("opp-1", second + 19_000), "PROTECTED_TIME");
    ok(round.request("opp-1", second + 20_000)); // 20 s of opening protected time, no more
    ok(round.done(second + 20_000)); // 60 s of the pool used
    playSpeeches(round, ["opp-2nd"], T0 + 100_000);

    const third = T0 + 120_000;
    ok(round.start("prop-3rd", third));
    expect(phase(round.state, third)).toEqual({ phase: "open", safe: false, paused: false });
    ok(round.request("opp-1", third));
  });

  it("Closing protected time is the last 30 s of the team’s pool.", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    // 7:30 into the first speech: closing protected in an 8:00 individual speech, open time here.
    ok(round.request("opp-1", T0 + 450_000));
    ok(round.done(T0 + POOL_MS - 100_000)); // 1:40 of the pool left
    playSpeeches(round, ["opp-1st"], T0 + POOL_MS - 90_000);

    const startAt = T0 + POOL_MS - 70_000;
    ok(round.start("prop-2nd", startAt));
    expect(remainingMs(round.state, startAt)).toBe(100_000);
    ok(round.request("opp-1", startAt + 69_000)); // 0:31 of the pool left
    expect(phase(round.state, startAt + 69_999).phase).toBe("open");

    expect(phase(round.state, startAt + 70_000).phase).toBe("closingProtected"); // 0:30 left
    const { events } = round.tick(startAt + 70_000);
    expect(events).toEqual([expect.objectContaining({ type: "POPUPS_CLEARED", at: startAt + 70_000, by: AUTO })]);
    rejected(round.request("opp-2", startAt + 70_000), "PROTECTED_TIME");
  });

  it("The reply speech draws from the team pool and has POIs off by default.", () => {
    const round = createRound({ timeMode: "interactive" });
    const replyAt = startSlot(round, "opp-reply", T0); // each earlier speech used 10 s

    expect(speechOf(round.state).settings).toMatchObject({ poiAllowed: false, limitMs: POOL_MS, usedBeforeMs: 30_000 });
    expect(remainingMs(round.state, replyAt)).toBe(POOL_MS - 30_000);
    expect(phase(round.state, replyAt).phase).toBe("noPois");
    rejected(round.request("prop-2", replyAt + 120_000), "POI_NOT_ALLOWED");

    ok(round.done(replyAt + 60_000));
    expect(round.state.poolUsedMs.opp).toBe(90_000);
  });

  it("A pool size change during a team’s speech changes nothing in that speech, so the team’s pool left stays equal to the speaker’s clock; the next speech uses the new pool.", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    const newPool = 20 * 60_000;
    const config = testConfig({ timeMode: "interactive" });
    ok(round.admin({ type: "UPDATE_CONFIG", config: { ...config, teamPoolMs: { prop: newPool, opp: POOL_MS } } }, T0 + 60_000));

    // The running speech keeps the 28:00 pool it started with.
    expect(speechOf(round.state).settings.limitMs).toBe(POOL_MS);
    const at = T0 + 120_000;
    expect(remainingMs(round.state, at)).toBe(26 * 60_000);
    expect(poolRemainingMs(round.state, "prop", at)).toBe(26 * 60_000);
    expect(poolRemainingMs(round.state, "opp", at)).toBe(POOL_MS);

    ok(round.done(T0 + 300_000)); // 5:00 of the pool used
    expect(round.state.poolUsedMs.prop).toBe(300_000);
    playSpeeches(round, ["opp-1st"], T0 + 310_000);

    // The next Proposition speech draws from the new 20:00 pool.
    const next = T0 + 330_000;
    ok(round.start("prop-2nd", next));
    expect(speechOf(round.state).settings).toMatchObject({ limitMs: newPool, usedBeforeMs: 300_000 });
    expect(remainingMs(round.state, next)).toBe(newPool - 300_000);
    expect(poolRemainingMs(round.state, "prop", next)).toBe(newPool - 300_000);
    expect(poolRemainingMs(round.state, "prop", next + 60_000)).toBe(remainingMs(round.state, next + 60_000));
  });

  describe("A settings change that leaves a team’s pool at or below what the team has already used, while it still has a speech to give, is rejected with `INVALID_COMMAND`.", () => {
    const pools = (prop: number, base: DebateConfig = testConfig({ timeMode: "interactive" })): DebateConfig => ({
      ...base,
      teamPoolMs: { prop, opp: POOL_MS },
    });
    const update = (round: Round, config: DebateConfig, now: number) => round.admin({ type: "UPDATE_CONFIG", config }, now);

    it("waiting for the Proposition reply: the change cannot skip it and finish the round", () => {
      const round = createRound({ timeMode: "interactive" });
      const t = playSpeeches(round, SLOT_IDS.slice(0, 7), T0); // three 10 s Proposition speeches
      expect(currentSlot(round.state)?.id).toBe("prop-reply");
      expect(round.state.poolUsedMs.prop).toBe(30_000);

      rejected(update(round, pools(30_000), t), "INVALID_COMMAND");
      rejected(update(round, pools(20_000), t), "INVALID_COMMAND");
      expect(round.state.finished).toBe(false);
      expect(currentSlot(round.state)?.id).toBe("prop-reply");

      ok(update(round, pools(30_001), t));
      expect(remainingMs(round.state, t)).toBe(1);
    });

    it("the running speech's time so far counts as used", () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      const t = T0 + 300_000; // 5:00 of the Proposition pool used
      rejected(update(round, pools(300_000), t), "INVALID_COMMAND");
      ok(update(round, pools(300_001), t));

      // It counts toward the speaking team only: the Opposition has used nothing.
      const oppPool: DebateConfig = { ...testConfig({ timeMode: "interactive" }), teamPoolMs: { prop: 300_001, opp: 240_000 } };
      ok(update(round, oppPool, t + 1_000));
    });

    it("a team with no speech left to give is not checked", () => {
      const { round, endAt } = propEmptiesItsPool(); // the Proposition's other speeches are skipped
      ok(update(round, pools(POOL_MS - 60_000), endAt + 5_000));
      expect(round.state.skipped).toEqual(["prop-2nd", "prop-3rd", "prop-reply"]);
    });

    describe("A settings change never skips a speech, even when an undo replays it against an earlier state: a speech whose team’s pool is empty waits, showing 0:00, until the admin raises the pool.", () => {
      it("an undo cannot turn an accepted change into a skip that finishes the round", () => {
        // Six 10 s speeches: each team has used 0:30. The Opposition reply then runs to 0:00.
        const round = createRound({ timeMode: "interactive" });
        const oppReplyAt = playSpeeches(round, SLOT_IDS.slice(0, 6), T0);
        ok(round.start("opp-reply", oppReplyAt));
        const propReplyAt = oppReplyAt + POOL_MS; // the Opposition pool ran out 30 s before this
        round.tick(propReplyAt);
        expect(currentSlot(round.state)?.id).toBe("prop-reply");

        // During its last speech, the Proposition has no speech left to give, so its pool is not checked.
        ok(round.start("prop-reply", propReplyAt));
        ok(update(round, pools(30_000), propReplyAt + 10_000)); // what the Proposition used before the reply
        ok(round.undo(propReplyAt + 20_000)); // cancels the reply's Start: the change now applies before the reply

        expect(round.state.finished).toBe(false);
        expect(round.state.skipped).toEqual([]);
        expect(currentSlot(round.state)?.id).toBe("prop-reply");
        expect(remainingMs(round.state, propReplyAt + 20_000)).toBe(0); // no pool left: it waits, showing 0:00
        rejected(round.undo(propReplyAt + 25_000), "NOTHING_TO_UNDO"); // the Opposition reply ended at 0:00

        // Raising the pool brings the reply back.
        ok(update(round, pools(POOL_MS), propReplyAt + 30_000));
        ok(round.start("prop-reply", propReplyAt + 40_000));
        expect(remainingMs(round.state, propReplyAt + 40_000)).toBe(POOL_MS - 30_000);
        expect(replay(round.log)).toEqual(round.state);
      });

      it("an undo cannot turn an accepted change into a skip behind the current position", () => {
        const round = createRound({ timeMode: "interactive" });
        const oppReplyAt = playSpeeches(round, SLOT_IDS.slice(0, 6), T0); // each team has used 0:30
        ok(round.start("opp-reply", oppReplyAt));
        ok(round.done(oppReplyAt + 10_000)); // the Opposition has used 0:40 and has no speech left
        const oppPool = (opp: number): DebateConfig => ({ ...testConfig({ timeMode: "interactive" }), teamPoolMs: { prop: POOL_MS, opp } });
        ok(update(round, oppPool(20_000), oppReplyAt + 20_000));
        ok(round.undo(oppReplyAt + 30_000)); // cancels the Done: the reply runs again
        ok(round.undo(oppReplyAt + 40_000)); // cancels its Start: the change now applies before the reply

        expect(round.state.skipped).toEqual([]);
        expect(currentSlot(round.state)?.id).toBe("opp-reply");
        expect(remainingMs(round.state, oppReplyAt + 40_000)).toBe(0);

        ok(update(round, oppPool(POOL_MS), oppReplyAt + 50_000));
        expect(remainingMs(round.state, oppReplyAt + 50_000)).toBe(POOL_MS - 30_000);
        expect(replay(round.log)).toEqual(round.state);
      });
    });

    it("a change that does not set a team's pool does not check it", () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      ok(update(round, pools(360_000), T0 + 300_000)); // 6:00, with 5:00 used; this speech keeps 28:00
      const renamed = pools(360_000, testConfig({ timeMode: "interactive", prop: { name: "Gov", speakers: ["Sarah", "Nadia", "Omar"] } }));
      ok(update(round, renamed, T0 + 420_000)); // 7:00 used: a name change is still accepted
      expect(round.state.config?.teams.prop.name).toBe("Gov");
    });
  });
});
