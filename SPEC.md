# WSD Debate Timer — Specification

Dec 17, 2026 · @lalla nassima

## Overview

A web app that runs the clock for a World Schools Debate (WSD) round: every debater follows their own time on their phone, and Points of Information (POIs) are requested, accepted, declined or postponed from the phones instead of by standing up and waving.

The admin sets up the round before it starts (names, teams, roles, timings). The room scans one QR code, each debater claims their name, and the admin’s screen, shown on a projector, gives everyone the official clock.

### Goals

- One official clock that every device agrees on, accurate to well under one second.
- POI rules enforced by the app, so nobody has to watch protected time or safe time by hand.
- Formats and timings set as data, so clubs can change numbers without code changes.
- The round keeps running on the admin’s device if the venue Wi-Fi drops.
- No accounts for debaters: scan, tap your name, done.
- French, English and Arabic from the start, with a full right-to-left layout for Arabic.

### Non-goals for v1

- Judging, scoring, ballots or results.
- Tournament management (draws, rooms, brackets).
- Native mobile apps. The app is a mobile-first website.
- Separate audience, judge or projector views. The room watches the admin’s screen on the projector.
- Keeping any record of a round after it ends. When the admin closes the round, its log is deleted everywhere; a round nobody closes is deleted automatically 24 h after its last event. The one exception is what the admin exports from a round’s transcript (see Transcripts).

## Glossary

| Term | Meaning |
| --- | --- |
| Round | One debate between two teams, Proposition and Opposition. |
| Round code | Six characters that name a round. The QR code carries it. |
| Speech | One speaker’s turn at the floor, in the fixed WSD order. |
| Speaker | The debater whose speech is running. |
| Opponent | Any debater on the other team during a speech. Only opponents can request POIs. |
| POI | Point of Information: a short question an opponent asks during a speech, if the speaker accepts. |
| Popup | A POI request as shown on the speaker’s phone. At most one per opponent. |
| Withdraw | An opponent cancels their own popup before the speaker accepts or declines it. |
| Opening protected time | The first part of a speech (individual mode) or of a team’s pool (interactive mode) when no POI may be requested. Admin sets the length (default 60 s). |
| Closing protected time | The last part of a speech (individual mode) or of a team’s pool (interactive mode) when no POI may be requested and all popups are cleared. Admin sets the length (default 30 s). |
| Open time | The part of a speech between opening and closing protected time. |
| Safe time | A cooldown after a POI response or after a POI question ends. New requests are blocked; answering existing popups is still allowed. Withdrawing a request does not start it. |
| Question time | The window (for example 15 s) in which an accepted opponent asks their question. The speaker’s clock is paused. It always runs its full length; only the admin can cut it short. |
| Paused | The admin has stopped the speech for an interruption. Everything freezes: the speaking clock, question time and safe time. |
| Individual mode | Each speaker has their own speech duration. |
| Interactive mode | Each team has one shared time pool that its speakers draw from. |
| Admin | The person who sets up and supervises the round. Their device holds the official clock. |
| Projector | The room’s big screen. It shows the admin’s screen, so everyone sees what the admin sees. |
| Recording | The audio of each speech, while the admin has turned on Record and transcribe for the round. It stays on the admin laptop only until its text comes back (see Transcripts). |
| Transcript | The text of a round’s speeches, from Workers AI. During a speech it can be shown as draft captions. |

## Roles and devices

Two roles exist. Each device joins a round with exactly one role. The projector is not a role: it shows the admin’s screen.

| Role | Device | Can see | Can do |
| --- | --- | --- | --- |
| Admin | Laptop connected to the projector | Everything, including all popups and the event log. The whole room sees this screen | Create and configure the round, show the QR code, override anything during the round: pause, resume, start or end a speech, undo the last action, release a name claim, change settings, act on behalf of any debater; close the round |
| Debater | Own phone | Own clock or team pool, current speech, POI state | Start and end their own speech; request or withdraw a POI when they are an opponent; accept, decline or postpone popups when they are the speaker |

The admin device is the authority for time and rules (see Time sync, reconnection and offline). The projector shows the admin’s screen; there is no separate projector view.

### Use case diagram

*Diagram: The admin runs the round, debaters speak and handle POIs, time ends phases (use case diagram · 5 actors, 17 use cases)*

A debater is Speaker during their own speech and Opponent during the other team’s speeches; during a teammate’s speech they can only view the clock. Time is an actor because three steps happen on their own when a timer runs out: question time ends, popups clear when closing protected time starts, and the speech ends at 0:00.

## Debate setup

The admin fills in every value below before the round starts, and can change any of them later (`CONFIG_UPDATED`, admin only). Name changes show at once, and turning recording on or off applies at once (see Transcripts). Timing and POI changes apply only to speeches that have not started yet: a running speech keeps the settings it started with.

A change keeps the round’s structure: the same speech ids in the same order, each for the same team; the same speaker ids on each team, in the same order; and the same speaker for the running speech and every speech before it in the order (between speeches, every speech before the next one). So a reply speaker can be changed until that reply starts, or until the round moves past it if it is skipped. Any other change is rejected with `INVALID_COMMAND`.

In interactive mode, the pool of the team that is speaking cannot change until that speech ends, even while it is paused. Any other pool change must leave the pool above what its team has already used, as long as the team still has a speech to give (one that has not started and is not skipped). Otherwise the change is rejected with `INVALID_COMMAND`.

A settings change never skips a speech or finishes the round on its own. Only a speech that ends at 0:00 with its team’s pool used up skips speeches, and only that team’s remaining ones (see Interactive mode). A settings change can bring a skipped speech back when its team’s pool grows. An undo can replay a pool change against an earlier state, even into a speech of that team that is running again; that speech keeps the pool it started with. If this leaves a team’s pool used up while it still has a speech to give, nothing is skipped, not even when a speech ends before 0:00: the team’s next speech waits, showing 0:00, until the admin raises the pool. Until then, its Start is rejected with `POOL_EMPTY`, from the speaker and from the admin, and the Start button is disabled with that reason.

The time mode can be changed only until the first speech starts (a Start that is undone does not count). After that, a change of mode is rejected with `INVALID_COMMAND`; every other setting can still change.

### Round language

The admin picks one language for the whole round: French, English or Arabic, the language of the debate and its motion. The admin screen and every phone use it; there is no per-device choice. See Languages. Arabic rounds are debated in Modern Standard Arabic, not in a dialect such as Darija.

### Participants

- Two teams: Proposition and Opposition, each with a display name.
- Each team has exactly 3 debaters, listed by name as its 1st, 2nd and 3rd speaker. For each team the admin also picks the reply speaker: its 1st or 2nd speaker.
- Names are typed by the admin. Debaters never type their name; they pick it from this list after scanning the QR code.

### Speech order (WSD default)

| # | Speech | Team | Length | POIs allowed |
| --- | --- | --- | --- | --- |
| 1 | 1st Proposition | Prop | Speech length | Yes |
| 2 | 1st Opposition | Opp | Speech length | Yes |
| 3 | 2nd Proposition | Prop | Speech length | Yes |
| 4 | 2nd Opposition | Opp | Speech length | Yes |
| 5 | 3rd Proposition | Prop | Speech length | Yes |
| 6 | 3rd Opposition | Opp | Speech length | Yes |
| 7 | Opposition reply | Opp | Reply length | No |
| 8 | Proposition reply | Prop | Reply length | No |

The order is fixed in v1. Two settings give every speech its length: the speech length sets the six regular speeches of both teams, and the reply length sets both replies (see Timing settings). POIs are always allowed in the regular speeches and never in the replies; the setup form and the settings panel have no setting for them.

The config keeps a length and a POI flag for each speech (see Config shape): the setup form writes the speech length into every regular speech and the reply length into both replies, with POIs on for regular speeches and off for replies. A config that allows POIs in a reply is rejected with `INVALID_COMMAND`, when the round is created and in a settings change. In interactive mode, speeches draw from the team pools instead of their own lengths (see Time modes).

### Timing settings

The values below are the setup form’s defaults.

| Setting | Default | Notes |
| --- | --- | --- |
| Time mode | Individual | Individual or Interactive (see Time modes) |
| Speech length | 5:00 | All six regular speeches, both teams. In interactive mode it only sets the default team pool |
| Reply length | 2:00 | Both reply speeches. In interactive mode it only sets the default team pool |
| Team pool | 17:00 | Per team, interactive mode only. Default: 3 × speech length + reply length, so it covers the team’s three speeches and its reply. On the setup screen, a team’s pool is recalculated whenever either length changes, unless the admin has typed that pool by hand. In the settings panel during the round, a pool changes only when the admin edits it: changing a length never changes a pool |
| Opening protected time | 60 s | The first part of each speech (individual) or of the team’s pool (interactive), counted in speaking time |
| Closing protected time | 30 s | The last part of each speech (individual) or of the team’s pool (interactive) |
| Question time | 15 s | Length of an accepted POI; always runs in full, unless the admin ends the speech or undoes the Accept |
| Safe time | 15 s | Set by admin. Cooldown after a POI response or after question time ends. The default `DEFAULT_SAFE_MS = 15_000` is a placeholder until a final default is chosen |

In the settings panel, a field always shows what Save sends. While a field is locked (the pool of the team that is speaking, the time mode once the first speech has started, a reply speaker once that reply has started; see above), it shows the round’s value, whatever it held before. When the lock ends, it shows its own value again: the one the admin typed before the lock, or else the round’s value when the panel was opened.

### Config shape

```ts
interface DebateConfig {
  language: "fr" | "en" | "ar";    // one language for the whole round
  teams: { prop: Team; opp: Team };
  speeches: SpeechSlot[];          // fixed WSD order
  timeMode: "individual" | "interactive";
  teamPoolMs?: { prop: number; opp: number }; // interactive only
  openingProtectedMs: number;      // e.g. 60_000
  closingProtectedMs: number;      // e.g. 30_000
  questionMs: number;              // e.g. 15_000
  safeMs: number;                  // default DEFAULT_SAFE_MS = 15_000 (placeholder)
  recording: boolean;              // Record and transcribe, off by default; a config without it reads as off (see Transcripts)
  motion?: string;                 // optional; shown in transcripts and exports, given to the summary model
}

interface Team { name: string; speakers: { id: string; name: string }[] }

interface SpeechSlot {
  id: string;
  label: string;                   // "1st Proposition"
  team: "prop" | "opp";
  speakerId: string;
  durationMs?: number;             // used in individual mode only
  poiAllowed: boolean;             // always false in a reply; the setup form sets true for regular speeches
}
```

## Time modes

Both modes use the same speech order; they differ only in where a speaker’s time comes from. The mode is locked once the first speech starts (see Debate setup).

### Individual mode

- Each speech has its own length: the speech length for the regular speeches, the reply length for the replies (by default 5:00 and 2:00).
- Time left = speech length minus time used in this speech.
- Unused time is lost when the speaker ends their speech.
- Opening protected time is the first part of each speech and closing protected time its last part.

### Interactive mode

