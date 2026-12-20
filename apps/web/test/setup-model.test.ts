import { describe, expect, it } from "vitest";
import { createWsdConfig, DEFAULT_SAFE_MS, validateConfig } from "@debate-timer/core";
import type { DebateConfig } from "@debate-timer/core";
import { checkForm, defaultForm, formFromConfig, withLength, withPool, withRoundLocks } from "../src/admin/setupModel.ts";
import type { SetupForm } from "../src/admin/setupModel.ts";

const NAMES = {
  prop: { name: "Lycée Ibn Rochd", speakers: ["Sara", "Nadia", "Omar"] as [string, string, string] },
  opp: { name: "Collège Atlas", speakers: ["علي", "Lina", "Karim"] as [string, string, string] },
};
const MIN = 60_000;

function filled(form: SetupForm = defaultForm("fr")): SetupForm {
  return {
    ...form,
    teams: {
      prop: { ...form.teams.prop, ...NAMES.prop },
      opp: { ...form.teams.opp, ...NAMES.opp },
    },
  };
}

function configOf(form: SetupForm): DebateConfig {
  const { config, errors } = checkForm(form);
  expect(errors).toEqual({});
  if (config === null) throw new Error("no config");
  return config;
}

const isReply = (id: string) => id.endsWith("-reply");

describe("the setup form", () => {
  it("starts with the default timings and requires every name", () => {
    const { config, errors } = checkForm(defaultForm("en"));
    expect(config).toBeNull();
    expect(errors).toEqual({
      "teams.prop.name": { key: "required" },
      "teams.prop.speaker1": { key: "required" },
      "teams.prop.speaker2": { key: "required" },
      "teams.prop.speaker3": { key: "required" },
      "teams.opp.name": { key: "required" },
      "teams.opp.speaker1": { key: "required" },
      "teams.opp.speaker2": { key: "required" },
      "teams.opp.speaker3": { key: "required" },
    });
  });

  it("with names filled in, gives the WSD config with 5:00 speeches and 2:00 replies", () => {
    const config = configOf(filled(defaultForm("ar")));
    expect(config).toEqual(createWsdConfig({ language: "ar", ...NAMES, speechMs: 5 * MIN, replyMs: 2 * MIN }));
    for (const slot of config.speeches) {
      expect(slot).toMatchObject(isReply(slot.id) ? { durationMs: 2 * MIN, poiAllowed: false } : { durationMs: 5 * MIN, poiAllowed: true });
    }
  });

  it("gives an interactive config with the default pools, 3 × speech length + reply length", () => {
    const config = configOf({ ...filled(), timeMode: "interactive" });
    expect(config.teamPoolMs).toEqual({ prop: 17 * MIN, opp: 17 * MIN });
    expect(validateConfig(config)).toEqual([]);
  });

  it("keeps names as typed, without surrounding spaces", () => {
    const form = filled();
    form.teams.opp.speakers = ["  علي ", "Lina", "Karim"];
    expect(configOf(form).teams.opp.speakers[0]?.name).toBe("علي");
  });

  it("writes the speech length into every regular speech and the reply length into both replies, POIs only in regular speeches", () => {
    const form = { ...filled(), speechLength: "7:30", replyLength: "٣:٠٠" };
    form.teams.opp.replySpeaker = 2;
    const config = configOf(form);
    expect(config.speeches.filter((s) => !isReply(s.id)).map((s) => [s.durationMs, s.poiAllowed])).toEqual(Array(6).fill([450_000, true]));
    expect(config.speeches.filter((s) => isReply(s.id)).map((s) => [s.durationMs, s.poiAllowed])).toEqual(Array(2).fill([180_000, false]));
    expect(config.speeches.find((s) => s.id === "opp-reply")?.speakerId).toBe("opp-2");
  });

  it("shows an existing config and gives it back unchanged", () => {
    const individual = createWsdConfig({ language: "fr", ...NAMES, safeMs: 20_000, questionMs: 20_000, speechMs: 6 * MIN, replyMs: 3 * MIN });
    const interactive = createWsdConfig({
      language: "en",
      timeMode: "interactive",
      teamPoolMs: 25 * MIN,
      prop: { ...NAMES.prop, replySpeaker: 2 },
      opp: NAMES.opp,
      openingProtectedMs: 0,
    });
    for (const config of [individual, interactive]) expect(configOf(formFromConfig(config))).toEqual(config);
  });

  it("in the settings panel, keeps every pool when a length changes", () => {
    const config = createWsdConfig({ ...NAMES, timeMode: "interactive", speechMs: 6 * MIN, replyMs: 3 * MIN, teamPoolMs: 21 * MIN });
    let form = formFromConfig(config);
    expect(form.poolFollows).toEqual({ prop: false, opp: false });
    form = withLength(withLength(form, "speechLength", "7:00"), "replyLength", "2:00");
    expect(form.pools).toEqual({ prop: "21:00", opp: "21:00" });
    const next = configOf(form);
    expect(next.teamPoolMs).toEqual({ prop: 21 * MIN, opp: 21 * MIN });
    expect(next.speeches.map((s) => s.durationMs)).toEqual([...Array<number>(6).fill(7 * MIN), 2 * MIN, 2 * MIN]);
  });
});

