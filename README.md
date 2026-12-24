# WSD Debate Timer

Runs the clock for a World Schools Debate round. The admin's laptop, shown on the projector, holds the official clock: each speech, protected time, Points of Information (POIs), question time and safe time, in French, English or Arabic.

This is the **club test version**: the whole round runs on one laptop, and the admin taps POIs on the debaters' behalf. Debaters' phones come later (see [SPEC.md](SPEC.md), "Build plan").

## Running a round

- **Open the app once with internet** on the laptop that will run the round, before the round. After that, it opens and reloads without internet, fonts included.
- **Use one tab.** Two tabs on the same laptop would each run their own clock.
- **Nothing is lost on a reload.** The round is saved on the laptop after every change, so a reload or a reopened tab picks it up where it was. It is deleted when you close the round. A round nobody closes is deleted the next time the app opens, if its last event is more than 24 h old.
- **Updates never interrupt a round.** After a new version is deployed, the laptop downloads it in the background the next time it opens the app online, and uses it from the reload after that. The page never reloads by itself. To be sure you have the latest version, open the app online and reload once before the round.

## Development

Requires Node 22.22 or later and pnpm 12.

```sh
pnpm install
pnpm dev                     # admin app at http://localhost:5173/admin
pnpm check                   # typecheck and unit tests
pnpm e2e                     # Playwright tests against the production build
pnpm build && pnpm preview   # the production build, as the club gets it
```

Before the first `pnpm e2e`, install its browser once: `pnpm --filter @debate-timer/e2e exec playwright install chromium`.

[SPEC.md](SPEC.md) is the specification, and [CLAUDE.md](CLAUDE.md) holds the project's working rules.

## Deploy

The app is a static site on the Cloudflare Workers free plan: Cloudflare serves the built files, with no server code and no database. Requests for static files are free and unlimited on that plan, so testing at the club costs nothing.

The configuration is in [apps/web/wrangler.jsonc](apps/web/wrangler.jsonc): the Worker is named `minuteur-gd`, it serves the files in `apps/web/dist`, and any address that is not a file (such as `/admin`) gets the app.

**Once**, with a Cloudflare account, from the repository root:

```sh
pnpm install
pnpm wrangler login          # opens the browser to give Wrangler access to your Cloudflare account
```

**Each deploy**, from the repository root, after `pnpm check` and `pnpm e2e` pass:

```sh
pnpm run deploy              # builds the app, then uploads it with wrangler deploy
```

Type `pnpm run deploy`, not `pnpm deploy`, which is a different, built-in pnpm command.

Wrangler prints the address at the end: `https://minuteur-gd.<your-subdomain>.workers.dev`, with the admin screen at `/admin`. If your account has no workers.dev subdomain yet, Wrangler asks you to choose one during the first deploy.

**Check without deploying** (no login needed):

```sh
pnpm build
pnpm wrangler deploy --dry-run   # checks the configuration and counts the files it would upload
pnpm wrangler dev                # serves the build locally, as Cloudflare would, at http://localhost:8787
```

**Undo a deploy:** `pnpm wrangler deployments list` shows the recent deployments, and `pnpm wrangler rollback` goes back to the previous one. Laptops that already opened the app pick up the change as described in "Running a round".

### The transcripts lab (branch `transcripts-v1`)

A first, reduced version of SPEC.md "Transcripts", deployed as its own Worker, `minuteur-gd-lab`, so the club's `minuteur-gd` is never touched. It is the same app plus a Worker script that answers `/api/transcribe` with Workers AI (`@cf/openai/whisper-large-v3-turbo`); every other address is a static file, as on `minuteur-gd`. The configuration is the `lab` environment in [apps/web/wrangler.jsonc](apps/web/wrangler.jsonc).

```sh
pnpm run deploy:lab                                   # builds the app, then deploys minuteur-gd-lab
pnpm wrangler secret put CLUB_ACCESS_CODE --env lab   # sets the club's access code (at least 16 characters); asks for it
pnpm wrangler deploy --dry-run --env lab              # checks the lab's configuration without deploying
```

Until the access code is set, the endpoint refuses every request (`NOT_CONFIGURED`), and the Transcript panel says so. Changing the code locks out every laptop until it enters the new one. Each laptop enters the code once, in the masked field under "Record and transcribe" in the setup form or the settings panel.

Not in the lab yet: summaries and highlights, PDF export. Rerun `pnpm run deploy:lab` after each change on the branch; `pnpm run deploy` still deploys only `minuteur-gd`.
