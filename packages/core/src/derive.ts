// Derived values: pure functions of state and `now`. The UI calls these on
// every frame, and the authority uses the same checks to validate commands.
import { AUTO } from "./config.ts";
import { automaticBody, nextAutomatic } from "./automatic.ts";
import { apply } from "./reducer.ts";
import {
  countdownMs as countdownLeft,
  poolEmpty,
  slotAvailableMs,
  slotOf,
  speechRemainingMs,
  teamOf,
  totalUsedMs,
  usedMs as speechUsedMs,
} from "./timing.ts";
import type {
  Answer,
  Check,
  Countdown,
  PhaseInfo,
  PopupView,
  RejectionReason,
  RoundEvent,
  RoundState,
  SpeechSlot,
  SpeechState,
  TeamSide,
} from "./types.ts";

const OK: Check = { ok: true };
const no = (reason: RejectionReason): Check => ({ ok: false, reason });

/** Speaking time used in this speech: `usedMs + (runningSince !== null ? now - runningSince : 0)`. */
export function usedMs(speech: SpeechState, now: number): number {
  return speechUsedMs(speech, now);
}

/**
 * The state as it will be at `now` once the authority has emitted every
 * automatic event due by then (question time ending, popups cleared at
 * closing protected time, the speech ending at 0:00). The version is left
 * unchanged. Every function below reads the settled state, so a phone shows
 * a transition at its exact time, before the event arrives.
 */
export function settle(state: RoundState, now: number): RoundState {
  let settled = state;
  // A speech has at most three automatic events in a row (question end, popups cleared, 0:00).
  for (let i = 0; i < 8; i++) {
    const due = nextAutomatic(settled);
    if (due === null || due.at > now) break;
    const event = { ...automaticBody(settled, due), version: settled.version + 1, at: due.at, by: AUTO } as RoundEvent;
    settled = apply(settled, event);
  }
  return settled === state ? state : { ...settled, version: state.version };
}

/**
 * Time left for the current speech, never below 0: speech length minus time
 * used (individual), or what remains of the team pool (interactive). While
 * waiting, the time the next speech will have. 0 before the round is created
 * and once it is finished.
 */
export function remainingMs(state: RoundState, now: number): number {
  const s = settle(state, now);
  if (s.speech !== null) return speechRemainingMs(s.speech, now);
  const slot = slotOf(s);
  if (s.config === null || slot === null) return 0;
  return slotAvailableMs(s.config, s.poolUsedMs, slot);
}

/**
 * What remains of a team's pool, including the running speech's use. Null in
 * individual mode. For the team that is speaking, this is the speaker's own
 * clock; that team's pool cannot change until the speech ends.
 */
export function poolRemainingMs(state: RoundState, team: TeamSide, now: number): number | null {
  const s = settle(state, now);
  const config = s.config;
  if (config === null || config.timeMode !== "interactive" || config.teamPoolMs === undefined) return null;
  const slot = slotOf(s);
  if (s.speech !== null && slot !== null && slot.team === team) return speechRemainingMs(s.speech, now);
  return Math.max(0, config.teamPoolMs[team] - s.poolUsedMs[team]);
}

/** Time left on a countdown (question time or safe time), frozen while paused, never below 0. 0 for null. */
export function countdownMs(countdown: Countdown | null, now: number): number {
  return countdownLeft(countdown, now);
}

/** Question time left, or 0 when no question is active. */
export function questionLeftMs(state: RoundState, now: number): number {
  return countdownLeft(settle(state, now).speech?.question ?? null, now);
}

/** Safe time left, or 0 when safe time is not running. */
export function safeLeftMs(state: RoundState, now: number): number {
  const s = settle(state, now);
  return phaseOf(s, now).safe ? countdownLeft(s.speech?.safe ?? null, now) : 0;
}

/**
 * The phase, with the `safe` and `paused` flags. Closing protected time wins
 * over opening protected time when they overlap. `noPois` for a speech with
 * POIs off. `waiting` between speeches and before the round is created;
 * `finished` once every speech is ended or skipped, or the round is closed.
 */
export function phase(state: RoundState, now: number): PhaseInfo {
  return phaseOf(settle(state, now), now);
}

