// The event log (SPEC.md "Admin live screen on the projector"): hidden by
// default, opened from the settings panel, in its place, with a way back to
// the settings. Undone events stay in the log, struck through.
import { ADMIN, AUTO, cancelledVersions } from "@debate-timer/core";
import type { DebateConfig, RoundEvent } from "@debate-timer/core";
import { memo } from "react";
import { Name } from "../components/Name.tsx";
import { Button } from "../components/ui.tsx";
import { formatTimeOfDay } from "../format.ts";
import { useT } from "../i18n/index.tsx";
import type { Messages, SlotId } from "../i18n/index.tsx";
import { speakerName } from "../live/view.ts";

/** What the event was about: the speech, or the debater. */
function detail(event: RoundEvent, config: DebateConfig, t: Messages) {
  switch (event.type) {
    case "SPEECH_STARTED":
    case "SPEECH_ENDED":
      return t.slot[event.slotId as SlotId] ?? event.slotId;
    case "POI_REQUESTED":
    case "POI_WITHDRAWN":
    case "POI_DECLINED":
    case "POI_LATER":
    case "POI_ACCEPTED":
      return <Name>{speakerName(config, event.askerId)}</Name>;
    case "NAME_CLAIMED":
    case "CLAIM_RELEASED":
      return <Name>{speakerName(config, event.speakerId)}</Name>;
    default:
      return null;
  }
}

/** Renders only when the log changes, not on every frame. */
export const EventLog = memo(function EventLog({
  log,
  config,
  onBack,
}: {
  log: readonly RoundEvent[];
  config: DebateConfig;
  /** Back to the settings, where the log was opened from. */
  onBack: () => void;
}) {
  const t = useT();
  const cancelled = cancelledVersions(log);
  const actor = (by: string) => (by === ADMIN ? t.actor.admin : by === AUTO ? t.actor.auto : <Name>{speakerName(config, by)}</Name>);
  return (
    <section className="flex flex-col gap-3 p-4" data-testid="event-log">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t.log.title}</h2>
        <Button size="sm" onClick={onBack} data-testid="back-to-settings">
          {t.controls.backToSettings}
        </Button>
      </div>
      <ol className="flex flex-col">
        {[...log].reverse().map((event) => {
          const undone = cancelled.has(event.version);
          const about = detail(event, config, t);
          return (
            <li
              key={event.version}
              data-version={event.version}
              data-undone={undone || undefined}
              className={`grid grid-cols-[3rem_5.5rem_1fr] gap-2 border-b border-ink/30 py-1.5 text-sm ${undone ? "text-ink/60" : ""}`}
            >
              <span dir="ltr" className="tabular-nums">
                {event.version}
              </span>
              <span dir="ltr" className="tabular-nums">
                {formatTimeOfDay(event.at)}
              </span>
              <span className="flex flex-wrap gap-x-2">
                <span className={`font-semibold ${undone ? "line-through" : ""}`}>{t.event[event.type]}</span>
                {about !== null && <span className={undone ? "line-through" : ""}>{about}</span>}
                <span>· {actor(event.by)}</span>
                {undone && <span className="font-semibold">{t.log.undone}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
});
