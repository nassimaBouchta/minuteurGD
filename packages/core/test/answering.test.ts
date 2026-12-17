// SPEC.md "Acceptance tests" › Answering.
// Speech 1st Proposition (speaker prop-1) starts at T0; opp-1..3 are opponents.
import { describe, expect, it } from "vitest";
import { canAnswer, listPopups, phase, questionLeftMs, safeLeftMs, usedMs } from "../src/index.ts";
import type { Answer } from "../src/index.ts";
import { copy, createRound, lastEvent, ok, QUESTION_MS, rejected, S, speechOf, T0 } from "./helpers.ts";

const ANSWERS: readonly Answer[] = ["accept", "later", "decline"];

describe("Answering", () => {
  it("Decline removes the popup and starts S of safe time at `at`; the clock keeps running.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));

    const declined = lastEvent(ok(round.decline("opp-1", T0 + 70_000)));
    expect(declined).toMatchObject({ type: "POI_DECLINED", askerId: "opp-1", at: T0 + 70_000, by: "prop-1" });
    const speech = speechOf(round.state);
    expect(speech.popups).toEqual({});
    expect(speech.safe).toEqual({ remainingMs: S, since: declined.at });
    expect(safeLeftMs(round.state, declined.at)).toBe(S);
    expect(safeLeftMs(round.state, declined.at + 1_000)).toBe(S - 1_000);
    expect(speech.clock.runningSince).not.toBeNull();
    expect(usedMs(speech, T0 + 75_000)).toBe(75_000);
  });

  it("Later keeps the popup as later and starts S of safe time at `at`; the clock keeps running.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));

    const later = lastEvent(ok(round.later("opp-1", T0 + 70_000)));
    expect(later).toMatchObject({ type: "POI_LATER", askerId: "opp-1", at: T0 + 70_000, by: "prop-1" });
    const speech = speechOf(round.state);
    expect(speech.popups).toEqual({ "opp-1": { status: "later", requestedAt: T0 + 60_000 } });
    expect(speech.safe).toEqual({ remainingMs: S, since: later.at });
    expect(safeLeftMs(round.state, later.at + 1_000)).toBe(S - 1_000);
    expect(speech.clock.runningSince).not.toBeNull();
    expect(usedMs(speech, T0 + 75_000)).toBe(75_000);
  });

  it("Accept removes the popup, pauses the clock and starts question time.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));

    const accepted = lastEvent(ok(round.accept("opp-1", T0 + 70_000)));
    expect(accepted).toMatchObject({ type: "POI_ACCEPTED", askerId: "opp-1", at: T0 + 70_000, by: "prop-1" });
    const speech = speechOf(round.state);
    expect(speech.popups).toEqual({});
    expect(speech.clock.runningSince).toBeNull();
    expect(usedMs(speech, T0 + 70_000)).toBe(70_000);
    expect(usedMs(speech, T0 + 80_000)).toBe(70_000);
    expect(speech.question).toEqual({ askerId: "opp-1", remainingMs: QUESTION_MS, since: accepted.at });
    expect(questionLeftMs(round.state, accepted.at + 5_000)).toBe(QUESTION_MS - 5_000);
    expect(phase(round.state, accepted.at + 5_000)).toEqual({ phase: "question", safe: false, paused: false });
  });

  it("Accept during safe time is allowed.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.decline("opp-2", T0 + 62_000));
    expect(phase(round.state, T0 + 63_000)).toEqual({ phase: "open", safe: true, paused: false });

    expect(canAnswer(round.state, T0 + 63_000, "opp-1", "accept")).toEqual({ ok: true });
    ok(round.accept("opp-1", T0 + 63_000));
    expect(speechOf(round.state).question).toEqual({ askerId: "opp-1", remainingMs: QUESTION_MS, since: T0 + 63_000 });
  });

  it("Accepting a later popup is allowed.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.later("opp-1", T0 + 61_000));

    const acceptAt = T0 + 61_000 + S + 1_000;
    ok(round.accept("opp-1", acceptAt));
    expect(speechOf(round.state).popups).toEqual({});
    expect(speechOf(round.state).question).toEqual({ askerId: "opp-1", remainingMs: QUESTION_MS, since: acceptAt });
  });

  it("Declining a later popup is allowed.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.later("opp-1", T0 + 61_000));

    const declineAt = T0 + 61_000 + S + 1_000;
    ok(round.decline("opp-1", declineAt));
    expect(speechOf(round.state).popups).toEqual({});
    expect(speechOf(round.state).safe).toEqual({ remainingMs: S, since: declineAt });
  });

  it("Later on a popup that is already later is rejected with `INVALID_COMMAND`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.later("opp-1", T0 + 61_000));

    expect(canAnswer(round.state, T0 + 62_000, "opp-1", "later")).toEqual({ ok: false, reason: "INVALID_COMMAND" });
    rejected(round.later("opp-1", T0 + 62_000), "INVALID_COMMAND"); // during the safe time it started
    rejected(round.later("opp-1", T0 + 61_000 + S + 1_000), "INVALID_COMMAND"); // after it
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "later", requestedAt: T0 + 60_000 } });
  });

  it("Any answer during question time is rejected with `QUESTION_ACTIVE`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.request("opp-3", T0 + 62_000));
    ok(round.later("opp-3", T0 + 63_000));
    ok(round.accept("opp-1", T0 + 64_000)); // question time until T0 + 79_000
    const popups = copy(speechOf(round.state).popups);

    for (const answer of ANSWERS) {
      rejected(round.answer(answer, "opp-2", T0 + 70_000), "QUESTION_ACTIVE");
    }
    rejected(round.accept("opp-3", T0 + 70_000), "QUESTION_ACTIVE");
    rejected(round.decline("opp-3", T0 + 64_000 + QUESTION_MS - 1), "QUESTION_ACTIVE");
    expect(canAnswer(round.state, T0 + 70_000)).toEqual({ ok: false, reason: "QUESTION_ACTIVE" });
    expect(speechOf(round.state).popups).toEqual(popups);
  });

  it("Any answer while the admin has paused the speech is rejected with `PAUSED`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.later("opp-2", T0 + 62_000));
    ok(round.pause(T0 + 63_000));
    const popups = copy(speechOf(round.state).popups);

    for (const answer of ANSWERS) {
      rejected(round.answer(answer, "opp-1", T0 + 70_000), "PAUSED");
    }
    rejected(round.accept("opp-2", T0 + 70_000), "PAUSED");
    rejected(round.decline("opp-2", T0 + 70_000), "PAUSED");
    // The admin answering on the speaker's behalf follows the same rules.
    rejected(round.admin({ type: "ACCEPT_POI", askerId: "opp-1" }, T0 + 70_000), "PAUSED");
    expect(canAnswer(round.state, T0 + 70_000)).toEqual({ ok: false, reason: "PAUSED" });
    expect(speechOf(round.state).popups).toEqual(popups);
  });

  it("Answering one popup leaves the others unchanged.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.request("opp-3", T0 + 62_000));

    ok(round.later("opp-3", T0 + 63_000));
    expect(speechOf(round.state).popups).toEqual({
      "opp-1": { status: "pending", requestedAt: T0 + 60_000 },
      "opp-2": { status: "pending", requestedAt: T0 + 61_000 },
      "opp-3": { status: "later", requestedAt: T0 + 62_000 },
    });

    ok(round.decline("opp-2", T0 + 64_000));
    expect(speechOf(round.state).popups).toEqual({
      "opp-1": { status: "pending", requestedAt: T0 + 60_000 },
      "opp-3": { status: "later", requestedAt: T0 + 62_000 },
    });

    ok(round.accept("opp-1", T0 + 65_000));
    expect(speechOf(round.state).popups).toEqual({
      "opp-3": { status: "later", requestedAt: T0 + 62_000 },
    });
  });

  it("Popups are listed oldest request first; a replacing request moves to the end.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.request("opp-3", T0 + 62_000));
    expect(listPopups(round.state, T0 + 62_000).map((p) => p.askerId)).toEqual(["opp-1", "opp-2", "opp-3"]);

    ok(round.request("opp-1", T0 + 63_000));
    expect(listPopups(round.state, T0 + 63_000)).toEqual([
      { askerId: "opp-2", status: "pending", requestedAt: T0 + 61_000 },
      { askerId: "opp-3", status: "pending", requestedAt: T0 + 62_000 },
      { askerId: "opp-1", status: "pending", requestedAt: T0 + 63_000 },
    ]);
  });
});
