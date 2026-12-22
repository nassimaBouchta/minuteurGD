// What the live control screen shows at `now` (SPEC.md "Admin live screen on
// the projector"), computed from the state with core's derived values and the
// same checks the authority uses, so a button is enabled exactly when its
// command would be accepted.
import {
  canAnswer,
  canRequest,
  canStart,
  canUndo,
  currentSlot,
  formatClock,
  listPopups,
  phase,
  poolRemainingMs,
  questionLeftMs,
  remainingMs,
  safeLeftMs,
  settle,
  tick,
} from "@debate-timer/core";
import type { Answer, Authority, Check, DebateConfig, PhaseInfo, PoiStatus, SpeechSlot, TeamSide } from "@debate-timer/core";
import { bandOf } from "./band.ts";
import type { BandKind } from "./band.ts";

export interface PopupRow {
  askerId: string;
  name: string;
  status: PoiStatus;
  /** One check per answer. Later is not offered on a popup that is already later. */
  answers: Record<Answer, Check>;
}

export interface RequestButton {
  askerId: string;
  name: string;
  check: Check;
}

export interface LiveView {
  band: BandKind;
  phase: PhaseInfo;
  /** Time left; between speeches, the time the next speech will have. */
  clockMs: number;
  /**
   * The longest time the clock shows in this round, as m:ss: the longest
   * speech, or the larger pool in interactive mode. The clock is sized for it,
   * so it does not grow when it drops below 10:00.
   */
  clockWidest: string;
  /** The running speech, or the next one while waiting. Null once the round is finished. */
  slot: SpeechSlot | null;
  speakerName: string | null;
  /** A speech is running, paused or not. */
  running: boolean;
  question: { askerName: string; leftMs: number } | null;
  /** Safe time left, or 0 outside safe time. */
  safeLeftMs: number;
  /** While a speech runs: the next speech that has not been skipped. */
  next: { slot: SpeechSlot; speakerName: string } | null;
  /** Interactive mode: what is left of each team's pool. */
  pools: { side: TeamSide; teamName: string; leftMs: number }[] | null;
  popups: PopupRow[];
  /** While a speech with POIs runs: one button per opponent. */
  requests: RequestButton[];
  /** Between speeches: whether the next one can start, or why not. */
  start: Check | null;
  undo: Check;
  finished: boolean;
}

const SIDES: readonly TeamSide[] = ["prop", "opp"];

export function speakerName(config: DebateConfig, speakerId: string): string {
  for (const side of SIDES) {
    const speaker = config.teams[side].speakers.find((s) => s.id === speakerId);
    if (speaker !== undefined) return speaker.name;
  }
  return speakerId;
}

export function liveView(authority: Authority, now: number): LiveView {
  const s = settle(authority.state, now);
  const config = s.config;
  const info = phase(s, now);
  const slot = currentSlot(s);
  const speech = s.speech;
  const name = (id: string) => (config === null ? id : speakerName(config, id));

  const popups: PopupRow[] = listPopups(s, now).map((popup) => ({
    askerId: popup.askerId,
    name: name(popup.askerId),
    status: popup.status,
    answers: {
      accept: canAnswer(s, now, popup.askerId, "accept"),
      later: canAnswer(s, now, popup.askerId, "later"),
      decline: canAnswer(s, now, popup.askerId, "decline"),
    },
  }));

  const opponents = config !== null && slot !== null ? config.teams[slot.team === "prop" ? "opp" : "prop"].speakers : [];
  const requests: RequestButton[] =
    speech !== null && speech.settings.poiAllowed
      ? opponents.map((speaker) => ({ askerId: speaker.id, name: speaker.name, check: canRequest(s, now, speaker.id) }))
      : [];

  const next = (() => {
    if (config === null || speech === null) return null;
    const following = config.speeches.slice(s.speechIndex + 1).find((other) => !s.skipped.includes(other.id));
    return following === undefined ? null : { slot: following, speakerName: name(following.speakerId) };
  })();

  const pools =
    config !== null && config.timeMode === "interactive"
      ? SIDES.map((side) => ({ side, teamName: config.teams[side].name, leftMs: poolRemainingMs(s, side, now) ?? 0 }))
      : null;

  const clockMs = remainingMs(s, now);
  const longestMs =
    config === null
      ? 0
      : config.timeMode === "interactive"
        ? Math.max(config.teamPoolMs?.prop ?? 0, config.teamPoolMs?.opp ?? 0)
        : Math.max(...config.speeches.map((slot) => slot.durationMs ?? 0));

  return {
    band: bandOf(info),
    phase: info,
    clockMs,
    clockWidest: formatClock(Math.max(clockMs, longestMs)),
    slot,
    speakerName: slot === null ? null : name(slot.speakerId),
    running: speech !== null,
    question: speech?.question ? { askerName: name(speech.question.askerId), leftMs: questionLeftMs(s, now) } : null,
    safeLeftMs: safeLeftMs(s, now),
    next,
    pools,
    popups,
    requests,
    start: speech === null && slot !== null ? canStart(s, now) : null,
    // On the log as handle sees it: with the automatic events already due
    // (a 0:00 the host's timer has not fired yet makes the Start final).
    undo: canUndo(tick(authority, now).authority.log) ? { ok: true } : { ok: false, reason: "NOTHING_TO_UNDO" },
    finished: info.phase === "finished",
  };
}
