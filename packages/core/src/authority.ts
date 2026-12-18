// The authority's rules: validates commands, appends events, and emits the
// automatic events at their computed time. Pure: the admin app owns the
// timer and storage, and passes `now` in.
import { ADMIN, AUTO, validateConfig } from "./config.ts";
import { automaticBody, nextAutomatic } from "./automatic.ts";
import { canAnswer, canRequest, canStart } from "./derive.ts";
import { apply, canUndo, initialState, replay } from "./reducer.ts";
import { parseCommandRequest } from "./schemas.ts";
import { SIDES, slotOf, teamOf } from "./timing.ts";
import type {
  Actor,
  Answer,
  Authority,
  CommandRequest,
  CommandType,
  DebateConfig,
  EventBody,
  HandleResult,
  RejectionReason,
  RoundEvent,
  RoundState,
  TickResult,
  Tokens,
} from "./types.ts";

export { nextAutomatic } from "./automatic.ts";

/** An authority with an empty log and no tokens. The first accepted command must be CREATE_ROUND. */
export function createAuthority(): Authority {
  return { log: [], state: initialState(), tokens: {} };
}

/** Rebuilds the authority from a stored log and its claim tokens, after the admin tab reloads. */
export function restoreAuthority(log: readonly RoundEvent[], tokens: Tokens): Authority {
  return { log: [...log], state: replay(log), tokens: { ...tokens } };
}

function append(authority: Authority, body: EventBody, at: number, by: Actor): { authority: Authority; event: RoundEvent } {
  const event = { ...body, version: authority.log.length + 1, at, by } as RoundEvent;
  const log = [...authority.log, event];
  const state = event.type === "UNDO" ? replay(log) : apply(authority.state, event);
  return { authority: { ...authority, log, state }, event };
}

/**
 * Appends every automatic event due at or before `now`, each stamped with its
 * own due time as `at` and `by` "auto". The admin app calls it from its timer.
 */
export function tick(authority: Authority, now: number): TickResult {
  let current = authority;
  const events: RoundEvent[] = [];
  // A speech has at most three automatic events in a row (question end, popups cleared, 0:00).
  for (let i = 0; i < 8; i++) {
    const due = nextAutomatic(current.state);
    if (due === null || due.at > now) break;
    const appended = append(current, automaticBody(current.state, due), due.at, AUTO);
    current = appended.authority;
    events.push(appended.event);
  }
  return { authority: current, events };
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
  const before = tick(authority, now);
  const decision = decide(before.authority, request, now);
  if (!decision.ok) return { authority: before.authority, events: before.events, rejection: decision.reason };

  const appended = append(before.authority, decision.body, now, decision.by);
  const withTokens: Authority = { ...appended.authority, tokens: nextTokens(appended.authority.tokens, appended.event, request) };
  const after = tick(withTokens, now);
  return { authority: after.authority, events: [...before.events, appended.event, ...after.events], rejection: null };
}

function nextTokens(tokens: Tokens, event: RoundEvent, request: CommandRequest): Tokens {
  switch (event.type) {
    case "NAME_CLAIMED":
      return request.from.role === "debater" ? { ...tokens, [event.speakerId]: request.from.token } : tokens;
    case "CLAIM_RELEASED": {
      const copy = { ...tokens };
      delete copy[event.speakerId];
      return copy;
    }
    case "ROUND_CLOSED":
      return {};
    default:
      return tokens;
  }
}

type Decision = { ok: true; body: EventBody; by: Actor } | { ok: false; reason: RejectionReason };

const ADMIN_ONLY: ReadonlySet<CommandType> = new Set<CommandType>([
  "CREATE_ROUND",
  "UPDATE_CONFIG",
  "RELEASE_CLAIM",
  "PAUSE",
  "RESUME",
  "UNDO",
  "CLOSE_ROUND",
]);

const ANSWERS = { ACCEPT_POI: "accept", LATER_POI: "later", DECLINE_POI: "decline" } as const satisfies Partial<
  Record<CommandType, Answer>
