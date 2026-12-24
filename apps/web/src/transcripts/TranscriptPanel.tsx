// The Transcript panel (SPEC.md "Captions", "The round's transcript" and the
// lab's experiment with Chrome's speech recognition): in the panel slot,
// after the POIs. During a speech it shows captions as subtitles, the last two
// lines in large type under the speaker's name: from the browser's speech
// recognition where it works, otherwise Whisper's text. The two never mix, and
// only Whisper's text makes the transcript. Between speeches and after the
// round it shows the whole transcript so far, with Export. Every line is
// marked as an automatic draft, and any failure is one line here, never in
// the round.
import type { DebateConfig, RoundEvent } from "@debate-timer/core";
import { memo, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Name } from "../components/Name.tsx";
import { Button, Reason } from "../components/ui.tsx";
import { formatTimeOfDay } from "../format.ts";
import { fill, fillText, useT } from "../i18n/index.tsx";
import type { Messages, SlotId } from "../i18n/index.tsx";
import { speakerName } from "../live/view.ts";
import type { TranscriptController, TranscriptSnapshot } from "./controller.ts";
import { transcriptFileName, transcriptText } from "./exportText.ts";
import type { CaptionController, CaptionSnapshot } from "./liveCaptions.ts";
import { buildTranscript, latestCaption, neuronsUsed } from "./transcript.ts";
import type { TranscriptItem } from "./transcript.ts";

/** What the panel says about recording and transcription right now, one line each. */
function problems(snapshot: TranscriptSnapshot, captions: CaptionSnapshot | null, t: Messages): string[] {
  const lines: string[] = [];
  if (captions?.failing === true) lines.push(t.transcript.captionsFailing);
  if (snapshot.micError !== null) lines.push(t.transcript.micError[snapshot.micError]);
  if (snapshot.suspended) lines.push(t.transcript.problem.suspended);
  const problem = snapshot.problem;
  if (problem !== null) {
    lines.push(
      problem.kind === "quota"
        ? fillText(t.transcript.problem.quota, { time: formatTimeOfDay(problem.resetAt).slice(0, 5) })
        : t.transcript.problem[problem.kind],
    );
  }
  if (snapshot.storageFailed) lines.push(t.transcript.problem.storage);
  if (snapshot.wakeLock === "unavailable") lines.push(t.recording.noWakeLock);
  return lines;
}

const NO_CAPTIONS = () => null;
const NO_SUBSCRIBE = () => () => undefined;

/** Follows the end of the text, unless the admin has scrolled back. */
function useFollow(dependency: unknown) {
  const ref = useRef<HTMLElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const scroller = ref.current?.closest(".live-panel");
    if (!(scroller instanceof HTMLElement)) return;
    const onScroll = () => {
      stick.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    const scroller = ref.current?.closest(".live-panel");
    if (scroller instanceof HTMLElement && stick.current) scroller.scrollTop = scroller.scrollHeight;
  }, [dependency]);
  return ref;
}

