import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PlatformStripeReconciliationPreviewResponse } from "@choir/contracts";
import * as platformApi from "../../../api/platform";
import { formatApplySuccessMessage } from "./shared";
import { StripePaymentReconciliation } from "./StripePaymentReconciliation";

vi.mock("../../../api/platform", () => ({
  applyPlatformStripeReconciliation: vi.fn(),
  previewPlatformStripeReconciliation: vi.fn(),
}));

const mockPreviewResponse: PlatformStripeReconciliationPreviewResponse = {
  accountId: "acct_test",
  hasMore: false,
  nextCursor: null,
  manualReviewCount: 0,
  matchedCount: 1,
  organizationId: "org_test",
  repairableCount: 1,
  requestId: "req_test",
  rows: [
    {
      classification: "refund_and_fee_mismatch",
      createdAt: "2026-02-15T12:00:00.000Z",
      currency: "usd",
      localAmountCents: 5000,
      localPaymentAttemptStatus: "paid",
      localProcessorFeeCents: null,
      localProviderBalanceTransactionId: null,
      localResourceStatus: "paid",
      manualReviewReason:
        "Stripe was fully refunded ($50.00) but local record is still paid. Processor fee $1.75 missing.",
      paymentAttemptId: "attempt_1",
      paymentType: "ticket",
      proposedActions: ["mark_refunded", "backfill_fee"],
      providerPaymentId: "pi_12345",
      resourceId: "ticket_1",
      safeToApply: true,
      stripeAmountChargedCents: 5000,
      stripeAmountCapturedCents: null,
      stripeAmountReceivedCents: null,
      stripeAmountRefundedCents: 5000,
      stripeChargeCaptured: null,
      stripeChargeStatus: null,
      stripeFullyRefunded: true,
      stripeProcessorFeeCents: 175,
      stripeProviderBalanceTransactionId: "txn_1",
      stripeRefundCompletedAt: "2026-02-16T10:00:00.000Z",
      stripeStatus: "fully_refunded",
      stripePaymentIntentStatus: null,
    },
    {
      classification: "matched",
      createdAt: "2026-02-15T12:00:00.000Z",
      currency: "usd",
      localAmountCents: 7500,
      localPaymentAttemptStatus: "paid",
      localProcessorFeeCents: 248,
      localProviderBalanceTransactionId: "txn_2",
      localResourceStatus: "paid",
      manualReviewReason: null,
      paymentAttemptId: "attempt_2",
      paymentType: "ticket",
      proposedActions: [],
      providerPaymentId: "pi_67890",
      resourceId: "ticket_2",
      safeToApply: false,
      stripeAmountChargedCents: 7500,
      stripeAmountCapturedCents: null,
      stripeAmountReceivedCents: null,
      stripeAmountRefundedCents: 0,
      stripeChargeCaptured: null,
      stripeChargeStatus: null,
      stripeFullyRefunded: false,
      stripeProcessorFeeCents: 248,
      stripeProviderBalanceTransactionId: "txn_2",
      stripeRefundCompletedAt: null,
      stripeStatus: "paid",
      stripePaymentIntentStatus: null,
    },
  ],
  scannedCount: 2,
  snapshotAt: "2026-02-16T10:00:00.000Z",
};

