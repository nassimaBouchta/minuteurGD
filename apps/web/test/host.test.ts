// The round host, driven by a hand-moved clock and timer queue: no real time,
// no fake timers. Core's rules are tested in packages/core; these tests check
// that the host fires automatic events, saves and resumes the log.
import { describe, expect, it } from "vitest";
import { createWsdConfig, DEFAULT_SAFE_MS, ROUND_TTL_MS } from "@debate-timer/core";
import type { Command, RoundEvent } from "@debate-timer/core";
import { createRoundHost, openStoredRound, readStoredRound } from "../src/round/host.ts";
import type { HostEnvironment, RoundHost, RoundStore, StoredRound } from "../src/round/host.ts";

const SPEECH_MS = 8 * 60_000;
const QUESTION_MS = 15_000;
const T0 = 1_800_000_000_000;

const config = createWsdConfig({
  prop: { name: "Prop", speakers: ["Sara", "Nadia", "Omar"] },
  opp: { name: "Opp", speakers: ["Ali", "Lina", "Karim"] },
});

class MemoryStore implements RoundStore {
  stored: StoredRound | null = null;
  /** Something stored that is not a round the host saved, for example from another version of the app. */
  unreadable: unknown = undefined;
  /** Log length of every save, in order. */
  saves: number[] = [];
  failing = false;
  clearFailing = false;

  async load() {
    return this.unreadable === undefined ? this.stored : this.unreadable;
  }
  async save(round: StoredRound) {
    await Promise.resolve();
    if (this.failing) throw new Error("quota exceeded");
    this.stored = { log: [...round.log], tokens: { ...round.tokens } };
    this.saves.push(round.log.length);
  }
  async clear() {
    await Promise.resolve();
    if (this.clearFailing) throw new Error("storage unavailable");
    this.stored = null;
    this.unreadable = undefined;
  }
}

/** A clock and timer queue that move only when the test says so. */
class ManualEnvironment implements HostEnvironment {
  time = T0;
  /** Extra delay before each timer fires, as in a throttled background tab. */
  lateByMs = 0;
  readonly store: MemoryStore;
  private timers: { at: number; fn: () => void }[] = [];

  constructor(store: MemoryStore = new MemoryStore()) {
    this.store = store;
  }

  now = () => this.time;

  setTimer = (delayMs: number, fn: () => void) => {
    const timer = { at: this.time + delayMs + this.lateByMs, fn };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((t) => t !== timer);
    };
  };

  /** Moves the clock forward by `ms`, firing each timer when its time comes. */
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const next = [...this.timers].sort((a, b) => a.at - b.at)[0];
      if (next === undefined || next.at > end) break;
      this.timers = this.timers.filter((t) => t !== next);
      this.time = next.at;
      next.fn();
    }
    this.time = end;
  }

  get pendingTimers() {
    return this.timers.length;
  }
}

function newRound(env = new ManualEnvironment()): { env: ManualEnvironment; host: RoundHost } {
  const host = createRoundHost(env);
  expect(host.send({ type: "CREATE_ROUND", config })).toBeNull();
  return { env, host };
}

const log = (host: RoundHost) => host.getSnapshot().authority.log;
const last = (host: RoundHost): RoundEvent => {
  const event = log(host).at(-1);
  if (event === undefined) throw new Error("empty log");
  return event;
};
const ok = (host: RoundHost, command: Command) => expect(host.send(command), command.type).toBeNull();

