// The authority's rules: validates commands, appends events, and emits the
// automatic events at their computed time. Pure: the admin app owns the
// timer and storage, and passes `now` in.
import type { Authority, CommandRequest, DueEvent, HandleResult, RoundEvent, RoundState, TickResult, Tokens } from "./types.ts";
import { notImplemented } from "./not-implemented.ts";

/** An authority with an empty log and no tokens. The first accepted command must be CREATE_ROUND. */
export function createAuthority(): Authority {
  return notImplemented("createAuthority");
}

/** Rebuilds the authority from a stored log and its claim tokens, after the admin tab reloads. */
export function restoreAuthority(log: readonly RoundEvent[], tokens: Tokens): Authority {
  return notImplemented("restoreAuthority", log, tokens);
}

/**
 * The next automatic event and its due time, or null (no speech running, or
 * paused). QUESTION_ENDED when question time runs out; POPUPS_CLEARED when
 * closing protected time starts while popups exist; SPEECH_ENDED at 0:00.
 * The due time depends only on the state, not on `now`.
 */
export function nextAutomatic(state: RoundState): DueEvent | null {
  return notImplemented("nextAutomatic", state);
}

/**
 * Appends every automatic event due at or before `now`, each stamped with its
 * own due time as `at` and `by` "auto". The admin app calls it from its timer.
 */
export function tick(authority: Authority, now: number): TickResult {
  return notImplemented("tick", authority, now);
}

/**
 * Handles one command at `now`: first emits the automatic events already
 * due, then validates the command against the rules and either appends its
 * event (`at` = now, next version, `by` = the debater's speaker id or
 * "admin") or rejects it with a reason, then emits automatic events due
 * right away (for example after an UNDO).
 *
 * Identity: a debater's command is rejected with BAD_TOKEN unless the speaker
 * has a claim and the token matches, except CLAIM_NAME, whose token becomes
 * the claim token. Admin-only commands from a debater are rejected with
 * NOT_ADMIN. Admin-only: CREATE_ROUND, UPDATE_CONFIG, RELEASE_CLAIM, PAUSE,
 * RESUME, UNDO, CLOSE_ROUND.
 */
export function handle(authority: Authority, request: CommandRequest, now: number): HandleResult {
  return notImplemented("handle", authority, request, now);
}
