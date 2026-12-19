// The phase band (SPEC.md "Phase colours"): which band a phase shows, and its colours.
import type { PhaseInfo } from "@debate-timer/core";

/** The bands of SPEC.md "Phase colours". Each also names its phase in words. */
export type BandKind = "waiting" | "protected" | "open" | "safe" | "question" | "noPois" | "paused" | "finished";

export function bandOf(info: PhaseInfo): BandKind {
  if (info.paused) return "paused";
  switch (info.phase) {
    case "waiting":
      return "waiting";
    case "openingProtected":
    case "closingProtected":
      return "protected";
    case "open":
      return info.safe ? "safe" : "open";
    case "question":
      return "question";
    case "noPois":
      return "noPois";
    case "finished":
      return "finished";
  }
}

/**
 * Background, text and border per band. Every band has the same border width,
 * so switching bands never moves the layout; a band "without a border" draws
 * it in its own background colour.
 */
export const BAND_CLASSES: Record<BandKind, string> = {
  protected: "bg-ink text-on-ink border-ink",
  open: "bg-bg text-ink border-ink",
  safe: "bg-accent-soft text-ink border-accent-soft",
  question: "bg-accent text-ink border-accent",
  noPois: "bg-ink text-on-ink border-ink",
  waiting: "bg-bg text-ink/60 border-bg",
  paused: "bg-bg text-ink border-ink border-dashed",
  finished: "bg-ink text-on-ink border-ink",
};