- Each team has one shared pool (by default 17:00: 3 × speech length + reply length).
- Speakers still speak in the fixed order; each draws from their team’s pool for as long as they speak. This includes the team’s reply speech.
- Time left for the current speaker = whatever remains in the team pool.
- If a speaker uses the whole pool, so the speech ends at 0:00, the team’s remaining speeches are skipped, including its reply: those speakers do not speak. A speech that ends before 0:00 never skips a speech.
- The admin can change a team’s pool between its speeches, but not while one of its speakers is speaking (see Debate setup).
- Protected time belongs to the team’s whole pool, not to each speech. The first part of the pool is opening protected (default 60 s) and its last part is closing protected (default 30 s); the admin sets both lengths.
- A speaker who starts after the pool’s opening protected time is used up has no opening protected time. A speaker who starts while some of it is left gets only what is left.
- The reply speech has no POIs. Because it comes last, a team that keeps time for its reply spends its closing protected time in the reply, so its 3rd speaker has no closing protected time. This is intended.

### Rules for both modes

- Time stops at 0:00 with no grace period. The speech ends automatically and the speaker must stop.
- The speaker’s clock is paused during question time. Question time is not charged to anyone, in either mode.
- Protected time is counted in speaking time, so an admin pause does not use it up.
- If opening and closing protected time overlap because little time is left, closing protected time wins and there is no open time.
- While the admin pauses, everything freezes: the speaking clock, question time and safe time.

## Speech lifecycle

The speaker starts and ends their own speech; the admin can override every step.

1. **Waiting.** The next speech in the order is shown on every device. Only that speech’s speaker (or the admin) can start it.
2. **Running, opening protected.** The speaker taps Start. The clock runs. No POI requests are accepted. In interactive mode this step applies only while the team’s pool is still inside its opening protected time; otherwise the speech starts in open time. With opening protected time set to 0, speeches start in open time in either mode. A speech that starts with the closing protected length or less left starts straight in closing protected time.
3. **Running, open.** Opening protected time has passed. POI requests are allowed, subject to the POI rules.
4. **Running, closing protected.** Time left is at or below the closing protected length. All popups (pending and later) are cleared and no new requests are accepted.
5. **Ended.** The speaker taps Done, the admin ends the speech, or time reaches 0:00 (automatic end, no grace). All popups are cleared. The round moves to the next speech that still has a speaker who can speak.
6. **Round finished.** All speeches are ended or skipped. The log is kept, so the admin can still undo, for example a mis-tapped Done on the last reply.
7. **Round closed.** The admin closes the round. Every device deletes its copy of the log, and the relay deletes its own. A round nobody closes is deleted 24 h after its last event: by the relay, and by the admin app the next time it opens.

A speech without POIs (the reply speeches) has no protected or open phases: it runs in a single no-POI phase from Start to its end.

The admin can pause a running speech at any time. Everything freezes (the speaking clock, question time and safe time), and resuming returns to the exact state the speech was in. While paused, only the admin can end the speech; the speaker’s Done is rejected with `PAUSED`.

Question time always runs its full length, so during it only the admin can end the speech; the speaker’s Done is rejected with `QUESTION_ACTIVE`.

The speech state diagram under Domain model and events is authoritative.

### Admin overrides

- Pause and resume the running speech (for interruptions in the room). Everything freezes while paused.
- End the current speech, even while it is paused, or start the next one on behalf of a speaker.
- Undo the last round action (for example a mis-tapped Done or Accept). Several undos in a row are allowed. Name claims, claim releases and settings changes are never undone, and neither is the Start of a speech that has ended (see Principles).
- Release a name claim so a debater can rejoin from another phone.
- Change settings (`CONFIG_UPDATED`). Name changes show at once; timing and POI changes apply only to speeches that have not started yet.
- Act on behalf of any debater, for example tap Request POI for an opponent or Accept for the speaker. These actions follow the normal rules. Only pause, resume, start speech, end speech, undo and release claim bypass them.
- Close the round, which deletes its log everywhere.

Every override is recorded as an event, like any other action.

## POI rules

These rules are the core of the app. The reducer must enforce every one, and each has a test.

### Requesting

1. Only opponents of the current speaker can request a POI.
2. A request is accepted only if all of these hold: the speech is running and not paused; it allows POIs (reply speeches do not); it is in open time (not opening or closing protected time); safe time is not active; no question time is active.
3. Several opponents can have popups at the same time.
4. **One popup per opponent.** A new request from an opponent who already has a popup (pending or later) replaces it.

### Withdrawing

- An opponent can withdraw their own popup, pending or later, until the speaker accepts or declines it.
- Withdrawing removes the popup and does not start safe time.
- Withdrawing is allowed while the popup exists, including during safe time, question time and an admin pause.

### Answering

The speaker sees one popup per opponent and can answer any popup at any time, including during safe time. The exceptions: while question time is active, every popup is shown but its buttons are disabled; while the admin pauses, answers are rejected with `PAUSED`.

Popups are listed oldest request first. A request that replaces a popup counts as new, so it moves to the end of the list.

| Answer | Popup afterwards | Speaker’s clock | Safe time |
| --- | --- | --- | --- |
| Decline | Removed | Keeps running | Starts now |
| Later | Kept, marked later; the speaker can accept or decline it later | Keeps running | Starts now |
| Accept | Removed; question time starts for that opponent | Paused during question time | Starts when question time ends |

- Answering one popup does not change any other popup.
- A pending popup with no answer stays until the speaker answers it, the opponent replaces or withdraws it, or it is cleared.
- A later popup can be accepted or declined from the speaker’s list at any time the answer rules allow. Pressing Later on a popup that is already later is rejected.

### Question time

- Lasts the configured question time (for example 15 s), counted down on every device. It always runs its full length. Only the admin can cut it short, by ending the speech or undoing the Accept.
- The speaker’s clock is paused and resumes automatically when question time ends.
- No new requests, no accepts and no Done during question time. The speaker’s Done is rejected with `QUESTION_ACTIVE`; only the admin can end the speech.
- It freezes while the admin pauses and continues from where it stopped on resume.
- When it ends, safe time starts.

### Clearing

All popups (pending and later) are cleared when closing protected time starts or the speech ends.

### Example

Sara and Ali both request. The speaker marks Ali as later: safe time starts, and new requests are blocked. During safe time the speaker accepts Sara’s popup: the clock pauses for Sara’s 15 s question, then safe time starts again. Ali’s later popup is still there. If Ali requests again once safe time is over, his new request replaces the later one.

### Activity diagram: the whole round

*Diagram: Speeches alternate between the two teams, ending with the two replies (activity diagram · whole round across 4 swimlanes)*

The lanes are the two teams, because a debater keeps their team for the whole round. Speeches alternate Proposition, Opposition for the three speakers on each side; then the Opposition reply and the Proposition reply close the round. Each team’s reply is given by its 1st or 2nd speaker, as chosen by the admin during setup. Each highlighted speech (the rake symbol marks it) runs the activity below.

### Activity diagram: deliver one speech

*Diagram: Deliver one speech: whoever holds the floor answers, the other team asks (activity diagram · deliver one speech, 3 swimlanes)*

Speaker and opponent are roles that change every speech: the lanes here are relative to the speech that is running. The debater with the floor is whoever the current speech slot names; the other team’s debaters are the three debaters of the other side. Teammates of the speaker only watch the clock. The highlighted step is question time, the only moment the speaker’s clock is paused. The admin can pause, undo or end the speech at any point; those overrides are left out.

### Activity diagram: one POI

*Diagram: One POI, from the opponent's tap to the next safe time (activity diagram · one POI across 3 swimlanes)*

The admin device makes both rule decisions that can reject or end a flow; phones only send taps and show results. The highlighted steps are question time, the only moment the speaker’s clock is paused.

## Domain model and events

The round is an append-only event log, and state is a pure function of it: `state = replay(log)`, which reduces the log with `apply`, starting from `initialState()`, and handles `UNDO` as described below. The first event, `ROUND_CREATED`, sets the config. The same reducer runs on the admin device and every phone. The relay never runs it.

### Principles

- **Timestamps, not countdowns.** State stores when a clock or countdown last started and how much was used, or was left, at that moment. Time left is derived from `now`. This is how a pause freezes question time and safe time: they store their remaining duration, not an end timestamp. No device runs a ticking counter as its source of truth.
- **Pure and deterministic.** `apply(state, event)` reads `event.at` for time and never calls `Date.now()`. Time-based transitions (end of question time, start of closing protected time, 0:00) are computed from state plus a `now` passed in. Events are applied in version order, but `at` does not always increase: an automatic event emitted late carries its computed due time (see Events).
- **Validated commands, recorded events.** Clients send commands (“request POI”). The authority validates them against the current state and rules, then appends an event or rejects the command with a reason. Admin actions on behalf of a debater go through the same checks.
- **Undo by appending.** `UNDO` is appended to the log like any other event. Nothing is ever removed, and version numbers only go up. Each `UNDO` cancels the latest round action that is not already cancelled (starting or ending a speech, pause, resume, or any POI action), together with the automatic events that came after that action. Name claims, claim releases, settings changes, `ROUND_CREATED`, `ROUND_CLOSED` and `UNDO` itself are never undone. The state is what replaying the log without the cancelled events gives. The authority then recomputes the automatic events and emits them again if they are still due. Several undos in a row cancel earlier and earlier actions; when nothing is left to cancel, `UNDO` is rejected with `NOTHING_TO_UNDO`. Undo never cancels the Start of a speech that has ended. A tapped Done or admin end is itself a later action and is cancelled first, so this happens only when a speech ended at 0:00 and the latest action left in it is its Start. Then `UNDO` is rejected with `NOTHING_TO_UNDO`, and nothing before that Start can be cancelled either. While a speech is running, undoing its Start is allowed. Undo means “as if it was never tapped”: the time between the cancelled action and the undo counts as it would have without that action, so after undoing a mis-tapped Accept, the speaking clock has run the whole time, and that time, question time included, is charged to the speaker.

### State

```ts
type PoiStatus = "pending" | "later";

interface RoundState {
  config: DebateConfig | null;           // null until ROUND_CREATED
  version: number;                       // events in the log, UNDO included; only goes up
  speechIndex: number;                   // index into config.speeches
  speech: SpeechState | null;            // null between speeches
  poolUsedMs: { prop: number; opp: number }; // interactive mode
  skipped: string[];                     // speech ids skipped (empty pool)
  claims: Record<string, string>;        // speakerId -> public device id, never the claim token
  finished: boolean;                     // every speech ended or skipped; undo can still reopen it (see Principles)
  closed: boolean;                       // ROUND_CLOSED: every copy of the log is being deleted
}

// A countdown that freezes while the speech is paused.
interface Countdown {
  remainingMs: number;                   // time left at `since` (or now, while frozen)
  since: number | null;                  // null while frozen
}

interface SpeechState {
  slotId: string;
  settings: SpeechSettings;              // copied from the config when the speech starts
  clock: { runningSince: number | null; usedMs: number }; // stopped when runningSince is null
  pausedByAdmin: boolean;
  safe: Countdown | null;                // blocks new requests only
  question: ({ askerId: string } & Countdown) | null;
  popups: Record<string, { status: PoiStatus; requestedAt: number }>; // askerId -> popup, one per opponent
}

// The settings a running speech keeps, whatever CONFIG_UPDATED changes later.
interface SpeechSettings {
  poiAllowed: boolean;
  limitMs: number;                       // speech length, or the team pool's size in interactive mode
  usedBeforeMs: number;                  // pool already used when the speech started (interactive), else 0
  openingProtectedMs: number;
  closingProtectedMs: number;
  questionMs: number;
  safeMs: number;
}
```

### Class diagram

*Diagram: One event log on the admin device derives the whole round state (class diagram · core package, 10 classes and 3 enumerations)*

