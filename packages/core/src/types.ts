// Domain types for the WSD debate timer. SPEC.md is the source of truth:
// change it first, then this file. All durations are milliseconds and all
// timestamps are authority time (milliseconds, as from the admin device's clock).

// ─── Config ──────────────────────────────────────────────────────────────────

export type TeamSide = "prop" | "opp";
export type Language = "fr" | "en" | "ar";
export type TimeMode = "individual" | "interactive";

export interface Speaker {
  id: string;
  /** Shown exactly as the admin typed it. */
  name: string;
}

export interface Team {
  name: string;
  /** Exactly 3 speakers: 1st, 2nd and 3rd. */
  speakers: Speaker[];
}

export interface SpeechSlot {
  id: string;
  /** e.g. "1st Proposition". The UI shows a translated label. */
  label: string;
  team: TeamSide;
  speakerId: string;
  /** Individual mode only. */
  durationMs?: number;
  poiAllowed: boolean;
}

export interface DebateConfig {
  /** One language for the whole round. */
  language: Language;
  teams: { prop: Team; opp: Team };
  /** Fixed WSD order: 1st Prop, 1st Opp, 2nd Prop, 2nd Opp, 3rd Prop, 3rd Opp, Opp reply, Prop reply. */
  speeches: SpeechSlot[];
  timeMode: TimeMode;
  /** Interactive mode only. */
  teamPoolMs?: { prop: number; opp: number };
  openingProtectedMs: number;
  closingProtectedMs: number;
  questionMs: number;
  safeMs: number;
  /**
   * Record and transcribe (SPEC.md "Transcripts"), off by default. A config
   * without it reads as off: the message schema fills in false.
   */
  recording: boolean;
}

// ─── State ───────────────────────────────────────────────────────────────────

export type PoiStatus = "pending" | "later";

export interface Popup {
  status: PoiStatus;
  /** `at` of the request that created it; the speaker's list is oldest first. */
  requestedAt: number;
}

/** A countdown that freezes while the speech is paused. */
export interface Countdown {
  /** Time left at `since` (or now, while frozen). */
  remainingMs: number;
  /** When it last started counting; null while frozen. */
  since: number | null;
}

/** The settings a running speech keeps, whatever CONFIG_UPDATED changes later. */
export interface SpeechSettings {
  poiAllowed: boolean;
  /** Speech length, or the team pool's size in interactive mode. */
  limitMs: number;
  /** Pool already used when the speech started (interactive mode), else 0. */
  usedBeforeMs: number;
  openingProtectedMs: number;
  closingProtectedMs: number;
  questionMs: number;
  safeMs: number;
}

export interface SpeechState {
  slotId: string;
  /** Copied from the config when the speech starts. */
  settings: SpeechSettings;
  /** The speaking clock. Stopped when runningSince is null (question time or admin pause). */
  clock: { runningSince: number | null; usedMs: number };
  pausedByAdmin: boolean;
  /** Blocks new requests only. */
  safe: Countdown | null;
  question: (Countdown & { askerId: string }) | null;
  /** askerId -> popup, at most one per opponent. */
  popups: Record<string, Popup>;
}

export interface RoundState {
  /** Null until ROUND_CREATED. */
  config: DebateConfig | null;
  /** Events in the log, UNDO and cancelled events included. Only goes up. */
  version: number;
  /** Index into config.speeches of the running speech, or of the next one while waiting. */
  speechIndex: number;
  /** Null between speeches. */
  speech: SpeechState | null;
  /** Pool used by each team's ended speeches (interactive mode). */
  poolUsedMs: { prop: number; opp: number };
  /** Speech ids skipped because their team's pool ran out. */
  skipped: string[];
  /** speakerId -> public device id. Never the claim token. */
  claims: Record<string, string>;
  /** Every speech ended or skipped. Undo can still reopen the round, for example after a tapped Done or admin end on the last speech. */
  finished: boolean;
  /** ROUND_CLOSED: every copy of the log is being deleted. */
  closed: boolean;
}

// ─── Derived values ──────────────────────────────────────────────────────────

export type Phase =
  | "waiting"
  | "openingProtected"
  | "open"
  | "closingProtected"
  | "question"
  | "noPois"
  | "finished";

export interface PhaseInfo {
  phase: Phase;
  /** Safe time is running. Only ever true in open time. */
  safe: boolean;
  /** The admin has paused the speech; `phase` is the frozen inner state. */
  paused: boolean;
}

