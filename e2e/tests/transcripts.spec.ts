// Record and transcribe (SPEC.md "Transcripts"), with Chrome's fake
// microphone (playwright.config.ts) and the endpoint answered by the test,
// so no test spends neurons. The round's clock is paused as in the other
// tests; the microphone's audio runs in real time.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { Page, Request, Route } from "@playwright/test";
import { band, control, controls, createRound, endSpeech, NAMES, openAdmin, wait } from "./helpers.ts";

const CODE = "a-club-code-of-16-chars";

// The fake endpoint must see every request: no service worker in between.
test.use({ serviceWorkers: "block" });

/** Counts the page's microphone requests. */
async function countMicrophone(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { microphoneRequests: number };
    w.microphoneRequests = 0;
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) => {
      w.microphoneRequests++;
      return original(constraints);
    };
  });
}

/** A browser without speech recognition: the captions are Whisper's. */
async function noSpeechRecognition(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    delete w.webkitSpeechRecognition;
  });
}

interface FakeSession {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  started: boolean;
}

/** Chrome's speech recognition, played by the test: `fakeSpeech.hear(...)` and `fakeSpeech.end(...)` act on the latest session. */
async function fakeSpeechRecognition(page: Page) {
  await page.addInitScript(() => {
    type Result = { isFinal: boolean; 0: { transcript: string } };
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 0;
      started = false;
      onresult: ((event: { results: Result[] }) => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      results: Result[] = [];
      constructor() {
        speech.sessions.push(this);
      }
      start() {
        this.started = true;
      }
      stop() {
        queueMicrotask(() => this.onend?.());
      }
      abort() {}
    }
    const speech = {
      sessions: [] as FakeRecognition[],
      hear(transcript: string, final: boolean) {
        const session = speech.sessions[speech.sessions.length - 1]!;
        const last = session.results[session.results.length - 1];
        const result: Result = { isFinal: final, 0: { transcript } };
        if (last !== undefined && !last.isFinal) session.results[session.results.length - 1] = result;
        else session.results.push(result);
        session.onresult?.({ results: session.results });
      },
      end(error?: string) {
        const session = speech.sessions[speech.sessions.length - 1]!;
        if (error !== undefined) session.onerror?.({ error });
        session.onend?.();
      },
    };
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    w.webkitSpeechRecognition = FakeRecognition;
    w.fakeSpeech = speech;
  });
}

type FakeSpeech = { sessions: FakeSession[]; hear(transcript: string, final: boolean): void; end(error?: string): void };
const sessions = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { fakeSpeech: FakeSpeech }).fakeSpeech.sessions.map(({ lang, continuous, interimResults, started }) => ({ lang, continuous, interimResults, started })),
  );
const hear = (page: Page, transcript: string, final: boolean) =>
  page.evaluate(([text, isFinal]) => (window as unknown as { fakeSpeech: FakeSpeech }).fakeSpeech.hear(text, isFinal), [transcript, final] as const);
const endSession = (page: Page, error: string) => page.evaluate((e) => (window as unknown as { fakeSpeech: FakeSpeech }).fakeSpeech.end(e), error);

const microphoneRequests = (page: Page) => page.evaluate(() => (window as unknown as { microphoneRequests: number }).microphoneRequests);

/** What Whisper would answer: a sentence, then a stock phrase the laptop must drop. */
function answer(text: string) {
  return {
    segments: [
      { text, start: 0.2, end: 1.0, words: text.split(" ").filter(Boolean).map((word, i) => ({ word: ` ${word}`, start: 0.2 + i * 0.2, end: 0.4 + i * 0.2 })) },
      { text: " Thanks for watching!", start: 1.1, end: 1.6, words: [{ word: " Thanks for watching!", start: 1.1, end: 1.6 }] },
    ],
    neurons: 2.5,
  };
}

