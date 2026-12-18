// SPEC.md "Acceptance tests" › Protected time.
import { describe, expect, it } from "vitest";
import { phase } from "../src/index.ts";
import { createRound, ok, rejected, T0 } from "./helpers.ts";

describe("Protected time", () => {
  it("Opening protected time is counted in speaking time: an admin pause during it does not shorten it.", () => {
    const round = createRound();
    ok(round.start("prop-1st", T0));
    ok(round.pause(T0 + 30_000));
    ok(round.resume(T0 + 50_000)); // 20 s paused: 1:00 of speaking time is reached at T0 + 80_000

    rejected(round.request("opp-1", T0 + 60_000), "PROTECTED_TIME"); // 1:00 after Start, 0:40 spoken
    rejected(round.request("opp-1", T0 + 79_000), "PROTECTED_TIME"); // 0:59 spoken
    expect(phase(round.state, T0 + 79_999).phase).toBe("openingProtected");

    expect(phase(round.state, T0 + 80_000)).toEqual({ phase: "open", safe: false, paused: false });
    ok(round.request("opp-1", T0 + 80_000)); // 1:00 spoken
  });

  it("When opening and closing protected time overlap, closing protected time wins and there is no open time.", () => {
    // An 80 s speech: opening protected covers its first 60 s of speaking time,
    // closing protected its last 30 s (from 0:50), so they overlap from 0:50 to 1:00.
    const round = createRound({ speechMs: 80_000 });
    ok(round.start("prop-1st", T0));

    expect(phase(round.state, T0 + 49_000).phase).toBe("openingProtected");
    for (let ms = 50_000; ms < 80_000; ms += 1_000) {
      expect(phase(round.state, T0 + ms).phase, `${ms} ms into the speech`).toBe("closingProtected");
    }
    for (let ms = 0; ms < 80_000; ms += 1_000) {
      expect(phase(round.state, T0 + ms).phase, `${ms} ms into the speech`).not.toBe("open");
    }

    rejected(round.request("opp-1", T0 + 55_000), "PROTECTED_TIME");
    rejected(round.request("opp-1", T0 + 60_000), "PROTECTED_TIME");
    rejected(round.request("opp-1", T0 + 70_000), "PROTECTED_TIME");
  });
});
