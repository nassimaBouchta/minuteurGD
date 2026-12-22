import { describe, expect, it } from "vitest";
import { createAuthority, createWsdConfig, DEFAULT_SAFE_MS, handle, SLOT_IDS } from "@debate-timer/core";
import type { Authority, Command, WsdConfigInput } from "@debate-timer/core";
import { liveView } from "../src/live/view.ts";

const T0 = 1_800_000_000_000;
const NAMES = {
  prop: { name: "Lycée A", speakers: ["Sara", "Nadia", "Omar"] as const },
  opp: { name: "Lycée B", speakers: ["Ali", "Lina", "Karim"] as const },
};

class Round {
  authority: Authority = createAuthority();
  constructor(input: Partial<WsdConfigInput> = {}) {
    this.send({ type: "CREATE_ROUND", config: createWsdConfig({ ...NAMES, ...input }) }, T0 - 60_000);
  }
  send(command: Command, at: number) {
    const result = handle(this.authority, { from: { role: "admin" }, command }, at);
    expect(result.rejection, command.type).toBeNull();
    this.authority = result.authority;
  }
  view(at: number) {
    return liveView(this.authority, at);
  }
}

const NOT = (reason: string) => ({ ok: false, reason });
const OK = { ok: true };

describe("liveView", () => {
  it("before the first speech: waiting, with the time the first speech will have", () => {
    const view = new Round().view(T0);
    expect(view).toMatchObject({
      band: "waiting",
      clockMs: 8 * 60_000,
      slot: expect.objectContaining({ id: "prop-1st" }),
      speakerName: "Sara",
      running: false,
      start: OK,
      next: null,
      popups: [],
      requests: [],
      undo: NOT("NOTHING_TO_UNDO"),
      finished: false,
    });
  });

  it("just after 0:00, before the timer has ended the speech: Undo is disabled, as handle would reject it", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    const at = T0 + 8 * 60_000 + 20;
    expect(round.authority.log.at(-1)?.type).toBe("SPEECH_STARTED");
    expect(round.view(at).undo).toEqual(NOT("NOTHING_TO_UNDO"));
    expect(handle(round.authority, { from: { role: "admin" }, command: { type: "UNDO" } }, at).rejection).toBe("NOTHING_TO_UNDO");
    expect(round.view(T0 + 8 * 60_000 - 20).undo).toEqual(OK);
  });

  it("in opening protected time: the opponents' Request POI buttons say why they are disabled", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    const view = round.view(T0 + 30_000);
    expect(view.band).toBe("protected");
    expect(view.clockMs).toBe(7 * 60_000 + 30_000);
    expect(view.start).toBeNull();
    expect(view.undo).toEqual(OK);
    expect(view.next).toMatchObject({ slot: { id: "opp-1st" }, speakerName: "Ali" });
    expect(view.requests).toEqual([
      { askerId: "opp-1", name: "Ali", check: NOT("PROTECTED_TIME") },
      { askerId: "opp-2", name: "Lina", check: NOT("PROTECTED_TIME") },
      { askerId: "opp-3", name: "Karim", check: NOT("PROTECTED_TIME") },
    ]);
  });

  it("in open time: a request shows as a pending popup that can be answered", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    expect(round.view(T0 + 60_000).band).toBe("open");
    round.send({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 61_000);
    const view = round.view(T0 + 62_000);
    expect(view.popups).toEqual([{ askerId: "opp-1", name: "Ali", status: "pending", answers: { accept: OK, later: OK, decline: OK } }]);
    expect(view.requests.every((r) => r.check.ok)).toBe(true);
  });

  it("after Later: the popup stays without a Later answer, and safe time blocks new requests", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    round.send({ type: "REQUEST_POI", askerId: "opp-2" }, T0 + 61_000);
    round.send({ type: "LATER_POI", askerId: "opp-2" }, T0 + 62_000);
    const view = round.view(T0 + 62_000);
    expect(view.band).toBe("safe");
    expect(view.safeLeftMs).toBe(DEFAULT_SAFE_MS);
    expect(view.popups[0]).toMatchObject({ status: "later", answers: { accept: OK, later: NOT("INVALID_COMMAND"), decline: OK } });
    expect(view.requests[0]?.check).toEqual(NOT("SAFE_TIME"));
  });

  it("during question time: who asks and the countdown; answers are disabled", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    round.send({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 61_000);
    round.send({ type: "REQUEST_POI", askerId: "opp-3" }, T0 + 62_000);
    round.send({ type: "ACCEPT_POI", askerId: "opp-1" }, T0 + 63_000);
    const view = round.view(T0 + 68_000);
    expect(view.band).toBe("question");
    expect(view.question).toEqual({ askerName: "Ali", leftMs: 10_000 });
    expect(view.popups).toEqual([
      expect.objectContaining({ askerId: "opp-3", answers: { accept: NOT("QUESTION_ACTIVE"), later: NOT("QUESTION_ACTIVE"), decline: NOT("QUESTION_ACTIVE") } }),
    ]);
  });

  it("while paused: the Paused band, and answers are rejected with PAUSED", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    round.send({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 61_000);
    round.send({ type: "PAUSE" }, T0 + 62_000);
    const view = round.view(T0 + 90_000);
    expect(view.band).toBe("paused");
    expect(view.clockMs).toBe(8 * 60_000 - 62_000);
    expect(view.popups[0]?.answers.accept).toEqual(NOT("PAUSED"));
    expect(view.requests[0]?.check).toEqual(NOT("PAUSED"));
  });

  it("at the transition to closing protected time, before the authority's event arrives", () => {
    const round = new Round();
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    round.send({ type: "REQUEST_POI", askerId: "opp-1" }, T0 + 61_000);
    const view = round.view(T0 + 8 * 60_000 - 30_000);
    expect(view.band).toBe("protected");
    expect(view.popups).toEqual([]);
  });

  it("in a reply speech: no POIs and no Request POI buttons", () => {
    const round = new Round();
    let t = T0;
    for (const slotId of SLOT_IDS.slice(0, 6)) {
      round.send({ type: "START_SPEECH", slotId }, t);
      round.send({ type: "END_SPEECH", slotId }, t + 10_000);
      t += 20_000;
    }
    round.send({ type: "START_SPEECH", slotId: "opp-reply" }, t);
    const view = round.view(t + 1_000);
    expect(view).toMatchObject({ band: "noPois", requests: [], speakerName: "Ali", next: { slot: { id: "prop-reply" } } });
  });

  it("in interactive mode: what is left of each team's pool", () => {
    const round = new Round({ timeMode: "interactive" });
    round.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    expect(round.view(T0 + 90_000).pools).toEqual([
      { side: "prop", teamName: "Lycée A", leftMs: 28 * 60_000 - 90_000 },
      { side: "opp", teamName: "Lycée B", leftMs: 28 * 60_000 },
    ]);
    expect(new Round().view(T0).pools).toBeNull();
  });

  it("sizes the clock for the longest time of the round: the longest speech, or the larger pool", () => {
    expect(new Round().view(T0).clockWidest).toBe("8:00");
    expect(new Round({ speechMs: 5 * 60_000, replyMs: 12 * 60_000 }).view(T0).clockWidest).toBe("12:00");
    const interactive = new Round({ timeMode: "interactive", teamPoolMs: 9 * 60_000 });
    interactive.send({ type: "START_SPEECH", slotId: "prop-1st" }, T0);
    expect(interactive.view(T0 + 60_000)).toMatchObject({ clockMs: 8 * 60_000, clockWidest: "9:00" });
    expect(new Round({ timeMode: "interactive" }).view(T0).clockWidest).toBe("28:00");
  });

  it("once the round is finished: no speech, no Start, and Undo still possible", () => {
    const round = new Round();
    let t = T0;
    for (const slotId of SLOT_IDS) {
      round.send({ type: "START_SPEECH", slotId }, t);
      round.send({ type: "END_SPEECH", slotId }, t + 10_000);
      t += 20_000;
    }
    expect(round.view(t)).toMatchObject({ band: "finished", finished: true, slot: null, start: null, clockMs: 0, undo: OK });
  });
});
