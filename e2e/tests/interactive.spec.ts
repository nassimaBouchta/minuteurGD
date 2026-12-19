// Interactive mode: team pools, and the settings panel's locks (SPEC.md
// "Interactive mode" and "Debate setup").
import { expect, test } from "@playwright/test";
import { clock, control, createRound, endSpeech, expectBand, wait } from "./helpers.ts";

test("speakers draw from their team's pool, and the settings lock what cannot change", async ({ page }) => {
  await createRound(page, { mode: "interactive" });
  await expect(clock(page)).toHaveText("28:00");
  await control(page, "Start speech").click();
  await wait(page, 90_000);
  await expect(clock(page)).toHaveText("26:30");
  await expect(page.getByTestId("pool-prop")).toContainText("26:30");
  await expect(page.getByTestId("pool-opp")).toContainText("28:00");

  // During the Proposition's speech, its pool and the time mode are locked.
  await control(page, "Settings").click();
  const settings = page.getByTestId("panel-settings");
  await expect(settings.locator("input[type=radio]").first()).toBeDisabled();
  await expect(settings).toContainText("Locked once the first speech has started");
  await expect(settings.getByLabel("Proposition pool")).toBeDisabled();
  await expect(settings).toContainText("Locked while this team is speaking");
  await expect(settings.getByLabel("Opposition pool")).toBeEnabled();
  await settings.getByRole("button", { name: "Cancel" }).click();

  await endSpeech(page);
  await expectBand(page, "waiting");
  await expect(clock(page)).toHaveText("28:00");

  // Between speeches the Proposition's pool can change, but must stay above what it has used.
  await control(page, "Settings").click();
  await settings.getByLabel("Proposition pool").fill("1:00");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toContainText("Must be more than 1:30, the time this team has already used");
  await settings.getByLabel("Proposition pool").fill("27:00");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toHaveCount(0);
  await expect(page.getByTestId("pool-prop")).toContainText("25:30");
});
