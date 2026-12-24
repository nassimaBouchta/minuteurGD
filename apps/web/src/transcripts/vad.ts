// Cutting a speech into chunks at pauses (SPEC.md "Cutting the audio into
// chunks"), as the audio comes in, deciding with only what it has heard so
// far. Ported from the spike (spikes/transcripts/vad.mjs on transcripts-spike),
// with the spec's longer pause. Pure: the tests feed it audio they generate.
import { RATE } from "./audio.ts";

export interface VadSettings {
  /** One frame of the level meter, in seconds. */
  frameS: number;
  /** A frame is speech when it is this far above the noise floor. */
  aboveFloorDb: number;
  /** The noise floor is the 10th percentile of the frames of this last stretch. */
  floorWindowS: number;
  /** Speech starts after this much of it. */
  onsetS: number;
  /** A stretch of speech ends after this much without it. */
  pauseS: number;
  /** A chunk holding at least minS is cut at the first pause this long. */
  cutPauseS: number;
  minS: number;
  /** From this length, any pause (pauseS) cuts. */
  eagerS: number;
  /** At this length without a pause, the chunk is cut at its quietest moment. */
  maxS: number;
  /** Where that quietest moment is looked for: the chunk's last stretch this long. */
  forceLookbackS: number;
  quietWindowS: number;
  /** The margin kept on each side of a stretch of speech. */
  padS: number;
  /** A chunk with less speech than this is not sent. */
  minSpeechS: number;
  /** Each chunk after the first starts with this much of the previous one's end. */
  overlapS: number;
}

/** The spec's starting values, to tune on real recordings. */
export const VAD_SETTINGS: VadSettings = {
  frameS: 0.02,
  aboveFloorDb: 15,
  floorWindowS: 10,
  onsetS: 0.06,
  pauseS: 0.3,
  cutPauseS: 0.7,
  minS: 5,
  eagerS: 16,
  maxS: 20,
  forceLookbackS: 8,
  quietWindowS: 0.1,
  padS: 0.2,
  minSpeechS: 0.5,
  overlapS: 1,
};

/** Where a part of a chunk's audio comes from. */
export interface ChunkPiece {
  /** Where the part starts in the chunk's audio, in seconds. */
  offset: number;
  /** Where it starts in the cutter's input, in seconds since the cutter started. */
  source: number;
  length: number;
}

export interface Chunk {
  /** 16 kHz mono: the overlap, then the stretches of speech end to end. */
  samples: Float32Array;
  /** The chunk's parts in order, the overlap included, so a word's time maps back to the input. */
  pieces: ChunkPiece[];
  /** Seconds of overlap at its start (0 for the first chunk). */
  overlapS: number;
  /** Cut at 20 s, at its quietest moment, rather than at a pause. */
  forced: boolean;
  /** When the cutter decided, in seconds of input. */
  cutAt: number;
}

interface Stretch {
  a: number;
  b: number | null;
}

const EPSILON = 1e-9;
/** The level of a frame of digital silence, left out of the noise floor. */
const SILENT_DB = -100;
const FLOOR_MIN_DB = -75;
const FLOOR_MAX_DB = -40;
/** The noise floor before there is enough audio to measure it. */
export const DEFAULT_FLOOR_DB = -65;

/**
 * Cuts one continuous recording (a speech, or the part of it between a
 * resume and a pause) into chunks. Feed it with push(); end() cuts what is
 * left. Every call returns the chunks it completed.
 */
export class ChunkCutter {
  private readonly s: VadSettings;
  private readonly frameLength: number;
  private readonly levels: number[] = [];
  private partial: number[] = [];
  private floor: number;

  private chunk: { stretches: Stretch[] } | null = null;
  private inSpeech = false;
  private speechRun = 0;
  private silenceRun = 0;
  /** No stretch may start before the end of the previous one. */
  private lastEnd = 0;
  /** The end of the previous chunk, for the next one's overlap. */
  private tail: { samples: Float32Array; pieces: ChunkPiece[] } | null = null;

  /** The input heard so far, from `bufferStart` (in samples) on. */
  private blocks: Float32Array[] = [];
  private bufferStart = 0;

  constructor(settings: VadSettings = VAD_SETTINGS, floorDb = DEFAULT_FLOOR_DB) {
    this.s = settings;
    this.frameLength = Math.round(RATE * settings.frameS);
    this.floor = floorDb;
  }

