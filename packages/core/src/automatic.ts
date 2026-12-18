// Automatic events: when they fall due, computed from the state alone.
import type { DueEvent, EventBody, RoundState } from "./types.ts";

/**
 * The next automatic event and its due time, or null (no speech running, or
 * paused). QUESTION_ENDED when question time runs out; POPUPS_CLEARED when
 * closing protected time starts while popups exist; SPEECH_ENDED at 0:00.
 * The due time depends only on the state, not on `now`.
 */
export function nextAutomatic(state: RoundState): DueEvent | null {
  const speech = state.speech;
  if (state.config === null || state.closed || state.finished || speech === null || speech.pausedByAdmin) return null;

  if (speech.question !== null) {
    if (speech.question.since === null) return null;
    return { type: "QUESTION_ENDED", at: speech.question.since + speech.question.remainingMs };
  }

  const since = speech.clock.runningSince;
  if (since === null) return null;
  const { limitMs, usedBeforeMs, closingProtectedMs } = speech.settings;
  const leftAtSince = limitMs - usedBeforeMs - speech.clock.usedMs;
  const endAt = since + Math.max(0, leftAtSince);
  const closingAt = since + Math.max(0, leftAtSince - closingProtectedMs);
  if (Object.keys(speech.popups).length > 0 && closingAt < endAt) return { type: "POPUPS_CLEARED", at: closingAt };
  return { type: "SPEECH_ENDED", at: endAt };
}

/** The event body for a due automatic event. */
export function automaticBody(state: RoundState, due: DueEvent): EventBody {
  if (due.type === "SPEECH_ENDED") return { type: "SPEECH_ENDED", slotId: state.speech?.slotId ?? "" };
  return { type: due.type };
}
