import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isWalletPassEventExpired,
  issueWalletPass,
  resolveWalletPassEvent,
  walletPassBody,
} from "./ticketWallet";

const event = {
  id: "concert",
  title: "Fall concert",
  startsAt: "2025-11-01T23:30:00Z",
  doorsOpenTime: "18:30",
  location: "",
  venueAddress: "10 Main St",
  venueName: "Concert Hall",
};
const second = {
  ...event,
  id: "encore",
  title: "Encore",
  startsAt: "2026-02-14T23:00:00Z",
  doorsOpenTime: "",
  venueName: "Annex",
};
const bundleOrder = {
  ...event,
  eventId: event.id,
  eventTitle: event.title,
  eventStartsAt: event.startsAt,
  timezone: "America/New_York",
  bundleTitle: "Fall season",
  quantity: 3,
  includedEvents: [event, second],
};
const body = walletPassBody(
  bundleOrder,
  event,
  "signed-admission",
  "Community Choir",
  "**Parking** in the west lot.\nGeneral seating.",
);

afterEach(() => vi.unstubAllGlobals());
describe("wallet ticket issuance", () => {
  it("resolves single-concert orders with or without eventId and requires a valid eventId for multi-concert bundles", () => {
    const singleOrder = {
      ...event,
      bundleTitle: "",
      eventId: event.id,
      eventStartsAt: event.startsAt,
      eventTitle: event.title,
      includedEvents: [],
      quantity: 1,
      timezone: "America/New_York",
    };
    expect(resolveWalletPassEvent(singleOrder)).toEqual(event);
    expect(resolveWalletPassEvent(singleOrder, event.id)).toEqual(event);
    expect(resolveWalletPassEvent(singleOrder, "other")).toBeNull();

    expect(resolveWalletPassEvent(bundleOrder)).toBeNull();
    expect(resolveWalletPassEvent(bundleOrder, second.id)).toEqual(second);
    expect(resolveWalletPassEvent(bundleOrder, "other")).toBeNull();
  });

  it("builds a per-concert pass with front doors/venue/pass fields and structured back fields", () => {
    expect(body).toMatchObject({
      barcodeValue: "signed-admission",
      expirationDate: "2025-11-02T23:30:00.000Z",
      logoText: "Community Choir",
      headerFields: [{ label: "Admits", value: "3" }],
      primaryFields: [{ label: "Admission", value: "Fall concert" }],
      secondaryFields: [
        { label: "Starts", value: expect.stringContaining("7:30 PM") },
        { label: "Doors", value: "6:30 PM" },
      ],
      auxiliaryFields: [
        { label: "Venue", value: "Concert Hall" },
        { label: "Pass", value: "Fall season" },
      ],
    });
    expect(body.backFields).toEqual([
      {
        label: "Fall concert",
        value: expect.stringContaining("Doors open 6:30 PM"),
      },
      {
        label: "Venue & directions",
        value:
          "Concert Hall\n10 Main St\nhttps://www.google.com/maps/search/?api=1&query=Concert%20Hall%2C%2010%20Main%20St",
      },
      {
        label: "Event instructions",
        value: "Parking in the west lot.\nGeneral seating.",
      },
    ]);

    const secondPass = walletPassBody(
      bundleOrder,
      second,
      "signed-admission",
      "Community Choir",
      "",
    );
    expect(secondPass.primaryFields).toEqual([{ label: "Admission", value: "Encore" }]);
    expect(secondPass.secondaryFields).toHaveLength(1);
    expect(secondPass.auxiliaryFields).toEqual([
      { label: "Venue", value: "Annex" },
      { label: "Pass", value: "Fall season" },
    ]);
    expect(secondPass.expirationDate).toBe("2026-02-15T23:00:00.000Z");
    expect(secondPass.backFields.map((field) => field.label)).toEqual([
      "Encore",
      "Venue & directions",
    ]);
  });

  it("omits the Pass auxiliary field for single-concert orders and preserves long instructions", () => {
    const longInstructions = "Park in the west garage off Main St. ".repeat(30).trim();
    const single = walletPassBody(
      {
        bundleTitle: "",
        quantity: 1,
        timezone: "America/New_York",
      },
      event,
      "signed-admission",
      "Community Choir",
      longInstructions,
    );
    expect(single.expirationDate).toBe("2025-11-02T23:30:00.000Z");
    expect(single.secondaryFields).toHaveLength(2);
    expect(single.auxiliaryFields).toEqual([{ label: "Venue", value: "Concert Hall" }]);
    const instructionsField = single.backFields.find((f) => f.label === "Event instructions");
    expect(instructionsField?.value).toBe(longInstructions);
  });

  it("enforces WalletWallet field length limits", () => {
    const longOrg = "A".repeat(100);
    const longTitle = "B".repeat(300);
    const longDetails = "C".repeat(2500);
    const constrained = walletPassBody(
      {
        bundleTitle: "D".repeat(300),
        quantity: 2,
        timezone: "America/New_York",
      },
      { ...event, title: longTitle, venueName: "V".repeat(300) },
      "signed-admission",
      longOrg,
      longDetails,
    );
    expect(constrained.logoText.length).toBeLessThanOrEqual(64);
    expect(constrained.organizationName.length).toBeLessThanOrEqual(64);
    expect(constrained.primaryFields[0]?.value.length).toBeLessThanOrEqual(256);
    expect(constrained.auxiliaryFields?.[0]?.value.length).toBeLessThanOrEqual(256);
    expect(constrained.auxiliaryFields?.[1]?.value.length).toBeLessThanOrEqual(256);
    expect(constrained.backFields).toHaveLength(3);
    for (const field of constrained.backFields) {
      expect(field.label.length).toBeLessThanOrEqual(64);
      expect(field.value.length).toBeLessThanOrEqual(2048);
    }
  });

  it("reads shareUrl from the canonical JSON response, accepts X-Pass-Url fallback, and surfaces safe rejection metadata", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            applePass: "base64-pkpass",
            googleSaveUrl: "https://pay.google.com/gp/v/save/token",
            serialNumber: "serial-1",
            shareUrl: "https://pass.walletwallet.dev/p/example",
          }),
          { headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          headers: { "X-Pass-Url": "https://pass.walletwallet.dev/p/header-fallback" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ shareUrl: "https://other.example/p/example" }), {
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Monthly pass limit reached" }), {
          headers: { "content-type": "application/json" },
          status: 429,
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          headers: { location: "https://other.example/redirect" },
          status: 302,
        }),
      );
    vi.stubGlobal("fetch", request);

    expect(await issueWalletPass("test", body)).toEqual({
      shareUrl: "https://pass.walletwallet.dev/p/example",
    });
    expect(request).toHaveBeenCalledWith(
      "https://api.walletwallet.dev/api/passes",
      expect.objectContaining({
        body: JSON.stringify(body),
        method: "POST",
        redirect: "manual",
      }),
    );
    expect(await issueWalletPass("test", body)).toEqual({
      shareUrl: "https://pass.walletwallet.dev/p/header-fallback",
    });
    await expect(issueWalletPass("test", body)).rejects.toThrow();
    expect(await issueWalletPass("test", body)).toEqual({
      providerError: "Monthly pass limit reached",
      rejected: true,
      status: 429,
    });
    expect(await issueWalletPass("test", body)).toEqual({
      providerError: "Unexpected provider redirect",
      rejected: true,
      status: 302,
    });
  });

  it("treats a concert as expired only after 24 hours past its start time", () => {
    const startMs = Date.parse(event.startsAt);
    expect(isWalletPassEventExpired(event.startsAt, startMs - 1)).toBe(false);
    expect(isWalletPassEventExpired(event.startsAt, startMs + 24 * 60 * 60 * 1_000)).toBe(false);
    expect(isWalletPassEventExpired(event.startsAt, startMs + 24 * 60 * 60 * 1_000 + 1)).toBe(true);
    expect(isWalletPassEventExpired("not-a-date", startMs + 48 * 60 * 60 * 1_000)).toBe(false);
  });
});
