// Transcripts, loaded only while Record and transcribe is on (SPEC.md
// "Transcripts"): LiveScreen imports this module on demand, so with the switch
// off none of this code runs and the microphone is never asked for.
import type { RoundSource, TranscriptController } from "./controller.ts";
import { createTranscripts } from "./controller.ts";
import { browserRetrySignal, browserWakeLock, indexedDbTranscriptStore, loadAccessCode, openMicrophone, transcribeOverHttp } from "./browser.ts";

export { TranscriptPanel } from "./TranscriptPanel.tsx";

export function startTranscripts(round: RoundSource): TranscriptController {
  return createTranscripts(round, {
    now: () => Date.now(),
    setTimer(delayMs, fn) {
      const id = setTimeout(fn, delayMs);
      return () => clearTimeout(id);
    },
    openMicrophone,
    transcribe: transcribeOverHttp,
    store: indexedDbTranscriptStore(),
    accessCode: loadAccessCode,
    onRetrySignal: browserRetrySignal,
    wakeLock: browserWakeLock(),
  });
}
