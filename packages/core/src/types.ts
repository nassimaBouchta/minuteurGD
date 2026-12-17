// Types transcribed from SPEC.md ("Config shape", "State", "Derived values",
// "Rejections"). SPEC.md is the source of truth: change it first, then this file.
// All times are milliseconds; all timestamps are in authority time.

export type TeamSide = "prop" | "opp";

export interface Team {
  name: string;
  speakers: { id: string; name: string }[];
}

export interface SpeechSlot {
  id: string;
  /** e.g. "1st Proposition" */
  label: string;
  team: TeamSide;
  speakerId: string;
  /** Individual mode only. */
  durationMs?: number;
  poiAllowed: boolean;
}

export interface DebateConfig {
  teams: { prop: Team; opp: Team };
  /** Fixed WSD order. */
  speeches: SpeechSlot[];
  timeMode: "individual" | "interactive";
  /** Interactive mode only. */
  teamPoolMs?: { prop: number; opp: number };
  openingProtectedMs: number;
  closingProtectedMs: number;
  questionMs: number;
  safeMs: number;
}

export type PoiStatus = "pending" | "later";

export interface SpeechState {
  slotId: string;
  /** Paused when runningSince is null. */
  clock: { runningSince: number | null; usedMs: number };
  pausedByAdmin: boolean;
  /** Blocks new requests only; answering is still allowed. */
  safeUntil: number | null;
  question: { askerId: string; endsAt: number } | null;
  /** askerId -> status, at most one popup per opponent. */
  popups: Record<string, PoiStatus>;
}

export interface RoundState {
  config: DebateConfig;
  /** Number of events applied. */
  version: number;
  /** Index into config.speeches. */
  speechIndex: number;
  /** Null between speeches. */
  speech: SpeechState | null;
  /** Interactive mode. */
  poolUsedMs: { prop: number; opp: number };
  /** Speech ids skipped because the team pool ran out. */
  skipped: string[];
  /** speakerId -> deviceId */
  claims: Record<string, string>;
  finished: boolean;
}

export type Phase =
  | "waiting"
  | "openingProtected"
  | "open"
  | "closingProtected"
  | "question"
  | "ended";

export type RejectionReason =
  | "NOT_OPPONENT"
  | "PROTECTED_TIME"
  | "SAFE_TIME"
  | "QUESTION_ACTIVE"
  | "POI_NOT_ALLOWED"
  | "NOT_SPEAKER"
  | "NO_SUCH_POPUP"
  | "NOT_RUNNING"
  | "NAME_TAKEN";
