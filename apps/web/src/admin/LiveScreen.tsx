// Live control (SPEC.md "Screens", Admin 3, and "Admin live screen on the
// projector"). The room watches this screen: most of it is the speech, its
// clock and the phase band; the POI popups show who asked and how the speaker
// answered. In single-device mode the admin taps for everyone: every button
// sends the command on the debater's behalf, through the same checks.
import { canUpdateConfig } from "@debate-timer/core";
import type { Authority, Command, DebateConfig, Language, RejectionReason } from "@debate-timer/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Countdown } from "../components/Countdown.tsx";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import { Name } from "../components/Name.tsx";
import { Button, Reason } from "../components/ui.tsx";
import { LanguageScope, MESSAGES, useT } from "../i18n/index.tsx";
import type { Messages, SlotId } from "../i18n/index.tsx";
import { PhaseBand } from "../live/PhaseBand.tsx";
import type { RecordingIndicator } from "../live/PhaseBand.tsx";
import { liveView } from "../live/view.ts";
import type { LiveView, PopupRow } from "../live/view.ts";
import type { RoundHost } from "../round/host.ts";
import { useHostSnapshot, useNow } from "../round/useRound.ts";
import type { TranscriptSnapshot } from "../transcripts/controller.ts";
import { hasRecorded, useTranscripts, useTranscriptSnapshot } from "../transcripts/useTranscripts.ts";
import type { Transcripts } from "../transcripts/useTranscripts.ts";
import { ControlBar } from "./ControlBar.tsx";
import type { Panel } from "./ControlBar.tsx";
import { EventLog } from "./EventLog.tsx";
import { SettingsPanel } from "./SettingsPanel.tsx";

/** How long a rejection message stays in the control bar. */
const MESSAGE_MS = 6_000;

/** The clock's bold tabular digit and colon in the bundled Inter, in em (measured): "17:00" is 2.85 em wide. The layout keeps room for the widest time of the round. */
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
  // Transcripts load only once the round records (SPEC.md "Transcripts"), and stay until it closes.
  const recorded = useMemo(() => hasRecorded(authority.log), [authority.log]);
  const { transcripts, failed: transcriptsFailed } = useTranscripts(host, recorded && !state.closed);
  const transcriptState = useTranscriptSnapshot(transcripts?.controller ?? null);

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

  const slot = { "data-popups": popups ? "" : undefined, "data-panel": shown ?? undefined };
  const recording = config.recording ? recordingIndicator(view, transcriptState, transcriptsFailed, MESSAGES[language]) : null;

  return (
    <LanguageScope language={language}>
      {/* Four rows (styles.css, "live"): the band, the content, the Request POI row, the control bar. */}
      <div className="live" style={{ "--clock-em": emWidth(view.clockWidest) } as CSSProperties}>
        <PhaseBand view={view} recording={recording} />
        <div className="live-content" data-zone="content">
          <div className="live-layout" {...slot}>
            <main className="live-main" data-zone="main">
              <SpeechPanel view={view} />
            </main>
            {/* The panel slot, beside the speech or below it: the POIs while there are some, then the open panel. */}
            <div className="live-slot" data-zone="slot" {...slot}>
              {popups && <PopupPanel view={view} send={send} />}
              {shown !== null && (
                <aside className="live-panel" data-zone="panel" data-testid={`panel-${shown}`}>
                  {shown === "log" && <EventLog log={authority.log} config={config} onClose={closePanel} />}
                  {shown === "transcript" && (
                    <TranscriptSlot
                      transcripts={transcripts}
                      failed={transcriptsFailed}
                      log={authority.log}
                      config={config}
                      speech={state.speech?.slotId ?? null}
                      onClose={closePanel}
                    />
                  )}
                  {shown === "settings" && <SettingsPanel host={host} state={state} config={config} now={now} onDone={closePanel} />}
                </aside>
              )}
            </div>
          </div>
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
          transcript={recorded}
        />
      </div>
    </LanguageScope>
  );
}

/** The band's recording indicator: capturing only while the microphone records a running speech. */
function recordingIndicator(view: LiveView, snapshot: TranscriptSnapshot | null, failed: boolean, t: Messages): RecordingIndicator {
  if (snapshot?.micError != null) return { kind: "failed", text: t.transcript.micError[snapshot.micError] };
  if (failed) return { kind: "failed", text: t.recording.failed };
  return snapshot?.capturing === true && view.running && !view.phase.paused ? { kind: "capturing" } : { kind: "on" };
}

