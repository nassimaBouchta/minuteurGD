// One speech on the admin's screen, with POIs tapped on the debaters' behalf
// (SPEC.md "POI rules" and "Speech lifecycle").
import { expect, test } from "@playwright/test";
import { DEFAULT_SAFE_MS } from "@debate-timer/core";
import { ALI, band, clock, control, createRound, expectBand, openLog, popup, requestButton, requests, wait } from "./helpers.ts";

test("runs a speech with POIs from Start to its automatic end at 0:00", async ({ page }) => {
  await createRound(page);
  await expectBand(page, "waiting");
  // The Waiting band names its phase only: the speaker and the time are in the middle of the screen.
  await expect(band(page)).toHaveText("Waiting");
  await expect(page.getByTestId("speaker")).toHaveText("Sara");
  await expect(clock(page)).toHaveText("5:00");

  await control(page, "Start speech").click(); // 10:00:10
  await expectBand(page, "protected");
  await expect(band(page)).toContainText("Protected");

  // A request at 0:59 is refused (protected time); at 1:00 it is allowed.
  await wait(page, 59_000);
  await expect(clock(page)).toHaveText("4:01");
  await expect(requestButton(page, ALI)).toBeDisabled();
  await expect(requests(page)).toContainText("Protected time");
  // The reason is readable from the room: full ink, nothing faded around it, semibold, at least 18 px.
  const reason = await requests(page).getByText("Protected time", { exact: true }).evaluate((el) => {
    let opacity = 1;
    for (let e: Element | null = el; e !== null; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    const style = getComputedStyle(el);
    return { color: style.color, opacity, weight: Number(style.fontWeight), size: Number.parseFloat(style.fontSize) };
  });
  expect(reason).toMatchObject({ color: "rgb(44, 18, 0)", opacity: 1, weight: 600 });
  expect(reason.size).toBeGreaterThanOrEqual(18);
  await wait(page, 1_000);
  await expectBand(page, "open");
  await expect(requestButton(page, ALI)).toBeEnabled();

  // Two opponents request; their popups are listed oldest first.
  await requestButton(page, ALI).click();
  await wait(page, 1_000);
  await requestButton(page, "Karim").click();
  await expect(page.getByTestId("popups").locator("li")).toHaveText([new RegExp(ALI), /Karim/]);

  // Later keeps Ali's popup and starts safe time, which blocks new requests.
  await popup(page, "opp-1").getByRole("button", { name: "Later" }).click();
  await expectBand(page, "safe");
  await expect(popup(page, "opp-1")).toHaveAttribute("data-status", "later");
  await expect(popup(page, "opp-1").getByRole("button", { name: "Later" })).toHaveCount(0);
  await expect(requestButton(page, "Lina")).toBeDisabled();
  await expect(requests(page)).toContainText("Safe time");

  // Accept during safe time: question time, and the speaker's clock stops.
  await popup(page, "opp-3").getByRole("button", { name: "Accept" }).click(); // 1:01 used, 10:01:11
  await expectBand(page, "question");
  await expect(band(page)).toContainText("Karim");
  await expect(page.getByTestId("question-left")).toHaveText("0:15");
  await expect(page.getByText("0:15", { exact: true }), "the question countdown is shown once, in the band").toHaveCount(1);
  await expect(popup(page, "opp-1").getByRole("button", { name: "Accept" })).toBeDisabled();
  await expect(clock(page)).toHaveText("3:59");
  await wait(page, 10_000);
  await expect(clock(page)).toHaveText("3:59");
  await expect(page.getByTestId("question-left")).toHaveText("0:05");

  // Question time ends: the clock resumes and safe time starts again.
  await wait(page, 5_000); // 10:01:26
  await expectBand(page, "safe");
  await expect(page.getByTestId("safe-left")).toHaveText("0:15");
  await wait(page, DEFAULT_SAFE_MS);
  await expectBand(page, "open");
  await expect(popup(page, "opp-1")).toBeVisible();

  // Closing protected time (0:30 left) clears every popup, later ones included.
  await wait(page, 209_000 - DEFAULT_SAFE_MS); // 10:04:55
  await expect(clock(page)).toHaveText("0:30");
  await expectBand(page, "protected");
  await expect(page.getByTestId("popups").locator("li")).toHaveCount(0);

  // At 0:00 the speech ends on its own: 5:00 of speaking time, 5:15 after Start.
  await wait(page, 29_999);
  await expect(clock(page)).toHaveText("0:01");
  await wait(page, 1);
  await expectBand(page, "waiting");
  await expect(page.getByTestId("speech")).toHaveText("1st Opposition");
  await expect(clock(page)).toHaveText("5:00");

  await openLog(page);
  const ended = page.getByTestId("event-log").locator("li", { hasText: "Speech ended" });
  await expect(ended).toContainText("10:05:25");
  await expect(ended).toContainText("Automatic");
});

test("the reply speech has no POIs", async ({ page }) => {
  await createRound(page);
  for (let i = 0; i < 6; i++) {
    await control(page, "Start speech").click();
    await wait(page, 5_000);
    await control(page, "End speech").click();
    await control(page, "End speech").click();
  }
  await expect(page.getByTestId("speech")).toHaveText("Opposition reply");
  await expect(clock(page)).toHaveText("2:00");
  await control(page, "Start speech").click();
  await expectBand(page, "noPois");
  await expect(band(page)).toContainText("No POIs");
  await expect(requests(page)).toHaveCount(0);
});
