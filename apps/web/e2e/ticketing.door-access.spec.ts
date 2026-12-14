import { readFile } from "node:fs/promises";
import { futureIsoDate } from "@choir/testkit";
import { expect, test } from "@playwright/test";
import jsQR from "jsqr";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { adminEvent, eventId, requestId } from "./support/ticketingFixtures";

const doorCode = "AAAAAAAAAAAAAAAAAAAAAQ";
const rotatedDoorCode = "BBBBBBBBBBBBBBBBBBBBBQ";
const doorSharePath = `/door/winter-tickets#${doorCode}`;
const rotatedDoorSharePath = `/door/winter-tickets#${rotatedDoorCode}`;
const doorStartsAt = futureIsoDate({ days: 30 });
const doorExpiresAt = futureIsoDate({ days: 31 });

type DoorMockState = "none" | "active" | "rotated" | "revoked";

function doorAccessMockPayload(state: DoorMockState) {
  const isActive = state === "active" || state === "rotated";
  const sharePath =
    state === "active" ? doorSharePath : state === "rotated" ? rotatedDoorSharePath : null;
  return {
    active: isActive,
    eventId,
    expiresAt: state === "none" ? null : doorExpiresAt,
    issuedAt: state === "none" ? null : new Date().toISOString(),
    requestId,
    revokedAt: state === "revoked" ? new Date().toISOString() : null,
    sharePath,
    status: state === "rotated" ? "active" : state,
  };
}

