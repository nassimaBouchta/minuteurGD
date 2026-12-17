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

### Non-goals for v1

- Judging, scoring, ballots or results.
- Tournament management (draws, rooms, brackets).
- Native mobile apps. The app is a mobile-first website.
- Separate audience, judge or projector views. The room watches the admin’s screen on the projector.
- Keeping any record of a round after it ends. When the round finishes, its log is deleted everywhere.

## Glossary

| Term | Meaning |
| --- | --- |
| Round | One debate between two teams, Proposition and Opposition. |
| Speech | One speaker’s turn at the floor, in the fixed WSD order. |
| Speaker | The debater whose speech is running. |
| Opponent | Any debater on the other team during a speech. Only opponents can request POIs. |
| POI | Point of Information: a short question an opponent asks during a speech, if the speaker accepts. |
| Popup | A POI request as shown on the speaker’s phone. At most one per opponent. |
| Opening protected time | The first part of a speech when no POI may be requested. Admin sets the length (for example 60 s). |
| Closing protected time | The last part of a speech when no POI may be requested and all popups are cleared. Admin sets the length (for example 30 s). |
| Open time | The part of a speech between opening and closing protected time. |
| Safe time | A cooldown after a POI response or after a POI question ends. New requests are blocked; answering existing popups is still allowed. |
| Question time | The window (for example 15 s) in which an accepted opponent asks their question. The speaker’s clock is paused. |
| Individual mode | Each speaker has their own speech duration. |
| Interactive mode | Each team has one shared time pool that its speakers draw from. |
| Admin | The person who sets up and supervises the round. Their device holds the official clock. |
| Projector | The room’s big screen. It shows the admin’s screen, so everyone sees what the admin sees. |

## Roles and devices

Two roles exist. Each device joins a round with exactly one role. The projector is not a role: it shows the admin’s screen.

| Role | Device | Can see | Can do |
| --- | --- | --- | --- |
| Admin | Laptop connected to the projector | Everything, including all popups and the event log. The whole room sees this screen | Create and configure the round, show the QR code, override anything during the round: pause, resume, end a speech, undo the last event, reset a name claim |
| Debater | Own phone | Own clock or team pool, current speech, POI state | Start and end their own speech; request a POI when they are an opponent; accept, decline or postpone popups when they are the speaker |

The admin device is the authority for time and rules (see Time sync, reconnection and offline). The projector shows the admin’s screen; there is no separate projector view.

### Use case diagram

*Diagram: The admin runs the round, debaters speak and handle POIs, time ends phases (use case diagram · 5 actors, 17 use cases)*

A debater is Speaker during their own speech and Opponent during the other team’s speeches; during a teammate’s speech they can only view the clock. Time is an actor because three steps happen on their own when a timer runs out: question time ends, popups clear when closing protected time starts, and the speech ends at 0:00.

## Debate setup

The admin fills in every value below before the round starts; after the first speech starts, only the admin can change them, through an override.

### Participants

- Two teams: Proposition and Opposition, each with a display name.
- Each team has exactly 3 debaters, listed by name as its 1st, 2nd and 3rd speaker. For each team the admin also picks the reply speaker: its 1st or 2nd speaker.
- Names are typed by the admin. Debaters never type their name; they pick it from this list after scanning the QR code.

### Speech order (WSD default)

| # | Speech | Team | Default length | POIs allowed |
| --- | --- | --- | --- | --- |
| 1 | 1st Proposition | Prop | 8:00 | Yes |
| 2 | 1st Opposition | Opp | 8:00 | Yes |
| 3 | 2nd Proposition | Prop | 8:00 | Yes |
| 4 | 2nd Opposition | Opp | 8:00 | Yes |
| 5 | 3rd Proposition | Prop | 8:00 | Yes |
| 6 | 3rd Opposition | Opp | 8:00 | Yes |
| 7 | Opposition reply | Opp | 4:00 | No |
| 8 | Proposition reply | Prop | 4:00 | No |

The order is fixed in v1. Lengths and the POI flag per speech are editable.

### Timing settings

