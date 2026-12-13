import { afterEach, expect, it, vi } from "vitest";
import { ticketScanRequestSchema } from "@choir/contracts";
import { validateTicketScan } from "./ticketing";
import { AuthApiError } from "./client";

const eventId = "11111111-1111-4111-8111-111111111111";
const ticketNumber = "a1b2c3d4e5f6";
afterEach(() => vi.unstubAllGlobals());

it("keeps signed QR scans separate from normalized manual numbers", async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(Response.json({ valid: false, reason: "not_found", requestId: eventId })),
    );
  vi.stubGlobal("fetch", fetcher);
  for (const scan of [
    { eventId, token: "signed-qr" },
    { eventId, ticketNumber },
  ]) {
    expect(await validateTicketScan(scan)).toMatchObject({ valid: false, reason: "not_found" });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/organization/tickets/scan",
      expect.objectContaining({ method: "POST", body: JSON.stringify(scan) }),
    );
  }
  expect(ticketScanRequestSchema.parse({ eventId, ticketNumber: " A1B2C3D4E5F6 " })).toEqual({
    eventId,
    ticketNumber,
  });
  for (const fields of [
    {},
    { ticketNumber: "a1b2" },
    { ticketNumber: "12345678901Z" },
    { ticketNumber, token: "mixed" },
    { ticketNumber, organizationId: "other" },
  ]) {
    expect(ticketScanRequestSchema.safeParse({ eventId, ...fields }).success).toBe(false);
  }
});
it("rejects incomplete admission responses and propagates denied access", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ valid: true, requestId: eventId }))
      .mockResolvedValueOnce(
        Response.json(
          { code: "forbidden", message: "Denied", requestId: eventId },
          { status: 403 },
        ),
      ),
  );
  await expect(validateTicketScan({ eventId, ticketNumber })).rejects.toThrow();
  await expect(validateTicketScan({ eventId, ticketNumber })).rejects.toBeInstanceOf(AuthApiError);
});
