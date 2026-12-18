// The reducer: state is a pure function of the event log.
import { AUTO } from "./config.ts";
import { freeze, poolEmpty, usedMs } from "./timing.ts";
import type {
  Countdown,
  DebateConfig,
  EventType,
  Replica,
  RoundEvent,
  RoundState,
  SpeechSettings,
  SpeechState,
} from "./types.ts";

/** The empty state before ROUND_CREATED: no config, version 0. */
export function initialState(): RoundState {
  return {
    config: null,
    version: 0,
    speechIndex: 0,
    speech: null,
    poolUsedMs: { prop: 0, opp: 0 },
    skipped: [],
    claims: {},
    finished: false,
    closed: false,
  };
}

/**
 * Applies one event. Reads time only from `event.at`. Sets `version` to
 * `event.version`. Throws for UNDO, which needs the whole log: use `replay`
 * or `receive`.
 */
export function apply(state: RoundState, event: RoundEvent): RoundState {
  if (event.type === "UNDO") throw new Error("UNDO needs the whole log: use replay or receive");
  return { ...applyBody(state, event), version: event.version };
}

function applyBody(state: RoundState, e: RoundEvent): RoundState {
  switch (e.type) {
    case "ROUND_CREATED": {
      const created: RoundState = { ...initialState(), config: e.config };
      return advance({ ...created, skipped: markSkipped(created, e.config, 0) }, 0);
    }
    case "ROUND_CLOSED":
      return { ...state, closed: true };
    case "UNDO":
      return state;
  }
  const config = state.config;
  if (config === null) return state;
  switch (e.type) {
    case "CONFIG_UPDATED":
      return updateConfig(state, e.config);
    case "NAME_CLAIMED":
      return { ...state, claims: { ...state.claims, [e.speakerId]: e.deviceId } };
    case "CLAIM_RELEASED":
      return { ...state, claims: without(state.claims, e.speakerId) };
    case "SPEECH_STARTED":
      return startSpeech(state, config, e.slotId, e.at);
    case "SPEECH_ENDED":
      return endSpeech(state, config, e.at);
  }
  const speech = state.speech;
  if (speech === null) return state;
  const next = speechEvent(speech, e);
  return next === speech ? state : { ...state, speech: next };
}

function startSpeech(state: RoundState, config: DebateConfig, slotId: string, at: number): RoundState {
  const index = config.speeches.findIndex((s) => s.id === slotId);
  const slot = config.speeches[index];
  if (slot === undefined) return state;
  const interactive = config.timeMode === "interactive";
  const settings: SpeechSettings = {
    poiAllowed: slot.poiAllowed,
    limitMs: interactive ? (config.teamPoolMs?.[slot.team] ?? 0) : (slot.durationMs ?? 0),
    usedBeforeMs: interactive ? state.poolUsedMs[slot.team] : 0,
    openingProtectedMs: config.openingProtectedMs,
    closingProtectedMs: config.closingProtectedMs,
    questionMs: config.questionMs,
    safeMs: config.safeMs,
  };
  const speech: SpeechState = {
    slotId,
    settings,
    clock: { runningSince: at, usedMs: 0 },
    pausedByAdmin: false,
    safe: null,
    question: null,
    popups: {},
  };
  return { ...state, speechIndex: index, speech };
}

function endSpeech(state: RoundState, config: DebateConfig, at: number): RoundState {
  const speech = state.speech;
  if (speech === null) return state;
  const slot = config.speeches.find((s) => s.id === speech.slotId);
  if (slot === undefined) return state;
  const available = Math.max(0, speech.settings.limitMs - speech.settings.usedBeforeMs);
  const used = Math.min(usedMs(speech, at), available);
  const poolUsedMs = { ...state.poolUsedMs, [slot.team]: state.poolUsedMs[slot.team] + used };
  const from = state.speechIndex + 1;
  // Only a speech that ran to 0:00 on its own clock, leaving its team's pool
  // used up, skips speeches, and only its own team's. One that ends before
  // 0:00 skips nothing, even when an undo has left a pool used up: that
  // team's next speech then waits at 0:00 until the admin raises the pool.
  const emptied = used >= available && poolEmpty(config, poolUsedMs, slot.team);
  const skipped = config.speeches
    .filter((s, i) => state.skipped.includes(s.id) || (emptied && i >= from && s.team === slot.team))
    .map((s) => s.id);
  return advance({ ...state, speech: null, poolUsedMs, skipped }, from);
}

