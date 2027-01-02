import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";

for (const theme of ["light", "dark"] as const) {
  test(`keeps Add venue beside its heading and opens the venue dialog in ${theme}`, async ({
    page,
  }, testInfo) => {
    await installOrganizationApi(page, { role: "administrator", strict: true });
    await page.addInitScript((value) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, value);
    }, theme);
    await page.goto("/admin/venues");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.getByRole("heading", { name: "Venues", exact: true })).toHaveCount(1);
    const heading = page.locator(".page-heading--actions");
    const add = heading.getByRole("button", { name: "Add venue", exact: true });
    await expect(add).toBeVisible();
    const text = await heading.locator(":scope > div:not(.page-heading__actions)").boundingBox();
    const action = await add.boundingBox();
    if (!text || !action) throw new Error("Venue heading is missing");
    expect(action.x).toBeGreaterThanOrEqual(text.x + text.width);
    expect(action.y + action.height / 2).toBeGreaterThanOrEqual(text.y);
    expect(action.y + action.height / 2).toBeLessThanOrEqual(text.y + text.height);
    await heading.screenshot({ path: testInfo.outputPath("venue-heading.png") });
    await add.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Add venue", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}

test("renders compact mobile venue cards with filter and overflow actions", async ({ page }) => {
  await installOrganizationApi(page, { role: "administrator", strict: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/venues");

  const header = page.locator(".signed-in-header");
  const headerBox = await header.boundingBox();
  expect(headerBox).not.toBeNull();
  if (headerBox) {
    expect(headerBox.height).toBeLessThanOrEqual(64);
  }

  const cards = page.locator(".data-table-card--custom");
  await expect(cards.first()).toBeVisible();
  await expect(page.locator(".data-table-card__field")).toHaveCount(0);

  const filterInput = page.getByPlaceholder("Filter venues");
  await expect(filterInput).toBeVisible();
  const initialCount = await cards.count();
  expect(initialCount).toBeGreaterThan(0);

  const firstName = await cards.first().locator(".venue-mobile-card__name").innerText();
  await cards
    .first()
    .getByRole("button", { name: `Actions for ${firstName}` })
    .click();
  await expect(page.getByRole("menuitem", { name: "Edit venue" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete venue" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Edit venue" }).click();
  await expect(page.getByRole("dialog", { name: "Edit venue" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await filterInput.fill("no-such-venue-xyz");
  await expect(page.getByText("No venues match your filter.")).toBeVisible();
});
