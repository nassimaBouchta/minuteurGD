// What the live captions show during a speech (SPEC.md "Lab experiment: live
// captions from Chrome's speech recognition"), from either source: all the
// text recognised in the last CAPTION_WINDOW_MS, grouped by speaker, the
// newest sentence in full colour and the older text slightly faded, in a size
// that lets that much text fit the panel. Pure, so it is tested in Node; the
// panel only measures and draws.
import type { CaptionPart } from "./transcript.ts";

/** How far back the captions reach: text stays on screen this long after it was recognised. Change it here. */
export const CAPTION_WINDOW_MS = 15_000;

/** A normal pace, about 150 words a minute: the text is sized so that a whole window of it fits the panel. */
export const CAPTION_CHARS_PER_SECOND = 15;

/**
 * The smallest caption text, readable from 10 m: 4% of the window's height.
 * On a projected image 1.5–2 m high, its capitals are 4–5 cm tall, about
 * 1/200 of the distance. Never under 24 px, whatever the window.
 */
export const CAPTION_MIN_VH = 4;
export const CAPTION_MIN_PX = 24;
/** The largest: 9% of the window's height, well under the clock's 12–22%. */
export const CAPTION_MAX_VH = 9;
/** Matches `.live-captions` in styles.css. */
export const CAPTION_LINE_HEIGHT = 1.3;
/** The average width of a character of running text, in em (Inter and Noto Sans Arabic are both near it). */
const CHAR_WIDTH_EM = 0.5;

export interface CaptionSegment {
  text: string;
  /** Part of the newest sentence: full colour. The rest is faded. */
  fresh: boolean;
}

/** Consecutive text by one speaker, under its name. */
export interface CaptionBlock {
  key: string;
  speakerId: string;
  segments: CaptionSegment[];
}

/** Where the last sentence of a text starts: after its last sentence end that has text after it. */
export function lastSentenceStart(text: string): number {
  let start = 0;
  for (const m of text.matchAll(/[.!?…؟]+["»”’)]*\s+/g)) {
    const end = m.index + m[0].length;
    if (end < text.length) start = end;
  }
  return start;
}

/**
 * The captions at `now`: the parts recognised within the window, then the
 * words not final yet, grouped by speaker. A part leaves the window as it
 * passes `windowMs`.
 */
export function captionBlocks(
  parts: readonly CaptionPart[],
  interim: CaptionPart | null,
  now: number,
  windowMs = CAPTION_WINDOW_MS,
): CaptionBlock[] {
  const shown = parts.filter((p) => p.text !== "" && now - p.at < windowMs);
  if (interim !== null && interim.text !== "") shown.push(interim);
  const blocks: CaptionBlock[] = [];
  shown.forEach((part, i) => {
    let block = blocks[blocks.length - 1];
    if (block === undefined || block.speakerId !== part.speakerId) {
      block = { key: `${part.at}-${part.speakerId}`, speakerId: part.speakerId, segments: [] };
      blocks.push(block);
    }
    const lead = block.segments.length > 0 ? " " : "";
    if (i < shown.length - 1) {
      block.segments.push({ text: lead + part.text, fresh: false });
      return;
    }
    // The newest part: its last sentence is full colour.
    const split = lastSentenceStart(part.text);
    if (split > 0) block.segments.push({ text: lead + part.text.slice(0, split), fresh: false });
    block.segments.push({ text: (split > 0 ? "" : lead) + part.text.slice(split), fresh: true });
  });
  return blocks;
}

/** The caption text's smallest and largest size, in CSS px, for a window this tall. */
export function captionFontBounds(windowHeight: number): { min: number; max: number } {
  const min = Math.max(CAPTION_MIN_PX, (windowHeight * CAPTION_MIN_VH) / 100);
  return { min, max: Math.max(min, (windowHeight * CAPTION_MAX_VH) / 100) };
}

/**
 * The size at which a whole window of text at a normal pace fills a box this
 * big, within the bounds: the captions keep this size while the pace is
 * normal, and get smaller only when there is more text to fit.
 */
export function captionFontSize(box: { width: number; height: number }, bounds: { min: number; max: number }, windowMs = CAPTION_WINDOW_MS): number {
  const chars = (windowMs / 1000) * CAPTION_CHARS_PER_SECOND;
  const size = Math.sqrt(Math.max(0, box.width * box.height) / (chars * CHAR_WIDTH_EM * CAPTION_LINE_HEIGHT));
  return Math.floor(Math.min(bounds.max, Math.max(bounds.min, size)));
}