The Authority (on the admin device) owns the event log and rebuilds RoundState from it; everything else is plain data. Popup.askerId and Question.askerId point to a Speaker on the other team; those links are left out of the drawing to keep it readable. The operations on RoundState are pure functions in `packages/core` that take `now` as a parameter.

### State diagrams

Two state machines carry every POI rule: one for the speech, one for each opponent’s popup. The reducer implements both; each arrow is an event from the Events table or a timer the authority fires. **These two diagrams are authoritative; the text describes the rest.**

#### Speech

```mermaid
stateDiagram-v2
    [*] --> Waiting
    Waiting --> Running: Start (speaker or admin)
    Running --> Paused: pause (admin)
    Paused --> Running: resume (admin), back to the exact inner state
    Running --> Ended: Done, time reaches 0:00, or admin ends
    Paused --> Ended: admin ends
    Ended --> [*]

    state Running {
        state entry <<choice>>
        [*] --> entry
        entry --> NoPOIs: [POIs not allowed in this speech]
        entry --> ClosingProtected: [time left at or below closing protected]
        entry --> OpeningProtected: [opening protected time not used up]
        entry --> Free: [opening protected time used up or set to 0]

        OpeningProtected --> Free: opening time over
        OpeningProtected --> ClosingProtected: closing time reached first (short time left)
        Free --> Safe: decline or later
        Safe --> Free: safe time over
        Free --> Question: accept
        Safe --> Question: accept
        Question --> Safe: question time over (clock resumes)
        Free --> ClosingProtected: closing time reached, all popups cleared
        Safe --> ClosingProtected: closing time reached, all popups cleared
    }

    note right of Paused
        Everything freezes: speaking clock, question time and safe time.
        Requests and answers are rejected with PAUSED.
    end note
    note left of Running
        The speaking clock is paused only in Question.
        Closing protected can never start during Question.
        In Question, the speaker's Done is rejected with QUESTION_ACTIVE.
    end note
```

At Start, when several entry guards hold, NoPOIs wins, then ClosingProtected: closing protected time wins over opening protected time. So a speech that starts with the closing protected length or less left goes straight to ClosingProtected. Free at entry happens in interactive mode once the pool’s opening protected time is used, and in either mode when opening protected time is set to 0.

Free and Safe together are open time, so “accept” leaves from either: the speaker can accept during safe time. Closing protected can start from Free or Safe, or straight from opening protected when little time is left, but never during a question, because the speaking clock is paused then. Pause keeps the exact inner state, so resuming returns to the state the speech was in, and question time and safe time continue where they stopped. The admin can also end a paused speech. Done ends the speech from any inner state except Question: question time always runs its full length, so only the admin can end the speech then.

#### Popup (one per opponent)

```mermaid
stateDiagram-v2
    [*] --> Pending: request [allowed]
    Pending --> Pending: request again (replaces it)
    Pending --> Later: later (safe time starts)
    Later --> Pending: request again (replaces it)
    Pending --> [*]: decline (safe time starts), accept (question time starts), or withdrawn
    Later --> [*]: decline (safe time starts), accept (question time starts), or withdrawn

    note right of Later
        All popups are removed when closing protected time starts
        or the speech ends.
        Pressing Later on a popup that is already Later is rejected.
        Answering one popup does not change the others.
    end note
```

A popup exists per opponent, never more than one. Asking again replaces it, both from Pending and from Later, and answering or withdrawing one popup leaves the others as they are.

### Derived values (pure functions of state and now)

- `usedMs(speech, now)` = `usedMs + (runningSince !== null ? now - runningSince : 0)`
- `remainingMs(state, now)`: speech length or team pool minus used time, never below 0. Between speeches, the time the next speech will have: its length in individual mode, or what is left of its team’s pool in interactive mode. 0 before the round is created and once it is finished.
- `countdownMs(countdown, now)`: question time or safe time left, frozen while paused, never below 0
- `phase(state, now)`: `waiting | openingProtected | open | closingProtected | question | noPois | finished`, returned with two flags: `safe` (safe time is running, only in open time) and `paused`. `noPois` is a speech without POIs (the replies). Between speeches the phase is `waiting`; `finished` means every speech is ended or skipped.
- `canRequest(state, now, askerId)` and `canAnswer(state, now, askerId?, answer?)`, used by both the reducer and the UI to enable buttons. When an action is not allowed, they return the rejection reason, so the UI can show why.

### Events

| Event | Sent by | Effect |
| --- | --- | --- |
| `ROUND_CREATED` | Admin | Stores the config. Always the first event |
| `CONFIG_UPDATED` | Admin | Replaces the config. Names change at once; a running speech keeps its timing and POI settings |
| `NAME_CLAIMED` | Debater | Binds a speaker to a public device id (never the claim token) |
| `CLAIM_RELEASED` | Admin | Frees a speaker for another device |
| `SPEECH_STARTED` | Speaker or admin | Starts the clock for the next speech and copies its settings from the config |
| `SPEECH_ENDED` | Speaker, admin, or automatic at 0:00 | Stops the clock, clears popups, advances or skips |
| `PAUSED` / `RESUMED` | Admin | Freezes or unfreezes the speaking clock, question time and safe time |
| `POI_REQUESTED` | Opponent | Sets that opponent’s popup to pending, with the request time (replaces any existing one) |
| `POI_WITHDRAWN` | Opponent | Removes that opponent’s popup; does not start safe time |
| `POI_DECLINED` | Speaker | Removes the popup, starts safe time (`safeMs`) |
| `POI_LATER` | Speaker | Marks the popup later, starts safe time (`safeMs`) |
| `POI_ACCEPTED` | Speaker | Removes the popup, stops the clock, starts question time (`questionMs`) |
| `QUESTION_ENDED` | Automatic | Restarts the clock, starts safe time (`safeMs`) |
| `POPUPS_CLEARED` | Automatic at closing protected time | Removes all popups |
| `UNDO` | Admin | Cancels the latest round action not already cancelled, and the automatic events after it (see Principles) |
| `ROUND_CLOSED` | Admin | Ends the round for good: every device and the relay delete their copy of the log |

The admin can send any debater event on that debater’s behalf.

Every event carries `type`, `version`, `at` (authority time) and `by`: the speaker id of the debater who acted, `admin` (also when acting on someone’s behalf), or `auto` for automatic events. The payload holds what the effect needs, such as the asker’s speaker id. The exact shapes of events and commands, with their Zod schemas, are defined in `packages/core` during milestone 1.

Automatic events (`QUESTION_ENDED`, `POPUPS_CLEARED`, `SPEECH_ENDED` at 0:00) are emitted only by the authority, at the exact computed time, so the log records them like any other event. Their `at` is always the computed due time, even when they are emitted late, for example after the admin tab reloads or after an undo.

### Rejections

A rejected command returns a reason code, which the UI shows as a translated message.

| Code | When |
| --- | --- |
| `NOT_OPPONENT` | A POI request or withdrawal from someone who is not an opponent of the speaker |
| `PROTECTED_TIME` | A POI request in opening or closing protected time |
| `SAFE_TIME` | A POI request during safe time |
| `QUESTION_ACTIVE` | A POI request, an answer, or the speaker’s Done during question time |
| `POI_NOT_ALLOWED` | A POI request in a speech without POIs (the replies) |
| `NOT_SPEAKER` | Start, Done or an answer from a debater who is not the current speaker |
| `NO_SUCH_POPUP` | An answer or a withdrawal for a popup that does not exist |
| `NOT_RUNNING` | A command that needs a running speech when none is running |
| `PAUSED` | A POI request, an answer, or the speaker’s Done while the admin has paused the speech |
| `NAME_TAKEN` | A claim for a name another device holds |
| `NOT_ADMIN` | An admin-only command from a debater |
| `BAD_TOKEN` | A debater command with a missing or wrong claim token |
| `INVALID_COMMAND` | A malformed command, or one that makes no sense in the current state: starting a speech while one is running, a device claiming a second name, Later on a popup that is already later, a settings change that does not keep the round’s structure, changes the speaking team’s pool, empties a pool with a speech still to give, changes the time mode after the first speech has started, or allows POIs in a reply (see Debate setup) |
| `NOTHING_TO_UNDO` | `UNDO` with no action left to cancel, including when the latest action is the Start of a speech that has ended |
| `POOL_EMPTY` | Start on a speech whose team’s pool is used up (interactive mode; only an undo can leave a pool so, see Debate setup) |
| `ROUND_FINISHED` | Any command after the round is finished, except `UNDO` and closing the round; and every command after the round is closed |
| `AUTHORITY_OFFLINE` | Sent by the relay, not the authority: no admin device is connected to receive the command |

When several codes apply, the authority returns the first in this order:

1. `INVALID_COMMAND` for a malformed command.
2. `ROUND_FINISHED` once the round is closed.
3. `NOT_ADMIN` for an admin-only command from a debater.
4. `BAD_TOKEN`.
5. `ROUND_FINISHED` once the round is finished, except for `UNDO` and closing the round.
6. The command’s own checks. These first check that a speech is running and that the sender may act in it (`NOT_RUNNING`, `NOT_SPEAKER`, `NOT_OPPONENT`, and `INVALID_COMMAND` for a wrong speech or asker). Then `PAUSED` comes before `QUESTION_ACTIVE`: while the admin pauses, a request, an answer or the speaker’s Done from someone allowed to send it gets `PAUSED`, even during question time. For Start, `POOL_EMPTY` comes last: after `INVALID_COMMAND` (a speech is running, or it is not the next speech) and `NOT_SPEAKER`.

## System architecture

The admin device is the authority: it validates every command and writes every event. A relay on Cloudflare (one Durable Object per round) passes messages between phones and the admin device and holds the log only until the admin closes the round (or 24 h after its last event). It makes no rule decisions and never runs the reducer.

*Diagram: The admin device decides; the relay only passes messages on (system architecture · phones, relay, admin device)*

Phones never talk to the admin device directly, because browsers cannot accept incoming connections; everything goes through the relay.

### Components

| Component | Runs on | Responsibility |
| --- | --- | --- |
| Core package | Admin device and phones; the relay uses only its message schemas | Types, config, reducer, derived values, command validation, Zod message schemas. Pure TypeScript, no I/O |
| Admin app | Admin’s laptop, shown on the projector | Setup, lobby, live control; hosts the authority; saves the log, the admin secret and the claim tokens in IndexedDB so a reload resumes the round; when it opens, deletes any stored round whose last event is more than 24 h old |
| Relay | Server | One Durable Object per round, named by the round code, holding every device’s WebSocket; forwards commands to the authority and events to everyone; answers clock-sync pings; stores the log for catch-up and deletes it when the admin closes the round, or 24 h after the last event (Durable Object alarm) |
| Debater app | Phones | Join, speaker view, opponent view, teammate view |
| Transcription endpoint | Server (the app’s Worker, apart from the relay) | Checks the club access code, runs Workers AI for transcripts and summaries, stores nothing (see Transcripts) |

### Round code and identity

- **Round code.** The admin device generates a 6-character code from 2–9 and A–Z without I, L and O (31 characters), so no characters look alike: no 0/O and no 1/I/L. If the code is already in use, the relay refuses it and the admin device generates a new one.
- **Admin secret.** The admin device creates a secret with the round and keeps it in IndexedDB. The relay accepts one authority connection per round, and only with that secret. A newer connection with the secret (for example after the admin tab reloads) replaces the older one, which the relay closes and which stops acting as the authority.
- **Claim tokens.** When a phone claims a name, it sends a random secret token and a public device id, both kept in its `localStorage`. `NAME_CLAIMED` records only the speaker id and the device id. The authority keeps the tokens outside the event log (in IndexedDB, next to the log) and checks the token on every debater command. A missing or wrong token is rejected with `BAD_TOKEN`, and releasing a claim invalidates its token.