| Setting | Example | Notes |
| --- | --- | --- |
| Time mode | Individual | Individual or Interactive (see Time modes) |
| Speech length | 8:00 | Per speech, individual mode only |
| Team pool | 24:00 | Per team, interactive mode only |
| Opening protected time | 60 s | Measured from the start of each speech |
| Closing protected time | 30 s | Measured back from the end of the speaker’s available time |
| Question time | 15 s | Length of an accepted POI |
| Safe time | Set by admin | Cooldown after a POI response or after question time ends |

### Config shape

```ts
interface DebateConfig {
  teams: { prop: Team; opp: Team };
  speeches: SpeechSlot[];          // fixed WSD order
  timeMode: "individual" | "interactive";
  teamPoolMs?: { prop: number; opp: number }; // interactive only
  openingProtectedMs: number;      // e.g. 60_000
  closingProtectedMs: number;      // e.g. 30_000
  questionMs: number;              // e.g. 15_000
  safeMs: number;
}

interface Team { name: string; speakers: { id: string; name: string }[] }

interface SpeechSlot {
  id: string;
  label: string;                   // "1st Proposition"
  team: "prop" | "opp";
  speakerId: string;
  durationMs?: number;             // individual mode
  poiAllowed: boolean;
}
```

## Time modes

Both modes use the same speech order; they differ only in where a speaker’s time comes from.

### Individual mode

- Each speech has its own length (for example 8:00).
- Time left = speech length minus time used in this speech.
- Unused time is lost when the speaker ends their speech.

### Interactive mode

- Each team has one shared pool (for example 24:00).
- Speakers still speak in the fixed order; each draws from their team’s pool for as long as they speak.
- Time left for the current speaker = whatever remains in the team pool.
- If a speaker uses the whole pool, the team’s remaining speeches are skipped: those speakers do not speak.
- Closing protected time is measured from the end of the pool as the current speaker sees it (the last 30 s of the pool).

### Rules for both modes

- Time stops at 0:00 with no grace period. The speech ends automatically and the speaker must stop.
- The speaker’s clock is paused during question time. Question time is not charged to anyone, in either mode.

## Speech lifecycle

The speaker starts and ends their own speech; the admin can override every step.

1. **Waiting.** The next speech in the order is shown on every device. Only that speech’s speaker (or the admin) can start it.
2. **Running, opening protected.** The speaker taps Start. The clock runs. No POI requests are accepted.
3. **Running, open.** Opening protected time has passed. POI requests are allowed, subject to the POI rules.
4. **Running, closing protected.** Time left is at or below the closing protected length. All popups (pending and later) are cleared and no new requests are accepted.
5. **Ended.** The speaker taps Done, or time reaches 0:00 (automatic end, no grace). All popups are cleared. The round moves to the next speech that still has a speaker who can speak.
6. **Round finished.** All speeches are ended or skipped.

### Admin overrides

- Pause and resume the running speech (for interruptions in the room).
- End the current speech, or start the next one on behalf of a speaker.
- Undo the last event (for example a mis-tapped Done or Accept).
- Release a name claim so a debater can rejoin from another phone.

Every override is recorded as an event, like any other action.

## POI rules

These rules are the core of the app. The reducer must enforce every one, and each has a test.

### Requesting

1. Only opponents of the current speaker can request a POI.
2. A request is accepted only if all of these hold: the speech is running; it allows POIs (reply speeches do not); it is in open time (not opening or closing protected time); safe time is not active; no question time is active.
3. Several opponents can have popups at the same time.
4. **One popup per opponent.** A new request from an opponent who already has a popup (pending or later) replaces it.

### Answering

The speaker sees one popup per opponent and can answer any popup at any time, including during safe time. The only exception: while question time is active, every popup is shown but its buttons are disabled.

| Answer | Popup afterwards | Speaker’s clock | Safe time |
| --- | --- | --- | --- |
| Decline | Removed | Keeps running | Starts now |
| Later | Kept, marked later; the speaker can accept it later | Keeps running | Starts now |
| Accept | Removed; question time starts for that opponent | Paused during question time | Starts when question time ends |

- Answering one popup does not change any other popup.
- A pending popup with no answer stays until the speaker answers it, the opponent replaces it, or it is cleared.
- A later popup can be accepted from the speaker’s list at any time the accept rule allows.

### Question time

- Lasts the configured question time (for example 15 s), counted down on every device.
- The speaker’s clock is paused and resumes automatically when question time ends.
- No new requests and no accepts during question time.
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

