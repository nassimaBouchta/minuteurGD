// Interactive mode: team pools, and the settings panel's locks (SPEC.md
// "Interactive mode" and "Debate setup").
import { expect, test } from "@playwright/test";
import { clock, control, createRound, endSpeech, expectBand, NAMES, openAdmin, wait } from "./helpers.ts";

test("speakers draw from their team's pool, and the settings lock what cannot change", async ({ page }) => {
  await createRound(page, { mode: "interactive" });
  await expect(clock(page)).toHaveText("17:00");

  // In the settings panel a new speech length moves no pool: a pool changes
  // only when it is typed. When the Proposition's speech starts, its pool
  // locks and goes back to the round's value, so the change can still be saved.
  await control(page, "Settings").click();
  const settings = page.getByTestId("panel-settings");
  const propPool = settings.getByLabel("Proposition pool");
  const oppPool = settings.getByLabel("Opposition pool");
  await expect(settings).toContainText("changing a length does not change the pools");
  await settings.getByLabel("Speech length").fill("6:00");
  await expect(propPool).toHaveValue("17:00");
  await expect(oppPool).toHaveValue("17:00");
  await propPool.fill("20:00");
  await oppPool.fill("20:00");
  await control(page, "Start speech").click();
  await expect(propPool).toBeDisabled();
  await expect(propPool).toHaveValue("17:00");
  await expect(oppPool).toHaveValue("20:00");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toHaveCount(0);

  await wait(page, 90_000);
  await expect(clock(page)).toHaveText("15:30");
  await expect(page.getByTestId("pool-prop")).toContainText("15:30");
  await expect(page.getByTestId("pool-opp")).toContainText("20:00");

  // During the Proposition's speech, its pool and the time mode are locked,
  // and a length change moves neither pool.
  await control(page, "Settings").click();
  await expect(settings.locator("input[type=radio]").first()).toBeDisabled();
  await expect(settings).toContainText("Locked once the first speech has started");
  await expect(propPool).toBeDisabled();
  await expect(settings).toContainText("Locked while this team is speaking");
  await expect(oppPool).toBeEnabled();
  await settings.getByLabel("Reply length").fill("3:00");
  await expect(propPool).toHaveValue("17:00");
  await expect(oppPool).toHaveValue("20:00");
  await settings.getByRole("button", { name: "Cancel" }).click();

  await endSpeech(page);
  await expectBand(page, "waiting");
  await expect(clock(page)).toHaveText("20:00");

  // Between speeches the Proposition's pool can change, but must stay above what it has used.
  await control(page, "Settings").click();
  await settings.getByLabel("Proposition pool").fill("1:00");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toContainText("Must be more than 1:30, the time this team has already used");
  await settings.getByLabel("Proposition pool").fill("16:00");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toHaveCount(0);
  await expect(page.getByTestId("pool-prop")).toContainText("14:30");
});

test("in the setup form, each pool follows the lengths until it is typed", async ({ page }) => {
  await openAdmin(page);
  await page.locator("input[type=radio][value=interactive]").check();
  const prop = page.getByLabel("Proposition pool");
  const opp = page.getByLabel("Opposition pool");
  await expect(prop).toHaveValue("17:00");
  await expect(opp).toHaveValue("17:00");

  await page.getByLabel("Speech length").fill("6:00");
  await expect(prop).toHaveValue("20:00");
  await expect(opp).toHaveValue("20:00");
  await opp.fill("18:00");
  await page.getByLabel("Reply length").fill("3:00");
  await expect(prop).toHaveValue("21:00");
  await expect(opp).toHaveValue("18:00");

  const inputs = page.locator("form input[type=text]");
  for (const [i, name] of NAMES.entries()) await inputs.nth(i).fill(name);
  await page.locator("form button[type=submit]").click();
  await expect(clock(page)).toHaveText("21:00");
  await expect(page.getByTestId("pool-opp")).toContainText("18:00");
});
