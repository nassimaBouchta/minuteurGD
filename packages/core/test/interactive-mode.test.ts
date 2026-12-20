// SPEC.md "Acceptance tests" › Interactive mode. Each team has a 28:00 pool.
import { describe, expect, it } from "vitest";
import { AUTO, canStart, currentSlot, phase, poolRemainingMs, remainingMs, replay, SLOT_IDS } from "../src/index.ts";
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

  it("The reply speech draws from the team pool and never has POIs: a config that allows them in a reply is rejected with `INVALID_COMMAND`.", () => {
    const round = createRound({ timeMode: "interactive" });
    const config = testConfig({ timeMode: "interactive" });
    const replyPois: DebateConfig = { ...config, speeches: config.speeches.map((s) => (s.id === "prop-reply" ? { ...s, poiAllowed: true } : s)) };
    rejected(round.admin({ type: "UPDATE_CONFIG", config: replyPois }, T0), "INVALID_COMMAND");
    const replyAt = startSlot(round, "opp-reply", T0); // each earlier speech used 10 s

    expect(speechOf(round.state).settings).toMatchObject({ poiAllowed: false, limitMs: POOL_MS, usedBeforeMs: 30_000 });
    expect(remainingMs(round.state, replyAt)).toBe(POOL_MS - 30_000);
    expect(phase(round.state, replyAt).phase).toBe("noPois");
    rejected(round.request("prop-2", replyAt + 120_000), "POI_NOT_ALLOWED");

    ok(round.done(replyAt + 60_000));
    expect(round.state.poolUsedMs.opp).toBe(90_000);
  });

  it("A pool size change for the other team during a speech leaves the speaker's clock alone; that team's next speech uses the new pool.", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    const newPool = 20 * 60_000;
    const config = testConfig({ timeMode: "interactive" });
    ok(round.admin({ type: "UPDATE_CONFIG", config: { ...config, teamPoolMs: { prop: POOL_MS, opp: newPool } } }, T0 + 60_000));

    const at = T0 + 120_000;
    expect(remainingMs(round.state, at)).toBe(26 * 60_000);
    expect(poolRemainingMs(round.state, "prop", at)).toBe(26 * 60_000); // the speaker's own clock
    expect(poolRemainingMs(round.state, "opp", at)).toBe(newPool);

    ok(round.done(T0 + 300_000));
    ok(round.start("opp-1st", T0 + 310_000));
    expect(speechOf(round.state).settings).toMatchObject({ limitMs: newPool, usedBeforeMs: 0 });
    expect(remainingMs(round.state, T0 + 310_000)).toBe(newPool);
  });

  it("In interactive mode, a change to the pool of the team that is speaking is rejected with `INVALID_COMMAND` until that speech ends.", () => {
    const round = createRound({ timeMode: "interactive" });
    const config = testConfig({ timeMode: "interactive" });
    const withPools = (prop: number, opp: number): DebateConfig => ({ ...config, teamPoolMs: { prop, opp } });
    ok(round.start("prop-1st", T0));

    rejected(round.admin({ type: "UPDATE_CONFIG", config: withPools(20 * 60_000, POOL_MS) }, T0 + 60_000), "INVALID_COMMAND");
    rejected(round.admin({ type: "UPDATE_CONFIG", config: withPools(30 * 60_000, POOL_MS) }, T0 + 61_000), "INVALID_COMMAND"); // raising too
    ok(round.pause(T0 + 62_000));
    rejected(round.admin({ type: "UPDATE_CONFIG", config: withPools(30 * 60_000, POOL_MS) }, T0 + 63_000), "INVALID_COMMAND"); // paused is still speaking
    ok(round.resume(T0 + 64_000));
    expect(round.state.config).toEqual(config);

    // Changes that leave the speaking team's pool alone are accepted.
    ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(POOL_MS, 20 * 60_000) }, T0 + 70_000));
    const renamed = { ...testConfig({ timeMode: "interactive", prop: { name: "Gov", speakers: ["Sarah", "Nadia", "Omar"] } }), teamPoolMs: { prop: POOL_MS, opp: 20 * 60_000 } };
    ok(round.admin({ type: "UPDATE_CONFIG", config: renamed }, T0 + 71_000));

    // Once the speech ends, the Proposition pool can change again.
    ok(round.done(T0 + 300_000));
    ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(20 * 60_000, 20 * 60_000) }, T0 + 310_000));
    expect(round.state.config?.teamPoolMs).toEqual({ prop: 20 * 60_000, opp: 20 * 60_000 });
  });

  describe("A speech that ends before 0:00 never skips speeches, even when an undo has left a team’s pool used up: that team’s next speech waits at 0:00 until the admin raises the pool.", () => {
    const withPools = (prop: number, opp: number): DebateConfig => ({ ...testConfig({ timeMode: "interactive" }), teamPoolMs: { prop, opp } });

    it("an undo brings a pool cut inside the speaker's own speech", () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 300_000)); // a mis-tap at 5:00
      ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(360_000, POOL_MS) }, T0 + 310_000)); // 6:00: prop is not speaking
      ok(round.undo(T0 + 320_000)); // cancels the Done: prop-1st runs again with the 28:00 it started with
      expect(remainingMs(round.state, T0 + 390_000)).toBe(POOL_MS - 390_000);
      rejected(round.admin({ type: "UPDATE_CONFIG", config: withPools(POOL_MS, POOL_MS) }, T0 + 400_000), "INVALID_COMMAND"); // locked

      ok(round.done(T0 + 420_000)); // 7:00 used, 21:00 still on the speaker's clock
      expect(round.state.skipped).toEqual([]);
      expect(currentSlot(round.state)?.id).toBe("opp-1st");

      const t = playSpeeches(round, ["opp-1st"], T0 + 430_000);
      expect(currentSlot(round.state)?.id).toBe("prop-2nd");
      expect(remainingMs(round.state, t)).toBe(0); // 7:00 used of a 6:00 pool: it waits at 0:00
      ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(POOL_MS, POOL_MS) }, t));
      expect(remainingMs(round.state, t)).toBe(POOL_MS - 420_000);
      expect(replay(round.log)).toEqual(round.state);
    });

    it("another team's speech end does not skip a team whose pool an undo has left used up", () => {
      const round = createRound({ timeMode: "interactive" });
      const oppReplyAt = playSpeeches(round, SLOT_IDS.slice(0, 6), T0); // 10 s each: each team has used 0:30
      ok(round.start("opp-reply", oppReplyAt));
      ok(round.done(oppReplyAt + 10_000)); // the Opposition has used 0:40 and has no speech left
      ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(POOL_MS, 20_000) }, oppReplyAt + 20_000));
      // Undo back into the 3rd Proposition speech: the reply's Done and Start, then the 3rd Opposition's, then the 3rd Proposition's Done.
      for (let i = 0; i < 5; i++) ok(round.undo(oppReplyAt + 30_000 + i * 1_000));
      expect(speechOf(round.state).slotId).toBe("prop-3rd");
      expect(round.state.poolUsedMs.opp).toBe(20_000); // a 0:20 pool used up, with two speeches still to give

      ok(round.debater("prop-3", { type: "END_SPEECH", slotId: "prop-3rd" }, oppReplyAt + 40_000));
      expect(round.state.skipped).toEqual([]);
      expect(currentSlot(round.state)?.id).toBe("opp-3rd");
      expect(remainingMs(round.state, oppReplyAt + 40_000)).toBe(0);
      expect(replay(round.log)).toEqual(round.state);
    });

    it("a speech that reaches 0:00 still skips its own team's remaining speeches, and only those", () => {
      const { round } = propEmptiesItsPool();
      expect(round.state.skipped).toEqual(["prop-2nd", "prop-3rd", "prop-reply"]);
      expect(currentSlot(round.state)?.id).toBe("opp-1st");
    });
  });

  describe("Start on a speech whose team’s pool is used up is rejected with `POOL_EMPTY`, and `canStart` gives that reason, until the admin raises the pool.", () => {
    const withPools = (prop: number, opp: number): DebateConfig => ({ ...testConfig({ timeMode: "interactive" }), teamPoolMs: { prop, opp } });

    /** An undo leaves the Proposition with 7:00 used of a 6:00 pool; prop-2nd (prop-2) is next. */
    function propPoolUsedUp(): { round: Round; t: number } {
      const round = createRound({ timeMode: "interactive" });
      expect(canStart(round.state, T0)).toEqual({ ok: true });
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 300_000));
      ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(360_000, POOL_MS) }, T0 + 310_000));
      ok(round.undo(T0 + 320_000));
      ok(round.done(T0 + 420_000));
      const t = playSpeeches(round, ["opp-1st"], T0 + 430_000);
      expect(currentSlot(round.state)?.id).toBe("prop-2nd");
      expect(remainingMs(round.state, t)).toBe(0);
      return { round, t };
    }

    it("both the speaker's Start and the admin's are rejected, and raising the pool lets the speech start", () => {
      const { round, t } = propPoolUsedUp();
      expect(canStart(round.state, t)).toEqual({ ok: false, reason: "POOL_EMPTY" });
      const version = round.state.version;
      rejected(round.start("prop-2nd", t), "POOL_EMPTY");
      rejected(round.adminStart("prop-2nd", t + 1_000), "POOL_EMPTY");
      expect(round.state.version).toBe(version);
      expect(round.tick(t + 60_000).events).toEqual([]); // it waits: nothing ends or skips it

      ok(round.admin({ type: "UPDATE_CONFIG", config: withPools(POOL_MS, POOL_MS) }, t + 70_000));
      expect(canStart(round.state, t + 70_000)).toEqual({ ok: true });
      ok(round.start("prop-2nd", t + 80_000));
      expect(remainingMs(round.state, t + 80_000)).toBe(POOL_MS - 420_000);
    });

    it("a wrong speech gets INVALID_COMMAND and another debater gets NOT_SPEAKER before POOL_EMPTY", () => {
      const { round, t } = propPoolUsedUp();
      rejected(round.adminStart("prop-3rd", t), "INVALID_COMMAND");
      rejected(round.debater("prop-1", { type: "START_SPEECH", slotId: "prop-2nd" }, t), "NOT_SPEAKER");
      rejected(round.start("prop-2nd", t), "POOL_EMPTY");
    });
  });

  describe("A settings change that leaves a team’s pool at or below what the team has already used, while it still has a speech to give, is rejected with `INVALID_COMMAND`.", () => {
    const pools = (prop: number, base: DebateConfig = testConfig({ timeMode: "interactive" })): DebateConfig => ({
      ...base,
      teamPoolMs: { prop, opp: POOL_MS },
    });
    const update = (round: Round, config: DebateConfig, now: number) => round.admin({ type: "UPDATE_CONFIG", config }, now);
    const oppPool = (opp: number): DebateConfig => ({ ...testConfig({ timeMode: "interactive" }), teamPoolMs: { prop: POOL_MS, opp } });

    /**
     * Six 10 s speeches (each team uses 0:30), then the Opposition reply ends with Done after 0:10. The admin cuts the
     * Opposition pool to 0:20, accepted because it has no speech left to give. Undoing the Done and then the Start
     * replays that change before the reply, which leaves the reply waiting with an empty pool.
     */
    function oppReplyWithEmptyPool(): { round: Round; oppReplyAt: number } {
      const round = createRound({ timeMode: "interactive" });
      const oppReplyAt = playSpeeches(round, SLOT_IDS.slice(0, 6), T0);
      ok(round.start("opp-reply", oppReplyAt));
      ok(round.done(oppReplyAt + 10_000));
      ok(update(round, oppPool(20_000), oppReplyAt + 20_000));
      ok(round.undo(oppReplyAt + 30_000)); // cancels the Done: the reply runs again
      ok(round.undo(oppReplyAt + 40_000)); // cancels its Start: the change now applies before the reply
      return { round, oppReplyAt };
    }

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

    it("a team with no speech left to give is not checked", () => {
      const { round, endAt } = propEmptiesItsPool(); // the Proposition's other speeches are skipped
      ok(update(round, pools(POOL_MS - 60_000), endAt + 5_000));
      expect(round.state.skipped).toEqual(["prop-2nd", "prop-3rd", "prop-reply"]);
    });

    describe("A settings change never skips a speech, even when an undo replays it against an earlier state: a speech whose team’s pool is empty waits, showing 0:00, until the admin raises the pool.", () => {
      it("an undo cannot turn an accepted change into a skip behind the current position", () => {
        const { round, oppReplyAt } = oppReplyWithEmptyPool();
        expect(round.state.skipped).toEqual([]);
        expect(currentSlot(round.state)?.id).toBe("opp-reply");
        expect(remainingMs(round.state, oppReplyAt + 40_000)).toBe(0);

        ok(update(round, oppPool(POOL_MS), oppReplyAt + 50_000));
        expect(remainingMs(round.state, oppReplyAt + 50_000)).toBe(POOL_MS - 30_000);
        expect(replay(round.log)).toEqual(round.state);
      });
    });

    it("a change that does not set a team's pool does not check it", () => {
      const { round, oppReplyAt } = oppReplyWithEmptyPool(); // 0:20 of pool, 0:30 used, the reply still to give
      const renamed = { ...testConfig({ timeMode: "interactive", opp: { name: "Opp", speakers: ["Ali", "Lina", "Karim"] } }), teamPoolMs: { prop: POOL_MS, opp: 20_000 } };
      ok(update(round, renamed, oppReplyAt + 50_000));
      expect(round.state.config?.teams.opp.name).toBe("Opp");
      rejected(update(round, oppPool(25_000), oppReplyAt + 60_000), "INVALID_COMMAND"); // setting it is checked
    });
  });
});
