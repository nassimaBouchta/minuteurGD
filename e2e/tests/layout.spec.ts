// The live screen at every size the app must support (SPEC.md "Ergonomics"),
// in French and Arabic, with long names: nothing overlaps, nothing overflows
// the window, nothing essential is cut off. Each state is saved as a
// screenshot in test-results/layout/<size>/ and attached to the HTML report.
//
// Browser zoom at 200% is reproduced as the page sees it: a viewport half as
// wide and half as tall, at twice the pixel density.
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page, TestInfo } from "@playwright/test";
import { ar } from "../../apps/web/src/i18n/ar.ts";
import { fr } from "../../apps/web/src/i18n/fr.ts";
import type { Messages } from "../../apps/web/src/i18n/en.ts";
import { ALI, control, createRound, expectBand, openAdmin, popup, requestButton, wait } from "./helpers.ts";
import { findLayoutProblems } from "./layout-check.ts";

interface Size {
  name: string;
  width: number;
  height: number;
  /** Device pixels per CSS pixel: 2 for 200% zoom. */
  scale?: number;
  /** A phone or tablet: touch screen, mobile viewport. */
  touch?: boolean;
}

const SIZES: readonly Size[] = [
  { name: "phone-360x640", width: 360, height: 640, touch: true },
  { name: "tablet-768x1024", width: 768, height: 1024, touch: true },
  { name: "laptop-1366x768", width: 1366, height: 768 },
  { name: "projector-1024x768", width: 1024, height: 768 },
  { name: "projector-1920x1080", width: 1920, height: 1080 },
  { name: "laptop-1366x768-zoom-200", width: 683, height: 384, scale: 2 },
  { name: "projector-1920x1080-zoom-200", width: 960, height: 540, scale: 2 },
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

/**
 * Waits for the fonts and for every transition to finish, so the layout is
 * final, and scrolls every list back to its top: Playwright scrolls a button
 * into view before it clicks it.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const el of document.querySelectorAll("*")) el.scrollTop = 0;
  });
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
}

/** Checks the screen as it is now, and saves it as a screenshot. */
async function check(page: Page, testInfo: TestInfo, size: Size, file: string): Promise<void> {
  await settle(page);
  const shot = path.join(testInfo.project.outputDir, "layout", size.name, `${file}.png`);
  await page.screenshot({ path: shot });
  await testInfo.attach(`${size.name} ${file}`, { path: shot, contentType: "image/png" });
  expect.soft(await page.evaluate(findLayoutProblems), `${size.name}, ${file}`).toEqual([]);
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
      test(`the live screen fits, in ${language === "fr" ? "French" : "Arabic"} with long names, ${MODES[language]} mode`, async ({ page }, testInfo) => {
        const t = MESSAGES[language];
        const names = LONG_NAMES[language];
        const controls = page.getByTestId("controls");
        const requests = page.getByTestId("requests");
        const shot = (state: string) => check(page, testInfo, size, `${language}-${state}`);

        await openAdmin(page);
        await page.locator("form select").first().selectOption(language);
        const inputs = page.locator("form input[type=text]");
        for (const [i, name] of names.entries()) await inputs.nth(i).fill(name);
        if (MODES[language] === "interactive") await page.locator("input[type=radio][value=interactive]").check();
        await page.locator("form button[type=submit]").click();
        await expectBand(page, "waiting");
        await shot("1-waiting");

        // Three popups in open time: two pending, one later (which starts safe time).
        await controls.getByRole("button", { name: t.controls.start, exact: true }).click();
        await wait(page, 61_000);
        await expectBand(page, "open");
        for (const name of names.slice(5, 8)) await requests.getByRole("button", { name, exact: true }).click();
        await popup(page, "opp-2").getByRole("button", { name: t.live.later, exact: true }).click();
        await expectBand(page, "safe");
        await shot("2-popups");

        // Question time, with two popups still waiting.
        await popup(page, "opp-1").getByRole("button", { name: t.live.accept, exact: true }).click();
        await expectBand(page, "question");
        await shot("3-question");

        // No popups left: the clock has the full width.
        await wait(page, 15_000);
        await expectBand(page, "safe");
        for (const askerId of ["opp-2", "opp-3"]) await popup(page, askerId).getByRole("button", { name: t.live.decline, exact: true }).click();
        await expect(page.locator("[data-testid^=popup-]")).toHaveCount(0);
        await shot("4-no-popups");

        // The settings panel, open during the speech: below the speech on a narrow portrait screen, beside it otherwise.
        await controls.getByRole("button", { name: t.controls.settings, exact: true }).click();
        await expect(page.getByTestId("panel-settings")).toBeVisible();
        await shot("5-settings");
        const panel = await page.getByTestId("panel-settings").boundingBox();
        const clockBox = await page.getByTestId("clock").boundingBox();
        const below = size.width < 768 && size.height > size.width;
        expect(panel !== null && clockBox !== null && (below ? panel.y >= clockBox.y + clockBox.height : panel.y < clockBox.y + clockBox.height)).toBe(true);
      });
    }
  });
}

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