### Message flow

1. An opponent taps Request POI. The phone sends a command: type, sender’s speaker id, claim token.
2. The relay forwards the command to the authority in that room. If no authority is connected, the relay rejects it with `AUTHORITY_OFFLINE`.
3. The authority checks it with the core rules. If valid, it appends an event with `at` (authority time) and the next `version`. If not, it returns a rejection with a reason code to that phone only.
4. The authority sends the event to the relay, which keeps it for catch-up and broadcasts it to every device in the room.
5. Every device applies the event with the same reducer and redraws.

### Sequence diagram: one accepted POI

*Diagram: One accepted POI: every tap goes through the admin laptop first (sequence diagram · one accepted POI across 4 devices)*

No phone changes its screen on its own: it sends a command, and changes only when the event comes back from the admin laptop through the relay. That keeps every screen in the same order of events, with version numbers n, n+1, n+2. A declined or postponed POI follows the same path as the accept, with POI\_DECLINED or POI\_LATER instead and no question time.

### Repository layout

```
debate-timer/
  packages/core/
    src/           types, config, events and commands (Zod), derived values, reducer, authority logic
    test/          one file per acceptance-test group, plus a purity check
  apps/web/        admin, join and debater routes; authority timers; IndexedDB log; translation files
  apps/worker/     Cloudflare Worker: serves the web app, one Durable Object per round, the transcription endpoint
  e2e/             Playwright tests: admin and phones as browser contexts
```

### Technology stack

TypeScript everywhere, so the same rules code runs on the admin device, the relay and the phones.

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript, strict mode | One language for core, web and relay; types catch rule mistakes early |
| Monorepo | pnpm workspaces | `core` is shared by web and relay without publishing a package |
| Web app | React with Vite | Large ecosystem, fast dev server, well known to coding agents |
| Routing | React Router | `/admin`, `/join/:code`, `/round/:code` |
| Styling | Tailwind CSS | The palette (see Visual design) is defined once as theme tokens. Logical utilities only (`ms-*`, `ps-*`, not `ml-*`, `pl-*`), so Arabic mirrors correctly |
| UI text | Translation files, one per language (fr, en, ar) | All UI text comes from them (see Languages) |
| Offline loading | `vite-plugin-pwa` (service worker) | Once opened, the admin page reloads without internet |
| Admin storage | IndexedDB via `idb` | The event log, admin secret and claim tokens survive a reload of the admin tab; cleared when the admin closes the round, or when the app opens more than 24 h after the round’s last event |
| QR code | `qrcode` package | Generates the join code in the lobby |
| Relay | Cloudflare Worker with one Durable Object per round | Every device in a round reaches the same single-threaded object, so no Redis or pub/sub is needed; use the hibernatable WebSocket API so idle stretches cost nothing; a Durable Object alarm deletes a round 24 h after its last event |
| Message validation | Zod | The same schemas on both ends reject malformed commands |
| Transcription (optional) | Workers AI through the app’s Worker: `@cf/openai/whisper-large-v3-turbo`, and an open model for summaries | Runs on the free daily neurons, with no other service; see Transcripts |
| Round data after the end | Not kept | No database: the round’s Durable Object deletes its stored log when the admin closes the round, or 24 h after its last event, and the admin device clears its copy the same way (its 24 h check runs when the admin app opens) |
| Unit tests | Vitest | Every acceptance test for the core |
| End-to-end tests | Playwright | Several browser contexts in one test play admin and phones |
| Hosting | Cloudflare Workers free plan: one Worker serves the web app as static assets and runs the relay’s Durable Objects. Deployed with Wrangler. Until milestone 4, it serves the static assets only (see Build plan, Club release) | Free for non-profit use. Free-plan limit: 100,000 Durable Object requests per day, and WebSocket messages count as requests; one round with about 10 phones uses a few thousand |

## Time sync, reconnection and offline

The admin device’s clock is the official time; every other device converts it to its own clock and derives time left locally on every animation frame.

### Clock sync

- On connect, and every 30 s after, every device (the admin device and each phone) sends 5 pings to the relay and records round-trip time. The relay answers each ping directly with its own time, so pings never travel on to the admin device.
- Each device’s offset to the relay = `relayTime - (sendTime + rtt / 2)`, taken from the sample with the lowest round-trip time.
- The admin device publishes its own offset to the relay, which sends it to every device on connect and whenever it changes. It is not an event and is not stored in the log.
- A phone converts to authority time with `authorityNow = Date.now() + phoneOffset - adminOffset` and displays `remainingMs(state, authorityNow)`. Target: all screens agree within 100 ms.
- Event timestamps (`at`) are always in authority time.

### Reconnection

- Every event carries a sequence number (`version`).
- A reconnecting client sends the last version it has and receives every event after it. A new client receives the whole log; a round has only a few hundred events, so no snapshot is needed.
- The client keeps its name claim through its claim token and device id in `localStorage` (see Round code and identity), so a reload or a lock-screen does not lose its identity.

### Offline (venue Wi-Fi drops)

- The admin device keeps running the round alone: it holds the full log, runs the reducer, emits automatic events, and the projector keeps showing it, because the projector shows the admin’s screen.
- Phones that lose connection show a clear “Reconnecting” banner over their last known state and keep displaying a derived countdown, marked as unofficial.
- Commands from a disconnected phone are not queued; a POI tapped offline is discarded, with a message. The admin can act on behalf of anyone during an outage.
- If a phone is connected but the admin device is not, the relay rejects the phone’s commands with `AUTHORITY_OFFLINE`, and the phone shows a message.
- When the network returns, the admin device pushes the events it recorded to the server, and phones catch up through the normal reconnection path.
- After the admin tab reloads, the authority rebuilds the state from IndexedDB and emits any automatic events that fell due meanwhile, each with its computed due time as `at`.

### Device behaviour

- Keep phone screens on during the round with the Screen Wake Lock API, and the admin laptop awake while it records (see Transcripts).
- Vibrate on popups and phase changes where the Vibration API exists; iOS Safari lacks it, so every alert also has a strong visual cue (full-screen colour change).

## Screens

Phones are the main surface; design mobile-first, portrait, one hand. Colour shows phase at a glance: one colour for protected time, one for open time, one for safe time, one for question time. Every screen uses the round’s language (see Languages).

### Admin

1. **Setup:** round language, the optional motion, team names, speakers and roles, time mode, the timing settings (speech length, reply length, team pools in interactive mode, protected, question and safe times), and the Record and transcribe switch (see Transcripts).
2. **Lobby:** the QR code, the list of speakers with claimed or unclaimed status, a button to release a claim, a Start round button. Start round only switches the admin screen to live control; it is not an event.
3. **Live control:** current speech, big clock, phase, all popups, Request POI on a debater’s behalf, controls for pause, resume, end speech, start next speech, undo, close round, the transcript while recording is on, and the settings (a gear), whose panel also opens the event log. Start next speech follows `canStart`, like the speaker’s Start button.

### Join (debater, after scanning)

- List of speaker names from the setup, grouped by team. Claimed names are disabled. Tapping a name claims it.

### Debater, while speaking

- Big time left, current phase, and when safe time or question time ends.
- Popup list, one row per opponent, oldest request first: name, status (pending or later), and the buttons Accept, Later, Decline (no Later on a popup that is already later). Buttons are disabled during question time and while paused.
- During question time: who is asking and the question countdown.
- Start button before the speech, Done button during it. Start is enabled only when `canStart` is true; when the team’s pool is used up, it is disabled and shows why (`POOL_EMPTY`). Done is disabled during question time and while paused.

### Debater, while an opponent speaks

- The speaker’s name and time left, and the phase.
- A large Request POI button, enabled only when `canRequest` is true; when disabled, it shows why (protected time, safe time, question in progress, paused).
- Own popup status: pending, later, or none, with a Withdraw button while there is a popup.

### Debater, teammate speaking

- The speaker’s name, time left and phase. No POI controls. In interactive mode, the remaining team pool.

### Admin live screen on the projector

- The admin’s laptop is connected to the projector, so the live control screen is what the room sees. There is no separate projector view.
- Most of the screen: the phase as a full-width band, the current speech label, the speaker name, the time left, the largest element on the screen (its limits are in Ergonomics, Accessibility), and the next speech. In interactive mode, both teams’ pools, each labelled with its side, then its team (“Proposition · <team>”, “الحكومة · <team>”). During question time, the band shows who is asking and the question countdown; they are not repeated under the clock. On a short screen, the next speech and the team pools give way to the clock, and in a very short speech area (on a small screen, with popups or a panel) the speech label and the speaker name too.
- The band, the content, the Request POI row and the control bar are the rows of one grid: the bars take their own space, and the content shrinks to what is left. Nothing overlaps, at any size (see Ergonomics).
- Beside the speech is one panel slot, or below it when the content is narrow or not much wider than it is tall (a portrait screen). It holds the POI popups while there are some, then the open panel: the settings, the event log or the transcript. The transcript, with its captions (see Transcripts), is a panel like the others, so it needs no new layout. The slot takes room only while it holds something; until then the speech has the full width. When it appears or goes, the speech changes size with a short transition (at once with reduced motion). Beside the speech it is a third of the width with popups only (15 to 26rem), and half the width with a panel (up to 44rem, and at least 30rem while the speech keeps room for its clock); in a short content area (22rem or less) it is 30rem with popups too, while the speech keeps room for its clock, so a popup’s buttons keep to one row. Below the speech it takes what the popups need, two thirds of the height with a panel, three quarters with both. The speech always keeps the room for the clock at its smallest.
- POI popups appear with requester names and their status, so the room sees who asked and how the speaker answered. They come first in the slot. Their buttons are never cut off: the slot always shows the POIs’ heading and first popup in full, without scrolling, and grows up to every popup, or 55% of the height below the speech, or 60% of the slot above an open panel; the list scrolls for the rest. The heading gives the number of popups, for example “Points of information (3)”, so a list that scrolls is never mistaken for one popup.
- Each popup is one row: the asker’s name, then Accept, Later, Decline and Withdraw, in that order, the buttons at least 44 px tall. A popup already answered Later cannot be answered Later again: in Later’s place it shows “Later”, its status, so the room sees how the speaker answered; there is no separate status badge (decided with the owner). A long name is cut with an ellipsis, its full text in a tooltip, never wrapped. Where the row cannot keep 8rem for the name (the popups alone beside the speech, a phone), the buttons go under the name, and wrap there if they must.
- While a speech with POIs runs, the admin can request a POI on an opponent’s behalf: one small secondary button per opponent, labelled with the debater’s name, in a row just above the control bar. They follow `canRequest`, like the phone’s button, and when disabled they show why. On a narrow or short screen, the label, with the reason under it, and the buttons share one compact row that scrolls sideways (a long name wraps inside its button). They stay small so they do not pull the room’s attention; the large primary Request POI button is on the opponents’ phones (see Debater, while an opponent speaks).
- Admin controls (pause, resume, end speech, start next, undo, release claim, change settings, close round) sit in a slim bar along the bottom edge, small and quiet, so they do not pull the room’s attention. They are grouped by use, in reading order: start next, or pause or resume, and undo; then, while recording is on, the Transcript panel’s button; then, at the inline end and apart from the rest, the actions that end something: end speech and close round; and last, in the bar’s corner at the inline end (bottom right in French and English, bottom left in Arabic), the settings. End speech and close round each ask for confirmation, and only closing the round cannot be undone. A line and a wide gap set them apart, at least 24 px from every other control in the bar; on a phone held upright they take a row of their own, with the settings. They and the settings never need a scroll to reach, on any screen (decided with the owner).
- The settings button is the usual gear icon (⚙), at least 44 px wide and tall, with an accessible label and a tooltip that say “Settings” in the round’s language. It keeps clear space from close round: at least 24 px (32 px on a wide screen, 24 px on a narrow one), like every ending action. It stays on the row of end speech and close round: where that row is tight (French on a narrow phone, or a short, narrow bar such as a 1024×768 projector at 200% zoom), their labels wrap onto two lines inside their buttons rather than take another row, and the gear never shrinks.
- A panel’s button opens its panel and closes it again; while its panel is open, the button is drawn pressed (filled, as a primary button). The panels have no Close button of their own. The settings form keeps its Cancel and Save, which are form actions.
- On a 1920×1080 projector or a 1366×768 laptop, the control bar never scrolls sideways, in any language, and every one of its buttons is whole (decided with the owner); also in a browser window on those screens, with the browser’s own bars and with Windows display scaling (1920×1080 at 150%, 1366×768 at 125%), even where that makes the window short. Only on a short screen (a laptop at 200% zoom, a phone held sideways) does the bar keep one row, so the content keeps its height: the frequent actions and the panel buttons scroll sideways, while end speech, close round and the gear stay fixed at its end, after the line and at least 24 px from the rest. A confirmation keeps its buttons in view too: on a short screen its question wraps beside them.
- No dialogs over the clock: confirmations appear inline in the control bar.
- The event log is hidden by default and is reached from the settings: the Settings panel has an Event log button (also when the settings can no longer change, after the last speech), which shows the log in its place, in the same panel slot, and the log has a Back to settings button. The gear closes either; it stays pressed while the log is open. Like the settings, the log goes beside the speech, or below it on a portrait screen, where the speech keeps a third of the height and at least the room for its clock. While popups wait, the panel comes below them and keeps at least its heading; where even that does not fit (a phone, a short screen), one scroll of the slot reaches it, the first popup still whole at the top (accepted by the owner).
- Setup and lobby are projected too: the lobby’s QR code is large enough to scan from the room, and the setup screen holds nothing private.

