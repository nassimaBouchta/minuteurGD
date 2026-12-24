// The round's transcript and the captions (SPEC.md "Captions" and "The
// round's transcript"): the chunks' text joined in order, speech by speech,
// with the overlap removed, each passage labelled with who is speaking (the
// asker during question time), the POI markers from the log, and a marked gap
// for every chunk whose text is late or will never come. Pure: the panel and
// the export both read it, and the tests drive it with fake chunks.
import { cancelledVersions } from "@debate-timer/core";
import type { DebateConfig, RoundEvent } from "@debate-timer/core";
import type { Segment } from "./phrases.ts";

/**
 * waiting: its audio is kept until its text comes back. done: its text is
 * back and its audio deleted. lost: its audio was deleted before any text
 * came back (the debate ended, or recording was turned off).
 */
export type ChunkStatus = "waiting" | "done" | "lost";

export interface TranscriptChunk {
  id: string;
  /** The version of the SPEECH_STARTED that began its speech. */
  speech: number;
  slotId: string;
  /** Its place in its speech: 0, 1, 2, ... */
  seq: number;
  /** Where each part of its audio comes from, in authority time (ms). */
  pieces: readonly { offset: number; at: number; length: number }[];
  /** Seconds of audio. */
  duration: number;
  /** Seconds of overlap with the previous chunk of its speech, at its start. */
  overlapS: number;
  /** Authority time when it was cut. */
  cutAt: number;
  status: ChunkStatus;
  /** Its text is not back after the timeout, or a request for it failed: shown as a gap until it comes. */
  late: boolean;
  /** Once done: its segments, made-up phrases already dropped, times in seconds of its audio. */
  segments?: readonly Segment[];
  /** Once done: what its transcription cost. */
  neurons?: number;
  /** When its text came back: the captions show it from then on. */
  doneAt?: number;
}

/** A stretch of caption text: who said it, and when it was recognised. */
export interface CaptionPart {
  at: number;
  speakerId: string;
  text: string;
}

export type PoiMark = "requested" | "accepted" | "declined" | "later" | "withdrawn";

export type TranscriptItem =
  | { kind: "speech"; key: string; slotId: string; speakerId: string }
  | { kind: "text"; key: string; speakerId: string; text: string }
  | { kind: "poi"; key: string; askerId: string; mark: PoiMark }
  | { kind: "gap"; key: string; reason: "late" | "lost" };

/** An item without its key. */
type ItemBody = TranscriptItem extends infer I ? (I extends TranscriptItem ? Omit<I, "key"> : never) : never;

export interface Transcript {
  items: TranscriptItem[];
  /** A chunk is still on its way, and the text after it waits for it. */
  pending: boolean;
}

const POI_MARKS: Partial<Record<RoundEvent["type"], PoiMark>> = {
  POI_REQUESTED: "requested",
  POI_ACCEPTED: "accepted",
  POI_DECLINED: "declined",
  POI_LATER: "later",
  POI_WITHDRAWN: "withdrawn",
};

interface SpeechInfo {
  version: number;
  slotId: string;
  marks: { at: number; askerId: string; mark: PoiMark; version: number }[];
  questions: { from: number; to: number; askerId: string }[];
}

/** The speeches that started and were not undone, in order, with their POIs and question times. */
function speechesOf(log: readonly RoundEvent[]): SpeechInfo[] {
  const cancelled = cancelledVersions(log);
  const speeches: SpeechInfo[] = [];
  let current: SpeechInfo | null = null;
  let question: { from: number; askerId: string } | null = null;
  const endQuestion = (at: number) => {
    if (current !== null && question !== null) current.questions.push({ ...question, to: at });
    question = null;
  };
  for (const event of log) {
    if (cancelled.has(event.version) || event.type === "UNDO") continue;
    if (event.type === "SPEECH_STARTED") {
      endQuestion(event.at);
      current = { version: event.version, slotId: event.slotId, marks: [], questions: [] };
      speeches.push(current);
      continue;
    }
    if (current === null) continue;
    const mark = POI_MARKS[event.type];
    if (mark !== undefined && "askerId" in event) {
      current.marks.push({ at: event.at, askerId: event.askerId, mark, version: event.version });
      if (event.type === "POI_ACCEPTED") question = { from: event.at, askerId: event.askerId };
    }
    if (event.type === "QUESTION_ENDED" || event.type === "SPEECH_ENDED") endQuestion(event.at);
  }
  endQuestion(Number.POSITIVE_INFINITY);
  return speeches;
}