describe("round host", () => {
  it("handles the admin's commands and returns rejections as reason codes", () => {
    const { host } = newRound();
    expect(log(host)).toHaveLength(1);
    expect(host.send({ type: "UNDO" })).toBe("NOTHING_TO_UNDO");
    expect(host.send({ type: "PAUSE" })).toBe("NOT_RUNNING");
    expect(log(host)).toHaveLength(1);
  });

  it("acts on a debater's behalf as the admin", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(60_000);
    ok(host, { type: "REQUEST_POI", askerId: "opp-1" });
    expect(last(host)).toMatchObject({ type: "POI_REQUESTED", askerId: "opp-1", by: "admin", at: T0 + 60_000 });
  });

  it("ends question time when its timer fires, at its computed due time", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(60_000);
    ok(host, { type: "REQUEST_POI", askerId: "opp-1" });
    env.advance(2_000);
    ok(host, { type: "ACCEPT_POI", askerId: "opp-1" });
    env.advance(QUESTION_MS);
    expect(last(host)).toMatchObject({ type: "QUESTION_ENDED", by: "auto", at: T0 + 62_000 + QUESTION_MS });
  });

  it("ends the speech at exactly 0:00", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(SPEECH_MS - 1);
    expect(last(host).type).toBe("SPEECH_STARTED");
    env.advance(1);
    expect(last(host)).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", by: "auto", at: T0 + SPEECH_MS });
  });

  it("stamps an automatic event that fires late with its due time", () => {
    const { env, host } = newRound();
    env.lateByMs = 5_000;
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(SPEECH_MS + 10_000);
    expect(last(host)).toMatchObject({ type: "SPEECH_ENDED", at: T0 + SPEECH_MS });
  });

  it("moves the speech's end when the admin pauses and resumes", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(60_000);
    ok(host, { type: "PAUSE" });
    expect(env.pendingTimers).toBe(0);
    env.advance(30_000);
    ok(host, { type: "RESUME" });
    env.advance(SPEECH_MS);
    expect(log(host).filter((e) => e.type === "SPEECH_ENDED")).toEqual([
      expect.objectContaining({ at: T0 + SPEECH_MS + 30_000 }),
    ]);
  });

  it("after an undone Done, ends the speech again at 0:00 by its timer", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(7 * 60_000);
    ok(host, { type: "END_SPEECH", slotId: "prop-1st" });
    env.advance(10_000);
    ok(host, { type: "UNDO" });
    expect(host.getSnapshot().authority.state.speech?.slotId).toBe("prop-1st");
    env.advance(60_000);
    expect(last(host)).toMatchObject({ type: "SPEECH_ENDED", by: "auto", at: T0 + SPEECH_MS });
  });

  it("starts safe time when question time ends, so a new request waits for it", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(60_000);
    ok(host, { type: "REQUEST_POI", askerId: "opp-1" });
    ok(host, { type: "ACCEPT_POI", askerId: "opp-1" });
    env.advance(QUESTION_MS + DEFAULT_SAFE_MS - 1);
    expect(host.send({ type: "REQUEST_POI", askerId: "opp-2" })).toBe("SAFE_TIME");
    env.advance(1);
    ok(host, { type: "REQUEST_POI", askerId: "opp-2" });
  });

  it("notifies subscribers of each change, and not of a rejection that changes nothing", () => {
    const { host } = newRound();
    let calls = 0;
    host.subscribe(() => calls++);
    host.send({ type: "UNDO" });
    expect(calls).toBe(0);
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    expect(calls).toBe(1);
  });

  it("stops its timer when disposed", () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    host.dispose();
    env.advance(SPEECH_MS);
    expect(last(host).type).toBe("SPEECH_STARTED");
  });
});

