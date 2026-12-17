// Message validation with Zod: the same schemas on both ends of the relay.
import type { CommandRequest, RoundEvent } from "./types.ts";
import { notImplemented } from "./not-implemented.ts";

/** Parses an incoming command message. Null when malformed: the authority rejects it with INVALID_COMMAND. */
export function parseCommandRequest(raw: unknown): CommandRequest | null {
  return notImplemented("parseCommandRequest", raw);
}

/** Parses an incoming event message. Null when malformed. */
export function parseEvent(raw: unknown): RoundEvent | null {
  return notImplemented("parseEvent", raw);
}
