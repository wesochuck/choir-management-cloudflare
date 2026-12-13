import { readFile } from "node:fs/promises";
import { donationPublicationMutationSchema } from "@choir/contracts";
import { expect, test } from "@playwright/test";
import { futureDateString } from "@choir/testkit";
import { publicDonationProjection } from "./support/donationFixtures";
import { mockHealth } from "./support/testWorld";

const requestId = "88888888-8888-4888-8888-888888888888";
const profileId = "11111111-1111-4111-8111-111111111111";
const stripeDonationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const manualDonationId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const createdDonationId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const currentSession = {
  activeOrganizationId: "organization-alpha",
  createdAt: "2026-07-20T20:00:00.000Z",
  expiresAt: "2026-07-27T20:00:00.000Z",
  id: "session-current",
  ipAddress: "192.0.2.10",
  token: "browser-session-token-not-displayed",
  updatedAt: "2026-07-20T20:00:00.000Z",
  userAgent: "Chromium browser",
  userId: "user-browser-admin",
} as const;

const currentUser = {
  createdAt: "2026-07-20T19:00:00.000Z",
  email: "browser.admin@example.test",
  emailVerified: true,
  id: "user-browser-admin",
  image: null,
  name: "Browser Administrator",
  twoFactorEnabled: false,
  updatedAt: "2026-07-20T19:00:00.000Z",
} as const;

function donation(overrides: {
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly id: string;
  readonly paymentMethod: string;
  readonly paymentReference: string;
  readonly thankYouSentAt: string | null;
}) {
  return {
    amountCents: 2500,
    anonymous: false,
    buyerEmail: overrides.buyerEmail,
    buyerName: overrides.buyerName,
    createdAt: "2026-07-21T20:00:00.000Z",
    expiredAt: null,
    feeCents: 50,
    id: overrides.id,
    marketingConsent: false,
    patronId: null,
    paymentMethod: overrides.paymentMethod,
    paymentReference: overrides.paymentReference,
    refundRequested: false,
    status: "paid",
    thankYouSentAt: overrides.thankYouSentAt,
    tributeName: "",
    tributeNotifyEmail: "",
    tributeType: "none",
    updatedAt: "2026-07-21T20:00:00.000Z",
  };
}

const listedDonations = [
  donation({
    buyerEmail: "",
    buyerName: "Marcus Meadows",
    id: manualDonationId,
    paymentMethod: "check",
    paymentReference: "Check #1042",
    thankYouSentAt: "2026-07-23T15:00:00.000Z",
  }),
  donation({
    buyerEmail: "dana.donor@example.test",
    buyerName: "Dana Donor",
    id: stripeDonationId,
    paymentMethod: "stripe",
    paymentReference: "",
    thankYouSentAt: null,
  }),
];

const refundedRegisterDonation = {
  ...donation({
    buyerEmail: "refunded.donor@example.test",
    buyerName: "Refunded Donor",
    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
    paymentMethod: "check",
    paymentReference: "Check #1043",
    thankYouSentAt: null,
  }),
  status: "refunded",
};
const refundRequestedRegisterDonation = {
  ...donation({
    buyerEmail: "requested.donor@example.test",
    buyerName: "Refund Requested Donor",
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef",
    paymentMethod: "stripe",
    paymentReference: "",
    thankYouSentAt: null,
  }),
  refundRequested: true,
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/health", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        baseHostname: "localhost",
        environment: "local",
        requestId,
        service: "choir-management-cloudflare",
        status: "ok",
        version: "browser-test",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/auth/get-session", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ session: currentSession, user: currentUser }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/public/projection", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/api/account/organizations", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        organizations: [
          {
            canonicalHostname: "alpha.example.test",
            canonicalStatus: "active",
            lifecycleState: "active",
            name: "Organization Alpha",
            organizationId: "organization-alpha",
            profileId,
            role: "administrator",
            slug: "alpha",
          },
        ],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/platform/mfa/status", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        activePlatformAdministrator: false,
        enrollmentComplete: false,
        requestId,
        twoFactorEnabled: false,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/auth-status", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        mfaRequired: false,
        mfaVerifiedUntil: null,
        organizationId: "organization-alpha",
        requestId,
        role: "administrator",
        twoFactorEnabled: false,
        twoFactorVerified: false,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/module-state", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        modules: [
          { enabled: true, id: "events" },
          { enabled: true, id: "people" },
          { enabled: true, id: "programs" },
        ],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/setup/status", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        allModulesConfigured: true,
        completedSteps: [],
        currentStep: null,
        launched: true,
        organizationId: "organization-alpha",
        organizationName: "Organization Alpha",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/calendar-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ requestId, timezone: "America/New_York" }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/donation-settings", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        buttonText: "Give now",
        description: "Support our choir.",
        levels: [],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/patrons", async (route) => {
    await route.fulfill({
      body: JSON.stringify({ patrons: [], requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/donations", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      body: JSON.stringify({ donations: listedDonations, requestId }),
      contentType: "application/json",
      status: 200,
    });
  });
});

