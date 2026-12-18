// Internal timing helpers shared by the reducer, the derived values and the authority.
import type { Countdown, DebateConfig, RoundState, SpeechSlot, SpeechState, TeamSide } from "./types.ts";

export const SIDES: readonly TeamSide[] = ["prop", "opp"];

/** Speaking time used in this speech. Never counts time before `runningSince`. */
export function usedMs(speech: SpeechState, now: number): number {
  const { runningSince, usedMs: before } = speech.clock;
  return before + (runningSince !== null ? Math.max(0, now - runningSince) : 0);
}

export function countdownMs(countdown: Countdown | null, now: number): number {
  if (countdown === null) return 0;
  const left = countdown.since === null ? countdown.remainingMs : countdown.remainingMs - Math.max(0, now - countdown.since);
  return Math.max(0, left);
}

export function freeze(countdown: Countdown, at: number): Countdown {
  return { remainingMs: countdownMs(countdown, at), since: null };
}

/** Time used against the speech's limit: the pool used before it started (interactive) plus its own. */
export function totalUsedMs(speech: SpeechState, now: number): number {
  return speech.settings.usedBeforeMs + usedMs(speech, now);
}

export function speechRemainingMs(speech: SpeechState, now: number): number {
  return Math.max(0, speech.settings.limitMs - totalUsedMs(speech, now));
}

export function teamOf(config: DebateConfig, speakerId: string): TeamSide | null {
  for (const side of SIDES) {
    if (config.teams[side].speakers.some((s) => s.id === speakerId)) return side;
  }
  return null;
}

export function poolLeftMs(config: DebateConfig, poolUsed: RoundState["poolUsedMs"], team: TeamSide): number {
  return (config.teamPoolMs?.[team] ?? 0) - poolUsed[team];
}

export function poolEmpty(config: DebateConfig, poolUsed: RoundState["poolUsedMs"], team: TeamSide): boolean {
  return config.timeMode === "interactive" && poolLeftMs(config, poolUsed, team) <= 0;
}

/** Time the slot's speech will have when it starts now. */
export function slotAvailableMs(config: DebateConfig, poolUsed: RoundState["poolUsedMs"], slot: SpeechSlot): number {
  return config.timeMode === "interactive" ? Math.max(0, poolLeftMs(config, poolUsed, slot.team)) : (slot.durationMs ?? 0);
}

/** The running speech's slot, or the next one while waiting. */
export function slotOf(state: RoundState): SpeechSlot | null {
  if (state.config === null || state.finished || state.closed) return null;
  return state.config.speeches[state.speechIndex] ?? null;
}
