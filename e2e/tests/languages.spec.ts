// French, English and Arabic from the start (SPEC.md "Languages"): a full
// right-to-left layout for Arabic, Western digits everywhere, bundled fonts.
import { expect, test } from "@playwright/test";
import { ALI, band, clock, controls, createRound, expectBand, requests, wait } from "./helpers.ts";

test("an Arabic round is right-to-left, with Western digits and bundled fonts", async ({ page }) => {
  const hosts = new Set<string>();
  page.on("request", (request) => hosts.add(new URL(request.url()).host));

  await createRound(page, { language: "ar" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page).toHaveTitle("مؤقت المناظرة");
  await expect(band(page)).toContainText("في الانتظار");
  await expect(page.getByTestId("speech")).toHaveText("المتحدث الأول للحكومة");

  await controls(page).getByRole("button", { name: "بدء الخطاب" }).click();
  await wait(page, 60_000);
  await expectBand(page, "open");
  await expect(requests(page)).toContainText("طلب مداخلة");
  await requests(page).getByRole("button", { name: ALI }).click();
  await expect(clock(page)).toHaveText("4:00");

  // Mirrored: the popups sit at the inline end, to the left of the clock.
  const popups = await page.getByTestId("popups").boundingBox();
  const clockBox = await clock(page).boundingBox();
  expect(popups !== null && clockBox !== null && popups.x + popups.width <= clockBox.x).toBe(true);

  // The control bar mirrors too: End speech and Close round at the inline end, on the left, apart from the rest,
  // and the settings gear last, in the bottom left corner.
  const undo = await controls(page).getByRole("button", { name: "تراجع", exact: true }).boundingBox();
  const ending = await page.getByTestId("ending").boundingBox();
  const gear = await controls(page).getByRole("button", { name: "الإعدادات", exact: true }).boundingBox();
  expect(undo !== null && ending !== null && ending.x + ending.width + 40 <= undo.x).toBe(true);
  expect(gear !== null && ending !== null && gear.x + gear.width + 24 <= ending.x).toBe(true);

  // Western digits only, nowhere Arabic-Indic ones.
  const text = await page.locator("body").innerText();
  expect(text).toContain("4:00");
  expect(text).not.toMatch(/[\u0660-\u0669\u06f0-\u06f9]/);

  // The bundled fonts are in use, and the clock's digits all have the same width.
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replaceAll('"', ""));
  });
  expect(fonts).toEqual(expect.arrayContaining(["Inter Variable", "Noto Sans Arabic Variable"]));
  const widths = await clock(page).evaluate((el) => {
    const measure = (text: string) => {
      const probe = el.cloneNode() as HTMLElement;
      probe.textContent = text;
      probe.style.position = "absolute";
      el.parentElement?.append(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      return width;
    };
    return [measure("1:11"), measure("0:00"), measure("8:48")];
  });
  expect(new Set(widths).size).toBe(1);

  // Nothing came from another site.
  expect([...hosts]).toEqual(["localhost:4173"]);
});

test("a French round uses French throughout", async ({ page }) => {
  await createRound(page, { language: "fr" });
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page).toHaveTitle("Chronomètre de débat WSD");
  await expect(band(page)).toContainText("En attente");
  await expect(page.getByTestId("speech")).toHaveText("1er orateur de la Proposition");
  await controls(page).getByRole("button", { name: "Commencer le discours" }).click();
  await expect(band(page)).toContainText("Temps protégé");
});