The round is an append-only event log, and state is a pure function of it: `state = events.reduce(apply, initialState(config))`. The same reducer runs on the admin device, the server and every client.

### Principles

- **Timestamps, not countdowns.** State stores when a clock started and how much was used before; time left is derived from `now`. No device runs a ticking counter as its source of truth.
- **Pure and deterministic.** `apply(state, event)` reads `event.at` for time and never calls `Date.now()`. Time-based transitions (end of question time, start of closing protected time, 0:00) are computed from state plus a `now` passed in.
- **Validated commands, recorded events.** Clients send commands (“request POI”). The authority validates them against the current state and rules, then appends an event or rejects the command with a reason.
- **Undo by replay.** Undo removes the last event and replays the log.

### State

```ts
type PoiStatus = "pending" | "later";

interface RoundState {
  config: DebateConfig;
  version: number;                       // number of events applied
  speechIndex: number;                   // index into config.speeches
  speech: SpeechState | null;            // null between speeches
  poolUsedMs: { prop: number; opp: number }; // interactive mode
  skipped: string[];                     // speech ids skipped (empty pool)
  claims: Record<string, string>;        // speakerId -> deviceId
  finished: boolean;
}

interface SpeechState {
  slotId: string;
  clock: { runningSince: number | null; usedMs: number }; // paused when runningSince is null
  pausedByAdmin: boolean;
  safeUntil: number | null;              // blocks new requests only
  question: { askerId: string; endsAt: number } | null;
  popups: Record<string, PoiStatus>;     // askerId -> status, one per opponent
}
```

### Class diagram

*Diagram: One event log on the admin device derives the whole round state (class diagram · core package, 10 classes and 3 enumerations)*

The Authority (on the admin device) owns the event log and rebuilds RoundState from it; everything else is plain data. Popup.askerId and Question.askerId point to a Speaker on the other team; those links are left out of the drawing to keep it readable. The operations on RoundState are pure functions in `packages/core` that take `now` as a parameter.

### State diagrams

Two state machines carry every POI rule: one for the speech, one for each opponent’s popup. The reducer implements both; each arrow is an event from the Events table or a timer the authority fires.

*Diagram: A speech moves through its phases; POIs live only inside Open (state diagram · one speech)*

Free and Safe sit inside Open, so “accept” leaves from either: the speaker can accept during safe time. Closing protected can only start from Open, never during a question, because the clock is paused then. Pause keeps the exact inner state (H\* is UML’s deep history), so resuming returns to Free, Safe or Question as it was.

*Diagram: One popup per opponent lives until it is answered, replaced or cleared (state diagram · one popup)*

A popup exists per opponent, never more than one. Asking again replaces it, both from Pending and from Later, and answering one popup leaves the others as they are.

### Derived values (pure functions of state and now)

- `usedMs(speech, now)` = `usedMs + (runningSince ? now - runningSince : 0)`
- `remainingMs(state, now)`: speech length or team pool minus used time, never below 0
- `phase(state, now)`: `waiting | openingProtected | open | closingProtected | question | ended`
- `canRequest(state, now, askerId)` and `canAnswer(state, now)`, used by both the reducer and the UI to enable buttons

### Events

| Event | Sent by | Effect |
| --- | --- | --- |
| `ROUND_CREATED` | Admin | Stores the config |
| `NAME_CLAIMED` | Debater | Binds a speaker to a device |
| `CLAIM_RELEASED` | Admin | Frees a speaker for another device |
| `SPEECH_STARTED` | Speaker or admin | Starts the clock for the next speech |
| `SPEECH_ENDED` | Speaker, admin, or automatic at 0:00 | Stops the clock, clears popups, advances or skips |
| `PAUSED` / `RESUMED` | Admin | Stops or restarts the speaker’s clock |
| `POI_REQUESTED` | Opponent | Sets that opponent’s popup to pending (replaces any existing one) |
| `POI_DECLINED` | Speaker | Removes the popup, sets `safeUntil = at + safeMs` |
| `POI_LATER` | Speaker | Marks the popup later, sets `safeUntil = at + safeMs` |
| `POI_ACCEPTED` | Speaker | Removes the popup, pauses the clock, starts question time |
| `QUESTION_ENDED` | Automatic | Resumes the clock, sets `safeUntil = at + safeMs` |
| `POPUPS_CLEARED` | Automatic at closing protected time | Removes all popups |
| `UNDO` | Admin | Removes the previous event and replays |

