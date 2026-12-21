// The admin's controls: a slim, quiet bar along the bottom edge, so it does
// not pull the room's attention (SPEC.md "Admin live screen on the projector").
// Confirmations appear inline here, never as a dialog over the clock.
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
}

export type Panel = "settings" | "log" | null;

type Confirm = "end" | "close" | null;

export function ControlBar({ view, send, message, saved, settings, panel, onPanel }: ControlBarProps) {
  const t = useT();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const slotId = view.slot?.id;
  const paused = view.phase.paused;

  // A speech that ends on its own (0:00) no longer needs its End confirmed.
  useEffect(() => {
    if (!view.running) setConfirm((c) => (c === "end" ? null : c));
  }, [view.running]);

  const bar = "flex min-h-14 flex-wrap items-center gap-3 border-t-2 border-ink bg-bg px-4 py-2";

  if (confirm !== null) {
    const ending = confirm === "end";
    return (
      <footer className={bar} data-testid="controls" data-zone="controls">
        <span className="font-semibold">{ending ? t.controls.confirmEnd : t.controls.confirmClose}</span>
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
      </footer>
    );
  }

  return (
    <footer className={bar} data-testid="controls" data-zone="controls">
      {view.start !== null && slotId !== undefined && (
        <>
          <Button size="sm" variant="primary" disabled={!view.start.ok} onClick={() => send({ type: "START_SPEECH", slotId })}>
            {t.controls.start}
          </Button>
          {!view.start.ok && <Reason>{t.rejection[view.start.reason]}</Reason>}
        </>
      )}
      {view.running && (
        <>
          <Button size="sm" onClick={() => setConfirm("end")}>
            {t.controls.end}
          </Button>
          <Button size="sm" onClick={() => send({ type: paused ? "RESUME" : "PAUSE" })}>
            {paused ? t.controls.resume : t.controls.pause}
          </Button>
        </>
      )}
      <Button size="sm" disabled={!view.undo.ok} onClick={() => send({ type: "UNDO" })}>
        {t.controls.undo}
      </Button>
      {!view.undo.ok && <Reason>{t.rejection[view.undo.reason]}</Reason>}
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

      <span className="flex-1" />
      {message !== null && (
        <span role="status" className="font-semibold">
          {t.rejection[message]}
        </span>
      )}
      {!saved && <FieldError>{t.live.storageFailed}</FieldError>}
      <Button size="sm" onClick={() => setConfirm("close")}>
        {t.controls.closeRound}
      </Button>
    </footer>
  );
}
