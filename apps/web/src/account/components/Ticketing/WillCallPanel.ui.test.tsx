import {
  organizationEventSchema,
  organizationTicketOrderSchema,
  type OrganizationEvent,
  type OrganizationTicketOrder,
} from "@choir/contracts";
import { calculatePaymentFinancialSummary, type PaymentFinancialSummary } from "@choir/domain";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  countPaidTicketsBySource,
  filterOrdersBySource,
  type WillCallSourceFilter,
} from "./shared";
import { WillCallPanel } from "./WillCallPanel";

const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const event: OrganizationEvent = organizationEventSchema.parse({
  callTime: "18:30",
  createdAt: "2026-07-01T00:00:00.000Z",
  details: "Autumn concert",
  endsAt: "2026-09-23T21:00:00.000Z",
  id: eventId,
  location: "Main Hall",
  rsvpDeadlineDate: "2026-09-20",
  rsvpDeadlinePassed: false,
  startsAt: "2026-09-23T19:00:00.000Z",
  title: "Autumn Concert",
  type: "Performance",
  updatedAt: "2026-07-01T00:00:00.000Z",
});

function ticketOrder(overrides: Partial<OrganizationTicketOrder>): OrganizationTicketOrder {
  return organizationTicketOrderSchema.parse({
    amountPaidCents: 2500,
    bundleId: null,
    bundleTitle: "",
    buyerEmail: "buyer@example.test",
    buyerName: "Paid Buyer",
    checkoutMode: "fake",
    createdAt: "2026-07-23T15:00:00.000Z",
    currency: "usd",
    discountAmountCents: 0,
    discountCode: null,
    discountType: null,
    discountValue: null,
    discountedSubtotalCents: 2500,
    eventId,
    eventStartsAt: "2026-09-23T19:00:00.000Z",
    eventTitle: "Autumn Concert",
    feeCents: 0,
    id: "11111111-2222-4333-8444-555555555555",
    includedEvents: [],
    location: "Main Hall",
    marketingOptIn: false,
    originalSubtotalCents: 2500,
    originalUnitPriceCents: 2500,
    providerPaymentId: "fake-payment",
    providerSessionId: "fake-session",
    quantity: 1,
    refundRequested: false,
    status: "paid",
    timezone: "America/New_York",
    unitPriceCents: 2500,
    updatedAt: "2026-07-23T15:00:00.000Z",
    venueAddress: "",
    venueName: "Main Hall",
    ...overrides,
  });
}

const refundedOrder = ticketOrder({
  buyerName: "Refunded Buyer",
  id: "22222222-3333-4444-8555-666666666666",
  status: "refunded",
});
const paidOrder = ticketOrder({});
const bundleOrder = ticketOrder({
  bundleId: "74e47064-75b9-47e9-97e6-c28f5430bee0",
  bundleTitle: "Season Pass",
  buyerName: "Bundle Buyer",
  id: "44444444-5555-4666-8777-888888888888",
});
const expiredOrder = ticketOrder({
  buyerName: "Expired Buyer",
  id: "77777777-8888-4999-8aaa-bbbbbbbbbbbb",
  status: "expired",
});
const expiredBundleOrder = ticketOrder({
  ...bundleOrder,
  buyerName: "Expired Bundle Buyer",
  id: "88888888-9999-4aaa-8bbb-cccccccccccc",
  status: "expired",
});
const pendingOrder = ticketOrder({
  buyerName: "Pending Buyer",
  id: "99999999-aaaa-4bbb-8ccc-dddddddddddd",
  status: "pending",
});
const refundRequestedOrder = ticketOrder({
  buyerName: "Requested Buyer",
  id: "33333333-4444-4555-8666-777777777777",
  refundRequested: true,
});

interface WillCallPanelTestOptions {
  readonly activeTab?: "willcall" | "bundles" | "orders" | "share" | "confirmation" | "discounts";
  readonly boxOfficeOnly?: boolean;
  readonly clearDiscountCodeFilter?: () => void;
  readonly discountCodeFilter?: string | null;
  readonly navigate?: (href: string) => void;
  readonly refund?: (purchaseId: string) => Promise<void>;
  readonly resendConfirmation?: (purchaseId: string) => Promise<void>;
  readonly selectedPerformance?: OrganizationEvent | undefined;
  readonly selectedPerformanceId?: string;
  readonly showRefunded?: boolean;
  readonly sourceFilter?: WillCallSourceFilter;
}

