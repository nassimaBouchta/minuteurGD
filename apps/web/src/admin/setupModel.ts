// The setup form (SPEC.md "Debate setup"), as plain data: what each field
// holds while the admin types, how it becomes a DebateConfig, and which field
// is wrong. Field errors are translation keys; core's validateConfig is the
// final check, and its English messages are never shown.
import { createWsdConfig, DEFAULT_CLOSING_PROTECTED_MS, DEFAULT_OPENING_PROTECTED_MS, DEFAULT_QUESTION_MS, DEFAULT_REPLY_MS, DEFAULT_SAFE_MS, DEFAULT_SPEECH_MS, DEFAULT_TEAM_POOL_MS, SLOT_IDS, validateConfig } from "@debate-timer/core";
import type { DebateConfig, Language, SettingsLocks, TeamSide, TimeMode } from "@debate-timer/core";
import { formatClock, formatSeconds, parseDuration, parseSeconds } from "../format.ts";
import type { SlotId } from "../i18n/index.tsx";

export const SIDES: readonly TeamSide[] = ["prop", "opp"];
export const POSITIONS = [1, 2, 3] as const;
export type Position = (typeof POSITIONS)[number];

export interface TeamForm {
  name: string;
  speakers: [string, string, string];
  replySpeaker: 1 | 2;
}

export interface SpeechForm {
  /** m:ss */
  length: string;
  poiAllowed: boolean;
}

export interface SetupForm {
  language: Language;
  timeMode: TimeMode;
  teams: Record<TeamSide, TeamForm>;
  speeches: Record<SlotId, SpeechForm>;
  /** m:ss, interactive mode only */
  pools: Record<TeamSide, string>;
  /** Whole seconds */
  openingProtected: string;
  closingProtected: string;
  question: string;
  safe: string;
}

export type TimingField = "openingProtected" | "closingProtected" | "question" | "safe";
export const TIMING_FIELDS: readonly TimingField[] = ["openingProtected", "closingProtected", "question", "safe"];

/** A field's address, used to show its error beside it. */
export type FieldId =
  | `teams.${TeamSide}.name`
  | `teams.${TeamSide}.speaker${Position}`
  | `speeches.${SlotId}.length`
  | `pools.${TeamSide}`
  | TimingField;

export type FieldError =
  | { key: "required" | "duration" | "seconds" | "positive" }
  /** The pool must be more than `time` (m:ss), what the team has already used. */
  | { key: "poolAbove"; time: string };

export type FieldErrors = Partial<Record<FieldId, FieldError>>;

const isReply = (slotId: SlotId) => slotId.endsWith("-reply");

/** The form for a new round: empty names, the default timings, replies without POIs. */
export function defaultForm(language: Language): SetupForm {
  const team = (): TeamForm => ({ name: "", speakers: ["", "", ""], replySpeaker: 1 });
  return {
    language,
    timeMode: "individual",
    teams: { prop: team(), opp: team() },
    speeches: Object.fromEntries(
      SLOT_IDS.map((id) => [id, { length: formatClock(isReply(id) ? DEFAULT_REPLY_MS : DEFAULT_SPEECH_MS), poiAllowed: !isReply(id) }]),
    ) as Record<SlotId, SpeechForm>,
    pools: { prop: formatClock(DEFAULT_TEAM_POOL_MS), opp: formatClock(DEFAULT_TEAM_POOL_MS) },
    openingProtected: formatSeconds(DEFAULT_OPENING_PROTECTED_MS),
    closingProtected: formatSeconds(DEFAULT_CLOSING_PROTECTED_MS),
    question: formatSeconds(DEFAULT_QUESTION_MS),
    safe: formatSeconds(DEFAULT_SAFE_MS),
  };
}

/** The form showing an existing config, for the settings panel. */
export function formFromConfig(config: DebateConfig): SetupForm {
  const team = (side: TeamSide): TeamForm => {
    const names = config.teams[side].speakers.map((s) => s.name);
    const reply = config.speeches.find((s) => s.id === `${side}-reply`);
    return {
      name: config.teams[side].name,
      speakers: [names[0] ?? "", names[1] ?? "", names[2] ?? ""],
      replySpeaker: reply?.speakerId === config.teams[side].speakers[1]?.id ? 2 : 1,
    };
  };
  const defaults = defaultForm(config.language);
  return {
    language: config.language,
    timeMode: config.timeMode,
    teams: { prop: team("prop"), opp: team("opp") },
    speeches: Object.fromEntries(
      SLOT_IDS.map((id) => {
        const slot = config.speeches.find((s) => s.id === id);
        const length = slot?.durationMs === undefined ? defaults.speeches[id].length : formatClock(slot.durationMs);
        return [id, { length, poiAllowed: slot?.poiAllowed ?? !isReply(id) }];
      }),
    ) as Record<SlotId, SpeechForm>,
    pools: {
      prop: config.teamPoolMs === undefined ? defaults.pools.prop : formatClock(config.teamPoolMs.prop),
      opp: config.teamPoolMs === undefined ? defaults.pools.opp : formatClock(config.teamPoolMs.opp),
    },
    openingProtected: formatSeconds(config.openingProtectedMs),
    closingProtected: formatSeconds(config.closingProtectedMs),
    question: formatSeconds(config.questionMs),
    safe: formatSeconds(config.safeMs),
  };
}

