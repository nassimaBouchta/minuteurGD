// Deletes every recording and transcript left on the laptop, when no round
// is open (SPEC.md "Export and deletion": nothing is kept after a round). In
// the main bundle, and nothing else of the transcripts runs with it.
export const TRANSCRIPTS_DB = "debate-timer-transcripts";

export function forgetTranscripts(): void {
  try {
    indexedDB.deleteDatabase(TRANSCRIPTS_DB);
  } catch {
    // No IndexedDB here: nothing was kept either.
  }
}