  /** The noise floor now: a good start for the next recording in the same room. */
  get floorDb(): number {
    return this.floor;
  }

  push(samples: Float32Array): Chunk[] {
    this.blocks.push(samples.slice());
    const out: Chunk[] = [];
    for (const sample of samples) {
      this.partial.push(sample);
      if (this.partial.length === this.frameLength) {
        let energy = 0;
        for (const x of this.partial) energy += x * x;
        this.partial = [];
        this.levels.push(10 * Math.log10(energy / this.frameLength + 1e-12));
        this.frame(this.levels.length - 1, out);
      }
    }
    this.trim();
    return out;
  }

  /** The recording has stopped: cuts what is left, unless it holds too little speech. */
  end(): Chunk[] {
    const out: Chunk[] = [];
    const now = this.levels.length * this.s.frameS;
    if (this.chunk !== null) {
      const last = this.chunk.stretches.at(-1);
      if (last !== undefined && last.b === null) last.b = now;
      this.close(now, false, out);
    }
    return out;
  }

  private frame(i: number, out: Chunk[]) {
    const s = this.s;
    const now = (i + 1) * s.frameS;
    const speech = (this.levels[i] ?? SILENT_DB) > this.threshold(i);
    if (speech) {
      this.speechRun++;
      this.silenceRun = 0;
    } else {
      this.silenceRun++;
      this.speechRun = 0;
    }

    if (!this.inSpeech && this.speechRun * s.frameS >= s.onsetS - EPSILON) {
      this.inSpeech = true;
      const a = Math.max(now - s.onsetS - s.padS, this.lastEnd, 0);
      this.chunk ??= { stretches: [] };
      this.chunk.stretches.push({ a, b: null });
    }

    if (this.inSpeech && this.silenceRun * s.frameS >= s.pauseS - EPSILON) {
      // A pause: the stretch ends, with its margin.
      this.inSpeech = false;
      const stretch = this.chunk?.stretches.at(-1);
      if (stretch !== undefined) {
        stretch.b = now - s.pauseS + s.padS;
        this.lastEnd = stretch.b;
      }
      if (this.chunk !== null && this.length(now) >= s.eagerS - EPSILON) this.close(now, false, out);
    } else if (
      !this.inSpeech &&
      this.chunk !== null &&
      this.silenceRun * s.frameS >= s.cutPauseS - EPSILON &&
      this.length(now) >= s.minS - EPSILON
    ) {
      // A long pause, once the chunk holds enough.
      this.close(now, false, out);
    }

    if (this.chunk !== null && this.inSpeech && this.length(now) >= s.maxS - EPSILON) this.forceCut(i, now, out);
  }

  /** At 20 s without a pause: cut at the quietest moment of the chunk's last 8 s, never in the word being said. */
  private forceCut(i: number, now: number, out: Chunk[]) {
    const s = this.s;
    const chunk = this.chunk;
    const stretch = chunk?.stretches.at(-1);
    if (chunk === null || stretch === undefined) return;
    const w = Math.round(s.quietWindowS / s.frameS);
    const from = Math.ceil(Math.max(stretch.a, now - s.forceLookbackS) / s.frameS - EPSILON);
    const to = i - Math.round(s.padS / s.frameS) - w;
    if (to < from && chunk.stretches.length > 1) {
      // The current stretch has only just begun: cut at the pause before it.
      chunk.stretches.pop();
      this.close(now, true, out);
      this.chunk = { stretches: [stretch] };
      return;
    }
    let best = Math.max(from, to);
    let bestSum = Infinity;
    for (let f = from; f <= to; f++) {
      let sum = 0;
      for (let g = f; g < f + w; g++) sum += this.levels[g] ?? 0;
      if (sum < bestSum) [bestSum, best] = [sum, f];
    }
    const cut = Math.min(now, (best + w / 2) * s.frameS);
    stretch.b = cut;
    this.lastEnd = cut;
    this.close(now, true, out);
    this.chunk = { stretches: [{ a: cut, b: null }] };
  }

  /** Seconds of speech (margins included) in the current chunk at `now`. */
  private length(now: number): number {
    return (this.chunk?.stretches ?? []).reduce((sum, st) => sum + ((st.b ?? now) - st.a), 0);
  }

