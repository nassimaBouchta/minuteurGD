// The reducer: state is a pure function of the event log.
import type { Replica, RoundEvent, RoundState } from "./types.ts";
import { notImplemented } from "./not-implemented.ts";

/** The empty state before ROUND_CREATED: no config, version 0. */
export function initialState(): RoundState {
  return notImplemented("initialState");
}

/**
 * Applies one event. Reads time only from `event.at`. Sets `version` to
 * `event.version`. Throws for UNDO, which needs the whole log: use `replay`
 * or `receive`.
 */
export function apply(state: RoundState, event: RoundEvent): RoundState {
  return notImplemented("apply", state, event);
}

/**
 * Versions cancelled by the UNDO events in the log. Each UNDO cancels the
 * latest round action not already cancelled (SPEECH_STARTED, SPEECH_ENDED
 * sent by a speaker or the admin, PAUSED, RESUMED and the POI_* actions),
 * plus every automatic event (`by` "auto") with a higher version. Claims,
 * releases, config events, ROUND_CLOSED and UNDO are never cancelled.
 */
export function cancelledVersions(log: readonly RoundEvent[]): ReadonlySet<number> {
  return notImplemented("cancelledVersions", log);
}

/** The state after the whole log: every event that is neither UNDO nor cancelled, applied in order. `version` is the log's length. */
export function replay(log: readonly RoundEvent[]): RoundState {
  return notImplemented("replay", log);
}

/** A device's copy of the round, replayed from `log` (default: empty). */
export function createReplica(log?: readonly RoundEvent[]): Replica {
  return notImplemented("createReplica", log);
}

/**
 * Adds an event from the authority. An event already held (version at or
 * below the log's length) is ignored. A gap (version above length + 1)
 * throws: the device must catch up first. UNDO triggers a full replay.
 */
export function receive(replica: Replica, event: RoundEvent): Replica {
  return notImplemented("receive", replica, event);
}

/** Events after `version`, for a reconnecting device. */
export function eventsSince(log: readonly RoundEvent[], version: number): RoundEvent[] {
  return notImplemented("eventsSince", log, version);
}
