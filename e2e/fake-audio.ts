// The fake microphone's sound for the transcript tests (SPEC.md "Transcripts",
// Tests): Chrome plays this file, in a loop, as the microphone. It is written
// before the browsers start, outside the repository, so no audio file is ever
// committed: 1.2 s of a voiced tone, then 0.8 s of near silence, repeated.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const FAKE_AUDIO = join(tmpdir(), "debate-timer-e2e", "fake-speech.wav");

export function writeFakeAudio(): void {
  const rate = 48_000;
  const seconds = 20;
  const samples = new Int16Array(rate * seconds);
  let seed = 7;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const voiced = t % 2 < 1.2;
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const noise = 0.001 * ((seed / 2147483648) * 2 - 1);
    const tone = voiced ? 0.3 * (0.7 * Math.sin(2 * Math.PI * 180 * t) + 0.3 * Math.sin(2 * Math.PI * 360 * t)) : 0;
    samples[i] = Math.round((tone + noise) * 0x7fff);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.byteLength, 40);
  mkdirSync(join(FAKE_AUDIO, ".."), { recursive: true });
  writeFileSync(FAKE_AUDIO, Buffer.concat([header, Buffer.from(samples.buffer)]));
}