  /** Every 0.5 s: the 10th percentile of the last 10 s, digital silence left out. */
  private threshold(i: number): number {
    const s = this.s;
    if (i % Math.round(0.5 / s.frameS) === 0) {
      const window = Math.round(s.floorWindowS / s.frameS);
      const past = this.levels
        .slice(Math.max(0, i - window), i)
        .filter((db) => db > SILENT_DB)
        .sort((x, y) => x - y);
      const p10 = past[Math.floor(past.length * 0.1)];
      if (past.length > Math.round(1 / s.frameS) && p10 !== undefined) this.floor = Math.min(FLOOR_MAX_DB, Math.max(FLOOR_MIN_DB, p10));
    }
    return this.floor + s.aboveFloorDb;
  }

  private close(cutAt: number, forced: boolean, out: Chunk[]) {
    const chunk = this.chunk;
    this.chunk = null;
    if (chunk === null) return;
    const stretches = chunk.stretches.filter((st): st is { a: number; b: number } => st.b !== null && st.b > st.a);
    // Speech itself, without the margins kept around it.
    const speech = stretches.reduce((sum, st) => sum + Math.max(0, st.b - st.a - 2 * this.s.padS), 0);
    if (speech < this.s.minSpeechS - EPSILON) {
      // Too little to send. The next chunk does not overlap with audio that was never sent.
      this.tail = null;
      return;
    }

    const parts: Float32Array[] = [];
    const pieces: ChunkPiece[] = [];
    let offset = 0;
    if (this.tail !== null) {
      parts.push(this.tail.samples);
      pieces.push(...this.tail.pieces);
      offset = this.tail.samples.length / RATE;
    }
    const overlapS = offset;
    for (const st of stretches) {
      const samples = this.read(Math.round(st.a * RATE), Math.round(st.b * RATE));
      parts.push(samples);
      pieces.push({ offset, source: st.a, length: samples.length / RATE });
      offset += samples.length / RATE;
    }
    const samples = concat(parts);
    out.push({ samples, pieces, overlapS, forced, cutAt });
    this.tail = tailOf(samples, pieces, this.s.overlapS);
  }

  /** The input from sample `from` to sample `to`. */
  private read(from: number, to: number): Float32Array {
    const out = new Float32Array(Math.max(0, to - from));
    let start = this.bufferStart;
    for (const block of this.blocks) {
      const end = start + block.length;
      const a = Math.max(from, start);
      const b = Math.min(to, end);
      if (a < b) out.set(block.subarray(a - start, b - start), a - from);
      start = end;
    }
    return out;
  }

  /** Forgets the input no chunk can still need: before the current chunk, and before the last 2 s. */
  private trim() {
    const now = this.levels.length * this.s.frameS;
    const keepFrom = Math.floor(Math.min(this.chunk?.stretches[0]?.a ?? now, now - 2) * RATE);
    while (this.blocks.length > 1) {
      const first = this.blocks[0];
      if (first === undefined || this.bufferStart + first.length > keepFrom) break;
      this.blocks.shift();
      this.bufferStart += first.length;
    }
  }
}

function concat(parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The last `seconds` of a chunk, with the pieces it comes from, starting at offset 0. */
function tailOf(samples: Float32Array, pieces: readonly ChunkPiece[], seconds: number): { samples: Float32Array; pieces: ChunkPiece[] } | null {
  if (seconds <= 0) return null;
  const n = Math.min(samples.length, Math.round(seconds * RATE));
  const from = (samples.length - n) / RATE;
  const tail: ChunkPiece[] = [];
  for (const piece of pieces) {
    const end = piece.offset + piece.length;
    if (end <= from + EPSILON) continue;
    const skip = Math.max(0, from - piece.offset);
    tail.push({ offset: piece.offset + skip - from, source: piece.source + skip, length: piece.length - skip });
  }
  return { samples: samples.slice(samples.length - n), pieces: tail };
}

/** Where a moment of a chunk's audio (seconds) falls in the cutter's input (seconds). */
export function sourceTime(pieces: readonly ChunkPiece[], t: number): number {
  let best = pieces[0];
  for (const piece of pieces) if (piece.offset <= t + EPSILON) best = piece;
  if (best === undefined) return t;
  return best.source + Math.min(Math.max(0, t - best.offset), best.length);
}