test("opens patron summaries in its own tab and preserves the existing dashboard link", async ({
  page,
}) => {
  await page.goto("/admin/donations");
  await expect(page.getByRole("tab", { name: "Donation History", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator("details.donation-patrons")).toHaveCount(0);
  await page.getByRole("tab", { name: "Patron summaries", exact: true }).click();
  const patrons = page.getByRole("tabpanel", { name: "Patron summaries", exact: true });
  await expect(patrons).toBeVisible();
  await expect(patrons.getByText("No patrons recorded yet.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Donations register", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Donation History", exact: true }).click();
  await expect(page.getByRole("group", { name: "Donations register", exact: true })).toBeVisible();
  await page.goto("/admin/donations?view=patrons");
  await expect(page.getByRole("tab", { name: "Patron summaries", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(patrons).toBeVisible();
});

test("records a manual donation from the history tab", async ({ page }) => {
  let manualPayload: unknown = null;
  await page.route("**/api/organization/donations/manual", async (route) => {
    manualPayload = route.request().postDataJSON();
    await route.fulfill({
      body: JSON.stringify({
        donation: donation({
          buyerEmail: "",
          buyerName: "Nora Noble",
          id: createdDonationId,
          paymentMethod: "cash",
          paymentReference: "Hat proceeds",
          thankYouSentAt: null,
        }),
        requestId,
      }),
      contentType: "application/json",
      status: 201,
    });
  });

  await page.goto("/admin/donations");
  const historyPanel = page.getByRole("tabpanel", { name: /history/i });
  const visibleRegister = historyPanel.locator(".data-table:visible, .data-table-cards:visible");
  await expect(visibleRegister.getByText("Dana Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Check #1042")).toBeVisible();

  await page.getByRole("button", { name: "Record donation" }).click();
  const dialog = page.getByRole("dialog", { name: "Record donation" });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Amount (USD)").fill("75");
  await dialog.getByLabel("Donor name", { exact: true }).fill("Nora Noble");
  await dialog.getByLabel(/Payment method/).selectOption({ label: "Cash" });
  await dialog.getByLabel(/Check # \/ Reference note/).fill("Hat proceeds");

  const manualRequestPromise = page.waitForRequest(
    (request) =>
      request.method() === "POST" && request.url().includes("/api/organization/donations/manual"),
  );
  await dialog.getByRole("button", { name: "Record donation" }).click();
  await manualRequestPromise;

  expect(manualPayload).toMatchObject({
    amountCents: 7500,
    anonymous: false,
    buyerEmail: "",
    buyerName: "Nora Noble",
    paymentMethod: "cash",
    paymentReference: "Hat proceeds",
    thankYouSent: false,
    tributeType: "none",
  });
  expect(
    typeof manualPayload === "object" &&
      manualPayload !== null &&
      "receivedAt" in manualPayload &&
      typeof manualPayload.receivedAt === "string",
  ).toBe(true);

  await expect(page.getByRole("status")).toHaveText("Manual donation recorded.");
  await expect(dialog).toBeHidden();
  await expect(visibleRegister.getByText("Nora Noble")).toBeVisible();
});

test("filters donations by thank-you status and payment source", async ({ page }) => {
  await page.goto("/admin/donations");
  const historyPanel = page.getByRole("tabpanel", { name: /history/i });
  const visibleRegister = historyPanel.locator(".data-table:visible, .data-table-cards:visible");
  await expect(visibleRegister.getByText("Dana Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Marcus Meadows")).toBeVisible();

  await historyPanel.getByLabel("Thank-you status").selectOption({ label: "Thank you pending" });
  await expect(visibleRegister.getByText("Dana Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Marcus Meadows")).toBeHidden();

  await historyPanel.getByLabel("Thank-you status").selectOption({ label: "Thank you sent (any)" });
  await expect(visibleRegister.getByText("Dana Donor")).toBeHidden();
  await expect(visibleRegister.getByText("Marcus Meadows")).toBeVisible();

  await historyPanel.getByLabel("Thank-you status").selectOption({ label: "All" });
  await historyPanel.getByLabel("Payment source").selectOption({ label: "Online (Stripe)" });
  await expect(visibleRegister.getByText("Dana Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Marcus Meadows")).toBeHidden();

  await historyPanel.getByLabel("Payment source").selectOption({ label: "Manual / Offline" });
  await expect(visibleRegister.getByText("Dana Donor")).toBeHidden();
  await expect(visibleRegister.getByText("Marcus Meadows")).toBeVisible();
});

test("loads the shared Markdown toolbar and document picker when Donations opens directly", async ({
  page,
}) => {
  const downloadPath = "/documents/mail-in-donation.pdf";
  await page.route("**/api/organization/website/documents", (route) =>
    route.fulfill({
      json: {
        documents: [
          {
            id: "22222222-2222-4222-8222-222222222222",
            fileId: "33333333-3333-4333-8333-333333333333",
            title: "Mail-in donation form",
            downloadPath,
            fileName: "mail-in-donation.pdf",
            slug: "mail-in-donation",
            sizeBytes: 2048,
            contentType: "application/pdf",
            sortOrder: 0,
            createdAt: "2026-07-21T20:00:00Z",
            updatedAt: "2026-07-21T20:00:00Z",
          },
        ],
        requestId,
      },
    }),
  );
  await page.goto("/admin/donations");
  await page.getByRole("tab", { name: "Page settings", exact: true }).click();
  const settings = page.getByRole("tabpanel", { name: "Page settings" });
  const toolbar = settings.getByRole("toolbar", { name: "Text formatting" });
  await expect(toolbar).toHaveCSS("display", "flex");
  await expect(toolbar).toHaveCSS("flex-wrap", "wrap");
  const heading = toolbar.getByRole("button", { name: "Heading 2" });
  await expect(heading).toHaveCSS("border-top-width", "1px");
  await expect(toolbar.getByRole("button", { name: "Italic text" })).toHaveCSS(
    "font-style",
    "italic",
  );

  const description = settings.getByRole("textbox", { name: "Portal description" });
  await description.fill("Support our music");
  await heading.focus();
  await heading.press("Enter");
  await expect(description).toHaveValue("## Support our music");
  await description.fill("## Support our music\n");
  await description.evaluate((input: HTMLTextAreaElement) => {
    input.setSelectionRange(input.value.length, input.value.length);
  });

  await toolbar.getByRole("button", { name: "Insert document" }).click();
  const picker = page.getByRole("dialog", { name: "Insert document" });
  const documentButton = picker.getByRole("button", { name: /Mail-in donation form/ });
  await expect(picker.getByRole("list")).toHaveCSS("display", "grid");
  await documentButton.click();
  await expect(description).toHaveValue(
    `## Support our music\n[Mail-in donation form](${downloadPath}){target="_self"}`,
  );
});

test("keeps the populated donations register inside the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 951, height: 862 });
  await page.goto("/admin/donations");
  const register = page.getByRole("group", { name: "Donations register" });
  await expect(register.getByRole("table").getByText("Dana Donor")).toBeVisible();

  for (const width of [390, 951, 1180]) {
    await page.setViewportSize({ width, height: 862 });
    const layout = await register.evaluate((panel) => {
      const panelBounds = panel.getBoundingClientRect();
      const elements = panel.querySelectorAll(
        ".ticket-dashboard__section-heading :is(button, a, .field-help), .donation-dashboard__filters :is(input, select), .table-scroll",
      );
      return {
        viewport: document.documentElement.clientWidth,
        pageWidth: document.documentElement.scrollWidth,
        controlOverflow: [...elements].some((element) => {
          const bounds = element.getBoundingClientRect();
          return bounds.left < panelBounds.left || bounds.right > panelBounds.right;
        }),
      };
    });
    expect(layout.pageWidth, `Page width at ${String(width)}px`).toBeLessThanOrEqual(
      layout.viewport,
    );
    expect(layout.controlOverflow, `Register controls at ${String(width)}px`).toBe(false);
  }

  await page.setViewportSize({ width: 951, height: 862 });
  await expect
    .poll(() =>
      register.locator(".table-scroll").evaluate((table) => {
        table.scrollLeft = table.scrollWidth;
        return table.scrollLeft;
      }),
    )
    .toBeGreaterThan(0);
});

test("hides refunded and expired donations by default and keeps the full CSV", async ({ page }) => {
  const expiredDonation = {
    ...donation({
      buyerEmail: "expired@example.test",
      buyerName: "Expired Checkout Donor",
      id: "ffffffff-ffff-4fff-8fff-fffffffffffe",
      paymentMethod: "stripe",
      paymentReference: "Ticket checkout",
      thankYouSentAt: null,
    }),
    status: "expired",
    expiredAt: "2026-07-21T20:30:00.000Z",
  };
  const pendingDonation = {
    ...expiredDonation,
    buyerEmail: "pending@example.test",
    buyerName: "Pending Checkout Donor",
    id: "ffffffff-ffff-4fff-8fff-fffffffffffd",
    status: "pending",
    expiredAt: null,
  };
  await page.route("**/api/organization/donations", async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      body: JSON.stringify({
        donations: [
          ...listedDonations,
          refundedRegisterDonation,
          refundRequestedRegisterDonation,
          expiredDonation,
          pendingDonation,
        ],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.goto("/admin/donations");
  const historyPanel = page.getByRole("tabpanel", { name: /history/i });
  const visibleRegister = historyPanel.locator(".data-table:visible, .data-table-cards:visible");
  const refundedToggle = historyPanel.getByRole("checkbox", { name: "Show refunded" });
  const expiredToggle = historyPanel.getByRole("checkbox", { name: "Show expired" });
  await expect(refundedToggle).not.toBeChecked();
  await expect(expiredToggle).not.toBeChecked();
  await expect(visibleRegister.getByText("Refunded Donor")).toHaveCount(0);
  await expect(visibleRegister.getByText("Expired Checkout Donor")).toHaveCount(0);
  await expect(visibleRegister.getByText("Pending Checkout Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Refund Requested Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Refund requested", { exact: true })).toBeVisible();

  const summaryCount = historyPanel.locator(".donation-dashboard__metrics .summary-card").first();
  await expect(summaryCount.locator("strong")).toHaveText("3");
  const exportLink = historyPanel.getByRole("link", { name: "Export CSV" });
  async function downloadRegister() {
    const pending = page.waitForEvent("download");
    await exportLink.click();
    const csv = await readFile(await (await pending).path(), "utf8");
    expect(csv.trimEnd()).toMatch(
      /"Export created at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:AM|PM) E[DS]T \(America\/New_York\)"$/,
    );
    return csv.trimEnd().split("\r\n").slice(0, -1).join("\r\n");
  }
  const exportPayload = await downloadRegister();
  expect(exportPayload).toContain("Refunded Donor");
  expect(exportPayload).toContain("Expired Checkout Donor");

  await refundedToggle.check();
  await expect(visibleRegister.getByText("Refunded Donor")).toBeVisible();
  await expect(visibleRegister.getByText("Expired Checkout Donor")).toHaveCount(0);
  await refundedToggle.uncheck();

  const search = historyPanel.getByRole("searchbox", { name: "Search" });
  await search.fill("Expired Checkout");
  await expect(
    historyPanel.getByText("All matching checkouts expired. Select Show expired to see them."),
  ).toBeVisible();
  await expiredToggle.focus();
  await expiredToggle.press("Space");
  await expect(expiredToggle).toBeChecked();
  await expect(visibleRegister.getByText("Expired Checkout Donor")).toBeVisible();
  await search.clear();
  await expect(visibleRegister.getByText("Refunded Donor")).toHaveCount(0);
  await expect(summaryCount.locator("strong")).toHaveText("3");
  expect(await downloadRegister()).toBe(exportPayload);

  await page.setViewportSize({ height: 844, width: 390 });
  const layout = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
});

test("toggles thank-you letter status", async ({ page }) => {
  let thankYouPayload: unknown = null;
  await page.route("**/api/organization/donations/thank-you", async (route) => {
    thankYouPayload = route.request().postDataJSON();
    await route.fulfill({
      body: JSON.stringify({
        donation: donation({
          buyerEmail: "dana.donor@example.test",
          buyerName: "Dana Donor",
          id: stripeDonationId,
          paymentMethod: "stripe",
          paymentReference: "",
          thankYouSentAt: "2026-08-22T12:00:00.000Z",
        }),
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.goto("/admin/donations");
  const visibleRegister = page.locator(".data-table:visible, .data-table-cards:visible");
  const danaRow = visibleRegister.locator("tr, .data-table-card").filter({ hasText: "Dana Donor" });
  await expect(danaRow.getByText("Pending", { exact: true })).toBeVisible();

  const thankYouRequestPromise = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      request.url().includes("/api/organization/donations/thank-you"),
  );
  await danaRow.getByRole("button", { name: "Mark sent" }).click();
  await thankYouRequestPromise;

  expect(thankYouPayload).toEqual({ donationId: stripeDonationId, thankYouSent: true });
  await expect(page.getByRole("status")).toHaveText("Thank-you marked as sent.");
  await expect(danaRow.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(danaRow.getByText(/^Sent/)).toBeVisible();
});

test("sends a donation thank-you email from Donation History", async ({ page }) => {
  await page.route("**/api/organization/donations/thank-you/preview", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        contentMarkdown: "Hi Dana Donor,\n\nThank you for your generous gift.",
        recipientEmail: "dana.donor@example.test",
        recipientName: "Dana Donor",
        requestId,
        subject: "Thank you for supporting Organization Alpha",
        taxAcknowledgmentConfigured: false,
        templateId: "5f0ca4a5-7e4c-4e1a-9a1c-000000000021",
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/donations/thank-you/email", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        donation: {
          ...donation({
            buyerEmail: "dana.donor@example.test",
            buyerName: "Dana Donor",
            id: stripeDonationId,
            paymentMethod: "stripe",
            paymentReference: "",
            thankYouSentAt: "2026-08-22T12:00:00.000Z",
          }),
          thankYouEmailStatus: "queued",
          thankYouMethod: "email",
        },
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.goto("/admin/donations");
  const visibleRegister = page.locator(".data-table:visible, .data-table-cards:visible");
  const danaRow = visibleRegister.locator("tr, .data-table-card").filter({ hasText: "Dana Donor" });

  await danaRow.getByRole("button", { name: "Send email" }).click();
  const dialog = page.getByRole("dialog", { name: "Send donation thank-you email" });
  await expect(dialog.getByText(/Thank you for your generous gift/)).toBeVisible();

  await dialog.getByLabel("Personal note (optional)").fill("Thank you for coming to our concert!");
  await dialog.getByRole("button", { name: "Send thank-you email" }).click();

  await expect(page.getByRole("status")).toHaveText("Thank-you email queued for Dana Donor.");
  await expect(danaRow.getByText("Email queued")).toBeVisible();
});

test("suggests known patrons, buyers, and members while typing", async ({ page }) => {
  await page.route("**/api/organization/patrons", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        patrons: [
          {
            donationCount: 2,
            email: "marcus@example.test",
            firstDonatedAt: "2026-01-05T12:00:00.000Z",
            id: "abababab-abab-4aba-8aba-abababababab",
            lastDonatedAt: "2026-07-01T12:00:00.000Z",
            name: "Marcus Meadows",
            totalDonatedCents: 7500,
          },
        ],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/organization/tickets/orders", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        orders: [
          {
            amountPaidCents: 3000,
            bundleId: null,
            bundleTitle: "",
            buyerEmail: "marcus@example.test",
            buyerName: "Marcus Meadows",
            checkoutMode: "fake",
            createdAt: "2026-07-22T20:00:00.000Z",
            currency: "usd",
            discountAmountCents: 0,
            discountCode: null,
            discountType: null,
            discountValue: null,
            discountedSubtotalCents: 3000,
            eventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            eventStartsAt: "2026-05-01T23:00:00.000Z",
            eventTitle: "Spring Concert",
            feeCents: 75,
            id: "bcbcbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
            includedEvents: [],
            marketingOptIn: false,
            originalSubtotalCents: 3000,
            originalUnitPriceCents: 1500,
            providerPaymentId: "payment-test",
            providerSessionId: "session-test",
            quantity: 2,
            refundRequested: false,
            status: "paid",
            timezone: "America/New_York",
            unitPriceCents: 1500,
            updatedAt: "2026-07-22T20:00:00.000Z",
          },
          {
            amountPaidCents: 1500,
            bundleId: null,
            bundleTitle: "",
            buyerEmail: "nora@example.test",
            buyerName: "Nora Noble",
            checkoutMode: "fake",
            createdAt: "2026-07-23T20:00:00.000Z",
            currency: "usd",
            discountAmountCents: 0,
            discountCode: null,
            discountType: null,
            discountValue: null,
            discountedSubtotalCents: 1500,
            eventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            eventStartsAt: "2026-05-01T23:00:00.000Z",
            eventTitle: "Spring Concert",
            feeCents: 40,
            id: "bcbcbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
            includedEvents: [],
            marketingOptIn: false,
            originalSubtotalCents: 1500,
            originalUnitPriceCents: 1500,
            providerPaymentId: "payment-test-2",
            providerSessionId: "session-test-2",
            quantity: 1,
            refundRequested: false,
            status: "paid",
            timezone: "America/New_York",
            unitPriceCents: 1500,
            updatedAt: "2026-07-23T20:00:00.000Z",
          },
        ],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/singer/directory", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        profiles: [
          {
            displayName: "Nora Noble",
            email: "nora@example.test",
            id: "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd",
            photoFileId: null,
            phone: "",
            voicePart: "",
          },
        ],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.goto("/admin/donations");
  await page.getByRole("button", { name: "Record donation" }).click();
  const dialog = page.getByRole("dialog", { name: "Record donation" });
  const nameInput = dialog.getByRole("combobox", { name: "Donor name" });
  const emailInput = dialog.getByRole("textbox", { name: /Donor email/ });

  const suggestions = dialog.getByRole("listbox").getByRole("option");

  await nameInput.fill("Mar");
  await expect(suggestions).toHaveCount(1);
  const marcusOption = suggestions.first();
  await expect(marcusOption).toContainText("Marcus Meadows");
  await expect(marcusOption).toContainText("marcus@example.test");
  await expect(marcusOption).toContainText("Donor · $75.00");
  await expect(marcusOption).toContainText("Ticket buyer");
  await expect(marcusOption).not.toContainText("Member");

  await marcusOption.click();
  await expect(nameInput).toHaveValue("Marcus Meadows");
  await expect(emailInput).toHaveValue("marcus@example.test");
  await expect(dialog.getByRole("listbox")).toHaveCount(0);

  await nameInput.fill("Nor");
  await expect(suggestions).toHaveCount(1);
  const noraOption = suggestions.first();
  await expect(noraOption).toContainText("Nora Noble");
  await expect(noraOption).toContainText("Ticket buyer");
  await expect(noraOption).toContainText("Member");
  await noraOption.click();
  await expect(nameInput).toHaveValue("Nora Noble");
  await expect(emailInput).toHaveValue("nora@example.test");
});

test("keyboard selection works and a degraded directory stays silent", async ({ page }) => {
  let manualPayload: unknown = null;
  await page.route("**/api/organization/tickets/orders", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        orders: [
          {
            amountPaidCents: 1500,
            bundleId: null,
            bundleTitle: "",
            buyerEmail: "nora@example.test",
            buyerName: "Nora Noble",
            checkoutMode: "fake",
            createdAt: "2026-07-23T20:00:00.000Z",
            currency: "usd",
            discountAmountCents: 0,
            discountCode: null,
            discountType: null,
            discountValue: null,
            discountedSubtotalCents: 1500,
            eventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            eventStartsAt: "2026-05-01T23:00:00.000Z",
            eventTitle: "Spring Concert",
            feeCents: 40,
            id: "bcbcbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3",
            includedEvents: [],
            marketingOptIn: false,
            originalSubtotalCents: 1500,
            originalUnitPriceCents: 1500,
            providerPaymentId: "payment-test-3",
            providerSessionId: "session-test-3",
            quantity: 1,
            refundRequested: false,
            status: "paid",
            timezone: "America/New_York",
            unitPriceCents: 1500,
            updatedAt: "2026-07-23T20:00:00.000Z",
          },
        ],
        requestId,
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.route("**/api/singer/directory", async (route) => {
    await route.fulfill({ status: 500 });
  });
  await page.route("**/api/organization/donations/manual", async (route) => {
    manualPayload = route.request().postDataJSON();
    await route.fulfill({
      body: JSON.stringify({
        donation: donation({
          buyerEmail: "nora@example.test",
          buyerName: "Nora Noble",
          id: createdDonationId,
          paymentMethod: "cash",
          paymentReference: "Hat proceeds",
          thankYouSentAt: null,
        }),
        requestId,
      }),
      contentType: "application/json",
      status: 201,
    });
  });

  await page.goto("/admin/donations");
  await page.getByRole("button", { name: "Record donation" }).click();
  const dialog = page.getByRole("dialog", { name: "Record donation" });
  const nameInput = dialog.getByRole("combobox", { name: "Donor name" });
  const emailInput = dialog.getByRole("textbox", { name: /Donor email/ });

  const options = dialog.getByRole("listbox").getByRole("option");
  await nameInput.fill("nor");
  await expect(options).toHaveCount(1);

  await nameInput.press("ArrowDown");
  await nameInput.press("Enter");
  await expect(nameInput).toHaveValue("Nora Noble");
  await expect(emailInput).toHaveValue("nora@example.test");
  await expect(dialog.getByRole("listbox")).toHaveCount(0);

  await nameInput.fill("no");
  await expect(options).toHaveCount(1);
  await nameInput.press("Escape");
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Amount (USD)").fill("25");
  const manualRequestPromise = page.waitForRequest(
    (request) =>
      request.method() === "POST" && request.url().includes("/api/organization/donations/manual"),
  );
  await dialog.getByRole("button", { name: "Record donation" }).click();
  await manualRequestPromise;

  expect(manualPayload).toMatchObject({
    amountCents: 2500,
    buyerEmail: "nora@example.test",
    buyerName: "Nora Noble",
    paymentMethod: "check",
  });
  await expect(page.getByRole("status")).toHaveText("Manual donation recorded.");
});

test.describe("public donation checkout", () => {
  test.beforeEach(async ({ page }) => {
    // Public checkout runs on the product hostname, unlike the admin cases in
    // this file which need tenant-scoped API access.
    await mockHealth(page);
    await page.route("**/api/public/projection*", (route) =>
      route.fulfill({ json: publicDonationProjection }),
    );
  });

  const publicDonationSettings = {
    buttonText: "Support our Music",
    description: "Your gift sustains our artistic and education programs.",
    levels: [
      { amountCents: 2500, benefit: "Friend", id: "level-1", label: "Friend" },
      { amountCents: 5000, benefit: "Supporter", id: "level-2", label: "Supporter" },
      { amountCents: 10000, benefit: "Patron", id: "level-3", label: "Patron" },
      { amountCents: 25000, benefit: "Benefactor", id: "level-4", label: "Benefactor" },
      { amountCents: 50000, benefit: "Sponsor", id: "level-5", label: "Sponsor" },
    ],
    requestId: "a0000000-0000-4000-8000-000000000001",
  };

  const publicFeeSettings = {
    fixedCents: 30,
    passFeeToDonor: true,
    percentage: 2.9,
    requestId: "a0000000-0000-4000-8000-000000000002",
  };

  for (const theme of ["light", "dark"] as const) {
    test(`keeps artwork upload and replacement controls compact and keyboard accessible in ${theme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.addInitScript((mode) => {
        localStorage.setItem(`choir-theme:${location.hostname}`, mode);
      }, theme);
      await page.route("**/api/public/donation-settings*", async (route) => {
        await route.fulfill({
          json: {
            ...publicDonationSettings,
            publication: {
              id: "11111111-1111-4111-8111-111111111111",
              name: "Spring Program",
              recognitionDate: null,
              artworkDate: null,
              timezone: "America/New_York",
              revision: 1,
              closedAt: null,
            },
            levels: publicDonationSettings.levels.map((level) => ({
              ...level,
              includesProgramAd: level.id === "level-3",
            })),
          },
        });
      });
      await page.route("**/api/public/transaction-fee-settings*", async (route) => {
        await route.fulfill({ json: publicFeeSettings });
      });
      await page.route("**/api/public/donations/artwork/upload", async (route) => {
        await route.fulfill({
          json: {
            contentType: "image/png",
            fileId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            fileName: "program-ad.png",
            requestId,
            sizeBytes: 480000,
          },
        });
      });
      await page.goto("/donate");
      await expect(page.getByText(publicDonationSettings.description)).toBeVisible();
      await page.getByRole("button", { name: /Patron/ }).click();
      const input = page.locator('input[type="file"]');
      await expect(input).toHaveCSS("clip-path", "inset(50%)");
      await input.setInputFiles({
        name: "program-ad.png",
        mimeType: "image/png",
        buffer: Buffer.from("artwork"),
      });
      const chip = page.locator(".public-donation-file-chip");
      await expect(chip.getByText("program-ad.png")).toBeVisible();
      const replace = chip.locator("label");
      await expect(replace).toHaveText("Replace");
      await expect(input).toHaveCSS("clip-path", "inset(50%)");
      const bounds = await replace.boundingBox();
      expect(bounds?.width).toBeLessThan(160);
      // Tab from the preceding sponsor name to the file input inside Replace.
      await page.getByLabel("Sponsor or business name").focus();
      await page.keyboard.press("Tab");
      await expect(input).toBeFocused();
      await expect(replace).toHaveCSS("outline-style", "solid");
      const chooser = page.waitForEvent("filechooser");
      await page.keyboard.press("Space");
      await chooser;
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await chip.screenshot({ path: testInfo.outputPath(`artwork-${theme}.png`) });
      await chip.getByRole("button", { name: "Remove" }).click();
      await expect(page.getByText("Choose an artwork file")).toBeVisible();
      const paste = page.getByRole("button", { name: "Paste image" });
      await paste.focus();
      await paste.evaluate((button) => {
        const data = new DataTransfer();
        data.items.add(new File(["artwork"], "program-ad.png", { type: "image/png" }));
        button.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
      });
      await expect(chip.getByText("program-ad.png")).toBeVisible();
      await expect(paste).toBeEnabled();
    });
  }

  test("renders balanced desktop layout with normal-sized radios and multi-column body", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.route("**/api/public/donation-settings*", async (route) => {
      await route.fulfill({
        body: JSON.stringify(publicDonationSettings),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/public/transaction-fee-settings*", async (route) => {
      await route.fulfill({
        body: JSON.stringify(publicFeeSettings),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/donate");
    await expect(page.getByRole("heading", { name: "Support our Music" })).toBeVisible();

    // Verify 6 donation level options (5 configured + custom) exist
    const levelButtons = page.locator(".donation-level-option");
    await expect(levelButtons).toHaveCount(6);

    // Verify donation amounts do not wrap awkwardly
    const firstAmount = page.locator(".donation-level-amount").first();
    await expect(firstAmount).toBeVisible();
    const whiteSpace = await firstAmount.evaluate((el) => window.getComputedStyle(el).whiteSpace);
    expect(whiteSpace).toBe("nowrap");

    // Verify desktop level grid has 3 columns
    const levelGrid = page.locator(".public-donation-form .donation-level-grid");
    const gridColumns = await levelGrid.evaluate(
      (el) => window.getComputedStyle(el).gridTemplateColumns.split(" ").length,
    );
    expect(gridColumns).toBe(3);

    // Verify tribute radios are NOT oversized
    const firstRadio = page.locator('.donation-tribute-option input[type="radio"]').first();
    await expect(firstRadio).toBeVisible();
    const radioBox = await firstRadio.boundingBox();
    expect(radioBox).toBeTruthy();
    if (radioBox) {
      // Must not be the oversized 52px (3.25rem) box from generic .field input
      expect(radioBox.width).toBeLessThanOrEqual(24);
      expect(radioBox.height).toBeLessThanOrEqual(24);
    }

    // Verify body is two columns on desktop
    const body = page.locator(".public-donation-body");
    const bodyColumns = await body.evaluate(
      (el) => window.getComputedStyle(el).gridTemplateColumns.split(" ").length,
    );
    expect(bodyColumns).toBe(2);

    // Verify summary card contains donation, processing fee, total, and complete button
    const summary = page.locator(".public-donation-summary");
    await expect(summary.getByText("Donation summary")).toBeVisible();
    await expect(summary.getByRole("button", { name: "Complete donation" })).toBeVisible();
  });

  test("reveals conditional tribute fields and submits donation checkout", async ({ page }) => {
    let checkoutPayload: unknown = null;

    await page.route("**/api/public/donation-settings*", async (route) => {
      await route.fulfill({
        body: JSON.stringify(publicDonationSettings),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/public/transaction-fee-settings*", async (route) => {
      await route.fulfill({
        body: JSON.stringify(publicFeeSettings),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/public/donations/checkout*", async (route) => {
      checkoutPayload = route.request().postDataJSON();
      await route.fulfill({
        body: JSON.stringify({ url: "https://checkout.stripe.test/pay" }),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/donate");
    await expect(page.getByRole("heading", { name: "Support our Music" })).toBeVisible();
    // Gate on mock-specific copy: the heading matches built-in defaults too, so
    // interacting earlier races the mocked settings load and its layout shift.
    await expect(
      page.getByText("Your gift sustains our artistic and education programs."),
    ).toBeVisible();

    // Tribute starts with No tribute
    await expect(page.getByLabel("Honoree name")).not.toBeVisible();

    // Selecting In honor of reveals conditional fields
    await page.getByLabel("In honor of").click();
    await expect(page.getByLabel("Honoree name")).toBeVisible();
    await expect(page.getByLabel("Notification email (optional)")).toBeVisible();

    await page.getByLabel("Honoree name").fill("Maestro Smith");
    await page.getByLabel("Notification email (optional)").fill("maestro@example.test");

    // Fill donor information
    await page.getByLabel("Name", { exact: true }).fill("Patron User");
    await page.getByLabel("Email", { exact: true }).fill("patron@example.test");
    await page.getByLabel("Confirm email").fill("patron@example.test");

    // Leave program recognition unchecked (anonymous by default) and opt into marketing updates
    await expect(
      page.getByRole("checkbox", { name: /List my name in the next available program/i }),
    ).not.toBeChecked();
    await page
      .getByLabel("I would like to receive updates about future events and programs")
      .check();

    // Complete donation
    // Wait for the mocked checkout round-trip: the route handler captures the
    // payload before fulfilling, so response receipt guarantees it is set.
    const checkoutResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes("/api/public/donations/checkout"),
    );
    await page.getByRole("button", { name: "Complete donation" }).click();
    await checkoutResponsePromise;

    expect(checkoutPayload).toMatchObject({
      amountCents: 2500,
      anonymous: true,
      buyerEmail: "patron@example.test",
      buyerName: "Patron User",
      marketingConsent: true,
      tributeName: "Maestro Smith",
      tributeNotifyEmail: "maestro@example.test",
      tributeType: "honor",
    });
  });

  test("collapses to single column on mobile without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    await page.route("**/api/public/donation-settings*", async (route) => {
      await route.fulfill({
        body: JSON.stringify(publicDonationSettings),
        contentType: "application/json",
        status: 200,
      });
    });
    await page.route("**/api/public/transaction-fee-settings*", async (route) => {
      await route.fulfill({
        body: JSON.stringify(publicFeeSettings),
        contentType: "application/json",
        status: 200,
      });
    });

    await page.goto("/donate");
    await expect(page.getByRole("heading", { name: "Support our Music" })).toBeVisible();

    // Verify no horizontal overflow
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);

    // Verify single-column layout for body
    const body = page.locator(".public-donation-body");
    const bodyColumns = await body.evaluate(
      (el) => window.getComputedStyle(el).gridTemplateColumns.split(" ").length,
    );
    expect(bodyColumns).toBe(1);

    // Verify single-column layout for donation levels
    const levelGrid = page.locator(".public-donation-form .donation-level-grid");
    const levelColumns = await levelGrid.evaluate(
      (el) => window.getComputedStyle(el).gridTemplateColumns.split(" ").length,
    );
    expect(levelColumns).toBe(1);
  });

  test("aligns donation KPI value baselines across desktop and mobile", async ({ page }) => {
    await mockHealth(page, { baseHostname: "localhost" });
    await page.goto("/admin/donations");
    const metrics = page.locator(".donation-dashboard__metrics .summary-card strong");
    await expect(metrics).toHaveCount(3);

    // Desktop (3 columns)
    await page.setViewportSize({ width: 1280, height: 800 });
    const desktopTops = await metrics.evaluateAll((elements) =>
      elements.map((el) => Math.round(el.getBoundingClientRect().top)),
    );
    expect(Math.max(...desktopTops) - Math.min(...desktopTops)).toBeLessThanOrEqual(2);

    // Mobile (2 columns + 1 wrapped)
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileTops = await metrics.evaluateAll((elements) =>
      elements.map((el) => Math.round(el.getBoundingClientRect().top)),
    );
    // Row 1 (cards 0 and 1) must align
    const firstTop = mobileTops[0] ?? 0;
    const secondTop = mobileTops[1] ?? 0;
    expect(Math.abs(firstTop - secondTop)).toBeLessThanOrEqual(2);
  });

  test("keeps donation filter date inputs aligned with search and select fields on mobile @webkit-smoke", async ({
    page,
  }) => {
    await mockHealth(page, { baseHostname: "localhost" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/donations");

    const filters = page.locator(".donation-dashboard__filters");
    await expect(filters).toBeVisible();

    const geometry = await filters.evaluate((container) => {
      const containerRect = container.getBoundingClientRect();
      const controls = Array.from(container.querySelectorAll<HTMLElement>("input, select")).map(
        (el) => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return {
            appearance: style.appearance,
            borderRadius: style.borderRadius,
            boxSizing: style.boxSizing,
            height: rect.height,
            left: rect.left,
            right: rect.right,
            tag: el.tagName,
            type: el.getAttribute("type"),
            width: rect.width,
          };
        },
      );
      return {
        containerLeft: containerRect.left,
        containerRight: containerRect.right,
        controls,
      };
    });

    expect(geometry.controls).toHaveLength(6);
    const widths = geometry.controls.map((control) => control.width);
    const heights = geometry.controls.map((control) => control.height);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);

    for (const control of geometry.controls) {
      expect(control.left).toBeGreaterThanOrEqual(geometry.containerLeft - 0.5);
      expect(control.right).toBeLessThanOrEqual(geometry.containerRight + 0.5);
    }

    const searchControl = geometry.controls.find((control) => control.type === "search");
    const dateControls = geometry.controls.filter((control) => control.type === "date");
    expect(dateControls).toHaveLength(2);
    for (const dateControl of dateControls) {
      expect(dateControl.appearance).toBe("none");
      expect(dateControl.boxSizing).toBe("border-box");
      expect(dateControl.borderRadius).toBe(searchControl?.borderRadius);
    }
  });
});

test("reviews late gifts for a later publication and configures the next publication", async ({
  page,
}) => {
  let publicationState = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Holiday",
    recognitionDate: null,
    artworkDate: null,
    timezone: "America/New_York",
    revision: 1,
  };
  let resolved = false;
  const saved: unknown[] = [];
  await page.route("**/api/organization/donation-publications*", async (route) => {
    if (route.request().method() === "PUT") {
      const value: unknown = route.request().postDataJSON();
      saved.push(value);
      const parsed = donationPublicationMutationSchema.parse(value);
      publicationState = {
        ...publicationState,
        id: parsed.id,
        name: parsed.name,
        revision: parsed.expectedRevision + 1,
      };
    }
    await route.fulfill({
      json: { publications: [publicationState], current: publicationState, nextCursor: null },
    });
  });
  await page.route("**/api/organization/donation-publication-review*", (route) =>
    route.fulfill({
      json: {
        donations: resolved
          ? []
          : [
              {
                ...listedDonations[0],
                includedPublicationId: null,
                inclusionRevision: 0,
                publicationContext: {
                  publication: publicationState,
                  paidAt: "2024-01-02T12:00:00Z",
                  recognitionStatus: "after_cutoff",
                  artworkStatus: "pending",
                },
              },
            ],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/organization/donation-publication-inclusion", async (route) => {
    resolved = true;
    await route.fulfill({ json: { success: true } });
  });
  await page.goto("/admin/donations");
  const review = page.getByRole("region", { name: "Publication review", exact: true });
  await expect(
    review
      .getByText("After name cutoff — review for inclusion", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await review
    .getByRole("combobox", { name: "Include in publication" })
    .selectOption(publicationState.id);
  await review.getByRole("button", { name: "Mark included", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Record publication inclusion?" })
    .getByRole("button", { name: "Mark included", exact: true })
    .click();
  await expect(review.getByText("No matching gifts on this page.")).toBeVisible();
  await page.getByRole("tab", { name: "Page settings", exact: true }).click();
  const settings = page.getByRole("region", { name: "Publication recognition settings" });
  await expect(settings.getByRole("textbox", { name: "Publication name" })).toHaveValue("Holiday");
  await settings.getByRole("button", { name: "Start next publication", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Start next publication?" })
    .getByRole("button", { name: "Start next publication", exact: true })
    .click();
  await settings.getByRole("textbox", { name: "Publication name" }).fill("Spring");
  await settings.getByRole("button", { name: "Save publication", exact: true }).click();
  await expect
    .poll(() => saved)
    .toEqual([
      expect.objectContaining({
        name: "Spring",
        recognitionDate: null,
        artworkDate: null,
        expectedRevision: 0,
      }),
    ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("shows the ad window on Donor levels and jumps to publication setup", async ({
  page,
}, testInfo) => {
  const publication = {
    id: requestId,
    name: "Spring Program",
    recognitionDate: null,
    artworkDate: futureDateString({ days: 30 }),
    timezone: "America/New_York",
    revision: 1,
  };
  await page.route("**/api/organization/donation-settings", (route) =>
    route.fulfill({
      json: {
        buttonText: "Give now",
        description: "Support our choir.",
        requestId,
        publication,
        levels: [
          {
            id: "half-page",
            label: "Half Page Ad",
            amountCents: 5000,
            benefit: "Half-page ad",
            includesProgramAd: true,
          },
          {
            id: "friend",
            label: "Friend",
            amountCents: 2500,
            benefit: "",
            includesProgramAd: false,
          },
        ],
      },
    }),
  );
  await page.route("**/api/organization/donation-publications*", (route) =>
    route.fulfill({
      json: { publications: [publication], current: publication, nextCursor: null },
    }),
  );
  await page.goto("/admin/donations");
  await page.getByRole("tab", { name: "Donor levels" }).click();
  const panel = page.getByRole("tabpanel", { name: "Donor levels" });
  await expect(panel.getByText("Accepting ads")).toBeVisible();
  await expect(panel.getByText(/^Artwork due /)).toBeVisible();
  await expect(
    panel.getByRole("region", { name: "Program ad levels" }).getByText("Half Page Ad"),
  ).toBeVisible();
  await expect(
    panel.getByRole("region", { name: "Year-round giving" }).getByText("Friend"),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("donor-levels.png") });
  await panel.getByRole("button", { name: "View publication" }).press("Enter");
  await expect(page.getByRole("tab", { name: "Page settings" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const section = page.getByRole("region", { name: "Publication settings", exact: true });
  await expect(section).toBeFocused();
  await expect(section.getByLabel("Publication name")).toHaveValue("Spring Program");
});