/**
 * The Transcript panel, from the code loaded on demand. Whatever happens in
 * it stays in it: a failure shows one line, and the round carries on.
 */
function TranscriptSlot({
  transcripts,
  failed,
  ...props
}: {
  transcripts: Transcripts | null;
  failed: boolean;
  log: Authority["log"];
  config: DebateConfig;
  speech: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const fallback = (text: string) => (
    <section className="flex flex-col items-start gap-3 p-4" data-testid="transcript">
      <h2 className="text-xl font-bold">{t.transcript.title}</h2>
      <Reason>{text}</Reason>
      <Button size="sm" onClick={props.onClose}>
        {t.controls.closePanel}
      </Button>
    </section>
  );
  if (transcripts === null) return fallback(failed ? t.transcript.problem.unavailable : t.transcript.loading);
  const { TranscriptPanel } = transcripts.lab;
  return (
    <ErrorBoundary fallback={fallback(t.transcript.problem.unavailable)}>
      <TranscriptPanel controller={transcripts.controller} captions={transcripts.captions} {...props} />
    </ErrorBoundary>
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
      <div className="live-clock-cell" data-zone="clock">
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

/**
 * Tells the content area how tall the POIs need to be, as two CSS variables:
 * --popups-first, the heading and the first popup in full, and --popups-all,
 * every popup. The panel slot always shows at least the first popup's
 * buttons in full, and the speech and the open panel take what is left
 * (styles.css).
 * They are measured because CSS cannot size a track to "the first popup" and
 * still let it change size with a transition.
 */
function usePopupHeights(askers: string) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const section = ref.current;
    const content = section?.closest("[data-zone=content]");
    if (!(section instanceof HTMLElement) || !(content instanceof HTMLElement)) return;
    const [heading, list] = section.children;
    if (heading === undefined || list === undefined) return;
    // From the popups' own heights, never from the list's, which follows the space it is given.
    const measure = () => {
      const style = getComputedStyle(section);
      const around = ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"] as const;
      const frame = around.reduce((sum, side) => sum + Number.parseFloat(style[side]), 0) + Number.parseFloat(style.rowGap);
      const top = frame + heading.getBoundingClientRect().height;
      const heights = [...list.children].map((item) => item.getBoundingClientRect().height);
      const gaps = Number.parseFloat(getComputedStyle(list).rowGap) * Math.max(0, heights.length - 1);
      content.style.setProperty("--popups-first", `${Math.ceil(top + (heights[0] ?? 0))}px`);
      content.style.setProperty("--popups-all", `${Math.ceil(top + heights.reduce((sum, height) => sum + height, 0) + gaps)}px`);
    };
    const observer = new ResizeObserver(measure);
    for (const el of [section, heading, ...list.children]) observer.observe(el);
    measure();
    return () => {
      observer.disconnect();
      content.style.removeProperty("--popups-first");
      content.style.removeProperty("--popups-all");
    };
  }, [askers]);
  return ref;
}

function PopupPanel({ view, send }: { view: LiveView; send: (command: Command) => void }) {
  const t = useT();
  const ref = usePopupHeights(view.popups.map((popup) => popup.askerId).join(" "));
  const blocked = view.popups.find((popup) => !popup.answers.accept.ok)?.answers.accept;
  return (
    <section ref={ref} className="live-popups" data-testid="popups">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1" data-testid="popups-heading">
        {/* With how many there are, since on a small screen the list may show only the first. */}
        <h2 className="text-[clamp(1.125rem,3.5cqmin,1.75rem)] font-bold">
          {t.live.pois} ({view.popups.length})
        </h2>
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
    <li
      className="flex flex-col gap-3 rounded-xl border-2 border-ink p-3 max-sm:gap-2 max-sm:p-2 short:gap-2 short:p-2"
      data-testid={`popup-${askerId}`}
      data-status={popup.status}
    >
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
  // On a narrow or short screen, one compact row whose buttons scroll sideways (styles.css, "live-requests").
  return (
    <div className="live-requests" data-testid="requests" data-zone="requests">
      <div className="live-requests-caption">
        <span className="live-requests-label">{t.live.requestPoi}</span>
        {blocked !== undefined && !blocked.ok && <Reason>{t.rejection[blocked.reason]}</Reason>}
      </div>
      <div className="live-requests-buttons">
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
      </div>
    </div>
  );
}