test.describe("Performance Door Access QR", () => {
  test("admin generates, downloads a scannable QR, rotates, and revokes door access from Concert Will Call", async ({
    page,
  }) => {
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    await page.route("**/api/organization/events", (route) =>
      route.fulfill({ json: { events: [adminEvent], requestId } }),
    );
    await page.route("**/api/organization/tickets/orders", (route) =>
      route.fulfill({ json: { orders: [], requestId } }),
    );
    await page.route("**/api/organization/tickets/bundles", (route) =>
      route.fulfill({ json: { bundles: [], requestId } }),
    );
    await page.route("**/api/organization/ticket-confirmation-settings", (route) =>
      route.fulfill({
        json: {
          bodyIntro: "",
          footerNote: "",
          includeQrCode: true,
          requestId,
          subjectPrefix: "",
        },
      }),
    );
    await page.route("**/api/public/logo", (route) => route.fulfill({ status: 404 }));

    let activeState: DoorMockState = "none";
    await page.route(`**/api/organization/tickets/events/${eventId}/door-access`, async (route) => {
      const method = route.request().method();
      if (method === "POST") {
        const payload: unknown = route.request().postDataJSON();
        const rotate =
          typeof payload === "object" && payload !== null && "rotate" in payload
            ? Boolean(payload.rotate)
            : false;
        activeState = rotate ? "rotated" : "active";
      } else if (method === "DELETE") {
        activeState = "revoked";
      }
      await route.fulfill({ json: doorAccessMockPayload(activeState) });
    });

    await page.goto(`/admin/tickets?eventId=${eventId}`);
    await page.getByRole("button", { name: "Door access QR", exact: true }).click();

    const dialog = page.getByRole("dialog", { name: "Door access QR" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Generate door access QR", exact: true }).click();

    await expect(
      dialog.getByRole("img", { name: `Door access QR code for ${adminEvent.title}` }),
    ).toBeVisible();

    // Download the QR PNG and verify jsQR decodes the exact /door/<slug>#<code> URL.
    const downloadPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download QR code", exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/door_access_spring_concert_qr.*\.png$/);
    const downloadedPath = await download.path();
    if (!downloadedPath) throw new Error("QR download file missing.");
    const pngBytes = await readFile(downloadedPath);
    const decoded = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable.");
      context.drawImage(image, 0, 0);
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height);
      return { data: Array.from(rgba.data), height: canvas.height, width: canvas.width };
    }, pngBytes.toString("base64"));
    const qrPayload = jsQR(
      Uint8ClampedArray.from(decoded.data),
      decoded.width,
      decoded.height,
    )?.data;
    expect(qrPayload).toContain(doorSharePath);

    // Rotate and then revoke.
    await dialog.getByRole("button", { name: "Rotate QR code", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Rotate door access QR?" })
      .getByRole("button", { name: "Rotate QR code", exact: true })
      .click();
    await expect(dialog.getByText(/Door access QR rotated/i)).toBeVisible();

    await dialog.getByRole("button", { name: "Revoke access", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Revoke door access QR?" })
      .getByRole("button", { name: "Revoke access", exact: true })
      .click();
    await expect(dialog.getByText(/Door access QR revoked/i)).toBeVisible();
    await expect(
      dialog.getByRole("img", { name: `Door access QR code for ${adminEvent.title}` }),
    ).toHaveCount(0);

    api.assertNoUnexpectedRequests();
  });

  test("volunteers use the sign-in-free /door view to monitor redacted sales, scan tickets, download CSV, and lose access on revocation", async ({
    page,
  }) => {
    let revoked = false;
    await page.route("**/api/public/door/exchange", async (route) => {
      const body: unknown = route.request().postDataJSON();
      expect(body).toEqual({ code: doorCode, slug: "winter-tickets" });
      await route.fulfill({
        json: {
          expiresAt: doorExpiresAt,
          requestId,
          token: "signed.door.token",
        },
      });
    });

    await page.route("**/api/public/door/orders", async (route) => {
      if (revoked) {
        await route.fulfill({
          json: {
            code: "invalid_link",
            message: "This door access link is invalid, expired, or has been revoked.",
            requestId,
          },
          status: 404,
        });
        return;
      }
      await route.fulfill({
        json: {
          expiresAt: doorExpiresAt,
          orders: [
            {
              bundleId: null,
              bundleTitle: "",
              buyerName: "Alice Patron",
              createdAt: new Date().toISOString(),
              giftMode: "share",
              id: "11111111-1111-4111-8111-111111111111",
              quantity: 2,
              recipientName: "Bob Guest",
              refundRequested: false,
              status: "paid",
            },
          ],
          performance: {
            doorsOpenTime: "18:30",
            id: eventId,
            location: "Main Hall",
            organizationName: "Alpha Chorale",
            startsAt: doorStartsAt,
            ticketCapacity: 100,
            timezone: "America/New_York",
            title: "Winter Tickets",
            venueName: "Main Hall",
          },
          requestId,
        },
      });
    });

    await page.route("**/api/public/door/scan", async (route) => {
      const body: unknown = route.request().postDataJSON();
      expect(body).toMatchObject({ doorToken: "signed.door.token" });
      if (revoked) {
        await route.fulfill({
          json: {
            code: "invalid_link",
            message: "This door access link is invalid, expired, or has been revoked.",
            requestId,
          },
          status: 404,
        });
        return;
      }
      await route.fulfill({
        json: {
          buyerName: "Alice Patron",
          eventId,
          eventStartsAt: doorStartsAt,
          eventTitle: "Winter Tickets",
          purchaseId: "11111111-1111-4111-8111-111111111111",
          quantity: 2,
          requestId,
          valid: true,
        },
      });
    });

    await page.route("**/api/public/door/will-call", async (route) => {
      await route.fulfill({
        body: '"Name","Last Name","Quantity","Status","Type"\r\n"Alice Patron","Patron","","Gift for Bob Guest","Single"\r\n"Bob Guest","Guest","2","Gift from Alice Patron","Single"\r\n',
        headers: {
          "content-disposition": 'attachment; filename="door-will-call-winter-tickets.csv"',
          "content-type": "text/csv; charset=utf-8",
        },
        status: 200,
      });
    });

    await page.goto(doorSharePath);
    await expect(page.getByRole("heading", { name: "Winter Tickets" })).toBeVisible();
    await expect(page.getByText("Alice Patron").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("2/100")).toBeVisible();

    // Fragment survives reload.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Winter Tickets" })).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#${doorCode}`);

    // Verify no refund or resend controls exist.
    await expect(page.getByRole("button", { name: /refund/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /resend/i })).toHaveCount(0);

    // Download redacted will-call CSV.
    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download will-call CSV", exact: true }).click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toBe("door-will-call-winter-tickets.csv");

    // Manual ticket validation works and preserves hash.
    await page.getByRole("button", { name: "Manual entry", exact: true }).click();
    await page.getByLabel("Ticket number").fill("111111111111");
    await page.getByRole("button", { name: "Validate ticket", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Admit 2" })).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#${doorCode}`);

    // Revoking immediately transitions to unavailable on next scan or refresh.
    revoked = true;
    await page.getByRole("button", { name: "Enter next ticket", exact: true }).click();
    await page.getByLabel("Ticket number").fill("111111111111");
    await page.getByRole("button", { name: "Validate ticket", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Door Access Unavailable" })).toBeVisible();
  });
});
