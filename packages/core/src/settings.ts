// Settings changes (SPEC.md, Debate setup): which ones the authority accepts,
// and which fields the admin's settings form must lock. The authority and the
// form use these same checks, as both use canStart for Start.
import { validateConfig } from "./config.ts";
import { settle } from "./derive.ts";
import { SIDES, slotOf } from "./timing.ts";
import type { Check, DebateConfig, RoundState, TeamSide } from "./types.ts";

/** What a settings change may not touch right now. */
export interface SettingsLocks {
  /** The time mode is locked once the first speech starts. A Start that is undone does not count. */
  timeMode: boolean;
  /** A team's pool is locked while one of its speeches runs, paused or not (interactive mode). */
  pools: Record<TeamSide, boolean>;
  /**
   * A new pool for the team must be greater than this: what the team has
   * already used, while it still has a speech to give (one that has not
   * started and is not skipped). Null when any positive pool is allowed.
   */
  poolAboveMs: Record<TeamSide, number | null>;
  /**
   * slot id -> its speaker is locked: the running speech and every speech
   * before it in the order (between speeches, every speech before the next one).
   */
  speakers: Record<string, boolean>;
}

/**
 * The locks a settings form shows at `now`. Every field not listed here
 * (names, lengths, POI flags, protected, question and safe times, the
 * language) can change while the round runs; timing and POI changes apply
 * only to speeches that have not started.
 */
export function settingsLocks(state: RoundState, now: number): SettingsLocks {
  const s = settle(state, now);
  const speeches = s.config?.speeches ?? [];
  const started = firstUnstarted(s);
  const speaking = speakingTeam(s);
  const lockPool = (team: TeamSide): boolean => team === speaking;
  const poolAbove = (team: TeamSide): number | null => (hasSpeechToGive(s, speeches, team) ? s.poolUsedMs[team] : null);
  return {
    timeMode: anySpeechStarted(s),
    pools: { prop: lockPool("prop"), opp: lockPool("opp") },
    poolAboveMs: { prop: poolAbove("prop"), opp: poolAbove("opp") },
    speakers: Object.fromEntries(speeches.map((slot, i) => [slot.id, i < started])),
  };
}

/**
 * Whether the admin may replace the config with `next` at `now`, or why not:
 * INVALID_COMMAND before the round is created, ROUND_FINISHED once it is
 * finished or closed, then INVALID_COMMAND for an invalid config, a change
 * that does not keep the round's structure, a pool change the pool rules
 * forbid, or a change of time mode after the first speech has started.
 * `next` is a well-formed config: a command the message schema rejects gets
 * INVALID_COMMAND from the authority before any of these checks.
 */
export function canUpdateConfig(state: RoundState, now: number, next: DebateConfig): Check {
  const s = settle(state, now);
  const current = s.config;
  if (current === null) return { ok: false, reason: "INVALID_COMMAND" };
  if (s.finished || s.closed) return { ok: false, reason: "ROUND_FINISHED" };
  if (
    validateConfig(next).length > 0 ||
    !compatible(s, current, next) ||
    !poolChangesAllowed(s, current, next) ||
    (anySpeechStarted(s) && next.timeMode !== current.timeMode)
  ) {
    return { ok: false, reason: "INVALID_COMMAND" };
  }
  return { ok: true };
}

/** Index of the first speech that has not started: the next one between speeches, else the one after the running speech. */
function firstUnstarted(state: RoundState): number {
  return state.speech === null ? state.speechIndex : state.speechIndex + 1;
}

/** The team whose speech is running, paused or not. */
function speakingTeam(state: RoundState): TeamSide | null {
  return state.speech === null ? null : (slotOf(state)?.team ?? null);
}

/** Whether a speech is running or the round has moved past the first speech. The time mode is locked from then on. */
function anySpeechStarted(state: RoundState): boolean {
  return state.speech !== null || state.speechIndex > 0;
}

/** Whether the team still has a speech that has not started and is not skipped. */
function hasSpeechToGive(state: RoundState, speeches: DebateConfig["speeches"], team: TeamSide): boolean {
  const from = firstUnstarted(state);
  return speeches.some((slot, i) => i >= from && slot.team === team && !state.skipped.includes(slot.id));
}

/**
 * A config change keeps the round's structure: the same speech ids in the
 * same order, each for the same team; the same speaker ids on each team, in
 * the same order; and the same speaker for the running speech and every
 * speech before it (between speeches, every speech before the next one).
 */
function compatible(state: RoundState, current: DebateConfig, next: DebateConfig): boolean {
  if (next.speeches.length !== current.speeches.length) return false;
  const started = firstUnstarted(state);
  const sameSlots = current.speeches.every((slot, i) => {
    const other = next.speeches[i];
    if (other === undefined || other.id !== slot.id || other.team !== slot.team) return false;
    return i >= started || other.speakerId === slot.speakerId;
  });
  const sameSpeakers = SIDES.every((side) => {
    const a = current.teams[side].speakers.map((s) => s.id);
    const b = next.teams[side].speakers.map((s) => s.id);
    return a.length === b.length && a.every((id, i) => id === b[i]);
  });
  return sameSlots && sameSpeakers;
}

/**
 * In interactive mode, a config change may set a team's pool only when that
 * team is not speaking: the speaking team's pool is locked until its speech
 * ends, paused or not. It must also leave the pool above what the team has
 * used while the team still has a speech to give: one that has not started
 * and is not skipped. A team whose pool size does not change is not checked.
 */
function poolChangesAllowed(state: RoundState, current: DebateConfig, next: DebateConfig): boolean {
  const pools = next.teamPoolMs;
  if (next.timeMode !== "interactive" || pools === undefined) return true;
  const speaking = speakingTeam(state);
  return SIDES.every((team) => {
    if (current.timeMode === next.timeMode && current.teamPoolMs?.[team] === pools[team]) return true;
    if (team === speaking) return false;
    return !hasSpeechToGive(state, next.speeches, team) || pools[team] > state.poolUsedMs[team];
  });
}