/** While the round runs: the config it runs with, and settingsLocks' pool floors. */
export interface RunningRound {
  config: DebateConfig;
  locks: Pick<SettingsLocks, "poolAboveMs">;
}

/**
 * The config the form describes, or the errors that stop it. Speech lengths
 * are checked in individual mode only and pools in interactive mode only,
 * since only those fields are shown. While the round runs, a team's pool
 * that changes must be more than its floor in `running.locks`; a pool left
 * as it is passes, as in core's canUpdateConfig.
 */
export function checkForm(form: SetupForm, running?: RunningRound): { config: DebateConfig | null; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const interactive = form.timeMode === "interactive";

  const name = (id: FieldId, value: string): string => {
    if (value.trim() === "") errors[id] = { key: "required" };
    return value.trim();
  };
  const duration = (id: FieldId, value: string, check: boolean): number | undefined => {
    const ms = parseDuration(value);
    if (!check) return ms ?? undefined;
    if (ms === null) errors[id] = { key: "duration" };
    else if (ms <= 0) errors[id] = { key: "positive" };
    return ms ?? undefined;
  };
  const seconds = (id: TimingField, positive: boolean): number => {
    const ms = parseSeconds(form[id]);
    if (ms === null) errors[id] = { key: "seconds" };
    else if (positive && ms <= 0) errors[id] = { key: "positive" };
    return ms ?? 0;
  };

  const teams = Object.fromEntries(
    SIDES.map((side) => {
      const t = form.teams[side];
      const speakers = POSITIONS.map((p) => name(`teams.${side}.speaker${p}`, t.speakers[p - 1] ?? "")) as [string, string, string];
      return [side, { name: name(`teams.${side}.name`, t.name), speakers, replySpeaker: t.replySpeaker }];
    }),
  ) as Record<TeamSide, { name: string; speakers: [string, string, string]; replySpeaker: 1 | 2 }>;

  const lengths = Object.fromEntries(SLOT_IDS.map((id) => [id, duration(`speeches.${id}.length`, form.speeches[id].length, !interactive)]));

  const pools = Object.fromEntries(
    SIDES.map((side) => {
      const id = `pools.${side}` as const;
      const ms = duration(id, form.pools[side], interactive);
      const above = running?.locks.poolAboveMs[side] ?? null;
      const unchanged = running?.config.timeMode === "interactive" && running.config.teamPoolMs?.[side] === ms;
      if (interactive && ms !== undefined && errors[id] === undefined && above !== null && !unchanged && ms <= above) {
        errors[id] = { key: "poolAbove", time: formatClock(above) };
      }
      return [side, ms ?? 0];
    }),
  ) as Record<TeamSide, number>;

  const openingProtectedMs = seconds("openingProtected", false);
  const closingProtectedMs = seconds("closingProtected", false);
  const questionMs = seconds("question", true);
  const safeMs = seconds("safe", false);

  if (Object.keys(errors).length > 0) return { config: null, errors };

  const base = createWsdConfig({
    language: form.language,
    timeMode: form.timeMode,
    prop: teams.prop,
    opp: teams.opp,
    openingProtectedMs,
    closingProtectedMs,
    questionMs,
    safeMs,
  });
  const config: DebateConfig = {
    ...base,
    speeches: base.speeches.map((slot) => {
      const { durationMs: _default, ...rest } = slot;
      const length = lengths[slot.id];
      const poiAllowed = form.speeches[slot.id as SlotId].poiAllowed;
      return length === undefined ? { ...rest, poiAllowed } : { ...rest, durationMs: length, poiAllowed };
    }),
  };
  if (interactive) config.teamPoolMs = { prop: pools.prop, opp: pools.opp };
  // The form's own checks cover everything validateConfig checks; this is the backstop.
  return validateConfig(config).length > 0 ? { config: null, errors } : { config, errors };
}

/** Which team and speaker give each speech (SPEC.md "Speech order"). */
export const SLOT_SPEAKER: Record<SlotId, { side: TeamSide; position: Position | "reply" }> = {
  "prop-1st": { side: "prop", position: 1 },
  "opp-1st": { side: "opp", position: 1 },
  "prop-2nd": { side: "prop", position: 2 },
  "opp-2nd": { side: "opp", position: 2 },
  "prop-3rd": { side: "prop", position: 3 },
  "opp-3rd": { side: "opp", position: 3 },
  "opp-reply": { side: "opp", position: "reply" },
  "prop-reply": { side: "prop", position: "reply" },
};

/** The name the form gives the speaker of `slotId`. */
export function slotSpeakerName(form: SetupForm, slotId: SlotId): string {
  const { side, position } = SLOT_SPEAKER[slotId];
  const team = form.teams[side];
  return team.speakers[(position === "reply" ? team.replySpeaker : position) - 1] ?? "";
}