## Ergonomics

The screens follow Amélie Boucher’s twelve web ergonomics rules (*Ergonomie web*). Each rule is summarised in one line, then applied to this app. The rules hold on every screen and at every size the app must support: phones in portrait (360×640 and 390×844) and held sideways (640×360), tablets (768×1024), small laptops (1366×768), projectors (1024×768 and 1920×1080), browser zoom at 200%, and Arabic right-to-left.

### 1. Architecture

*The interface is structured so people know where they are and find things where they expect them.*

- Each moment of the round has one screen: setup, the lobby (once phones join, from milestone 5), then live control. During a speech, everything the admin needs is on the live screen, not behind a menu.
- The live screen has four zones, top to bottom: the phase band, the content (the speech, and the panel slot while it holds something), the Request POI row, the control bar. They keep this order for the whole round. The Request POI row is there only while a speech with POIs runs, and the panel slot only while it holds popups or a panel; the speech takes the space they leave, and the clock grows or shrinks with it, within its limits (see Accessibility).
- The POIs, the settings, the event log and the transcript share one panel slot, beside the speech or below it on a portrait screen. Nothing in the slot ever covers the clock.
- The event log is reached from the settings, where the round’s details are, and goes back to them; the control bar keeps only what the admin uses during a speech.

### 2. Visual organisation

*The layout shows what matters most first, and groups what belongs together.*

- The clock comes first: it is the largest element on the screen, as large as its area allows within its limits (see Accessibility). What it leaves goes to the other elements and to the space around them: the speech label, the speaker, the clock, the next speech and the pools stay one group in the middle of their area. When the panel slot needs room, the speech gives first the space around it, then the clock shrinks towards its smallest size, never below it; in a short speech area the next speech and the team pools give way (in interactive mode the clock is the speaking team’s pool), and in a very short one the speech label and speaker name too (decided with the owner). Then the band; the bars stay slim.
- When space is short, this comes first: the band and the bars, whole; the clock at its smallest size; the first popup in full, without scrolling; the other popups, by scrolling the list; the open panel, at least its heading (or the slot scrolls to it); then the speech’s other lines.
- The popups’ answer buttons are never cut off, at any supported size: the first popup always shows in full, the list scrolls for the others, and the speech shrinks to make room.
- Nothing ever overlaps. The band and the bars take their own rows in the layout; the content shrinks to the space between them and its content fits it. Only the popup list, the panels and, when even a panel’s heading does not fit, the panel slot scroll, inside their own area; on the live screen the window itself never scrolls.
- The panel slot appears only while it holds popups or a panel; until then the speech has the full width. When it appears or goes, the speech changes size with a short transition, not a jump.
- The control bar groups its controls by use: frequent ones first (Start, Pause or Resume, Undo), then the Transcript panel while recording is on, then, apart from the rest, the actions that end something (End speech, Close round), and last the settings gear, in the corner. Those three are always in view. The bar never scrolls on a 1920×1080 or 1366×768 screen; only on a short screen, when it is too narrow for the rest, do the frequent actions and the Transcript button scroll.

### 3. Consistency

*The same thing looks and behaves the same everywhere.*

- A phase’s own countdown (safe time, question time) appears in one place: the phase band, with who is asking during question time. It is not repeated under the clock.
- One style per kind of button (see Buttons), and one way to show why a control is disabled: its reason, written beside it, in the same style everywhere.
- The same words for the same things on every screen, in each language (see Languages).

### 4. Conventions

*People bring habits from other software; the app follows them.*

- Standard labels: Undo, Annuler and تراجع for undo; Pause and Resume.
- Settings is the usual gear icon (⚙) in the bottom corner, with a tooltip and an accessible label in the round’s language.
- A panel’s button works as a toggle: it opens and closes its panel, and is drawn pressed while the panel is open.
- Frequent actions come first in reading order, the ones that end something last, at the inline end, followed only by the settings gear in the corner. Arabic mirrors the whole layout through logical CSS properties and reading order, with no right-to-left rules of its own.
- Times as m:ss, in Western digits (see Clock display).

### 5. Information

*People always know the state of the round and the result of what they did.*

- The phase is always shown, in colour and in words (see Phase colours).
- A disabled control says why (except Undo, see Buttons). A rejected command shows its reason in the control bar for a few seconds. A failed save stays on screen until a save succeeds.

### 6. Understanding

*Every label and message is clear without explanation.*

- Labels name the action and, where it helps, its object: End speech, Close round, Request POI with each debater’s name.
- Names are shown exactly as typed. Phases are named, not only coloured.

### 7. Assistance

*The interface guides people toward the right action.*

- The setup form says which fields follow others (the team pools follow the lengths on the setup screen), and a field error says what is expected; a time field’s error also gives the format, with an example (5:00).
- A disabled control says why, so the admin knows what to wait for or what to change.

### 8. Error handling

*Errors are prevented first, then easy to recover from.*

- End speech and Close round sit apart from the frequent actions, so they are hard to hit by mistake, and each asks for confirmation inline in the control bar. Neither they nor their confirmation ever need a scroll to reach.
- Every round action can be undone, ending a speech included (see Undo by appending). Closing the round cannot: it deletes the round.
- Form errors appear beside their field, in words, and nothing is sent until they are fixed.

### 9. Speed

*Frequent tasks take as few steps as possible.*

- Frequent actions take one tap and ask for no confirmation; only End speech and Close round ask.
- After the first visit, the app opens from the device, even without a network.

### 10. Freedom

*People stay in control and can change their mind.*

- Undo for round actions, a way back from every confirmation, panels that close without saving (with the button that opened them), a way back from the event log to the settings, and settings that can change during the round within the rules (see Debate setup).

### 11. Accessibility

*Everyone can use the app, whatever their sight, device or language.*

- Text contrast passes WCAG AA at least (see Contrast rules), and colour is never the only signal.
- Readable from the back of the room: the clock, the band and the reasons beside disabled controls on the live screen are large, and in full `ink` (the Waiting band is at 60%, see Phase colours).
- The room is at most 10 m deep, which needs digits about 6–7 cm tall on the projected image. The clock’s digits (the height of a flat digit, such as 1) are between 12% and 22% of the window’s height, at every size and zoom: 12% is still readable from 10 m on a typical projector, and 22% keeps the clock the most prominent element without filling the screen. One exception, decided with the owner: on a phone held upright that is too narrow for the clock at 12% (a long time such as 17:00 on a tall phone), the clock fills the width instead and never overflows; a phone is not what the room reads from 10 m.
- At 200% browser zoom nothing overlaps or runs off the screen, and every button can be seen whole and tapped (in a list or a bar that scrolls, once scrolled to; End speech, Close round, the settings gear and a confirmation’s buttons without any scrolling). The bars keep to one row each on a short screen, and the secondary lines give way to the clock (see Visual organisation). Text sizes have minimums in `rem`, so zoom makes text larger; the clock alone is sized by its area and the window’s height. One limit, accepted by the owner: at 200% zoom on a 1024×768 projector or a tablet (a window of 512×384 or 384×512 CSS pixels), the bars, the clock at its smallest and a whole popup do not fit together. There the first popup is not whole as the screen first shows it: one scroll of the panel slot shows it whole, and every other rule holds.
- Buttons are at least 44 px tall on every screen, those in the confirmation bar included; the gear, which has no text, is at least 44 px wide too, and its name is its accessible label. Keyboard focus is always visible.
- Arabic is fully right-to-left, and names in any script display correctly (see Languages).

### 12. Satisfaction

*Using the app is calm and pleasant.*

- The live screen is stable: its zones keep their order, and what comes and goes does so with the round (the panel slot with the popups and panels, smoothly; the Request POI row with a speech that has POIs).
- The bars stay quiet, so the room watches the speech.

## Visual design

The app uses two brand colours on a white background: dark brown for text and strong states, peach for highlights.

| Token | Hex | Use |
| --- | --- | --- |
| `bg` | #FFFFFF | Page background |
| `ink` | #2C1200 | All text, borders, primary buttons |
| `accent` | #E4A77C | Highlights and fills, always with `ink` text on top |
| `accent-soft` | #F2D3BE | Light fill (accent mixed 50% with white) |
| `on-ink` | #FFFFFF | Text on `ink` backgrounds |
| `accept` | #0B3317 | Accept button only, with white text (about 14:1) |
| `decline` | #7E2126 | Decline button only, with white text (about 9.9:1) |

### Contrast rules

- `ink` on white is about 17.6:1 and `ink` on `accent` about 7.7:1; both pass WCAG AAA.
- `accent` on white is about 2.3:1, which fails for text. Never use peach for text, icons or thin lines on white.

### Phase colours

The phase is shown as a full-width band on phones and on the admin’s projected screen.

| Phase | Background | Text |
| --- | --- | --- |
| Protected (opening and closing) | `ink` | `on-ink` |
| Open time | `bg` with an `ink` border | `ink` |
| Safe time | `accent-soft` | `ink` |
| Question time | `accent` | `ink` |
| No POIs (a speech without POIs) | `ink` | `on-ink` |
| Waiting | `bg`, no border | `ink` at 60% opacity; shows only “Waiting”: the next speech, its speaker and its time are in the middle of the screen (decided with the owner) |
| Paused | `bg` with a dashed `ink` border and a large “Paused” label | `ink` |
| Round finished | `ink` | `on-ink` |

