import type { DebateConfig, Language, RoundEvent, SpeechSlot, Team, TeamSide, TimeMode } from "./types.ts";


/** Placeholder default until the final safe time is chosen (SPEC.md, Open questions). */
export const DEFAULT_SAFE_MS = 15_000;
export const DEFAULT_OPENING_PROTECTED_MS = 60_000;
export const DEFAULT_CLOSING_PROTECTED_MS = 30_000;
export const DEFAULT_QUESTION_MS = 15_000;
export const DEFAULT_SPEECH_MS = 8 * 60_000;
export const DEFAULT_REPLY_MS = 4 * 60_000;
/** Three speeches and the reply: 3 × 8:00 + 4:00. */
export const DEFAULT_TEAM_POOL_MS = 3 * DEFAULT_SPEECH_MS + DEFAULT_REPLY_MS;
/** A round whose last event is older than this is deleted by the relay and the admin app. */
export const ROUND_TTL_MS = 24 * 60 * 60_000;

/** `by` of events the admin sent, including on a debater's behalf. */
export const ADMIN = "admin";
/** `by` of automatic events. */
export const AUTO = "auto";

export interface WsdTeamInput {
  name: string;
  /** 1st, 2nd and 3rd speaker names. */
  speakers: readonly [string, string, string];
  /** Which speaker gives the reply. Default 1. */
  replySpeaker?: 1 | 2;
}

export interface WsdConfigInput {
  prop: WsdTeamInput;
  opp: WsdTeamInput;
  /** Default "en". */
  language?: Language;
  /** Default "individual". */
  timeMode?: TimeMode;
  speechMs?: number;
  replyMs?: number;
  /** Pool per team; only set in interactive mode. Default DEFAULT_TEAM_POOL_MS. */
  teamPoolMs?: number;
  openingProtectedMs?: number;
  closingProtectedMs?: number;
  questionMs?: number;
  safeMs?: number;
}

/** Speaker ids are fixed: prop-1, prop-2, prop-3, opp-1, opp-2, opp-3. */
export function speakerId(team: TeamSide, position: 1 | 2 | 3): string {
  return `${team}-${position}`;
}

/** Speech slot ids in the fixed WSD order. */
export const SLOT_IDS = [
  "prop-1st",
  "opp-1st",
  "prop-2nd",
  "opp-2nd",
  "prop-3rd",
  "opp-3rd",
  "opp-reply",
  "prop-reply",
] as const;

/**
 * Builds a config in the fixed WSD order with the default timings, filling
 * in whatever the input leaves out. Replies have POIs off.
 */
export function createWsdConfig(input: WsdConfigInput): DebateConfig {
  const timeMode = input.timeMode ?? "individual";
  const speechMs = input.speechMs ?? DEFAULT_SPEECH_MS;
  const replyMs = input.replyMs ?? DEFAULT_REPLY_MS;

  const team = (side: TeamSide, t: WsdTeamInput): Team => ({
    name: t.name,
    speakers: t.speakers.map((name, i) => ({ id: speakerId(side, (i + 1) as 1 | 2 | 3), name })),
  });
  const slot = (id: string, label: string, side: TeamSide, position: 1 | 2 | 3, reply: boolean): SpeechSlot => ({
    id,
    label,
    team: side,
    speakerId: speakerId(side, position),
    durationMs: reply ? replyMs : speechMs,
    poiAllowed: !reply,
  });

  const config: DebateConfig = {
    language: input.language ?? "en",
    teams: { prop: team("prop", input.prop), opp: team("opp", input.opp) },
    speeches: [
      slot("prop-1st", "1st Proposition", "prop", 1, false),
      slot("opp-1st", "1st Opposition", "opp", 1, false),
      slot("prop-2nd", "2nd Proposition", "prop", 2, false),
      slot("opp-2nd", "2nd Opposition", "opp", 2, false),
      slot("prop-3rd", "3rd Proposition", "prop", 3, false),
      slot("opp-3rd", "3rd Opposition", "opp", 3, false),
      slot("opp-reply", "Opposition reply", "opp", input.opp.replySpeaker ?? 1, true),
      slot("prop-reply", "Proposition reply", "prop", input.prop.replySpeaker ?? 1, true),
    ],
    timeMode,
    openingProtectedMs: input.openingProtectedMs ?? DEFAULT_OPENING_PROTECTED_MS,
    closingProtectedMs: input.closingProtectedMs ?? DEFAULT_CLOSING_PROTECTED_MS,
    questionMs: input.questionMs ?? DEFAULT_QUESTION_MS,
    safeMs: input.safeMs ?? DEFAULT_SAFE_MS,
  };
  if (timeMode === "interactive") {
    const pool = input.teamPoolMs ?? DEFAULT_TEAM_POOL_MS;
    config.teamPoolMs = { prop: pool, opp: pool };
  }
  return config;
}

