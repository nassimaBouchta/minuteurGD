// Shared setup for the core tests. Fixed timestamps only: SETUP_AT is when the
// round is created and the names claimed, T0 is when the first speech starts in
// most tests, and every other time is written as an offset from one of them.
import { expect } from "vitest";
import {
  createAuthority,
  createWsdConfig,
  DEFAULT_SAFE_MS,
  handle,
  settle,
  SLOT_IDS,
  tick,
  usedMs,
} from "../src/index.ts";
import type {
  Answer,
  Authority,
  Command,
  DebateConfig,
  HandleResult,
  RejectionReason,
  RoundEvent,
  RoundState,
  Sender,
  SpeechState,
  TickResult,
  WsdConfigInput,
} from "../src/index.ts";

// ─── Timings (SPEC.md "Acceptance tests") ────────────────────────────────────

/** Safe time S. Always DEFAULT_SAFE_MS, never a bare number. */
export const S = DEFAULT_SAFE_MS;
export const OPENING_MS = 60_000;
export const CLOSING_MS = 30_000;
export const QUESTION_MS = 15_000;
export const SPEECH_MS = 8 * 60_000;
export const REPLY_MS = 4 * 60_000;
/** Team pool in interactive mode: 3 × 8:00 + 4:00. */
export const POOL_MS = 28 * 60_000;

/** When the round is created and every name claimed. */
export const SETUP_AT = 1_000_000;
/** When the first speech starts, in most tests. */
export const T0 = 2_000_000;

// ─── Identities ──────────────────────────────────────────────────────────────

export type SlotId = (typeof SLOT_IDS)[number];

export const SPEAKER_IDS = ["prop-1", "prop-2", "prop-3", "opp-1", "opp-2", "opp-3"] as const;

/** The claim token each debater's phone uses, unless a test says otherwise. */
export const tokenOf = (speakerId: string): string => `token-${speakerId}`;
/** The public device id each debater's phone uses, unless a test says otherwise. */
export const deviceOf = (speakerId: string): string => `device-${speakerId}`;

// ─── Config ──────────────────────────────────────────────────────────────────

/** A WSD config with the spec's test timings; `input` overrides any of them. */
export function testConfig(input: Partial<WsdConfigInput> = {}): DebateConfig {
  return createWsdConfig({
    prop: { name: "Proposition", speakers: ["Sara", "Nadia", "Omar"] },
    opp: { name: "Opposition", speakers: ["Ali", "Lina", "Karim"] },
    speechMs: SPEECH_MS,
    replyMs: REPLY_MS,
    teamPoolMs: POOL_MS,
    openingProtectedMs: OPENING_MS,
    closingProtectedMs: CLOSING_MS,
    questionMs: QUESTION_MS,
    safeMs: S,
    ...input,
  });
}

// ─── The round under test ────────────────────────────────────────────────────

/**
 * Wraps the authority so each test reads as a sequence of taps. Every call
 * goes through `handle` or `tick` and keeps the returned authority, whether
 * the command was accepted or not.
 */
export class Round {
  authority: Authority;
  readonly config: DebateConfig;
  /** The slot last started through `start` or `adminStart`: whose speaker answers and taps Done. */
  slotId: string = SLOT_IDS[0];
  /** speakerId -> the token its phone sends. */
  readonly tokens: Record<string, string> = {};

  constructor(authority: Authority, config: DebateConfig) {
    this.authority = authority;
    this.config = config;
  }

  get state(): RoundState {
    return this.authority.state;
  }

  get log(): readonly RoundEvent[] {
    return this.authority.log;
  }

  send(from: Sender, command: Command, now: number): HandleResult {
    const result = handle(this.authority, { from, command }, now);
    this.authority = result.authority;
    return result;
  }

  admin(command: Command, now: number): HandleResult {
    return this.send({ role: "admin" }, command, now);
  }

  /** A command from a debater's phone, with its claim token unless `token` is given. */
  debater(speakerId: string, command: Command, now: number, token?: string): HandleResult {
    return this.send({ role: "debater", speakerId, token: token ?? this.tokens[speakerId] ?? tokenOf(speakerId) }, command, now);
  }

  claim(speakerId: string, now: number, deviceId = deviceOf(speakerId), token = tokenOf(speakerId)): HandleResult {
    const result = this.send({ role: "debater", speakerId, token }, { type: "CLAIM_NAME", deviceId }, now);
    if (result.rejection === null) this.tokens[speakerId] = token;
    return result;
  }

  tick(now: number): TickResult {
    const result = tick(this.authority, now);
    this.authority = result.authority;
    return result;
  }

  speakerOf(slotId: string): string {
    const slot = this.config.speeches.find((s) => s.id === slotId);
    if (slot === undefined) throw new Error(`no slot ${slotId}`);
    return slot.speakerId;
  }