/**
 * A settings change can bring back a skipped speech whose team's pool is no
 * longer empty, but never skips one: only a speech end skips speeches. This
 * holds when an undo replays the change against an earlier state, too.
 */
function updateConfig(state: RoundState, config: DebateConfig): RoundState {
  const updated: RoundState = { ...state, config };
  if (state.finished) return updated;
  const from = state.speech === null ? state.speechIndex : state.speechIndex + 1;
  const skipped = config.speeches
    .filter((slot, i) => state.skipped.includes(slot.id) && (i < from || poolEmpty(config, state.poolUsedMs, slot.team)))
    .map((slot) => slot.id);
  const next: RoundState = { ...updated, skipped };
  return next.speech === null ? advance(next, next.speechIndex) : next;
}

/** Keeps the skips before `from`; from `from` on, a speech is skipped when its team's pool is empty. */
function markSkipped(state: RoundState, config: DebateConfig, from: number): string[] {
  return config.speeches
    .filter((slot, i) => (i < from ? state.skipped.includes(slot.id) : poolEmpty(config, state.poolUsedMs, slot.team)))
    .map((slot) => slot.id);
}

/** Moves to the first speech at or after `from` that is not skipped; finished when there is none. */
function advance(state: RoundState, from: number): RoundState {
  const speeches = state.config?.speeches ?? [];
  let i = from;
  while (i < speeches.length && state.skipped.includes(speeches[i]?.id ?? "")) i++;
  return { ...state, speechIndex: i, finished: i >= speeches.length };
}

function speechEvent(s: SpeechState, e: RoundEvent): SpeechState {
  const at = e.at;
  switch (e.type) {
    case "PAUSED":
      if (s.pausedByAdmin) return s;
      return {
        ...s,
        pausedByAdmin: true,
        clock: s.clock.runningSince === null ? s.clock : { runningSince: null, usedMs: usedMs(s, at) },
        question: s.question === null ? null : { ...s.question, ...freeze(s.question, at) },
        safe: s.safe === null ? null : freeze(s.safe, at),
      };
    case "RESUMED":
      if (!s.pausedByAdmin) return s;
      return {
        ...s,
        pausedByAdmin: false,
        clock: s.question !== null ? s.clock : { runningSince: at, usedMs: s.clock.usedMs },
        question: s.question === null ? null : { ...s.question, since: at },
        safe: s.safe === null ? null : { remainingMs: s.safe.remainingMs, since: at },
      };
    case "POI_REQUESTED":
      // Deleting first moves a replacing request to the end of the list.
      return { ...s, popups: { ...without(s.popups, e.askerId), [e.askerId]: { status: "pending", requestedAt: at } } };
    case "POI_WITHDRAWN":
      return { ...s, popups: without(s.popups, e.askerId) };
    case "POI_DECLINED":
      return { ...s, popups: without(s.popups, e.askerId), safe: startSafe(s, at) };
    case "POI_LATER": {
      const popup = s.popups[e.askerId];
      if (popup === undefined) return s;
      return { ...s, popups: { ...s.popups, [e.askerId]: { ...popup, status: "later" } }, safe: startSafe(s, at) };
    }
    case "POI_ACCEPTED":
      return {
        ...s,
        popups: without(s.popups, e.askerId),
        clock: { runningSince: null, usedMs: usedMs(s, at) },
        question: { askerId: e.askerId, remainingMs: s.settings.questionMs, since: at },
        safe: null,
      };
    case "QUESTION_ENDED":
      if (s.question === null) return s;
      return { ...s, question: null, clock: { runningSince: at, usedMs: s.clock.usedMs }, safe: startSafe(s, at) };
    case "POPUPS_CLEARED":
      return { ...s, popups: {} };
    default:
      return s;
  }
}

function startSafe(s: SpeechState, at: number): Countdown {
  return { remainingMs: s.settings.safeMs, since: at };
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const copy = { ...record };
  delete copy[key];
  return copy;
}

const ROUND_ACTIONS: ReadonlySet<EventType> = new Set<EventType>([
  "SPEECH_STARTED",
  "SPEECH_ENDED",
  "PAUSED",
  "RESUMED",
  "POI_REQUESTED",
  "POI_WITHDRAWN",
  "POI_DECLINED",
  "POI_LATER",
  "POI_ACCEPTED",
]);