describe("saving and resuming", () => {
  it("saves the log after every change, in order", async () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(60_000);
    ok(host, { type: "PAUSE" });
    await host.flushed();
    expect(env.store.saves).toEqual([1, 2, 3]);
    expect(env.store.stored?.log).toEqual(log(host));
    expect(env.store.stored?.tokens).toEqual({});
  });

  it("resumes a stored round and emits the automatic events that fell due meanwhile, at their due times", async () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    env.advance(60_000);
    ok(host, { type: "REQUEST_POI", askerId: "opp-1" });
    ok(host, { type: "ACCEPT_POI", askerId: "opp-1" });
    await host.flushed();
    host.dispose();

    // The tab reloads ten minutes later.
    const later = new ManualEnvironment(env.store);
    later.time = env.time + 10 * 60_000;
    const resumed = await openStoredRound(later);
    if (resumed === null) throw new Error("the round was not resumed");
    expect(log(resumed).slice(-2)).toEqual([
      expect.objectContaining({ type: "QUESTION_ENDED", at: T0 + 60_000 + QUESTION_MS, by: "auto" }),
      expect.objectContaining({ type: "SPEECH_ENDED", at: T0 + SPEECH_MS + QUESTION_MS, by: "auto" }),
    ]);
    await resumed.flushed();
    expect(later.store.stored?.log).toEqual(log(resumed));
  });

  it("goes on firing timers for a resumed round", async () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    await host.flushed();
    host.dispose();
    const resumed = await openStoredRound(env);
    if (resumed === null) throw new Error("the round was not resumed");
    env.advance(SPEECH_MS);
    expect(last(resumed)).toMatchObject({ type: "SPEECH_ENDED", at: T0 + SPEECH_MS });
  });

  it("deletes a stored round whose last event is more than 24 h old", async () => {
    const { env, host } = newRound();
    await host.flushed();
    env.time += ROUND_TTL_MS + 1;
    expect(await openStoredRound(env)).toBeNull();
    expect(env.store.stored).toBeNull();
  });

  it("keeps a stored round whose last event is exactly 24 h old", async () => {
    const { env, host } = newRound();
    await host.flushed();
    env.time += ROUND_TTL_MS;
    expect(await openStoredRound(env)).not.toBeNull();
  });

  it("deletes the log when the admin closes the round", async () => {
    const { host, env } = newRound();
    await host.flushed();
    expect(env.store.stored).not.toBeNull();
    ok(host, { type: "CLOSE_ROUND" });
    await host.flushed();
    expect(env.store.stored).toBeNull();
    expect(await openStoredRound(env)).toBeNull();
  });

  it("deletes a closed round at the next open if deleting it on close failed", async () => {
    const { host, env } = newRound();
    env.store.clearFailing = true;
    ok(host, { type: "CLOSE_ROUND" });
    await host.flushed();
    expect(env.store.stored?.log.at(-1)?.type).toBe("ROUND_CLOSED");
    env.store.clearFailing = false;
    expect(await openStoredRound(env)).toBeNull();
    expect(env.store.stored).toBeNull();
  });

  it("reports a failed save, and clears the report when a later save succeeds", async () => {
    const { env, host } = newRound();
    env.store.failing = true;
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    await host.flushed();
    expect(host.getSnapshot().saved).toBe(false);
    env.store.failing = false;
    ok(host, { type: "PAUSE" });
    await host.flushed();
    expect(host.getSnapshot().saved).toBe(true);
    expect(env.store.stored?.log).toEqual(log(host));
  });

  it("opens nothing when no round is stored", async () => {
    expect(await openStoredRound(new ManualEnvironment())).toBeNull();
  });

  it("deletes a stored log that reads back but has no round to run", async () => {
    const { env, host } = newRound();
    ok(host, { type: "START_SPEECH", slotId: "prop-1st" });
    await host.flushed();
    host.dispose();
    const stored = env.store.stored;
    if (stored === null) throw new Error("nothing saved");
    env.store.stored = { ...stored, log: stored.log.slice(1) }; // without ROUND_CREATED
    expect(readStoredRound(JSON.parse(JSON.stringify(env.store.stored)))).not.toBeNull();
    expect(await openStoredRound(env)).toBeNull();
    expect(env.store.stored).toBeNull();
  });

  it("deletes a stored value it cannot read, so it does not stay for ever", async () => {
    for (const value of [{ log: [{ type: "NOPE" }], tokens: {} }, "x", { log: [] }]) {
      const env = new ManualEnvironment();
      env.store.unreadable = value;
      expect(await openStoredRound(env)).toBeNull();
      expect(await env.store.load()).toBeNull();
    }
  });
});

describe("readStoredRound", () => {
  it("reads back what the host saved", async () => {
    const { host, env } = newRound();
    await host.flushed();
    const copy = JSON.parse(JSON.stringify(env.store.stored)) as unknown;
    expect(readStoredRound(copy)).toEqual(env.store.stored);
  });

  it("returns null for anything that is not a stored round", () => {
    for (const value of [null, 3, {}, { log: [], tokens: {} }, { log: [{ type: "NOPE" }], tokens: {} }, { log: "x", tokens: {} }]) {
      expect(readStoredRound(value)).toBeNull();
    }
  });
});
