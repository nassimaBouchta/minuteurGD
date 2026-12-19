// Offline loading (SPEC.md "Technology stack" and "Build plan", Club
// release): after one visit, the app opens and reloads with no network,
// fonts included, and a round runs and resumes as usual.
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { controls, expectBand, NAMES, openAdmin } from "./helpers.ts";

/** Waits until the service worker has cached the app and serves this page. */
async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller === null) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    }
  });
}

test("after one visit, the app opens, reloads and runs a round with no network, fonts included", async ({ page, context }) => {
  await openAdmin(page);
  await waitForServiceWorker(page);

  await context.setOffline(true);
  const failed: string[] = [];
  const fromNetwork: string[] = [];
  page.on("requestfailed", (request) => failed.push(request.url()));
  page.on("response", (response) => {
    if (!response.fromServiceWorker()) fromNetwork.push(response.url());
  });

  await page.reload();
  await expect(page.locator("form")).toBeVisible();

  // An Arabic round: its font was never used during the visit, but it was cached with the rest.
  await page.locator("form select").first().selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const inputs = page.locator("form input[type=text]");
  for (const [i, name] of NAMES.entries()) await inputs.nth(i).fill(name);
  await page.locator("form button[type=submit]").click();
  await controls(page).getByRole("button", { name: "بدء الخطاب" }).click();
  await expectBand(page, "protected");

  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', ""));
  });
  expect(fonts).toEqual(expect.arrayContaining(["Inter Variable", "Noto Sans Arabic Variable"]));

  // A reload, still offline, resumes the round.
  await page.reload();
  await expectBand(page, "protected");
  await expect(page.getByTestId("speech")).toHaveText("المتحدث الأول للحكومة");

  expect(failed).toEqual([]);
  expect(fromNetwork).toEqual([]);
});
