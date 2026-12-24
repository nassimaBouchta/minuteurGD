// The lab Worker's transcription endpoint (SPEC.md "Club access code"), with
// a fake Workers AI binding: no test spends neurons.
import { describe, expect, it } from "vitest";
import { encodeWav } from "../src/transcripts/audio.ts";
import { handle, MODEL, nextUtcMidnight } from "../worker/transcribe.ts";
import type { Env } from "../worker/transcribe.ts";
import { voice } from "./audio-fixtures.ts";

const CODE = "a-club-code-of-16-chars";

function env(run: Env["AI"]["run"] = async () => ({ text: " Bonsoir", segments: [{ text: " Bonsoir", start: 0, end: 1, words: [{ word: " Bonsoir", start: 0.1, end: 0.9 }] }], usage: { neurons: 1.55 } }), code: string | null = CODE) {
  const calls: { model: string; input: Record<string, unknown> }[] = [];
  const value: Env = {
    AI: {
      run: async (model, input) => {
        calls.push({ model, input });
        return run(model, input);
      },
    },
    ASSETS: { fetch: async () => new Response("asset") },
    CLUB_ACCESS_CODE: code ?? undefined,
  };
  return { env: value, calls };
}

function post(body: ArrayBuffer | Uint8Array<ArrayBuffer>, options: { code?: string; language?: string } = {}) {
  return new Request(`https://lab.example/api/transcribe?language=${options.language ?? "fr"}`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.code ?? CODE}`, "content-type": "audio/wav" },
    body,
  });
}

describe("the transcription endpoint", () => {
  it("transcribes a chunk with the fixed model in the round's language, and returns its segments and neurons", async () => {
    const { env: e, calls } = env();
    const response = await handle(post(encodeWav(voice(2))), e);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ segments: [{ text: " Bonsoir", start: 0, end: 1, words: [{ word: " Bonsoir", start: 0.1, end: 0.9 }] }], neurons: 1.55 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.model).toBe(MODEL);
    expect(calls[0]?.input).toMatchObject({ language: "fr", task: "transcribe" });
    expect(typeof calls[0]?.input.audio).toBe("string");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 401 to a missing or wrong access code, without running the model", async () => {
    const { env: e, calls } = env();
    for (const code of ["", "wrong-code-of-16-chars!", CODE.slice(0, -1)]) {
      const response = await handle(post(encodeWav(voice(1)), { code }), e);
      expect(response.status).toBe(401);
    }
    const noHeader = new Request("https://lab.example/api/transcribe?language=fr", { method: "POST", body: encodeWav(voice(1)) });
    expect((await handle(noHeader, e)).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("refuses everything while no access code of at least 16 characters is set", async () => {
    for (const code of [null, "short"]) {
      const { env: e, calls } = env(undefined, code);
      const response = await handle(post(encodeWav(voice(1)), { code: code ?? "" }), e);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "NOT_CONFIGURED" });
      expect(calls).toHaveLength(0);
    }
  });

  it("checks the language and the chunk: fr, en or ar, a 16 kHz mono WAV file, at most 30 s", async () => {
    const { env: e, calls } = env();
    expect((await handle(post(encodeWav(voice(1)), { language: "de" }), e)).status).toBe(400);
    expect((await handle(post(new TextEncoder().encode("not audio at all, really not")), e)).status).toBe(400);
    expect((await handle(post(encodeWav(voice(1), 44_100)), e)).status).toBe(400);
    expect((await handle(post(encodeWav(voice(31))), e)).status).toBe(413);
    expect(calls).toHaveLength(0);
    expect((await handle(post(encodeWav(voice(21)), { language: "ar" }), e)).status).toBe(200);
  });

  it("answers 429 with QUOTA_EXHAUSTED and the reset time once the day's neurons are used up", async () => {
    const { env: e } = env(async () => {
      throw new Error("4006: you have used up your daily free allocation of 10,000 neurons");
    });
    const response = await handle(post(encodeWav(voice(1))), e);
    expect(response.status).toBe(429);
    const body = (await response.json()) as { error: string; resetAt: number };
    expect(body.error).toBe("QUOTA_EXHAUSTED");
    expect(body.resetAt).toBe(nextUtcMidnight(Date.now()));
  });

  it("answers 502 when the model fails otherwise", async () => {
    const { env: e } = env(async () => {
      throw new Error("internal error");
    });
    expect((await handle(post(encodeWav(voice(1))), e)).status).toBe(502);
  });

  it("is not a general proxy: other /api/ paths get 404, and GET is refused", async () => {
    const { env: e } = env();
    expect((await handle(new Request("https://lab.example/api/run"), e)).status).toBe(404);
    expect((await handle(new Request("https://lab.example/api/transcribe?language=fr"), e)).status).toBe(405);
  });

  it("serves everything else from the static assets", async () => {
    const { env: e } = env();
    expect(await (await handle(new Request("https://lab.example/admin"), e)).text()).toBe("asset");
  });

  it("finds the next 00:00 UTC", () => {
    expect(nextUtcMidnight(Date.UTC(2026, 11, 24, 18, 30))).toBe(Date.UTC(2026, 11, 25));
    expect(nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59))).toBe(Date.UTC(2027, 0, 1));
  });
});
