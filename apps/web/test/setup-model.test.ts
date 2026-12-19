import { describe, expect, it } from "vitest";
import { createWsdConfig, DEFAULT_SAFE_MS, validateConfig } from "@debate-timer/core";
import type { DebateConfig } from "@debate-timer/core";
import { checkForm, defaultForm, formFromConfig, slotSpeakerName } from "../src/admin/setupModel.ts";
import type { SetupForm } from "../src/admin/setupModel.ts";

const NAMES = {
  prop: { name: "Lycée Ibn Rochd", speakers: ["Sara", "Nadia", "Omar"] as [string, string, string] },
  opp: { name: "Collège Atlas", speakers: ["علي", "Lina", "Karim"] as [string, string, string] },
};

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

  it("with names filled in, gives the WSD config with core's defaults", () => {
    expect(configOf(filled(defaultForm("ar")))).toEqual(createWsdConfig({ language: "ar", ...NAMES }));
  });

  it("gives an interactive config with the default 28:00 pools", () => {
    const config = configOf({ ...filled(), timeMode: "interactive" });
    expect(config.teamPoolMs).toEqual({ prop: 28 * 60_000, opp: 28 * 60_000 });
    expect(validateConfig(config)).toEqual([]);
  });

  it("keeps names as typed, without surrounding spaces", () => {
    const form = filled();
    form.teams.opp.speakers = ["  علي ", "Lina", "Karim"];
    expect(configOf(form).teams.opp.speakers[0]?.name).toBe("علي");
  });

  it("sets each speech's length and POI flag, and the reply speaker", () => {
    const form = filled();
    form.speeches["prop-1st"] = { length: "7:30", poiAllowed: false };
    form.speeches["opp-reply"] = { length: "٥:٠٠", poiAllowed: true };
    form.teams.opp.replySpeaker = 2;
    const config = configOf(form);
    expect(config.speeches.find((s) => s.id === "prop-1st")).toMatchObject({ durationMs: 450_000, poiAllowed: false });
    expect(config.speeches.find((s) => s.id === "opp-reply")).toMatchObject({ durationMs: 300_000, poiAllowed: true, speakerId: "opp-2" });
  });

  it("shows an existing config and gives it back unchanged", () => {
    const individual = createWsdConfig({ language: "fr", ...NAMES, safeMs: 20_000, questionMs: 20_000, speechMs: 6 * 60_000 });
    individual.speeches[2] = { ...individual.speeches[2]!, poiAllowed: false };
    const interactive = createWsdConfig({
      language: "en",
      timeMode: "interactive",
      teamPoolMs: 25 * 60_000,
      prop: { ...NAMES.prop, replySpeaker: 2 },
      opp: NAMES.opp,
      openingProtectedMs: 0,
    });
    for (const config of [individual, interactive]) expect(configOf(formFromConfig(config))).toEqual(config);
  });
});

describe("field errors", () => {
  it("checks speech lengths in individual mode", () => {
    const form = filled();
    form.speeches["prop-1st"].length = "8:60";
    form.speeches["opp-1st"].length = "0:00";
    expect(checkForm(form).errors).toEqual({
      "speeches.prop-1st.length": { key: "duration" },
      "speeches.opp-1st.length": { key: "positive" },
    });
  });

  it("checks pools, not speech lengths, in interactive mode", () => {
    const form = { ...filled(), timeMode: "interactive" as const };
    form.speeches["prop-1st"].length = "nope";
    form.pools = { prop: "0", opp: "abc" };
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
    const running = (prop: number | null, opp: number | null) => ({ config, locks: { poolAboveMs: { prop, opp } } });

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
      expect(checkForm(form, { config: individual, locks: { poolAboveMs: { prop: 480_000, opp: null } } }).errors).toEqual({
        "pools.prop": { key: "poolAbove", time: "8:00" },
      });
    });
  });

  it("uses the spec's placeholder safe time by default", () => {
    expect(configOf(filled()).safeMs).toBe(DEFAULT_SAFE_MS);
  });
});

describe("slotSpeakerName", () => {
  it("names each speech's speaker, the reply's as chosen", () => {
    const form = filled();
    form.teams.prop.replySpeaker = 2;
    expect(slotSpeakerName(form, "prop-3rd")).toBe("Omar");
    expect(slotSpeakerName(form, "opp-1st")).toBe("علي");
    expect(slotSpeakerName(form, "prop-reply")).toBe("Nadia");
    expect(slotSpeakerName(form, "opp-reply")).toBe("علي");
  });
});