describe("on the setup screen, pools follow the lengths", () => {
  it("until the admin types them", () => {
    let form = withLength(defaultForm("en"), "speechLength", "6:00");
    expect(form).toMatchObject({ speechLength: "6:00", pools: { prop: "20:00", opp: "20:00" } });
    form = withPool(form, "opp", "18:00");
    expect(form.poolFollows).toEqual({ prop: true, opp: false });
    form = withLength(form, "replyLength", "3:00");
    expect(form).toMatchObject({ replyLength: "3:00", pools: { prop: "21:00", opp: "18:00" } });
  });

  it("only once both lengths are times above 0", () => {
    const form = defaultForm("en");
    for (const value of ["6:", "", "0:00", "abc"]) {
      expect(withLength(form, "speechLength", value)).toEqual({ ...form, speechLength: value });
    }
    expect(withLength({ ...form, replyLength: "x" }, "speechLength", "6:00").pools).toEqual(form.pools);
  });

});

describe("field errors", () => {
  it("checks both lengths, in both time modes", () => {
    const form = { ...filled(), speechLength: "8:60", replyLength: "0:00" };
    const expected = { speechLength: { key: "duration" }, replyLength: { key: "positive" } };
    expect(checkForm(form).errors).toEqual(expected);
    expect(checkForm({ ...form, timeMode: "interactive" }).errors).toEqual(expected);
  });

  it("checks pools in interactive mode", () => {
    const form = { ...filled(), timeMode: "interactive" as const, pools: { prop: "0", opp: "abc" } };
    expect(checkForm(form).errors).toEqual({
      "pools.prop": { key: "positive" },
      "pools.opp": { key: "duration" },
    });
  });

  it("does not check pools in individual mode", () => {
    const form = filled();
    form.pools = { prop: "", opp: "x" };
    expect(checkForm(form).errors).toEqual({});
  });

  it("asks for whole seconds, and a question time above 0", () => {
    const form = filled();
    form.openingProtected = "1.5";
    form.question = "0";
    form.safe = "";
    form.closingProtected = "0";
    expect(checkForm(form).errors).toEqual({
      openingProtected: { key: "seconds" },
      question: { key: "positive" },
      safe: { key: "seconds" },
    });
  });

  describe("while the round runs", () => {
    const interactive = (pools: SetupForm["pools"]): SetupForm => ({ ...filled(), timeMode: "interactive", pools });
    const config = configOf(interactive({ prop: "8:00", opp: "8:00" }));
    const UNLOCKED = { timeMode: false, speakers: {}, pools: { prop: false, opp: false } };
    const running = (prop: number | null, opp: number | null) => ({ config, locks: { ...UNLOCKED, poolAboveMs: { prop, opp } } });

    it("keeps a changed pool above what its team has already used", () => {
      const form = interactive({ prop: "5:00", opp: "5:01" });
      expect(checkForm(form, running(300_000, 300_000)).errors).toEqual({ "pools.prop": { key: "poolAbove", time: "5:00" } });
      expect(checkForm(form, running(null, 300_000)).errors).toEqual({});
    });

    it("accepts a pool left as it is, even at or below what its team has used", () => {
      // An undo can bring back a time use above a pool lowered earlier; core
      // does not check a pool that does not change, so the form must not either.
      const form = interactive({ prop: "8:00", opp: "8:00" });
      form.teams.prop.name = "Lycée Averroès";
      expect(checkForm(form, running(480_000, 500_000)).errors).toEqual({});
      expect(checkForm({ ...form, pools: { prop: "7:59", opp: "8:00" } }, running(480_000, 500_000)).errors).toEqual({
        "pools.prop": { key: "poolAbove", time: "8:00" },
      });
    });

    it("checks every pool when the round switches to interactive mode", () => {
      const individual = configOf(filled());
      const form = interactive({ prop: "8:00", opp: "8:00" });
      expect(checkForm(form, { config: individual, locks: { ...UNLOCKED, poolAboveMs: { prop: 480_000, opp: null } } }).errors).toEqual({
        "pools.prop": { key: "poolAbove", time: "8:00" },
      });
    });

    it("shows and sends the round's value for a locked pool, whatever the field holds", () => {
      // The pools were typed but not saved, then the Proposition started speaking.
      const form = interactive({ prop: "9:30", opp: "9:30" });
      const locked = { config, locks: { ...UNLOCKED, pools: { prop: true, opp: false }, poolAboveMs: { prop: 60_000, opp: null } } };
      expect(withRoundLocks(form, locked).pools).toEqual({ prop: "8:00", opp: "9:30" });
      const { config: next, errors } = checkForm(form, locked);
      expect(errors).toEqual({});
      expect(next?.teamPoolMs).toEqual({ prop: 8 * MIN, opp: 9.5 * MIN });
      expect(checkForm({ ...form, pools: { prop: "nope", opp: "9:30" } }, locked).errors).toEqual({});
    });

    it("shows a field's own value again once its lock ends, so a field always shows what Save sends", () => {
      // The Proposition's pool was typed but not saved, then its team spoke; a length change moves no pool.
      const form = withLength(withPool(formFromConfig(config), "prop", "9:00"), "speechLength", "7:00");
      const locked = { config, locks: { ...UNLOCKED, pools: { prop: true, opp: false }, poolAboveMs: { prop: 60_000, opp: null } } };
      expect(withRoundLocks(form, locked).pools).toEqual({ prop: "8:00", opp: "8:00" });
      expect(checkForm(form, locked).config?.teamPoolMs).toEqual({ prop: 8 * MIN, opp: 8 * MIN });
      const unlocked = running(60_000, null);
      expect(withRoundLocks(form, unlocked).pools).toEqual({ prop: "9:00", opp: "8:00" });
      expect(checkForm(form, unlocked).config?.teamPoolMs).toEqual({ prop: 9 * MIN, opp: 8 * MIN });
    });

    it("shows and sends the round's time mode and reply speaker once they are locked", () => {
      // Picked in the open panel but not saved, then the first speech and the Proposition reply started.
      const form = { ...interactive({ prop: "8:00", opp: "8:00" }), timeMode: "individual" as const };
      form.teams.prop.replySpeaker = 2;
      form.teams.opp.replySpeaker = 2;
      const locked = { config, locks: { ...UNLOCKED, timeMode: true, speakers: { "prop-reply": true }, poolAboveMs: { prop: null, opp: null } } };
      const shown = withRoundLocks(form, locked);
      expect(shown.timeMode).toBe("interactive");
      expect([shown.teams.prop.replySpeaker, shown.teams.opp.replySpeaker]).toEqual([1, 2]);
      const next = checkForm(form, locked).config;
      expect(next?.timeMode).toBe("interactive");
      expect(next?.speeches.find((s) => s.id === "prop-reply")?.speakerId).toBe("prop-1");
      expect(next?.speeches.find((s) => s.id === "opp-reply")?.speakerId).toBe("opp-2");
    });
  });

  it("uses the spec's placeholder safe time by default", () => {
    expect(configOf(filled()).safeMs).toBe(DEFAULT_SAFE_MS);
  });
});
