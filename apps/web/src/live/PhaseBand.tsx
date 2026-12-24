// The full-width phase band (SPEC.md "Phase colours"). Colour is never the
// only signal: every band names its phase in words. It is the one place for
// the phase's own countdown: safe time, and question time with who asks.
import { Countdown } from "../components/Countdown.tsx";
import { Name } from "../components/Name.tsx";
import { useT } from "../i18n/index.tsx";
import { BAND_CLASSES } from "./band.ts";
import type { LiveView } from "./view.ts";

/** `panelTitle`: the open panel's title, where that panel shows it in the band (the transcript, in the lab), at its inline end. */
export function PhaseBand({ view, panelTitle = null }: { view: LiveView; panelTitle?: string | null }) {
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
        {panelTitle !== null && (
          <span className="live-band-panel" data-testid="band-panel-title">
            {panelTitle}
          </span>
        )}
      </span>
    </div>
  );
}
