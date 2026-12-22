// Live control (SPEC.md "Screens", Admin 3, and "Admin live screen on the
// projector"). The room watches this screen: most of it is the speech, its
// clock and the phase band; the POI popups show who asked and how the speaker
// answered. In single-device mode the admin taps for everyone: every button
// sends the command on the debater's behalf, through the same checks.
import { canUpdateConfig } from "@debate-timer/core";
import type { Command, Language, RejectionReason } from "@debate-timer/core";
import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Countdown } from "../components/Countdown.tsx";
import { Name } from "../components/Name.tsx";
import { Button, Reason } from "../components/ui.tsx";
import { LanguageScope, useT } from "../i18n/index.tsx";
import type { SlotId } from "../i18n/index.tsx";
import { PhaseBand } from "../live/PhaseBand.tsx";
import { liveView } from "../live/view.ts";
import type { LiveView, PopupRow } from "../live/view.ts";
import type { RoundHost } from "../round/host.ts";
import { useHostSnapshot, useNow } from "../round/useRound.ts";
import { ControlBar } from "./ControlBar.tsx";
import type { Panel } from "./ControlBar.tsx";
import { EventLog } from "./EventLog.tsx";
import { SettingsPanel } from "./SettingsPanel.tsx";

/** How long a rejection message stays in the control bar. */
const MESSAGE_MS = 6_000;

/** The clock's bold tabular digit and colon in the bundled Inter, in em (measured): "17:00" is 2.85 em wide. */
const DIGIT_EM = 0.647;
const COLON_EM = 0.269;
const emWidth = (time: string) => [...time].reduce((width, c) => width + (c === ":" ? COLON_EM : DIGIT_EM), 0);

/** `onClosed` is called once the admin has closed the round; the host is disposed by then. */
export function LiveScreen({ host, onClosed }: { host: RoundHost; onClosed: (language: Language) => void }) {
  const { authority, saved } = useHostSnapshot(host);
  const now = useNow();
  const [message, setMessage] = useState<RejectionReason | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  const { state } = authority;
  const language = state.config?.language ?? "en";

  useEffect(() => {
    if (!state.closed) return;
    host.dispose(); // its last write, deleting the stored log, still runs
    onClosed(language);
  }, [state.closed, language, onClosed, host]);

  useEffect(() => {
    if (message === null) return;
    const id = setTimeout(() => setMessage(null), MESSAGE_MS);
    return () => clearTimeout(id);
  }, [message]);

  const config = state.config;
  if (config === null || state.closed) return null;

  const view = liveView(authority, now);
  const send = (command: Command) => setMessage(host.send(command));
  const popups = view.popups.length > 0;
  const settings = canUpdateConfig(state, now, config);
  // Settings close once they can no longer change (the round has finished).
  const shown: Panel = panel === "settings" && !settings.ok ? null : panel;

  return (
    <LanguageScope language={language}>
      {/* Four rows (styles.css, "live"): the band, the content, the Request POI row, the control bar. */}
      <div className="live">
        <PhaseBand view={view} />
        <div className="live-content" data-zone="content" data-panel={shown ?? undefined} data-popups={popups ? "" : undefined}>
          <main className="live-main" data-zone="main">
            {/* The POIs sit beside the speech, or below it in a tall or narrow area, only while there are some. */}
            <div className="live-stage" data-popups={popups ? "" : undefined}>
              <SpeechPanel view={view} />
              {popups && <PopupPanel view={view} send={send} />}
            </div>
          </main>
          {shown !== null && (
            <aside className="live-panel" data-zone="panel" data-testid={`panel-${shown}`}>
              {shown === "log" ? (
                <EventLog log={authority.log} config={config} onClose={closePanel} />
              ) : (
                <SettingsPanel host={host} state={state} config={config} now={now} onDone={closePanel} />
              )}
            </aside>
          )}
        </div>
        {view.requests.length > 0 && <RequestRow view={view} send={send} />}
        <ControlBar
          view={view}
          send={send}
          message={message}
          saved={saved}
          settings={settings}
          panel={shown}
          onPanel={setPanel}
        />
      </div>
    </LanguageScope>
  );
}