/** An action UNDO can cancel: a speech or POI action sent by a debater or the admin, never an automatic event. */
export function isRoundAction(event: RoundEvent): boolean {
  return ROUND_ACTIONS.has(event.type) && event.by !== AUTO;
}

function latestOpenAction(log: readonly RoundEvent[], before: number, cancelled: ReadonlySet<number>): number {
  for (let j = before - 1; j >= 0; j--) {
    const e = log[j];
    if (e !== undefined && isRoundAction(e) && !cancelled.has(e.version)) return j;
  }
  return -1;
}

/**
 * The index of the action an UNDO at index `before` cancels, or -1 when there
 * is none: the latest round action not already cancelled, unless that is the
 * Start of a speech that has since ended. That Start is never cancelled, and
 * since UNDO only ever takes the latest action, nothing before it is either.
 * A tapped end would itself be the latest action, so only an automatic end
 * at 0:00 can leave a speech's Start as the latest action.
 */
function undoTarget(log: readonly RoundEvent[], before: number, cancelled: ReadonlySet<number>): number {
  const target = latestOpenAction(log, before, cancelled);
  if (log[target]?.type !== "SPEECH_STARTED") return target;
  for (let k = target + 1; k < before; k++) {
    const e = log[k];
    if (e !== undefined && e.type === "SPEECH_ENDED" && !cancelled.has(e.version)) return -1;
  }
  return target;
}

/**
 * Versions cancelled by the UNDO events in the log. Each UNDO cancels the
 * latest round action not already cancelled (SPEECH_STARTED, SPEECH_ENDED
 * sent by a speaker or the admin, PAUSED, RESUMED and the POI_* actions),
 * plus every automatic event (`by` "auto") with a higher version. Claims,
 * releases, config events, ROUND_CLOSED and UNDO are never cancelled, and
 * neither is the Start of a speech that has ended: an UNDO whose latest
 * action is such a Start cancels nothing (the authority rejects it).
 */
export function cancelledVersions(log: readonly RoundEvent[]): ReadonlySet<number> {
  const cancelled = new Set<number>();
  log.forEach((event, i) => {
    if (event.type !== "UNDO") return;
    const target = undoTarget(log, i, cancelled);
    const targetEvent = log[target];
    if (targetEvent === undefined) return;
    cancelled.add(targetEvent.version);
    for (let k = target + 1; k < i; k++) {
      const e = log[k];
      if (e !== undefined && e.by === AUTO) cancelled.add(e.version);
    }
  });
  return cancelled;
}

/** Whether an UNDO appended now would have a round action to cancel. False when the latest is the Start of a speech that has ended. */
export function canUndo(log: readonly RoundEvent[]): boolean {
  return undoTarget(log, log.length, cancelledVersions(log)) >= 0;
}

/** The state after the whole log: every event that is neither UNDO nor cancelled, applied in order. `version` is the log's length. */
export function replay(log: readonly RoundEvent[]): RoundState {
  const cancelled = cancelledVersions(log);
  let state = initialState();
  for (const event of log) {
    if (event.type === "UNDO" || cancelled.has(event.version)) continue;
    state = apply(state, event);
  }
  return { ...state, version: log[log.length - 1]?.version ?? 0 };
}

/** A device's copy of the round, replayed from `log` (default: empty). */
export function createReplica(log: readonly RoundEvent[] = []): Replica {
  return { log: [...log], state: replay(log) };
}

/**
 * Adds an event from the authority. An event already held (version at or
 * below the log's length) is ignored. A gap (version above length + 1)
 * throws: the device must catch up first. UNDO triggers a full replay.
 */
export function receive(replica: Replica, event: RoundEvent): Replica {
  const length = replica.log.length;
  if (event.version <= length) return replica;
  if (event.version !== length + 1) {
    throw new Error(`Missing events: the log has ${length}, received version ${event.version}`);
  }
  const log = [...replica.log, event];
  return { log, state: event.type === "UNDO" ? replay(log) : apply(replica.state, event) };
}

/** Events after `version`, for a reconnecting device. */
export function eventsSince(log: readonly RoundEvent[], version: number): RoundEvent[] {
  return log.filter((e) => e.version > version);
}
