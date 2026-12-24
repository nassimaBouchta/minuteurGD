# WSD Debate Timer

A mobile-first web app that runs the clock for a World Schools Debate round. The admin's laptop, shown on the projector, holds the official clock. Debaters follow along on their phones and request or answer Points of Information (POIs) from them.

**[SPEC.md](SPEC.md) is the source of truth.** Read the relevant section before changing behaviour. The POI rules and the acceptance tests in it are binding, and its two state diagrams (speech and popup, in Mermaid) are authoritative. If the code and the spec disagree, or the spec is silent, ask; do not change or invent rules silently.

## Status

Milestone 1 (core package) is merged into `main` (PR #1). Every acceptance test and every state-diagram arrow has a test.

Milestone 2 (single-device mode) is merged into `main` (PR #2): the admin screen runs a whole round on one laptop, POIs included, in French, English and Arabic.

**Change of plan:** this single-device version goes to the owner's debate club for testing before milestones 3–6 are decided. Branch `club-release` adds a simpler time setup (one speech length and one reply length), offline loading with `vite-plugin-pwa` (brought forward from milestone 6) and a static deployment to Cloudflare Workers (static assets, no Durable Objects). Milestones 3–6 are on hold until the owner decides, after the club's testing.

The club release is merged into `main` (PR #3). After the club's testing, branch `ux-responsive` makes the live screen fit every size it must support, following SPEC.md "Ergonomics" (Amélie Boucher's twelve rules): no overlaps, a clock whose digits stay between 12% and 22% of the window's height, the question countdown in the band only, one panel slot (POIs, settings, event log; a transcript later) only while it holds something, End speech and Close round apart from Pause, readable reasons. This is milestone 3 ("Projected layout") brought forward at the owner's request, on the club's feedback; milestones 4–6 stay on hold.

**Transcripts lab.** At the owner's request, to test transcripts at a live debate before the tests on real recordings, branch `transcripts-v1` builds a first, reduced version of SPEC.md "Transcripts": `recording` in `DebateConfig`, the switch and the access code in the setup form, recording and VAD cutting (`src/transcripts/vad.ts`), the Transcript panel and the text export, and Wake Lock. Not built: summaries and highlights, PDF export, the Motion field, the Close round warning tied to the last export. An experiment on the lab only (SPEC.md "Lab experiment: live captions from Chrome's speech recognition"): during a speech the captions come from the browser's speech recognition (`liveCaptions.ts`) where there is one, showing the text of the last 15 s (`CAPTION_WINDOW_MS` in `captionView.ts`) in a size that fits the panel; the transcript and its export stay Whisper's. Also on the lab only, at the owner's request: no recording indicator in the band and no draft line, and the open Transcript panel's title sits in the band (`PhaseBand`'s `panelTitle`) so its captions start right under it. On the live screen (SPEC.md "Admin live screen on the projector"), the settings are a gear in the control bar's inline-end corner, after End speech and Close round; the event log opens from the Settings panel (Back to settings returns); a panel's bar button opens and closes it and is filled while it is open, and panels have no Close button. Each popup is one row (name, Accept, Later, Decline, Withdraw; a later popup shows its status in Later's place, and a long name ends in an ellipsis), the answers going under the name where the row is too narrow; above the open Transcript panel the popups give way so the captions keep at least one whole line (`--caption-box-min` in `styles.css`). The Waiting band shows its name only. Everything under `src/transcripts/` except `accessCode.ts`, `forget.ts` and `useTranscripts.ts` is loaded on demand (`lab.ts`), only once the round records; `controller.ts` takes its clock, timers, microphone, endpoint, storage and wake lock as parameters, so it is unit-tested in Node. The endpoint is `apps/web/worker/index.ts` (it moves to `apps/worker` at milestone 4), deployed only as the Worker `minuteur-gd-lab` (`wrangler.jsonc` environment `lab`, `pnpm run deploy:lab`), never as `minuteur-gd`.

Core's public API is in `packages/core/src/index.ts`: `handle`/`tick` for the authority, `replay`/`receive` for devices, the derived values in `derive.ts`, and `canUpdateConfig`/`settingsLocks` in `settings.ts` for the settings form. `timing.ts` and `automatic.ts` are internal.

The admin app (`apps/web`):
- `src/round/host.ts` hosts the authority: core's `handle`/`tick`, a timer set for `nextAutomatic`'s due time, and a save of the log after every change (`store.ts`, IndexedDB). Its clock, timer and storage are passed in, so tests drive them by hand.
- `src/admin/setupModel.ts` (form ⇄ config) and `src/live/view.ts` (what the live screen shows) are pure and unit-tested; the components only draw. The form has one speech length and one reply length, written into every slot by `createWsdConfig`, and on the setup screen each team's pool follows 3 × speech + reply until typed; in the settings panel a pool changes only when edited, and a field always shows what Save sends. Its defaults (5:00, 2:00) are `FORM_SPEECH_MS`/`FORM_REPLY_MS` in `setupModel.ts`; core's `DEFAULT_SPEECH_MS`/`DEFAULT_REPLY_MS` stay at the WSD 8:00/4:00 that the acceptance tests use. Buttons follow core's checks (`canRequest`, `canAnswer`, `canStart`, `canUndo`, `canUpdateConfig`, `settingsLocks`), never rules written again in the UI.
- UI text: `src/i18n/en.ts` defines the keys, and `fr.ts` and `ar.ts` are typed against it. Arabic terms agreed with the owner: الحكومة (Proposition), المعارضة (Opposition), مداخلة (POI).
- Live screen layout: plain CSS in `src/styles.css` (the `live-*` classes): one grid of four rows (band, content, Request POI row, control bar), every content track `minmax(0, ...)` with `min-height: 0`, and size containers for the content, the main area, the speech and the clock's cell, so the clock is sized in container units and can never make the grid grow. The clock's font is clamped between `--clock-min` and `--clock-max` (12% and 22% of `dvh`, over Inter's digit height of 0.728 em), except that on a narrow phone the width wins, and the speech never gets smaller than the clock at `--clock-min`. The content is the speech and one panel slot (`live-slot`): the POIs, then the open panel; a future panel such as a transcript goes in it too. The slot's tracks are sized from two heights `LiveScreen.tsx` measures (`--popups-first`, `--popups-all`), so the first popup is whole without scrolling and the tracks still transition. A `short` variant (height under 30rem) keeps the bars to one row each: in the control bar only the frequent actions and the panel buttons scroll, and End speech, Close round and the settings gear stay fixed at its end; elsewhere the bar wraps and never scrolls (checked at 1920×1080 and 1366×768). `phone` (narrow and not short) gives those three a row of their own. Two pitfalls: a rule inside `@container` has no extra specificity, so put it after the rules it overrides; and write container queries in the `max-`/`min-` form, because the build turns a `<` range into `not (...)`, which Chrome ignores right after a container name.
- Colours: only the seven tokens in `src/styles.css`; Tailwind's default palette is removed. Fonts are bundled from `@fontsource-variable` (Inter, Noto Sans Arabic), never loaded from a CDN.
- Offline loading: `vite.config.ts` sets up `vite-plugin-pwa`. Its service worker caches every built file, all font subsets included, and a new version is used from the next reload; the page never reloads itself. Off in `pnpm dev`.
- Deployment: `wrangler.jsonc` serves `dist` as Workers static assets (Worker `minuteur-gd`, no script). It moves to `apps/worker` at milestone 4. See README.md "Deploy".

Agents in `.claude/agents/`: `test-writer` writes core tests from SPEC.md without touching `src/`; `reviewer` checks code against SPEC.md and returns a verdict.

Work milestone by milestone, in the order of SPEC.md "Build plan". Do not start a milestone until the previous one's tests pass. Update this section when a milestone is done. The club release is an agreed exception to that order.

### Follow-ups from PR #1 (for later)

Minor findings from milestone 1's final review that are not fixed yet. The numbers are the PR's; finding 4 was done in 2ea4297.

- **1. Test: a pool raise brings a skipped speech back.** No test fails if applying a settings change never removes a skip.
- **2. Test: a skip before the current position stays after a settings change.** No test fails if the reducer's settings update drops that check.
- **3. Test: the time-mode lock during the first speech.** The pool lock now rejects the existing test's mid-speech change first, so no test fails if the mode lock only looks at speeches that have ended. Fix: switch from interactive to individual mode during the first speech.
- **5. Wording: an undo can bypass the pool lock.** SPEC.md's pool-lock sentence (Debate setup), its Interactive mode bullet and the `poolRemainingMs` comment in `derive.ts` say the speaking team's pool cannot change during its speech. An undo can still bring such a change in; these places need the caveat the never-skips paragraph already has.
- **6. Test name.** "an undo cannot turn an accepted change into a skip behind the current position" (`interactive-mode.test.ts`) checks a speech *at* the current position, and sits in its own nested `describe`. Rename it and move it.

## Commands

```sh
pnpm install
pnpm check                                         # typecheck + tests, all packages: run before calling work done
pnpm test                                          # tests only
pnpm typecheck                                     # tsc only
pnpm --filter @debate-timer/core test:watch
pnpm --filter @debate-timer/core exec vitest run -t "Accept during safe time"   # one test by name
pnpm dev                                           # admin app at http://localhost:5173/admin
pnpm build && pnpm preview                         # the production build, as run on the laptop at a real round
pnpm e2e                                           # Playwright tests against the production build: run too when apps/web changes
pnpm --filter @debate-timer/e2e exec playwright install chromium               # once, before the first pnpm e2e
pnpm build && pnpm wrangler deploy --dry-run       # checks the Cloudflare config, no login needed
pnpm build && pnpm wrangler dev                    # serves the build locally as Cloudflare would (http://localhost:8787)
pnpm run deploy                                    # builds and deploys to Cloudflare: only when the owner asks
pnpm run deploy:lab                                # builds and deploys the transcripts lab (minuteur-gd-lab): only when the owner asks
```

Never run `pnpm run deploy` or `wrangler deploy` unless the owner asks for it; the owner logs in to Cloudflare (`pnpm wrangler login`). `pnpm deploy` (without `run`) is a built-in pnpm command, not this script. From milestone 4, `wrangler dev` also runs the Worker and its Durable Objects locally.

## Layout

```
packages/core/   types, rules, reducer, derived values, command validation, tests  (milestone 1)
apps/web/        React + Vite: /admin (milestone 2); /join/:code, /round/:code   (milestone 5); wrangler.jsonc until milestone 4
apps/worker/     Cloudflare Worker: serves the web app, one Durable Object per round (milestone 4)
e2e/             Playwright: admin, and phones from milestone 5, as browser contexts
```

- Create `apps/*` only when their milestone starts.
- `@debate-timer/core` is consumed from source (`exports` → `src/index.ts`) with no build step. Vite and Wrangler bundle it.
- Shared dependency versions live in the `catalog:` in `pnpm-workspace.yaml`. Reference them as `"catalog:"` in package manifests.
- Stack (fixed by the spec): TypeScript strict, pnpm workspaces, React + Vite, React Router, Tailwind, Zod, `idb`, `qrcode`, `vite-plugin-pwa`, Vitest, Playwright, Cloudflare Workers free plan (SQLite-backed Durable Objects, hibernatable WebSockets). Use free-plan features only.

## Architecture rules

1. **`packages/core` stays pure.** No I/O, timers, `Date.now()`, `new Date()`, randomness, `console` or framework imports. Only relative imports and `zod` are allowed. The same code runs on the admin device, the relay and the phones. `test/purity.test.ts` enforces this, and core's `lib` is `ES2022` with no DOM or Node types. Never weaken the guard to make code pass; pass the value in instead.
2. **Inject time.** Every function that needs the current time takes `now`. The reducer reads `event.at` and nothing else for time.
3. **Event-sourced state.** The log is append-only, and the state is a pure, deterministic replay of it from an empty `initialState()`; `ROUND_CREATED` sets the config. `UNDO` is appended like any other event: it cancels the latest round action (speech start or end, pause, resume, any POI action) and the automatic events after it, but never the Start of a speech that has ended (then it is rejected with `NOTHING_TO_UNDO`). Name claims, claim releases, settings changes and closing the round are never undone. Nothing is removed and versions only go up. Store timestamps, not ticking countdowns: the clock is `runningSince` + `usedMs`, and question time and safe time store their remaining duration, so a pause freezes them.
4. **Commands in, events out.** Clients send commands. The authority (admin device) validates them with core and either appends an event (with `at` and the next `version`) or returns a reason code from the spec's fixed list (`NOT_OPPONENT`, `PROTECTED_TIME`, ...). The UI enables its buttons with the same `canRequest`, `canAnswer` and `canStart` functions the reducer uses.
5. **Automatic events** (`QUESTION_ENDED`, `POPUPS_CLEARED`, `SPEECH_ENDED` at 0:00) are emitted only by the authority. Their `at` is the exact computed due time, not the time the timer fired, even when they are emitted late (after a reload or an undo). So `at` does not always increase along the log. Core may compute what is due and when; the timer that fires it lives in the authority, never in core.
6. **Phones never change state on their own.** They send a command and redraw only when the event comes back.
7. **The relay stays thin.** `apps/worker` forwards commands and events, answers clock-sync pings and stores the round's log. It never runs the reducer and holds no rules, so it could be replaced by a plain Node server.
8. **Nothing is kept after a round.** The log is deleted everywhere when the admin closes the round (`ROUND_CLOSED`), not when the last speech ends, so undo still works then. A round nobody closes is deleted 24 h after its last event: by a Durable Object alarm on the relay, and by the admin app when it next opens.
9. **Secrets never enter the log.** Claim tokens and the admin secret stay out of events, which every phone receives. Events carry only speaker ids and public device ids.
10. **Languages.** Each round has one language (`fr`, `en` or `ar`) set in the config. All UI text comes from translation files. Arabic is right-to-left, so use logical CSS properties only (`ms-*`/`margin-inline-start`, never `ml-*`/`margin-left`). Use Western digits everywhere, and show names exactly as typed.

## Code conventions

- `tsconfig.base.json` sets `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax` and `erasableSyntaxOnly`. Use `import type` for types, string unions instead of `enum`, and no namespaces or parameter properties.
- Relative imports include the `.ts` extension (`./reducer.ts`), so core also runs on Node with type stripping.
- Prefer small, reviewable commits, one rule or feature each.
- Green and red appear only on Accept and Decline (SPEC.md "Buttons"), so form errors and highlights use `accent`/`accent-soft`. A disabled control is drawn at 40% with its reason beside it (except Undo, at the owner's request). Every label keeps at least 12 px from its button's left and right edges.
- Names go in `<Name>` (`<bdi>`), or through `isolate()` inside plain text such as an `<option>`. Times go through `formatClock`/`<Countdown>`, never `Intl` or `toLocaleString`.

## Testing

- Core tests use Vitest with fixed timestamps. No test may depend on the real clock, and fake timers are never needed because core never reads the clock.
- Every item in SPEC.md "Acceptance tests" gets at least one test. Use the spec's wording as the test name, so coverage can be checked against the list. Those tests assume opening protected 60 s, closing protected 30 s, question 15 s and speech 8:00. For safe time `S`, use `DEFAULT_SAFE_MS` (15_000, a placeholder until the final default is chosen), never a bare number.
- Tests live in `packages/core/test/`.
- Web unit tests live in `apps/web/test/` and run in Node: no DOM and no fake timers (the round host takes its clock and timer as parameters).
- `apps/web/test/guards.test.ts` fails on physical left/right CSS, UI text written into components, `Intl`/`toLocaleString`, and anything loaded from another site. Like core's purity test, never weaken it to make code pass.
- End-to-end tests use Playwright in `e2e/`, against the production build. `page.clock` is paused at a fixed time, so a whole speech runs in a second and boundaries are exact. `offline.spec.ts` takes the browser offline after one visit and checks that every request is served by the service worker. `layout.spec.ts` runs the live screen at every supported size (SPEC.md "Ergonomics"), in French and Arabic with long names, and `layout-check.ts` reports any overlap, overflow or cut-off text, overlapping buttons, clock digits outside 12–22% of the window's height (unless the clock fills its width on a narrow phone), a first popup that is not whole before any scrolling, End speech, Close round or a confirmation's buttons that need a scroll (not whole as the screen first shows it, or inside an area that scrolls), and End speech or Close round closer than 24 px to another control; `findUnreachableButtons` scrolls each button into view as a person would and requires it whole, on top at its centre and at least 44 px tall. A separate test checks that the control bar never scrolls and keeps every button whole and padded, in French, English and Arabic, at 1920×1080 and 1366×768 and in browser windows on them (with Windows scaling at 150% and 125%); at 1920×1080 and 1366×768 another checks popups above the lab's captions (one row each, the newest caption line whole). Every state of the layout tests runs both, and a test per size and language does so with 1, 2 and 3 popups. A known limit, written into SPEC.md and accepted by the owner (today only the first popup needing a scroll at 200% zoom on 1024×768 and on a tablet), is given to its size as a pattern (`known`) and shows in the report as an annotation, never silently. Its screenshots are in `e2e/test-results/layout/<size>/` and in the HTML report (`pnpm --filter @debate-timer/e2e exec playwright show-report`). From milestone 5, several browser contexts play admin and phones.

## Open questions (ask before building what depends on them)

From SPEC.md "Open questions":

- The final default safe time (`DEFAULT_SAFE_MS = 15_000` until then).
- Is the fixed WSD speech order always enough?
- License (MIT suggested). There is no LICENSE file until this is decided.
