// The setup form (SPEC.md "Debate setup"), as plain data: what each field
// holds while the admin types, how it becomes a DebateConfig, and which field
// is wrong. Field errors are translation keys; core's validateConfig is the
// final check, and its English messages are never shown.
import { createWsdConfig, DEFAULT_CLOSING_PROTECTED_MS, DEFAULT_OPENING_PROTECTED_MS, DEFAULT_QUESTION_MS, DEFAULT_SAFE_MS, validateConfig } from "@debate-timer/core";
import type { DebateConfig, Language, SettingsLocks, TeamSide, TimeMode } from "@debate-timer/core";
import { formatClock, formatSeconds, parseDuration, parseSeconds } from "../format.ts";

export const SIDES: readonly TeamSide[] = ["prop", "opp"];
export const POSITIONS = [1, 2, 3] as const;
export type Position = (typeof POSITIONS)[number];

/**
 * The form's default lengths (SPEC.md "Timing settings"). Core's
 * createWsdConfig keeps the WSD lengths (8:00 and 4:00) that the acceptance
 * tests use; the admin always starts from these.
 */
export const FORM_SPEECH_MS = 5 * 60_000;
export const FORM_REPLY_MS = 2 * 60_000;

/** A team's default pool: its three speeches and its reply. */
export function defaultPoolMs(speechMs: number, replyMs: number): number {
  return 3 * speechMs + replyMs;
}

export interface TeamForm {
  name: string;
  speakers: [string, string, string];
  replySpeaker: 1 | 2;
}

export interface SetupForm {
  language: Language;
  timeMode: TimeMode;
  teams: Record<TeamSide, TeamForm>;
  /** m:ss, the six regular speeches. In interactive mode it only sets the default pools. */
  speechLength: string;
  /** m:ss, both replies. In interactive mode it only sets the default pools. */
  replyLength: string;
  /** m:ss, interactive mode only */
  pools: Record<TeamSide, string>;
  /**
   * The pools that follow the lengths (3 × speech + reply). On the setup
   * screen both do until the admin types them; in the settings panel none
   * does, so a pool changes only when the admin edits it.
   */
  poolFollows: Record<TeamSide, boolean>;
  /** Whole seconds */
  openingProtected: string;
  closingProtected: string;
  question: string;
  safe: string;
  /** Record and transcribe (SPEC.md "Transcripts"), off for every new round. */
  recording: boolean;
}

export type LengthField = "speechLength" | "replyLength";
export const LENGTH_FIELDS: readonly LengthField[] = ["speechLength", "replyLength"];

export type TimingField = "openingProtected" | "closingProtected" | "question" | "safe";
export const TIMING_FIELDS: readonly TimingField[] = ["openingProtected", "closingProtected", "question", "safe"];

/** A field's address, used to show its error beside it. */
export type FieldId =
  | `teams.${TeamSide}.name`
  | `teams.${TeamSide}.speaker${Position}`
  | LengthField
  | `pools.${TeamSide}`
  | TimingField;

export type FieldError =
  | { key: "required" | "duration" | "seconds" | "positive" }
  /** The pool must be more than `time` (m:ss), what the team has already used. */
  | { key: "poolAbove"; time: string };

export type FieldErrors = Partial<Record<FieldId, FieldError>>;

/** The form for a new round: empty names and the default timings. */
export function defaultForm(language: Language): SetupForm {
  const team = (): TeamForm => ({ name: "", speakers: ["", "", ""], replySpeaker: 1 });
  const pool = formatClock(defaultPoolMs(FORM_SPEECH_MS, FORM_REPLY_MS));
  return {
    language,
    timeMode: "individual",
    teams: { prop: team(), opp: team() },
    speechLength: formatClock(FORM_SPEECH_MS),
    replyLength: formatClock(FORM_REPLY_MS),
    pools: { prop: pool, opp: pool },
    poolFollows: { prop: true, opp: true },
    openingProtected: formatSeconds(DEFAULT_OPENING_PROTECTED_MS),
    closingProtected: formatSeconds(DEFAULT_CLOSING_PROTECTED_MS),
    question: formatSeconds(DEFAULT_QUESTION_MS),
    safe: formatSeconds(DEFAULT_SAFE_MS),
    recording: false,
  };
}

/**
 * The form showing an existing config, for the settings panel: the lengths
 * of its first regular speech and first reply. Its pools do not follow the
 * lengths: during the round, a length change never changes a pool.
 */
export function formFromConfig(config: DebateConfig): SetupForm {
  const team = (side: TeamSide): TeamForm => {
    const names = config.teams[side].speakers.map((s) => s.name);
    return {
      name: config.teams[side].name,
      speakers: [names[0] ?? "", names[1] ?? "", names[2] ?? ""],
      replySpeaker: replySpeakerOf(config, side),
    };
  };
  const speechMs = config.speeches.find((s) => !isReply(s.id))?.durationMs ?? FORM_SPEECH_MS;
  const replyMs = config.speeches.find((s) => isReply(s.id))?.durationMs ?? FORM_REPLY_MS;
  // An individual-mode config has no pools: show the default ones, in case the admin switches mode.
  const poolMs = (side: TeamSide) => config.teamPoolMs?.[side] ?? defaultPoolMs(speechMs, replyMs);
  return {
    language: config.language,
    timeMode: config.timeMode,
    teams: { prop: team("prop"), opp: team("opp") },
    speechLength: formatClock(speechMs),
    replyLength: formatClock(replyMs),
    pools: { prop: formatClock(poolMs("prop")), opp: formatClock(poolMs("opp")) },
    poolFollows: { prop: false, opp: false },
    openingProtected: formatSeconds(config.openingProtectedMs),
    closingProtected: formatSeconds(config.closingProtectedMs),
    question: formatSeconds(config.questionMs),
    safe: formatSeconds(config.safeMs),
    recording: config.recording === true,
  };
}

