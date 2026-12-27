import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { futureDateString } from "@choir/testkit";
import { publicDonationProjection } from "./support/donationFixtures";
import { mockHealth } from "./support/testWorld";
import { installOrganizationApi } from "./fixtures/apiMocks";

const requestId = "88888888-8888-4888-8888-888888888888";
const winterId = "11111111-1111-4111-8111-111111111111";
const springId = "22222222-2222-4222-8222-222222222222";
const listingId = "33333333-3333-4333-8333-333333333333";
const gift1Id = "44444444-4444-4444-8444-444444444444";
const gift2Id = "55555555-5555-4555-8555-555555555555";

test.describe("Year-round donor recognition", () => {
  test("hides program ads after winter closes, shows next-program opt-in unchecked by default, and captures opt-in at checkout", async ({
    page,
  }) => {
    await mockHealth(page);
    await page.route("**/api/public/projection*", (route) =>
      route.fulfill({ json: publicDonationProjection }),
    );
    await page.route("**/api/public/donation-settings*", (route) =>
      route.fulfill({
        json: {
          requestId,
          buttonText: "Make a donation",
          description: "Support the chorus anytime.",
          levels: [
            {
              id: "level-friend",
              label: "Friend",
              amountCents: 2500,
              benefit: "Mention in program",
              eligibleForProgramRecognition: true,
              includesProgramAd: false,
            },
            {
              id: "level-ad",
              label: "Program Ad Sponsor",
              amountCents: 25000,
              benefit: "Half-page program ad",
              eligibleForProgramRecognition: true,
              includesProgramAd: true,
            },
          ],
          publication: {
            id: winterId,
            name: "Winter Program",
            recognitionDate: futureDateString({ days: 5 }),
            artworkDate: futureDateString({ days: 5 }),
            timezone: "America/New_York",
            revision: 2,
            closedAt: "2026-11-25T18:00:00.000Z",
          },
        },
      }),
    );
    await page.route("**/api/public/transaction-fee-settings*", (route) =>
      route.fulfill({
        json: { requestId, fixedCents: 30, percentage: 2.9, passFeeToDonor: false },
      }),
    );

    let checkoutPayload: unknown = null;
    await page.route("**/api/public/donations/checkout", (route) => {
      checkoutPayload = route.request().postDataJSON();
      return route.fulfill({
        status: 503,
        json: { code: "preview_unavailable", message: "Captured for test.", requestId },
      });
    });

    await page.goto("/donate");
    await expect(page.getByRole("heading", { name: "Make a donation" })).toBeVisible();

    // Friend stays open year-round; Program Ad Sponsor is hidden while closed.
    await expect(page.getByRole("button", { name: /Friend/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Program Ad Sponsor/ })).toHaveCount(0);

    // Recognition opt-in is unchecked by default and promises next available program.
    const optIn = page.getByRole("checkbox", {
      name: /List my name in the next available program/i,
    });
    await expect(optIn).toBeVisible();
    await expect(optIn).not.toBeChecked();
    await expect(page.getByText(/The Winter Program cutoff has passed/i)).toBeVisible();

    await page.getByLabel("Name", { exact: true }).fill("Jamie Rivera");
    await page.getByLabel("Email", { exact: true }).fill("jamie@example.test");
    await page.getByLabel("Confirm email").fill("jamie@example.test");
    await optIn.check();
    await expect(page.getByText("Listed as: Jamie Rivera")).toBeVisible();

    await page.getByRole("button", { name: "Donate $25.00" }).click();
    await expect
      .poll(() => checkoutPayload)
      .toMatchObject({
        amountCents: 2500,
        anonymous: false,
        buyerName: "Jamie Rivera",
        recognitionOptIn: true,
      });
  });

  test("staff reviews waiting donors, exports without marking included, and finalizes inclusion in Spring", async ({
    page,
  }) => {
    const springPub = {
      id: springId,
      name: "Spring Program",
      recognitionDate: futureDateString({ days: 30 }),
      artworkDate: futureDateString({ days: 20 }),
      timezone: "America/New_York",
      revision: 1,
      closedAt: null,
    };

    let included = false;

    await installOrganizationApi(page, { strict: true });

    await page.route("**/api/organization/donation-recognition**", async (route) => {
      if (route.request().method() === "POST" && route.request().url().endsWith("/include")) {
        included = true;
        await route.fulfill({ json: { success: true, includedCount: 1 } });
        return;
      }
      const url = new URL(route.request().url());
      const status = url.searchParams.get("status");
      const listing = {
        id: listingId,
        displayName: "Jamie Rivera",
        givingLevelName: "Supporter",
        giftCount: 2,
        totalAmountCents: 5000,
        status: included ? "included" : "in_review",
        publicationId: springId,
        publicationName: "Spring Program",
        revision: included ? 3 : 2,
        createdAt: "2026-12-01T12:00:00.000Z",
        updatedAt: "2026-12-01T12:00:00.000Z",
        includedAt: included ? "2026-12-02T12:00:00.000Z" : null,
        gifts: [
          {
            donationId: gift1Id,
            amountCents: 2500,
            buyerName: "Jamie Rivera",
            buyerEmail: "jamie@example.test",
            createdAt: "2026-12-01T12:00:00.000Z",
            paymentMethod: "stripe",
            selectedLevelName: "Friend",
            tributeType: "none",
            tributeName: "",
          },
          {
            donationId: gift2Id,
            amountCents: 2500,
            buyerName: "Jamie Rivera",
            buyerEmail: "jamie@example.test",
            createdAt: "2026-12-02T12:00:00.000Z",
            paymentMethod: "stripe",
            selectedLevelName: "Friend",
            tributeType: "none",
            tributeName: "",
          },
        ],
      };

      const matching =
        (status === "in_review" && !included) || (status === "included" && included)
          ? [listing]
          : [];
      await route.fulfill({
        json: {
          awaitingCount: 0,
          currentPublication: springPub,
          includedCount: included ? 1 : 0,
          inReviewCount: included ? 0 : 1,
          listings: matching,
          publications: [springPub],
        },
      });
    });

    await page.goto("/admin/donations");
    await page.getByRole("tab", { name: "Program recognition" }).click();
    await page.getByRole("tab", { name: /In review \(1\)/ }).click();

    await expect(page.getByText("Jamie Rivera").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Supporter").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("2 paid gifts").filter({ visible: true }).first()).toBeVisible();

    // Export names does not mark anyone included and shows a reminder dialog.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export names" }).click(),
    ]);
    expect(download.suggestedFilename()).toContain("program_recognition_spring-program_");
    expect((await readFile(await download.path(), "utf8")).trimEnd()).toMatch(
      /"Export created at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:AM|PM) E[DS]T \(America\/New_York\)"$/,
    );
    const exportDialog = page.getByRole("dialog", { name: "Recognition names exported" });
    await expect(exportDialog).toBeVisible();
    await exportDialog.getByRole("button", { name: "Got it" }).click();
    await expect(page.getByRole("tab", { name: /In review \(1\)/ })).toBeVisible();

    // Mark as included moves Jamie Rivera into Included (1).
    await page.getByRole("button", { name: "Mark as included" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Mark as included" }).click();

    await expect(page.getByRole("tab", { name: /Included \(1\)/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /In review \(0\)/ })).toBeVisible();
  });
});