/** Where a moment of a chunk's audio (seconds) falls in authority time (ms). */
export function chunkTime(chunk: Pick<TranscriptChunk, "pieces" | "cutAt">, t: number): number {
  let best = chunk.pieces[0];
  for (const piece of chunk.pieces) if (piece.offset <= t + 1e-9) best = piece;
  if (best === undefined) return chunk.cutAt;
  return best.at + Math.min(Math.max(0, t - best.offset), best.length) * 1000;
}

interface TimedWord {
  /** Seconds in its chunk's audio: the middle of the word. */
  mid: number;
  text: string;
}

function wordsOf(chunk: TranscriptChunk): TimedWord[] {
  return (chunk.segments ?? []).flatMap((segment) =>
    segment.words.length > 0
      ? segment.words.map((w) => ({ mid: (w.start + w.end) / 2, text: w.word }))
      : [{ mid: (segment.start + segment.end) / 2, text: segment.text }],
  );
}

/**
 * The words a chunk keeps once the overlap is removed (SPEC.md "Cutting the
 * audio into chunks"): a word heard in two chunks is kept from the chunk
 * where its middle falls in that chunk's half of the overlap. Only when both
 * chunks have their text: until then, each keeps all its words.
 */
export function keptWords(chunk: TranscriptChunk, previous: TranscriptChunk | undefined, next: TranscriptChunk | undefined): TimedWord[] {
  const words = wordsOf(chunk);
  const half = chunk.overlapS / 2;
  const nextHalf = next !== undefined && next.status === "done" && next.overlapS > 0 ? next.overlapS / 2 : null;
  return words.filter((w) => {
    if (chunk.overlapS > 0 && previous?.status === "done" && w.mid < half) return false;
    if (nextHalf !== null && w.mid >= chunk.duration - nextHalf) return false;
    return true;
  });
}

/**
 * The transcript as far as it can be shown: every speech's chunks in order.
 * A chunk whose text is back shows its words; a late or lost one shows a gap
 * and the next ones go on; a chunk still on its way (and not yet late) holds
 * back everything after it, so a chunk never appears before an earlier one.
 * The POI markers sit among the words by time, up to where the text stops.
 */
