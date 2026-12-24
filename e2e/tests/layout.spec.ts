// The live screen at every size the app must support (SPEC.md "Ergonomics"),
// in French and Arabic, with long names: nothing overlaps, nothing overflows
// the window, nothing essential is cut off, the clock's digits stay between
// 12% and 22% of the window's height, the first popup is whole without
// scrolling, and every button can be seen whole and tapped. Each state is
// saved as a screenshot in test-results/layout/<size>/ and attached to the
// HTML report.
//
// Browser zoom at 200% is reproduced as the page sees it: a viewport half as
// wide and half as tall, at twice the pixel density.
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page, TestInfo } from "@playwright/test";
import { ar } from "../../apps/web/src/i18n/ar.ts";
import { fr } from "../../apps/web/src/i18n/fr.ts";
import type { Messages } from "../../apps/web/src/i18n/en.ts";
import { ALI, NAMES, control, createRound, expectBand, openAdmin, openLog, popup, requestButton, wait } from "./helpers.ts";
import { findLayoutProblems, findUnreachableButtons } from "./layout-check.ts";

// Each test checks and photographs up to eight states, which takes longer than most when the tests run side by side.
test.describe.configure({ timeout: 60_000 });

interface Size {
  name: string;
  width: number;
  height: number;
  /** Device pixels per CSS pixel: 2 for 200% zoom. */
  scale?: number;
  /** A phone or tablet: touch screen, mobile viewport. */
  touch?: boolean;
  /** Problems that are a known limit at this size, accepted by the owner (SPEC.md "Ergonomics", rule 11): noted in the report, not failing the test. */
  known?: readonly RegExp[];
}

/** At 200% zoom on a 1024×768 projector or a tablet, the bars, the clock at its smallest and a whole popup do not fit together: one scroll shows the popup whole. */
const NO_ROOM_FOR_A_POPUP = [/^the first popup is cut off/];

const SIZES: readonly Size[] = [
  { name: "phone-360x640", width: 360, height: 640, touch: true },
  { name: "phone-390x844", width: 390, height: 844, touch: true },
  { name: "tablet-768x1024", width: 768, height: 1024, touch: true },
  { name: "laptop-1366x768", width: 1366, height: 768 },
  { name: "projector-1024x768", width: 1024, height: 768 },
  { name: "projector-1920x1080", width: 1920, height: 1080 },
  { name: "laptop-1366x768-zoom-200", width: 683, height: 384, scale: 2 },
  { name: "projector-1920x1080-zoom-200", width: 960, height: 540, scale: 2 },
  { name: "phone-640x360-landscape", width: 640, height: 360, touch: true },
  { name: "projector-1024x768-zoom-200", width: 512, height: 384, scale: 2, known: NO_ROOM_FOR_A_POPUP },
  { name: "tablet-768x1024-zoom-200", width: 384, height: 512, scale: 2, touch: true, known: NO_ROOM_FOR_A_POPUP },
];

/** Long names, typed in the setup form's order: each team's name, then its three speakers. */
const LONG_NAMES = {
  fr: [
    "Lycée international Jean-Baptiste de La Salle",
    "Marie-Charlotte Delacroix-Fontaine",
    "Jean-Baptiste Montgolfier",
    "Anne-Sophie Vandenberghe",
    "Collège Saint-Exupéry de Casablanca",
    "Mohammed-Amine El Ouardighi",
    "Maximilien de Saint-Rémy",
    "Reda Benkirane-Tazi",
  ],
  ar: [
    "ثانوية ابن رشد التأهيلية الدولية",
    "عبد الرحمن بن عبد العزيز الإدريسي",
    "فاطمة الزهراء العلوي المراكشي",
    "محمد أمين بن الحسن الشرقاوي",
    "مدرسة الأطلس الكبير للتميز",
    "عبد الله بن يوسف الفاسي الفهري",
    "خديجة بنت محمد التازي",
    "Reda Benkirane-Tazi",
  ],
} as const;

const MESSAGES: Record<keyof typeof LONG_NAMES, Messages> = { fr, ar };

