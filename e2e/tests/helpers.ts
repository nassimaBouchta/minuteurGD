// Shared steps for the end-to-end tests. Time is Playwright's fake clock,
// paused, so every step happens at an exact time and boundaries such as
// 0:59 and 1:00 can be tested.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** Local wall-clock time the page loads at, so the event log reads 10:00:00. */
export const T0 = new Date(2026, 11, 19, 10, 0, 0).getTime();
/** When the clock is paused; the round is created and its first speech started at this time. */
export const START = T0 + 10_000;

/** Prop: the team, then prop-1, prop-2, prop-3. Opp: the team, then opp-1, opp-2, opp-3. */
export const NAMES = ["Lycée Ibn Rochd", "Sara", "Nadia", "Omar", "مدرسة الأطلس", "علي", "Lina", "Karim"] as const;
export const ALI = "علي";

export type BandKind = "waiting" | "protected" | "open" | "safe" | "question" | "noPois" | "paused" | "finished";

export async function openAdmin(page: Page): Promise<void> {
  await page.clock.install({ time: T0 });
  await page.goto("/admin");
  await page.clock.pauseAt(START);
  await expect(page.locator("form")).toBeVisible();
}

/** Opens the admin page and creates a round with the default timings: 5:00 speeches, 2:00 replies, 60 s / 30 s protected, 15 s question; in interactive mode, 17:00 pools. */
export async function createRound(
  page: Page,
  options: { mode?: "individual" | "interactive"; language?: "fr" | "en" | "ar" } = {},
): Promise<void> {
  await openAdmin(page);
  if (options.language !== undefined) await page.locator("form select").first().selectOption(options.language);
  const inputs = page.locator("form input[type=text]");
  for (const [i, name] of NAMES.entries()) await inputs.nth(i).fill(name);
  if (options.mode === "interactive") await page.locator("input[type=radio][value=interactive]").check();
  await page.locator("form button[type=submit]").click();
  await expect(page.getByTestId("band")).toBeVisible();
}

export const band = (page: Page) => page.getByTestId("band");
export const clock = (page: Page) => page.getByTestId("clock");
export const controls = (page: Page) => page.getByTestId("controls");
export const requests = (page: Page) => page.getByTestId("requests");
export const requestButton = (page: Page, name: string) => requests(page).getByRole("button", { name, exact: true });
export const popup = (page: Page, askerId: string) => page.getByTestId(`popup-${askerId}`);
export const control = (page: Page, name: string) => controls(page).getByRole("button", { name, exact: true });

/** Opens the event log: from the settings (the gear), in their place. */
export async function openLog(page: Page, names = { settings: "Settings", log: "Event log" }): Promise<void> {
  await control(page, names.settings).click();
  await page.getByTestId("panel-settings").getByRole("button", { name: names.log, exact: true }).click();
  await expect(page.getByTestId("panel-log")).toBeVisible();
}

export async function expectBand(page: Page, kind: BandKind): Promise<void> {
  await expect(band(page)).toHaveAttribute("data-band", kind);
}

/** Moves the paused clock forward by `ms`, firing what falls due on the way. */
export async function wait(page: Page, ms: number): Promise<void> {
  await page.clock.fastForward(ms);
}

/** Ends the running speech from the control bar, confirming inline. */
export async function endSpeech(page: Page): Promise<void> {
  await control(page, "End speech").click();
  await expect(controls(page)).toContainText("End this speech?");
  await control(page, "End speech").click();
}