describe("StripePaymentReconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders heading, description, and preview button", () => {
    render(<StripePaymentReconciliation canEdit={false} organizationId="org_test" />);

    expect(screen.getByText("Stripe payment reconciliation")).toBeInTheDocument();
    expect(
      screen.getByText(/Audit and repair historical payments against Stripe truth/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run reconciliation preview" })).toBeInTheDocument();
  });

  it("fetches preview and displays metrics and records table", async () => {
    vi.mocked(platformApi.previewPlatformStripeReconciliation).mockResolvedValueOnce(
      mockPreviewResponse,
    );

    render(<StripePaymentReconciliation canEdit={false} organizationId="org_test" />);

    fireEvent.click(screen.getByRole("button", { name: "Run reconciliation preview" }));

    await waitFor(() => {
      expect(screen.getByText("Checked")).toBeInTheDocument();
    });

    const checkedMetric = screen.getByText("Checked").closest(".platform-reconciliation-metric");
    if (!(checkedMetric instanceof HTMLElement)) {
      throw new Error("Expected checked metric");
    }
    expect(within(checkedMetric).getByText("2")).toBeInTheDocument();

    const matchedMetric = screen
      .getByText("Already matched")
      .closest(".platform-reconciliation-metric");
    if (!(matchedMetric instanceof HTMLElement)) {
      throw new Error("Expected matched metric");
    }
    expect(within(matchedMetric).getByText("1")).toBeInTheDocument();

    // Table rows (scoped to the table presentation; card markup duplicates content)
    const resultsTable = screen.getByRole("table");
    expect(within(resultsTable).getByText("pi_12345")).toBeInTheDocument();
    expect(within(resultsTable).getByText("Repair refund & fee")).toBeInTheDocument();
    expect(within(resultsTable).getByText("Matched")).toBeInTheDocument();

    // Notice that elevation is required when canEdit is false
    expect(screen.getByText(/Platform elevation required:/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Apply reconciliation repairs/ }),
    ).not.toBeInTheDocument();

    // Full scan: no truncation notice
    expect(
      screen.queryByText(/Only part of the payment history was scanned/),
    ).not.toBeInTheDocument();
  });

  it("warns when the preview covers only part of the payment history", async () => {
    vi.mocked(platformApi.previewPlatformStripeReconciliation).mockResolvedValueOnce({
      ...mockPreviewResponse,
      hasMore: true,
      nextCursor: { createdAt: "2026-02-15T12:00:00.000Z", paymentAttemptId: "attempt_2" },
    });

    render(<StripePaymentReconciliation canEdit={false} organizationId="org_test" />);

    fireEvent.click(screen.getByRole("button", { name: "Run reconciliation preview" }));

    await waitFor(() => {
      expect(
        screen.getByText(/More payment history is available on the next page/),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled();
  });

  it("pages with the preview cursor and applies exactly the visible page selection", async () => {
    const cursor = { createdAt: "2026-02-15T12:00:00.000Z", paymentAttemptId: "attempt_2" };
    const firstPage = {
      ...mockPreviewResponse,
      hasMore: true,
      nextCursor: cursor,
    };
    const firstRow = mockPreviewResponse.rows[0];
    if (!firstRow) throw new Error("Expected a reconciliation row");
    const secondPage = {
      ...mockPreviewResponse,
      hasMore: false,
      matchedCount: 0,
      nextCursor: null,
      repairableCount: 1,
      rows: [
        {
          ...firstRow,
          paymentAttemptId: "attempt_older",
          providerPaymentId: "pi_older",
          resourceId: "ticket_older",
        },
      ],
      scannedCount: 1,
    };
    vi.mocked(platformApi.previewPlatformStripeReconciliation)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValue(secondPage);
    vi.mocked(platformApi.applyPlatformStripeReconciliation).mockResolvedValueOnce({
      accountId: "acct_test",
      appliedCount: 1,
      failedCount: 0,
      feeBackfilledCount: 0,
      organizationId: "org_test",
      paidCount: 1,
      refundedCount: 0,
      requestId: "req_page_apply",
      results: [
        {
          actionsApplied: ["mark_paid"],
          providerPaymentId: "pi_older",
          status: "applied",
        },
      ],
      skippedCount: 0,
    });

    render(<StripePaymentReconciliation canEdit={true} organizationId="org_test" />);
    fireEvent.change(screen.getByLabelText("Only check payments since"), {
      target: { value: "2026-02-15" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run reconciliation preview" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(screen.getAllByText("pi_older").length).toBeGreaterThan(0);
    });
    expect(platformApi.previewPlatformStripeReconciliation).toHaveBeenNthCalledWith(2, "org_test", {
      cursor,
      since: "2026-02-15T00:00:00.000Z",
      snapshotAt: mockPreviewResponse.snapshotAt,
    });

    fireEvent.click(screen.getByRole("button", { name: "Apply reconciliation repairs (1)" }));
    fireEvent.change(screen.getByLabelText("Reason for applying reconciliation repairs"), {
      target: { value: "Repair an older Stripe-confirmed payment" },
    });
    const confirmButton = screen.getByRole("button", { name: "Apply reconciliation repairs" });
    const form = confirmButton.closest("form");
    if (!form) throw new Error("Expected apply form");
    fireEvent.submit(form);

    await waitFor(() => {
      expect(platformApi.applyPlatformStripeReconciliation).toHaveBeenCalledWith("org_test", {
        confirm: true,
        paymentAttemptIds: ["attempt_older"],
        reason: "Repair an older Stripe-confirmed payment",
        since: "2026-02-15T00:00:00.000Z",
        snapshotAt: mockPreviewResponse.snapshotAt,
      });
    });
  });

  it("allows applying repairs when elevated (canEdit is true)", async () => {
    vi.mocked(platformApi.previewPlatformStripeReconciliation).mockResolvedValue(
      mockPreviewResponse,
    );
    vi.mocked(platformApi.applyPlatformStripeReconciliation).mockResolvedValueOnce({
      accountId: "acct_test",
      appliedCount: 1,
      failedCount: 0,
      feeBackfilledCount: 1,
      organizationId: "org_test",
      paidCount: 0,
      refundedCount: 1,
      requestId: "req_apply_1",
      results: [
        {
          actionsApplied: ["mark_refunded", "backfill_fee"],
          message: "Repaired refund and fee",
          providerPaymentId: "pi_12345",
          status: "applied",
        },
      ],
      skippedCount: 0,
    });

    render(<StripePaymentReconciliation canEdit={true} organizationId="org_test" />);

    fireEvent.change(screen.getByLabelText("Only check payments since"), {
      target: { value: "2026-02-15" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Run reconciliation preview" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Apply reconciliation repairs (1)" }),
      ).toBeInTheDocument();
    });

    expect(platformApi.previewPlatformStripeReconciliation).toHaveBeenCalledWith("org_test", {
      since: "2026-02-15T00:00:00.000Z",
    });
    fireEvent.change(screen.getByLabelText("Only check payments since"), {
      target: { value: "2026-02-16" },
    });

    // Open dialog
    fireEvent.click(screen.getByRole("button", { name: "Apply reconciliation repairs (1)" }));

    expect(
      screen.getByRole("heading", { name: "Apply Stripe payment reconciliation repairs?" }),
    ).toBeInTheDocument();

    const reasonInput = screen.getByLabelText("Reason for applying reconciliation repairs");
    const confirmButton = screen.getByRole("button", { name: "Apply reconciliation repairs" });

    // Confirm button disabled when reason is empty or too short
    expect(confirmButton).toBeDisabled();

    fireEvent.change(reasonInput, { target: { value: "Reconcile 2026 concert refunds" } });
    expect(confirmButton).not.toBeDisabled();

    // Submit the form
    const applyForm = confirmButton.closest("form");
    if (!applyForm) {
      throw new Error("Expected apply form");
    }
    fireEvent.submit(applyForm);

    await waitFor(() => {
      expect(platformApi.applyPlatformStripeReconciliation).toHaveBeenCalledWith("org_test", {
        confirm: true,
        reason: "Reconcile 2026 concert refunds",
        paymentAttemptIds: ["attempt_1"],
        snapshotAt: mockPreviewResponse.snapshotAt,
        since: "2026-02-15T00:00:00.000Z",
      });
    });

    // Success message displayed
    await waitFor(() => {
      expect(
        screen.getByText(/Applied reconciliation repairs: 1 record updated/),
      ).toBeInTheDocument();
    });
  });

  it("labels successful pending ticket repairs and reports their count", async () => {
    const firstRow = mockPreviewResponse.rows[0];
    const matchedRow = mockPreviewResponse.rows[1];
    if (!firstRow || !matchedRow) throw new Error("Expected fixture reconciliation rows");
    vi.mocked(platformApi.previewPlatformStripeReconciliation).mockResolvedValue({
      ...mockPreviewResponse,
      repairableCount: 1,
      rows: [
        {
          ...firstRow,
          classification: "ticket_payment_status_mismatch",
          localPaymentAttemptStatus: "expired",
          localResourceStatus: "expired",
          manualReviewReason: null,
          proposedActions: ["mark_paid"],
        },
        matchedRow,
      ],
    });
    vi.mocked(platformApi.applyPlatformStripeReconciliation).mockResolvedValueOnce({
      accountId: "acct_test",
      appliedCount: 1,
      failedCount: 0,
      feeBackfilledCount: 0,
      organizationId: "org_test",
      paidCount: 1,
      refundedCount: 0,
      requestId: "req_paid_apply",
      results: [
        {
          actionsApplied: ["mark_paid"],
          providerPaymentId: "pi_12345",
          status: "applied",
        },
      ],
      skippedCount: 0,
    });

    render(<StripePaymentReconciliation canEdit={true} organizationId="org_test" />);
    fireEvent.click(screen.getByRole("button", { name: "Run reconciliation preview" }));

    await waitFor(() => {
      expect(screen.getAllByText("Restore paid ticket").length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply reconciliation repairs (1)" }));
    fireEvent.change(screen.getByLabelText("Reason for applying reconciliation repairs"), {
      target: { value: "Restore Stripe-confirmed tickets" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply reconciliation repairs" }));

    await waitFor(() => {
      expect(
        screen.getByText(/1 ticket restored, 0 refunds, 0 fees backfilled/),
      ).toBeInTheDocument();
    });
  });

  it("keeps cursor history intact when a Next page preview request fails", async () => {
    vi.mocked(platformApi.previewPlatformStripeReconciliation)
      .mockResolvedValueOnce({
        accountId: "acct_test",
        hasMore: true,
        manualReviewCount: 0,
        matchedCount: 1,
        nextCursor: { createdAt: "2026-01-01T00:00:00.000Z", paymentAttemptId: "pa_1" },
        organizationId: "org_test",
        repairableCount: 0,
        requestId: "req_p1",
        rows: [],
        scannedCount: 1,
        snapshotAt: "2026-01-02T00:00:00.000Z",
      })
      .mockRejectedValueOnce(new Error("Preview network error"));

    render(<StripePaymentReconciliation canEdit={false} organizationId="org_test" />);
    fireEvent.click(screen.getByRole("button", { name: "Run reconciliation preview" }));

    const nextButton = await screen.findByRole("button", { name: "Next page" });
    fireEvent.click(nextButton);

    await waitFor(() => {
      expect(
        screen.getByText(
          "Stripe payment reconciliation preview could not be loaded. Please try again.",
        ),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
  });

  describe("formatApplySuccessMessage", () => {
    it("formats singular counts correctly", () => {
      expect(
        formatApplySuccessMessage({
          appliedCount: 1,
          feeBackfilledCount: 1,
          paidCount: 1,
          refundedCount: 1,
        }),
      ).toBe(
        "Applied reconciliation repairs: 1 record updated (1 ticket restored, 1 refund, 1 fee backfilled).",
      );
    });

    it("formats plural and zero counts correctly", () => {
      expect(
        formatApplySuccessMessage({
          appliedCount: 3,
          feeBackfilledCount: 0,
          paidCount: 2,
          refundedCount: 1,
        }),
      ).toBe(
        "Applied reconciliation repairs: 3 records updated (2 tickets restored, 1 refund, 0 fees backfilled).",
      );
    });
  });
});