/** French in individual mode; Arabic in interactive mode, which adds the pools and a five-character clock (17:00). */
const MODES = { fr: "individual", ar: "interactive" } as const;
/** What the speech recognition hears in the recording test: a long passage, which the captions fit or, at the smallest size, cut at the top. */
const PASSAGES = {
  fr: "Mesdames et messieurs, ce soir nous défendons cette motion parce qu'elle protège les plus faibles, renforce la démocratie locale et donne enfin la parole à celles et ceux qu'on n'entend jamais dans nos conseils municipaux.",
  ar: "سيداتي وسادتي، ندافع الليلة عن هذا المقترح لأنه يحمي الأضعف ويعزز الديمقراطية المحلية ويمنح الكلمة أخيرًا لمن لا نسمع أصواتهم أبدًا في مجالسنا البلدية وفي مؤسساتنا العامة.",
} as const;

/**
 * Waits for every transition to finish: a button that moves between press and
 * release is not clicked. A transition may start a frame after a change (the
 * popups' heights are measured then), and the page's clock, being fake, stops
 * requestAnimationFrame, so this first lets a little real time pass.
 */
async function untilStill(page: Page): Promise<void> {
  await page.waitForTimeout(50);
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
}

/**
 * Waits for the fonts and for every transition to finish, so the layout is
 * final, and scrolls every list and row back to its start: Playwright scrolls
 * a button into view before it clicks it.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const el of document.querySelectorAll("*")) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
  });
  await untilStill(page);
}

/**
 * Checks the screen as it is now, before anyone scrolls, and saves it as a
 * screenshot. A problem that is a known limit at this size is noted in the
 * report as an annotation instead of failing the test.
 */
async function check(page: Page, testInfo: TestInfo, size: Size, file: string): Promise<void> {
  await settle(page);
  const shot = path.join(testInfo.project.outputDir, "layout", size.name, `${file}.png`);
  await page.screenshot({ path: shot });
  await testInfo.attach(`${size.name} ${file}`, { path: shot, contentType: "image/png" });
  const problems = [...(await page.evaluate(findLayoutProblems)), ...(await page.evaluate(findUnreachableButtons))];
  if (BAR_NEVER_SCROLLS.has(size.name) && (await barScrolls(page))) problems.push("the control bar scrolls sideways");
  const known = problems.filter((problem) => size.known?.some((pattern) => pattern.test(problem)));
  for (const problem of known) testInfo.annotations.push({ type: "known limit", description: `${size.name}, ${file}: ${problem}` });
  expect.soft(problems.filter((problem) => !known.includes(problem)), `${size.name}, ${file}`).toEqual([]);
}

/** On these screens the control bar never scrolls sideways: only on a short one (SPEC.md "Admin live screen on the projector"). */
const BAR_NEVER_SCROLLS = new Set(["projector-1920x1080", "laptop-1366x768"]);

/** Whether anything in the control bar scrolls sideways, or could. */
const barScrolls = (page: Page) =>
  page.getByTestId("controls").evaluate((bar) => [bar, ...bar.querySelectorAll("*")].some((el) => /auto|scroll/.test(getComputedStyle(el).overflowX) || el.scrollWidth > el.clientWidth + 1));

/** The settings gear: last, in the bar's corner at the inline end, on Close round's row and at least 24 px clear of it, 44 px or more, with its tooltip. */
async function expectGearInCorner(page: Page, t: Messages, language: "fr" | "ar"): Promise<void> {
  const controls = page.getByTestId("controls");
  const gear = controls.getByRole("button", { name: t.controls.settings, exact: true });
  await expect(gear).toHaveAttribute("title", t.controls.settings);
  const g = await gear.boundingBox();
  const c = await controls.getByRole("button", { name: t.controls.closeRound, exact: true }).boundingBox();
  if (g === null || c === null) throw new Error("no gear or no Close round");
  expect(Math.min(g.width, g.height)).toBeGreaterThanOrEqual(44);
  expect(Math.abs(g.y + g.height / 2 - (c.y + c.height / 2))).toBeLessThan(2);
  if (language === "fr") expect(g.x - (c.x + c.width)).toBeGreaterThanOrEqual(24);
  else expect(c.x - (g.x + g.width)).toBeGreaterThanOrEqual(24);
}