function WillCallPanelHarness({
  orders,
  options,
  financialSummary,
}: {
  readonly orders: readonly OrganizationTicketOrder[];
  readonly options: WillCallPanelTestOptions;
  readonly financialSummary?: PaymentFinancialSummary | undefined;
}) {
  const [showRefunded, setShowRefunded] = useState(options.showRefunded ?? false);
  const [sourceFilter, setSourceFilter] = useState<WillCallSourceFilter>(
    options.sourceFilter ?? "all",
  );
  const selectedPerformance =
    "selectedPerformance" in options ? options.selectedPerformance : event;
  const sourceTicketCounts = countPaidTicketsBySource(orders);
  const sourceFilteredOrders = filterOrdersBySource(orders, sourceFilter);
  const paidOrders = sourceFilteredOrders.filter((order) => order.status === "paid");
  const paidTickets = paidOrders.reduce((total, order) => total + order.quantity, 0);
  const ticketCapacity = selectedPerformance?.ticketCapacity ?? null;
  const ticketSoldLabel =
    ticketCapacity === null
      ? String(paidTickets)
      : `${String(paidTickets)}/${String(ticketCapacity)}`;
  const resolvedSummary =
    financialSummary ?? calculatePaymentFinancialSummary(sourceFilteredOrders);
  return (
    <WillCallPanel
      activeTab={options.activeTab ?? "willcall"}
      boxOfficeOnly={options.boxOfficeOnly ?? false}
      busy={false}
      clearDiscountCodeFilter={options.clearDiscountCodeFilter ?? vi.fn()}
      discountCodeFilter={options.discountCodeFilter ?? null}
      financialSummary={resolvedSummary}
      lastOrderRefreshAt={new Date("2026-07-23T15:00:00.000Z")}
      navigate={options.navigate}
      performanceOrders={orders}
      refreshOrders={vi.fn(() => Promise.resolve())}
      refreshingOrders={false}
      refund={options.refund ?? vi.fn(() => Promise.resolve())}
      resendConfirmation={options.resendConfirmation ?? vi.fn(() => Promise.resolve())}
      selectedPerformance={selectedPerformance}
      selectedPerformanceId={options.selectedPerformanceId ?? eventId}
      setSelectedPerformanceId={vi.fn()}
      setShowRefunded={setShowRefunded}
      setSourceFilter={setSourceFilter}
      setWillCallSearch={vi.fn()}
      showRefunded={showRefunded}
      sourceFilter={sourceFilter}
      paidOrderCount={paidOrders.length}
      sourceFilteredOrderCount={sourceFilteredOrders.length}
      sourceTicketCounts={sourceTicketCounts}
      state={{ orders, status: "ready" }}
      ticketEvents={[event]}
      ticketSoldLabel={ticketSoldLabel}
      visibleOrders={sourceFilteredOrders}
      willCallSearch=""
    />
  );
}

function renderWillCallPanel(
  orders: readonly OrganizationTicketOrder[],
  options: WillCallPanelTestOptions = {},
  financialSummary?: PaymentFinancialSummary,
) {
  return render(
    <WillCallPanelHarness financialSummary={financialSummary} options={options} orders={orders} />,
  );
}

function getWillCallTable(): HTMLTableElement {
  const table = document.querySelector("table.data-table");
  if (!(table instanceof HTMLTableElement)) {
    throw new Error("Expected the will-call list to render the shared DataTable.");
  }
  return table;
}