/**
 * Checks a config against the WSD rules: 3 speakers per team with unique ids
 * (none equal to "admin" or "auto"), the 8 speeches in the fixed order, each
 * reply given by the team's 1st or 2nd speaker, a positive length per speech
 * in individual mode, positive team pools in interactive mode, and timings
 * that are whole, non-negative milliseconds (question time positive).
 * Returns the problems found; an empty list means the config is valid.
 */
const RESERVED_IDS: ReadonlySet<string> = new Set([ADMIN, AUTO]);

/** The fixed WSD order: each speech's team and which speaker gives it. */
const ORDER: readonly { team: TeamSide; position: 1 | 2 | 3 | "reply" }[] = [
  { team: "prop", position: 1 },
  { team: "opp", position: 1 },
  { team: "prop", position: 2 },
  { team: "opp", position: 2 },
  { team: "prop", position: 3 },
  { team: "opp", position: 3 },
  { team: "opp", position: "reply" },
  { team: "prop", position: "reply" },
];

const isWholeMs = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/**
 * Checks a config against the WSD rules: 3 speakers per team with unique ids
 * (none equal to "admin" or "auto"), the 8 speeches in the fixed order, each
 * reply given by the team's 1st or 2nd speaker, a positive length per speech
 * in individual mode, positive team pools in interactive mode, and timings
 * that are whole, non-negative milliseconds (question time positive).
 * Returns the problems found; an empty list means the config is valid.
 */
export function validateConfig(config: DebateConfig): string[] {
  const problems: string[] = [];
  if (!["fr", "en", "ar"].includes(config.language)) problems.push("language must be fr, en or ar");
  if (config.timeMode !== "individual" && config.timeMode !== "interactive") {
    problems.push("time mode must be individual or interactive");
  }

  const speakerIds = new Set<string>();
  for (const side of ["prop", "opp"] as const) {
    const team = config.teams[side];
    if (team.name.trim() === "") problems.push(`${side}: the team needs a name`);
    if (team.speakers.length !== 3) problems.push(`${side}: a team has exactly 3 speakers`);
    for (const speaker of team.speakers) {
      if (speaker.id === "") problems.push(`${side}: a speaker has no id`);
      if (RESERVED_IDS.has(speaker.id)) problems.push(`${side}: speaker id "${speaker.id}" is reserved`);
      if (speakerIds.has(speaker.id)) problems.push(`speaker id "${speaker.id}" is used twice`);
      speakerIds.add(speaker.id);
      if (speaker.name.trim() === "") problems.push(`${side}: speaker "${speaker.id}" has no name`);
    }
  }

  if (config.speeches.length !== ORDER.length) {
    problems.push(`there must be ${ORDER.length} speeches in the WSD order`);
  } else {
    const slotIds = new Set<string>();
    config.speeches.forEach((slot, i) => {
      const expected = ORDER[i];
      if (expected === undefined) return;
      const where = `speech ${i + 1}`;
      if (slot.id === "" || slotIds.has(slot.id)) problems.push(`${where}: its id must be unique`);
      slotIds.add(slot.id);
      if (slot.team !== expected.team) problems.push(`${where}: must be a ${expected.team} speech`);
      const speakers = config.teams[expected.team].speakers;
      const allowed =
        expected.position === "reply"
          ? [speakers[0]?.id, speakers[1]?.id]
          : [speakers[expected.position - 1]?.id];
      if (!allowed.includes(slot.speakerId)) {
        problems.push(
          expected.position === "reply"
            ? `${where}: the reply is given by the team's 1st or 2nd speaker`
            : `${where}: must be given by the team's speaker ${expected.position}`,
        );
      }
      if (slot.durationMs !== undefined && !isWholeMs(slot.durationMs)) problems.push(`${where}: invalid length`);
      if (config.timeMode === "individual" && !(isWholeMs(slot.durationMs) && slot.durationMs > 0)) {
        problems.push(`${where}: needs a length in individual mode`);
      }
    });
  }

  if (config.timeMode === "interactive") {
    const pool = config.teamPoolMs;
    if (pool === undefined || !(isWholeMs(pool.prop) && pool.prop > 0 && isWholeMs(pool.opp) && pool.opp > 0)) {
      problems.push("interactive mode needs a positive pool for each team");
    }
  }
  for (const key of ["openingProtectedMs", "closingProtectedMs", "questionMs", "safeMs"] as const) {
    if (!isWholeMs(config[key])) problems.push(`${key} must be whole, non-negative milliseconds`);
  }
  if (config.questionMs <= 0) problems.push("question time must be positive");
  return problems;
}

/** True when the round's last event is more than ROUND_TTL_MS before `now`. An empty log is not expired. */
export function isExpired(log: readonly RoundEvent[], now: number): boolean {
  if (log.length === 0) return false;
  const last = Math.max(...log.map((e) => e.at));
  return now - last > ROUND_TTL_MS;
}
