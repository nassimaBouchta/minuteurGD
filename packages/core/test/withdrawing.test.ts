// SPEC.md "Acceptance tests" › Withdrawing, plus the "Withdrawing" POI rule
// on when a withdrawal is allowed.
import { describe, expect, it } from "vitest";
import { phase, safeLeftMs } from "../src/index.ts";
import { createRound, lastEvent, ok, QUESTION_MS, rejected, S, speechOf, T0 } from "./helpers.ts";

describe("Withdrawing", () => {
  describe("An opponent can withdraw their pending or later popup; it is removed and safe time does not start.", () => {
    it("pending popup", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));

      const withdrawn = lastEvent(ok(round.withdraw("opp-1", T0 + 61_000)));
      expect(withdrawn).toMatchObject({ type: "POI_WITHDRAWN", askerId: "opp-1", at: T0 + 61_000, by: "opp-1" });
      expect(speechOf(round.state).popups).toEqual({});
      expect(safeLeftMs(round.state, T0 + 61_000)).toBe(0);
      expect(phase(round.state, T0 + 61_000)).toEqual({ phase: "open", safe: false, paused: false });
      ok(round.request("opp-2", T0 + 61_000)); // not blocked by safe time
    });

    it("later popup", () => {
      const round = createRound();
      ok(round.start("prop-1st", T0));
      ok(round.request("opp-1", T0 + 60_000));
      const laterAt = T0 + 61_000;
      ok(round.later("opp-1", laterAt)); // safe time from laterAt, started by Later

      ok(round.withdraw("opp-1", laterAt + 2_000));
      expect(speechOf(round.state).popups).toEqual({});
      // Safe time still counts from the Later, not from the withdrawal...
      expect(safeLeftMs(round.state, laterAt + 2_000)).toBe(S - 2_000);
      // ...so it is over S after the Later, which a restart at the withdrawal would still block.
      ok(round.request("opp-2", laterAt + S + 1_000));
    });
  });

  it("Withdrawing when there is no popup is rejected with `NO_SUCH_POPUP`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    rejected(round.withdraw("opp-1", T0 + 60_000), "NO_SUCH_POPUP");

    ok(round.request("opp-1", T0 + 61_000));
    ok(round.decline("opp-1", T0 + 62_000));
    rejected(round.withdraw("opp-1", T0 + 63_000), "NO_SUCH_POPUP");
  });

  it("A withdrawal from someone who is not an opponent of the speaker is rejected with `NOT_OPPONENT`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));

    rejected(round.withdraw("prop-2", T0 + 61_000), "NOT_OPPONENT"); // the speaker's teammate
    rejected(round.withdraw("prop-1", T0 + 61_000), "NOT_OPPONENT"); // the speaker
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 60_000 } });
  });

  it("Withdrawing is allowed while the popup exists, including during safe time, question time and an admin pause.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));
    ok(round.request("opp-3", T0 + 62_000));

    ok(round.later("opp-3", T0 + 63_000)); // safe time
    ok(round.withdraw("opp-3", T0 + 64_000));

    ok(round.accept("opp-1", T0 + 65_000)); // question time
    ok(round.withdraw("opp-2", T0 + 66_000));
    expect(speechOf(round.state).popups).toEqual({});

    const questionEnd = T0 + 65_000 + QUESTION_MS;
    ok(round.request("opp-3", questionEnd + S + 1_000));
    ok(round.pause(questionEnd + S + 2_000)); // admin pause
    ok(round.withdraw("opp-3", questionEnd + S + 3_000));
    expect(speechOf(round.state).popups).toEqual({});
  });
});
