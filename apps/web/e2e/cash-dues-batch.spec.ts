import { cashDuesBatchRequestSchema, type CashDuesRow } from "@choir/contracts";
import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { fulfillJson } from "./fixtures/session";

test("collects rehearsal cash from Attendance, retries only unresolved payments, and corrects one entry", async ({
  page,
}) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: false });
  const [first, second] = api.profiles.get();
  if (!first || !second) throw new Error("Missing roster fixtures");
  const pending = {
    ...first,
    id: crypto.randomUUID(),
    displayName: "Singer with a longer name and a pending checkout",
  };
  api.profiles.set([first, second, pending]);
  const seasonId = crypto.randomUUID(),
    requestId = crypto.randomUUID(),
    at = new Date().toISOString();
  await page.route("**/api/organization/seasons", (r) =>
    fulfillJson(r, {
      requestId,
      seasons: [
        {
          id: seasonId,
          isActive: true,
          name: "Test season",
          duesAmountCents: 2000,
          createdAt: at,
          updatedAt: at,
          startsAt: at,
          endsAt: at,
        },
      ],
    }),
  );
  await page.route("**/api/organization/dues", (r) => fulfillJson(r, { requestId, dues: [] }));
  const rows = new Map<string, CashDuesRow>();
  rows.set(pending.id, {
    id: crypto.randomUUID(),
    profileId: pending.id,
    amountCents: 2000,
    status: "pending",
    paymentMethod: "online",
    correctable: false,
  });
  const writes: { entryId: string; profileId: string }[] = [];
  let lostResponse = false;
  await page.route("**/api/organization/dues/cash-batch", async (route) => {
    const body = cashDuesBatchRequestSchema.parse(route.request().postDataJSON());
    if (body.action === "lookup") return fulfillJson(route, { rows: [...rows.values()] });
    if (body.action === "correct") {
      rows.delete(body.profileId);
      return fulfillJson(route, { rows: [] });
    }
    writes.push(body);
    const row: CashDuesRow = {
      id: body.entryId,
      profileId: body.profileId,
      amountCents: 2000,
      status: "paid",
      paymentMethod: "cash",
      correctable: true,
    };
    rows.set(body.profileId, row);
    if (body.profileId === second.id && !lostResponse) {
      lostResponse = true;
      await route.abort();
      return;
    }
    return fulfillJson(route, { rows: [row] });
  });
  await page.goto("/admin/attendance");
  await page.getByRole("button", { name: "Record cash dues" }).click();
  await expect(page).toHaveURL(/\/admin\/seasons\?tab=cash-dues$/);
  const panel = page.getByRole("tabpanel", { name: "Cash dues" });
  await expect(panel.getByRole("heading", { name: "Record cash dues" })).toBeVisible();
  await expect(panel.getByText("Not paid", { exact: true })).toHaveCount(2);
  await panel.getByRole("button", { name: "All members" }).click();
  await expect(panel.getByRole("checkbox", { name: pending.displayName })).toBeDisabled();
  await expect(panel.getByText("Checkout pending", { exact: true })).toBeVisible();
  const unpaidRow = panel.locator(".cash-dues-row").filter({ hasText: first.displayName });
  const coordinates = await unpaidRow.evaluate((row) => {
    const name = row.querySelector(".attendance-row__identity")?.getBoundingClientRect();
    const pill = row.querySelector(".cash-dues-status")?.getBoundingClientRect();
    const amount = row.querySelector(".cash-dues-amount")?.getBoundingClientRect();
    return {
      inOrder: Boolean(
        name && pill && amount && name.right <= pill.left && pill.right <= amount.left,
      ),
    };
  });
  expect(coordinates.inOrder).toBe(true);
  await expect(panel.locator(".cash-dues-amount")).toHaveCount(3);
  const rightEdges = await panel
    .locator(".cash-dues-amount")
    .evaluateAll((amounts) => amounts.map((amount) => amount.getBoundingClientRect().right));
  expect(new Set(rightEdges).size).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(panel.getByRole("combobox")).toHaveValue(seasonId);
  const firstChoice = panel.getByRole("checkbox", { name: first.displayName, exact: true });
  await firstChoice.focus();
  await firstChoice.press("Space");
  await expect(firstChoice).toBeChecked();
  const indicator = panel.locator("input:checked + .attendance-row__indicator");
  await expect(indicator).toHaveCSS("border-radius", "50%");
  await expect(indicator).toHaveText("✓");
  await page.getByRole("tab", { name: "Dues records" }).click();
  const leave = page.getByRole("dialog", { name: "Leave with unsaved changes?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByRole("checkbox", { name: first.displayName, exact: true })).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))),
    )
    .toBe(false);
  await page.getByRole("tab", { name: "Dues records" }).click();
  await leave.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("tab", { name: "Cash dues" }).click();
  await expect(
    panel.getByRole("checkbox", { name: first.displayName, exact: true }),
  ).not.toBeChecked();
  expect(writes).toHaveLength(0);
  await panel.getByRole("checkbox", { name: first.displayName, exact: true }).check();
  await page.getByRole("banner").locator('a[href="/admin"]').click();
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByRole("checkbox", { name: first.displayName, exact: true })).toBeChecked();
  await panel.getByRole("searchbox").fill(second.displayName);
  await panel.getByRole("checkbox", { name: second.displayName, exact: true }).check();
  const actions = panel.locator(".cash-dues-actions");
  await expect(actions).toHaveCSS("position", "sticky");
  await expect(actions).toHaveCSS("border-radius", "0px");
  await expect(actions).toHaveCSS("backdrop-filter", "none");
  await panel.getByRole("button", { name: "Review 2 payments · $40.00" }).click();
  expect(writes).toHaveLength(0);
  await panel.getByRole("button", { name: "Record 2 payments · $40.00" }).click();
  await expect(panel.getByText("Recorded 1 payment · $20.00")).toBeVisible();
  await panel.getByRole("button", { name: "Retry unresolved entries" }).click();
  await expect(panel.getByText("Recorded 2 payments · $40.00")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))),
    )
    .toBe(true);
  expect(writes).toHaveLength(3);
  const retried = writes.filter((write) => write.profileId === second.id);
  expect(retried).toHaveLength(2);
  expect(retried[0]?.entryId).toBe(retried[1]?.entryId);
  await panel.getByRole("button", { name: "Correct entry" }).first().click();
  const correction = page.getByRole("dialog", { name: "Correct cash entry" });
  await correction.getByLabel("Reason for correction").fill("Selected the wrong singer");
  await correction.getByRole("button", { name: "Correct entry" }).click();
  await expect(panel.getByText("Recorded 1 payment · $20.00")).toBeVisible();
  await panel.getByRole("button", { name: "Record another batch" }).click();
  const help = page.getByRole("button", { name: "Open help" });
  if (await help.isVisible()) {
    await help.click();
  } else {
    await page.getByRole("button", { name: "Account and preferences" }).click();
    await page.getByRole("menuitem", { name: "Help for this page" }).click();
  }
  const drawer = page.locator(".sheet--help");
  await expect(drawer.getByText(/For cash dues, open/)).toBeVisible();
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("record cash dues");
  await page.getByRole("link", { name: "Seasons, Online Dues & Recording Cash Payments" }).click();
  await page
    .locator("#cash-dues-batch")
    .getByRole("link", { name: "Cash dues", exact: true })
    .click();
  await expect(panel.getByRole("heading", { name: "Record cash dues" })).toBeVisible();
});