  /** The speaker of the slot last started. */
  get speaker(): string {
    return this.speakerOf(this.slotId);
  }

  /** The slot's own speaker taps Start. */
  start(slotId: string, now: number): HandleResult {
    this.slotId = slotId;
    return this.debater(this.speakerOf(slotId), { type: "START_SPEECH", slotId }, now);
  }

  adminStart(slotId: string, now: number): HandleResult {
    this.slotId = slotId;
    return this.admin({ type: "START_SPEECH", slotId }, now);
  }

  /** The speaker taps Done. */
  done(now: number): HandleResult {
    return this.debater(this.speaker, { type: "END_SPEECH", slotId: this.slotId }, now);
  }

  adminEnd(now: number): HandleResult {
    return this.admin({ type: "END_SPEECH", slotId: this.slotId }, now);
  }

  request(askerId: string, now: number): HandleResult {
    return this.debater(askerId, { type: "REQUEST_POI", askerId }, now);
  }

  withdraw(askerId: string, now: number): HandleResult {
    return this.debater(askerId, { type: "WITHDRAW_POI", askerId }, now);
  }

  /** The speaker answers `askerId`'s popup. */
  answer(answer: Answer, askerId: string, now: number): HandleResult {
    return this.debater(this.speaker, answerCommand(answer, askerId), now);
  }

  accept(askerId: string, now: number): HandleResult {
    return this.answer("accept", askerId, now);
  }

  later(askerId: string, now: number): HandleResult {
    return this.answer("later", askerId, now);
  }

  decline(askerId: string, now: number): HandleResult {
    return this.answer("decline", askerId, now);
  }

  pause(now: number): HandleResult {
    return this.admin({ type: "PAUSE" }, now);
  }

  resume(now: number): HandleResult {
    return this.admin({ type: "RESUME" }, now);
  }

  undo(now: number): HandleResult {
    return this.admin({ type: "UNDO" }, now);
  }
}

export function answerCommand(answer: Answer, askerId: string): Command {
  switch (answer) {
    case "accept":
      return { type: "ACCEPT_POI", askerId };
    case "later":
      return { type: "LATER_POI", askerId };
    case "decline":
      return { type: "DECLINE_POI", askerId };
  }
}

/** A round created at SETUP_AT with every name claimed by its own phone. No speech has started. */
export function createRound(input: Partial<WsdConfigInput> = {}): Round {
  const config = testConfig(input);
  const round = new Round(createAuthority(), config);
  ok(round.admin({ type: "CREATE_ROUND", config }, SETUP_AT));
  SPEAKER_IDS.forEach((id, i) => ok(round.claim(id, SETUP_AT + (i + 1) * 1_000)));
  return round;
}

/**
 * Plays the given speeches in order, each started by its speaker at `from`
 * (then 5 s after the previous Done) and ended with Done after `lengthMs`.
 * Returns the time 5 s after the last Done.
 */
export function playSpeeches(round: Round, slotIds: readonly string[], from: number, lengthMs = 10_000): number {
  let t = from;
  for (const slotId of slotIds) {
    ok(round.start(slotId, t));
    ok(round.done(t + lengthMs));
    t += lengthMs + 5_000;
  }
  return t;
}

/** Plays every speech before `slotId` (10 s each), then starts `slotId`. Returns its start time. */
export function startSlot(round: Round, slotId: SlotId, from: number): number {
  const startAt = playSpeeches(round, SLOT_IDS.slice(0, SLOT_IDS.indexOf(slotId)), from);
  ok(round.start(slotId, startAt));
  return startAt;
}

// ─── Assertions ──────────────────────────────────────────────────────────────

/** Asserts the command was accepted and returns its result. */
export function ok<R extends { rejection: RejectionReason | null }>(result: R): R {
  expect(result.rejection, "expected the command to be accepted").toBeNull();
  return result;
}

/** Asserts the command was rejected with `reason`. */
export function rejected(result: HandleResult, reason: RejectionReason): HandleResult {
  expect(result.rejection).toBe(reason);
  return result;
}

/** The last event a handle or tick call appended. */
export function lastEvent(result: { events: readonly RoundEvent[] }): RoundEvent {
  const event = result.events[result.events.length - 1];
  if (event === undefined) throw new Error("no event was appended");
  return event;
}

/** The running speech; fails the test when none is running. */
export function speechOf(state: RoundState): SpeechState {
  if (state.speech === null) throw new Error("no speech is running");
  return state.speech;
}

/** Speaking time used in the current speech at `now`, after the automatic events due by then. */
export function usedAt(state: RoundState, now: number): number {
  return usedMs(speechOf(settle(state, now)), now);
}

/** A deep copy of plain state data, to compare against later. */
export function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