function SpeechPanel({ view }: { view: LiveView }) {
  const t = useT();
  return (
    <section className="live-speech">
      {view.slot !== null && (
        <h1 className="live-label" data-testid="speech">
          {t.slot[view.slot.id as SlotId]}
        </h1>
      )}
      {view.speakerName !== null && (
        <p className="live-speaker" data-testid="speaker">
          <Name>{view.speakerName}</Name>
        </p>
      )}
      <div className="live-clock-cell" data-zone="clock" style={{ "--clock-em": emWidth(view.clockWidest) } as CSSProperties}>
        <Countdown ms={view.clockMs} testId="clock" className="live-clock" />
      </div>
      {view.next !== null && (
        <p className="live-next">
          <span className="font-semibold">{t.live.next}</span> {t.slot[view.next.slot.id as SlotId]} · <Name>{view.next.speakerName}</Name>
        </p>
      )}
      {view.pools !== null && (
        <dl className="live-pools">
          {view.pools.map((pool) => (
            <div key={pool.side} className="flex flex-col items-center" data-testid={`pool-${pool.side}`}>
              <dt>
                {t.side[pool.side]} · <Name>{pool.teamName}</Name>
              </dt>
              <dd>
                <Countdown ms={pool.leftMs} className="text-[1.5em] font-bold" />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function PopupPanel({ view, send }: { view: LiveView; send: (command: Command) => void }) {
  const t = useT();
  const blocked = view.popups.find((popup) => !popup.answers.accept.ok)?.answers.accept;
  return (
    <section className="live-popups" data-testid="popups">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1" data-testid="popups-heading">
        <h2 className="text-[clamp(1.125rem,3.5cqmin,1.75rem)] font-bold">{t.live.pois}</h2>
        {blocked !== undefined && !blocked.ok && <Reason>{t.rejection[blocked.reason]}</Reason>}
      </div>
      <ol className="live-popup-list">
        {view.popups.map((popup) => (
          <PopupItem key={popup.askerId} popup={popup} send={send} />
        ))}
      </ol>
    </section>
  );
}

function PopupItem({ popup, send }: { popup: PopupRow; send: (command: Command) => void }) {
  const t = useT();
  const { askerId, answers } = popup;
  return (
    <li className="flex flex-col gap-3 rounded-xl border-2 border-ink p-3" data-testid={`popup-${askerId}`} data-status={popup.status}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 text-[clamp(1.125rem,3.5cqmin,1.5rem)] font-semibold">
          <Name>{popup.name}</Name>
        </span>
        <span className={`rounded-md px-2 py-0.5 font-semibold ${popup.status === "later" ? "bg-accent" : "border-2 border-ink"}`}>
          {t.poiStatus[popup.status]}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="accept" disabled={!answers.accept.ok} onClick={() => send({ type: "ACCEPT_POI", askerId })}>
          {t.live.accept}
        </Button>
        {popup.status === "pending" && (
          <Button variant="later" disabled={!answers.later.ok} onClick={() => send({ type: "LATER_POI", askerId })}>
            {t.live.later}
          </Button>
        )}
        <Button variant="decline" disabled={!answers.decline.ok} onClick={() => send({ type: "DECLINE_POI", askerId })}>
          {t.live.decline}
        </Button>
        <Button onClick={() => send({ type: "WITHDRAW_POI", askerId })}>{t.live.withdraw}</Button>
      </div>
    </li>
  );
}

/** One Request POI button per opponent, as if they had tapped it on their phone. */
function RequestRow({ view, send }: { view: LiveView; send: (command: Command) => void }) {
  const t = useT();
  // Every opponent gets the same answer from canRequest at a given moment.
  const blocked = view.requests.find((request) => !request.check.ok)?.check;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t-2 border-ink px-4 py-2 max-md:gap-x-2 max-md:px-2" data-testid="requests" data-zone="requests">
      <span className="font-semibold">{t.live.requestPoi}</span>
      {/* On a phone, the opponents share one row, their names wrapping inside the buttons. */}
      <div className="flex flex-wrap gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-3">
        {view.requests.map((request) => (
          <Button
            key={request.askerId}
            size="sm"
            className="max-w-full"
            disabled={!request.check.ok}
            onClick={() => send({ type: "REQUEST_POI", askerId: request.askerId })}
          >
            <Name>{request.name}</Name>
          </Button>
        ))}
      </div>
      {blocked !== undefined && !blocked.ok && <Reason>{t.rejection[blocked.reason]}</Reason>}
    </div>
  );
}
