// SPEC.md "Acceptance tests" › Admin and sync.
import { describe, expect, it } from "vitest";
import {
  ADMIN,
  AUTO,
  cancelledVersions,
  canUndo,
  createReplica,
  currentSlot,
  eventsSince,
  isExpired,
  listPopups,
  parseCommandRequest,
  parseEvent,
  phase,
  questionLeftMs,
  receive,
  remainingMs,
  replay,
  restoreAuthority,
  ROUND_TTL_MS,
  safeLeftMs,
  SLOT_IDS,
  tick,
  usedMs,
  validateConfig,
} from "../src/index.ts";
import type { Command, DebateConfig, RoundState, Sender } from "../src/index.ts";
import {
  copy,
  createRound,
  deviceOf,
  lastEvent,
  ok,
  QUESTION_MS,
  rejected,
  REPLY_MS,
  S,
  SETUP_AT,
  SPEECH_MS,
  speechOf,
  startSlot,
  T0,
  testConfig,
  tokenOf,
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

/** A round with every kind of event: POI actions, pause, automatic events, an undo, claims and a settings change. */
function playBusyRound(): Round {
  const round = createRound();
  ok(round.start("prop-1st", T0));
  ok(round.request("opp-1", T0 + 60_000));
  ok(round.request("opp-2", T0 + 61_000));
  ok(round.request("opp-3", T0 + 62_000));
  ok(round.later("opp-3", T0 + 63_000));
  ok(round.withdraw("opp-2", T0 + 64_000));
  ok(round.accept("opp-1", T0 + 65_000));
  ok(round.pause(T0 + 70_000));
  ok(round.resume(T0 + 90_000)); // question time ends at T0 + 100_000
  round.tick(T0 + 100_000);
  ok(round.decline("opp-3", T0 + 101_000));
  ok(round.request("opp-2", T0 + 200_000));
  ok(round.undo(T0 + 201_000)); // cancels opp-2's request
  ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "opp-3" }, T0 + 202_000));
  ok(round.claim("opp-3", T0 + 203_000, "device-opp-3-new", "token-opp-3-new"));
  ok(round.request("opp-3", T0 + 204_000)); // still pending when closing protected time starts
  round.tick(T0 + 600_000); // popups cleared at 0:30 left, then the speech ends at 0:00
  ok(round.start("opp-1st", T0 + 610_000));
  ok(round.admin({ type: "UPDATE_CONFIG", config: testConfig({ prop: { name: "Gov", speakers: ["Sarah", "Nadia", "Omar"] } }) }, T0 + 615_000));
  ok(round.done(T0 + 620_000));
  return round;
}

