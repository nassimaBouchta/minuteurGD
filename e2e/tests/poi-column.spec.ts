// The POI column (SPEC.md "Admin live screen on the projector"): shown only
// while there is at least one popup, so until then the clock has the full
// width. It comes and goes with a short transition, and at once when the
// browser asks for reduced motion.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ALI, clock, control, createRound, expectBand, popup, requestButton, wait } from "./helpers.ts";

/** Records the CSS transitions that start from now on. */
async function recordTransitions(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { transitions: string[] };
    w.transitions = [];
    document.addEventListener("transitionrun", (event) => w.transitions.push(event.propertyName));
  });
  return () => page.evaluate(() => (window as unknown as { transitions: string[] }).transitions);
}

const settled = (page: Page) => expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
const clockWidth = async (page: Page) => (await clock(page).boundingBox())?.width ?? 0;

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  const how = reducedMotion === "reduce" ? "at once with reduced motion" : "with a short transition";
  test(`the POI column comes with the first popup and goes with the last, ${how}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await createRound(page);
    await control(page, "Start speech").click();
    await wait(page, 61_000);
    await expectBand(page, "open");
    await expect(page.getByTestId("popups")).toHaveCount(0);
    const fullWidth = await clockWidth(page);

    const transitions = await recordTransitions(page);
    await requestButton(page, ALI).click();
    await expect(page.getByTestId("popups")).toBeVisible();
    if (reducedMotion === "no-preference") await expect.poll(transitions).toContain("grid-template-columns");
    await settled(page);
    if (reducedMotion === "reduce") expect(await transitions()).toEqual([]);
    expect(await clockWidth(page)).toBeLessThan(fullWidth);

    await popup(page, "opp-1").getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByTestId("popups")).toHaveCount(0);
    await settled(page);
    if (reducedMotion === "reduce") expect(await transitions()).toEqual([]);
    expect(await clockWidth(page)).toBeCloseTo(fullWidth, 0);
  });
}