describe("WillCallPanel refunded and expired orders", () => {
  it("shows the selected performance artwork and omits it when none is saved", () => {
    const view = renderWillCallPanel([], {
      selectedPerformance: { ...event, publicGraphicFileId: "poster-id" },
    });
    expect(screen.getByRole("img", { name: `Event artwork for ${event.title}` })).toHaveAttribute(
      "src",
      "/api/organization/files/poster-id",
    );
    view.unmount();
    renderWillCallPanel([]);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("hides refunded and expired purchases by default while retaining paid and pending orders", async () => {
    const user = userEvent.setup();
    renderWillCallPanel([
      paidOrder,
      refundedOrder,
      expiredOrder,
      expiredBundleOrder,
      pendingOrder,
      refundRequestedOrder,
    ]);

    const table = getWillCallTable();
    expect(within(table).queryByText("Refunded Buyer")).not.toBeInTheDocument();
    expect(within(table).queryByText("Expired Buyer")).not.toBeInTheDocument();
    expect(within(table).queryByText("Expired Bundle Buyer")).not.toBeInTheDocument();
    expect(within(table).getByText("Pending Buyer")).toBeInTheDocument();
    expect(within(table).getByText("Paid Buyer")).toBeInTheDocument();
    expect(within(table).getByText("Requested Buyer")).toBeInTheDocument();
    expect(within(table).getByText("Refund requested (simulation)")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Show refunded and expired" }));
    expect(within(table).getByText("Refunded Buyer")).toBeInTheDocument();
    expect(within(table).getByText("Refunded (simulation)")).toBeInTheDocument();
    expect(within(table).getByText("Expired Buyer")).toBeInTheDocument();
    expect(within(table).getByText("Expired Bundle Buyer")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Show refunded and expired" }));
    expect(within(table).queryByText("Refunded Buyer")).not.toBeInTheDocument();
    expect(within(table).queryByText("Expired Buyer")).not.toBeInTheDocument();
    expect(within(table).queryByText("Expired Bundle Buyer")).not.toBeInTheDocument();
  });

  it("shows a sortable Type column with Single and Bundle badges and bundle details on expand", async () => {
    const user = userEvent.setup();
    renderWillCallPanel([paidOrder, bundleOrder]);

    const table = getWillCallTable();
    expect(within(table).getByRole("columnheader", { name: /Type/ })).toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "Bundle" })).not.toBeInTheDocument();

    const bundleRow = within(table).getByText("Bundle Buyer").closest("tr");
    if (!(bundleRow instanceof HTMLTableRowElement)) {
      throw new Error("Expected the bundle buyer to be rendered in a table row.");
    }
    const bundlePill = within(bundleRow).getByText("Bundle");
    expect(bundlePill).toHaveAttribute("title", "Season Pass");
    await user.click(
      within(bundleRow).getByRole("button", { name: "Show details for Bundle Buyer" }),
    );
    expect(within(table).getByText("Season Pass")).toBeInTheDocument();
    expect(within(table).getByText("Bundle", { selector: "dt" })).toBeInTheDocument();

    const standaloneRow = within(table).getByText("Paid Buyer").closest("tr");
    if (!(standaloneRow instanceof HTMLTableRowElement)) {
      throw new Error("Expected the standalone buyer to be rendered in a table row.");
    }
    expect(within(standaloneRow).getByText("Single")).toBeInTheDocument();
    expect(within(standaloneRow).queryByText("Bundle")).not.toBeInTheDocument();
  });

  it("filters both summary metrics and the will-call list by ticket source", async () => {
    const user = userEvent.setup();
    const singleTwoTickets = ticketOrder({
      amountPaidCents: 3000,
      buyerName: "Single Buyer",
      id: "11111111-1111-4111-8111-111111111111",
      quantity: 2,
    });
    const bundleThreeTickets = ticketOrder({
      amountPaidCents: 9000,
      bundleId: "74e47064-75b9-47e9-97e6-c28f5430bee0",
      bundleTitle: "Season Pass",
      buyerName: "Bundle Buyer",
      id: "22222222-2222-4222-8222-222222222222",
      quantity: 3,
    });
    renderWillCallPanel([singleTwoTickets, bundleThreeTickets], {
      selectedPerformance: { ...event, ticketCapacity: 100 },
    });

    const sourceGroup = screen.getByRole("group", { name: "Ticket source" });
    const allButton = within(sourceGroup).getByRole("button", { name: /All sales/i });
    const singleButton = within(sourceGroup).getByRole("button", { name: /Single-concert/i });
    const bundleButton = within(sourceGroup).getByRole("button", { name: /Bundles/i });

    const grossCard = document.querySelector(".ticket-dashboard__metric--gross");
    const soldCard = document.querySelector(".ticket-dashboard__metric--sold");
    if (!(grossCard instanceof HTMLElement) || !(soldCard instanceof HTMLElement)) {
      throw new Error("Expected performance summary metric cards.");
    }

    expect(allButton).toHaveAttribute("aria-pressed", "true");
    expect(allButton).toHaveTextContent("(5)");
    expect(singleButton).toHaveTextContent("(2)");
    expect(bundleButton).toHaveTextContent("(3)");
    expect(soldCard).toHaveTextContent("5/100");
    expect(document.querySelector(".ticket-dashboard__order-count")).toHaveTextContent(
      "2 paid orders",
    );
    expect(within(soldCard).getByText("2 single · 3 bundle")).toBeInTheDocument();
    expect(within(grossCard).getByText("$120.00")).toBeInTheDocument();

    await user.click(singleButton);
    expect(singleButton).toHaveAttribute("aria-pressed", "true");
    expect(soldCard).toHaveTextContent("2/100");
    expect(document.querySelector(".ticket-dashboard__order-count")).toHaveTextContent(
      "1 paid order",
    );
    expect(within(soldCard).getByText("Single-concert sales only")).toBeInTheDocument();
    expect(within(grossCard).getByText("Single-concert charges")).toBeInTheDocument();
    expect(within(grossCard).getByText("$30.00")).toBeInTheDocument();
    expect(within(getWillCallTable()).getByText("Single Buyer")).toBeInTheDocument();
    expect(within(getWillCallTable()).queryByText("Bundle Buyer")).not.toBeInTheDocument();
    expect(screen.getByText(/Filtering by ticket source:/)).toBeInTheDocument();

    await user.click(bundleButton);
    expect(bundleButton).toHaveAttribute("aria-pressed", "true");
    expect(soldCard).toHaveTextContent("3/100");
    expect(document.querySelector(".ticket-dashboard__order-count")).toHaveTextContent(
      "1 paid order",
    );
    expect(within(soldCard).getByText("Bundle sales only")).toBeInTheDocument();
    expect(within(grossCard).getByText("Full bundle order charges")).toBeInTheDocument();
    expect(within(grossCard).getByText("$90.00")).toBeInTheDocument();
    expect(within(getWillCallTable()).getByText("Bundle Buyer")).toBeInTheDocument();
    expect(within(getWillCallTable()).queryByText("Single Buyer")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show all" }));
    expect(allButton).toHaveAttribute("aria-pressed", "true");
    expect(within(getWillCallTable()).getByText("Single Buyer")).toBeInTheDocument();
    expect(within(getWillCallTable()).getByText("Bundle Buyer")).toBeInTheDocument();
  });

  it("shows a dedicated empty state when a performance has orders but none match the selected ticket source", async () => {
    const user = userEvent.setup();
    renderWillCallPanel([paidOrder]);

    const sourceGroup = screen.getByRole("group", { name: "Ticket source" });
    await user.click(within(sourceGroup).getByRole("button", { name: /Bundles/i }));

    expect(screen.getByText("No bundle ticket orders for this selection.")).toBeInTheDocument();
    expect(screen.queryByText("No ticket orders yet.")).not.toBeInTheDocument();
  });

  it.each([refundedOrder, expiredOrder, expiredBundleOrder])(
    "distinguishes a hidden $status purchase from a performance with no orders",
    async (order) => {
      const user = userEvent.setup();
      renderWillCallPanel([order]);

      expect(
        screen.getByText("All matching ticket orders are refunded or expired."),
      ).toBeInTheDocument();
      expect(screen.queryByText("No ticket orders yet.")).not.toBeInTheDocument();
      await user.click(screen.getByRole("checkbox", { name: "Show refunded and expired" }));
      expect(within(getWillCallTable()).getByText(order.buyerName)).toBeInTheDocument();
      expect(
        screen.queryByText("All matching ticket orders are refunded or expired."),
      ).not.toBeInTheDocument();
    },
  );
});

describe("WillCallPanel discount codes", () => {
  it("shows the discount snapshot in expanded details", async () => {
    const user = userEvent.setup();
    const discountedOrder = ticketOrder({
      buyerEmail: "alexandria.montgomery@example.test",
      buyerName: "Discounted Buyer",
      discountAmountCents: 300,
      discountCode: "SPRING10",
      discountType: "percentage",
      discountValue: 10,
      id: "55555555-6666-4777-8888-999999999999",
    });
    renderWillCallPanel([discountedOrder, paidOrder]);

    const table = getWillCallTable();
    const discountedRow = within(table).getByText("Discounted Buyer").closest("tr");
    const regularRow = within(table).getByText("Paid Buyer").closest("tr");
    if (
      !(discountedRow instanceof HTMLTableRowElement) ||
      !(regularRow instanceof HTMLTableRowElement)
    ) {
      throw new Error("Expected both orders to be rendered in table rows.");
    }
    expect(within(table).queryByRole("columnheader", { name: /Discount code/ })).toBeNull();
    await user.click(
      within(discountedRow).getByRole("button", { name: "Show details for Discounted Buyer" }),
    );
    expect(within(table).getByText("SPRING10 · $3.00 off")).toBeInTheDocument();
    const emailValues = within(table).getAllByText("alexandria.montgomery@example.test");
    expect(emailValues.length).toBeGreaterThan(1);
    expect(emailValues[0]).toHaveClass("ticket-sales-table__email-value");
    expect(within(regularRow).queryByText("SPRING10")).not.toBeInTheDocument();
  });

  it("shows the active filter, reveals refunded confirmations, and clears it", async () => {
    const user = userEvent.setup();
    const clearDiscountCodeFilter = vi.fn();
    const refundedDiscountOrder = ticketOrder({
      buyerName: "Refunded Discount Buyer",
      discountCode: "SPRING10",
      id: "66666666-7777-4888-8999-aaaaaaaaaaaa",
      status: "refunded",
    });
    renderWillCallPanel([refundedDiscountOrder], {
      clearDiscountCodeFilter,
      discountCodeFilter: "SPRING10",
      showRefunded: true,
    });

    expect(screen.getByText("Filtering by discount code:")).toBeInTheDocument();
    const activeFilter = document.querySelector(".ticket-dashboard__active-filter");
    if (!(activeFilter instanceof HTMLElement)) {
      throw new Error("Expected the active discount filter indicator.");
    }
    expect(within(activeFilter).getByText("SPRING10", { exact: true })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Show refunded and expired" })).toBeChecked();
    expect(within(getWillCallTable()).getByText("Refunded Discount Buyer")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Show refunded and expired" }));
    expect(screen.getByRole("checkbox", { name: "Show refunded and expired" })).not.toBeChecked();
    expect(screen.queryByText("Refunded Discount Buyer")).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Show refunded and expired" }));
    expect(screen.getAllByText("Refunded Discount Buyer").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(clearDiscountCodeFilter).toHaveBeenCalledOnce();
  });
});

function getMetricCard(modifier: string): HTMLElement {
  const card = document.querySelector(`.ticket-dashboard__metric--${modifier}`);
  if (!(card instanceof HTMLElement)) {
    throw new Error(`Expected metric card with modifier --${modifier}`);
  }
  return card;
}

describe("WillCallPanel financial KPI cards and fee reconciliation", () => {
  it("renders the summary and mobile fee breakdown with reconciled Stripe fees", () => {
    const reconciledPaidOrder = ticketOrder({
      amountPaidCents: 2600,
      checkoutMode: "stripe",
      feeCents: 100,
      processorFeeCents: 105,
      status: "paid",
    });

    renderWillCallPanel([reconciledPaidOrder]);

    // 1. Tickets sold
    const soldCard = getMetricCard("sold");
    expect(within(soldCard).getByText("Tickets sold")).toBeInTheDocument();

    // 2. Gross charged
    const grossCard = getMetricCard("gross");
    expect(within(grossCard).getByText("Gross charged")).toBeInTheDocument();
    expect(within(grossCard).getByText("$26.00")).toBeInTheDocument();

    // 3. Refunds
    const refundsCard = getMetricCard("refunds");
    expect(within(refundsCard).getByText("Refunds")).toBeInTheDocument();
    expect(within(refundsCard).getByText("$0.00")).toBeInTheDocument();

    // 4. Customer fees collected
    const feesCard = getMetricCard("fees");
    expect(within(feesCard).getByText("Customer fees collected")).toBeInTheDocument();
    expect(within(feesCard).getByText("$1.00")).toBeInTheDocument();

    // 5. Stripe fees
    const processorCard = getMetricCard("processor-fees");
    expect(within(processorCard).getByText("Stripe fees")).toBeInTheDocument();
    expect(within(processorCard).getByText("-$1.05")).toBeInTheDocument();

    // 6. Net proceeds: $26.00 - $0 - $1.05 = $24.95
    const netCard = getMetricCard("net");
    expect(within(netCard).getByText("Net proceeds")).toBeInTheDocument();
    expect(within(netCard).getByText("$24.95")).toBeInTheDocument();

    const cards = [soldCard, grossCard, refundsCard, feesCard, processorCard, netCard];
    for (const card of cards) {
      expect(card.querySelector(".summary-card__label")).not.toBeNull();
      expect(card.querySelector("strong")).not.toBeNull();
      expect(card.querySelector("small")).not.toBeNull();
    }

    // Helper text
    expect(
      screen.getByText(
        "Gross charged includes customer fees. Stripe retains its processing fees on refunded orders.",
      ),
    ).toBeInTheDocument();
  });

  it("shows negative net proceeds equal to retained Stripe fee for fully refunded orders", () => {
    const fullyRefundedOrder = ticketOrder({
      amountPaidCents: 5000,
      checkoutMode: "stripe",
      feeCents: 0,
      processorFeeCents: 175,
      status: "refunded",
    });

    renderWillCallPanel([fullyRefundedOrder]);
    expect(document.querySelector(".ticket-dashboard__order-count")).toHaveTextContent(
      "0 paid orders",
    );

    const grossCard = getMetricCard("gross");
    expect(within(grossCard).getByText("$50.00")).toBeInTheDocument();

    const refundsCard = getMetricCard("refunds");
    expect(within(refundsCard).getByText("-$50.00")).toBeInTheDocument();

    const processorCard = getMetricCard("processor-fees");
    expect(within(processorCard).getByText("-$1.75")).toBeInTheDocument();

    const netCard = getMetricCard("net");
    expect(within(netCard).getByText("-$1.75")).toBeInTheDocument();
  });

  it("shows Pending for fees and net proceeds with helper text when fees are unreconciled", () => {
    const unreconciledOrder = ticketOrder({
      amountPaidCents: 3000,
      checkoutMode: "stripe",
      feeCents: 0,
      processorFeeCents: null,
      status: "paid",
    });

    renderWillCallPanel([unreconciledOrder]);

    const processorCard = getMetricCard("processor-fees");
    expect(within(processorCard).getByText("Pending")).toBeInTheDocument();

    const netCard = getMetricCard("net");
    expect(within(netCard).getByText("Pending")).toBeInTheDocument();

    expect(screen.getByText("Stripe fee reconciliation pending")).toBeInTheDocument();
    expect(screen.getByText("Pending Stripe fees")).toBeInTheDocument();
  });

  it("shows Pending for Stripe fees when there are mixed reconciled and unreconciled orders", () => {
    const reconciledOrder = ticketOrder({
      amountPaidCents: 2500,
      checkoutMode: "stripe",
      feeCents: 0,
      id: "55555555-6666-4777-8888-999999999999",
      processorFeeCents: 175,
      status: "paid",
    });
    const unreconciledOrder = ticketOrder({
      amountPaidCents: 3000,
      checkoutMode: "stripe",
      feeCents: 0,
      id: "66666666-7777-4888-8999-000000000000",
      processorFeeCents: null,
      status: "paid",
    });

    renderWillCallPanel([reconciledOrder, unreconciledOrder]);

    const processorCard = getMetricCard("processor-fees");
    // Unreconciled takes precedence: Pending rather than misleading partial -$1.75
    expect(within(processorCard).getByText("Pending")).toBeInTheDocument();

    const netCard = getMetricCard("net");
    expect(within(netCard).getByText("Pending")).toBeInTheDocument();

    expect(screen.getByText("Stripe fee reconciliation pending")).toBeInTheDocument();
    expect(screen.getByText("Pending Stripe fees")).toBeInTheDocument();
  });
});

describe("WillCallPanel edit ticket settings navigation", () => {
  it("renders Edit ticket settings link when a specific performance is selected", () => {
    renderWillCallPanel([], {
      selectedPerformance: event,
      selectedPerformanceId: eventId,
    });

    const link = screen.getByRole("link", { name: /Edit ticket settings/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute(
      "href",
      `/admin/events?eventId=${eventId}&section=tickets&returnTo=%2Fadmin%2Ftickets%3FeventId%3D${eventId}`,
    );
    expect(
      screen.getByText("Edit the selected performance's ticket capacity and pricing."),
    ).toBeInTheDocument();
  });

  it("does not render Edit ticket settings link when all performances are selected", () => {
    renderWillCallPanel([], {
      selectedPerformance: undefined,
      selectedPerformanceId: "all",
    });

    expect(screen.queryByRole("link", { name: /Edit ticket settings/i })).not.toBeInTheDocument();
    expect(
      screen.queryByText("Edit the selected performance's ticket capacity and pricing."),
    ).not.toBeInTheDocument();
  });

  it("preserves a non-default tab in the returnTo URL", () => {
    renderWillCallPanel([], {
      activeTab: "discounts",
      selectedPerformance: event,
      selectedPerformanceId: eventId,
    });

    const link = screen.getByRole("link", { name: /Edit ticket settings/i });
    expect(link).toHaveAttribute(
      "href",
      `/admin/events?eventId=${eventId}&section=tickets&returnTo=%2Fadmin%2Ftickets%3FeventId%3D${eventId}%26tab%3Ddiscounts`,
    );
  });

  it("calls navigate when Edit ticket settings link is clicked", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();

    renderWillCallPanel([], {
      navigate,
      selectedPerformance: event,
      selectedPerformanceId: eventId,
    });

    const link = screen.getByRole("link", { name: /Edit ticket settings/i });
    await user.click(link);

    expect(navigate).toHaveBeenCalledWith(
      `/admin/events?eventId=${eventId}&section=tickets&returnTo=%2Fadmin%2Ftickets%3FeventId%3D${eventId}`,
    );
  });
});

describe("WillCallPanel refund confirmation dialog", () => {
  it("opens modal confirmation dialog before refunding and honors cancel", async () => {
    const user = userEvent.setup();
    const refundMock = vi.fn(() => Promise.resolve());
    renderWillCallPanel([paidOrder], { refund: refundMock });

    const table = getWillCallTable();
    await user.click(within(table).getByRole("button", { name: "Show details for Paid Buyer" }));
    const refundButton = within(table).getByRole("button", { name: "Refund order" });
    await user.click(refundButton);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("Refund ticket order?")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Refund \$25\.00 to Paid Buyer for Autumn Concert\?/),
    ).toBeInTheDocument();

    const cancelButton = within(dialog).getByRole("button", { name: "Cancel" });
    await user.click(cancelButton);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(refundMock).not.toHaveBeenCalled();
  });

  it("calls refund when confirmed in modal dialog", async () => {
    const user = userEvent.setup();
    const refundMock = vi.fn(() => Promise.resolve());
    renderWillCallPanel([paidOrder], { refund: refundMock });

    const table = getWillCallTable();
    await user.click(within(table).getByRole("button", { name: "Show details for Paid Buyer" }));
    const refundButton = within(table).getByRole("button", { name: "Refund order" });
    await user.click(refundButton);
    const dialog = screen.getByRole("dialog");
    const confirmButton = within(dialog).getByRole("button", { name: "Refund order" });
    await user.click(confirmButton);

    expect(refundMock).toHaveBeenCalledWith(paidOrder.id);
  });

  it("keeps Resend in the row and reveals Refund in expanded details", async () => {
    const user = userEvent.setup();
    renderWillCallPanel([paidOrder]);
    const actionsCell = screen
      .getAllByRole("cell")
      .find((cell) => cell.classList.contains("data-table__cell--actions"));
    expect(actionsCell).toBeDefined();
    const actionWrapper = actionsCell?.querySelector(".form-actions");
    expect(actionWrapper instanceof HTMLElement).toBe(true);
    if (!(actionWrapper instanceof HTMLElement)) {
      throw new Error("Expected actionWrapper to be an HTMLElement");
    }
    expect(within(actionWrapper).getByRole("button", { name: "Resend" })).toBeInTheDocument();
    expect(within(actionWrapper).getByRole("button", { name: "Resend" })).toHaveClass(
      "text-button",
    );
    expect(within(actionWrapper).queryByRole("button", { name: "Refund order" })).toBeNull();

    const table = getWillCallTable();
    await user.click(within(table).getByText("Paid Buyer").closest("tr") ?? table);
    const disclosureButton = within(table).getByRole("button", {
      name: "Hide details for Paid Buyer",
    });
    expect(disclosureButton).toHaveAttribute("aria-expanded", "true");
    await user.click(within(actionWrapper).getByRole("button", { name: "Resend" }));
    expect(disclosureButton).toHaveAttribute("aria-expanded", "true");
    expect(within(table).getByRole("button", { name: "Refund order" })).toBeInTheDocument();
  });

  it("renders the Download will-call CSV link for a selected performance and omits it for all performances", () => {
    const { unmount } = renderWillCallPanel([paidOrder], {
      selectedPerformance: event,
      selectedPerformanceId: eventId,
    });
    const exportLink = screen.getByRole("link", { name: "Download will-call CSV" });
    expect(exportLink).toBeInTheDocument();
    expect(exportLink).toHaveAttribute(
      "href",
      `/api/organization/tickets/will-call?eventId=${encodeURIComponent(eventId)}`,
    );

    unmount();

    renderWillCallPanel([paidOrder], {
      selectedPerformance: undefined,
      selectedPerformanceId: "all",
    });
    expect(screen.queryByRole("link", { name: "Download will-call CSV" })).not.toBeInTheDocument();
  });
});

describe("WillCallPanel gift recipients", () => {
  it("shows the gift recipient's email under their name in expanded details", async () => {
    const user = userEvent.setup();
    const giftOrder = ticketOrder({
      buyerName: "Wes Buyer2",
      giftMode: "email",
      id: "55555555-6666-4777-8888-999999999999",
      recipientEmail: "recipient@example.test",
      recipientName: "Wes Gift2",
    });
    const namelessGiftOrder = ticketOrder({
      buyerName: "Share Buyer",
      giftMode: "share",
      id: "66666666-7777-4888-8999-aaaaaaaaaaaa",
      recipientName: "   ",
    });

    renderWillCallPanel([giftOrder, namelessGiftOrder, paidOrder]);

    const table = getWillCallTable();
    expect(within(table).getByText("Gift for Wes Gift2")).toBeInTheDocument();
    expect(within(table).getByText("Gift for Wes Gift2")).toHaveAttribute(
      "title",
      "Gift for Wes Gift2",
    );
    expect(within(table).queryByText("recipient@example.test")).not.toBeInTheDocument();
    expect(within(table).getAllByText(/^Gift for\b/)).toHaveLength(1);
    expect(within(table).getAllByText("Gift")).toHaveLength(2);

    await user.click(within(table).getByRole("button", { name: "Show details for Wes Buyer2" }));
    const recipient = within(table).getByText("Gift recipient", { exact: true }).parentElement;
    expect(recipient?.querySelectorAll("dd")[0]).toHaveTextContent("Wes Gift2");
    expect(recipient?.querySelectorAll("dd")[1]).toHaveTextContent("recipient@example.test");
    expect(
      within(table).getByText("Buyer email", { exact: true }).nextElementSibling,
    ).toHaveTextContent(giftOrder.buyerEmail);

    await user.click(within(table).getByRole("button", { name: "Show details for Share Buyer" }));
    expect(within(table).queryByText("Gift recipient", { exact: true })).not.toBeInTheDocument();
  });

  it("shows will-call, revenue metrics, CSV export, and resend while hiding refunds and edit settings in Box Office mode", async () => {
    const user = userEvent.setup();
    const resendConfirmation = vi.fn(() => Promise.resolve());
    renderWillCallPanel([paidOrder], { boxOfficeOnly: true, resendConfirmation });

    expect(screen.getByText("Gross charged")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download will-call CSV" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Edit ticket settings/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("Search ticket buyers, confirm payment status, and resend confirmations."),
    ).toBeInTheDocument();

    const table = getWillCallTable();
    await user.click(within(table).getByRole("button", { name: "Show details for Paid Buyer" }));
    expect(screen.queryByRole("button", { name: "Refund order" })).not.toBeInTheDocument();

    const [resendButton] = within(table).getAllByRole("button", { name: "Resend" });
    expect(resendButton).toBeDefined();
    if (resendButton) await user.click(resendButton);
    expect(resendConfirmation).toHaveBeenCalledWith(paidOrder.id);
  });
});
