// Message validation with Zod: the same schemas on both ends of the relay.
import { z } from "zod";
import type { Command, CommandRequest, DebateConfig, RoundEvent, Sender } from "./types.ts";

const id = z.string().min(1);
const ms = z.number().int().nonnegative();
const team = z.enum(["prop", "opp"]);

const TeamSchema = z.object({
  name: z.string(),
  speakers: z.array(z.object({ id, name: z.string() })),
});

export const DebateConfigSchema = z.object({
  language: z.enum(["fr", "en", "ar"]),
  teams: z.object({ prop: TeamSchema, opp: TeamSchema }),
  speeches: z.array(
    z.object({
      id,
      label: z.string(),
      team,
      speakerId: id,
      durationMs: ms.optional(),
      poiAllowed: z.boolean(),
    }),
  ),
  timeMode: z.enum(["individual", "interactive"]),
  teamPoolMs: z.object({ prop: ms, opp: ms }).optional(),
  openingProtectedMs: ms,
  closingProtectedMs: ms,
  questionMs: ms,
  safeMs: ms,
  // A config written before the switch existed reads as off.
  recording: z.boolean().default(false),
});

export const SenderSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("admin") }),
  // A missing or empty token is well-formed: the authority rejects it with BAD_TOKEN.
  z.object({ role: z.literal("debater"), speakerId: id, token: z.string().default("") }),
]);

export const CommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CREATE_ROUND"), config: DebateConfigSchema }),
  z.object({ type: z.literal("UPDATE_CONFIG"), config: DebateConfigSchema }),
  z.object({ type: z.literal("CLAIM_NAME"), deviceId: id }),
  z.object({ type: z.literal("RELEASE_CLAIM"), speakerId: id }),
  z.object({ type: z.literal("START_SPEECH"), slotId: id }),
  z.object({ type: z.literal("END_SPEECH"), slotId: id }),
  z.object({ type: z.literal("PAUSE") }),
  z.object({ type: z.literal("RESUME") }),
  z.object({ type: z.literal("REQUEST_POI"), askerId: id }),
  z.object({ type: z.literal("WITHDRAW_POI"), askerId: id }),
  z.object({ type: z.literal("ACCEPT_POI"), askerId: id }),
  z.object({ type: z.literal("LATER_POI"), askerId: id }),
  z.object({ type: z.literal("DECLINE_POI"), askerId: id }),
  z.object({ type: z.literal("UNDO") }),
  z.object({ type: z.literal("CLOSE_ROUND") }),
]);

export const CommandRequestSchema = z.object({ from: SenderSchema, command: CommandSchema });

const meta = { version: z.number().int().positive(), at: z.number(), by: id };

export const RoundEventSchema = z.discriminatedUnion("type", [
  z.object({ ...meta, type: z.literal("ROUND_CREATED"), config: DebateConfigSchema }),
  z.object({ ...meta, type: z.literal("CONFIG_UPDATED"), config: DebateConfigSchema }),
  z.object({ ...meta, type: z.literal("NAME_CLAIMED"), speakerId: id, deviceId: id }),
  z.object({ ...meta, type: z.literal("CLAIM_RELEASED"), speakerId: id }),
  z.object({ ...meta, type: z.literal("SPEECH_STARTED"), slotId: id }),
  z.object({ ...meta, type: z.literal("SPEECH_ENDED"), slotId: id }),
  z.object({ ...meta, type: z.literal("PAUSED") }),
  z.object({ ...meta, type: z.literal("RESUMED") }),
  z.object({ ...meta, type: z.literal("POI_REQUESTED"), askerId: id }),
  z.object({ ...meta, type: z.literal("POI_WITHDRAWN"), askerId: id }),
  z.object({ ...meta, type: z.literal("POI_DECLINED"), askerId: id }),
  z.object({ ...meta, type: z.literal("POI_LATER"), askerId: id }),
  z.object({ ...meta, type: z.literal("POI_ACCEPTED"), askerId: id }),
  z.object({ ...meta, type: z.literal("QUESTION_ENDED") }),
  z.object({ ...meta, type: z.literal("POPUPS_CLEARED") }),
  z.object({ ...meta, type: z.literal("UNDO") }),
  z.object({ ...meta, type: z.literal("ROUND_CLOSED") }),
]);

// The schemas and the hand-written types must describe the same messages.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type SchemasMatchTypes = [
  Assert<Same<z.infer<typeof DebateConfigSchema>, DebateConfig>>,
  Assert<Same<z.infer<typeof SenderSchema>, Sender>>,
  Assert<Same<z.infer<typeof CommandSchema>, Command>>,
  Assert<Same<z.infer<typeof CommandRequestSchema>, CommandRequest>>,
  Assert<Same<z.infer<typeof RoundEventSchema>, RoundEvent>>,
];

/** Parses an incoming command message. Null when malformed: the authority rejects it with INVALID_COMMAND. */
export function parseCommandRequest(raw: unknown): CommandRequest | null {
  const result = CommandRequestSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/** Parses an incoming event message. Null when malformed. */
export function parseEvent(raw: unknown): RoundEvent | null {
  const result = RoundEventSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/** True when the value is a well-formed command request. */
export function isCommandRequest(raw: unknown): raw is CommandRequest {
  return CommandRequestSchema.safeParse(raw).success;
}