/** Creates a round in this language, with long names, in its mode. */
async function createLongRound(page: Page, language: keyof typeof LONG_NAMES): Promise<void> {
  await openAdmin(page);
  await page.locator("form select").first().selectOption(language);
  const inputs = page.locator("form input[type=text]");
  for (const [i, name] of LONG_NAMES[language].entries()) await inputs.nth(i).fill(name);
  if (MODES[language] === "interactive") await page.locator("input[type=radio][value=interactive]").check();
  await page.locator("form button[type=submit]").click();
  await expectBand(page, "waiting");
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.scale ?? 1,
      hasTouch: size.touch ?? false,
      isMobile: size.touch ?? false,
    });

    for (const language of ["fr", "ar"] as const) {
      const languageName = language === "fr" ? "French" : "Arabic";

      test(`the live screen fits, in ${languageName} with long names, ${MODES[language]} mode`, async ({ page }, testInfo) => {
        const t = MESSAGES[language];
        const names = LONG_NAMES[language];
        const controls = page.getByTestId("controls");
        const requests = page.getByTestId("requests");
        const shot = (state: string) => check(page, testInfo, size, `${language}-${state}`);

        await createLongRound(page, language);
        // In interactive mode each pool is labelled with its side first, then the team.
        if (MODES[language] === "interactive") await expect(page.getByTestId("pool-prop")).toContainText(`${t.side.prop} · ${names[0]}`);
        await shot("1-waiting");

        // Three popups in open time: two pending, one later (which starts safe time).
        await controls.getByRole("button", { name: t.controls.start, exact: true }).click();
        await wait(page, 61_000);
        await expectBand(page, "open");
        for (const name of names.slice(5, 8)) await requests.getByRole("button", { name, exact: true }).click();
        await popup(page, "opp-2").getByRole("button", { name: t.live.later, exact: true }).click();
        await expectBand(page, "safe");
        await shot("2-popups");

        // Question time, with two popups still waiting. While the speech runs, both End speech and Close round are in the bar,
        // and the check requires them whole without any scrolling.
        await popup(page, "opp-1").getByRole("button", { name: t.live.accept, exact: true }).click();
        await expectBand(page, "question");
        await expect(page.getByTestId("ending").getByRole("button")).toHaveText([t.controls.end, t.controls.closeRound]);
        await expectGearInCorner(page, t, language);
        await shot("3-question");

        // The event log, opened from the settings, while the popups wait: the speech and the panel slot share the content, the POIs above the log.
        await openLog(page, { settings: t.controls.settings, log: t.controls.log });
        await shot("4-question-log");
        await controls.getByRole("button", { name: t.controls.settings, exact: true }).click();
        await expect(page.getByTestId("panel-log")).toHaveCount(0);

        // No popups left: the clock has the full width.
        await wait(page, 15_000);
        await expectBand(page, "safe");
        for (const askerId of ["opp-2", "opp-3"]) {
          await popup(page, askerId).getByRole("button", { name: t.live.decline, exact: true }).click();
          await expect(popup(page, askerId)).toHaveCount(0);
          await untilStill(page);
        }
        await expect(page.locator("[data-testid^=popup-]")).toHaveCount(0);
        await shot("5-no-popups");

        // The settings panel, open during the speech: below the speech on a portrait screen or one narrower than 36rem, beside it otherwise.
        await controls.getByRole("button", { name: t.controls.settings, exact: true }).click();
        await expect(page.getByTestId("panel-settings")).toBeVisible();
        await shot("6-settings");
        const panel = await page.getByTestId("panel-settings").boundingBox();
        const clockBox = await page.getByTestId("clock").boundingBox();
        const below = size.height > size.width || size.width <= 576;
        expect(panel !== null && clockBox !== null && (below ? panel.y >= clockBox.y + clockBox.height : panel.y < clockBox.y + clockBox.height)).toBe(true);
        await controls.getByRole("button", { name: t.controls.settings, exact: true }).click();

        // End speech asks for confirmation in the control bar, whose buttons are whole without any scrolling too.
        await controls.getByRole("button", { name: t.controls.end, exact: true }).click();
        await expect(controls).toContainText(t.controls.confirmEnd);
        await expect(page.getByTestId("confirm").getByRole("button")).toHaveCount(2);
        await shot("7-confirm-end");
        await controls.getByRole("button", { name: t.controls.cancel, exact: true }).click();

        // Close round asks too, with the longest question: on a short screen it wraps, and the buttons stay in view.
        await controls.getByRole("button", { name: t.controls.closeRound, exact: true }).click();
        await expect(controls).toContainText(t.controls.confirmClose);
        await shot("7-confirm-close");
        await controls.getByRole("button", { name: t.controls.cancel, exact: true }).click();

        // Paused: the largest band.
        await controls.getByRole("button", { name: t.controls.pause, exact: true }).click();
        await expectBand(page, "paused");
        await shot("8-paused");
      });

      test(`with Record and transcribe on, the Transcript panel and its title in the band fit, in ${languageName}`, async ({ page }, testInfo) => {
        const t = MESSAGES[language];
        const names = LONG_NAMES[language];
        const controls = page.getByTestId("controls");
        const shot = (state: string) => check(page, testInfo, size, `${language}-recording-${state}`);
        // A silent microphone: the layout is checked, not the transcription.
        await page.addInitScript(() => {
          navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
        });
        // Speech recognition that hears a long passage at once: the subtitles show its last two lines.
        await page.addInitScript((passage) => {
          class FakeRecognition {
            lang = "";
            continuous = false;
            interimResults = false;
            maxAlternatives = 0;
            onresult: ((event: { results: { isFinal: boolean; 0: { transcript: string } }[] }) => void) | null = null;
            onerror: ((event: { error: string }) => void) | null = null;
            onend: (() => void) | null = null;
            start() {
              queueMicrotask(() => this.onresult?.({ results: [{ isFinal: true, 0: { transcript: passage } }] }));
            }
            stop() {
              queueMicrotask(() => this.onend?.());
            }
            abort() {}
          }
          const w = window as unknown as Record<string, unknown>;
          delete w.SpeechRecognition;
          w.webkitSpeechRecognition = FakeRecognition;
        }, PASSAGES[language]);

        await openAdmin(page);
        await page.locator("form select").first().selectOption(language);
        const inputs = page.locator("form input[type=text]");
        for (const [i, name] of names.entries()) await inputs.nth(i).fill(name);
        if (MODES[language] === "interactive") await page.locator("input[type=radio][value=interactive]").check();
        await page.getByTestId("access-code").fill("a-club-code-of-16-chars");
        await page.getByTestId("recording-switch").check();
        await page.locator("form button[type=submit]").click();
        // No recording indicator in the band (the lab's experiment).
        await expect(page.getByTestId("recording")).toHaveCount(0);
        await shot("1-waiting");

        await controls.getByRole("button", { name: t.controls.start, exact: true }).click();
        await controls.getByRole("button", { name: t.controls.transcript, exact: true }).click();
        // Its title in the band, its captions right under it.
        await expect(page.getByTestId("band-panel-title")).toHaveText(t.transcript.title);
        await expectGearInCorner(page, t, language);
        await expect(page.getByTestId("captions")).toContainText(PASSAGES[language]);
        await shot("2-capturing-transcript");

        // A popup above the open Transcript panel, in the question band.
        await wait(page, 61_000);
        await page.getByTestId("requests").getByRole("button", { name: names[5], exact: true }).click();
        await popup(page, "opp-1").getByRole("button", { name: t.live.accept, exact: true }).click();
        await expectBand(page, "question");
        await shot("3-question-transcript");

        await controls.getByRole("button", { name: t.controls.pause, exact: true }).click();
        await expectBand(page, "paused");
        await shot("4-paused");
      });

      test(`every answer button is whole and can be tapped, with 1, 2 and 3 popups, in ${languageName}`, async ({ page }, testInfo) => {
        const t = MESSAGES[language];
        const names = LONG_NAMES[language];
        const shot = (state: string) => check(page, testInfo, size, `${language}-popups-${state}`);

        await createLongRound(page, language);
        await page.getByTestId("controls").getByRole("button", { name: t.controls.start, exact: true }).click();
        await wait(page, 61_000);
        await expectBand(page, "open");
        // One opponent at a time: pending popups with Accept, Later, Decline and Withdraw.
        for (const [i, name] of names.slice(5, 8).entries()) {
          await page.getByTestId("requests").getByRole("button", { name, exact: true }).click();
          await expect(page.locator("[data-testid^=popup-]")).toHaveCount(i + 1);
          // The heading counts them, since on a small screen the list may show only the first.
          await expect(page.getByTestId("popups-heading")).toContainText(`${t.live.pois} (${i + 1})`);
          await shot(`${i + 1}-open`);
        }
        // A panel opened while the first popup, a pending one (the tallest kind), waits: it stays whole above the panel.
        const gear = page.getByTestId("controls").getByRole("button", { name: t.controls.settings, exact: true });
        await gear.click();
        await expect(page.getByTestId("panel-settings")).toBeVisible();
        await shot("3-open-settings");
        await page.getByTestId("panel-settings").getByRole("button", { name: t.controls.log, exact: true }).click();
        await expect(page.getByTestId("panel-log")).toBeVisible();
        await shot("3-open-log");
        await gear.click();
        await expect(page.getByTestId("panel-log")).toHaveCount(0);
        // Safe time: the first popup answered Later, then the others declined, down to one popup.
        await popup(page, "opp-1").getByRole("button", { name: t.live.later, exact: true }).click();
        await expectBand(page, "safe");
        await shot("3-safe");
        for (const askerId of ["opp-2", "opp-3"]) {
          await popup(page, askerId).getByRole("button", { name: t.live.decline, exact: true }).click();
          await expect(popup(page, askerId)).toHaveCount(0);
          await untilStill(page);
        }
        await expect(page.locator("[data-testid^=popup-]")).toHaveCount(1);
        await shot("1-safe");
      });
    }
  });
}