/** Answers /api/transcribe: each request gets the next reply, the last one repeated. */
async function fakeEndpoint(page: Page, replies: ((request: Request) => Promise<void> | void | { status: number; body: unknown })[]) {
  const seen: Request[] = [];
  await page.route("**/api/transcribe**", async (route: Route) => {
    const request = route.request();
    seen.push(request);
    const reply = replies[Math.min(seen.length, replies.length) - 1];
    const result = await reply?.(request);
    const { status, body } = result ?? { status: 200, body: answer("Good evening everyone.") };
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return seen;
}

/** Creates a round with Record and transcribe on, after entering the club's access code. */
async function createRecordingRound(page: Page) {
  await openAdmin(page);
  const inputs = page.locator("form input[type=text]");
  for (const [i, name] of NAMES.entries()) await inputs.nth(i).fill(name);
  const recordSwitch = page.getByTestId("recording-switch");
  await expect(recordSwitch).toBeDisabled();
  await expect(page.getByTestId("captions-notice")).toHaveText(
    "Live captions use Google speech recognition in Chrome; audio is sent to Google and Cloudflare.",
  );
  await expect(page.locator("form")).toContainText("Enter the club's access code first");
  const code = page.getByTestId("access-code");
  await expect(code).toHaveAttribute("type", "password");
  await code.fill(CODE);
  await expect(recordSwitch).toBeEnabled();
  await recordSwitch.check();
  await page.locator("form button[type=submit]").click();
  await expect(band(page)).toBeVisible();
}

test("with Record and transcribe off, no transcript code loads and the microphone is never asked for", async ({ page }) => {
  await countMicrophone(page);
  const seen = await fakeEndpoint(page, []);
  await createRound(page);
  await expect(page.getByTestId("recording")).toHaveCount(0);
  await expect(control(page, "Transcript")).toHaveCount(0);

  await control(page, "Start speech").click();
  await page.waitForTimeout(2_000); // the fake microphone would have had time to record
  await endSpeech(page);

  expect(await microphoneRequests(page)).toBe(0);
  expect(seen).toHaveLength(0);
  const loaded = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name));
  expect(loaded.filter((url) => /\/assets\/lab-/.test(url))).toEqual([]);
});

test("records a speech from the fake microphone and shows its draft captions, labelled, filtered, and exported", async ({ page }) => {
  await countMicrophone(page);
  await noSpeechRecognition(page);
  const seen = await fakeEndpoint(page, []);
  await createRecordingRound(page);
  // The code never reaches the screen or the log.
  await expect(page.locator("body")).not.toContainText(CODE);

  const indicator = page.getByTestId("recording");
  await expect(indicator).toHaveAttribute("data-recording", "on");
  await expect(indicator).toHaveText("Recording on");
  expect(await microphoneRequests(page)).toBe(1);

  await control(page, "Start speech").click();
  await expect(indicator).toHaveAttribute("data-recording", "capturing");
  await expect(indicator).toHaveText("Recording");
  await control(page, "Transcript").click();
  const panel = page.getByTestId("transcript");
  await expect(panel).toContainText("Automatic draft: it may contain errors.");
  // During the speech: Whisper's captions as subtitles (no speech recognition in this browser), not the whole transcript.
  await expect(page.getByTestId("captions")).toHaveAttribute("data-source", "whisper");
  await expect(page.getByTestId("captions-speaker")).toHaveText("Sara");
  await expect(page.getByTestId("transcript-items")).toHaveCount(0);

  await page.waitForTimeout(3_000); // three seconds of the fake microphone
  await endSpeech(page); // the end of a speech always cuts
  await expect(indicator).toHaveAttribute("data-recording", "on");

  await expect(page.getByTestId("transcript-text")).toHaveText([/Sara\s+Good evening everyone\./]);
  await expect(panel).not.toContainText("Thanks for watching");
  await expect(page.getByTestId("transcript-speech")).toHaveText([/1st Proposition · Sara/]);

  // One request, carrying the code and a WAV chunk in the round's language.
  expect(seen).toHaveLength(1);
  const request = seen[0]!;
  expect(request.headers()["authorization"]).toBe(`Bearer ${CODE}`);
  expect(new URL(request.url()).searchParams.get("language")).toBe("en");
  expect(request.postDataBuffer()?.subarray(0, 4).toString()).toBe("RIFF");

  // Between speeches: the whole transcript, with Export.
  const download = page.waitForEvent("download");
  await page.getByTestId("transcript-export").click();
  const file = readFileSync((await (await download).path())!, "utf8");
  expect(file).toContain("Transcript (automatic draft, may contain errors)");
  expect(file).toContain(`Proposition: ${NAMES[0]} (${NAMES[1]}, ${NAMES[2]}, ${NAMES[3]})`);
  expect(file).toContain("== 1st Proposition · Sara ==");
  expect(file).toContain("Sara: Good evening everyone.");
  expect(file).not.toContain(CODE);
  expect(file).not.toContain("Thanks for watching");

  // Close round warns that the transcript goes too.
  await control(page, "Close round").click();
  await expect(controls(page)).toContainText("Its log and its transcript are deleted from this device.");
});

