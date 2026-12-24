// Audio the transcript tests generate themselves (SPEC.md "Transcripts",
// Tests): no recording ever enters the repository.
export const RATE = 16_000;

/** A voiced sound: two harmonics, as loud as speech near a laptop. */
export function voice(seconds: number, amplitude = 0.3): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = amplitude * (0.7 * Math.sin(2 * Math.PI * 180 * t) + 0.3 * Math.sin(2 * Math.PI * 360 * t));
  }
  return out;
}

/** Room noise far below speech, from a fixed seed so every run is the same. */
export function quiet(seconds: number, amplitude = 0.001): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  let seed = 12345;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    out[i] = amplitude * ((seed / 2147483648) * 2 - 1);
  }
  return out;
}

export function join(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Feeds `audio` in blocks, as the microphone does. */
export function blocks(audio: Float32Array, size = 1_600): Float32Array[] {
  const out: Float32Array[] = [];
  for (let i = 0; i < audio.length; i += size) out.push(audio.subarray(i, Math.min(audio.length, i + size)));
  return out;
}
