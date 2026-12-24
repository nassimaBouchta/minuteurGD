// The lab Worker (SPEC.md "Club access code"): it serves the built app as
// static assets and answers /api/transcribe, which runs Workers AI's Whisper on
// one chunk of a speech. Only requests that carry the club's access code are
// answered, so strangers cannot use up the daily quota. It runs one fixed
// model with fixed settings, checks the language and the chunk's length, and
// never stores or logs audio or text. Requests for anything else under /api/
// get 404; every other path is a static asset and never runs this script.
import { Buffer } from "node:buffer";

export interface Env {
  AI: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Set with `wrangler secret put CLUB_ACCESS_CODE`. At least 16 characters. */
  CLUB_ACCESS_CODE?: string;
}

export const MODEL = "@cf/openai/whisper-large-v3-turbo";
export const MIN_CODE_LENGTH = 16;
/** The longest chunk accepted; the laptop sends at most 20 s plus 1 s of overlap. */
export const MAX_SECONDS = 30;
const LANGUAGES: ReadonlySet<string> = new Set(["fr", "en", "ar"]);
const RATE = 16_000;
const MAX_BYTES = 44 + MAX_SECONDS * RATE * 2 + 1024;

export default {
  fetch: handle,
};

export async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/transcribe") return transcribe(request, env, url);
  if (url.pathname.startsWith("/api/")) return json(404, { error: "NOT_FOUND" });
  return env.ASSETS.fetch(request);
}

async function transcribe(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });
  const secret = env.CLUB_ACCESS_CODE ?? "";
  if (secret.length < MIN_CODE_LENGTH) return json(503, { error: "NOT_CONFIGURED" });
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!(await sameSecret(given, secret))) return json(401, { error: "BAD_CODE" });

  const language = url.searchParams.get("language") ?? "";
  if (!LANGUAGES.has(language)) return json(400, { error: "BAD_LANGUAGE" });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return json(413, { error: "TOO_LONG" });
  const audio = new Uint8Array(await request.arrayBuffer());
  const seconds = wavSeconds(audio);
  if (seconds === null) return json(400, { error: "BAD_AUDIO" });
  if (seconds > MAX_SECONDS) return json(413, { error: "TOO_LONG" });

  let result: unknown;
  try {
    result = await env.AI.run(MODEL, { audio: Buffer.from(audio).toString("base64"), language, task: "transcribe" });
  } catch (error) {
    if (isQuotaError(error)) return json(429, { error: "QUOTA_EXHAUSTED", resetAt: nextUtcMidnight(Date.now()) });
    return json(502, { error: "AI_FAILED" });
  }
  return json(200, answerOf(result));
}

/** What the laptop needs from Whisper's answer: the segments with their words, and the neurons used. */
export function answerOf(result: unknown): { segments: { text: string; start: number; end: number; words: { word: string; start: number; end: number }[] }[]; neurons: number } {
  const r = (result ?? {}) as { text?: unknown; segments?: unknown; usage?: { neurons?: unknown } };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const segments = Array.isArray(r.segments)
    ? r.segments.map((raw) => {
        const s = (raw ?? {}) as { text?: unknown; start?: unknown; end?: unknown; words?: unknown };
        const words = Array.isArray(s.words)
          ? s.words.map((w) => {
              const x = (w ?? {}) as { word?: unknown; start?: unknown; end?: unknown };
              return { word: String(x.word ?? ""), start: num(x.start), end: num(x.end) };
            })
          : [];
        return { text: String(s.text ?? ""), start: num(s.start), end: num(s.end), words };
      })
    : typeof r.text === "string" && r.text.trim() !== ""
      ? [{ text: r.text, start: 0, end: 0, words: [] }]
      : [];
  return { segments, neurons: num(r.usage?.neurons) };
}

/**
 * The length of a 16 kHz mono 16-bit PCM WAV file, as the laptop writes them,
 * in seconds; null for anything else.
 */
export function wavSeconds(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let format = false;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") {
      if (at + 24 > bytes.length) return null;
      const pcm = view.getUint16(at + 8, true) === 1;
      const mono = view.getUint16(at + 10, true) === 1;
      const rate = view.getUint32(at + 12, true) === RATE;
      const bits = view.getUint16(at + 22, true) === 16;
      if (!(pcm && mono && rate && bits)) return null;
      format = true;
    }
    if (id === "data") return format ? Math.min(size, bytes.length - at - 8) / (RATE * 2) : null;
    at += 8 + size + (size % 2);
  }
  return null;
}

/** Compares the codes in constant time, whatever their lengths. */
async function sameSecret(given: string, secret: string): Promise<boolean> {
  const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([digest(given), digest(secret)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0 && given.length > 0;
}

/** Workers AI refuses every request once the day's free neurons are used up (error 4006). */
export function isQuotaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /\b4006\b|daily free allocation/i.test(message);
}

/** The next reset of the daily allocation: 00:00 UTC. */
export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