Every band also names its phase in words (Waiting, Protected, Open, Safe, Question, No POIs, Paused, Finished) in the round’s language, so colour is never the only signal. The band also carries its phase’s own countdown: safe time left during safe time, and who is asking with the question time left during question time. While recording is on, it also shows the recording indicator at its inline end (see Transcripts). Its text scales with the screen.

Waiting has no border, so it never looks like open time: the room must never confuse “POIs allowed” with “nothing running”. `ink` at 60% opacity on white is about 4.7:1, which passes WCAG AA.

### Clock display

- Time left is rounded up to the whole second, so the clock shows 0:01 until the last second is over and 0:00 appears exactly when time runs out. Question time and safe time are shown the same way.
- The clock and all numbers use Western digits 0–9 in every language, including Arabic.
- The clock is as large as its area allows, in width and in height, within its limits (digits between 12% and 22% of the window’s height, or the full width on a narrow phone, see Ergonomics, Accessibility), and never overflows it.

### Buttons

- Primary (Start, Done, and Request POI on the phones): `ink` background, `on-ink` text.
- Secondary: `bg` background, `ink` border and text. The admin’s Request POI buttons are small secondary buttons (see Admin live screen on the projector).
- Accept: `accept` background, white text, labelled “Accept”.
- Later: `accent` background, `ink` text, labelled “Later”.
- Decline: `decline` background, white text, labelled “Decline”.
- Green and red are used only on Accept and Decline, so they always mean the speaker’s answer. Labels stay on the buttons, since red and green look alike to many colour-blind people.
- Disabled: 40% opacity, with the reason written beside the button in full `ink`, never faded with it, and large enough to read from the room on the live screen. One exception, decided with the owner: a disabled Undo shows no reason; the disabled button is enough.
- Every label keeps at least 12 px between it and its button’s left and right edges, on every screen; an icon button (the settings gear) is square, at least 44 px.
- The labels above are the English texts. Every label is shown in the round’s language.

## Languages

French, English and Arabic are supported from the start.

- The admin picks one language for the whole round during setup (`language` in `DebateConfig`): the language of the debate and its motion. The admin screen and every phone use it; there is no per-device language picker.
- All UI text, including phase names and rejection messages, comes from translation files, one per language. No UI text is written directly in components.
- Arabic uses a full right-to-left layout: `dir="rtl"` and logical CSS properties only (`margin-inline-start`, not `margin-left`), so every screen mirrors correctly.
- The clock and all numbers use Western digits 0–9 in every language.
- Debater and team names are shown exactly as the admin typed them, in any script. Each name is isolated (for example with `<bdi>`), so a Latin name displays correctly on an Arabic screen, and the reverse.

## Transcripts

An optional feature for feedback sessions. The admin laptop records each speech, Cloudflare Workers AI transcribes it, the projected screen can show draft captions during the round, and after the round an open model writes summaries and highlights. The design follows a spike on read speech (FLEURS) in French, English and Modern Standard Arabic, in December 2026; the figures below come from it. The list at the end says what real debate recordings must confirm before this is built.

Five rules hold throughout:

- **The recording comes first.** Each chunk of audio is saved on the admin laptop, speech by speech, before it is sent, and recording works offline. Captions, transcripts and summaries are derived from it: they are always secondary and allowed to fail. A failure never stops, slows or changes the round, and while the debate lasts no audio is deleted before its text comes back; at its end, the final chunk still gets up to 60 s (see Export and deletion).
- **Off unless the admin turns it on**, for each round, and the room always sees when it is on.
- **Each speech is transcribed once.** The chunks sent for the captions also make the round’s transcript.
- **Audio only until its text comes back, text only until the round closes.** After that, only what the admin exports is kept.
- **Only the club spends its quota.** The transcription endpoint answers only requests that carry the club’s access code.

### Consent and the recording indicator

- The setup form and the settings panel have one switch, **Record and transcribe**, off by default for every new round (`recording` in `DebateConfig`). Recording and transcription go together: there is no way to record without transcribing. Without the club’s access code on the laptop (see Club access code), the switch is disabled, with its reason. It is part of the config, so the log records when it changed and, from milestone 5, every phone knows it too.
- Turning it on or off applies at once, even during a speech, unlike the timing settings. Off stops the microphone and the transcription at once: the text already transcribed stays, and the audio not yet transcribed is deleted, so its passages stay gaps. There is no other way to delete recordings during the round. Like every settings change, the switch is never undone.
- While recording is on, the phase band shows a **recording indicator** at its inline end: a filled dot and the word “Recording” while the microphone is capturing (a speech is running), and “Recording on”, without the dot, between speeches and while paused. It is drawn in the band’s text colour, never red (red means Decline only, see Buttons), and says what it means in words, so colour is never the only signal. It belongs to the band, so it is always in view (see Ergonomics). From milestone 5, the phones show the same indicator.
- The app makes recording visible and keeps it off by default. Asking the debaters for their consent (and, for minors, whoever the club’s rules require) stays the club’s responsibility.
- If the microphone is refused or lost, the indicator says “Recording failed” with the reason, and the round carries on.

### Recording on the admin laptop

- The admin laptop records its microphone (built-in or external) through the browser. It records while a speech is running, question time included, and not while the admin has paused it, nor between speeches.
- **One recording per speech, split by the log.** Each piece of audio is stamped with authority time (the laptop’s own clock, since it is the authority) and belongs to the `SPEECH_STARTED` that began it. So the transcript knows from the log who is speaking: the speech’s speaker, and during question time the asker (from `POI_ACCEPTED` to `QUESTION_ENDED`). The log’s POI events appear in the transcript as markers: who asked, when, and how the speaker answered.
- An undone Start discards the chunks recorded since that Start, and their text. An undone end lets the speech’s recording continue where it stopped.
- Each chunk’s audio is saved in IndexedDB as soon as it is cut, before it is sent, and deleted as soon as its text comes back (see Export and deletion). A reload or a crash loses at most the chunk being cut.
- **The laptop stays awake.** While recording is on, the admin app holds a Screen Wake Lock (brought forward from milestone 6 for rounds that record), and takes it again whenever the page becomes visible. Where the browser has no Wake Lock, a warning beside the switch and in the Transcript panel says that the laptop going to sleep would stop the recording.

### Cutting the audio into chunks

For transcription, a voice-activity detector (VAD) on the laptop cuts each speech into chunks at pauses, as the audio comes in, deciding with only what it has heard so far.

- **At pauses, preferably long ones.** A chunk is cut at the first pause of about 0.7 s (0.6–0.8 s) once it holds 5 s of audio. From 16 s, a pause of 0.3 s is enough. At 20 s without one, it is cut at the quietest 100 ms of its last 8 s. The end of a speech always cuts.
- **Silence is never sent.** Each stretch of speech keeps 0.2 s of margin on each side, and longer pauses inside a chunk are shortened to those margins. A chunk with less than 0.5 s of speech is not sent.
- **1 s of overlap at each cut.** Each chunk after the first starts with the last second of the previous one. A word heard in both is kept from the chunk where its middle falls in that chunk’s half of the overlap, using the word timings Whisper returns.
- **Starting values,** to tune on real recordings (see To verify): a 20 ms frame is speech when it is 15 dB above the noise floor (the 10th percentile of the last 10 s); speech starts after 60 ms of it, and a pause after 0.3 s without it.
- Each chunk is a self-contained audio file (compressed where the browser can encode it), kept in IndexedDB until its text comes back.

Why: in the spike, fixed 30 s chunks put text on screen a median 18–20 s after the words were said (at worst 43 s), damaged words at 44–60% of their cuts, and Whisper filled their ends with stock phrases. Chunks cut at pauses brought the median delay down to 6–8 s (at worst 19–24 s), split no word, produced no stock phrase and used 14–24% fewer neurons. The damage they still did was all at short pauses in the middle of a sentence, hence the longer pause; and 2 s of overlap had brought the damage at 30 s cuts close to zero, hence the overlap.

### Transcription

- When the laptop is online and has the club’s access code, it sends each chunk, oldest first, to the app’s own transcription endpoint (see Club access code). The endpoint runs Workers AI’s `@cf/openai/whisper-large-v3-turbo` with the round’s language: `fr`, `en` or `ar`. **Arabic rounds are debated in Modern Standard Arabic** (no Darija), so Arabic transcription targets MSA.
- **Every request has a timeout** of 20 s (the spike’s slowest answer took 15 s). A chunk that fails or times out is sent again later, up to three times, then again whenever the connection returns, until its audio is deleted after the debate ends (see Export and deletion).
- Chunks are transcribed whether or not the captions are shown, so the transcript is ready when the round ends.
- The endpoint never stores audio or text and logs neither. Cloudflare lists this model as zero data retention.
- `no_speech_threshold` is not used: in the spike the model gave every segment a no-speech score of about 0, made-up text included, so the setting changed nothing.

### Made-up phrases

Whisper sometimes writes text nobody said, mostly over silence or at the end of a chunk: stock phrases from the subtitles it learned from, or a sentence repeated in a loop. The laptop filters them before any text is shown or kept.

- **A list of known phrases per language.** A segment whose whole text is a listed phrase (ignoring case, punctuation and Arabic short vowels) is dropped. The list starts with the phrases the spike found and common ones like them:
  - Arabic: “اشتركوا في القناة”, “ترجمة نانسي قنقر”, “شكرا للمشاهدة”
  - French: “Sous-titrage ST’ 501”, “Sous-titres réalisés par la communauté d’Amara.org”, “Merci d’avoir regardé cette vidéo”
  - English: “Thanks for watching”, “Subtitles by the Amara.org community”, “Please subscribe”
- **Loops.** A segment repeated three or more times in a row is kept once.
- The list is data, not code, and grows with what real recordings show.

### Captions

- **Off by default.** The captions are the **Transcript** panel, open during a speech. Like the settings and the event log, it is closed when the round starts. The admin opens it with the Transcript button, which joins the control bar’s panels group while recording is on. It goes in the panel slot (see Admin live screen on the projector): after the POIs, one open panel at a time, never over the clock.
- **Marked as draft.** The panel’s heading says the text is an automatic draft that may contain errors, in the round’s language. The text stays in `ink`; no new colour.
- New text comes at the end, in chunk order, each passage labelled with who is speaking, and the panel follows it unless the admin has scrolled back. The text is large enough to read from the room, like the reasons beside disabled controls.
- **A late chunk is a marked gap.** When a chunk’s text is not back after the timeout, the panel shows a marker in its place (“not transcribed yet”) and goes on with the next chunks, still in order. When the text arrives later, it replaces the marker. A chunk never appears before an earlier one: it waits until the earlier one is shown or marked.
- When the laptop is offline, its access code is refused, or the daily quota is used up, the panel says so in one line. Recording carries on.
- Expected delay, from the spike: text appears a median 6–8 s after the words are said, at worst 19–24 s, and up to 20 s more behind a late chunk.

### Lab experiment: live captions from Chrome’s speech recognition

**An experiment for the transcripts lab only** (branch `transcripts-v1`, Worker `minuteur-gd-lab`), decided by the owner on 2026-12-24 after the lab’s first test, to bring the captions’ delay down from Whisper’s 6–8 s to about a second. It is not part of the feature as specified above until the owner decides, after the lab’s tests. It departs from this section on three points, on purpose: the captions are not the transcript’s text (two recognitions instead of “each speech is transcribed once”), the room’s audio also goes to Google, whose speech service has no zero-retention promise like Cloudflare’s, and these captions need the network.

