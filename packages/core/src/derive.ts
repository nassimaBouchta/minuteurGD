// Derived values: pure functions of state and `now`. The UI calls these on
// every frame, and the authority uses the same checks to validate commands.
import type {
  Answer,
  Check,
  Countdown,
  PhaseInfo,
  PopupView,
  RoundState,
  SpeechSlot,
  SpeechState,
  TeamSide,
} from "./types.ts";
import { notImplemented } from "./not-implemented.ts";

/** Speaking time used in this speech: `usedMs + (runningSince !== null ? now - runningSince : 0)`. */
export function usedMs(speech: SpeechState, now: number): number {
  return notImplemented("usedMs", speech, now);
}

/**
 * The state as it will be at `now` once the authority has emitted every
 * automatic event due by then (question time ending, popups cleared at
 * closing protected time, the speech ending at 0:00). The version is left
 * unchanged. Every function below reads the settled state, so a phone shows
 * a transition at its exact time, before the event arrives.
 */
export function settle(state: RoundState, now: number): RoundState {
  return notImplemented("settle", state, now);
}

/**
 * Time left for the current speech, never below 0: speech length minus time
 * used (individual), or what remains of the team pool (interactive). While
 * waiting, the time the next speech will have. 0 before the round is created
 * and once it is finished.
 */
export function remainingMs(state: RoundState, now: number): number {
  return notImplemented("remainingMs", state, now);
}

/** What remains of a team's pool, including the running speech's use. Null in individual mode. */
export function poolRemainingMs(state: RoundState, team: TeamSide, now: number): number | null {
  return notImplemented("poolRemainingMs", state, team, now);
}

/** Time left on a countdown (question time or safe time), frozen while paused, never below 0. 0 for null. */
export function countdownMs(countdown: Countdown | null, now: number): number {
  return notImplemented("countdownMs", countdown, now);
}

/** Question time left, or 0 when no question is active. */
export function questionLeftMs(state: RoundState, now: number): number {
  return notImplemented("questionLeftMs", state, now);
}

/** Safe time left, or 0 when safe time is not running. */
export function safeLeftMs(state: RoundState, now: number): number {
  return notImplemented("safeLeftMs", state, now);
}

/**
 * The phase, with the `safe` and `paused` flags. Closing protected time wins
 * over opening protected time when they overlap. `noPois` for a speech with
 * POIs off. `waiting` between speeches and before the round is created;
 * `finished` once every speech is ended or skipped, or the round is closed.
 */
export function phase(state: RoundState, now: number): PhaseInfo {
  return notImplemented("phase", state, now);
}

/**
 * Whether `askerId` may request a POI now, or why not. Checked in this order:
 * NOT_RUNNING (no speech), INVALID_COMMAND (unknown speaker), NOT_OPPONENT,
 * PAUSED, POI_NOT_ALLOWED, QUESTION_ACTIVE, PROTECTED_TIME, SAFE_TIME.
 */
export function canRequest(state: RoundState, now: number, askerId: string): Check {
  return notImplemented("canRequest", state, now, askerId);
}

/**
 * Whether the speaker may answer now, or why not. Without arguments, the
 * general check: NOT_RUNNING, PAUSED, QUESTION_ACTIVE. With `askerId`, also
 * NO_SUCH_POPUP; with `answer` "later" on a popup that is already later,
 * INVALID_COMMAND.
 */
export function canAnswer(state: RoundState, now: number, askerId?: string, answer?: Answer): Check {
  return notImplemented("canAnswer", state, now, askerId, answer);
}

/** The current speech's popups, oldest request first. */
export function listPopups(state: RoundState, now: number): PopupView[] {
  return notImplemented("listPopups", state, now);
}

/** The running speech's slot, or the next one while waiting. Null before the round is created or once it is finished. */
export function currentSlot(state: RoundState): SpeechSlot | null {
  return notImplemented("currentSlot", state);
}

/** "m:ss" with Western digits, rounded up to the whole second: 0:01 until the last second is over, 0:00 exactly at the end. */
export function formatClock(ms: number): string {
  return notImplemented("formatClock", ms);
}
