// English UI text. This file defines the keys: fr.ts and ar.ts must have every
// one of them (the type checker enforces it). Placeholders such as {name} are
// filled in by `fill` or `fillText`; names are never part of a translation.
import type { EventType, Language, PoiStatus, RejectionReason, SLOT_IDS, TeamSide, TimeMode } from "@debate-timer/core";
import type { BandKind } from "../live/band.ts";

export type SlotId = (typeof SLOT_IDS)[number];

export const en = {
  appTitle: "WSD Debate Timer",

  /** Each language in its own name, the same in every file. */
  languageName: { fr: "Français", en: "English", ar: "العربية" } satisfies Record<Language, string>,

  side: { prop: "Proposition", opp: "Opposition" } satisfies Record<TeamSide, string>,

  position: { 1: "1st speaker", 2: "2nd speaker", 3: "3rd speaker" },

  slot: {
    "prop-1st": "1st Proposition",
    "opp-1st": "1st Opposition",
    "prop-2nd": "2nd Proposition",
    "opp-2nd": "2nd Opposition",
    "prop-3rd": "3rd Proposition",
    "opp-3rd": "3rd Opposition",
    "opp-reply": "Opposition reply",
    "prop-reply": "Proposition reply",
  } satisfies Record<SlotId, string>,

  band: {
    waiting: "Waiting",
    protected: "Protected",
    open: "Open",
    safe: "Safe",
    question: "Question",
    noPois: "No POIs",
    paused: "Paused",
    finished: "Finished",
  } satisfies Record<BandKind, string>,

  poiStatus: { pending: "Pending", later: "Later" } satisfies Record<PoiStatus, string>,

  /** Shown beside a disabled button, and when a command is rejected. */
  rejection: {
    NOT_OPPONENT: "Only the other team can request a POI",
    PROTECTED_TIME: "Protected time",
    SAFE_TIME: "Safe time",
    QUESTION_ACTIVE: "Question in progress",
    POI_NOT_ALLOWED: "No POIs in this speech",
    NOT_SPEAKER: "Only the speaker can do this",
    NO_SUCH_POPUP: "This request no longer exists",
    NOT_RUNNING: "No speech is running",
    PAUSED: "Paused",
    NAME_TAKEN: "This name is already taken",
    NOT_ADMIN: "Only the admin can do this",
    BAD_TOKEN: "This device is not recognised. Join again.",
    INVALID_COMMAND: "Not possible right now",
    NOTHING_TO_UNDO: "Nothing to undo",
    POOL_EMPTY: "This team's pool is used up: raise it in the settings",
    ROUND_FINISHED: "The round is finished",
    AUTHORITY_OFFLINE: "The admin's device is offline",
  } satisfies Record<RejectionReason, string>,

  /** Event names in the event log. */
  event: {
    ROUND_CREATED: "Round created",
    CONFIG_UPDATED: "Settings changed",
    NAME_CLAIMED: "Name claimed",
    CLAIM_RELEASED: "Name released",
    SPEECH_STARTED: "Speech started",
    SPEECH_ENDED: "Speech ended",
    PAUSED: "Paused",
    RESUMED: "Resumed",
    POI_REQUESTED: "POI requested",
    POI_WITHDRAWN: "POI withdrawn",
    POI_DECLINED: "POI declined",
    POI_LATER: "POI marked later",
    POI_ACCEPTED: "POI accepted",
    QUESTION_ENDED: "Question time over",
    POPUPS_CLEARED: "Requests cleared",
    UNDO: "Undo",
    ROUND_CLOSED: "Round closed",
  } satisfies Record<EventType, string>,

  actor: { admin: "Admin", auto: "Automatic" },

  setup: {
    newRound: "New round",
    settings: "Round settings",
    language: "Language",
    teams: "Teams",
    teamName: "Team name",
    replySpeaker: "Reply speaker",
    timing: "Timing",
    timeMode: "Time mode",
    timeModeName: { individual: "Individual", interactive: "Interactive" } satisfies Record<TimeMode, string>,
    timeModeHint: {
      individual: "Each speech has its own length.",
      interactive: "Each team shares one pool of time.",
    } satisfies Record<TimeMode, string>,
    poolOf: "{team} pool",
    openingProtected: "Opening protected time",
    closingProtected: "Closing protected time",
    question: "Question time",
    safe: "Safe time",
    secondsUnit: "s",
    speechLength: "Speech length",
    replyLength: "Reply length",
    poolFollows: "Each team's pool follows the lengths (3 × speech length + reply length) until you type it yourself.",
    poolsFixed: "During the round, changing a length does not change the pools. Edit them here.",
    create: "Create round",
    save: "Save settings",
    cancel: "Cancel",
    error: {
      required: "Required",
      duration: "Enter a time as m:ss, for example 5:00",
      seconds: "Enter whole seconds",
      positive: "Must be more than 0",
      poolAbove: "Must be more than {time}, the time this team has already used",
    },
    locked: {
      timeMode: "Locked once the first speech has started",
      pool: "Locked while this team is speaking",
      speaker: "Locked: this speech has started",
    },
  },

  live: {
    next: "Next",
    questionFrom: "Question from {name}",
    pool: "Pool",
    pois: "Points of information",
    noRequests: "No requests",
    requestPoi: "Request POI",
    accept: "Accept",
    later: "Later",
    decline: "Decline",
    withdraw: "Withdraw",
    storageFailed: "This round could not be saved on this device. Do not reload the page.",
  },

  controls: {
    start: "Start speech",
    end: "End speech",
    confirmEnd: "End this speech?",
    pause: "Pause",
    resume: "Resume",
    undo: "Undo",
    settings: "Settings",
    log: "Event log",
    closeRound: "Close round",
    confirmClose: "Close the round? Its log is deleted from this device.",
    cancel: "Cancel",
    closePanel: "Close",
  },

  log: {
    title: "Event log",
    undone: "Undone",
  },
};

export type Messages = typeof en;