test("a chunk whose request fails is a marked gap until its text arrives, and the round carries on", async ({ page }) => {
  await noSpeechRecognition(page);
  const seen = await fakeEndpoint(page, [() => ({ status: 502, body: { error: "AI_FAILED" } }), () => ({ status: 200, body: answer("Second try.") })]);
  await createRecordingRound(page);
  await control(page, "Start speech").click();
  await control(page, "Transcript").click();
  await page.waitForTimeout(2_500);
  await endSpeech(page);

  await expect(page.getByTestId("transcript-gap")).toHaveText(["Not transcribed yet"]);
  await expect(page.getByTestId("transcript-status")).toContainText("Transcription is failing and will try again. Recording carries on.");
  expect(seen).toHaveLength(1);

  // The next speech can start meanwhile.
  await control(page, "Start speech").click();
  await expect(band(page)).toHaveAttribute("data-band", "protected");

  // 5 s later it is sent again; once the speech ends, the whole transcript shows its text in place of the gap.
  await wait(page, 5_000);
  await expect.poll(() => seen.length).toBe(2);
  await endSpeech(page);
  await expect(page.getByTestId("transcript-text").first()).toHaveText(/Sara\s+Second try\./);
  await expect(page.getByTestId("transcript-gap")).toHaveCount(0);
});

test("with Chrome's speech recognition, the captions are its words, as subtitles; the transcript and its export stay Whisper's", async ({ page }) => {
  await fakeSpeechRecognition(page);
  await fakeEndpoint(page, []);
  await createRecordingRound(page);
  expect(await sessions(page)).toEqual([]);

  await control(page, "Start speech").click();
  await control(page, "Transcript").click();
  await expect.poll(() => sessions(page)).toEqual([{ lang: "en-US", continuous: true, interimResults: true, started: true }]);
  const captions = page.getByTestId("captions");
  await expect(captions).toHaveAttribute("data-source", "browser");
  await expect(page.getByTestId("captions-speaker")).toHaveText("Sara");

  // Interim words as they come, replaced by the final text.
  const fresh = page.locator("[data-testid=captions-text][data-fresh]");
  const faded = page.locator("[data-testid=captions-text]:not([data-fresh])");
  await hear(page, "Ladies and gent", false);
  await expect(fresh).toHaveText("Ladies and gent");
  await hear(page, "Ladies and gentlemen, tonight we propose.", true);
  await expect(fresh).toHaveText("Ladies and gentlemen, tonight we propose.");
  await expect(faded).toHaveCount(0);
  await expect(page.getByTestId("transcript-items")).toHaveCount(0);

  // It stops by itself after a silence: started again at once, with no message.
  await endSession(page, "no-speech");
  await wait(page, 100);
  await expect.poll(async () => (await sessions(page)).length).toBe(2);
  await expect(page.getByTestId("transcript")).not.toContainText("keep failing");

  // The newest sentence in full colour, the older text of the last 15 s faded, under the speaker's name.
  await wait(page, 5_000);
  await hear(page, "Our first argument", true);
  await expect(fresh).toHaveText("Our first argument");
  await expect(faded).toHaveText(["Ladies and gentlemen, tonight we propose."]);
  await expect(page.getByTestId("captions-speaker")).toHaveText(["Sara"]);

  // Text leaves as it passes 15 s: the first sentence, then the second (the panel redraws every 250 ms).
  await wait(page, 10_500);
  await expect(faded).toHaveCount(0);
  await expect(fresh).toHaveText("Our first argument");
  await wait(page, 5_000);
  await expect(page.getByTestId("captions-text")).toHaveCount(0);
  await expect(page.getByTestId("captions-speaker")).toHaveText(["Sara"]);

  await page.waitForTimeout(3_000); // the fake microphone, for Whisper
  await endSpeech(page);
  // Between speeches: Whisper's transcript only.
  await expect(captions).toHaveCount(0);
  await expect(page.getByTestId("transcript-text")).toHaveText([/Sara\s+Good evening everyone\./]);
  await expect(page.getByTestId("transcript")).not.toContainText("Ladies and gentlemen");
  const download = page.waitForEvent("download");
  await page.getByTestId("transcript-export").click();
  const file = readFileSync((await (await download).path())!, "utf8");
  expect(file).toContain("Sara: Good evening everyone.");
  expect(file).not.toContain("Ladies and gentlemen");
  expect(file).not.toContain("first argument");
});