>;
const ANSWER_EVENTS = { accept: "POI_ACCEPTED", later: "POI_LATER", decline: "POI_DECLINED" } as const;

function reject(reason: RejectionReason): Decision {
  return { ok: false, reason };
}

/** Validates a command against an authority whose automatic events are up to date with `now`. */
function decide(authority: Authority, raw: CommandRequest, now: number): Decision {
  const request = parseCommandRequest(raw);
  if (request === null) return reject("INVALID_COMMAND");
  const { from, command } = request;
  const state = authority.state;
  const isAdmin = from.role === "admin";

  if (state.closed) return reject("ROUND_FINISHED");
  if (!isAdmin && ADMIN_ONLY.has(command.type)) return reject("NOT_ADMIN");
  if (!isAdmin) {
    if (from.token === "") return reject("BAD_TOKEN");
    if (command.type !== "CLAIM_NAME") {
      const token = authority.tokens[from.speakerId];
      if (token === undefined || token !== from.token || state.claims[from.speakerId] === undefined) {
        return reject("BAD_TOKEN");
      }
    }
  }
  const by: Actor = isAdmin ? ADMIN : from.speakerId;
  const accept = (body: EventBody): Decision => ({ ok: true, body, by });
  if (state.finished && command.type !== "UNDO" && command.type !== "CLOSE_ROUND") return reject("ROUND_FINISHED");

  if (command.type === "CREATE_ROUND") {
    if (state.config !== null || validateConfig(command.config).length > 0) return reject("INVALID_COMMAND");
    return accept({ type: "ROUND_CREATED", config: command.config });
  }
  const config = state.config;
  if (config === null) return reject("INVALID_COMMAND");

  const speech = state.speech;
  const slot = slotOf(state);

  switch (command.type) {
    case "UPDATE_CONFIG":
      if (
        validateConfig(command.config).length > 0 ||
        !compatible(state, config, command.config) ||
        !poolChangesAllowed(state, config, command.config) ||
        (anySpeechStarted(state) && command.config.timeMode !== config.timeMode)
      ) {
        return reject("INVALID_COMMAND");
      }
      return accept({ type: "CONFIG_UPDATED", config: command.config });

    case "CLAIM_NAME": {
      if (from.role !== "debater") return reject("INVALID_COMMAND");
      if (teamOf(config, from.speakerId) === null) return reject("INVALID_COMMAND");
      const holder = state.claims[from.speakerId];
      if (holder !== undefined) return reject(holder === command.deviceId ? "INVALID_COMMAND" : "NAME_TAKEN");
      if (Object.values(state.claims).includes(command.deviceId)) return reject("INVALID_COMMAND");
      return accept({ type: "NAME_CLAIMED", speakerId: from.speakerId, deviceId: command.deviceId });
    }

    case "RELEASE_CLAIM":
      if (state.claims[command.speakerId] === undefined) return reject("INVALID_COMMAND");
      return accept({ type: "CLAIM_RELEASED", speakerId: command.speakerId });

    case "START_SPEECH": {
      if (speech !== null || slot === null || slot.id !== command.slotId) return reject("INVALID_COMMAND");
      if (!isAdmin && from.speakerId !== slot.speakerId) return reject("NOT_SPEAKER");
      const check = canStart(state, now);
      if (!check.ok) return reject(check.reason);
      return accept({ type: "SPEECH_STARTED", slotId: slot.id });
    }

    case "END_SPEECH":
      if (speech === null || slot === null) return reject("NOT_RUNNING");
      if (speech.slotId !== command.slotId) return reject("INVALID_COMMAND");
      if (!isAdmin && from.speakerId !== slot.speakerId) return reject("NOT_SPEAKER");
      if (!isAdmin && speech.pausedByAdmin) return reject("PAUSED");
      // Question time always runs its full length; only the admin's end overrides it.
      if (!isAdmin && speech.question !== null) return reject("QUESTION_ACTIVE");
      return accept({ type: "SPEECH_ENDED", slotId: speech.slotId });

    case "PAUSE":
      if (speech === null) return reject("NOT_RUNNING");
      if (speech.pausedByAdmin) return reject("INVALID_COMMAND");
      return accept({ type: "PAUSED" });

    case "RESUME":
      if (speech === null) return reject("NOT_RUNNING");
      if (!speech.pausedByAdmin) return reject("INVALID_COMMAND");
      return accept({ type: "RESUMED" });

    case "REQUEST_POI": {
      if (!isAdmin && command.askerId !== from.speakerId) return reject("INVALID_COMMAND");
      const check = canRequest(state, now, command.askerId);
      if (!check.ok) return reject(check.reason);
      return accept({ type: "POI_REQUESTED", askerId: command.askerId });
    }

    case "WITHDRAW_POI": {
      if (!isAdmin && command.askerId !== from.speakerId) return reject("INVALID_COMMAND");
      if (speech === null || slot === null) return reject("NOT_RUNNING");
      const team = teamOf(config, command.askerId);
      if (team === null) return reject("INVALID_COMMAND");
      if (team === slot.team) return reject("NOT_OPPONENT");
      if (speech.popups[command.askerId] === undefined) return reject("NO_SUCH_POPUP");
      return accept({ type: "POI_WITHDRAWN", askerId: command.askerId });
    }

    case "ACCEPT_POI":
    case "LATER_POI":
    case "DECLINE_POI": {
      if (speech === null || slot === null) return reject("NOT_RUNNING");
      if (!isAdmin && from.speakerId !== slot.speakerId) return reject("NOT_SPEAKER");
      const answer = ANSWERS[command.type];
      const check = canAnswer(state, now, command.askerId, answer);
      if (!check.ok) return reject(check.reason);
      return accept({ type: ANSWER_EVENTS[answer], askerId: command.askerId });
    }

    case "UNDO":
      return canUndo(authority.log) ? accept({ type: "UNDO" }) : reject("NOTHING_TO_UNDO");

    case "CLOSE_ROUND":
      return accept({ type: "ROUND_CLOSED" });
  }
}