test.describe("a name of one long word", () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

  test("wraps inside its area, and the screen keeps its width", async ({ page }, testInfo) => {
    const word = "Wolfeschlegelsteinhausenbergerdorff";
    await openAdmin(page);
    const inputs = page.locator("form input[type=text]");
    // The first speaker of each team: the speech, then a popup and the question band.
    for (const [i, name] of NAMES.entries()) await inputs.nth(i).fill(i === 1 || i === 5 ? `${word}-${i}` : name);
    await page.locator("form button[type=submit]").click();
    await control(page, "Start speech").click();
    await wait(page, 61_000);
    await requestButton(page, `${word}-5`).click();
    await popup(page, "opp-1").getByRole("button", { name: "Accept", exact: true }).click();
    await expectBand(page, "question");
    await check(page, testInfo, { name: "phone-360x640", width: 360, height: 640 }, "long-word");
  });
});

test.describe("the grid", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  /** The heights of the four rows, and whether the clock's cell is inside the content row. */
  const measure = (page: Page) =>
    page.evaluate(() => {
      const box = (zone: string) => document.querySelector(`[data-zone=${zone}]`)?.getBoundingClientRect();
      const rows = ["band", "content", "requests", "controls"].map((zone) => box(zone)?.height ?? 0);
      const content = box("content");
      const cell = box("clock");
      const inside = content !== undefined && cell !== undefined && cell.top >= content.top - 0.5 && cell.bottom <= content.bottom + 0.5;
      return { rows: rows.map(Math.round), total: Math.round(rows.reduce((a, b) => a + b, 0)), window: innerHeight, cell: Math.round(cell?.height ?? 0), inside };
    });

  test("its rows fill the window exactly, and nothing in the clock's cell can make them grow", async ({ page }) => {
    await createRound(page);
    await control(page, "Start speech").click();
    await wait(page, 61_000);
    await requestButton(page, ALI).click();
    await settle(page);
    const first = await measure(page);
    expect(first.total).toBe(first.window);
    expect(first.inside).toBe(true);

    // The cell is a size container: a clock three times its height overflows it, and the grid stays as it was.
    const huge = await page.addStyleTag({ content: ".live-clock { font-size: 300cqh !important; }" });
    await settle(page);
    expect(await measure(page)).toEqual(first);
    await huge.evaluate((el) => (el as Element).remove());

    // Down to a small window and back: the rows always add up to the window, and come back the same.
    for (const [width, height] of [[1024, 600], [700, 400], [480, 320], [1366, 768]] as const) {
      await page.setViewportSize({ width, height });
      await settle(page);
      const now = await measure(page);
      expect(now.total, `${width}×${height}`).toBe(height);
      expect(now.inside, `${width}×${height}`).toBe(true);
    }
    expect(await measure(page)).toEqual(first);
  });
});
