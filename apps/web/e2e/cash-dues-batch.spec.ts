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
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("combobox")).toHaveValue(seasonId);
  await modal.getByRole("checkbox", { name: first.displayName, exact: true }).check();
  await modal.getByRole("searchbox").fill(second.displayName);
  await modal.getByRole("checkbox", { name: second.displayName, exact: true }).check();
  await modal.getByRole("button", { name: "Review 2 payments · $40.00" }).click();
  expect(writes).toHaveLength(0);
  await modal.getByRole("button", { name: "Record 2 payments · $40.00" }).click();
  await expect(modal.getByText("Recorded 1 payment · $20.00")).toBeVisible();
  await modal.getByRole("button", { name: "Retry unresolved entries" }).click();
  await expect(modal.getByText("Recorded 2 payments · $40.00")).toBeVisible();
  expect(writes).toHaveLength(3);
  const retried = writes.filter((write) => write.profileId === second.id);
  expect(retried).toHaveLength(2);
  expect(retried[0]?.entryId).toBe(retried[1]?.entryId);
  await modal.getByRole("button", { name: "Correct entry" }).first().click();
  await modal.getByLabel("Reason for correction").fill("Selected the wrong singer");
  await modal.getByRole("button", { name: "Correct entry" }).click();
  await expect(modal.getByText("Recorded 1 payment · $20.00")).toBeVisible();
  await modal.getByRole("button", { name: "Done" }).click();
  const help = page.getByRole("button", { name: "Open help" });
  if (await help.isVisible()) {
    await help.click();
  } else {
    await page.getByRole("button", { name: "Account and preferences" }).click();
    await page.getByRole("menuitem", { name: "Help Center" }).click();
  }
  const drawer = page.locator(".sheet--help");
  await expect(drawer.getByText(/For cash dues, open/)).toBeVisible();
  await drawer.getByRole("link", { name: "Help Center", exact: true }).click();
  await page.getByRole("link", { name: /All guides/i }).click();
  await page.getByRole("searchbox").fill("record cash dues");
  await page.getByRole("link", { name: "Payments, Ticketing, Donations & Season Dues" }).click();
  await page.getByRole("link", { name: "Seasons & Dues", exact: true }).last().click();
  await expect(page.getByRole("button", { name: "Record cash dues" })).toBeEnabled();
});
