import type { DoorAccessSnapshotResponse } from "@choir/contracts";
import { futureIsoDate } from "@choir/testkit";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ApiModule from "../api";
import { AuthApiError } from "../api";
import { renderWithQueryClient } from "../shared/queryTestUtils";
import { PublicDoorAccessView } from "./PublicDoorAccessView";

const apiMocks = vi.hoisted(() => ({
  downloadDoorAccessWillCallCsv: vi.fn(),
  exchangeDoorAccessShare: vi.fn(),
  getDoorAccessSnapshot: vi.fn(),
  validateDoorAccessTicketScan: vi.fn(),
}));

vi.mock("../api", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>();
  return {
    ...actual,
    downloadDoorAccessWillCallCsv: apiMocks.downloadDoorAccessWillCallCsv,
    exchangeDoorAccessShare: apiMocks.exchangeDoorAccessShare,
    getDoorAccessSnapshot: apiMocks.getDoorAccessSnapshot,
    validateDoorAccessTicketScan: apiMocks.validateDoorAccessTicketScan,
  };
});

describe("PublicDoorAccessView", () => {
  const validCode = "AAAAAAAAAAAAAAAAAAAAAQ";
  const initialPath = `/door/winter-concert#${validCode}`;
  const expiresAt = futureIsoDate({ days: 2 });
  const startsAt = futureIsoDate({ days: 1 });

  const snapshot: DoorAccessSnapshotResponse = {
    expiresAt,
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
      {
        bundleId: "22222222-2222-4222-8222-222222222222",
        bundleTitle: "Season Pass",
        buyerName: "Carol Bundler",
        createdAt: new Date().toISOString(),
        id: "33333333-3333-4333-8333-333333333333",
        quantity: 3,
        refundRequested: false,
        status: "paid",
      },
      {
        bundleId: null,
        bundleTitle: "",
        buyerName: "Refunded Buyer",
        createdAt: new Date().toISOString(),
        id: "44444444-4444-4444-8444-444444444444",
        quantity: 1,
        refundRequested: false,
        status: "refunded",
      },
    ],
    performance: {
      doorsOpenTime: "18:30",
      id: "55555555-5555-4555-8555-555555555555",
      location: "Downtown",
      organizationName: "Alpha Chorale",
      startsAt,
      ticketCapacity: 100,
      timezone: "America/New_York",
      title: "Winter Concert",
      venueName: "Main Hall",
    },
    requestId: "66666666-6666-4666-8666-666666666666",
  };

  beforeEach(() => {
    window.history.replaceState(null, "", initialPath);
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("exchanges fragment code, preserves hash, shows redacted sales list, scans tickets, and downloads CSV", async () => {
    apiMocks.exchangeDoorAccessShare.mockResolvedValue({
      expiresAt,
      requestId: "req-1",
      token: "signed.door.token",
    });
    apiMocks.getDoorAccessSnapshot.mockResolvedValue(snapshot);
    apiMocks.validateDoorAccessTicketScan.mockResolvedValue({
      buyerName: "Alice Patron",
      eventId: snapshot.performance.id,
      eventStartsAt: startsAt,
      eventTitle: "Winter Concert",
      purchaseId: "11111111-1111-4111-8111-111111111111",
      quantity: 2,
      valid: true,
    });
    apiMocks.downloadDoorAccessWillCallCsv.mockResolvedValue({
      blob: new Blob(['"Name","Last Name","Quantity","Status","Type"\r\n'], { type: "text/csv" }),
      filename: "door-will-call-winter-concert.csv",
    });
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:door-csv");
    const revokeObjectUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    try {
      renderWithQueryClient(<PublicDoorAccessView />);

      await screen.findByRole("heading", { name: "Winter Concert" });
      expect(window.location.hash).toBe(`#${validCode}`);
      expect(apiMocks.exchangeDoorAccessShare).toHaveBeenCalledWith(
        "winter-concert",
        validCode,
        expect.any(AbortSignal),
      );

      // Redacted sales view: names & quantities present, no refund/resend/email/revenue UI.
      expect(screen.getAllByText("Alice Patron").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Carol Bundler").length).toBeGreaterThan(0);
      expect(screen.queryByText("Refunded Buyer")).not.toBeInTheDocument();
      expect(screen.queryByText(/refund order/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Resend$/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/gross charged/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/net proceeds/i)).not.toBeInTheDocument();
      expect(screen.getByText("5/100")).toBeInTheDocument();

      // Toggle refunded orders on.
      fireEvent.click(screen.getByLabelText("Show refunded and expired"));
      expect(screen.getAllByText("Refunded Buyer").length).toBeGreaterThan(0);

      // Download redacted will-call CSV.
      fireEvent.click(screen.getByRole("button", { name: "Download will-call CSV" }));
      await waitFor(() => {
        expect(apiMocks.downloadDoorAccessWillCallCsv).toHaveBeenCalledWith("signed.door.token");
      });

      // Validate a ticket via manual 12-character entry without altering the URL hash.
      fireEvent.click(screen.getByRole("button", { name: "Manual entry" }));
      const ticketInput = await screen.findByLabelText("Ticket number");
      fireEvent.change(ticketInput, { target: { value: "111111111111" } });
      fireEvent.click(screen.getByRole("button", { name: "Validate ticket" }));

      await screen.findByText("Admit 2");
      expect(apiMocks.validateDoorAccessTicketScan).toHaveBeenCalledWith({
        doorToken: "signed.door.token",
        ticketNumber: "111111111111",
      });
      expect(window.location.hash).toBe(`#${validCode}`);
    } finally {
      createObjectUrl.mockRestore();
      revokeObjectUrl.mockRestore();
    }
  });

  it("immediately transitions to unavailable when a door link is revoked mid-session", async () => {
    apiMocks.exchangeDoorAccessShare.mockResolvedValue({
      expiresAt,
      requestId: "req-1",
      token: "signed.door.token",
    });
    apiMocks.getDoorAccessSnapshot.mockResolvedValueOnce(snapshot);
    apiMocks.validateDoorAccessTicketScan.mockRejectedValueOnce(
      new AuthApiError(
        "This door access link is invalid, expired, or has been revoked.",
        404,
        "invalid_link",
      ),
    );

    renderWithQueryClient(<PublicDoorAccessView />);
    await screen.findByRole("heading", { name: "Winter Concert" });

    fireEvent.click(screen.getByRole("button", { name: "Manual entry" }));
    fireEvent.change(await screen.findByLabelText("Ticket number"), {
      target: { value: "111111111111" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Validate ticket" }));

    await screen.findByRole("heading", { name: "Door Access Unavailable" });
  });
});
