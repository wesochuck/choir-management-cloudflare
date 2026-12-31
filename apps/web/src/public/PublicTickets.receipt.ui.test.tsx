import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicTicketReceipt, PublishedOrganizationProjection } from "@choir/contracts";
import { AuthApiError, getPublicTicketConfirmationSettings, getPublicTicketPurchase } from "../api";
import { checkoutProjection } from "./PublicTickets.ui.fixture";
import { TicketReceipt } from "./PublicTickets";
import { TicketGift } from "./PublicTickets/receipt/TicketGift";

vi.mock("../api/public", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPublicCommerceProjection: vi.fn().mockResolvedValue(null),
    getPublicTransactionFeeSettings: vi.fn(),
    getPublishedOrganizationProjection: vi.fn().mockResolvedValue(null),
  };
});

vi.mock("../api/ticketing", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createPublicTicketCheckout: vi.fn(),
    getPublicTicketConfirmationSettings: vi.fn(),
    getPublicTicketDiscountAvailability: vi.fn().mockResolvedValue({ hasRedeemableCode: false }),
    getPublicTicketPurchase: vi.fn(),
    quotePublicTicketCheckout: vi.fn(),
  };
});

describe("TicketReceipt", () => {
  const baseSampleReceipt: PublicTicketReceipt = {
    amountPaidCents: 2000,
    bundleId: null,
    bundleTitle: "",
    buyerName: "Jane Doe",
    checkoutMode: "stripe",
    currency: "usd",
    discountAmountCents: 0,
    discountCode: null,
    discountType: null,
    discountValue: null,
    discountedSubtotalCents: 0,
    doorsOpenTime: "",
    eventId: "11111111-1111-4111-8111-111111111111",
    eventStartsAt: "2026-10-15T19:30:00Z",
    eventTitle: "Spring Concert",
    feeCents: 100,
    id: "22222222-2222-4222-8222-222222222222",
    includedEvents: [],
    location: "Main Auditorium",
    originalSubtotalCents: 1900,
    originalUnitPriceCents: 1900,
    quantity: 1,
    requestId: "33333333-3333-4333-8333-333333333333",
    scanToken: null,
    status: "pending",
    timezone: "America/New_York",
    unitPriceCents: 1900,
    venueAddress: "123 Concert Hall Way, New York, NY 10001",
    venueName: "Symphony Hall",
  };

  it("offers one wallet action for a paid group and preserves admission when wallet creation fails", async () => {
    vi.mocked(getPublicTicketPurchase).mockResolvedValue({
      ...baseSampleReceipt,
      status: "paid",
      scanToken: "scan-token",
      walletAvailable: true,
      quantity: 3,
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 503 }));
    try {
      render(<TicketReceipt token="receipt-token" projection={checkoutProjection(2000, 3000)} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Add to Wallet" }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/public/tickets/wallet",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ eventId: baseSampleReceipt.eventId, token: "receipt-token" }),
        }),
      );
      expect(screen.getByText(/still use the QR code/)).toBeInTheDocument();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("offers a separate Add to Wallet button for each concert in a paid bundle", async () => {
    vi.mocked(getPublicTicketPurchase).mockResolvedValue({
      ...baseSampleReceipt,
      bundleId: "bundle-1",
      bundleTitle: "2026 Season Pass",
      includedEvents: [
        {
          doorsOpenTime: "18:30",
          id: "event-spring",
          location: "",
          startsAt: "2026-04-12T23:00:00Z",
          title: "Spring Concert",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
        {
          doorsOpenTime: "19:00",
          id: "event-winter",
          location: "",
          startsAt: "2026-12-12T23:00:00Z",
          title: "Winter Gala",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
      ],
      quantity: 2,
      scanToken: "bundle-scan-token",
      status: "paid",
      walletAvailable: true,
    });
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 503 }));
    try {
      render(
        <TicketReceipt token="bundle-receipt-token" projection={checkoutProjection(2000, 3000)} />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      const springButton = screen.getByRole("button", { name: "Add Spring Concert to Wallet" });
      const winterButton = screen.getByRole("button", { name: "Add Winter Gala to Wallet" });
      expect(springButton).toBeInTheDocument();
      expect(winterButton).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(winterButton);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/public/tickets/wallet",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ eventId: "event-winter", token: "bundle-receipt-token" }),
        }),
      );
    } finally {
      fetchMock.mockRestore();
    }
  });

  it.each([
    { status: "pending", checkoutMode: "stripe", conversions: 0 },
    { status: "expired", checkoutMode: "stripe", conversions: 0 },
    { status: "refunded", checkoutMode: "stripe", conversions: 0 },
    { status: "paid", checkoutMode: "fake", conversions: 0 },
    { status: "paid", checkoutMode: "stripe", conversions: 1 },
    { status: "paid", checkoutMode: "free", conversions: 1 },
  ] as const)(
    "reports $conversions conversion for $status / $checkoutMode",
    async ({ status, checkoutMode, conversions }) => {
      const base = checkoutProjection(2000, 3000);
      const projection = {
        ...base,
        payload: {
          ...base.payload,
          settings: {
            ...base.payload.settings,
            googleAdsTagId: "AW-123456789",
            googleAdsConversionLabel: "ticket_label",
          },
        },
      };
      vi.mocked(getPublicTicketPurchase).mockResolvedValue({
        ...baseSampleReceipt,
        status,
        checkoutMode,
      });
      render(<TicketReceipt projection={projection} token="private.receipt.token" />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      const events = (window.dataLayer ?? []).filter(
        (entry) =>
          typeof entry === "object" && entry !== null && "1" in entry && entry[1] === "conversion",
      );
      expect(events).toHaveLength(conversions);
      if (conversions) {
        expect(events[0]).toEqual(
          expect.objectContaining({
            2: expect.objectContaining({
              send_to: "AW-123456789/ticket_label",
              transaction_id: baseSampleReceipt.id,
              value: 20,
              currency: "USD",
            }),
          }),
        );
        expect(JSON.stringify(events)).not.toContain("private.receipt.token");
        expect(JSON.stringify(events)).not.toContain("Jane Doe");
      }
    },
  );

  it("groups past bundle concerts below upcoming concerts, hides their wallet buttons, and keeps receipts complete", async () => {
    vi.setSystemTime(new Date("2026-11-30T18:30:00Z"));
    vi.mocked(getPublicTicketPurchase).mockResolvedValue({
      ...baseSampleReceipt,
      bundleId: "bundle-1",
      bundleTitle: "2026 - 2027 Season",
      includedEvents: [
        {
          doorsOpenTime: "14:30",
          id: "event-past",
          location: "",
          startsAt: "2026-11-15T20:00:00Z",
          title: "Earth and Sky and Sea",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
        {
          doorsOpenTime: "14:30",
          id: "event-spring",
          location: "",
          startsAt: "2027-03-07T20:00:00Z",
          title: "Lullaby of Broadway",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
        {
          doorsOpenTime: "14:30",
          id: "event-summer",
          location: "",
          startsAt: "2027-06-13T19:00:00Z",
          title: "Singing the 70s",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
      ],
      quantity: 1,
      scanToken: "bundle-scan-token",
      status: "paid",
      walletAvailable: true,
    });

    render(
      <TicketReceipt token="bundle-receipt-token" projection={checkoutProjection(2000, 3000)} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    const includedSection = screen.getByRole("region", { name: "Included concerts" });
    const concertItems = within(includedSection)
      .getAllByRole("listitem")
      .map((item) => within(item).getByRole("heading").textContent);
    expect(concertItems).toEqual([
      "Lullaby of Broadway",
      "Singing the 70s",
      "Earth and Sky and Sea",
    ]);
    expect(
      within(includedSection).getByRole("heading", { name: "Past concerts" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "Add Lullaby of Broadway to Wallet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add Singing the 70s to Wallet" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add Earth and Sky and Sea to Wallet" }),
    ).not.toBeInTheDocument();
    expect(within(includedSection).getByText("Past")).toBeInTheDocument();
    expect(
      within(includedSection).getByText(/Save each concert to Apple Wallet or Google Wallet/),
    ).toBeInTheDocument();
  });

  it("hides wallet buttons and wallet help when all concerts in a bundle or single order have passed", async () => {
    vi.setSystemTime(new Date("2026-12-20T18:00:00Z"));
    vi.mocked(getPublicTicketPurchase).mockResolvedValue({
      ...baseSampleReceipt,
      bundleId: "bundle-past",
      bundleTitle: "Past Season",
      includedEvents: [
        {
          doorsOpenTime: "18:30",
          id: "event-past-1",
          location: "",
          startsAt: "2026-10-15T23:00:00Z",
          title: "Fall Concert",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
      ],
      scanToken: "bundle-scan-token",
      status: "paid",
      walletAvailable: true,
    });

    const { unmount } = render(
      <TicketReceipt token="bundle-past-token" projection={checkoutProjection(2000, 3000)} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.queryByRole("button", { name: /Add .*to Wallet/i })).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Save each concert to Apple Wallet or Google Wallet/),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Past concerts" })).toBeInTheDocument();
    unmount();

    vi.mocked(getPublicTicketPurchase).mockResolvedValue({
      ...baseSampleReceipt,
      eventStartsAt: "2026-10-15T19:30:00Z",
      scanToken: "single-scan-token",
      status: "paid",
      walletAvailable: true,
    });
    render(<TicketReceipt token="single-past-token" projection={checkoutProjection(2000, 3000)} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.queryByRole("button", { name: "Add to Wallet" })).not.toBeInTheDocument();
  });

  it("links the word Print in venue instructions to window.print()", async () => {
    vi.mocked(getPublicTicketConfirmationSettings).mockResolvedValue({
      admissionInstructions: "Print or show this ticket at the door.",
      pendingMessage: "Order processing message.",
      qrCodeInstructions:
        "Print or screenshot this entire page and bring it with you. We also sent a confirmation email with a link back to this page.",
      successMessage: "Order success message.",
      willCallInstructions: "Pick up at will call.",
    });
    vi.mocked(getPublicTicketPurchase).mockResolvedValue({
      ...baseSampleReceipt,
      bundleId: "bundle-1",
      bundleTitle: "2026 Season Pass",
      includedEvents: [
        {
          doorsOpenTime: "18:30",
          id: "event-winter",
          location: "",
          startsAt: "2026-12-12T23:00:00Z",
          title: "Winter Gala",
          venueAddress: "100 Main St",
          venueName: "Symphony Hall",
        },
      ],
      scanToken: "bundle-scan-token",
      status: "paid",
    });
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);
    try {
      render(
        <TicketReceipt token="bundle-receipt-token" projection={checkoutProjection(2000, 3000)} />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      const inlinePrintButton = screen.getByRole("button", { name: "Print" });
      fireEvent.click(inlinePrintButton);
      expect(printSpy).toHaveBeenCalledTimes(1);
    } finally {
      printSpy.mockRestore();
    }
  });

  beforeEach(() => {
    delete window.dataLayer;
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    vi.mocked(getPublicTicketConfirmationSettings).mockResolvedValue({
      admissionInstructions: "Keep this confirmation available on your phone.",
      pendingMessage: "Order processing message.",
      qrCodeInstructions: "Show this QR code at the door.",
      successMessage: "Order success message.",
      willCallInstructions: "Pick up at will call.",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("aborts a stalled first receipt lookup at the deadline", async () => {
    vi.mocked(getPublicTicketPurchase).mockImplementationOnce(
      () => Promise.withResolvers<PublicTicketReceipt>().promise,
    );
    render(<TicketReceipt token="stalled" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45000);
    });
    expect(screen.getByText(/Unable to load ticket receipt/)).toBeVisible();
    expect(vi.mocked(getPublicTicketPurchase).mock.calls[0]?.[1]?.aborted).toBe(true);
  });
  it("preserves a pending receipt when a later poll stalls", async () => {
    vi.mocked(getPublicTicketPurchase)
      .mockResolvedValueOnce({ ...baseSampleReceipt, scanToken: null, status: "pending" })
      .mockReturnValueOnce(Promise.withResolvers<PublicTicketReceipt>().promise);
    render(<TicketReceipt token="pending-stalled" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45000);
    });
    expect(screen.getByRole("button", { name: "Check status again" })).toBeVisible();
    expect(screen.getByText("Order processing message.")).toBeVisible();
  });
  it("automatically transitions pending -> pending -> paid and stops polling after paid", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    const paidReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: "credential.token.123",
      status: "paid",
    };

    vi.mocked(getPublicTicketPurchase)
      .mockResolvedValueOnce(pendingReceipt)
      .mockResolvedValueOnce(pendingReceipt)
      .mockResolvedValueOnce(paidReceipt);

    render(<TicketReceipt token="tok-1" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();
    expect(screen.getByText("Order processing message.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Refund summary" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Refund complete" })).not.toBeInTheDocument();
    expect(screen.queryByText("Door credential")).not.toBeInTheDocument();
    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();
    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(
      screen.getByRole("heading", { name: "You're all set. Your tickets are ready." }),
    ).toBeInTheDocument();
    expect(screen.getByText("Order success message.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Refund summary" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Refund complete" })).not.toBeInTheDocument();
    vi.useRealTimers();
    expect(await screen.findByRole("img", { name: /Admission QR code/ })).toBeInTheDocument();
    const ticketCard = screen.getByRole("article", { name: "Ticket admission credential" });
    expect(within(ticketCard).getByRole("heading", { name: "Your ticket" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Your bundle pass" })).not.toBeInTheDocument();
    expect(screen.queryByText("credential.token.123")).not.toBeInTheDocument();
    expect(screen.queryByText("Manual credential")).not.toBeInTheDocument();
    expect(screen.getAllByText("Symphony Hall").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/123 Concert Hall Way/).length).toBeGreaterThanOrEqual(1);
    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(3);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(3);
  });

  it("automatically transitions pending -> refunded, stops polling, and displays refunded state", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    const refundedReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "refunded",
    };

    vi.mocked(getPublicTicketPurchase)
      .mockResolvedValueOnce(pendingReceipt)
      .mockResolvedValueOnce(refundedReceipt);

    render(<TicketReceipt token="tok-refund" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(screen.getByRole("heading", { name: "Refund complete" })).toBeInTheDocument();
    expect(screen.getByText("Your ticket order has been refunded.")).toBeInTheDocument();
    expect(screen.getByText("This ticket is no longer valid for admission.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Refund summary" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Admission QR code/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Refund processed")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(2);
  });

  it("automatically transitions pending -> expired, stops polling, and displays expired state", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    const expiredReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "expired",
    };

    vi.mocked(getPublicTicketPurchase)
      .mockResolvedValueOnce(pendingReceipt)
      .mockResolvedValueOnce(expiredReceipt);

    render(<TicketReceipt token="tok-expire" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(screen.getByRole("heading", { name: "Ticket order expired" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Refund summary" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Refund complete" })).not.toBeInTheDocument();
    expect(
      screen.getByText("This ticket order has expired because payment was not completed."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Admission QR code/ })).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(2);
  });

  it("cancels polling on unmount", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValue(pendingReceipt);

    const { unmount } = render(<TicketReceipt token="tok-unmount" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(1);
  });

  it("treats 404 as unavailable and does not repeatedly poll", async () => {
    vi.mocked(getPublicTicketPurchase).mockRejectedValue(
      new AuthApiError("Ticket order not found.", 404, "not_found"),
    );

    render(<TicketReceipt token="tok-invalid" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText("This ticket receipt is unavailable.")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(getPublicTicketPurchase).toHaveBeenCalledTimes(1);
  });

  it("recovers from transient network or 5xx errors while polling", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    const paidReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: "recovered.token",
      status: "paid",
    };

    vi.mocked(getPublicTicketPurchase)
      .mockResolvedValueOnce(pendingReceipt)
      .mockRejectedValueOnce(new AuthApiError("Internal error", 503, "ticket_order_unavailable"))
      .mockResolvedValueOnce(paidReceipt);

    render(<TicketReceipt token="tok-recover" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();

    // Second call fails with 503
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    // Pending receipt remains visible despite transient error
    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();

    // Third call succeeds with paid
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(
      screen.getByRole("heading", { name: "You're all set. Your tickets are ready." }),
    ).toBeInTheDocument();
    vi.useRealTimers();
    expect(await screen.findByRole("img", { name: /Admission QR code/ })).toBeInTheDocument();
    expect(screen.queryByText("recovered.token")).not.toBeInTheDocument();
  });

  it("leaves pending receipt visible with manual retry action upon poll timeout", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValue(pendingReceipt);

    render(<TicketReceipt token="tok-timeout" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();

    // Advance beyond the 45-second timeout window
    await act(async () => {
      await vi.advanceTimersByTimeAsync(46000);
    });

    // Receipt details remain visible
    expect(screen.getByRole("heading", { name: "Ticket order processing" })).toBeInTheDocument();
    expect(screen.getAllByText("Jane Doe").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Spring Concert").length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(
        "We are still waiting for confirmation from the payment provider. Your order details are below.",
      ),
    ).toBeInTheDocument();

    const retryButton = screen.getByRole("button", { name: "Check status again" });
    expect(retryButton).toBeInTheDocument();

    // Clicking retry starts a new check
    const callsBefore = vi.mocked(getPublicTicketPurchase).mock.calls.length;
    await act(async () => {
      retryButton.click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(vi.mocked(getPublicTicketPurchase).mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it("does not display QR code or scan credential until paid response includes scanToken", async () => {
    const pendingReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: null,
      status: "pending",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(pendingReceipt);

    render(<TicketReceipt token="tok-cred" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("img", { name: /Admission QR code/ })).not.toBeInTheDocument();
    expect(screen.queryByText("credential.token.123")).not.toBeInTheDocument();
  });

  it("shows a bundle pass QR with the full included-concert context and a separate summary", async () => {
    const bundleReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      bundleId: "bundle-1",
      bundleTitle: "Choral Subscription 2026",
      includedEvents: [
        {
          doorsOpenTime: "",
          id: "event-b",
          location: "Hall",
          startsAt: "2026-12-05T19:00:00Z",
          title: "Concert B",
          venueAddress: "200 State St",
          venueName: "Cathedral Hall",
        },
        {
          doorsOpenTime: "",
          id: "event-a",
          location: "Chapel",
          startsAt: "2026-11-01T19:00:00Z",
          title: "Concert A",
          venueAddress: "100 Church St",
          venueName: "Grace Chapel",
        },
      ],
      scanToken: "bundle.scan.token",
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(bundleReceipt);

    render(<TicketReceipt token="tok-bundle" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const passCard = screen.getByRole("article", { name: "Bundle pass admission credential" });
    expect(within(passCard).getByRole("heading", { name: "Your bundle pass" })).toBeInTheDocument();
    expect(
      within(passCard).getByRole("heading", { level: 3, name: "Choral Subscription 2026" }),
    ).toBeInTheDocument();
    expect(within(passCard).getByText("2", { selector: "strong" })).toBeInTheDocument();
    expect(within(passCard).getByText(/^Includes/, { selector: "p" })).toHaveTextContent(
      "Includes 2 concerts",
    );
    vi.useRealTimers();
    expect(
      await within(passCard).findByRole("img", {
        name: "Bundle pass QR code for Choral Subscription 2026; valid for all 2 included concerts",
      }),
    ).toBeInTheDocument();
    expect(
      within(passCard).getByText(/This same pass QR code is valid for every included concert\./),
    ).toBeInTheDocument();

    const concertHeadings = within(passCard).getAllByRole("heading", { level: 4 });
    expect(concertHeadings.map((heading) => heading.textContent)).toEqual([
      "Concert A",
      "Concert B",
    ]);
    expect(within(passCard).getByText("Grace Chapel")).toBeInTheDocument();
    expect(within(passCard).getByText("100 Church St")).toBeInTheDocument();
    expect(within(passCard).getByText("Cathedral Hall")).toBeInTheDocument();
    expect(within(passCard).getByText("200 State St")).toBeInTheDocument();

    const summary = screen.getByLabelText("Purchase summary");
    expect(within(summary).getByRole("heading", { name: "Purchase summary" })).toBeInTheDocument();
    expect(within(summary).getByText("Jane Doe")).toBeInTheDocument();
    expect(within(summary).getByText("Quantity:").parentElement).toHaveTextContent("1");
    expect(within(summary).getByText("Total:").parentElement).toHaveTextContent("$20.00");
    expect(within(summary).queryByRole("list")).not.toBeInTheDocument();
    expect(within(summary).queryByText("Concert A")).not.toBeInTheDocument();
    expect(within(summary).queryByText("Concert B")).not.toBeInTheDocument();
    expect(screen.getAllByText("Choral Subscription 2026")).toHaveLength(1);
  });

  it("shows normalized shared bundle venue details once", async () => {
    const bundleReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      bundleId: "bundle-1",
      bundleTitle: "Choral Subscription 2026",
      includedEvents: [
        {
          doorsOpenTime: "",
          id: "event-a",
          location: "Grace Chapel",
          startsAt: "2026-11-01T19:00:00Z",
          title: "Concert A",
          venueAddress: " 100 Church St ",
          venueName: " Grace Chapel ",
        },
        {
          doorsOpenTime: "",
          id: "event-b",
          location: "100 Church St",
          startsAt: "2026-12-05T19:00:00Z",
          title: "Concert B",
          venueAddress: "",
          venueName: "Grace Chapel",
        },
      ],
      scanToken: "bundle.scan.token",
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(bundleReceipt);

    render(<TicketReceipt token="tok-bundle-shared-venue" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const passCard = screen.getByRole("article", { name: "Bundle pass admission credential" });
    expect(within(passCard).getAllByText("Grace Chapel")).toHaveLength(1);
    expect(within(passCard).getAllByText("100 Church St")).toHaveLength(1);
    expect(within(passCard).getAllByRole("link", { name: "View on Google Maps" })).toHaveLength(1);
  });

  it("keeps the bundle pass QR hidden while payment is pending", async () => {
    const pendingBundleReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      bundleId: "bundle-1",
      bundleTitle: "Choral Subscription 2026",
      includedEvents: [
        {
          doorsOpenTime: "",
          id: "event-a",
          location: "Chapel",
          startsAt: "2026-11-01T19:00:00Z",
          title: "Concert A",
          venueAddress: "100 Church St",
          venueName: "Grace Chapel",
        },
      ],
      scanToken: null,
      status: "pending",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(pendingBundleReceipt);

    render(<TicketReceipt token="tok-pending-bundle" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const passCard = screen.getByRole("article", { name: "Bundle pass admission credential" });
    expect(within(passCard).getByRole("heading", { name: "Your bundle pass" })).toBeInTheDocument();
    expect(within(passCard).getByText("Concert A")).toBeInTheDocument();
    expect(
      within(passCard).queryByRole("img", { name: /Bundle pass QR code/ }),
    ).not.toBeInTheDocument();
    expect(within(passCard).queryByText("bundle.scan.token")).not.toBeInTheDocument();
    expect(
      within(passCard).queryByText(/This same pass QR code is valid for every included concert/),
    ).not.toBeInTheDocument();
  });

  it("renders event graphic in order summary when projection contains performance artwork", async () => {
    const paidReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      eventId: "11111111-1111-4111-8111-111111111111",
      scanToken: "credential.token.123",
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(paidReceipt);

    const projectionWithArtwork: PublishedOrganizationProjection = {
      generatedAt: "2026-10-01T00:00:00Z",
      organizationId: "sample-org",
      payload: {
        mediaFileIds: ["art-file-123"],
        organizationName: "Sample Choir",
        performances: [
          {
            advancePriceCents: 2000,
            dayOfPriceCents: 2500,
            doorsOpenTime: "19:00",
            graphicFileId: "art-file-123",
            id: "11111111-1111-4111-8111-111111111111",
            isTicketingEnabled: true,
            location: "Main Auditorium",
            publicDetails: "",
            startsAt: "2026-10-15T19:30:00Z",
            ticketCapacity: 100,
            title: "Spring Concert",
            venueAddress: "",
            venueName: "Symphony Hall",
          },
        ],
        settings: {
          aboutUsText: "",
          bodyFont: "system",
          contactEmail: "",
          enabledNavigation: ["tickets"],
          headerFont: "system",
          heroFileId: null,
          heroHeadline: "Sample Choir",
          heroSubtitle: "",
          historyText: "",
          logoFileId: null,
          showBrandingHeaderFooter: false,
        },
        ticketBundles: [],
        timezone: "America/New_York",
      },
      version: 2,
    };

    render(<TicketReceipt projection={projectionWithArtwork} token="tok-art" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const graphic = screen.getByAltText("Spring Concert");
    expect(graphic).toHaveAttribute("src", "/api/public/media/2/art-file-123");
    expect(graphic).toHaveClass("ticket-receipt-graphic__image");
  });

  it("renders bundle graphic in order summary when receipt is a bundle purchase with bundle artwork", async () => {
    const paidBundleReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      bundleId: "bundle-artwork-1",
      bundleTitle: "Choral Subscription 2026",
      includedEvents: [
        {
          doorsOpenTime: "",
          id: "event-a",
          location: "Chapel",
          startsAt: "2026-11-01T19:00:00Z",
          title: "Concert A",
          venueAddress: "100 Church St",
          venueName: "Grace Chapel",
        },
      ],
      scanToken: "bundle.scan.token",
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(paidBundleReceipt);

    const projectionWithArtwork: PublishedOrganizationProjection = {
      generatedAt: "2026-10-01T00:00:00Z",
      organizationId: "sample-org",
      payload: {
        mediaFileIds: ["bundle-art-file-456"],
        organizationName: "Sample Choir",
        performances: [],
        settings: {
          aboutUsText: "",
          bodyFont: "system",
          contactEmail: "",
          enabledNavigation: ["tickets"],
          headerFont: "system",
          heroFileId: null,
          heroHeadline: "Sample Choir",
          heroSubtitle: "",
          historyText: "",
          logoFileId: null,
          showBrandingHeaderFooter: false,
        },
        ticketBundles: [
          {
            capacity: 50,
            eventIds: ["event-a"],
            graphicFileId: "bundle-art-file-456",
            id: "bundle-artwork-1",
            priceCents: 5000,
            saleEndAt: "2026-12-01T00:00:00Z",
            title: "Choral Subscription 2026",
          },
        ],
        timezone: "America/New_York",
      },
      version: 5,
    };

    render(<TicketReceipt projection={projectionWithArtwork} token="tok-bundle-art" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const graphic = screen.getByAltText("Choral Subscription 2026");
    expect(graphic).toHaveAttribute("src", "/api/public/media/5/bundle-art-file-456");
    expect(graphic).toHaveClass("ticket-receipt-graphic__image");
  });

  it("displays human-readable admission hierarchy with doors-open and start times side-by-side", async () => {
    const paidReceiptWithDoors: PublicTicketReceipt = {
      ...baseSampleReceipt,
      buyerName: "Alissa Mangan",
      doorsOpenTime: "14:30",
      eventStartsAt: "2026-11-15T20:00:00Z",
      eventTitle: "Earth and Sky and Sea",
      id: "LC-004218",
      quantity: 2,
      scanToken: "scan.credential.4218",
      status: "paid",
      timezone: "America/New_York",
      venueAddress: "2095 W Fair Ave., Lancaster, OH 43130",
      venueName: "Crossroads Ministry Center",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(paidReceiptWithDoors);

    render(<TicketReceipt token="tok-earth-sky-sea" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const ticketCard = screen.getByRole("article", { name: "Ticket admission credential" });

    // 1. Concert name
    expect(
      within(ticketCard).getByRole("heading", { level: 2, name: "Earth and Sky and Sea" }),
    ).toBeInTheDocument();

    // 2. Event date with day of the week
    expect(within(ticketCard).getByText("Sunday, November 15, 2026")).toBeInTheDocument();

    // 3. Doors open time & 4. Concert start time (side by side)
    expect(within(ticketCard).getByText("Doors open")).toBeInTheDocument();
    expect(within(ticketCard).getByText("2:30 PM")).toBeInTheDocument();
    expect(within(ticketCard).getByText("Concert starts")).toBeInTheDocument();
    expect(within(ticketCard).getByText("3:00 PM")).toBeInTheDocument();

    // 5. Venue name and address
    expect(within(ticketCard).getByText("Crossroads Ministry Center")).toBeInTheDocument();
    expect(
      within(ticketCard).getByText("2095 W Fair Ave., Lancaster, OH 43130"),
    ).toBeInTheDocument();

    // 6. Ticket number (final grouping only) & 7. Quantity & 8. Purchaser name
    expect(within(ticketCard).getByText("Ticket number")).toBeInTheDocument();
    expect(within(ticketCard).getByText("004218")).toBeInTheDocument();
    expect(within(ticketCard).queryByText("LC-004218")).not.toBeInTheDocument();
    expect(within(ticketCard).getByText("Admits 2")).toBeInTheDocument();
    expect(within(ticketCard).getByText("Total admission")).toBeInTheDocument();
    expect(within(ticketCard).getByText("2")).toBeInTheDocument();
    expect(within(ticketCard).getByText("guests")).toBeInTheDocument();
    expect(within(ticketCard).getByText("Alissa Mangan")).toBeInTheDocument();

    // 9. QR code present as secondary visual element
    vi.useRealTimers();
    expect(
      await within(ticketCard).findByRole("img", {
        name: "Admission QR code for Earth and Sky and Sea",
      }),
    ).toBeInTheDocument();
    expect(
      within(ticketCard).queryByText("QR code retained for future use."),
    ).not.toBeInTheDocument();
  });

  it("handles missing doors-open time gracefully without inventing one", async () => {
    const paidReceiptWithoutDoors: PublicTicketReceipt = {
      ...baseSampleReceipt,
      doorsOpenTime: "",
      eventStartsAt: "2026-11-15T20:00:00Z",
      eventTitle: "Earth and Sky and Sea",
      id: "LC-004219",
      quantity: 1,
      scanToken: "scan.credential.4219",
      status: "paid",
      timezone: "America/New_York",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(paidReceiptWithoutDoors);

    render(<TicketReceipt token="tok-no-doors" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const ticketCard = screen.getByRole("article", { name: "Ticket admission credential" });
    expect(within(ticketCard).queryByText("Doors open")).not.toBeInTheDocument();
    expect(within(ticketCard).getByText("Concert starts")).toBeInTheDocument();
    expect(within(ticketCard).getByText("3:00 PM")).toBeInTheDocument();
    expect(within(ticketCard).getByText("Admits 1")).toBeInTheDocument();
    expect(within(ticketCard).getByText("guest")).toBeInTheDocument();
  });

  it("provides Print / Save as PDF button that triggers window.print", async () => {
    const paidReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      scanToken: "print.token",
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(paidReceipt);

    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    render(<TicketReceipt token="tok-print" />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const printButtons = screen.getAllByRole("button", { name: /Print \/ Save as PDF/ });
    expect(printButtons.length).toBeGreaterThanOrEqual(1);

    printButtons[0]?.click();
    expect(printSpy).toHaveBeenCalledTimes(1);

    printSpy.mockRestore();
  });

  it("displays only the final grouping of the ticket number on tickets and passes", async () => {
    const singleTicketReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      id: "2dbbce42-49ca-4246-9eb5-6cc51f5578dc",
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(singleTicketReceipt);

    const { unmount } = render(<TicketReceipt token="tok-uuid-single" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const ticketCard = screen.getByRole("article", { name: "Ticket admission credential" });
    expect(within(ticketCard).getByText("Ticket number")).toBeInTheDocument();
    expect(within(ticketCard).getByText("6cc51f5578dc")).toBeInTheDocument();
    expect(
      within(ticketCard).queryByText("2dbbce42-49ca-4246-9eb5-6cc51f5578dc"),
    ).not.toBeInTheDocument();

    unmount();

    const bundlePassReceipt: PublicTicketReceipt = {
      ...baseSampleReceipt,
      bundleId: "bundle-pass-uuid",
      bundleTitle: "Holiday Pass",
      id: "9f8e7d6c-5b4a-3210-fedc-ba9876543210",
      includedEvents: [],
      status: "paid",
    };
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce(bundlePassReceipt);

    render(<TicketReceipt token="tok-uuid-bundle" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    const passCard = screen.getByRole("article", { name: "Bundle pass admission credential" });
    expect(within(passCard).getByText("Pass number")).toBeInTheDocument();
    expect(within(passCard).getByText("ba9876543210")).toBeInTheDocument();
    expect(
      within(passCard).queryByText("9f8e7d6c-5b4a-3210-fedc-ba9876543210"),
    ).not.toBeInTheDocument();
  });

  it("renders a gift buyer confirmation view for emailed gifts without attendee QR, print, or wallet actions", async () => {
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce({
      ...baseSampleReceipt,
      doorsOpenTime: "14:30",
      giftMessage: "Happy holidays!",
      giftMode: "email",
      id: "2dbbce42-49ca-4246-9eb5-fd2b9f350061",
      recipientEmail: "alex@example.test",
      recipientName: "Alex Recipient",
      scanToken: "gift-scan-token",
      status: "paid",
      walletAvailable: true,
    });

    render(<TicketReceipt token="gift-buyer-token" projection={checkoutProjection(2000, 3000)} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByText("Gift sent")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your gift is on its way." })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Your tickets are ready/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("article", { name: "Ticket admission credential" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Print \/ Save as PDF/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to Wallet" })).not.toBeInTheDocument();

    const giftCard = screen.getByRole("article", { name: "Gift order details" });
    expect(within(giftCard).getByText("Alex Recipient")).toBeInTheDocument();
    expect(within(giftCard).getByText("Emailed to alex@example.test")).toBeInTheDocument();
    expect(within(giftCard).getByText("Happy holidays!")).toBeInTheDocument();
    expect(within(giftCard).getByText("fd2b9f350061")).toBeInTheDocument();
    expect(
      within(giftCard).getByText(/Admission requires the recipient's gift ticket/),
    ).toBeInTheDocument();
  });

  it("renders share link copy and open-gift-ticket actions for self-shared gift buyers", async () => {
    const giftUrl = "https://lmc.musicsite.org/tickets/order/success#gift=private-gift-token";
    vi.mocked(getPublicTicketPurchase).mockResolvedValueOnce({
      ...baseSampleReceipt,
      giftMessage: "See you there!",
      giftMode: "share",
      giftUrl,
      recipientName: "Jamie Guest",
      scanToken: "gift-scan-token",
      status: "paid",
      walletAvailable: true,
    });

    render(<TicketReceipt token="share-buyer-token" projection={checkoutProjection(2000, 3000)} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByText("Gift ready to share")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Your gift is ready to share." }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to Wallet" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Print \/ Save as PDF/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Private gift link")).toHaveValue(giftUrl);
    expect(screen.getByRole("button", { name: "Copy gift link" })).toBeInTheDocument();
    const openLink = screen.getByRole("link", { name: "Open gift ticket" });
    expect(openLink).toHaveAttribute("href", giftUrl);
    expect(openLink).toHaveAttribute("target", "_blank");
  });
});

describe("TicketGift", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
    vi.mocked(getPublicTicketConfirmationSettings).mockResolvedValue({
      admissionInstructions: "Present this ticket at the venue entrance.",
      pendingMessage: "Processing.",
      qrCodeInstructions: "Show this QR code.",
      successMessage: "Enjoy the concert.",
      willCallInstructions: "Bring photo ID for Will Call.",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders the gift recipient page using the full admission ticket layout without prices", async () => {
    const projection = checkoutProjection(2000, 3000);
    const eventId =
      projection.payload.performances[0]?.id ?? "11111111-1111-4111-8111-111111111111";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          purchaseId: "2dbbce42-49ca-4246-9eb5-fd2b9f350061",
          eventId,
          sender: "Wes Buyer",
          recipientName: "Alex Recipient",
          message: "Enjoy the holiday concert!",
          title: "2026 Christmas Concert",
          startsAt: "2026-12-13T20:00:00Z",
          doorsOpenTime: "14:30",
          timezone: "America/New_York",
          venue: "Fairfield Christian Church",
          venueName: "Fairfield Christian Church",
          venueAddress: "1965 N Columbus St, Lancaster, OH 43130",
          location: "",
          quantity: 2,
          scanToken: "recipient-scan-token",
          walletAvailable: true,
          canClaim: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);

    try {
      render(<TicketGift projection={projection} token="gift-recipient-token" verify={false} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/public/tickets/gift",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ action: "read", token: "gift-recipient-token" }),
        }),
      );
      expect(screen.getByText("Gift ticket")).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Your gift tickets are ready." }),
      ).toBeInTheDocument();
      expect(screen.queryByText("View tickets")).not.toBeInTheDocument();
      expect(screen.queryByText(/\$/)).not.toBeInTheDocument();

      const ticketCard = screen.getByRole("article", { name: "Gift ticket admission credential" });
      expect(within(ticketCard).getByText("Gift admission ticket")).toBeInTheDocument();
      expect(within(ticketCard).getByText("2026 Christmas Concert")).toBeInTheDocument();
      expect(within(ticketCard).getByText("Admits 2")).toBeInTheDocument();
      expect(within(ticketCard).getByText("2:30 PM")).toBeInTheDocument();
      expect(within(ticketCard).getByText("3:00 PM")).toBeInTheDocument();
      expect(within(ticketCard).getByText("Fairfield Christian Church")).toBeInTheDocument();
      expect(
        within(ticketCard).getByText("1965 N Columbus St, Lancaster, OH 43130"),
      ).toBeInTheDocument();
      expect(within(ticketCard).getByText("fd2b9f350061")).toBeInTheDocument();
      expect(within(ticketCard).getByText(/Gift from Wes Buyer/)).toBeInTheDocument();
      expect(within(ticketCard).getByText("Alex Recipient")).toBeInTheDocument();
      expect(
        within(ticketCard).getByText("Present this ticket at the venue entrance."),
      ).toBeInTheDocument();

      expect(screen.getByText("Enjoy the holiday concert!")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add to Wallet" })).toBeInTheDocument();
      expect(screen.getByLabelText("Email for ticket recovery")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Find my tickets" })).toHaveAttribute(
        "href",
        "/tickets#find-tickets",
      );

      const printButtons = screen.getAllByRole("button", { name: /Print \/ Save as PDF/ });
      expect(printButtons.length).toBeGreaterThanOrEqual(1);
      printButtons[0]?.click();
      expect(printSpy).toHaveBeenCalledTimes(1);
    } finally {
      printSpy.mockRestore();
      fetchMock.mockRestore();
    }
  });
});