describe("Admin and sync", () => {
  it("Undo after a mis-tapped Accept restores the popup, the clock and safe time exactly.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.decline("opp-2", T0 + 73_000)); // safe time from T0 + 73_000
    const logBeforeAccept = [...round.log];
    const speechBeforeAccept = copy(speechOf(round.state));

    ok(round.accept("opp-1", T0 + 75_000)); // the mis-tap: question time until T0 + 90_000
    ok(round.undo(T0 + 100_000));

    // "As if it was never tapped": the same log without the Accept.
    const neverTapped = replay(logBeforeAccept);
    expect(round.state.speech).toEqual(neverTapped.speech);
    expect(round.state.speech).toEqual(speechBeforeAccept);
    expect(view(round.state, T0 + 100_000)).toEqual(view(neverTapped, T0 + 100_000));

    const speech = speechOf(round.state);
    expect(speech.popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 60_000 } });
    expect(speech.question).toBeNull();
    expect(speech.safe).toEqual({ remainingMs: S, since: T0 + 73_000 });
    // The speaking clock ran the whole time, question time included.
    expect(usedMs(speech, T0 + 100_000)).toBe(100_000);
    expect(remainingMs(round.state, T0 + 100_000)).toBe(SPEECH_MS - 100_000);
    expect(safeLeftMs(round.state, T0 + 100_000)).toBe(Math.max(0, S - 27_000));
  });

  it("Undo is appended as an event: the log only grows and version numbers only go up.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.decline("opp-1", T0 + 61_000));
    const before = copy(round.log);

    const undo = lastEvent(ok(round.undo(T0 + 62_000)));
    expect(undo).toMatchObject({ type: "UNDO", version: before.length + 1, at: T0 + 62_000, by: ADMIN });
    expect(round.log).toHaveLength(before.length + 1);
    expect(round.log.slice(0, before.length)).toEqual(before);

    ok(round.undo(T0 + 63_000));
    expect(round.log).toHaveLength(before.length + 2);
    expect(round.log.slice(0, before.length)).toEqual(before);
    expect(round.log.map((e) => e.version)).toEqual(round.log.map((_, i) => i + 1));
    expect(round.state.version).toBe(round.log.length);
  });

  it("Two undos in a row cancel the last two actions.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    const afterFirst = copy(speechOf(round.state));
    const second = lastEvent(ok(round.request("opp-2", T0 + 61_000)));
    const afterSecond = copy(speechOf(round.state));
    const third = lastEvent(ok(round.decline("opp-2", T0 + 62_000)));

    ok(round.undo(T0 + 63_000));
    expect(round.state.speech).toEqual(afterSecond);
    ok(round.undo(T0 + 64_000));
    expect(round.state.speech).toEqual(afterFirst);
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 60_000 } });
    expect([...cancelledVersions(round.log)].sort((a, b) => a - b)).toEqual([second.version, third.version]);
  });

  describe("Undo also cancels the automatic events that came after the undone action; they are emitted again if still due.", () => {
    it("still due: emitted again with its computed due time", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.request("opp-2", T0 + 61_000));
      const later = lastEvent(ok(round.later("opp-2", T0 + 440_000)));
      const closingAt = T0 + SPEECH_MS - 30_000;
      const cleared = lastEvent(round.tick(closingAt));
      expect(cleared).toMatchObject({ type: "POPUPS_CLEARED", at: closingAt, by: AUTO });

      const { events } = ok(round.undo(T0 + 455_000));
      expect(events).toEqual([
        expect.objectContaining({ type: "UNDO", at: T0 + 455_000, by: ADMIN }),
        expect.objectContaining({ type: "POPUPS_CLEARED", at: closingAt, by: AUTO }),
      ]);
      expect([...cancelledVersions(round.log)].sort((a, b) => a - b)).toEqual([later.version, cleared.version]);
      expect(speechOf(round.state).popups).toEqual({});
      expect(phase(round.state, T0 + 455_000)).toEqual({ phase: "closingProtected", safe: false, paused: false });
    });

    it("no longer due: not emitted again", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      const accepted = lastEvent(ok(round.accept("opp-1", T0 + 65_000)));
      const ended = lastEvent(round.tick(T0 + 65_000 + QUESTION_MS));
      expect(ended).toMatchObject({ type: "QUESTION_ENDED", at: T0 + 65_000 + QUESTION_MS, by: AUTO });

      const { events } = ok(round.undo(T0 + 85_000));
      expect(events).toEqual([expect.objectContaining({ type: "UNDO" })]);
      expect([...cancelledVersions(round.log)].sort((a, b) => a - b)).toEqual([accepted.version, ended.version]);
      const speech = speechOf(round.state);
      expect(speech.question).toBeNull();
      expect(speech.popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 60_000 } });
      expect(remainingMs(round.state, T0 + 85_000)).toBe(SPEECH_MS - 85_000);
    });
  });

  it("Undo with no action left to cancel is rejected with `NOTHING_TO_UNDO`.", () => {
    const round = createRound(); // only ROUND_CREATED and the name claims so far
    rejected(round.undo(SETUP_AT + 30_000), "NOTHING_TO_UNDO");

    ok(round.start("prop-1st", T0));
    ok(round.undo(T0 + 1_000));
    expect(round.state.speech).toBeNull();
    const logLength = round.log.length;
    rejected(round.undo(T0 + 2_000), "NOTHING_TO_UNDO");
    expect(round.log).toHaveLength(logLength);
  });

  describe("Undo never cancels the Start of a speech that has ended: after a speech ends at 0:00 with nothing tapped since its Start, Undo is rejected with `NOTHING_TO_UNDO`. While a speech is running, Undo can cancel its Start.", () => {
    const endAt = T0 + SPEECH_MS;

    it("a speech that ended at 0:00 with nothing tapped since Start", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      round.tick(endAt);
      expect(round.state.speech).toBeNull();
      const log = copy(round.log);
      const state = copy(round.state);

      expect(canUndo(round.log)).toBe(false);
      rejected(round.undo(endAt + 5_000), "NOTHING_TO_UNDO");
      expect(round.log).toEqual(log);
      expect(round.state).toEqual(state);
      expect(currentSlot(round.state)?.id).toBe("opp-1st");
    });

    it("nothing before that Start can be cancelled either", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + 100_000)); // an earlier speech, ended with Done
      const secondAt = T0 + 110_000;
      ok(round.start("opp-1st", secondAt));
      round.tick(secondAt + SPEECH_MS);

      expect(canUndo(round.log)).toBe(false);
      rejected(round.undo(secondAt + SPEECH_MS + 5_000), "NOTHING_TO_UNDO");
      expect(cancelledVersions(round.log).size).toBe(0);
      expect(currentSlot(round.state)?.id).toBe("prop-2nd");
    });

    it("the next speech's Start can be undone while it runs; the Undo after that is rejected", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      round.tick(endAt);
      const started = lastEvent(ok(round.start("opp-1st", endAt + 10_000)));

      expect(canUndo(round.log)).toBe(true);
      ok(round.undo(endAt + 15_000));
      expect([...cancelledVersions(round.log)]).toEqual([started.version]);
      expect(round.state.speech).toBeNull();
      expect(currentSlot(round.state)?.id).toBe("opp-1st");
      rejected(round.undo(endAt + 16_000), "NOTHING_TO_UNDO");
    });

    it("a speech reopened by undoing its Done is running again, so its Start can be undone", () => {
      const round = createRound();
      const started = lastEvent(ok(round.start("prop-1st", T0)));
      const done = lastEvent(ok(round.done(endAt - 180_000))); // 3:00 left
      ok(round.undo(endAt - 170_000));
      expect(speechOf(round.state).slotId).toBe("prop-1st"); // running again

      expect(canUndo(round.log)).toBe(true);
      ok(round.undo(endAt - 160_000));
      expect([...cancelledVersions(round.log)].sort((a, b) => a - b)).toEqual([started.version, done.version]);
      expect(round.state.speech).toBeNull();
      expect(currentSlot(round.state)?.id).toBe("prop-1st");
    });

    it("an action tapped during the ended speech can still be undone; the speech then ends again at 0:00", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const requested = lastEvent(ok(round.request("opp-1", T0 + 60_000)));
      const [cleared, ended] = round.tick(endAt).events; // popups cleared at 0:30 left, then the end at 0:00
      expect(cleared).toMatchObject({ type: "POPUPS_CLEARED", by: AUTO });
      expect(ended).toMatchObject({ type: "SPEECH_ENDED", at: endAt, by: AUTO });

      const { events } = ok(round.undo(endAt + 5_000));
      expect(events).toEqual([
        expect.objectContaining({ type: "UNDO", at: endAt + 5_000, by: ADMIN }),
        expect.objectContaining({ type: "SPEECH_ENDED", slotId: "prop-1st", at: endAt, by: AUTO }),
      ]);
      expect([...cancelledVersions(round.log)].sort((a, b) => a - b)).toEqual([requested.version, cleared!.version, ended!.version]);
      expect(round.state.speech).toBeNull();

      rejected(round.undo(endAt + 6_000), "NOTHING_TO_UNDO");
      expect(replay(round.log)).toEqual(round.state);
    });

    it("a Done undone after 0:00: the speech ends again at 0:00 and its Start stays", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.done(endAt - 10_000));
      ok(round.undo(endAt + 5_000)); // the speech ends again at 0:00, 5 s before this undo
      expect(round.state.speech).toBeNull();

      rejected(round.undo(endAt + 6_000), "NOTHING_TO_UNDO");
      expect(currentSlot(round.state)?.id).toBe("opp-1st");
    });

    it("the last reply ends at 0:00: the round stays finished", () => {
      const round = createRound();
      const replyAt = startSlot(round, "prop-reply", T0);
      round.tick(replyAt + REPLY_MS);
      expect(round.state.finished).toBe(true);

      rejected(round.undo(replyAt + REPLY_MS + 5_000), "NOTHING_TO_UNDO");
      expect(round.state.finished).toBe(true);
    });

    it("a phone replaying the log agrees", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      round.tick(endAt);
      ok(round.undo(endAt + 5_000));
      ok(round.start("opp-1st", endAt + 10_000));
      ok(round.undo(endAt + 15_000));
      rejected(round.undo(endAt + 16_000), "NOTHING_TO_UNDO");

      let phone = createReplica();
      for (const event of round.log) phone = receive(phone, event);
      expect(phone.state).toEqual(round.state);
      expect(replay(round.log)).toEqual(round.state);
    });
  });

  it("A settings change must keep the speech ids, the speaker ids in their order, and the speaker of the running speech and every speech before it; otherwise it is rejected with `INVALID_COMMAND`.", () => {
    const round = createRound();
    const config = testConfig();
    const renamedSlot: DebateConfig = {
      ...config,
      speeches: config.speeches.map((s) => (s.id === "opp-2nd" ? { ...s, id: "opp-second" } : s)),
    };
    const renamedSpeaker: DebateConfig = {
      ...config,
      teams: { ...config.teams, opp: { ...config.teams.opp, speakers: config.teams.opp.speakers.map((s) => (s.id === "opp-3" ? { ...s, id: "opp-9" } : s)) } },
      speeches: config.speeches.map((s) => (s.speakerId === "opp-3" ? { ...s, speakerId: "opp-9" } : s)),
    };
    // Same ids, different order: prop-1 and prop-2 swap places, with matching speeches.
    const [first, second, third] = config.teams.prop.speakers;
    const swapId = (id: string) => (id === "prop-1" ? "prop-2" : id === "prop-2" ? "prop-1" : id);
    const reordered: DebateConfig = {
      ...config,
      teams: { ...config.teams, prop: { ...config.teams.prop, speakers: [second!, first!, third!] } },
      speeches: config.speeches.map((s) => ({ ...s, speakerId: swapId(s.speakerId) })),
    };
    expect(validateConfig(renamedSlot)).toEqual([]);
    expect(validateConfig(renamedSpeaker)).toEqual([]);
    expect(validateConfig(reordered)).toEqual([]);
    rejected(round.admin({ type: "UPDATE_CONFIG", config: renamedSlot }, SETUP_AT + 30_000), "INVALID_COMMAND");
    rejected(round.admin({ type: "UPDATE_CONFIG", config: renamedSpeaker }, SETUP_AT + 30_000), "INVALID_COMMAND");
    rejected(round.admin({ type: "UPDATE_CONFIG", config: reordered }, SETUP_AT + 30_000), "INVALID_COMMAND");

    // A reply speaker can change until that reply starts.
    const replyAt = startSlot(round, "opp-reply", T0);
    const secondReplies = testConfig({ opp: { name: "Opposition", speakers: ["Ali", "Lina", "Karim"], replySpeaker: 2 } });
    rejected(round.admin({ type: "UPDATE_CONFIG", config: secondReplies }, replyAt + 1_000), "INVALID_COMMAND");
    const propSecond = testConfig({ prop: { name: "Proposition", speakers: ["Sara", "Nadia", "Omar"], replySpeaker: 2 } });
    ok(round.admin({ type: "UPDATE_CONFIG", config: propSecond }, replyAt + 2_000));
    expect(round.state.config).toEqual(propSecond);

    // A speech that has ended keeps its speaker too.
    ok(round.done(replyAt + 60_000));
    expect(currentSlot(round.state)?.id).toBe("prop-reply");
    const bothSecond = testConfig({
      prop: { name: "Proposition", speakers: ["Sara", "Nadia", "Omar"], replySpeaker: 2 },
      opp: { name: "Opposition", speakers: ["Ali", "Lina", "Karim"], replySpeaker: 2 },
    });
    expect(validateConfig(bothSecond)).toEqual([]);
    rejected(round.admin({ type: "UPDATE_CONFIG", config: bothSecond }, replyAt + 70_000), "INVALID_COMMAND");
    expect(round.state.config).toEqual(propSecond);
  });

  it("Changing the time mode after the first speech has started is rejected with `INVALID_COMMAND`.", () => {
    const round = createRound();
    const interactive = testConfig({ timeMode: "interactive" });
    const update = (config: DebateConfig, now: number) => round.admin({ type: "UPDATE_CONFIG", config }, now);

    // Before the first speech, the mode can change, and change back.
    ok(update(interactive, SETUP_AT + 30_000));
    ok(update(testConfig(), SETUP_AT + 31_000));

    // A Start that is undone does not lock it.
    ok(round.start("prop-1st", T0));
    ok(round.undo(T0 + 1_000));
    ok(update(interactive, T0 + 2_000));
    ok(update(testConfig(), T0 + 3_000));

    ok(round.start("prop-1st", T0 + 10_000));
    rejected(update(interactive, T0 + 11_000), "INVALID_COMMAND"); // during the first speech
    ok(round.done(T0 + 100_000));
    rejected(update(interactive, T0 + 110_000), "INVALID_COMMAND"); // between speeches
    expect(round.state.config?.timeMode).toBe("individual");

    // Every other setting can still change.
    ok(update(testConfig({ safeMs: 20_000 }), T0 + 120_000));
    expect(round.state.config?.safeMs).toBe(20_000);
  });

  it("Undo skips name claims, claim releases and settings changes: it cancels the latest round action before them.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const requested = lastEvent(ok(round.request("opp-1", T0 + 60_000)));
    ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "opp-3" }, T0 + 61_000));
    ok(round.claim("opp-3", T0 + 62_000, "device-opp-3-new", "token-opp-3-new"));
    const renamed = testConfig({ prop: { name: "Gov", speakers: ["Sarah", "Nadia", "Omar"] } });
    ok(round.admin({ type: "UPDATE_CONFIG", config: renamed }, T0 + 63_000));

    ok(round.undo(T0 + 64_000));
    expect([...cancelledVersions(round.log)]).toEqual([requested.version]);
    expect(speechOf(round.state).popups).toEqual({});
    expect(speechOf(round.state).slotId).toBe("prop-1st");
    expect(round.state.claims["opp-3"]).toBe("device-opp-3-new");
    expect(round.state.config).toEqual(renamed);
  });

  it("Pause and resume do not change time left, question time left or safe time left.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.decline("opp-2", T0 + 62_000)); // safe time from T0 + 62_000

    // Paused during safe time.
    ok(round.pause(T0 + 64_000));
    for (const t of [T0 + 64_000, T0 + 94_000]) {
      expect(remainingMs(round.state, t)).toBe(SPEECH_MS - 64_000);
      expect(safeLeftMs(round.state, t)).toBe(S - 2_000);
    }
    ok(round.resume(T0 + 94_000));
    expect(remainingMs(round.state, T0 + 94_000)).toBe(SPEECH_MS - 64_000);
    expect(safeLeftMs(round.state, T0 + 94_000)).toBe(S - 2_000);
    expect(remainingMs(round.state, T0 + 95_000)).toBe(SPEECH_MS - 65_000);
    expect(safeLeftMs(round.state, T0 + 95_000)).toBe(S - 3_000);

    // Paused during question time.
    ok(round.accept("opp-1", T0 + 95_000)); // question time until T0 + 110_000
    ok(round.pause(T0 + 100_000));
    for (const t of [T0 + 100_000, T0 + 130_000]) {
      expect(remainingMs(round.state, t)).toBe(SPEECH_MS - 65_000);
      expect(questionLeftMs(round.state, t)).toBe(QUESTION_MS - 5_000);
    }
    ok(round.resume(T0 + 130_000));
    expect(questionLeftMs(round.state, T0 + 130_000)).toBe(QUESTION_MS - 5_000);
    expect(remainingMs(round.state, T0 + 130_000)).toBe(SPEECH_MS - 65_000);
    const { events } = round.tick(T0 + 140_000);
    expect(events).toEqual([expect.objectContaining({ type: "QUESTION_ENDED", at: T0 + 140_000, by: AUTO })]);
  });

  describe("A timing or POI change during a speech changes nothing in that speech; the next speech uses it.", () => {
    it("timing change", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const settings = copy(speechOf(round.state).settings);
      ok(round.admin({ type: "UPDATE_CONFIG", config: testConfig({ speechMs: 300_000, openingProtectedMs: 90_000 }) }, T0 + 10_000));

      expect(speechOf(round.state).settings).toEqual(settings);
      ok(round.request("opp-1", T0 + 60_000)); // the old 60 s of opening protected time
      expect(remainingMs(round.state, T0 + 100_000)).toBe(SPEECH_MS - 100_000);
      ok(round.done(T0 + 100_000));

      const next = T0 + 110_000;
      ok(round.start("opp-1st", next));
      expect(speechOf(round.state).settings).toMatchObject({ limitMs: 300_000, openingProtectedMs: 90_000 });
      expect(remainingMs(round.state, next)).toBe(300_000);
      rejected(round.request("prop-1", next + 60_000), "PROTECTED_TIME");
      ok(round.request("prop-1", next + 90_000));
    });

    it("POI change", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const config = testConfig();
      const noPois = {
        ...config,
        speeches: config.speeches.map((s) => (s.id === "prop-1st" || s.id === "opp-1st" ? { ...s, poiAllowed: false } : s)),
      };
      ok(round.admin({ type: "UPDATE_CONFIG", config: noPois }, T0 + 10_000));

      expect(speechOf(round.state).settings.poiAllowed).toBe(true);
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.done(T0 + 100_000));

      ok(round.start("opp-1st", T0 + 110_000));
      expect(speechOf(round.state).settings.poiAllowed).toBe(false);
      expect(phase(round.state, T0 + 110_000).phase).toBe("noPois");
      rejected(round.request("prop-1", T0 + 200_000), "POI_NOT_ALLOWED");
    });
  });

  it("A name change shows at once, even during a speech.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const renamed = testConfig({ prop: { name: "Gov", speakers: ["Sarah", "Nadia", "Omar"] } });
    ok(round.admin({ type: "UPDATE_CONFIG", config: renamed }, T0 + 10_000));

    expect(round.state.config?.teams.prop.name).toBe("Gov");
    expect(round.state.config?.teams.prop.speakers[0]).toEqual({ id: "prop-1", name: "Sarah" });
    expect(speechOf(round.state).slotId).toBe("prop-1st"); // the speech keeps running
  });

  it("An admin-only command from a debater is rejected with `NOT_ADMIN`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const config = testConfig();
    const adminOnly: Command[] = [
      { type: "CREATE_ROUND", config },
      { type: "UPDATE_CONFIG", config },
      { type: "RELEASE_CLAIM", speakerId: "opp-1" },
      { type: "PAUSE" },
      { type: "RESUME" },
      { type: "UNDO" },
      { type: "CLOSE_ROUND" },
    ];
    const logLength = round.log.length;
    for (const command of adminOnly) {
      expect(round.debater("prop-1", command, T0 + 10_000).rejection, command.type).toBe("NOT_ADMIN");
    }
    expect(round.log).toHaveLength(logLength);
  });

  it("A debater command with a missing or wrong claim token is rejected with `BAD_TOKEN`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const request: Command = { type: "REQUEST_POI", askerId: "opp-1" };

    rejected(round.debater("opp-1", request, T0 + 60_000, ""), "BAD_TOKEN"); // missing
    rejected(round.debater("opp-1", request, T0 + 60_000, "not-the-token"), "BAD_TOKEN");
    rejected(round.debater("opp-1", request, T0 + 60_000, tokenOf("opp-2")), "BAD_TOKEN"); // another debater's
    rejected(round.debater("prop-1", { type: "END_SPEECH", slotId: "prop-1st" }, T0 + 60_000, "not-the-token"), "BAD_TOKEN");
    // Releasing a claim invalidates its token.
    ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "opp-3" }, T0 + 60_000));
    rejected(round.debater("opp-3", { type: "REQUEST_POI", askerId: "opp-3" }, T0 + 60_000, tokenOf("opp-3")), "BAD_TOKEN");
    expect(listPopups(round.state, T0 + 60_000)).toEqual([]);

    ok(round.debater("opp-1", request, T0 + 60_000, tokenOf("opp-1")));
  });

  it("A debater command with a missing or wrong claim token is rejected with `BAD_TOKEN` (no token field at all)", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const request: Command = { type: "REQUEST_POI", askerId: "opp-1" };
    const raw: unknown = { from: { role: "debater", speakerId: "opp-1" }, command: request };

    // Straight to the authority, untyped.
    rejected(round.send((raw as { from: unknown }).from as Sender, request, T0 + 60_000), "BAD_TOKEN");
    // Through the message path: it parses, then fails the token check.
    const parsed = parseCommandRequest(raw);
    expect(parsed).not.toBeNull();
    rejected(round.send(parsed!.from, parsed!.command, T0 + 60_000), "BAD_TOKEN");
    expect(listPopups(round.state, T0 + 60_000)).toEqual([]);
  });

  describe("When several rejections apply, the first in the order under Rejections wins: a closed round gets `ROUND_FINISHED` before anything but a malformed command; after the round is finished, a debater’s admin-only command gets `NOT_ADMIN` and a wrong token gets `BAD_TOKEN`; while paused, even during question time, a request, an answer or Done from someone allowed to send it gets `PAUSED`.", () => {
    const malformed = { type: "REQUEST_POI" } as unknown as Command;

    it("after the round is finished", () => {
      const round = createRound();
      const replyAt = startSlot(round, "prop-reply", T0);
      // Before the round is finished, a second CREATE_ROUND fails the command's own check.
      rejected(round.admin({ type: "CREATE_ROUND", config: testConfig() }, replyAt + 1_000), "INVALID_COMMAND");
      ok(round.done(replyAt + 60_000));
      expect(round.state.finished).toBe(true);
      const t = replyAt + 70_000;

      rejected(round.admin({ type: "CREATE_ROUND", config: testConfig() }, t), "ROUND_FINISHED");
      rejected(round.debater("opp-1", malformed, t), "INVALID_COMMAND");
      rejected(round.debater("opp-1", { type: "UNDO" }, t, "wrong-token"), "NOT_ADMIN"); // NOT_ADMIN before BAD_TOKEN
      rejected(round.debater("opp-1", { type: "UNDO" }, t), "NOT_ADMIN");
      rejected(round.debater("opp-1", { type: "REQUEST_POI", askerId: "opp-1" }, t, "wrong-token"), "BAD_TOKEN");
      rejected(round.debater("opp-1", { type: "REQUEST_POI", askerId: "opp-1" }, t), "ROUND_FINISHED");
    });

    it("after the round is closed", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.admin({ type: "CLOSE_ROUND" }, T0 + 10_000));
      const t = T0 + 20_000;

      rejected(round.debater("opp-1", malformed, t), "INVALID_COMMAND");
      rejected(round.debater("opp-1", { type: "UNDO" }, t, "wrong-token"), "ROUND_FINISHED");
      rejected(round.debater("opp-1", { type: "REQUEST_POI", askerId: "opp-1" }, t, "wrong-token"), "ROUND_FINISHED");
    });

    it("paused during question time", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.request("opp-2", T0 + 61_000));
      ok(round.accept("opp-1", T0 + 62_000)); // question time until T0 + 77_000
      ok(round.pause(T0 + 65_000));
      const t = T0 + 70_000;
      expect(speechOf(round.state).question).not.toBeNull();

      rejected(round.request("opp-3", t), "PAUSED");
      rejected(round.accept("opp-2", t), "PAUSED");
      rejected(round.later("opp-2", t), "PAUSED");
      rejected(round.decline("opp-2", t), "PAUSED");
      rejected(round.done(t), "PAUSED");
    });
  });

  describe("An automatic event emitted late carries its computed due time as `at`, even when that is earlier than the previous event’s: a Done tapped with 10 s left and undone 15 s later ends the speech again at exactly 0:00, 5 s before the undo.", () => {
    it("Done undone after 0:00", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.done(T0 + SPEECH_MS - 10_000)); // 10 s left
      expect(round.state.speech).toBeNull();

      const { events } = ok(round.undo(T0 + SPEECH_MS + 5_000)); // 15 s later
      const [undo, ended] = events;
      expect(events).toHaveLength(2);
      expect(undo).toMatchObject({ type: "UNDO", at: T0 + SPEECH_MS + 5_000, by: ADMIN });
      expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + SPEECH_MS, by: AUTO });
      expect(ended!.version).toBe(undo!.version + 1);
      expect(ended!.at).toBeLessThan(undo!.at);
      expect(round.state.speech).toBeNull();
      expect(replay(round.log)).toEqual(round.state);
    });

    it("after the admin tab reloads", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.accept("opp-1", T0 + 65_000)); // question time until T0 + 80_000

      // The admin tab reloads at T0 + 200_000 from the stored log and tokens.
      const restored = restoreAuthority(round.log, round.authority.tokens);
      expect(restored.state).toEqual(round.state);
      const { authority, events } = tick(restored, T0 + 200_000);
      expect(events).toEqual([expect.objectContaining({ type: "QUESTION_ENDED", at: T0 + 80_000, by: AUTO })]);
      expect(speechOf(authority.state).safe).toEqual({ remainingMs: S, since: T0 + 80_000 });

      // The phones' tokens still work after the reload.
      round.authority = authority;
      ok(round.request("opp-2", T0 + 200_000));
    });
  });

  it("A round whose last event is more than 24 h old counts as expired, so the relay and the admin app delete it.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.done(T0 + 100_000));
    const lastAt = T0 + 100_000;

    expect(isExpired(round.log, lastAt + 1_000)).toBe(false);
    expect(isExpired(round.log, lastAt + ROUND_TTL_MS)).toBe(false);
    expect(isExpired(round.log, lastAt + ROUND_TTL_MS + 1)).toBe(true);
    expect(isExpired([], lastAt + 2 * ROUND_TTL_MS)).toBe(false);
  });

  it("Replaying the full log from scratch gives the same state as applying events live.", () => {
    const round = playBusyRound();
    expect(round.log.some((e) => e.type === "UNDO")).toBe(true);

    expect(replay(round.log)).toEqual(round.state);
    let phone = createReplica();
    for (const event of round.log) phone = receive(phone, event);
    expect(phone.state).toEqual(round.state);
    expect(phone.log).toEqual(round.log);
  });

  it("A client that reconnects with an old version receives the missing events and reaches the same state.", () => {
    const round = playBusyRound();
    const undoIndex = round.log.findIndex((e) => e.type === "UNDO");
    expect(undoIndex).toBeGreaterThan(1);
    const lastSeen = undoIndex - 1; // the phone dropped just before the request that was undone

    let phone = createReplica(round.log.slice(0, lastSeen));
    const missing = eventsSince(round.log, lastSeen);
    expect(missing.map((e) => e.version)).toEqual(round.log.slice(lastSeen).map((e) => e.version));
    for (const event of missing) phone = receive(phone, event);
    expect(phone.state).toEqual(round.state);
    expect(phone.log).toEqual(round.log);
  });

  it("A name already claimed is rejected with `NAME_TAKEN` until the admin releases it.", () => {
    const round = createRound();
    rejected(round.claim("prop-1", SETUP_AT + 30_000, "device-new", "token-new"), "NAME_TAKEN");
    expect(round.state.claims["prop-1"]).toBe(deviceOf("prop-1"));

    ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "prop-1" }, SETUP_AT + 31_000));
    expect(round.state.claims["prop-1"]).toBeUndefined();
    ok(round.claim("prop-1", SETUP_AT + 32_000, "device-new", "token-new"));
    expect(round.state.claims["prop-1"]).toBe("device-new");

    rejected(round.debater("prop-1", { type: "START_SPEECH", slotId: "prop-1st" }, T0, tokenOf("prop-1")), "BAD_TOKEN");
    ok(round.debater("prop-1", { type: "START_SPEECH", slotId: "prop-1st" }, T0, "token-new"));
  });

  it("A device claiming a second name is rejected with `INVALID_COMMAND`.", () => {
    const round = createRound();
    ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "opp-3" }, SETUP_AT + 30_000));

    // prop-1's phone, which already holds prop-1, tries to take opp-3 as well.
    rejected(round.claim("opp-3", SETUP_AT + 31_000, deviceOf("prop-1"), "token-second"), "INVALID_COMMAND");
    expect(round.state.claims["opp-3"]).toBeUndefined();
    expect(round.state.claims["prop-1"]).toBe(deviceOf("prop-1"));

    ok(round.claim("opp-3", SETUP_AT + 32_000, "device-opp-3-new", "token-opp-3-new"));
    expect(round.state.claims["opp-3"]).toBe("device-opp-3-new");
  });

  describe("Admin actions on behalf of a debater go through the same checks.", () => {
    it("Request POI for an opponent in opening protected time is rejected with `PROTECTED_TIME`.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      rejected(round.admin({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 30_000), "PROTECTED_TIME");
      expect(speechOf(round.state).popups).toEqual({});
    });

    it("Request POI for the speaker’s teammate is rejected with `NOT_OPPONENT`.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      rejected(round.admin({ type: "REQUEST_POI", askerId: "prop-2" }, T0 + 60_000), "NOT_OPPONENT");
      expect(speechOf(round.state).popups).toEqual({});
    });

    it("Decline during question time is rejected with `QUESTION_ACTIVE`.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.request("opp-2", T0 + 61_000));
      ok(round.accept("opp-1", T0 + 62_000)); // question time until T0 + 77_000
      rejected(round.admin({ type: "DECLINE_POI", askerId: "opp-2" }, T0 + 65_000), "QUESTION_ACTIVE");
      expect(speechOf(round.state).popups).toEqual({ "opp-2": { status: "pending", requestedAt: T0 + 61_000 } });
    });

    it("An accepted Request POI is recorded with `by` admin and the asker’s id.", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      const requested = lastEvent(ok(round.admin({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 60_000)));
      expect(requested).toMatchObject({ type: "POI_REQUESTED", askerId: "opp-1", at: T0 + 60_000, by: ADMIN });
      expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 60_000 } });
    });
  });

  describe("receive", () => {
    it("An event already held is ignored: the replica is unchanged.", () => {
      const round = playBusyRound();
      const phone = createReplica(round.log);
      const before = copy(phone);
      for (const event of [round.log[0]!, round.log[10]!, round.log[round.log.length - 1]!]) {
        expect(receive(phone, event), `version ${event.version}`).toEqual(before);
      }
    });

    it("A version gap throws: the device must catch up first.", () => {
      const round = playBusyRound();
      const phone = createReplica(round.log.slice(0, 10)); // holds versions 1..10
      expect(() => receive(phone, round.log[11]!)).toThrow(); // version 12
      expect(phone.log).toHaveLength(10);
      expect(receive(phone, round.log[10]!).log).toHaveLength(11); // version 11 is next, so it is fine
    });
  });

  it("Claim tokens never enter the log or the state.", () => {
    const round = playBusyRound();
    const tokens = [...Object.values(round.authority.tokens), "token-opp-3-new"];
    expect(tokens.length).toBeGreaterThan(1);
    const published = JSON.stringify({ log: round.log, state: round.state });
    for (const token of tokens) expect(published).not.toContain(token);
    expect(round.state.claims["opp-3"]).toBe("device-opp-3-new");
  });

  it("Turning Record and transcribe on or off is accepted whenever settings can change, even during a speech, and changes nothing in the speech's timing.", () => {
    const round = createRound();
    const update = (config: DebateConfig, t: number) => round.admin({ type: "UPDATE_CONFIG", config }, t);
    const timing = (t: number) => ({ left: remainingMs(round.state, t), safe: safeLeftMs(round.state, t), phase: phase(round.state, t) });

    // Before the first speech.
    ok(update(testConfig({ recording: true }), SETUP_AT + 30_000));
    expect(round.state.config?.recording).toBe(true);

    // During a speech, in safe time: the clock, safe time and the phase are as they were.
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 70_000));
    ok(round.decline("opp-1", T0 + 72_000));
    const before = timing(T0 + 75_000);
    ok(update(testConfig({ recording: false }), T0 + 74_000));
    expect(round.state.config?.recording).toBe(false);
    expect(timing(T0 + 75_000)).toEqual(before);
    ok(update(testConfig({ recording: true }), T0 + 74_500));
    expect(timing(T0 + 75_000)).toEqual(before);

    // While paused, and between speeches.
    ok(round.pause(T0 + 80_000));
    ok(update(testConfig({ recording: false }), T0 + 81_000));
    ok(round.resume(T0 + 82_000));
    ok(round.done(T0 + 100_000));
    ok(update(testConfig({ recording: true }), T0 + 101_000));
    expect(round.state.config?.recording).toBe(true);

    // Not once the round is finished, like every other setting.
    for (const slotId of SLOT_IDS.slice(1)) {
      ok(round.start(slotId, T0 + 200_000));
      ok(round.done(T0 + 210_000));
    }
    expect(round.state.finished).toBe(true);
    rejected(update(testConfig({ recording: false }), T0 + 220_000), "ROUND_FINISHED");
  });

  it("A config without `recording` reads as Record and transcribe off.", () => {
    const { recording: _, ...withoutRecording } = testConfig({ recording: true });
    expect("recording" in withoutRecording).toBe(false);

    const command = parseCommandRequest({ from: { role: "admin" }, command: { type: "CREATE_ROUND", config: withoutRecording } });
    expect(command?.command.type === "CREATE_ROUND" && command.command.config.recording).toBe(false);

    const event = parseEvent({ version: 1, at: SETUP_AT, by: ADMIN, type: "ROUND_CREATED", config: withoutRecording });
    expect(event?.type === "ROUND_CREATED" && event.config.recording).toBe(false);

    // A round created by a version without the switch, then replayed, records nothing.
    const round = createRound();
    const created = round.log[0];
    const old = { ...created, config: withoutRecording };
    expect(replay([parseEvent(old)!]).config?.recording).toBe(false);
  });
});
