// The POI column (SPEC.md "Admin live screen on the projector"): shown only
// while there is at least one popup, so until then the clock has the full
// width. It comes and goes with a short transition, and at once when the
// browser asks for reduced motion.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ALI, control, createRound, expectBand, popup, requestButton, wait } from "./helpers.ts";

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

/** Beside the speech on a landscape screen, the clock's cell narrower; below it on a portrait one, the cell shorter. */
const LAYOUTS = [
  { where: "beside the speech", viewport: { width: 1280, height: 800 }, property: "grid-template-columns", side: "width" },
  { where: "below the speech on a portrait tablet", viewport: { width: 768, height: 1024 }, property: "grid-template-rows", side: "height" },
] as const;

for (const layout of LAYOUTS) {
  test.describe(`the POI column, ${layout.where}`, () => {
    test.use({ viewport: layout.viewport });
    const clockSize = async (page: Page) => (await page.locator("[data-zone=clock]").boundingBox())?.[layout.side] ?? 0;

    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      const how = reducedMotion === "reduce" ? "at once with reduced motion" : "with a short transition";
      test(`comes with the first popup and goes with the last, ${how}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await createRound(page);
        await control(page, "Start speech").click();
        await wait(page, 61_000);
        await expectBand(page, "open");
        await expect(page.getByTestId("popups")).toHaveCount(0);
        const full = await clockSize(page);

        const transitions = await recordTransitions(page);
        await requestButton(page, ALI).click();
        await expect(page.getByTestId("popups")).toBeVisible();
        if (reducedMotion === "no-preference") await expect.poll(transitions).toContain(layout.property);
        await settled(page);
        if (reducedMotion === "reduce") expect(await transitions()).toEqual([]);
        expect(await clockSize(page)).toBeLessThan(full);

        const before = (await transitions()).length;
        await popup(page, "opp-1").getByRole("button", { name: "Decline", exact: true }).click();
        await expect(page.getByTestId("popups")).toHaveCount(0);
        if (reducedMotion === "no-preference") await expect.poll(async () => (await transitions()).slice(before)).toContain(layout.property);
        await settled(page);
        if (reducedMotion === "reduce") expect(await transitions()).toEqual([]);
        expect(await clockSize(page)).toBeCloseTo(full, 0);
      });
    }
  });
}