export function buildTranscript(log: readonly RoundEvent[], config: DebateConfig, chunks: readonly TranscriptChunk[]): Transcript {
  const items: TranscriptItem[] = [];
  const speakerOf = (slotId: string) => config.speeches.find((s) => s.id === slotId)?.speakerId ?? slotId;
  const bySpeech = new Map<number, TranscriptChunk[]>();
  for (const chunk of chunks) bySpeech.set(chunk.speech, [...(bySpeech.get(chunk.speech) ?? []), chunk]);

  for (const speech of speechesOf(log)) {
    const own = (bySpeech.get(speech.version) ?? []).slice().sort((a, b) => a.seq - b.seq);
    if (own.length === 0) continue;
    const speaker = speakerOf(speech.slotId);
    items.push({ kind: "speech", key: `s${speech.version}`, slotId: speech.slotId, speakerId: speaker });

    type Entry = { at: number; item: ItemBody; key: string } | { at: number; word: string; speakerId: string };
    const entries: Entry[] = [];
    let stopAt: number | null = null;
    own.forEach((chunk, i) => {
      if (stopAt !== null) return;
      if (chunk.status === "done") {
        const words = keptWords(chunk, own[i - 1]?.seq === chunk.seq - 1 ? own[i - 1] : undefined, own[i + 1]?.seq === chunk.seq + 1 ? own[i + 1] : undefined);
        for (const word of words) {
          const at = chunkTime(chunk, word.mid);
          const asker = speech.questions.find((q) => at >= q.from && at < q.to)?.askerId;
          entries.push({ at, word: word.text, speakerId: asker ?? speaker });
        }
      } else if (chunk.status === "lost" || chunk.late) {
        entries.push({ at: chunkTime(chunk, 0), key: `g${chunk.id}`, item: { kind: "gap", reason: chunk.status === "lost" ? "lost" : "late" } });
      } else {
        stopAt = chunkTime(chunk, 0);
      }
    });

    // The markers among the words, by time; with equal times, in the order they happened.
    const marks = speech.marks.filter((m) => stopAt === null || m.at < stopAt);
    const merged: Entry[] = [];
    let m = 0;
    for (const entry of entries) {
      while (m < marks.length && (marks[m]?.at ?? Infinity) < entry.at) merged.push(markEntry(marks[m++]!));
      merged.push(entry);
    }
    while (m < marks.length) merged.push(markEntry(marks[m++]!));

    // Consecutive words of the same person make one passage.
    let passage: { speakerId: string; words: string[]; key: string } | null = null;
    const flush = () => {
      if (passage === null) return;
      const text = passage.words.join("").replace(/\s+/g, " ").trim();
      if (text !== "") items.push({ kind: "text", key: passage.key, speakerId: passage.speakerId, text });
      passage = null;
    };
    merged.forEach((entry, i) => {
      if ("word" in entry) {
        if (passage !== null && passage.speakerId !== entry.speakerId) flush();
        passage ??= { speakerId: entry.speakerId, words: [], key: `t${speech.version}-${i}` };
        passage.words.push(/^\s/.test(entry.word) ? entry.word : ` ${entry.word}`);
      } else {
        flush();
        items.push({ ...entry.item, key: entry.key } as TranscriptItem);
      }
    });
    flush();

    if (stopAt !== null) return { items, pending: true };
  }
  return { items, pending: false };
}

function markEntry(mark: { at: number; askerId: string; mark: PoiMark; version: number }) {
  return { at: mark.at, key: `p${mark.version}`, item: { kind: "poi" as const, askerId: mark.askerId, mark: mark.mark } };
}

/** What the round's transcription has cost so far, in neurons (each answer reports its own count). */
export function neuronsUsed(chunks: readonly TranscriptChunk[]): number {
  return chunks.reduce((sum, chunk) => sum + (chunk.neurons ?? 0), 0);
}

/**
 * Whisper's captions for a speech, where the browser's cannot be used: each
 * transcribed chunk's words, labelled as in the transcript (the asker during
 * question time), timed by when their text came back. In order, and only up
 * to a chunk still on its way, as in the transcript.
 */
export function whisperCaptionParts(
  log: readonly RoundEvent[],
  config: DebateConfig,
  chunks: readonly TranscriptChunk[],
  speechVersion: number,
): CaptionPart[] {
  const speech = speechesOf(log).find((s) => s.version === speechVersion);
  if (speech === undefined) return [];
  const speaker = config.speeches.find((s) => s.id === speech.slotId)?.speakerId ?? speech.slotId;
  const own = chunks.filter((c) => c.speech === speechVersion).sort((a, b) => a.seq - b.seq);
  const parts: CaptionPart[] = [];
  for (const [i, chunk] of own.entries()) {
    if (chunk.status === "waiting" && !chunk.late) break;
    if (chunk.status !== "done") continue;
    const at = chunk.doneAt ?? chunk.cutAt;
    const words = keptWords(chunk, own[i - 1]?.seq === chunk.seq - 1 ? own[i - 1] : undefined, own[i + 1]?.seq === chunk.seq + 1 ? own[i + 1] : undefined);
    for (const word of words) {
      const said = chunkTime(chunk, word.mid);
      const speakerId = speech.questions.find((q) => said >= q.from && said < q.to)?.askerId ?? speaker;
      const last = parts[parts.length - 1];
      const text = /^\s/.test(word.text) ? word.text : ` ${word.text}`;
      if (last !== undefined && last.speakerId === speakerId && last.at === at) last.text += text;
      else parts.push({ at, speakerId, text });
    }
  }
  return parts.map((part) => ({ ...part, text: part.text.replace(/\s+/g, " ").trim() })).filter((part) => part.text !== "");
}
