// canUpdateConfig and settingsLocks: the checks the admin's settings form
// shares with the authority (SPEC.md, Debate setup). The rules themselves are
// tested through UPDATE_CONFIG in the acceptance tests; these tests check that
// the two exports give the same answers as the authority.
import { describe, expect, it } from "vitest";
import { canUpdateConfig, handle, settingsLocks, SLOT_IDS } from "../src/index.ts";
import type { DebateConfig, TeamSide } from "../src/index.ts";
import { createRound, ok, POOL_MS, SPEECH_MS, startSlot, T0 } from "./helpers.ts";
import type { Round } from "./helpers.ts";

// ─── Config changes ──────────────────────────────────────────────────────────

const renamed = (c: DebateConfig): DebateConfig => ({ ...c, teams: { ...c.teams, prop: { ...c.teams.prop, name: "Renamed" } } });

const otherMode = (c: DebateConfig): DebateConfig =>
  c.timeMode === "individual"
    ? { ...c, timeMode: "interactive", teamPoolMs: { prop: POOL_MS, opp: POOL_MS } }
    : { ...c, timeMode: "individual" };

const withPool = (c: DebateConfig, team: TeamSide, ms: number): DebateConfig => ({
  ...c,
  teamPoolMs: { ...(c.teamPoolMs ?? { prop: POOL_MS, opp: POOL_MS }), [team]: ms },
});

const withSpeaker = (c: DebateConfig, slotId: string, speakerId: string): DebateConfig => ({
  ...c,
  speeches: c.speeches.map((s) => (s.id === slotId ? { ...s, speakerId } : s)),
});

/** The authority's answer to UPDATE_CONFIG at `now`, without keeping the result. */
function authorityAnswer(round: Round, now: number, next: DebateConfig) {
  return handle(round.authority, { from: { role: "admin" }, command: { type: "UPDATE_CONFIG", config: next } }, now).rejection;
}

function formAnswer(round: Round, now: number, next: DebateConfig) {
  const check = canUpdateConfig(round.state, now, next);
  return check.ok ? null : check.reason;
}

// ─── Scenarios ───────────────────────────────────────────────────────────────

interface Scenario {
  name: string;
  build: () => { round: Round; now: number };
}

const scenarios: Scenario[] = [
  { name: "before the first speech, individual mode", build: () => ({ round: createRound(), now: T0 }) },
  { name: "before the first speech, interactive mode", build: () => ({ round: createRound({ timeMode: "interactive" }), now: T0 }) },
  {
    name: "during the first speech, interactive mode",
    build: () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      return { round, now: T0 + 90_000 };
    },
  },
  {
    name: "while the first speech is paused, interactive mode",
    build: () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      ok(round.pause(T0 + 90_000));
      return { round, now: T0 + 120_000 };
    },
  },
  {
    name: "between speeches, interactive mode",
    build: () => {
      const round = createRound({ timeMode: "interactive" });
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 300_000));
      return { round, now: T0 + 310_000 };
    },
  },
  {
    name: "during the Proposition reply, interactive mode",
    build: () => {
      const round = createRound({ timeMode: "interactive" });
      const startAt = startSlot(round, "prop-reply", T0);
      return { round, now: startAt + 30_000 };
    },
  },
  {
    name: "after the round is finished",
    build: () => {
      const round = createRound();
      const startAt = startSlot(round, "prop-reply", T0);
      ok(round.done(startAt + 30_000));
      return { round, now: startAt + 40_000 };
    },
  },
];

function changes(config: DebateConfig, round: Round): [string, DebateConfig][] {
  const used = round.state.poolUsedMs;
  return [
    ["unchanged", config],
    ["a team renamed", renamed(config)],
    ["the time mode switched", otherMode(config)],
    ["the Proposition pool raised", withPool(config, "prop", (config.teamPoolMs?.prop ?? POOL_MS) + 60_000)],
    ["the Opposition pool raised", withPool(config, "opp", (config.teamPoolMs?.opp ?? POOL_MS) + 60_000)],
    ["the Proposition pool cut to what it has used", withPool(config, "prop", Math.max(1, used.prop))],
    ["the Opposition pool cut to what it has used", withPool(config, "opp", Math.max(1, used.opp))],
    ["the Opposition reply given by its 2nd speaker", withSpeaker(config, "opp-reply", "opp-2")],
    ["the Proposition reply given by its 2nd speaker", withSpeaker(config, "prop-reply", "prop-2")],
    // Well-formed but invalid: an empty team name passes the message schema, so
    // the authority checks the round's state first, as canUpdateConfig does.
    ["a team name left empty", { ...config, teams: { ...config.teams, opp: { ...config.teams.opp, name: " " } } }],
  ];
}

