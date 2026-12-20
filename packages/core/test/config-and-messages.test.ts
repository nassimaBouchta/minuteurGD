// Rules the API documents beyond the checklist: config validation, config
// commands with an invalid config, and malformed command messages.
import { describe, expect, it } from "vitest";
import { ADMIN, createAuthority, handle, parseCommandRequest, parseEvent, validateConfig } from "../src/index.ts";
import type { CommandRequest, DebateConfig, RoundEvent } from "../src/index.ts";
import { createRound, rejected, SETUP_AT, testConfig } from "./helpers.ts";

describe("validateConfig", () => {
  it("accepts the WSD config in both time modes", () => {
    expect(validateConfig(testConfig())).toEqual([]);
    expect(validateConfig(testConfig({ timeMode: "interactive" }))).toEqual([]);
  });

  it.each<[string, () => DebateConfig]>([
    ["a team without exactly 3 speakers", () => {
      const c = testConfig();
      return { ...c, teams: { ...c.teams, prop: { ...c.teams.prop, speakers: c.teams.prop.speakers.slice(0, 2) } } };
    }],
    ["speeches out of the fixed WSD order", () => {
      const c = testConfig();
      return { ...c, speeches: [c.speeches[1]!, c.speeches[0]!, ...c.speeches.slice(2)] };
    }],
    ["a reply given by the 3rd speaker", () => {
      const c = testConfig();
      return { ...c, speeches: c.speeches.map((s) => (s.id === "opp-reply" ? { ...s, speakerId: "opp-3" } : s)) };
    }],
    ["a reply with POIs", () => {
      const c = testConfig();
      return { ...c, speeches: c.speeches.map((s) => (s.id === "opp-reply" ? { ...s, poiAllowed: true } : s)) };
    }],
    ["a speech of length 0 in individual mode", () => {
      const c = testConfig();
      return { ...c, speeches: c.speeches.map((s) => (s.id === "prop-1st" ? { ...s, durationMs: 0 } : s)) };
    }],
    ["interactive mode without team pools", () => {
      const { teamPoolMs: _pools, ...c } = testConfig({ timeMode: "interactive" });
      return c;
    }],
    ["question time of 0", () => ({ ...testConfig(), questionMs: 0 })],
    ["a negative safe time", () => ({ ...testConfig(), safeMs: -1 })],
    ["a timing that is not whole milliseconds", () => ({ ...testConfig(), openingProtectedMs: 60_000.5 })],
  ])("reports %s", (_name, make) => {
    expect(validateConfig(make()).length).toBeGreaterThan(0);
  });
});

describe("config commands with an invalid config", () => {
  it("CREATE_ROUND with an invalid config is rejected with INVALID_COMMAND", () => {
    const result = handle(
      createAuthority(),
      { from: { role: "admin" }, command: { type: "CREATE_ROUND", config: { ...testConfig(), questionMs: 0 } } },
      SETUP_AT,
    );
    expect(result.rejection).toBe("INVALID_COMMAND");
    expect(result.events).toEqual([]);
    expect(result.authority.log).toEqual([]);
  });

  it("UPDATE_CONFIG with an invalid config is rejected with INVALID_COMMAND", () => {
    const round = createRound();
    const config = round.state.config;
    rejected(round.admin({ type: "UPDATE_CONFIG", config: { ...testConfig(), safeMs: -1 } }, SETUP_AT + 30_000), "INVALID_COMMAND");
    expect(round.state.config).toEqual(config);
  });
});

describe("parseCommandRequest", () => {
  it("returns a well-formed command request", () => {
    const debater: CommandRequest = {
      from: { role: "debater", speakerId: "opp-1", token: "token-opp-1" },
      command: { type: "REQUEST_POI", askerId: "opp-1" },
    };
    const admin: CommandRequest = { from: { role: "admin" }, command: { type: "UNDO" } };
    expect(parseCommandRequest(debater)).toEqual(debater);
    expect(parseCommandRequest(admin)).toEqual(admin);
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["a string", "REQUEST_POI"],
    ["an empty object", {}],
    ["a request with no command", { from: { role: "admin" } }],
    ["a request with no sender", { command: { type: "PAUSE" } }],
    ["an unknown command type", { from: { role: "admin" }, command: { type: "FLY" } }],
    ["an unknown role", { from: { role: "judge" }, command: { type: "PAUSE" } }],
    ["a command missing its payload", { from: { role: "admin" }, command: { type: "REQUEST_POI" } }],
    ["a payload of the wrong type", { from: { role: "admin" }, command: { type: "START_SPEECH", slotId: 42 } }],
  ])("returns null for %s", (_name, raw) => {
    expect(parseCommandRequest(raw)).toBeNull();
  });
});

describe("parseEvent", () => {
  const requested: RoundEvent = { type: "POI_REQUESTED", askerId: "opp-1", version: 9, at: SETUP_AT + 60_000, by: "opp-1" };

  it("returns a well-formed event", () => {
    expect(parseEvent(requested)).toEqual(requested);
    const created: RoundEvent = { type: "ROUND_CREATED", config: testConfig(), version: 1, at: SETUP_AT, by: ADMIN };
    expect(parseEvent(created)).toEqual(created);
  });

  it("strips unknown fields such as a token", () => {
    const claimed: RoundEvent = { type: "NAME_CLAIMED", speakerId: "opp-1", deviceId: "device-opp-1", version: 5, at: SETUP_AT, by: "opp-1" };
    const parsed = parseEvent({ ...claimed, token: "token-opp-1" });
    expect(parsed).toEqual(claimed);
    expect(parsed).not.toHaveProperty("token");
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["an empty `by`", { ...requested, by: "" }],
    ["an unknown type", { ...requested, type: "FLY" }],
  ])("returns null for %s", (_name, raw) => {
    expect(parseEvent(raw)).toBeNull();
  });
});
