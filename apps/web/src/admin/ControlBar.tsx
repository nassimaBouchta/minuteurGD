// The admin's controls: a slim, quiet bar along the bottom edge, so it does
// not pull the room's attention (SPEC.md "Admin live screen on the projector").
// Confirmations appear inline here, never as a dialog over the clock.
//
// Three groups in reading order: the frequent actions, the panels (the
// transcript, while the round records), then, at the inline end and apart
// from the rest, the actions that end something (End speech, Close round),
// each confirmed, and last, in the corner, the settings: a gear, whose panel
// also leads to the event log. A panel's button opens and closes it, and is
// filled while its panel is open. On a phone held upright the ending actions
// and the gear take a row of their own, below a line. On a short screen the
// bar keeps one row, so the content keeps its height: the frequent actions
// and the panels scroll sideways, and End speech, Close round and the gear
// stay fixed at the end, after the line. They never need a scroll to reach,
// and neither does a confirmation. Only logical properties and the order of
// the elements place them, so an Arabic screen mirrors the bar by itself.
import type { Command, RejectionReason } from "@debate-timer/core";
import { useEffect, useState } from "react";
import { Button, FieldError, Reason } from "../components/ui.tsx";
import { useT } from "../i18n/index.tsx";
import type { LiveView } from "../live/view.ts";

export interface ControlBarProps {
  view: LiveView;
  send: (command: Command) => void;
  /** The last command's rejection, if any. */
  message: RejectionReason | null;
  saved: boolean;
  panel: Panel;
  onPanel: (panel: Panel) => void;
  /** The round records, or has recorded: the Transcript button joins the panels, and Close round warns that the transcript goes too. */
  transcript: boolean;
}

export type Panel = "settings" | "log" | "transcript" | null;

type Confirm = "end" | "close" | null;

/** The usual gear, drawn in the text's colour: a ring and eight teeth. */
function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1.6em" height="1.6em" fill="none" stroke="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="8.6" strokeWidth="3.4" strokeDasharray="3.38 3.38" />
      <circle cx="12" cy="12" r="5.4" strokeWidth="3" />
    </svg>
  );
}

export function ControlBar({ view, send, message, saved, panel, onPanel, transcript }: ControlBarProps) {
  const t = useT();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const slotId = view.slot?.id;
  const paused = view.phase.paused;

  // A speech that ends on its own (0:00) no longer needs its End confirmed.
  useEffect(() => {
    if (!view.running) setConfirm((c) => (c === "end" ? null : c));
  }, [view.running]);

  // When the bar wraps on a wider screen, End speech and Close round stay a full 24 px below the row above (on a phone they have their own row).
  const bar =
    "flex min-h-14 flex-wrap items-center gap-x-10 gap-y-2 border-t-2 border-ink bg-bg px-4 py-2 sm:gap-y-6 max-md:gap-x-6 max-md:px-2 max-sm:gap-x-3 short:flex-nowrap";
  const group = "flex flex-wrap items-center gap-2 md:gap-3 short:shrink-0 short:flex-nowrap";
  // Only on a short screen: the part that scrolls sideways. Elsewhere its groups sit in the bar as if it were not there.
  // Its padding leaves room for the focus ring inside the scrolling area. It keeps room for its widest button (Transcription in
  // French), so on a narrow short bar End speech and Close round give way first, by wrapping their labels.
  const scroller =
    "contents short:-my-1.5 short:flex short:min-w-40 short:flex-1 short:items-center short:gap-x-6 short:overflow-x-auto short:p-1.5";

  if (confirm !== null) {
    const ending = confirm === "end";
    return (
      <footer className={bar} data-testid="controls" data-zone="controls">
        {/* On a short screen the question wraps, so the buttons stay in view. */}
        <span className="min-w-0 font-semibold">{ending ? t.controls.confirmEnd : transcript ? t.controls.confirmCloseTranscript : t.controls.confirmClose}</span>
        <div className={`${group} shrink-0`} data-testid="confirm">
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setConfirm(null);
              if (!ending) send({ type: "CLOSE_ROUND" });
              else if (slotId !== undefined) send({ type: "END_SPEECH", slotId });
            }}
          >
            {ending ? t.controls.end : t.controls.closeRound}
          </Button>
          <Button size="sm" onClick={() => setConfirm(null)}>
            {t.controls.cancel}
          </Button>
        </div>
      </footer>
    );
  }

  return (
    <footer className={bar} data-testid="controls" data-zone="controls">
      <div className={scroller}>
        <div className={group}>
          {view.start !== null && slotId !== undefined && (
            <>
              <Button size="sm" variant="primary" disabled={!view.start.ok} onClick={() => send({ type: "START_SPEECH", slotId })}>
                {t.controls.start}
              </Button>
              {!view.start.ok && <Reason>{t.rejection[view.start.reason]}</Reason>}
            </>
          )}
          {view.running && (
            <Button size="sm" onClick={() => send({ type: paused ? "RESUME" : "PAUSE" })}>
              {paused ? t.controls.resume : t.controls.pause}
            </Button>
          )}
          {/* No reason beside a disabled Undo: the disabled button is enough (decided with the owner). */}
          <Button size="sm" disabled={!view.undo.ok} onClick={() => send({ type: "UNDO" })}>
            {t.controls.undo}
          </Button>
        </div>

        {transcript && (
          <div className={group}>
            <Button
              size="sm"
              variant={panel === "transcript" ? "primary" : "secondary"}
              aria-pressed={panel === "transcript"}
              onClick={() => onPanel(panel === "transcript" ? null : "transcript")}
            >
              {t.controls.transcript}
            </Button>
          </div>
        )}
      </div>

      {/* Never in the part that scrolls: on a short screen it may narrow its message, never End speech, Close round or the gear. */}
      <div className="ms-auto flex flex-wrap items-center justify-end gap-x-6 gap-y-2 phone:basis-full short:min-w-0 short:flex-nowrap">
        {message !== null && (
          <span role="status" className="min-w-0 font-semibold">
            {t.rejection[message]}
          </span>
        )}
        {!saved && <FieldError>{t.live.storageFailed}</FieldError>}
        <div className="flex min-w-0 items-center justify-end gap-x-8 max-md:gap-x-6 phone:basis-full phone:border-t-2 phone:border-ink phone:pt-4">
          {/* Ending: apart from the frequent actions, after a line, and each confirmed. One row with the gear: where it is tight
              (French on a narrow phone or a short, narrow bar), a label wraps inside its button rather than taking a row. */}
          <div
            className="flex min-w-0 items-center justify-end gap-2 border-ink md:gap-3 wide-or-short:border-s-2 wide-or-short:ps-4 md:ps-6"
            data-testid="ending"
          >
            {view.running && (
              <Button size="sm" className="text-center leading-tight" onClick={() => setConfirm("end")}>
                {t.controls.end}
              </Button>
            )}
            <Button size="sm" className="text-center leading-tight" onClick={() => setConfirm("close")}>
              {t.controls.closeRound}
            </Button>
          </div>
          {/* The settings, in the corner, 32 px clear of Close round (24 px on a narrow screen), never shrunk; their panel leads to the event log too. */}
          <Button
            size="icon"
            variant={panel === "settings" || panel === "log" ? "primary" : "secondary"}
            className="shrink-0"
            aria-label={t.controls.settings}
            title={t.controls.settings}
            aria-pressed={panel === "settings" || panel === "log"}
            onClick={() => onPanel(panel === "settings" || panel === "log" ? null : "settings")}
            data-testid="settings-button"
          >
            <GearIcon />
          </Button>
        </div>
      </div>
    </footer>
  );
}