/**
 * The form with a new speech or reply length. Once both lengths are times
 * above 0, every pool that follows the lengths becomes 3 × speech + reply.
 */
export function withLength(form: SetupForm, field: LengthField, value: string): SetupForm {
  const next: SetupForm = field === "speechLength" ? { ...form, speechLength: value } : { ...form, replyLength: value };
  const speechMs = parseDuration(next.speechLength);
  const replyMs = parseDuration(next.replyLength);
  if (speechMs === null || replyMs === null || speechMs <= 0 || replyMs <= 0) return next;
  const pool = formatClock(defaultPoolMs(speechMs, replyMs));
  const follows = (side: TeamSide) => form.poolFollows[side];
  return { ...next, pools: { prop: follows("prop") ? pool : next.pools.prop, opp: follows("opp") ? pool : next.pools.opp } };
}

/** The form with a pool the admin typed: from now on it keeps its value when the lengths change. */
export function withPool(form: SetupForm, side: TeamSide, value: string): SetupForm {
  return { ...form, pools: { ...form.pools, [side]: value }, poolFollows: { ...form.poolFollows, [side]: false } };
}

/** While the round runs: the config it runs with, and settingsLocks' locks and pool floors. */
export interface RunningRound {
  config: DebateConfig;
  locks: Pick<SettingsLocks, "timeMode" | "speakers" | "pools" | "poolAboveMs">;
}

/** The round's pool for `side` while it is locked (its team is speaking), else undefined. */
function lockedPoolMs(side: TeamSide, running: RunningRound | undefined): number | undefined {
  return running?.locks.pools[side] === true ? running.config.teamPoolMs?.[side] : undefined;
}

/**
 * The form as the settings panel shows and sends it: a field always shows
 * what Save sends. A field locked while the round runs (the time mode, a
 * reply speaker, a pool) holds the round's value, whatever it held when the
 * lock began: for example a pool or a mode changed but not saved just before
 * a Start. Once the lock ends, the field shows its own value again. Every
 * other field is as typed.
 */
export function withRoundLocks(form: SetupForm, running?: RunningRound): SetupForm {
  if (running === undefined) return form;
  const { config, locks } = running;
  const team = (side: TeamSide): TeamForm =>
    locks.speakers[`${side}-reply`] === true ? { ...form.teams[side], replySpeaker: replySpeakerOf(config, side) } : form.teams[side];
  const pool = (side: TeamSide): string => {
    const locked = lockedPoolMs(side, running);
    return locked === undefined ? form.pools[side] : formatClock(locked);
  };
  return {
    ...form,
    timeMode: locks.timeMode ? config.timeMode : form.timeMode,
    teams: { prop: team("prop"), opp: team("opp") },
    pools: { prop: pool("prop"), opp: pool("opp") },
  };
}

/**
 * The config the form describes, or the errors that stop it. The lengths are
 * checked in both modes, since both show them; pools in interactive mode
 * only. Every regular speech gets the speech length and POIs, both replies
 * the reply length and no POIs. While the round runs, a locked pool keeps
 * the round's value, and a team's pool that changes must be more than its
 * floor in `running.locks`; a pool left as it is passes, as in core's
 * canUpdateConfig.
 */
export function checkForm(typed: SetupForm, running?: RunningRound): { config: DebateConfig | null; errors: FieldErrors } {
  const form = withRoundLocks(typed, running);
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

  const speechMs = duration("speechLength", form.speechLength, true);
  const replyMs = duration("replyLength", form.replyLength, true);

  const pools = Object.fromEntries(
    SIDES.map((side) => {
      const id = `pools.${side}` as const;
      const lockedMs = lockedPoolMs(side, running);
      if (interactive && lockedMs !== undefined) return [side, lockedMs];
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

  if (Object.keys(errors).length > 0 || speechMs === undefined || replyMs === undefined) return { config: null, errors };

  // createWsdConfig gives every regular speech speechMs with POIs, and both replies replyMs without.
  const config = createWsdConfig({
    language: form.language,
    timeMode: form.timeMode,
    prop: teams.prop,
    opp: teams.opp,
    speechMs,
    replyMs,
    openingProtectedMs,
    closingProtectedMs,
    questionMs,
    safeMs,
    recording: form.recording,
  });
  if (interactive) config.teamPoolMs = { prop: pools.prop, opp: pools.opp };
  // The form's own checks cover everything validateConfig checks; this is the backstop.
  return validateConfig(config).length > 0 ? { config: null, errors } : { config, errors };
}

/**
 * The Record and transcribe switch (SPEC.md "Consent and the recording
 * indicator"): without the club's access code on the laptop it is disabled,
 * with its reason, and off.
 */
export function recordingSwitch(form: SetupForm, accessCode: string): { enabled: boolean; checked: boolean; reason: "needsCode" | null } {
  const enabled = accessCode !== "";
  return { enabled, checked: enabled && form.recording, reason: enabled ? null : "needsCode" };
}

/** Which of the team's speakers gives its reply in `config`: its 1st or 2nd. */
function replySpeakerOf(config: DebateConfig, side: TeamSide): 1 | 2 {
  const reply = config.speeches.find((s) => s.id === `${side}-reply`);
  return reply?.speakerId === config.teams[side].speakers[1]?.id ? 2 : 1;
}

function isReply(slotId: string): boolean {
  return slotId.endsWith("-reply");
}