Automatic events (`QUESTION_ENDED`, `POPUPS_CLEARED`, `SPEECH_ENDED` at 0:00) are emitted only by the authority, at the exact computed time, so the log records them like any other event.

### Rejections

A rejected command returns a reason code the UI can show: `NOT_OPPONENT`, `PROTECTED_TIME`, `SAFE_TIME`, `QUESTION_ACTIVE`, `POI_NOT_ALLOWED`, `NOT_SPEAKER`, `NO_SUCH_POPUP`, `NOT_RUNNING`, `NAME_TAKEN`.

## System architecture

The admin device is the authority: it validates every command and writes every event. A relay on Cloudflare (one Durable Object per round) passes messages between phones and the admin device and holds the log only while the round runs; it makes no rule decisions.

*Diagram: The admin device decides; the relay only passes messages on (system architecture · phones, relay, admin device)*

Phones never talk to the admin device directly, because browsers cannot accept incoming connections; everything goes through the relay.

### Components

| Component | Runs on | Responsibility |
| --- | --- | --- |
| Core package | Everywhere | Types, config, reducer, derived values, command validation. Pure TypeScript, no I/O |
| Admin app | Admin’s laptop, shown on the projector | Setup, lobby, live control; hosts the authority; saves the log in IndexedDB so a reload resumes the round |
| Relay | Server | One Durable Object per round, named by the round code, holding every device’s WebSocket; forwards commands to the authority and events to everyone; keeps the log in memory for catch-up and deletes it when the round ends |
| Debater app | Phones | Join, speaker view, opponent view, teammate view |

### Message flow

1. An opponent taps Request POI. The phone sends a command: type, sender’s speaker id, claim token.
2. The relay forwards the command to the authority in that room.
3. The authority checks it with the core rules. If valid, it appends an event with `at` (authority time) and the next `version`. If not, it returns a rejection with a reason code to that phone only.
4. The authority sends the event to the relay, which keeps it for catch-up and broadcasts it to every device in the room.
5. Every device applies the event with the same reducer and redraws.

### Sequence diagram: one accepted POI

*Diagram: One accepted POI: every tap goes through the admin laptop first (sequence diagram · one accepted POI across 4 devices)*

No phone changes its screen on its own: it sends a command, and changes only when the event comes back from the admin laptop through the relay. That keeps every screen in the same order of events, with version numbers n, n+1, n+2. A declined or postponed POI follows the same path as the accept, with POI\_DECLINED or POI\_LATER instead and no question time.

### Repository layout

```
debate-timer/
  packages/core/   types, rules, reducer, tests
  apps/web/        admin, join and debater routes
  apps/worker/     Cloudflare Worker: serves the web app, one Durable Object per round
```

### Technology stack

TypeScript everywhere, so the same rules code runs on the admin device, the relay and the phones.

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript, strict mode | One language for core, web and relay; types catch rule mistakes early |
| Monorepo | pnpm workspaces | `core` is shared by web and relay without publishing a package |
| Web app | React with Vite | Large ecosystem, fast dev server, well known to coding agents |
| Routing | React Router | `/admin`, `/join/:code`, `/round/:code` |
| Styling | Tailwind CSS | The palette (see Visual design) is defined once as theme tokens |
| Offline loading | `vite-plugin-pwa` (service worker) | Once opened, the admin page reloads without internet |
| Admin storage | IndexedDB via `idb` | The event log survives a reload of the admin tab and is cleared when the round ends |
| QR code | `qrcode` package | Generates the join code in the lobby |
| Relay | Cloudflare Worker with one Durable Object per round | Every device in a round reaches the same single-threaded object, so no Redis or pub/sub is needed; use the hibernatable WebSocket API so idle stretches cost nothing |
| Message validation | Zod | The same schemas on both ends reject malformed commands |
| Round data after the end | Not kept | No database: the round’s Durable Object deletes its stored log when the round ends, and the admin device clears its copy |
| Unit tests | Vitest | Every acceptance test for the core |
| End-to-end tests | Playwright | Several browser contexts in one test play admin and phones |
| Hosting | Cloudflare Workers free plan: one Worker serves the web app as static assets and runs the relay’s Durable Objects. Deployed with Wrangler | Free for non-profit use. Free-plan limit: 100,000 Durable Object requests per day, and WebSocket messages count as requests; one round with about 10 phones uses a few thousand |

