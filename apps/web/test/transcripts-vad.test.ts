// The VAD and the cuts (SPEC.md "Cutting the audio into chunks"), on audio
// the tests generate.
import { describe, expect, it } from "vitest";
import { Downsampler, encodeWav, wavSeconds } from "../src/transcripts/audio.ts";
import { ChunkCutter, sourceTime } from "../src/transcripts/vad.ts";
import type { Chunk } from "../src/transcripts/vad.ts";
import { blocks, join, quiet, RATE, voice } from "./audio-fixtures.ts";

function cut(audio: Float32Array, size = 1_600): Chunk[] {
  const cutter = new ChunkCutter();
  const chunks = blocks(audio, size).flatMap((block) => cutter.push(block));
  return [...chunks, ...cutter.end()];
}

const seconds = (chunk: Chunk) => chunk.samples.length / RATE;

describe("cutting at pauses", () => {
  it("never sends silence: a recording with no speech gives no chunk", () => {
    expect(cut(quiet(30))).toEqual([]);
  });

  it("a chunk with less than 0.5 s of speech is not sent", () => {
    expect(cut(join(quiet(2), voice(0.12), quiet(3)))).toEqual([]);
  });

  it("the end of a speech always cuts, however short the chunk", () => {
    const chunks = cut(join(quiet(1), voice(3)));
    expect(chunks).toHaveLength(1);
    expect(seconds(chunks[0]!)).toBeCloseTo(3.2, 1); // from 0.2 s before the speech to its end
    expect(chunks[0]!.forced).toBe(false);
  });

  it("a pause shorter than 0.7 s does not cut a chunk under 16 s, and a 0.7 s pause cuts it once it holds 5 s", () => {
    // 3 s, a 1 s pause (chunk under 5 s: no cut), 3 s, a 1 s pause (cut), 3 s.
    const chunks = cut(join(voice(3), quiet(1), voice(3), quiet(1), voice(3)));
    expect(chunks).toHaveLength(2);
    const [first, second] = chunks as [Chunk, Chunk];
    expect(first.cutAt).toBeCloseTo(7.7, 1); // 0.7 s into the second pause
    expect(first.forced).toBe(false);
    // Silence is never sent: the 1 s pause inside it is shortened to its margins (0.2 s + 0.2 s).
    expect(first.pieces).toHaveLength(2);
    expect(seconds(first)).toBeCloseTo(3.2 + 3.4, 1);
    expect(second.overlapS).toBeCloseTo(1, 5);
  });

  it("from 16 s, a 0.3 s pause is enough", () => {
    // 2 s of speech and 0.4 s pauses: never 0.7 s, so no cut until the chunk holds 16 s.
    const parts: Float32Array[] = [];
    for (let i = 0; i < 10; i++) parts.push(voice(2), quiet(0.4));
    const chunks = cut(join(...parts));
    const first = chunks[0]!;
    expect(seconds(first)).toBeGreaterThanOrEqual(16);
    expect(seconds(first)).toBeLessThan(18);
    expect(first.forced).toBe(false);
  });

  it("at 20 s without a pause, a chunk is cut at the quietest moment of its last 8 s", () => {
    // 25 s without a pause, a little quieter between 15 s and 15.3 s.
    const chunks = cut(join(voice(15, 0.4), voice(0.3, 0.15), voice(9.7, 0.4)));
    const first = chunks[0]!;
    expect(first.forced).toBe(true);
    expect(seconds(first)).toBeLessThanOrEqual(20);
    expect(seconds(first)).toBeGreaterThan(14.9);
    expect(seconds(first)).toBeLessThan(15.4);
  });

  it("each chunk after the first starts with the last second of the previous one", () => {
    const [first, second] = cut(join(voice(3), quiet(1), voice(3), quiet(1), voice(3))) as [Chunk, Chunk];
    expect(first.overlapS).toBe(0);
    expect(second.overlapS).toBeCloseTo(1, 5);
    expect([...second.samples.subarray(0, RATE)]).toEqual([...first.samples.subarray(first.samples.length - RATE)]);
    // The overlap maps back to where the previous chunk's end came from.
    expect(sourceTime(second.pieces, 0.5)).toBeCloseTo(sourceTime(first.pieces, seconds(first) - 0.5), 5);
  });

  it("gives the same chunks whatever the size of the blocks it is fed", () => {
    const audio = join(quiet(1), voice(4), quiet(1), voice(4), quiet(0.5), voice(2));
    const a = cut(audio, 128).map((c) => ({ n: c.samples.length, cutAt: c.cutAt }));
    const b = cut(audio, 4_000).map((c) => ({ n: c.samples.length, cutAt: c.cutAt }));
    expect(a.map((c) => c.n)).toEqual(b.map((c) => c.n));
  });

  it("maps a moment of a chunk back to the recording, across the pauses it shortened", () => {
    const [first] = cut(join(voice(3), quiet(1), voice(3), quiet(1), voice(3))) as [Chunk];
    expect(sourceTime(first.pieces, 1)).toBeCloseTo(1, 5);
    // 3.2 s into the chunk is where the second stretch starts: 3.8 s into the recording.
    expect(sourceTime(first.pieces, 3.3)).toBeCloseTo(3.9, 1);
  });
});

describe("audio", () => {
  it("brings 48 kHz down to 16 kHz, whatever the blocks", () => {
    const down = new Downsampler(48_000);
    const input = new Float32Array(48_000).map((_, i) => Math.sin((2 * Math.PI * 200 * i) / 48_000));
    const out = [...blocks(input, 1_000)].reduce((n, block) => n + down.push(block).length, 0);
    expect(out).toBe(16_000);
  });

  it("brings 44.1 kHz down to 16 kHz and keeps a speech tone's loudness", () => {
    const down = new Downsampler(44_100);
    const input = new Float32Array(44_100).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 200 * i) / 44_100));
    const out = down.push(input);
    expect(Math.abs(out.length - 16_000)).toBeLessThanOrEqual(1);
    expect(Math.max(...out)).toBeGreaterThan(0.45);
  });

  it("writes a chunk as a 16 kHz mono 16-bit WAV file", () => {
    const wav = encodeWav(voice(2));
    const view = new DataView(wav);
    const tag = (at: number) => String.fromCharCode(...new Uint8Array(wav, at, 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]).toEqual([1, 16_000, 16]);
    expect(wavSeconds(wav)).toBeCloseTo(2, 5);
  });
});
