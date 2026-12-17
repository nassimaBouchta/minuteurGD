// SPEC.md "Acceptance tests" › Requesting.
// Speech 1st Proposition (speaker prop-1) starts at T0, so "0:59" is T0 + 59_000.
// Its opponents are opp-1, opp-2 and opp-3; prop-2 and prop-3 are teammates.
import { describe, expect, it } from "vitest";
import { canRequest, listPopups } from "../src/index.ts";
import { createRound, ok, QUESTION_MS, rejected, S, speechOf, startSlot, T0 } from "./helpers.ts";

describe("Requesting", () => {
  it("A request at 0:59 is rejected with `PROTECTED_TIME`; at 1:00 it is accepted.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));

    expect(canRequest(round.state, T0 + 59_000, "opp-1")).toEqual({ ok: false, reason: "PROTECTED_TIME" });
    rejected(round.request("opp-1", T0 + 59_000), "PROTECTED_TIME");
    expect(speechOf(round.state).popups).toEqual({});

    expect(canRequest(round.state, T0 + 60_000, "opp-1")).toEqual({ ok: true });
    ok(round.request("opp-1", T0 + 60_000));
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 60_000 } });
  });

  it("A request with 0:30 or less remaining is rejected with `PROTECTED_TIME`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));

    ok(round.request("opp-1", T0 + 449_000)); // 0:31 remaining: still open time
    rejected(round.request("opp-2", T0 + 450_000), "PROTECTED_TIME"); // 0:30 remaining
    rejected(round.request("opp-3", T0 + 470_000), "PROTECTED_TIME"); // 0:10 remaining
    expect(canRequest(round.state, T0 + 450_000, "opp-2")).toEqual({ ok: false, reason: "PROTECTED_TIME" });
  });

  it("A request from the speaker’s teammate is rejected with `NOT_OPPONENT`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));

    rejected(round.request("prop-2", T0 + 120_000), "NOT_OPPONENT");
    rejected(round.request("prop-3", T0 + 120_000), "NOT_OPPONENT");
    expect(listPopups(round.state, T0 + 120_000)).toEqual([]);
  });

  it("A request during a reply speech is rejected with `POI_NOT_ALLOWED`.", () => {
    const round = createRound();
    const replyAt = startSlot(round, "opp-reply", T0); // speaker opp-1; prop-1..3 are opponents

    // 2:00 into the 4:00 reply: neither opening nor closing protected time if POIs were on.
    rejected(round.request("prop-2", replyAt + 120_000), "POI_NOT_ALLOWED");
    expect(canRequest(round.state, replyAt + 120_000, "prop-2")).toEqual({ ok: false, reason: "POI_NOT_ALLOWED" });
  });

  it("A request during safe time is rejected with `SAFE_TIME`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.decline("opp-1", T0 + 61_000)); // safe time from T0 + 61_000

    rejected(round.request("opp-2", T0 + 62_000), "SAFE_TIME");
    rejected(round.request("opp-1", T0 + 61_000 + S - 1), "SAFE_TIME"); // its last millisecond
    expect(speechOf(round.state).popups).toEqual({});
  });

  it("A request during question time is rejected with `QUESTION_ACTIVE`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.accept("opp-1", T0 + 61_000)); // question time until T0 + 76_000

    rejected(round.request("opp-2", T0 + 62_000), "QUESTION_ACTIVE");
    rejected(round.request("opp-3", T0 + 61_000 + QUESTION_MS - 1), "QUESTION_ACTIVE");
    expect(speechOf(round.state).popups).toEqual({});
  });

  it("Two opponents can each have a pending popup at once.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-2", T0 + 61_000));

    expect(speechOf(round.state).popups).toEqual({
      "opp-1": { status: "pending", requestedAt: T0 + 60_000 },
      "opp-2": { status: "pending", requestedAt: T0 + 61_000 },
    });
  });

  it("A second request from the same opponent replaces their popup; there is still one popup for them.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.request("opp-1", T0 + 65_000));

    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: T0 + 65_000 } });
    expect(listPopups(round.state, T0 + 65_000)).toEqual([{ askerId: "opp-1", status: "pending", requestedAt: T0 + 65_000 }]);
  });

  it("A new request from an opponent whose popup is later replaces it with pending.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.request("opp-1", T0 + 60_000));
    ok(round.later("opp-1", T0 + 61_000));
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "later", requestedAt: T0 + 60_000 } });

    const again = T0 + 61_000 + S + 1_000; // once safe time is over
    ok(round.request("opp-1", again));
    expect(speechOf(round.state).popups).toEqual({ "opp-1": { status: "pending", requestedAt: again } });
  });

  it("A request while the admin has paused the speech is rejected with `PAUSED`.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.pause(T0 + 100_000));

    expect(canRequest(round.state, T0 + 110_000, "opp-1")).toEqual({ ok: false, reason: "PAUSED" });
    rejected(round.request("opp-1", T0 + 110_000), "PAUSED");
    expect(speechOf(round.state).popups).toEqual({});
  });
});