/** Renders when the transcript or the log changes, not on every frame. */
export const TranscriptPanel = memo(function TranscriptPanel({
  controller,
  captions,
  log,
  config,
  speech,
  onClose,
}: {
  controller: TranscriptController;
  captions: CaptionController | null;
  log: readonly RoundEvent[];
  config: DebateConfig;
  /** The slot of the speech on now, paused or not: the panel shows its captions; otherwise the transcript with Export. */
  speech: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const live = useSyncExternalStore(captions?.subscribe ?? NO_SUBSCRIBE, captions?.getSnapshot ?? NO_CAPTIONS);
  const transcript = useMemo(() => buildTranscript(log, config, snapshot.chunks), [log, config, snapshot.chunks]);
  const speaking = speech !== null;
  const ref = useFollow(speaking ? null : transcript);
  const name = (id: string) => speakerName(config, id);
  const lines = problems(snapshot, live, t);

  const exportText = () => {
    const at = Date.now();
    const text = transcriptText({ config, items: transcript.items, t, at });
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = transcriptFileName(at);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <section ref={ref} className="flex flex-col gap-3 p-4" data-testid="transcript">
      {/* One row, like the other panels' headings: the slot always keeps it whole. */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t.transcript.title}</h2>
        <Button size="sm" onClick={onClose}>
          {t.controls.closePanel}
        </Button>
      </div>
      {speech !== null && <Captions slotId={speech} config={config} live={live} items={transcript.items} name={name} t={t} />}
      <p className="text-sm font-semibold" data-testid="transcript-draft">
        {t.transcript.draft}
      </p>

      {lines.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="transcript-status">
          {lines.map((line) => (
            <li key={line}>
              <Reason>{line}</Reason>
            </li>
          ))}
        </ul>
      )}

      {/* The whole transcript only between speeches and after the round. */}
      {!speaking && (
        <ol className="flex flex-col gap-2 text-[clamp(1.125rem,2.2vmin,1.5rem)] leading-snug" data-testid="transcript-items">
          {transcript.items.map((item) => (
            <Item key={item.key} item={item} name={name} t={t} />
          ))}
        </ol>
      )}
      {!speaking && transcript.items.length === 0 && !transcript.pending && <p className="text-[clamp(1rem,2vmin,1.25rem)]">{t.transcript.empty}</p>}
      {!speaking && transcript.pending && (
        <p className="text-[clamp(1rem,2vmin,1.25rem)] font-semibold" data-testid="transcript-pending">
          {t.transcript.pending}
        </p>
      )}
      {/* Between speeches and after the round: Export, at the end of the transcript, where the panel follows it. */}
      {!speaking && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button size="sm" onClick={exportText} disabled={transcript.items.length === 0} data-testid="transcript-export">
            {t.transcript.export}
          </Button>
          {neuronsUsed(snapshot.chunks) > 0 && (
            <span className="text-sm">{fillText(t.transcript.neurons, { count: String(Math.round(neuronsUsed(snapshot.chunks))) })}</span>
          )}
        </div>
      )}
    </section>
  );
});

/**
 * Subtitles: the speaker's name, small, above the last two lines of what is
 * being said, centred in large type, light on dark. New words push the old
 * ones out of the top; nothing scrolls.
 */
function Captions({
  slotId,
  config,
  live,
  items,
  name,
  t,
}: {
  slotId: string;
  config: DebateConfig;
  live: CaptionSnapshot | null;
  items: readonly TranscriptItem[];
  name: (id: string) => string;
  t: Messages;
}) {
  const source = live?.source ?? "whisper";
  const browser = source === "browser" ? live?.caption ?? null : null;
  const whisper = source === "whisper" ? latestCaption(items, slotId) : null;
  const speakerId = browser?.speakerId ?? whisper?.speakerId ?? config.speeches.find((s) => s.id === slotId)?.speakerId ?? slotId;
  const text = browser?.text ?? whisper?.text ?? "";
  const interim = browser?.interim ?? "";
  return (
    <div className="live-captions" data-testid="captions" data-source={source}>
      <p className="live-captions-who" data-testid="captions-speaker">
        <Name>{name(speakerId)}</Name>
      </p>
      <p className="live-captions-text" dir="auto" data-testid="captions-text">
        <span>
          <span data-testid="captions-final">{text}</span>
          {interim !== "" && (
            <span className="live-captions-interim" data-testid="captions-interim">
              {(text === "" ? "" : " ") + interim}
            </span>
          )}
        </span>
      </p>
      {source === "whisper" && text === "" && <p className="live-captions-hint">{t.transcript.empty}</p>}
    </div>
  );
}

function Item({ item, name, t }: { item: TranscriptItem; name: (id: string) => string; t: Messages }) {
  switch (item.kind) {
    case "speech":
      return (
        <li className="mt-2 border-b-2 border-ink pb-1 font-bold" data-testid="transcript-speech">
          {t.slot[item.slotId as SlotId] ?? item.slotId} · <Name>{name(item.speakerId)}</Name>
        </li>
      );
    case "text":
      return (
        <li data-testid="transcript-text" data-speaker={item.speakerId}>
          <span className="font-bold">
            <Name>{name(item.speakerId)}</Name>
          </span>{" "}
          <span dir="auto">{item.text}</span>
        </li>
      );
    case "poi":
      return (
        <li className="border-s-4 border-ink ps-2 font-semibold" data-testid="transcript-poi">
          {fill(t.transcript.poi[item.mark], { name: <Name>{name(item.askerId)}</Name> })}
        </li>
      );
    case "gap":
      return (
        <li className="w-fit rounded bg-accent-soft px-2 font-semibold" data-testid="transcript-gap" data-reason={item.reason}>
          {t.transcript.gap[item.reason]}
        </li>
      );
  }
}
