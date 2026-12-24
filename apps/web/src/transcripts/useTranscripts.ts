// Starts the transcripts for a round that records (SPEC.md "Transcripts"),
// loading their code on demand. Part of the main bundle, and small: with
// Record and transcribe off, nothing is imported and nothing runs. Once a
// round has recorded, its transcript stays reachable until the round closes,
// even if recording is turned off.
import type { RoundEvent } from "@debate-timer/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { RoundHost } from "../round/host.ts";
import type { TranscriptController, TranscriptSnapshot } from "./controller.ts";
import type { CaptionController } from "./liveCaptions.ts";

export type TranscriptsModule = typeof import("./lab.ts");

export interface Transcripts {
  lab: TranscriptsModule;
  controller: TranscriptController;
  /** Live captions from the browser's speech recognition; null if they could not start (Whisper's captions then). */
  captions: CaptionController | null;
}

/** Whether the round has had Record and transcribe on at any point: its transcript is kept until it closes. */
export function hasRecorded(log: readonly RoundEvent[]): boolean {
  return log.some((event) => (event.type === "ROUND_CREATED" || event.type === "CONFIG_UPDATED") && event.config.recording === true);
}

export function useTranscripts(host: RoundHost, active: boolean): { transcripts: Transcripts | null; failed: boolean } {
  const [state, setState] = useState<{ transcripts: Transcripts | null; failed: boolean }>({ transcripts: null, failed: false });
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let controller: TranscriptController | null = null;
    let captions: CaptionController | null = null;
    import("./lab.ts").then(
      (lab) => {
        if (cancelled) return;
        try {
          controller = lab.startTranscripts(host);
        } catch {
          setState({ transcripts: null, failed: true });
          return;
        }
        try {
          captions = lab.startCaptions(host);
        } catch {
          captions = null;
        }
        setState({ transcripts: { lab, controller, captions }, failed: false });
      },
      () => cancelled || setState({ transcripts: null, failed: true }),
    );
    return () => {
      cancelled = true;
      controller?.dispose();
      captions?.dispose();
      setState({ transcripts: null, failed: false });
    };
  }, [host, active]);
  return state;
}

const NO_SNAPSHOT = () => null;
const NO_SUBSCRIBE = () => () => undefined;

/** The controller's snapshot, or null before it has started. */
export function useTranscriptSnapshot(controller: TranscriptController | null): TranscriptSnapshot | null {
  return useSyncExternalStore(controller?.subscribe ?? NO_SUBSCRIBE, controller?.getSnapshot ?? NO_SNAPSHOT);
}
