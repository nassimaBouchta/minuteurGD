// Live control (SPEC.md "Screens", Admin 3, and "Admin live screen on the
// projector"). The room watches this screen: most of it is the speech, its
// clock and the phase band; the POI popups show who asked and how the speaker
// answered. In single-device mode the admin taps for everyone: every button
// sends the command on the debater's behalf, through the same checks.
import type { Command, Language, RejectionReason } from "@debate-timer/core";
import { useEffect, useState } from "react";
import { Countdown } from "../components/Countdown.tsx";
import { Name } from "../components/Name.tsx";
import { Button, Reason } from "../components/ui.tsx";
import { fill, LanguageScope, useT } from "../i18n/index.tsx";
import type { SlotId } from "../i18n/index.tsx";
import { PhaseBand } from "../live/PhaseBand.tsx";
import { liveView } from "../live/view.ts";
import type { LiveView, PopupRow } from "../live/view.ts";
import type { RoundHost } from "../round/host.ts";
import { useHostSnapshot, useNow } from "../round/useRound.ts";
import { ControlBar } from "./ControlBar.tsx";

/** How long a rejection message stays in the control bar. */
const MESSAGE_MS = 6_000;

/** `onClosed` is called once the admin has closed the round; the host is disposed by then. */
export function LiveScreen({ host, onClosed }: { host: RoundHost; onClosed: (language: Language) => void }) {
  const { authority, saved } = useHostSnapshot(host);
  const now = useNow();
  const [message, setMessage] = useState<RejectionReason | null>(null);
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

  if (state.config === null || state.closed) return null;

  const view = liveView(state, authority.log, now);
  const send = (command: Command) => setMessage(host.send(command));
  const pois = view.requests.length > 0;

  return (
    <LanguageScope language={language}>
      <div className="flex h-dvh flex-col">
        <PhaseBand view={view} />
        <div className="flex min-h-0 flex-1">
          <main className={`grid min-h-0 flex-1 gap-6 p-6 ${pois ? "grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)]" : ""}`}>
            <SpeechPanel view={view} />
            {pois && <PopupPanel view={view} send={send} />}
          </main>
        </div>
        {pois && <RequestRow view={view} send={send} />}
        <ControlBar view={view} send={send} message={message} saved={saved} />
      </div>
    </LanguageScope>
  );
}

function SpeechPanel({ view }: { view: LiveView }) {
  const t = useT();
  return (
    <section className="flex min-w-0 flex-col items-center justify-center gap-4 text-center">
      {view.slot !== null && (
        <h1 className="text-3xl font-bold" data-testid="speech">
          {t.slot[view.slot.id as SlotId]}
        </h1>
      )}
      {view.speakerName !== null && (
        <p className="text-3xl">
          <Name>{view.speakerName}</Name>
        </p>
      )}
      <Countdown ms={view.clockMs} testId="clock" className="text-[clamp(6rem,19vw,16rem)] leading-none font-bold" />
      {view.question !== null && (
        <p className="flex items-center gap-4 text-3xl font-semibold" data-testid="question">
          <span>{fill(t.live.questionFrom, { name: <Name>{view.question.askerName}</Name> })}</span>
          <Countdown ms={view.question.leftMs} className="text-5xl" />
        </p>
      )}
      {view.next !== null && (
        <p className="text-xl">
          <span className="font-semibold">{t.live.next}</span> {t.slot[view.next.slot.id as SlotId]} · <Name>{view.next.speakerName}</Name>
        </p>
      )}
      {view.pools !== null && (
        <dl className="flex flex-wrap justify-center gap-8 text-xl">
          {view.pools.map((pool) => (
            <div key={pool.side} className="flex flex-col items-center" data-testid={`pool-${pool.side}`}>
              <dt>
                {t.live.pool} · <Name>{pool.teamName}</Name>
              </dt>
              <dd>
                <Countdown ms={pool.leftMs} className="text-3xl font-bold" />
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
    <section className="flex min-h-0 flex-col gap-3 overflow-y-auto" data-testid="popups">
      <h2 className="text-2xl font-bold">{t.live.pois}</h2>
      {view.popups.length === 0 ? (
        <p className="text-lg">{t.live.noRequests}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {view.popups.map((popup) => (
            <PopupItem key={popup.askerId} popup={popup} send={send} />
          ))}
        </ol>
      )}
      {blocked !== undefined && !blocked.ok && <Reason>{t.rejection[blocked.reason]}</Reason>}
    </section>
  );
}

function PopupItem({ popup, send }: { popup: PopupRow; send: (command: Command) => void }) {
  const t = useT();
  const { askerId, answers } = popup;
  return (
    <li className="flex flex-col gap-3 rounded-xl border-2 border-ink p-3" data-testid={`popup-${askerId}`} data-status={popup.status}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xl font-semibold">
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
    <div className="flex flex-wrap items-center gap-3 border-t-2 border-ink px-4 py-2" data-testid="requests">
      <span className="font-semibold">{t.live.requestPoi}</span>
      {view.requests.map((request) => (
        <Button
          key={request.askerId}
          size="sm"
          disabled={!request.check.ok}
          onClick={() => send({ type: "REQUEST_POI", askerId: request.askerId })}
        >
          <Name>{request.name}</Name>
        </Button>
      ))}
      {blocked !== undefined && !blocked.ok && <Reason>{t.rejection[blocked.reason]}</Reason>}
    </div>
  );
}