/**
 * A config change keeps the round's structure: the same speech ids in the
 * same order, each for the same team; the same speaker ids on each team, in
 * the same order; and the same speaker for the running speech and every
 * speech before it (between speeches, every speech before the next one).
 */
function compatible(state: RoundState, current: DebateConfig, next: DebateConfig): boolean {
  if (next.speeches.length !== current.speeches.length) return false;
  const started = state.speech === null ? state.speechIndex : state.speechIndex + 1;
  const sameSlots = current.speeches.every((slot, i) => {
    const other = next.speeches[i];
    if (other === undefined || other.id !== slot.id || other.team !== slot.team) return false;
    return i >= started || other.speakerId === slot.speakerId;
  });
  const sameSpeakers = (["prop", "opp"] as const).every((side) => {
    const a = current.teams[side].speakers.map((s) => s.id);
    const b = next.teams[side].speakers.map((s) => s.id);
    return a.length === b.length && a.every((id, i) => id === b[i]);
  });
  return sameSlots && sameSpeakers;
}

/** Whether a speech is running or the round has moved past the first speech. The time mode is locked from then on. */
function anySpeechStarted(state: RoundState): boolean {
  return state.speech !== null || state.speechIndex > 0;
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
  const from = state.speech === null ? state.speechIndex : state.speechIndex + 1;
  const speaking = state.speech === null ? null : (slotOf(state)?.team ?? null);
  return SIDES.every((team) => {
    if (current.timeMode === next.timeMode && current.teamPoolMs?.[team] === pools[team]) return true;
    if (team === speaking) return false;
    const toGive = next.speeches.some((slot, i) => i >= from && slot.team === team && !state.skipped.includes(slot.id));
    return !toGive || pools[team] > state.poolUsedMs[team];
  });
}