## Time sync, reconnection and offline

The admin device’s clock is the official time; every other device converts it to its own clock and derives time left locally on every animation frame.

### Clock sync

- On connect, and every 30 s after, a client sends 5 pings to the authority and records round-trip time.
- Offset = `authorityTime - (sendTime + rtt / 2)`, taken from the sample with the lowest round-trip time.
- The client displays `remainingMs(state, Date.now() + offset)`. Target: all screens agree within 100 ms.
- Event timestamps (`at`) are always in authority time.

### Reconnection

- Every event carries a sequence number (`version`).
- A reconnecting client sends the last version it has and receives every event after it, or a full snapshot plus version if it is far behind.
- The client keeps its name claim through a token in `localStorage`, so a reload or a lock-screen does not lose its identity.

### Offline (venue Wi-Fi drops)

- The admin device keeps running the round alone: it holds the full log, runs the reducer, emits automatic events, and the projector keeps showing it, because the projector shows the admin’s screen.
- Phones that lose connection show a clear “Reconnecting” banner over their last known state and keep displaying a derived countdown, marked as unofficial.
- Commands from a disconnected phone are not queued; a POI tapped offline is discarded, with a message. The admin can act on behalf of anyone during an outage.
- When the network returns, the admin device pushes the events it recorded to the server, and phones catch up through the normal reconnection path.

### Device behaviour

- Keep phone screens on during the round with the Screen Wake Lock API.
- Vibrate on popups and phase changes where the Vibration API exists; iOS Safari lacks it, so every alert also has a strong visual cue (full-screen colour change).

## Screens

Phones are the main surface; design mobile-first, portrait, one hand. Colour shows phase at a glance: one colour for protected time, one for open time, one for safe time, one for question time.

### Admin

1. **Setup:** team names, speakers and roles, time mode, all timing settings, POI flag per speech.
2. **Lobby:** the QR code, the list of speakers with claimed or unclaimed status, a button to release a claim, a Start round button.
3. **Live control:** current speech, big clock, phase, all popups, controls for pause, resume, end speech, start next speech, undo, and the event log.

### Join (debater, after scanning)

- List of speaker names from the setup, grouped by team. Claimed names are disabled. Tapping a name claims it.

### Debater, while speaking

- Big time left, current phase, and when safe time or question time ends.
- Popup list, one row per opponent: name, status (pending or later), and the buttons Accept, Later, Decline. Buttons are disabled during question time.
- During question time: who is asking and the question countdown.
- Start button before the speech, Done button during it.

### Debater, while an opponent speaks

- The speaker’s name and time left, and the phase.
- A large Request POI button, enabled only when `canRequest` is true; when disabled, it shows why (protected time, safe time, question in progress).
- Own popup status: pending, later, or none.

### Debater, teammate speaking

- The speaker’s name, time left and phase. No POI controls. In interactive mode, the remaining team pool.

### Admin live screen on the projector

- The admin’s laptop is connected to the projector, so the live control screen is what the room sees. There is no separate projector view.
- Most of the screen: current speech label, speaker name, very large time left, the phase as a full-width band, the question countdown when active, and the next speech.
- POI popups appear with requester names and their status, so the room sees who asked and how the speaker answered.
- Admin controls (pause, resume, end speech, start next, undo, release claim) sit in a slim bar along the bottom edge, small and quiet, so they do not pull the room’s attention.
- No dialogs over the clock: confirmations appear inline in the control bar.
- The event log is hidden by default and opens as a side panel when the admin needs it.
- Setup and lobby are projected too: the lobby’s QR code is large enough to scan from the room, and the setup screen holds nothing private.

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

Every band also names its phase in words (Protected, Open, Safe, Question), so colour is never the only signal.

### Buttons

