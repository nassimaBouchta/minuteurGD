// SPEC.md "State diagrams" › Popup (one per opponent): one test per arrow (one
// per trigger where an arrow has several) and one per note line.
// Speech 1st Proposition (speaker prop-1) starts at T0; opp-1..3 are opponents.
import { describe, expect, it } from "vitest";
import { AUTO, listPopups, phase, safeLeftMs } from "../src/index.ts";
import { createRound, lastEvent, ok, QUESTION_MS, rejected, S, SPEECH_MS, speechOf, T0 } from "./helpers.ts";
import type { Round } from "./helpers.ts";

const REQUEST_AT = T0 + 60_000;

/** prop-1st running, with opp-1's popup pending since REQUEST_AT. */
function withPendingPopup(): Round {
  const round = createRound();
  ok(round.start("prop-1st", T0));
  ok(round.request("opp-1", REQUEST_AT));
  return round;
}

const LATER_AT = T0 + 61_000;

/** prop-1st running, with opp-1's popup marked later at LATER_AT (safe time from then). */
function withLaterPopup(): Round {
  const round = withPendingPopup();
  ok(round.later("opp-1", LATER_AT));
  expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "later", requestedAt: REQUEST_AT } });
  return round;
}

describe("Popup state diagram", () => {
  it("popup: [*] --> Pending: request [allowed]", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    rejected(round.request("opp-1", T0 + 30_000), "PROTECTED_TIME"); // not allowed: no popup
    expect(speechOf(round.state).popups).toEqual({});

    const requested = lastEvent(ok(round.request("opp-1", REQUEST_AT)));
    expect(requested).toMatchObject({ type: "POI_REQUESTED", askerId: "opp-1", at: REQUEST_AT, by: "opp-1" });
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: REQUEST_AT } });
  });

  it("popup: Pending --> Pending: request again (replaces it)", () => {
    const round = withPendingPopup();
    ok(round.request("opp-1", REQUEST_AT + 5_000));
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: REQUEST_AT + 5_000 } });
    expect(safeLeftMs(round.state, REQUEST_AT + 5_000)).toBe(0);
  });

  it("popup: Pending --> Later: later (safe time starts)", () => {
    const round = withPendingPopup();
    const later = lastEvent(ok(round.later("opp-1", LATER_AT)));
    expect(later).toMatchObject({ type: "POI_LATER", askerId: "opp-1", at: LATER_AT, by: "prop-1" });
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "later", requestedAt: REQUEST_AT } });
    expect(speechOf(round.state).safe).toEqual({ remainingMs: S, since: LATER_AT });
    expect(phase(round.state, LATER_AT)).toEqual({ phase: "open", safe: true, paused: false });
  });

  it("popup: Later --> Pending: request again (replaces it)", () => {
    const round = withLaterPopup();
    const again = LATER_AT + S + 1_000; // once safe time is over
    ok(round.request("opp-1", again));
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: again } });
  });

  describe("popup: Pending --> [*]: decline (safe time starts), accept (question time starts), or withdrawn", () => {
    it("decline (safe time starts)", () => {
      const round = withPendingPopup();
      ok(round.decline("opp-1", REQUEST_AT + 1_000));
      expect(speechOf(round.state).popups).toEqual({});
      expect(speechOf(round.state).safe).toEqual({ remainingMs: S, since: REQUEST_AT + 1_000 });
    });

    it("accept (question time starts)", () => {
      const round = withPendingPopup();
      ok(round.accept("opp-1", REQUEST_AT + 1_000));
      expect(speechOf(round.state).popups).toEqual({});
      expect(speechOf(round.state).question).toEqual({ askerId: "opp-1", remainingMs: QUESTION_MS, since: REQUEST_AT + 1_000 });
    });

    it("withdrawn", () => {
      const round = withPendingPopup();
      ok(round.withdraw("opp-1", REQUEST_AT + 1_000));
      expect(speechOf(round.state).popups).toEqual({});
      expect(safeLeftMs(round.state, REQUEST_AT + 1_000)).toBe(0);
      expect(phase(round.state, REQUEST_AT + 1_000)).toEqual({ phase: "open", safe: false, paused: false });
    });
  });

  describe("popup: Later --> [*]: decline (safe time starts), accept (question time starts), or withdrawn", () => {
    it("decline (safe time starts)", () => {
      const round = withLaterPopup();
      ok(round.decline("opp-1", LATER_AT + 2_000));
      expect(speechOf(round.state).popups).toEqual({});
      expect(speechOf(round.state).safe).toEqual({ remainingMs: S, since: LATER_AT + 2_000 }); // starts again now
    });

    it("accept (question time starts)", () => {
      const round = withLaterPopup();
      ok(round.accept("opp-1", LATER_AT + 2_000));
      expect(speechOf(round.state).popups).toEqual({});
      expect(speechOf(round.state).question).toEqual({ askerId: "opp-1", remainingMs: QUESTION_MS, since: LATER_AT + 2_000 });
    });

    it("withdrawn", () => {
      const round = withLaterPopup();
      ok(round.withdraw("opp-1", LATER_AT + 2_000));
      expect(speechOf(round.state).popups).toEqual({});
      expect(safeLeftMs(round.state, LATER_AT + 2_000)).toBe(S - 2_000); // the Later's safe time, not restarted
    });
  });

  describe("popup: note right of Later", () => {
    describe("All popups are removed when closing protected time starts or the speech ends.", () => {
      it("closing protected time starts", () => {
        const round = withLaterPopup();
        ok(round.request("opp-2", LATER_AT + S + 1_000));
        const closingAt = T0 + SPEECH_MS - 30_000;
        const { events } = round.tick(closingAt);
        expect(events).toEqual([expect.objectContaining({ type: "POPUPS_CLEARED", at: closingAt, by: AUTO })]);
        expect(speechOf(round.state).popups).toEqual({});
      });

      it("the speech ends", () => {
        const round = withLaterPopup();
        ok(round.request("opp-2", LATER_AT + S + 1_000));
        ok(round.done(LATER_AT + S + 2_000));
        expect(listPopups(round.state, LATER_AT + S + 2_000)).toEqual([]);
        ok(round.start("opp-1st", LATER_AT + S + 10_000));
        expect(speechOf(round.state).popups).toEqual({});
      });
    });

    it("Pressing Later on a popup that is already Later is rejected.", () => {
      const round = withLaterPopup();
      rejected(round.later("opp-1", LATER_AT + 1_000), "INVALID_COMMAND");
      expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "later", requestedAt: REQUEST_AT } });
      expect(speechOf(round.state).safe).toEqual({ remainingMs: S, since: LATER_AT }); // not restarted
    });

    it("Answering one popup does not change the others.", () => {
      const round = withPendingPopup(); // opp-1 pending since REQUEST_AT
      ok(round.request("opp-2", REQUEST_AT + 1_000));
      ok(round.request("opp-3", REQUEST_AT + 2_000));

      ok(round.later("opp-1", REQUEST_AT + 3_000));
      expect(speechOf(round.state).popups).toEqual({
        "opp-1": { status: "later", requestedAt: REQUEST_AT },
        "opp-2": { status: "pending", requestedAt: REQUEST_AT + 1_000 },
        "opp-3": { status: "pending", requestedAt: REQUEST_AT + 2_000 },
      });

      ok(round.accept("opp-3", REQUEST_AT + 4_000));
      expect(speechOf(round.state).popups).toEqual({
        "opp-1": { status: "later", requestedAt: REQUEST_AT },
        "opp-2": { status: "pending", requestedAt: REQUEST_AT + 1_000 },
      });

      const questionEnd = REQUEST_AT + 4_000 + QUESTION_MS;
      ok(round.decline("opp-2", questionEnd + 1_000));
      expect(speechOf(round.state).popups).toEqual({
        "opp-1": { status: "later", requestedAt: REQUEST_AT },
      });
    });
  });
});
