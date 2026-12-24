// The Transcript panel (SPEC.md "Captions", "The round's transcript" and the
// lab's experiment with Chrome's speech recognition): in the panel slot,
// after the POIs. During a speech it shows the captions of the last 15 s, in
// a size that fits the panel, each speaker's text under their name: from the
// browser's speech recognition where it works, otherwise Whisper's text. The
// two never mix, and only Whisper's text makes the transcript. Between
// speeches and after the round it shows the whole transcript so far, with
// Export. Every line is marked as an automatic draft, and any failure is one
// line here, never in the round.
import { cancelledVersions } from "@debate-timer/core";
import type { DebateConfig, RoundEvent } from "@debate-timer/core";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { Name } from "../components/Name.tsx";
import { Button, Reason } from "../components/ui.tsx";
import { formatTimeOfDay } from "../format.ts";
import { fill, fillText, useT } from "../i18n/index.tsx";
import type { Messages, SlotId } from "../i18n/index.tsx";
import { speakerName } from "../live/view.ts";
import { CAPTION_LINE_HEIGHT, captionBlocks, captionFontBounds, captionFontSize } from "./captionView.ts";
import { runningStart } from "./controller.ts";
import type { TranscriptChunk } from "./transcript.ts";
import type { TranscriptController, TranscriptSnapshot } from "./controller.ts";
import { transcriptFileName, transcriptText } from "./exportText.ts";
import type { CaptionController, CaptionSnapshot } from "./liveCaptions.ts";
import { buildTranscript, neuronsUsed, whisperCaptionParts } from "./transcript.ts";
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
    // During a speech the panel is exactly the slot's height: the captions take what the rest leaves.
    <section ref={ref} className={`flex flex-col gap-3 p-4${speaking ? " h-full" : ""}`} data-testid="transcript">
      {/* One row, like the other panels' headings: the slot always keeps it whole. */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t.transcript.title}</h2>
        <Button size="sm" onClick={onClose}>
          {t.controls.closePanel}
        </Button>
      </div>
      {speech !== null && <Captions slotId={speech} config={config} log={log} chunks={snapshot.chunks} live={live} name={name} t={t} />}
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

/** The time, every quarter of a second: captions leave the window as they pass it. */
function useClock(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type DivRef = RefObject<HTMLDivElement | null>;

/**
 * Sizes the captions so that a window of text at a normal pace fits the box,
 * smaller only while there is more text than that, never under the smallest
 * readable size; past that, the box shows the newest lines and the oldest
 * leave by the top. New lines slide up.
 */
function useCaptionFit(boxRef: DivRef, contentRef: DivRef, text: string) {
  const last = useRef<{ size: number; height: number } | null>(null);
  const fit = useRef<() => { size: number; height: number } | null>(() => null);
  fit.current = () => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (box === null || content === null) return null;
    const style = getComputedStyle(box);
    const width = box.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
    const height = box.clientHeight - parseFloat(style.paddingBlockStart) - parseFloat(style.paddingBlockEnd);
    const bounds = captionFontBounds(window.innerHeight);
    const fits = (size: number) => {
      box.style.fontSize = `${size}px`;
      return content.offsetHeight <= height + 1;
    };
    let size = captionFontSize({ width, height }, bounds);
    if (!fits(size)) {
      let lo = Math.floor(bounds.min);
      let hi = size;
      if (fits(lo)) {
        while (hi - lo > 1) {
          const mid = Math.floor((lo + hi) / 2);
          if (fits(mid)) lo = mid;
          else hi = mid;
        }
      }
      size = lo;
      fits(size);
    }
    box.toggleAttribute("data-overflow", content.offsetHeight > height + 1);
    return { size, height: content.offsetHeight };
  };

  // New text: fit, then slide the lines up by what was added at the bottom.
  useLayoutEffect(() => {
    const before = last.current;
    const after = fit.current();
    last.current = after;
    const content = contentRef.current;
    if (before === null || after === null || content === null || reducedMotion()) return;
    const added = after.height - before.height;
    if (after.size === before.size && added > 0 && typeof content.animate === "function") {
      content.animate([{ transform: `translateY(${added}px)` }, { transform: "translateY(0)" }], { duration: 300, easing: "ease-out" });
    }
  }, [text, contentRef]);

  // A new size of panel: fit again.
  useEffect(() => {
    const box = boxRef.current;
    if (box === null || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(() => {
      last.current = fit.current();
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [boxRef]);
}

/**
 * The live captions during a speech, as subtitles: all the text recognised
 * in the last CAPTION_WINDOW_MS, centred, light on dark, each speaker's text
 * under their name, the newest sentence in full colour and the older text
 * slightly faded. From the browser's recognition where it works, otherwise
 * Whisper's text, timed by when it came back.
 */
function Captions({
  slotId,
  config,
  log,
  chunks,
  live,
  name,
  t,
}: {
  slotId: string;
  config: DebateConfig;
  log: readonly RoundEvent[];
  chunks: readonly TranscriptChunk[];
  live: CaptionSnapshot | null;
  name: (id: string) => string;
  t: Messages;
}) {
  const now = useClock(250);
  const source = live?.source ?? "whisper";
  const speech = useMemo(() => runningStart(log, slotId, cancelledVersions(log)), [log, slotId]);
  const whisper = useMemo(
    () => (source === "whisper" && speech !== null ? whisperCaptionParts(log, config, chunks, speech) : []),
    [source, log, config, chunks, speech],
  );
  const own = source === "browser" && live !== null && live.speech === speech;
  const blocks = captionBlocks(own ? live.parts : whisper, own ? live.interim : null, now);
  const text = blocks.map((b) => `${b.speakerId}:${b.segments.map((s) => (s.fresh ? "*" : "") + s.text).join("")}`).join("|");
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useCaptionFit(box, content, text);
  const speaker = config.speeches.find((s) => s.id === slotId)?.speakerId ?? slotId;

  return (
    <div ref={box} className="live-captions" data-testid="captions" data-source={source} style={{ lineHeight: CAPTION_LINE_HEIGHT }}>
      <div ref={content} className="live-captions-content">
        {blocks.map((block) => (
          <div key={block.key} className="live-captions-block" data-testid="captions-block" data-speaker={block.speakerId}>
            <p className="live-captions-who" data-testid="captions-speaker">
              <Name>{name(block.speakerId)}</Name>
            </p>
            <p dir="auto" className="live-captions-text">
              {block.segments.map((segment, i) => (
                <span
                  key={i}
                  data-testid="captions-text"
                  data-fresh={segment.fresh ? "" : undefined}
                  className={segment.fresh ? undefined : "live-captions-old"}
                >
                  {segment.text}
                </span>
              ))}
            </p>
          </div>
        ))}
        {/* Before any words, and in a silence: the speaker's name stays. */}
        {blocks.length === 0 && (
          <p className="live-captions-who" data-testid="captions-speaker">
            <Name>{name(speaker)}</Name>
          </p>
        )}
        {blocks.length === 0 && source === "whisper" && <p className="live-captions-hint">{t.transcript.empty}</p>}
      </div>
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