describe("canUpdateConfig", () => {
  for (const scenario of scenarios) {
    it(`gives the authority's answer to UPDATE_CONFIG ${scenario.name}`, () => {
      const { round, now } = scenario.build();
      const config = round.config;
      for (const [label, next] of changes(config, round)) {
        expect(formAnswer(round, now, next), label).toBe(authorityAnswer(round, now, next));
      }
    });
  }

  it("rejects any change before the round is created with INVALID_COMMAND", () => {
    const round = createRound();
    const fresh = { ...round.state, config: null };
    expect(canUpdateConfig(fresh, T0, round.config)).toEqual({ ok: false, reason: "INVALID_COMMAND" });
  });

  it("rejects any change once the round is finished with ROUND_FINISHED, even the current config", () => {
    const { round, now } = scenarios[scenarios.length - 1]!.build();
    expect(round.state.finished).toBe(true);
    expect(canUpdateConfig(round.state, now, round.config)).toEqual({ ok: false, reason: "ROUND_FINISHED" });
  });

  it("accepts the current config while the round runs, so the settings form can open", () => {
    for (const scenario of scenarios.slice(0, -1)) {
      const { round, now } = scenario.build();
      expect(canUpdateConfig(round.state, now, round.config), scenario.name).toEqual({ ok: true });
    }
  });
});

describe("settingsLocks", () => {
  it("locks nothing before the first speech", () => {
    const round = createRound({ timeMode: "interactive" });
    expect(settingsLocks(round.state, T0)).toEqual({
      timeMode: false,
      pools: { prop: false, opp: false },
      poolAboveMs: { prop: 0, opp: 0 },
      speakers: Object.fromEntries(SLOT_IDS.map((id) => [id, false])),
    });
  });

  it("locks the time mode once the first speech starts, and unlocks it when that Start is undone", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    expect(settingsLocks(round.state, T0 + 1_000).timeMode).toBe(true);
    ok(round.undo(T0 + 2_000));
    expect(settingsLocks(round.state, T0 + 2_000).timeMode).toBe(false);
  });

  it("locks the speaking team's pool until its speech ends, even while paused; the other team's stays open", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    expect(settingsLocks(round.state, T0 + 1_000).pools).toEqual({ prop: true, opp: false });
    ok(round.pause(T0 + 2_000));
    expect(settingsLocks(round.state, T0 + 3_000).pools).toEqual({ prop: true, opp: false });
    ok(round.resume(T0 + 4_000));
    ok(round.done(T0 + 5_000));
    expect(settingsLocks(round.state, T0 + 6_000).pools).toEqual({ prop: false, opp: false });
  });

  it("locks the speaker of the running speech and of every speech before it; between speeches, of every speech before the next one", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.done(T0 + 10_000));
    ok(round.start("opp-1st", T0 + 15_000));
    const during = settingsLocks(round.state, T0 + 20_000).speakers;
    expect(SLOT_IDS.filter((id) => during[id])).toEqual(["prop-1st", "opp-1st"]);
    ok(round.done(T0 + 25_000));
    const between = settingsLocks(round.state, T0 + 30_000).speakers;
    expect(SLOT_IDS.filter((id) => between[id])).toEqual(["prop-1st", "opp-1st"]);
  });

  it("gives what each team has used as the floor for its pool while it still has a speech to give", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    ok(round.done(T0 + 300_000));
    expect(settingsLocks(round.state, T0 + 310_000).poolAboveMs).toEqual({ prop: 300_000, opp: 0 });
  });

  it("gives no pool floor for a team whose remaining speeches are all skipped", () => {
    const round = createRound({ timeMode: "interactive" });
    ok(round.start("prop-1st", T0));
    round.tick(T0 + POOL_MS); // prop-1st runs to 0:00 and the Proposition's other speeches are skipped
    expect(round.state.skipped).toEqual(["prop-2nd", "prop-3rd", "prop-reply"]);
    expect(settingsLocks(round.state, T0 + POOL_MS + 1_000).poolAboveMs).toEqual({ prop: null, opp: 0 });
  });

  it("reads the state at `now`, after automatic events not yet emitted", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    expect(settingsLocks(round.state, T0 + SPEECH_MS - 1).pools.prop).toBe(true);
    // The speech ends at 0:00 even though the authority has not ticked yet.
    expect(settingsLocks(round.state, T0 + SPEECH_MS).pools.prop).toBe(false);
  });

  for (const scenario of scenarios.slice(0, -1)) {
    it(`agrees with canUpdateConfig ${scenario.name}`, () => {
      const { round, now } = scenario.build();
      const config = round.config;
      const locks = settingsLocks(round.state, now);
      const accepted = (next: DebateConfig) => canUpdateConfig(round.state, now, next).ok;

      expect(accepted(otherMode(config)), "time mode").toBe(!locks.timeMode);
      for (const slotId of ["opp-reply", "prop-reply"] as const) {
        const team = slotId.startsWith("prop") ? "prop" : "opp";
        expect(accepted(withSpeaker(config, slotId, `${team}-2`)), `${slotId} speaker`).toBe(!locks.speakers[slotId]);
      }
      if (config.timeMode === "interactive") {
        for (const team of ["prop", "opp"] as const) {
          const pool = config.teamPoolMs?.[team] ?? POOL_MS;
          expect(accepted(withPool(config, team, pool + 60_000)), `${team} pool raised`).toBe(!locks.pools[team]);
          const floor = locks.poolAboveMs[team];
          if (floor !== null && floor > 0 && !locks.pools[team]) {
            expect(accepted(withPool(config, team, floor)), `${team} pool at its floor`).toBe(false);
            expect(accepted(withPool(config, team, floor + 1)), `${team} pool above its floor`).toBe(true);
          }
        }
      }
    });
  }
});
