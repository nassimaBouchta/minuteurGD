// The full-width phase band (SPEC.md "Phase colours"). Colour is never the
// only signal: every band names its phase in words.
import { Countdown } from "../components/Countdown.tsx";
import { Name } from "../components/Name.tsx";
import { useT } from "../i18n/index.tsx";
import { BAND_CLASSES } from "./band.ts";
import type { LiveView } from "./view.ts";

export function PhaseBand({ view }: { view: LiveView }) {
  const t = useT();
  return (
    <div
      data-testid="band"
      data-band={view.band}
      className={`flex min-h-24 items-center justify-between gap-6 border-8 px-8 py-3 ${BAND_CLASSES[view.band]}`}
    >
      <span className={`font-bold ${view.band === "paused" ? "text-6xl" : "text-4xl"}`}>{t.band[view.band]}</span>
      <span className="flex items-center gap-4 text-3xl font-semibold">
        {view.band === "safe" && <Countdown ms={view.safeLeftMs} testId="safe-left" />}
        {view.band === "question" && view.question !== null && (
          <>
            <Name>{view.question.askerName}</Name>
            <Countdown ms={view.question.leftMs} />
          </>
        )}
        {view.band === "waiting" && view.speakerName !== null && (
          <>
            <Name>{view.speakerName}</Name>
            <Countdown ms={view.clockMs} />
          </>
        )}
      </span>
    </div>
  );
}
