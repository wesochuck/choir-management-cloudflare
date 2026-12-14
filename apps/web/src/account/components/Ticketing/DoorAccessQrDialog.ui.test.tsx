import {
  organizationEventSchema,
  type OrganizationEvent,
  type TicketDoorAccessStatus,
} from "@choir/contracts";
import { futureIsoDate, pastIsoDate } from "@choir/testkit";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as ApiModule from "../../../api";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { DoorAccessQrDialog } from "./DoorAccessQrDialog";

const apiMocks = vi.hoisted(() => ({
  ensureOrganizationTicketDoorAccess: vi.fn(),
  getOrganizationTicketDoorAccess: vi.fn(),
  revokeOrganizationTicketDoorAccess: vi.fn(),
}));

vi.mock("../../../api", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>();
  return {
    ...actual,
    ensureOrganizationTicketDoorAccess: apiMocks.ensureOrganizationTicketDoorAccess,
    getOrganizationTicketDoorAccess: apiMocks.getOrganizationTicketDoorAccess,
    revokeOrganizationTicketDoorAccess: apiMocks.revokeOrganizationTicketDoorAccess,
  };
});

vi.mock("../../../shared/qrCode", () => ({
  generateQRCodeDataUrl: vi.fn(() => Promise.resolve("data:image/png;base64,iVBORw0KGgo=")),
}));

function buildPerformance(startsAt: string): OrganizationEvent {
  return organizationEventSchema.parse({
    advancePriceCents: 2000,
    callTime: "",
    createdAt: pastIsoDate({ days: 5 }),
    dayOfPriceCents: 2500,
    details: "",
    doorsOpenTime: "18:30",
    durationMinutes: 90,
    id: "11111111-1111-4111-8111-111111111111",
    isTicketingEnabled: true,
    location: "Main Sanctuary",
    parentPerformanceId: null,
    publicDetails: "",
    publicGraphicFileId: null,
    publishOnWebsite: true,
    rsvpDeadlineDate: startsAt.slice(0, 10),
    setList: [],
    setListApproved: false,
    startsAt,
    ticketCapacity: 150,
    ticketSlug: "winter-concert",
    title: "Winter Concert",
    type: "Performance",
    updatedAt: pastIsoDate({ days: 1 }),
    venueId: "22222222-2222-4222-8222-222222222222",
  });
}

describe("DoorAccessQrDialog", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("generates, displays, rotates, and revokes a performance door access QR", async () => {
    const startsAt = futureIsoDate({ days: 5 });
    const expiresAt = futureIsoDate({ days: 6 });
    const performance = buildPerformance(startsAt);

    const noneStatus: TicketDoorAccessStatus = {
      active: false,
      eventId: performance.id,
      expiresAt: null,
      issuedAt: null,
      revokedAt: null,
      sharePath: null,
      status: "none",
    };
    const activeStatus: TicketDoorAccessStatus = {
      active: true,
      eventId: performance.id,
      expiresAt,
      issuedAt: new Date().toISOString(),
      revokedAt: null,
      sharePath: "/door/winter-concert#AAAAAAAAAAAAAAAAAAAAAQ",
      status: "active",
    };
    const rotatedStatus: TicketDoorAccessStatus = {
      ...activeStatus,
      sharePath: "/door/winter-concert#BBBBBBBBBBBBBBBBBBBBBQ",
    };
    const revokedStatus: TicketDoorAccessStatus = {
      active: false,
      eventId: performance.id,
      expiresAt,
      issuedAt: activeStatus.issuedAt,
      revokedAt: new Date().toISOString(),
      sharePath: null,
      status: "revoked",
    };

    apiMocks.getOrganizationTicketDoorAccess.mockResolvedValue(noneStatus);
    apiMocks.ensureOrganizationTicketDoorAccess
      .mockResolvedValueOnce(activeStatus)
      .mockResolvedValueOnce(rotatedStatus);
    apiMocks.revokeOrganizationTicketDoorAccess.mockResolvedValue(revokedStatus);

    renderWithQueryClient(
      <DoorAccessQrDialog
        onClose={vi.fn()}
        open
        performance={performance}
        timezone="America/New_York"
      />,
    );

    const generateButton = await screen.findByRole("button", { name: "Generate door access QR" });
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(
        screen.getByRole("img", { name: "Door access QR code for Winter Concert" }),
      ).toBeInTheDocument();
    });
    expect(apiMocks.ensureOrganizationTicketDoorAccess).toHaveBeenCalledWith(performance.id, {
      rotate: false,
    });
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download QR code" })).toBeInTheDocument();

    // Rotate asks for confirmation first.
    fireEvent.click(screen.getByRole("button", { name: "Rotate QR code" }));
    const confirmRotate = await screen.findByRole("button", { name: "Rotate QR code" });
    fireEvent.click(confirmRotate);

    await waitFor(() => {
      expect(apiMocks.ensureOrganizationTicketDoorAccess).toHaveBeenCalledWith(performance.id, {
        rotate: true,
      });
    });

    // Revoke asks for confirmation first and clears the QR image.
    fireEvent.click(screen.getByRole("button", { name: "Revoke access" }));
    const confirmRevoke = await screen.findByRole("button", { name: "Revoke access" });
    fireEvent.click(confirmRevoke);

    await waitFor(() => {
      expect(
        screen.queryByRole("img", { name: "Door access QR code for Winter Concert" }),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByText(/previous door access QR for this performance was revoked/i),
    ).toBeInTheDocument();
  });

  it("hides generation when the 24-hour post-start window has closed", async () => {
    const performance = buildPerformance(pastIsoDate({ days: 3 }));
    apiMocks.getOrganizationTicketDoorAccess.mockResolvedValue({
      active: false,
      eventId: performance.id,
      expiresAt: null,
      issuedAt: null,
      revokedAt: null,
      sharePath: null,
      status: "none",
    });

    renderWithQueryClient(
      <DoorAccessQrDialog
        onClose={vi.fn()}
        open
        performance={performance}
        timezone="America/New_York"
      />,
    );

    await screen.findByText(/only available until 24 hours after the performance starts/i);
    expect(
      screen.queryByRole("button", { name: "Generate door access QR" }),
    ).not.toBeInTheDocument();
  });
});
