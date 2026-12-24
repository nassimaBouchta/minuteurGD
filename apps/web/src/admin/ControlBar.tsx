// The admin's controls: a slim, quiet bar along the bottom edge, so it does
// not pull the room's attention (SPEC.md "Admin live screen on the projector").
// Confirmations appear inline here, never as a dialog over the clock.
//
// Three groups in reading order: the frequent actions, the panels, then, at
// the inline end and apart from the rest, the actions that end something (End
// speech, Close round), each confirmed. On a phone held upright those take a
// row of their own, below a line. On a short screen the bar keeps one row, so
// the content keeps its height: the frequent actions and the panels scroll
// sideways, and End speech and Close round stay fixed at the end, after the
// line. They never need a scroll to reach, and neither does a confirmation.
// Only logical properties and the order of the elements place them, so an
// Arabic screen mirrors the bar by itself.
import type { Check, Command, RejectionReason } from "@debate-timer/core";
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
  /** Whether the settings can change (not once the round is finished). */
  settings: Check;
  panel: Panel;
  onPanel: (panel: Panel) => void;
  /** The round records, or has recorded: the Transcript button joins the panels, and Close round warns that the transcript goes too. */
  transcript: boolean;
}

export type Panel = "settings" | "log" | "transcript" | null;

type Confirm = "end" | "close" | null;

export function ControlBar({ view, send, message, saved, settings, panel, onPanel, transcript }: ControlBarProps) {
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
  // Its padding leaves room for the focus ring inside the scrolling area.
  const scroller =
    "contents short:-my-1.5 short:flex short:min-w-0 short:flex-1 short:items-center short:gap-x-6 short:overflow-x-auto short:p-1.5";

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
          <Button size="sm" disabled={!view.undo.ok} onClick={() => send({ type: "UNDO" })}>
            {t.controls.undo}
          </Button>
          {!view.undo.ok && <Reason>{t.rejection[view.undo.reason]}</Reason>}
        </div>

        <div className={group}>
          <Button
            size="sm"
            disabled={!settings.ok}
            aria-pressed={panel === "settings"}
            onClick={() => onPanel(panel === "settings" ? null : "settings")}
          >
            {t.controls.settings}
          </Button>
          {!settings.ok && <Reason>{t.rejection[settings.reason]}</Reason>}
          <Button size="sm" aria-pressed={panel === "log"} onClick={() => onPanel(panel === "log" ? null : "log")}>
            {t.controls.log}
          </Button>
          {transcript && (
            <Button size="sm" aria-pressed={panel === "transcript"} onClick={() => onPanel(panel === "transcript" ? null : "transcript")}>
              {t.controls.transcript}
            </Button>
          )}
        </div>
      </div>

      {/* Never in the part that scrolls: on a short screen it may narrow its message, never End speech or Close round. */}
      <div className="ms-auto flex flex-wrap items-center justify-end gap-x-6 gap-y-2 phone:basis-full short:min-w-0 short:flex-nowrap">
        {message !== null && (
          <span role="status" className="min-w-0 font-semibold">
            {t.rejection[message]}
          </span>
        )}
        {!saved && <FieldError>{t.live.storageFailed}</FieldError>}
        {/* Ending: apart from the frequent actions, after a line, and each confirmed. */}
        <div
          className={`${group} justify-end border-ink wide-or-short:border-s-2 wide-or-short:ps-4 md:ps-6 phone:basis-full phone:border-t-2 phone:pt-4`}
          data-testid="ending"
        >
          {view.running && (
            <Button size="sm" onClick={() => setConfirm("end")}>
              {t.controls.end}
            </Button>
          )}
          <Button size="sm" onClick={() => setConfirm("close")}>
            {t.controls.closeRound}
          </Button>
        </div>
      </div>
    </footer>
  );
}