- **Captions only.** While Record and transcribe is on and the browser has speech recognition (the Web Speech API, `webkitSpeechRecognition` in Chrome), the captions come from it: continuous, with interim results, in the round’s language (`fr-FR`, `en-US`, and `ar-SA` for Modern Standard Arabic). It runs only while a speech runs, as recording does: not while paused, nor between speeches.
- **The saved transcript does not change.** It is still made of the Whisper chunks, and it alone makes the full transcript and the export. The browser’s words are never saved, never shown between speeches and never exported, and the two are never mixed in one display.
- **Interim words** show as they come, and the final text replaces them.
- **It restarts by itself.** Chrome’s recognition stops after a silence or a network error; it is started again at once, without a message. Only when it keeps failing (three starts in a row that end in an error, or within 1 s, without a word) does the panel say so in one line, and Whisper’s captions stand in until words come again; it keeps trying, less and less often (up to every 30 s). A refused permission or an unsupported language stops it until the next speech.
- **Where the browser has no speech recognition**, the captions are Whisper’s, as above.
- **The last 15 s.** During a speech (paused or not), the Transcript panel shows all the caption text recognised in the last 15 seconds, by the time each phrase was recognised (for Whisper’s captions, the time its chunk’s text came back), centred, `on-ink` on `ink`. Older text drops off the top as it passes 15 s. The 15 s is one constant, `CAPTION_WINDOW_MS` in `captionView.ts`. The newest sentence (the words being said, otherwise the last phrase from its last sentence end) is in full colour; older text in the window is slightly faded. New lines slide up smoothly (at once with reduced motion); nothing scrolls.
- **A size for 15 s of text.** The text is sized so that 15 s at a normal pace (about 15 characters a second) fits the panel’s free height without scrolling, and smaller only while there is more text than that, but never under the size readable from 10 m: 4% of the window’s height, and at least 24 px. If the text still does not fit at that size, the oldest lines go first, faded out at the top.
- **Never cut.** The newest line of the captions is always whole at the bottom of the caption box, and neither the box nor the panel has a scrollbar. When popups take room above the Transcript panel, the box gets shorter and shows less of the 15 s window, the oldest lines leaving first, and the text may shrink down to its smallest size (4% of the window’s height, at least 24 px). The panel never gets less than one line of captions under a speaker’s name: the popups give way first, down to their first popup in full. Decided with the owner on 2026-12-24.
- **Each speaker’s name** is a small label above their text (the asker during question time), and stays shown when there is no text. The same holds with Whisper’s captions. The full Whisper transcript, with Export (.txt), shows only between speeches and after the round.
- **Said before it is turned on.** A line under the Record and transcribe switch says, in the round’s language: “Live captions use Google speech recognition in Chrome; audio is sent to Google and Cloudflare.”

On the live screen, the lab departs from this section on three more points, at the owner’s request on 2026-12-24, to give the captions the most room:

- **No recording indicator.** The phase band no longer shows the recording indicator, neither “Recording” nor “Recording on” nor “Recording failed” (a departure from the rule that the room always sees when recording is on, from Consent and the recording indicator, and from the band’s description in Phase colours). The room no longer sees on screen that the round records; the club tells it before the round. A refused or lost microphone is said only in the Transcript panel, and the round carries on.
- **No draft line.** The Transcript panel no longer says that its text is an automatic draft that may contain errors (a departure from Captions, “Marked as draft”).
- **The panel’s title in the band.** While the Transcript panel is open, its title (“Transcript”, in the round’s language) sits in the phase band, at its inline end, and the panel has no heading of its own. During a speech the caption box starts right under the band and takes the panel’s full height.

### The round’s transcript

- The transcript is the chunks’ text joined in order, speech by speech, with the overlap removed and the made-up phrases filtered, each passage labelled with its speaker (or the asker during question time), with the POI markers from the log. A chunk whose text never came back (its audio deleted after the debate ended or when recording was turned off) is marked as a gap, so a reader knows something is missing.
- It is the same text as the captions: nothing is transcribed twice. In the spike, chunks cut at pauses were as accurate as whole files (word error rate 6.3% against 6.8% in French, 10.9% against 10.3% in MSA).
- Between speeches and after the round, the Transcript panel shows the whole transcript so far, with Export and Summarize, and the neurons the round has used (each answer reports its own count).

### Summaries and highlights

- Once the round is finished, the admin can tap **Summarize**. The laptop sends the transcript to the endpoint, which runs one open model on Workers AI with a fixed prompt in the round’s language (MSA for Arabic). It summarises speech by speech, then the round from the speech summaries, so each request stays small.
- For each speech: its main arguments, its rebuttals, and its POIs (asked, accepted, declined). For the round: the main clashes between the teams, and highlights.
- **Highlights are exact quotes.** The laptop checks that each highlight appears word for word in the transcript, ignoring case, punctuation and Arabic short vowels (the same comparison as the made-up phrase filter), and drops any that does not.
- **For training and feedback sessions,** not for judging official rounds. Summaries describe the debate: they never score, rank or name a winner (see Non-goals). They appear under the transcript, marked as generated text that may be wrong, and the admin can generate them again.
- The model is chosen by testing (see To verify), among the open models on Workers AI that handle French, English and MSA.
- The setup form gets an optional **Motion** field (`motion` in `DebateConfig`). It is shown in the transcript and in exports, and given to the summary model.

### Export and deletion

- The admin can export the transcript and the summaries, together or apart, as a text file (UTF-8) or as a PDF. The PDF comes from a print layout of the transcript through the browser’s own Save as PDF, so Arabic shaping and right-to-left come from the browser, with the bundled fonts and no PDF library.
- An export holds the round’s date, motion, teams and speakers, then each speech’s transcript, then the summaries. It never holds audio, the access code, device ids or claim tokens.
- **Audio is kept only until its text comes back.** Each chunk’s audio is deleted as soon as its transcript arrives.
- **When the debate ends** (the last speech ends and the round is finished), the final chunk (the last one recorded) is cut and sent at once, even while another request is on its way. All the audio left is deleted as soon as the final chunk’s text comes back, or 60 s after the debate ended, whichever comes first. Until then the waiting chunks are still sent. Once the final chunk’s text is back nothing more is sent, but a request already on its way may still finish (if it fails, its audio is deleted then); at the 60 s every request still on its way is cancelled. Every chunk whose audio is deleted before its text came back (for example, while offline) stays marked as a gap in the transcript. If the final chunk’s text is already back when the debate ends, the audio left is deleted at once. The 60 s count from the end in the log, so a reload does not extend them. If an undo reopens the last speech, recording resumes, and passages already deleted stay gaps. Audio is never exported.
- **The text stays until the round closes.** The transcript and the summaries are deleted with the log (`ROUND_CLOSED`), and by the same 24 h rule as the log. After that, only what the admin exported is kept.
- While the transcript has changed since its last export, the Close round confirmation says that it will be deleted.

### Club access code

- Transcription and summaries go through the app’s own Worker, at routes such as `/api/transcribe` and `/api/summarize`, separate from the relay. The relay stays as it is (see System architecture): audio, captions and transcripts never go through it and never reach the phones.
- The Worker answers only requests that carry the club’s access code. The owner sets the code as a Worker secret (`wrangler secret put`), long enough not to be guessed: at least 16 characters. Changing it locks out every laptop until it enters the new code.
- The admin enters the code once per laptop, in a masked field, so the projected screen never shows it (the setup screen holds nothing private). The laptop keeps it in its own storage, outside any round: it is not round data, so closing a round does not delete it. Like the claim tokens and the admin secret, it never enters the event log or an export.
- A wrong code gets `401`. The laptop stops sending, says the code was refused, and keeps its chunks until a correct code is entered or their audio is deleted after the debate ends (see Export and deletion).
- The endpoint is not a general AI proxy: it runs only its two fixed models with fixed settings, and checks the language (`fr`, `en` or `ar`) and the size of each chunk (at most 30 s of audio).

### Free-plan limits and the daily quota

| Limit | Free plan | What it means here |
| --- | --- | --- |
| Workers AI | 10,000 neurons a day for the whole Cloudflare account, reset at 00:00 UTC | Shared by every laptop that uses the club’s code that day |
| Whisper large v3 turbo | 46.63 neurons per audio minute, counted to the second (measured in the spike) | Short chunks cost no more than long ones; silence that is not sent costs nothing |
| One round, before summaries | About 1,500–1,800 neurons for a club round (5:00 and 2:00), 2,400–2,900 for a full WSD round (8:00 and 4:00), overlap included | Three to six rounds a day |
| Summaries | To measure with the chosen model (see To verify) | |
| Worker requests | 100,000 a day, 10 ms of CPU each | A round sends a few hundred chunks. The endpoint does almost no work itself; waiting for Workers AI uses no CPU |

- When the day’s neurons are used up, Workers AI refuses every request until 00:00 UTC. The endpoint answers `429` with `QUOTA_EXHAUSTED` and the reset time. The laptop stops sending and keeps every chunk, and the Transcript panel says that transcription resumes after the reset, given in local time. Recording and the round carry on.
- The waiting chunks are sent after the reset if the debate is still going, and their gaps fill in. When the debate ends first, their audio is deleted with the rest (see Export and deletion), and those passages stay marked as gaps in the transcript and in exports, with the reason.
- Summarize is disabled, with its reason, while the quota is used up.

### Offline

- Recording and cutting need no network: their code ships with the app and its service worker (see Technology stack, Offline loading). Chunks wait in IndexedDB and are sent in order when the connection returns, and the captions resume with them.
- The audio waits only while the debate lasts. If the connection is still down 60 s after the debate ends, the waiting audio is deleted with the rest (see Export and deletion), and those passages stay gaps.
- After a reload, the laptop finds the waiting chunks and the transcript in IndexedDB, sends what is still waiting, and records again if a speech is running and recording is on.

### Tests

- The VAD, the cuts, the overlap removal, the phrase filter, the highlight check and the order of captions (gaps included) are pure functions in `apps/web`, unit-tested with audio the tests generate themselves, along with the items under Acceptance tests, Transcripts. No recording ever enters the repository; `.gitignore` refuses audio and video files.
- End-to-end tests use the browser’s fake microphone and answer the endpoint themselves, so no test spends neurons.

### To verify with real recordings

The spike used clean read speech. Before this is built, the same tests run on real debate recordings (`spikes/transcripts` on the branch `transcripts-spike`), to settle what the figures above only suggest:

- **Accuracy on real debate speech** in all three languages, at normal debate speed: word error rate against a hand-checked transcript of a few minutes per language.
- **Two voices during POIs:** the asker’s question, and the speaker talking over it.
- **Room noise and applause,** with the laptop’s built-in microphone and with an external one.
- **The VAD settings:** the pause lengths (0.6–0.8 s, and 0.3 s from 16 s), the noise threshold and the 1 s overlap, judged by words damaged at cuts, delay and neurons.
- **An initial prompt** with the motion and the debaters’ names: the model’s input lists `initial_prompt`. Does it improve the names, and does it cause made-up text?
- **Made-up phrases** that real recordings produce, to extend the list.
- **The summary model:** which open model on Workers AI summarises French, English and MSA debates best, and how many neurons a round’s summaries use.