- Primary (Start, Done, Request POI): `ink` background, `on-ink` text.
- Secondary: `bg` background, `ink` border and text.
- Accept: `accept` background, white text, labelled “Accept”.
- Later: `accent` background, `ink` text, labelled “Later”.
- Decline: `decline` background, white text, labelled “Decline”.
- Green and red are used only on Accept and Decline, so they always mean the speaker’s answer. Labels stay on the buttons, since red and green look alike to many colour-blind people.
- Disabled: 40% opacity, with the reason written beside the button.

## Acceptance tests

Each rule becomes a reducer test with fixed timestamps; no test may depend on the real clock. Times below use opening protected 60 s, closing protected 30 s, question 15 s, safe time S, speech 8:00.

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

### Answering

- [ ] Decline removes the popup and sets safe time to `at + S`; the clock keeps running.
- [ ] Later keeps the popup as later and sets safe time to `at + S`; the clock keeps running.
- [ ] Accept removes the popup, pauses the clock and starts question time.
- [ ] Accept during safe time is allowed.
- [ ] Accepting a later popup is allowed.
- [ ] Any answer during question time is rejected with `QUESTION_ACTIVE`.
- [ ] Answering one popup leaves the others unchanged.

### Question time and clock

- [ ] Time used does not grow during question time.
- [ ] At question end the clock resumes and safe time is `questionEnd + S`.
- [ ] Question time is not charged to either team pool in interactive mode.

### Clearing and ending

- [ ] When closing protected time starts, all popups (pending and later) are cleared.
- [ ] At 0:00 the speech ends automatically with no grace.
- [ ] Done ends the speech early; unused time is lost in individual mode.
- [ ] Ending a speech clears all popups.

### Interactive mode

- [ ] Speakers draw from their team’s pool in the fixed order.
- [ ] If a speaker empties the pool, the team’s remaining speeches are skipped.
- [ ] The other team’s pool is unaffected.

### Admin and sync

- [ ] Undo after a mis-tapped Accept restores the popup, the clock and safe time exactly.
- [ ] Pause and resume do not change time left.
- [ ] Replaying the full log from scratch gives the same state as applying events live.
- [ ] A client that reconnects with an old version receives the missing events and reaches the same state.
- [ ] A name already claimed is rejected with `NAME_TAKEN` until the admin releases it.

## Build plan

Build from the inside out: rules first, network last. Each milestone ends with something that runs.

1. **Core package.** Types, config, reducer, derived values, command validation, and every acceptance test above. No UI, no network.
2. **Single-device mode.** The admin screen runs a full round on one device, including POIs tapped on the admin’s screen. Usable at a real round already.
3. **Projected layout.** Make the admin live screen readable from the back of the room when projected.
4. **Relay and rooms.** Cloudflare Worker with one Durable Object per round, commands to the authority, events out to everyone, version numbers and catch-up.
5. **Join and phones.** QR code, name claiming, claim tokens, and the three debater views.
6. **Clock sync and offline.** Offset estimation, Reconnecting banner, outage handling, Wake Lock and vibration.
7. **Polish.** Timing presets stored on the admin device, and visual polish for the projected screen.

## Instructions for the coding agent

- Work milestone by milestone, in order. Do not start a milestone until the previous one’s tests pass.
- Treat the POI rules and the acceptance tests as the source of truth. If code and spec disagree, ask; do not change the rules silently.
- Keep `packages/core` free of I/O, timers, `Date.now()` and framework imports, so it runs unchanged on the admin device, the server and the phones.
- Use TypeScript in strict mode everywhere, and Vitest for the core tests.
- Inject time: every function that needs the current time takes `now` as a parameter.
- Prefer small, reviewable commits, one rule or feature each.
- Run the Worker and its Durable Objects locally with `wrangler dev`, and deploy with `wrangler deploy`.
- Keep the relay thin: it forwards commands and events and stores the round’s log, nothing more. All rules live in `packages/core`, so the relay could later be rewritten as a plain Node server without touching the app.
- Use only free-plan features: SQLite-backed Durable Objects, static assets, no paid add-ons.

## Open questions

- **Safe time length:** what is the default value?
- **Interactive closing protected time:** is it the last 30 s of the team pool (as assumed here), or something else?
- **Reply speeches in interactive mode:** do they use the team pool or a fixed length?
- **Speech order:** must it ever change (for example a different reply speaker), or is the fixed WSD order enough?
- **License:** the code is open source; MIT is suggested. Which license?
