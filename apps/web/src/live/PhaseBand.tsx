// The full-width phase band (SPEC.md "Phase colours"). Colour is never the
// only signal: every band names its phase in words. It is the one place for
// the phase's own countdown: safe time, and question time with who asks.
import { Countdown } from "../components/Countdown.tsx";
import { Name } from "../components/Name.tsx";
import { useT } from "../i18n/index.tsx";
import { BAND_CLASSES } from "./band.ts";
import type { LiveView } from "./view.ts";

/**
 * The recording indicator (SPEC.md "Consent and the recording indicator"):
 * capturing while a speech runs, on between speeches and while paused, or
 * failed with its reason. In the band's text colour, in words.
 */
export type RecordingIndicator = { kind: "capturing" } | { kind: "on" } | { kind: "failed"; text: string };

export function PhaseBand({ view, recording = null }: { view: LiveView; recording?: RecordingIndicator | null }) {
  const t = useT();
  return (
    <div data-testid="band" data-zone="band" data-band={view.band} className={`live-band ${BAND_CLASSES[view.band]}`}>
      <span className="live-band-label">{t.band[view.band]}</span>
      <span className="live-band-detail">
        {view.band === "safe" && <Countdown ms={view.safeLeftMs} testId="safe-left" />}
        {view.band === "question" && view.question !== null && (
          <>
            <Name>{view.question.askerName}</Name>
            <Countdown ms={view.question.leftMs} testId="question-left" />
          </>
        )}
        {view.band === "waiting" && view.speakerName !== null && (
          <>
            <Name>{view.speakerName}</Name>
            <Countdown ms={view.clockMs} />
          </>
        )}
        {/* At the end of the detail, so on a narrow screen it shares the countdown's line rather than adding one. */}
        {recording !== null && (
          <span className="live-band-recording" data-testid="recording" data-recording={recording.kind} role="status">
            {recording.kind === "capturing" && <span className="live-band-dot" aria-hidden="true" />}
            {recording.kind === "capturing" ? t.recording.capturing : recording.kind === "on" ? t.recording.on : recording.text}
          </span>
        )}
      </span>
    </div>
  );
}