## Acceptance tests

Each rule becomes a reducer test with fixed timestamps; no test may depend on the real clock. Times below use opening protected 60 s, closing protected 30 s, question 15 s, safe time S (`DEFAULT_SAFE_MS`, 15 s for now), speech 8:00 in individual mode.

### Requesting

- [ ] A request at 0:59 is rejected with `PROTECTED_TIME`; at 1:00 it is accepted.
- [ ] A request with 0:30 or less remaining is rejected with `PROTECTED_TIME`.
- [ ] A request from the speaker’s teammate is rejected with `NOT_OPPONENT`.
- [ ] A request during a reply speech is rejected with `POI_NOT_ALLOWED`.
- [ ] A request during safe time is rejected with `SAFE_TIME`.
- [ ] A request during question time is rejected with `QUESTION_ACTIVE`.
- [ ] Two opponents can each have a pending popup at once.
- [ ] A second request from the same opponent replaces their popup; there is still one popup for them.
- [ ] A new request from an opponent whose popup is later replaces it with pending.
- [ ] A request while the admin has paused the speech is rejected with `PAUSED`.

### Protected time

- [ ] Opening protected time is counted in speaking time: an admin pause during it does not shorten it.
- [ ] When opening and closing protected time overlap, closing protected time wins and there is no open time.

### Withdrawing

- [ ] An opponent can withdraw their pending or later popup; it is removed and safe time does not start.
- [ ] Withdrawing when there is no popup is rejected with `NO_SUCH_POPUP`.

### Answering

- [ ] Decline removes the popup and starts S of safe time at `at`; the clock keeps running.
- [ ] Later keeps the popup as later and starts S of safe time at `at`; the clock keeps running.
- [ ] Accept removes the popup, pauses the clock and starts question time.
- [ ] Accept during safe time is allowed.
- [ ] Accepting a later popup is allowed.
- [ ] Declining a later popup is allowed.
- [ ] Later on a popup that is already later is rejected with `INVALID_COMMAND`.
- [ ] Any answer during question time is rejected with `QUESTION_ACTIVE`.
- [ ] Any answer while the admin has paused the speech is rejected with `PAUSED`.
- [ ] Answering one popup leaves the others unchanged.
- [ ] Popups are listed oldest request first; a replacing request moves to the end.

### Question time and clock

- [ ] Time used does not grow during question time.
- [ ] At question end the clock resumes and S of safe time starts at the question’s end.
- [ ] Question time is not charged to either team pool in interactive mode.
- [ ] Between speeches, the clock shows the time the next speech will have: its length in individual mode, or what is left of its team’s pool in interactive mode.
- [ ] With one accepted POI, an 8:00 speech ends after exactly 8:00 of speaking time, which is 8:15 after Start in authority time: question time is never charged to the speaker.

### Clearing and ending

- [ ] When closing protected time starts, all popups (pending and later) are cleared.
- [ ] At 0:00 the speech ends automatically with no grace.
- [ ] Done ends the speech early; unused time is lost in individual mode.
- [ ] Ending a speech clears all popups.
- [ ] While paused, the admin can end the speech; the speaker’s Done is rejected with `PAUSED`.
- [ ] During question time, the speaker’s Done is rejected with `QUESTION_ACTIVE`; the admin can still end the speech.
- [ ] After the last speech ends, the round is finished but the log is kept, so Undo can still reopen the last speech after a tapped Done or admin end.
- [ ] Commands after the round is finished are rejected with `ROUND_FINISHED`, except `UNDO` and closing the round.

### Interactive mode

- [ ] Speakers draw from their team’s pool in the fixed order.
- [ ] If a speaker empties the pool, the team’s remaining speeches are skipped, including its reply.
- [ ] The other team’s pool is unaffected.
- [ ] Opening protected time covers the first 60 s of the team’s pool: a speaker who starts after 40 s of the pool are used gets 20 s, and one who starts after 60 s gets none.
- [ ] Closing protected time is the last 30 s of the team’s pool.
- [ ] The reply speech draws from the team pool and never has POIs: a config that allows them in a reply is rejected with `INVALID_COMMAND`.
- [ ] In interactive mode, a change to the pool of the team that is speaking is rejected with `INVALID_COMMAND` until that speech ends.
- [ ] A settings change that leaves a team’s pool at or below what the team has already used, while it still has a speech to give, is rejected with `INVALID_COMMAND`.
- [ ] A settings change never skips a speech, even when an undo replays it against an earlier state: a speech whose team’s pool is empty waits, showing 0:00, until the admin raises the pool.
- [ ] A speech that ends before 0:00 never skips speeches, even when an undo has left a team’s pool used up: that team’s next speech waits at 0:00 until the admin raises the pool.
- [ ] Start on a speech whose team’s pool is used up is rejected with `POOL_EMPTY`, and `canStart` gives that reason, until the admin raises the pool.

### Admin and sync

- [ ] Undo after a mis-tapped Accept restores the popup, the clock and safe time exactly.
- [ ] Undo is appended as an event: the log only grows and version numbers only go up.
- [ ] Two undos in a row cancel the last two actions.
- [ ] Undo also cancels the automatic events that came after the undone action; they are emitted again if still due.
- [ ] Undo with no action left to cancel is rejected with `NOTHING_TO_UNDO`.
- [ ] Undo never cancels the Start of a speech that has ended: after a speech ends at 0:00 with nothing tapped since its Start, Undo is rejected with `NOTHING_TO_UNDO`. While a speech is running, Undo can cancel its Start.
- [ ] A settings change must keep the speech ids, the speaker ids in their order, and the speaker of the running speech and every speech before it; otherwise it is rejected with `INVALID_COMMAND`.
- [ ] Changing the time mode after the first speech has started is rejected with `INVALID_COMMAND`.
- [ ] Undo skips name claims, claim releases and settings changes: it cancels the latest round action before them.
- [ ] Pause and resume do not change time left, question time left or safe time left.
- [ ] A timing or POI change during a speech changes nothing in that speech; the next speech uses it.
- [ ] A name change shows at once, even during a speech.
- [ ] An admin-only command from a debater is rejected with `NOT_ADMIN`.
- [ ] A debater command with a missing or wrong claim token is rejected with `BAD_TOKEN`.
- [ ] When several rejections apply, the first in the order under Rejections wins: a closed round gets `ROUND_FINISHED` before anything but a malformed command; after the round is finished, a debater’s admin-only command gets `NOT_ADMIN` and a wrong token gets `BAD_TOKEN`; while paused, even during question time, a request, an answer or Done from someone allowed to send it gets `PAUSED`.
- [ ] An automatic event emitted late carries its computed due time as `at`, even when that is earlier than the previous event’s: a Done tapped with 10 s left and undone 15 s later ends the speech again at exactly 0:00, 5 s before the undo.
- [ ] A round whose last event is more than 24 h old counts as expired, so the relay and the admin app delete it.
- [ ] Replaying the full log from scratch gives the same state as applying events live.
- [ ] A client that reconnects with an old version receives the missing events and reaches the same state.
- [ ] A name already claimed is rejected with `NAME_TAKEN` until the admin releases it.
- [ ] Turning Record and transcribe on or off is accepted whenever settings can change, even during a speech, and changes nothing in the speech’s timing.
- [ ] A config without `recording` reads as Record and transcribe off.

### Transcripts

These run as unit tests in `apps/web`, not as reducer tests: recording and transcripts are app code, outside core. They use fake chunks and fake transcription answers, and audio the tests generate themselves.

- [ ] One switch, Record and transcribe, turns recording and transcription on and off together: while it is off, the microphone is not used and nothing is sent; while it is on, every chunk recorded is sent for transcription.
- [ ] Without the club’s access code on the laptop, Record and transcribe is disabled, with its reason.
- [ ] A chunk’s audio is deleted as soon as its transcript arrives.
- [ ] When the debate ends (the last speech ends and the round is finished), the final chunk is cut and sent at once, and as soon as its text comes back all the audio left is deleted, even chunks not yet transcribed, except a request already on its way, which may still finish; the deleted passages are marked as gaps in the transcript.
- [ ] If the final chunk’s text has not come back 60 s after the debate ends, all the audio left is deleted then, the final chunk’s included, and their passages are marked as gaps in the transcript.
- [ ] The transcript stays after the debate ends, until the round closes; closing the round deletes it with the log.
- [ ] A highlight that appears word for word in the transcript, ignoring case, punctuation and Arabic short vowels, is kept.
- [ ] A highlight that does not appear word for word in the transcript is dropped, even when only one word differs.

## Build plan

Build from the inside out: rules first, network last. Each milestone ends with something that runs.

1. **Core package.** Types, config, reducer, derived values, command validation, and every acceptance test above. No UI, no network.
2. **Single-device mode.** The admin screen runs a full round on one device, including POIs tapped on the admin’s screen, in French, English and Arabic (right-to-left) from the start. Usable at a real round already.
3. **Projected layout.** Make the admin live screen readable from the back of the room when projected.
4. **Relay and rooms.** Cloudflare Worker with one Durable Object per round, round codes, the admin secret, commands to the authority, events out to everyone, version numbers and catch-up, and the 24 h deletion alarm.
5. **Join and phones.** QR code, name claiming, claim tokens, and the three debater views.
6. **Clock sync and offline.** Offset estimation against the relay, Reconnecting banner, outage handling, Wake Lock and vibration.
7. **Polish.** Timing presets stored on the admin device, and visual polish for the projected screen.

**Club release.** After milestone 2, the single-device version goes to the owner’s debate club for testing, and milestones 3–6 wait for its feedback. It brings two pieces forward: offline loading with `vite-plugin-pwa` (from milestone 6), so the admin page opens and reloads without internet after a first visit, and hosting on Cloudflare as a static site, served by Workers static assets with no Worker script and no Durable Objects (from milestone 4).

**Transcripts.** Not before the tests on real recordings (see Transcripts, To verify with real recordings). It needs no relay, so it can follow the club release on a single device. It brings the first Worker script: the transcription endpoint with a Workers AI binding, in `apps/worker`, which milestone 4 then extends with the relay. It also brings the Screen Wake Lock forward from milestone 6, for the admin laptop while it records.

## Instructions for the coding agent

- Work milestone by milestone, in order. Do not start a milestone until the previous one’s tests pass.
- Treat the POI rules and the acceptance tests as the source of truth. If code and spec disagree, ask; do not change the rules silently.
- Keep `packages/core` free of I/O, timers, `Date.now()` and framework imports, so it runs unchanged on the admin device, the server and the phones.
- Use TypeScript in strict mode everywhere, and Vitest for the core tests.
- Inject time: every function that needs the current time takes `now` as a parameter.
- Prefer small, reviewable commits, one rule or feature each.
- Run the Worker and its Durable Objects locally with `wrangler dev`, and deploy with `wrangler deploy`.
- Keep the relay thin: it forwards commands and events, answers clock-sync pings and stores the round’s log, nothing more. All rules live in `packages/core`, so the relay could later be rewritten as a plain Node server without touching the app.
- Take all UI text from the translation files, and use logical CSS properties only, so Arabic mirrors correctly.
- Use only free-plan features: SQLite-backed Durable Objects, static assets, no paid add-ons.

## Open questions

- **Safe time length:** what is the final default value? `DEFAULT_SAFE_MS = 15_000` is a placeholder until then.
- **Speech order:** must it ever change (for example a different reply speaker), or is the fixed WSD order enough?
- **License:** the code is open source; MIT is suggested. Which license?