/** The phase of an already settled state. */
function phaseOf(s: RoundState, now: number): PhaseInfo {
  if (s.config !== null && (s.finished || s.closed)) return { phase: "finished", safe: false, paused: false };
  const speech = s.speech;
  if (speech === null) return { phase: "waiting", safe: false, paused: false };
  const paused = speech.pausedByAdmin;
  if (!speech.settings.poiAllowed) return { phase: "noPois", safe: false, paused };
  if (speech.question !== null) return { phase: "question", safe: false, paused };
  if (speechRemainingMs(speech, now) <= speech.settings.closingProtectedMs) {
    return { phase: "closingProtected", safe: false, paused };
  }
  if (totalUsedMs(speech, now) < speech.settings.openingProtectedMs) {
    return { phase: "openingProtected", safe: false, paused };
  }
  return { phase: "open", safe: countdownLeft(speech.safe, now) > 0, paused };
}

/**
 * Whether `askerId` may request a POI now, or why not. Checked in this order:
 * NOT_RUNNING (no speech), INVALID_COMMAND (unknown speaker), NOT_OPPONENT,
 * PAUSED, POI_NOT_ALLOWED, QUESTION_ACTIVE, PROTECTED_TIME, SAFE_TIME.
 */
export function canRequest(state: RoundState, now: number, askerId: string): Check {
  const s = settle(state, now);
  const speech = s.speech;
  const slot = slotOf(s);
  if (s.config === null || speech === null || slot === null) return no("NOT_RUNNING");
  const team = teamOf(s.config, askerId);
  if (team === null) return no("INVALID_COMMAND");
  if (team === slot.team) return no("NOT_OPPONENT");
  if (speech.pausedByAdmin) return no("PAUSED");
  if (!speech.settings.poiAllowed) return no("POI_NOT_ALLOWED");
  if (speech.question !== null) return no("QUESTION_ACTIVE");
  const info = phaseOf(s, now);
  if (info.phase === "openingProtected" || info.phase === "closingProtected") return no("PROTECTED_TIME");
  if (info.safe) return no("SAFE_TIME");
  return OK;
}

/**
 * Whether the speaker may answer now, or why not. Without arguments, the
 * general check: NOT_RUNNING, PAUSED, QUESTION_ACTIVE. With `askerId`, also
 * NO_SUCH_POPUP; with `answer` "later" on a popup that is already later,
 * INVALID_COMMAND.
 */
export function canAnswer(state: RoundState, now: number, askerId?: string, answer?: Answer): Check {
  const speech = settle(state, now).speech;
  if (speech === null) return no("NOT_RUNNING");
  if (speech.pausedByAdmin) return no("PAUSED");
  if (speech.question !== null) return no("QUESTION_ACTIVE");
  if (askerId === undefined) return OK;
  const popup = speech.popups[askerId];
  if (popup === undefined) return no("NO_SUCH_POPUP");
  if (answer === "later" && popup.status === "later") return no("INVALID_COMMAND");
  return OK;
}

/**
 * Whether the next speech can start now, or why not: INVALID_COMMAND when a
 * speech is running or none is left, then POOL_EMPTY when its team's pool is
 * used up (interactive mode; only an undo can leave a pool so, and the admin
 * raises it to go on). The authority checks the speech id and the sender
 * (NOT_SPEAKER) before this.
 */
export function canStart(state: RoundState, now: number): Check {
  const s = settle(state, now);
  const slot = slotOf(s);
  if (s.config === null || s.speech !== null || slot === null) return no("INVALID_COMMAND");
  if (poolEmpty(s.config, s.poolUsedMs, slot.team)) return no("POOL_EMPTY");
  return OK;
}

/** The current speech's popups, oldest request first. */
export function listPopups(state: RoundState, now: number): PopupView[] {
  const speech = settle(state, now).speech;
  if (speech === null) return [];
  return Object.entries(speech.popups)
    .map(([askerId, popup]) => ({ askerId, status: popup.status, requestedAt: popup.requestedAt }))
    .sort((a, b) => a.requestedAt - b.requestedAt);
}

/** The running speech's slot, or the next one while waiting. Null before the round is created or once it is finished. */
export function currentSlot(state: RoundState): SpeechSlot | null {
  return slotOf(state);
}

/** "m:ss" with Western digits, rounded up to the whole second: 0:01 until the last second is over, 0:00 exactly at the end. */
export function formatClock(ms: number): string {
  const seconds = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  const s = seconds % 60;
  return `${Math.floor(seconds / 60)}:${s < 10 ? "0" : ""}${s}`;
}
