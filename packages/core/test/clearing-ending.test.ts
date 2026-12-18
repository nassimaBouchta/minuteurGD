// SPEC.md "Acceptance tests" › Clearing and ending.
import { describe, expect, it } from "vitest";
import { ADMIN, AUTO, currentSlot, listPopups, nextAutomatic, phase, remainingMs } from "../src/index.ts";
import type { HandleResult } from "../src/index.ts";
import {
  createRound,
  lastEvent,
  ok,
  QUESTION_MS,
  rejected,
  REPLY_MS,
  SPEECH_MS,
  speechOf,
  startSlot,
  T0,
  testConfig,
} from "./helpers.ts";

describe("Clearing and ending", () => {
  it("When closing protected time starts, all popups (pending and later) are cleared.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.later("opp-2", T0 + 62_000));
    const closingAt = T0 + SPEECH_MS - 30_000; // 0:30 left

    expect(nextAutomatic(round.state)).toEqual({ type: "POPUPS_CLEARED", at: closingAt });
    expect(round.tick(closingAt - 1).events).toEqual([]);
    expect(listPopups(round.state, closingAt - 1)).toHaveLength(2);
    expect(listPopups(round.state, closingAt)).toEqual([]);

    const { events } = round.tick(closingAt + 2_000);
    expect(events).toEqual([expect.objectContaining({ type: "POPUPS_CLEARED", at: closingAt, by: AUTO })]);
    expect(speechOf(round.state).popups).toEqual({});
    expect(phase(round.state, closingAt + 2_000).phase).toBe("closingProtected");
  });

  it("At 0:00 the speech ends automatically with no grace.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    const endAt = T0 + SPEECH_MS;

    expect(nextAutomatic(round.state)).toEqual({ type: "SPEECH_ENDED", at: endAt });
    expect(round.tick(endAt - 1).events).toEqual([]);
    expect(remainingMs(round.state, endAt - 1)).toBe(1);

    const { events } = round.tick(endAt);
    expect(events).toEqual([expect.objectContaining({ type: "SPEECH_ENDED", slotId: "prop-1st", at: endAt, by: AUTO })]);
    expect(round.state.speech).toBeNull();
    expect(phase(round.state, endAt).phase).toBe("waiting");
    rejected(round.request("opp-1", endAt), "NOT_RUNNING");
  });

  it("Done ends the speech early; unused time is lost in individual mode.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));

    const ended = lastEvent(ok(round.done(T0 + 300_000))); // 3:00 left unused
    expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 300_000, by: "prop-1" });
    expect(round.state.speech).toBeNull();
    expect(currentSlot(round.state)?.id).toBe("opp-1st");

    // The 3:00 is not carried over to any later speech.
    ok(round.start("opp-1st", T0 + 310_000));
    expect(remainingMs(round.state, T0 + 310_000)).toBe(SPEECH_MS);
    ok(round.done(T0 + 320_000));
    ok(round.start("prop-2nd", T0 + 330_000));
    expect(remainingMs(round.state, T0 + 330_000)).toBe(SPEECH_MS);
  });

  it("Ending a speech clears all popups.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.later("opp-2", T0 + 62_000));

    ok(round.done(T0 + 100_000));
    expect(listPopups(round.state, T0 + 100_000)).toEqual([]);
    ok(round.start("opp-1st", T0 + 110_000));
    expect(speechOf(round.state).popups).toEqual({});
  });

  it("While paused, the admin can end the speech; the speaker’s Done is rejected with `PAUSED`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.pause(T0 + 100_000));

    rejected(round.done(T0 + 110_000), "PAUSED");
    expect(round.state.speech).not.toBeNull();

    const ended = lastEvent(ok(round.adminEnd(T0 + 120_000)));
    expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 120_000, by: ADMIN });
    expect(round.state.speech).toBeNull();
  });

  describe("During question time, the speaker’s Done is rejected with `QUESTION_ACTIVE`; the admin can still end the speech.", () => {
    /** prop-1st with opp-1's question running from T0 + 65_000 to T0 + 80_000. */
    function inQuestion() {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      ok(round.accept("opp-1", T0 + 65_000));
      return round;
    }
    const questionEnd = T0 + 65_000 + QUESTION_MS;

    it("Done is rejected until question time is over, then accepted", () => {
      const round = inQuestion();
      rejected(round.done(T0 + 70_000), "QUESTION_ACTIVE");
      rejected(round.done(questionEnd - 1), "QUESTION_ACTIVE");
      expect(speechOf(round.state).question).toMatchObject({ askerId: "opp-1" });

      // Question time runs its full length; Done works from the moment it ends.
      const { events } = ok(round.done(questionEnd));
      expect(events).toEqual([
        expect.objectContaining({ type: "QUESTION_ENDED", at: questionEnd, by: AUTO }),
        expect.objectContaining({ type: "SPEECH_ENDED", slotId: "prop-1st", at: questionEnd, by: "prop-1" }),
      ]);
      expect(round.state.speech).toBeNull();
    });

    it("the admin can end the speech during question time", () => {
      const round = inQuestion();
      const ended = lastEvent(ok(round.adminEnd(T0 + 70_000)));
      expect(ended).toMatchObject({ type: "SPEECH_ENDED", slotId: "prop-1st", at: T0 + 70_000, by: ADMIN });
      expect(round.state.speech).toBeNull();
    });

    it("paused during question time, Done is rejected with `PAUSED` first, as answers are", () => {
      const round = inQuestion();
      ok(round.pause(T0 + 70_000));
      rejected(round.done(T0 + 75_000), "PAUSED");
      ok(round.resume(T0 + 90_000)); // 10 s of question time left
      rejected(round.done(T0 + 95_000), "QUESTION_ACTIVE");
      ok(round.done(T0 + 100_000));
    });
  });

  it("After the last speech ends, the round is finished but the log is kept, so Undo can still reopen the last speech after a tapped Done or admin end.", () => {
    const round = createRound();
    const replyAt = startSlot(round, "prop-reply", T0);
    ok(round.done(replyAt + 60_000));

    expect(round.state.finished).toBe(true);
    expect(phase(round.state, replyAt + 60_000).phase).toBe("finished");
    const logLength = round.log.length;
    expect(round.log[0]).toMatchObject({ type: "ROUND_CREATED", version: 1 });

    ok(round.undo(replyAt + 70_000));
    expect(round.log).toHaveLength(logLength + 1);
    expect(round.state.finished).toBe(false);
    expect(speechOf(round.state).slotId).toBe("prop-reply");
    expect(phase(round.state, replyAt + 70_000).phase).toBe("noPois");
    // As if Done was never tapped: the reply has been running since it started.
    expect(remainingMs(round.state, replyAt + 70_000)).toBe(REPLY_MS - 70_000);

    // The same after an admin end.
    const other = createRound();
    const otherReplyAt = startSlot(other, "prop-reply", T0);
    ok(other.adminEnd(otherReplyAt + 60_000));
    expect(other.state.finished).toBe(true);
    ok(other.undo(otherReplyAt + 70_000));
    expect(other.state.finished).toBe(false);
    expect(speechOf(other.state).slotId).toBe("prop-reply");
    expect(remainingMs(other.state, otherReplyAt + 70_000)).toBe(REPLY_MS - 70_000);
  });

  it("Commands after the round is finished are rejected with `ROUND_FINISHED`, except `UNDO` and closing the round.", () => {
    const round = createRound();
    const replyAt = startSlot(round, "prop-reply", T0);
    ok(round.done(replyAt + 60_000));
    expect(round.state.finished).toBe(true);
    const t = replyAt + 70_000;

    const roundActions: [string, () => HandleResult][] = [
      ["start by the speaker", () => round.debater("prop-1", { type: "START_SPEECH", slotId: "prop-reply" }, t)],
      ["start by the admin", () => round.admin({ type: "START_SPEECH", slotId: "prop-reply" }, t)],
      ["Done", () => round.debater("prop-1", { type: "END_SPEECH", slotId: "prop-reply" }, t)],
      ["admin end", () => round.admin({ type: "END_SPEECH", slotId: "prop-reply" }, t)],
      ["pause", () => round.pause(t)],
      ["resume", () => round.resume(t)],
      ["request", () => round.debater("opp-1", { type: "REQUEST_POI", askerId: "opp-1" }, t)],
      ["withdraw", () => round.debater("opp-1", { type: "WITHDRAW_POI", askerId: "opp-1" }, t)],
      ["accept", () => round.debater("prop-1", { type: "ACCEPT_POI", askerId: "opp-1" }, t)],
      ["later", () => round.debater("prop-1", { type: "LATER_POI", askerId: "opp-1" }, t)],
      ["decline", () => round.debater("prop-1", { type: "DECLINE_POI", askerId: "opp-1" }, t)],
    ];
    const logLength = round.log.length;
    for (const [name, send] of roundActions) {
      expect(send().rejection, name).toBe("ROUND_FINISHED");
    }
    expect(round.log).toHaveLength(logLength);

    ok(round.undo(t)); // UNDO is still allowed
    expect(round.state.finished).toBe(false);
    ok(round.done(t + 1_000));
    expect(round.state.finished).toBe(true);

    const closed = lastEvent(ok(round.admin({ type: "CLOSE_ROUND" }, t + 2_000))); // and so is closing
    expect(closed).toMatchObject({ type: "ROUND_CLOSED", by: ADMIN });
    expect(round.state.closed).toBe(true);
  });

  it("After the round is finished, name claims, claim releases and settings changes are rejected with `ROUND_FINISHED`.", () => {
    const round = createRound();
    const replyAt = startSlot(round, "prop-reply", T0);
    ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "opp-3" }, replyAt + 1_000)); // a free name for later
    ok(round.done(replyAt + 60_000));
    expect(round.state.finished).toBe(true);
    const t = replyAt + 70_000;
    const claims = { ...round.state.claims };
    const logLength = round.log.length;

    rejected(round.claim("opp-3", t, "device-new", "token-new"), "ROUND_FINISHED");
    rejected(round.admin({ type: "RELEASE_CLAIM", speakerId: "prop-2" }, t), "ROUND_FINISHED");
    rejected(round.admin({ type: "UPDATE_CONFIG", config: testConfig({ safeMs: 20_000 }) }, t), "ROUND_FINISHED");

    expect(round.log).toHaveLength(logLength);
    expect(round.state.claims).toEqual(claims);
    expect(round.state.config).toEqual(round.config);
  });

  it("After the admin closes the round, every command is rejected with `ROUND_FINISHED`, including `UNDO`, and no automatic event is emitted.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000)); // closing protected time and 0:00 are still ahead
    ok(round.admin({ type: "RELEASE_CLAIM", speakerId: "opp-3" }, T0 + 61_000)); // a free name to claim
    ok(round.admin({ type: "CLOSE_ROUND" }, T0 + 100_000));
    expect(round.state.closed).toBe(true);
    expect(phase(round.state, T0 + 100_000).phase).toBe("finished");
    const logLength = round.log.length;

    const t = T0 + 110_000;
    const config = testConfig();
    const commands: [string, () => HandleResult][] = [
      ["CREATE_ROUND", () => round.admin({ type: "CREATE_ROUND", config }, t)],
      ["UPDATE_CONFIG", () => round.admin({ type: "UPDATE_CONFIG", config }, t)],
      ["CLAIM_NAME", () => round.claim("opp-3", t, "device-new", "token-new")],
      ["RELEASE_CLAIM", () => round.admin({ type: "RELEASE_CLAIM", speakerId: "prop-2" }, t)],
      ["START_SPEECH", () => round.debater("opp-1", { type: "START_SPEECH", slotId: "opp-1st" }, t)],
      ["END_SPEECH by the speaker", () => round.debater("prop-1", { type: "END_SPEECH", slotId: "prop-1st" }, t)],
      ["END_SPEECH by the admin", () => round.admin({ type: "END_SPEECH", slotId: "prop-1st" }, t)],
      ["PAUSE", () => round.pause(t)],
      ["RESUME", () => round.resume(t)],
      ["REQUEST_POI", () => round.debater("opp-2", { type: "REQUEST_POI", askerId: "opp-2" }, t)],
      ["WITHDRAW_POI", () => round.debater("opp-1", { type: "WITHDRAW_POI", askerId: "opp-1" }, t)],
      ["ACCEPT_POI", () => round.debater("prop-1", { type: "ACCEPT_POI", askerId: "opp-1" }, t)],
      ["LATER_POI", () => round.debater("prop-1", { type: "LATER_POI", askerId: "opp-1" }, t)],
      ["DECLINE_POI", () => round.debater("prop-1", { type: "DECLINE_POI", askerId: "opp-1" }, t)],
      ["UNDO", () => round.undo(t)],
      ["CLOSE_ROUND", () => round.admin({ type: "CLOSE_ROUND" }, t)],
    ];
    for (const [name, send] of commands) {
      expect(send().rejection, name).toBe("ROUND_FINISHED");
    }
    expect(round.log).toHaveLength(logLength);

    // Popups would clear at 0:30 left and the speech would end at 0:00; after the close, nothing is emitted.
    expect(round.tick(T0 + SPEECH_MS).events).toEqual([]);
    expect(round.tick(T0 + 10 * SPEECH_MS).events).toEqual([]);
    expect(round.log).toHaveLength(logLength);
  });
});