export type RejectionReason =
  | "NOT_OPPONENT"
  | "PROTECTED_TIME"
  | "SAFE_TIME"
  | "QUESTION_ACTIVE"
  | "POI_NOT_ALLOWED"
  | "NOT_SPEAKER"
  | "NO_SUCH_POPUP"
  | "NOT_RUNNING"
  | "PAUSED"
  | "NAME_TAKEN"
  | "NOT_ADMIN"
  | "BAD_TOKEN"
  | "INVALID_COMMAND"
  | "NOTHING_TO_UNDO"
  | "POOL_EMPTY"
  | "ROUND_FINISHED"
  | "AUTHORITY_OFFLINE";

/** Result of a rule check: allowed, or the reason it is not. */
export type Check = { ok: true } | { ok: false; reason: RejectionReason };

export type Answer = "accept" | "later" | "decline";

export interface PopupView {
  askerId: string;
  status: PoiStatus;
  requestedAt: number;
}

// ─── Events ──────────────────────────────────────────────────────────────────

/** Who caused an event: the speaker id of the debater who acted, "admin" (also when acting on someone's behalf), or "auto". */
export type Actor = string;

export type EventBody =
  | { type: "ROUND_CREATED"; config: DebateConfig }
  | { type: "CONFIG_UPDATED"; config: DebateConfig }
  | { type: "NAME_CLAIMED"; speakerId: string; deviceId: string }
  | { type: "CLAIM_RELEASED"; speakerId: string }
  | { type: "SPEECH_STARTED"; slotId: string }
  | { type: "SPEECH_ENDED"; slotId: string }
  | { type: "PAUSED" }
  | { type: "RESUMED" }
  | { type: "POI_REQUESTED"; askerId: string }
  | { type: "POI_WITHDRAWN"; askerId: string }
  | { type: "POI_DECLINED"; askerId: string }
  | { type: "POI_LATER"; askerId: string }
  | { type: "POI_ACCEPTED"; askerId: string }
  | { type: "QUESTION_ENDED" }
  | { type: "POPUPS_CLEARED" }
  | { type: "UNDO" }
  | { type: "ROUND_CLOSED" };

export interface EventMeta {
  /** Position in the log, starting at 1. */
  version: number;
  /** Authority time. For automatic events, the computed due time, even when emitted late. */
  at: number;
  by: Actor;
}

export type RoundEvent = EventMeta & EventBody;
export type EventType = RoundEvent["type"];
export type AutomaticEventType = "QUESTION_ENDED" | "POPUPS_CLEARED" | "SPEECH_ENDED";

/** The next automatic event the authority must emit, and when. */
export interface DueEvent {
  type: AutomaticEventType;
  at: number;
}

// ─── Commands ────────────────────────────────────────────────────────────────

/**
 * Who sent a command. A debater identifies as a speaker id plus the secret
 * claim token their phone created when claiming that name.
 */
export type Sender =
  | { role: "admin" }
  | { role: "debater"; speakerId: string; token: string };

export type Command =
  | { type: "CREATE_ROUND"; config: DebateConfig }
  | { type: "UPDATE_CONFIG"; config: DebateConfig }
  /** The sender's speakerId is the name being claimed; its token becomes the claim token. */
  | { type: "CLAIM_NAME"; deviceId: string }
  | { type: "RELEASE_CLAIM"; speakerId: string }
  | { type: "START_SPEECH"; slotId: string }
  | { type: "END_SPEECH"; slotId: string }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  /** A debater may only send their own speaker id; the admin may send anyone's. */
  | { type: "REQUEST_POI"; askerId: string }
  | { type: "WITHDRAW_POI"; askerId: string }
  /** askerId names the popup being answered. */
  | { type: "ACCEPT_POI"; askerId: string }
  | { type: "LATER_POI"; askerId: string }
  | { type: "DECLINE_POI"; askerId: string }
  | { type: "UNDO" }
  | { type: "CLOSE_ROUND" };

export type CommandType = Command["type"];

export interface CommandRequest {
  from: Sender;
  command: Command;
}

// ─── Log holders ─────────────────────────────────────────────────────────────

/** speakerId -> secret claim token. Kept by the authority, never put in an event. */
export type Tokens = Readonly<Record<string, string>>;

/** A device's copy of the round: the log and the state replayed from it. */
export interface Replica {
  log: readonly RoundEvent[];
  state: RoundState;
}

/** The admin device's copy, plus the claim tokens it checks commands against. */
export interface Authority extends Replica {
  tokens: Tokens;
}

export interface HandleResult {
  authority: Authority;
  /** Events appended by this call, in order: automatic events that were due, then the command's event (if accepted), then automatic events due right after it. */
  events: RoundEvent[];
  /** Null when the command was accepted. */
  rejection: RejectionReason | null;
}

export interface TickResult {
  authority: Authority;
  /** Automatic events appended by this call. */
  events: RoundEvent[];
}
