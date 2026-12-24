// Audio helpers for recording (SPEC.md "Transcripts"): the microphone's
// samples brought down to 16 kHz mono, the rate Whisper works at, and a chunk
// written as a self-contained WAV file. Pure, so the tests run them in Node.

/** The rate every chunk is cut and sent at. */
export const RATE = 16_000;

/**
 * Brings a stream down to 16 kHz by averaging the input samples that fall in
 * each output sample's time span: a box filter, enough for speech. Keeps its
 * position between calls, so blocks of any size give the same output.
 */
export class Downsampler {
  private readonly step: number;
  private next: number;
  private position = 0;
  private sum = 0;
  private count = 0;

  constructor(inputRate: number) {
    if (!(inputRate >= RATE)) throw new Error(`cannot record at ${inputRate} Hz`);
    this.step = inputRate / RATE;
    this.next = this.step;
  }

  push(input: Float32Array): Float32Array {
    const out = new Float32Array(Math.ceil((input.length + this.count) / this.step) + 1);
    let n = 0;
    for (const sample of input) {
      this.sum += sample;
      this.count++;
      this.position++;
      if (this.position >= this.next) {
        out[n++] = this.sum / this.count;
        this.sum = 0;
        this.count = 0;
        this.next += this.step;
      }
    }
    return out.subarray(0, n);
  }
}

/** A mono 16-bit PCM WAV file holding `samples` (between -1 and 1). */
export function encodeWav(samples: Float32Array, rate = RATE): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    const s = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
  });
  return buffer;
}

/** How long a WAV file written by encodeWav lasts, in seconds. */
export function wavSeconds(wav: ArrayBuffer): number {
  return (wav.byteLength - 44) / 2 / RATE;
}
