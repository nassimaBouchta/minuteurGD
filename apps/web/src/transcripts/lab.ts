// Transcripts, loaded only while Record and transcribe is on (SPEC.md
// "Transcripts"): LiveScreen imports this module on demand, so with the switch
// off none of this code runs and the microphone is never asked for.
import type { RoundSource, TranscriptController } from "./controller.ts";
import { createTranscripts } from "./controller.ts";
import type { CaptionController } from "./liveCaptions.ts";
import { createLiveCaptions } from "./liveCaptions.ts";
import {
  browserRecognition,
  browserRetrySignal,
  browserWakeLock,
  indexedDbTranscriptStore,
  loadAccessCode,
  openMicrophone,
  transcribeOverHttp,
} from "./browser.ts";

export { TranscriptPanel } from "./TranscriptPanel.tsx";

const now = () => Date.now();
function setTimer(delayMs: number, fn: () => void) {
  const id = setTimeout(fn, delayMs);
  return () => clearTimeout(id);
}

export function startTranscripts(round: RoundSource): TranscriptController {
  return createTranscripts(round, {
    now,
    setTimer,
    openMicrophone,
    transcribe: transcribeOverHttp,
    store: indexedDbTranscriptStore(),
    accessCode: loadAccessCode,
    onRetrySignal: browserRetrySignal,
    wakeLock: browserWakeLock(),
  });
}

/** Live captions from the browser's speech recognition (the lab's experiment): captions only, never saved. */
export function startCaptions(round: RoundSource): CaptionController {
  return createLiveCaptions(round, { createRecognition: browserRecognition(), now, setTimer });
}
