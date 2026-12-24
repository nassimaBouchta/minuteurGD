// The admin's overrides (SPEC.md "Admin overrides"), saving and resuming the
// round, and closing it.
import { expect, test } from "@playwright/test";
import { ALI, clock, control, controls, createRound, endSpeech, expectBand, popup, requestButton, wait } from "./helpers.ts";

test("pause freezes everything; opening protected time is counted in speaking time", async ({ page }) => {
  await createRound(page);
  await control(page, "Start speech").click();
  await wait(page, 30_000);
  await control(page, "Pause").click();
  await expectBand(page, "paused");
  await wait(page, 60_000);
  await expect(clock(page)).toHaveText("4:30");
  await expect(requestButton(page, ALI)).toBeDisabled();
  await control(page, "Resume").click();
  await expectBand(page, "protected");
  await wait(page, 29_999);
  await expectBand(page, "protected");
  await wait(page, 1);
  await expectBand(page, "open");
});

test("End speech asks for confirmation inline, and Cancel keeps the speech running", async ({ page }) => {
  await createRound(page);
  await control(page, "Start speech").click();
  await wait(page, 20_000);
  await control(page, "End speech").click();
  await expect(controls(page)).toContainText("End this speech?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await control(page, "Cancel").click();
  await expectBand(page, "protected");
  await endSpeech(page);
  await expectBand(page, "waiting");
  await expect(page.getByTestId("speech")).toHaveText("1st Opposition");
});

test("Undo after a mis-tapped Accept restores the popup and the clock", async ({ page }) => {
  await createRound(page);
  await control(page, "Start speech").click();
  await wait(page, 60_000);
  await requestButton(page, ALI).click();
  await wait(page, 5_000);
  await popup(page, "opp-1").getByRole("button", { name: "Accept" }).click();
  await expectBand(page, "question");
  await wait(page, 5_000);
  await control(page, "Undo").click();
  await expectBand(page, "open");
  await expect(popup(page, "opp-1")).toHaveAttribute("data-status", "pending");
  // As if Accept was never tapped: the clock ran the whole time.
  await expect(clock(page)).toHaveText("3:50");
});

test("a reload during question time resumes the round where it was", async ({ page }) => {
  await createRound(page);
  await control(page, "Start speech").click();
  await wait(page, 60_000);
  await requestButton(page, ALI).click();
  await popup(page, "opp-1").getByRole("button", { name: "Accept" }).click();
  await wait(page, 5_000);
  await page.reload();
  await expectBand(page, "question");
  await expect(page.getByTestId("question-left")).toHaveText("0:10");
  await expect(clock(page)).toHaveText("4:00");
  await wait(page, 10_000);
  await expectBand(page, "safe");
  await expect(clock(page)).toHaveText("4:00");
});

test("closing the round deletes it from this device and returns to setup", async ({ page }) => {
  await createRound(page);
  await control(page, "Start speech").click();
  await control(page, "Close round").click();
  await expect(controls(page)).toContainText("Close the round?");
  await control(page, "Close round").click();
  await expect(page.getByRole("heading", { name: "New round" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "New round" })).toBeVisible();
});

test("after the last speech the round is finished, and Undo reopens it", async ({ page }) => {
  await createRound(page);
  for (let i = 0; i < 8; i++) {
    await control(page, "Start speech").click();
    await wait(page, 5_000);
    await endSpeech(page);
  }
  await expectBand(page, "finished");
  // The settings say why they can no longer change; the event log stays reachable from them.
  await control(page, "Settings").click();
  await expect(page.getByTestId("panel-settings")).toContainText("The round is finished");
  await page.getByTestId("panel-settings").getByRole("button", { name: "Event log", exact: true }).click();
  await expect(page.getByTestId("panel-log")).toBeVisible();
  await control(page, "Settings").click();
  await expect(page.getByTestId("panel-log")).toHaveCount(0);
  await control(page, "Undo").click();
  await expectBand(page, "noPois");
  await expect(page.getByTestId("speech")).toHaveText("Proposition reply");
});

test("a setting changed in the open settings panel just before it locks shows the round's value, and Save still works", async ({ page }) => {
  await createRound(page);
  const settings = page.getByTestId("panel-settings");

  // The time mode locks when the first speech starts.
  await control(page, "Settings").click();
  await settings.locator("input[type=radio][value=interactive]").check();
  await control(page, "Start speech").click();
  await expect(settings.locator("input[type=radio][value=individual]")).toBeChecked();
  await expect(settings.locator("input[type=radio][value=interactive]")).toBeDisabled();
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toHaveCount(0);
  await endSpeech(page);

  // A reply speaker locks when that reply starts.
  for (let i = 0; i < 5; i++) {
    await control(page, "Start speech").click();
    await wait(page, 5_000);
    await endSpeech(page);
  }
  await expect(page.getByTestId("speech")).toHaveText("Opposition reply");
  await control(page, "Settings").click();
  const replySpeaker = settings.getByRole("group", { name: "Opposition", exact: true }).getByLabel("Reply speaker");
  await replySpeaker.selectOption("2");
  await control(page, "Start speech").click();
  await expect(replySpeaker).toBeDisabled();
  await expect(replySpeaker).toHaveValue("1");
  await settings.getByRole("button", { name: "Save settings" }).click();
  await expect(settings).toHaveCount(0);
});

test("an unknown address opens the admin screen", async ({ page }) => {
  for (const path of ["/", "/admin/x", "/nowhere?y=1"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.locator("form")).toBeVisible();
  }
});

test("End speech and Close round sit apart from the frequent actions, at the inline end, and the settings gear last, in the corner", async ({ page }) => {
  await createRound(page);
  await control(page, "Start speech").click();
  const box = async (name: string) => {
    const found = await control(page, name).boundingBox();
    if (found === null) throw new Error(`no ${name} button`);
    return found;
  };
  const pause = await box("Pause");
  const undo = await box("Undo");
  const end = await box("End speech");
  const close = await box("Close round");
  const gear = await box("Settings");
  // In reading order: Pause, Undo, then a wide gap, End speech, Close round, then the gear in the corner, clear of Close round.
  expect(pause.x).toBeLessThan(undo.x);
  expect(end.x - (undo.x + undo.width)).toBeGreaterThanOrEqual(40);
  expect(close.x).toBeGreaterThan(end.x);
  expect(gear.x - (close.x + close.width)).toBeGreaterThanOrEqual(24);
  expect(gear.x + gear.width).toBeCloseTo(1280 - 16, 0);
  expect(Math.min(gear.width, gear.height)).toBeGreaterThanOrEqual(44);
  await expect(control(page, "Event log")).toHaveCount(0);
});

test("a panel's button opens and closes it and is filled while it is open; the event log opens from the settings, with a way back", async ({ page }) => {
  await createRound(page);
  const gear = control(page, "Settings");
  const settings = page.getByTestId("panel-settings");
  // The gear says what it is, as a tooltip and to a screen reader.
  await expect(gear).toHaveAttribute("title", "Settings");
  await expect(gear).toHaveAttribute("aria-pressed", "false");
  await expect(gear).toHaveCSS("background-color", "rgb(255, 255, 255)");

  await gear.click();
  await expect(settings).toBeVisible();
  await expect(gear).toHaveAttribute("aria-pressed", "true");
  await expect(gear).toHaveCSS("background-color", "rgb(44, 18, 0)");
  // No Close button: the gear closes the panel.
  await expect(page.getByTestId("panel-settings").getByRole("button", { name: "Close", exact: true })).toHaveCount(0);

  await settings.getByRole("button", { name: "Event log", exact: true }).click();
  const log = page.getByTestId("panel-log");
  await expect(log).toBeVisible();
  await expect(settings).toHaveCount(0);
  await expect(gear).toHaveAttribute("aria-pressed", "true");
  await log.getByRole("button", { name: "Back to settings", exact: true }).click();
  await expect(settings).toBeVisible();

  await gear.click();
  await expect(settings).toHaveCount(0);
  await expect(gear).toHaveAttribute("aria-pressed", "false");
});
