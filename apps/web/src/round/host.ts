// The authority on the admin device (SPEC.md "System architecture"): it holds
// the round's log, validates every command with core, fires each automatic
// event when it falls due, and saves the log after every change so a reload
// resumes the round. Core stays pure; the clock, the timer and the storage
// live here and are passed in, so tests drive them by hand.
import { createAuthority, handle, isExpired, nextAutomatic, parseEvent, restoreAuthority, tick } from "@debate-timer/core";
import type { Authority, Command, RejectionReason, RoundEvent, Tokens } from "@debate-timer/core";

/** What the admin device keeps between reloads. It never leaves the device. */
export interface StoredRound {
  log: readonly RoundEvent[];
  /** Claim tokens, kept next to the log and never in it (none until phones join, milestone 5). */
  tokens: Tokens;
}

export interface RoundStore {
  /**
   * What is stored, unchecked, since another version of the app may have
   * written it: openStoredRound reads it with readStoredRound. Undefined or
   * null when nothing is stored.
   */
  load(): Promise<unknown>;
  save(round: StoredRound): Promise<void>;
  clear(): Promise<void>;
}

export interface HostEnvironment {
  /** Authority time: the admin device's own clock. */
  now(): number;
  /** Runs `fn` after `delayMs`; returns a function that cancels it. */
  setTimer(delayMs: number, fn: () => void): () => void;
  store: RoundStore;
}

export interface HostSnapshot {
  authority: Authority;
  /** False once a save has failed and until the next one succeeds: the round runs on, but a reload would lose it. */
  saved: boolean;
}

export interface RoundHost {
  getSnapshot(): HostSnapshot;
  /** Calls `listener` after every change to the snapshot. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Handles a command from the admin, also on a debater's behalf. Null when accepted, else the reason. */
  send(command: Command): RejectionReason | null;
  /** Emits the automatic events due by now, for example when the tab comes back into view. */
  catchUp(): void;
  /** Resolves once every change so far has been saved, or has failed to save. */
  flushed(): Promise<void>;
  /** Stops the timer. The host must not be used afterwards. */
  dispose(): void;
}

/** setTimeout's longest delay. A later due time is reached in several steps. */
const MAX_DELAY_MS = 2_147_483_647;

/**
 * Starts hosting `authority` (a new, empty one by default) and emits at once
 * any automatic event already due, stamped with its own due time.
 */
export function createRoundHost(env: HostEnvironment, authority: Authority = createAuthority()): RoundHost {
  let snapshot: HostSnapshot = { authority, saved: true };
  const listeners = new Set<() => void>();
  let cancelTimer: (() => void) | null = null;
  let writes: Promise<void> = Promise.resolve();
  let disposed = false;

  const notify = () => listeners.forEach((listener) => listener());

  const setSaved = (saved: boolean) => {
    if (disposed || snapshot.saved === saved) return;
    snapshot = { ...snapshot, saved };
    notify();
  };

  /** Queues a write of the current log, in order. A closed round is deleted (SPEC.md "Speech lifecycle"). */
  const persist = (next: Authority) => {
    const save = () => env.store.save({ log: next.log, tokens: next.tokens });
    const write = next.state.closed
      ? async () => {
          // Saved closed first: if the delete fails, the next open finds a
          // closed round and deletes it then, instead of resuming it.
          await save().catch(() => undefined);
          await env.store.clear();
        }
      : save;
    writes = writes.then(write).then(
      () => setSaved(true),
      () => setSaved(false),
    );
  };

  const schedule = () => {
    cancelTimer?.();
    cancelTimer = null;
    if (disposed) return;
    const due = nextAutomatic(snapshot.authority.state);
    if (due === null) return;
    const delay = Math.min(MAX_DELAY_MS, Math.max(0, due.at - env.now()));
    cancelTimer = env.setTimer(delay, catchUp);
  };

  const update = (next: Authority, events: readonly RoundEvent[]) => {
    if (events.length > 0) {
      snapshot = { ...snapshot, authority: next };
      persist(next);
    }
    schedule();
    if (events.length > 0) notify();
  };

  function catchUp() {
    if (disposed) return;
    const result = tick(snapshot.authority, env.now());
    update(result.authority, result.events);
  }

  catchUp();

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(command) {
      if (disposed) throw new Error("the round host was disposed");
      const result = handle(snapshot.authority, { from: { role: "admin" }, command }, env.now());
      update(result.authority, result.events);
      return result.rejection;
    },
    catchUp,
    flushed: () => writes,
    dispose() {
      disposed = true;
      cancelTimer?.();
      cancelTimer = null;
      listeners.clear();
    },
  };
}

/**
 * Resumes the round stored on this device, if there is one. A round whose
 * last event is more than 24 h old, or that was closed, is deleted instead
 * (SPEC.md "Components", Admin app), and so is one this version cannot read
 * or run (no round created): it would otherwise stay, unusable. Automatic events
 * that fell due while the page was closed are emitted with their computed
 * due time as `at`.
 */
export async function openStoredRound(env: HostEnvironment): Promise<RoundHost | null> {
  const raw = await env.store.load();
  if (raw === undefined || raw === null) return null;
  const stored = readStoredRound(raw);
  const authority = stored === null ? null : restore(stored);
  if (stored === null || authority === null || authority.state.config === null || isExpired(stored.log, env.now()) || authority.state.closed) {
    await env.store.clear();
    return null;
  }
  return createRoundHost(env, authority);
}

function restore(stored: StoredRound): Authority | null {
  try {
    return restoreAuthority(stored.log, stored.tokens);
  } catch {
    return null;
  }
}

/** A stored round read back from storage, or null when it is not one (missing, or written by an incompatible version). */
export function readStoredRound(value: unknown): StoredRound | null {
  if (value === null || typeof value !== "object") return null;
  const { log, tokens } = value as { log?: unknown; tokens?: unknown };
  if (!Array.isArray(log) || log.length === 0 || tokens === null || typeof tokens !== "object") return null;
  const events = log.map(parseEvent);
  if (events.some((event) => event === null)) return null;
  const tokenEntries = Object.entries(tokens);
  if (tokenEntries.some(([, token]) => typeof token !== "string")) return null;
  return { log: events as RoundEvent[], tokens: Object.fromEntries(tokenEntries) as Tokens };
}
