import type { DonationRecord } from "@choir/contracts";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DonationHistoryTab } from "./DonationHistoryTab";

const DONATION_IDS = {
  alma: "00000000-0000-4000-8000-000000000001",
  bea: "00000000-0000-4000-8000-000000000002",
  zoe: "00000000-0000-4000-8000-000000000003",
  paidPending: "00000000-0000-4000-8000-000000000004",
  paidSent: "00000000-0000-4000-8000-000000000005",
  refundedPending: "00000000-0000-4000-8000-000000000006",
  refundedSent: "00000000-0000-4000-8000-000000000007",
} as const;

function makeDonation(
  overrides: Partial<DonationRecord> & Pick<DonationRecord, "buyerName" | "createdAt" | "id">,
): DonationRecord {
  const { buyerName, createdAt, id, ...optionalOverrides } = overrides;
  return {
    amountCents: 2_500,
    anonymous: false,
    artworkFileId: null,
    artworkFileName: null,
    artworkInstructions: null,
    artworkStatus: "not_applicable",
    artworkUploadedAt: null,
    buyerEmail: `${buyerName.toLocaleLowerCase().replaceAll(" ", ".")}@example.org`,
    buyerName,
    createdAt,
    expiredAt: null,
    feeCents: 0,
    id,
    includesProgramAd: false,
    marketingConsent: false,
    patronId: null,
    paymentMethod: "stripe",
    paymentReference: "",
    processorFeeCents: null,
    processorFeeReconciledAt: null,
    providerBalanceTransactionId: null,
    refundRequested: false,
    selectedLevelId: null,
    selectedLevelName: null,
    sponsorName: null,
    status: "paid",
    thankYouSentAt: null,
    tributeName: "",
    tributeNotifyEmail: "",
    tributeType: "none",
    updatedAt: createdAt,
    ...optionalOverrides,
  };
}

const SORTING_DONATIONS: readonly DonationRecord[] = [
  makeDonation({
    amountCents: 10_000,
    buyerName: "Zoe Zodiac",
    createdAt: "2026-04-10T12:00:00.000Z",
    id: DONATION_IDS.zoe,
    paymentMethod: "stripe",
    refundRequested: true,
    status: "paid",
    thankYouSentAt: "2026-04-20T12:00:00.000Z",
    tributeName: "Zoe",
    tributeType: "honor",
  }),
  makeDonation({
    amountCents: 100,
    buyerName: "Bea Baker",
    createdAt: "2026-04-01T12:00:00.000Z",
    id: DONATION_IDS.bea,
    paymentMethod: "check",
    status: "refunded",
    tributeName: "Bea",
    tributeType: "memory",
  }),
  makeDonation({
    amountCents: 5_000,
    buyerName: "Alma Archer",
    createdAt: "2026-05-03T12:00:00.000Z",
    id: DONATION_IDS.alma,
    paymentMethod: "cash",
    thankYouSentAt: "2026-04-10T12:00:00.000Z",
  }),
];

interface DonationHistoryHarnessProps {
  readonly busy: boolean;
  readonly donations: readonly DonationRecord[];
  readonly onOpenManualModal: () => void;
  readonly onRefresh: () => Promise<void>;
  readonly onRefund: (donationId: string) => Promise<void>;
  readonly onUpdateThankYou: (donationId: string, sent: boolean) => Promise<void>;
}

function DonationHistoryHarness({
  busy,
  donations: initialDonations,
  onOpenManualModal,
  onRefresh,
  onRefund,
  onUpdateThankYou,
}: DonationHistoryHarnessProps) {
  const [donations, setDonations] = useState(initialDonations);
  const [refundId, setRefundId] = useState<string | null>(null);

  async function refund(donationId: string): Promise<void> {
    await onRefund(donationId);
    setDonations((current) =>
      current.map((donation) =>
        donation.id === donationId
          ? { ...donation, refundRequested: false, status: "refunded" }
          : donation,
      ),
    );
    setRefundId(null);
  }

  async function updateThankYou(donationId: string, sent: boolean): Promise<void> {
    await onUpdateThankYou(donationId, sent);
    setDonations((current) =>
      current.map((donation) =>
        donation.id === donationId
          ? { ...donation, thankYouSentAt: sent ? "2026-06-01T12:00:00.000Z" : null }
          : donation,
      ),
    );
  }

  return (
    <DonationHistoryTab
      busy={busy}
      donationState={{ donations, status: "ready" }}
      onOpenManualModal={onOpenManualModal}
      onRefresh={onRefresh}
      refreshing={false}
      refund={refund}
      refundId={refundId}
      setRefundId={setRefundId}
      timezone="UTC"
      exportTimezone="America/New_York"
      updateThankYou={updateThankYou}
    />
  );
}

interface RenderHistoryOptions {
  readonly busy?: boolean;
  readonly donations?: readonly DonationRecord[];
  readonly onRefresh?: () => Promise<void>;
  readonly onRefund?: (donationId: string) => Promise<void>;
  readonly onUpdateThankYou?: (donationId: string, sent: boolean) => Promise<void>;
}

function renderHistory(options: RenderHistoryOptions = {}) {
  const props: DonationHistoryHarnessProps = {
    busy: options.busy ?? false,
    donations: options.donations ?? SORTING_DONATIONS,
    onOpenManualModal: vi.fn(),
    onRefresh: options.onRefresh ?? vi.fn((): Promise<void> => Promise.resolve()),
    onRefund: options.onRefund ?? vi.fn((): Promise<void> => Promise.resolve()),
    onUpdateThankYou: options.onUpdateThankYou ?? vi.fn((): Promise<void> => Promise.resolve()),
  };
  const view = render(<DonationHistoryHarness {...props} />);
  return { ...view, props };
}

function getDonationTable(container: HTMLElement = document.body): HTMLTableElement {
  const table = container.querySelector("table.data-table");
  if (!(table instanceof HTMLTableElement)) {
    throw new Error("Expected the donations register to render the shared DataTable.");
  }
  return table;
}

function donorNames(table: HTMLTableElement): string[] {
  return Array.from(table.querySelectorAll("tbody tr")).map((row) => {
    const name = row.querySelector("td:first-child strong");
    if (!name) throw new Error("Expected each donation row to render its donor name.");
    return name.textContent;
  });
}

function rowForDonor(table: HTMLTableElement, donorName: string): HTMLTableRowElement {
  const row = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr")).find(
    (candidate) => candidate.querySelector("td:first-child strong")?.textContent === donorName,
  );
  if (!row) throw new Error(`Expected a donation row for ${donorName}.`);
  return row;
}

function cardForDonor(cards: HTMLElement, donorName: string): HTMLElement {
  const card = within(cards).getByText(donorName).closest<HTMLElement>(".data-table-card");
  if (!card) throw new Error(`Expected a donation card for ${donorName}.`);
  return card;
}

describe("DonationHistoryTab DataTable", () => {
  it("renders standard columns, newest donations first, and mobile cards", async () => {
    const user = userEvent.setup();
    const { props } = renderHistory();

    const table = getDonationTable();
    expect(table).toHaveClass("data-table");
    expect(table).not.toHaveClass("table--actions");
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac"]);
    expect(
      within(table).getByRole("button", { name: "Sort by Date" }).closest("th"),
    ).toHaveAttribute("aria-sort", "descending");

    for (const header of [
      "Donor",
      "Amount",
      "Payment method",
      "Tribute",
      "Status",
      "Thank-you",
      "Date",
    ]) {
      expect(within(table).getByRole("button", { name: `Sort by ${header}` })).toBeInTheDocument();
    }
    expect(within(table).getByRole("columnheader", { name: "Actions" })).toBeInTheDocument();
    expect(
      within(table).queryByRole("button", { name: "Sort by Actions" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Sort by")).not.toBeInTheDocument();

    const exportLink = screen.getByRole("link", { name: "Export CSV" });
    expect(exportLink).toHaveAttribute("download", "donations.csv");
    exportLink.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
      },
      { once: true },
    );
    await user.click(exportLink);
    expect(exportLink.getAttribute("download")).toMatch(
      /^donations_[0-9]{4}-[A-Z][a-z]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}-(AM|PM)-E[DS]T\.csv$/,
    );
    expect(exportLink.getAttribute("href")).toContain("data:text/csv");
    expect(decodeURIComponent(exportLink.getAttribute("href") ?? "").trimEnd()).toMatch(
      /"Export created at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} (?:AM|PM) E[DS]T \(America\/New_York\)"$/,
    );
    await user.click(screen.getByRole("checkbox", { name: "Show refunded" }));
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac", "Bea Baker"]);
    await user.click(screen.getByRole("button", { name: "Refresh status" }));
    await user.click(screen.getByRole("button", { name: "Record donation" }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
    expect(props.onOpenManualModal).toHaveBeenCalledTimes(1);

    const cards = document.querySelector(".data-table-cards");
    expect(cards).not.toBeNull();
    if (!(cards instanceof HTMLElement)) return;
    for (const label of [
      "Donor",
      "Amount",
      "Payment",
      "Tribute",
      "Status",
      "Thank-you",
      "Date",
      "Actions",
    ]) {
      expect(within(cards).getAllByText(label, { exact: true }).length).toBeGreaterThan(0);
    }
    expect(within(cards).getByRole("button", { name: "Refund" })).toBeInTheDocument();
  });

  it("sorts each data column and keeps filtering and the shown count independent of sorting", async () => {
    const user = userEvent.setup();
    renderHistory();
    const table = getDonationTable();
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac"]);
    await user.click(screen.getByRole("checkbox", { name: "Show refunded" }));
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac", "Bea Baker"]);

    const ascendingOrders: Readonly<Record<string, readonly string[]>> = {
      Amount: ["Bea Baker", "Alma Archer", "Zoe Zodiac"],
      Donor: ["Alma Archer", "Bea Baker", "Zoe Zodiac"],
      "Payment method": ["Alma Archer", "Bea Baker", "Zoe Zodiac"],
      Status: ["Alma Archer", "Zoe Zodiac", "Bea Baker"],
      "Thank-you": ["Bea Baker", "Alma Archer", "Zoe Zodiac"],
      Tribute: ["Zoe Zodiac", "Bea Baker", "Alma Archer"],
    };

    for (const [header, expectedNames] of Object.entries(ascendingOrders)) {
      await user.click(within(table).getByRole("button", { name: `Sort by ${header}` }));
      expect(donorNames(table)).toEqual(expectedNames);
      expect(
        within(table)
          .getByRole("button", { name: `Sort by ${header}` })
          .closest("th"),
      ).toHaveAttribute("aria-sort", "ascending");
    }

    const dateSort = within(table).getByRole("button", { name: "Sort by Date" });
    await user.click(dateSort);
    expect(dateSort.closest("th")).toHaveAttribute("aria-sort", "ascending");
    expect(donorNames(table)).toEqual(["Bea Baker", "Zoe Zodiac", "Alma Archer"]);
    await user.click(dateSort);
    expect(dateSort.closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac", "Bea Baker"]);

    const search = screen.getByRole("searchbox", { name: "Search" });
    await user.type(search, "bea.baker");
    expect(screen.getByText("1 shown")).toBeInTheDocument();
    expect(donorNames(table)).toEqual(["Bea Baker"]);
    await user.clear(search);

    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-04-01" } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-04-10" } });
    expect(screen.getByText("2 shown")).toBeInTheDocument();
    expect(donorNames(table)).toEqual(["Zoe Zodiac", "Bea Baker"]);

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "sent");
    expect(screen.getByText("1 shown")).toBeInTheDocument();
    expect(donorNames(table)).toEqual(["Zoe Zodiac"]);

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "all");
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "" } });
    await user.selectOptions(screen.getByLabelText("Payment source"), "manual");
    expect(screen.getByText("2 shown")).toBeInTheDocument();
    await user.click(within(table).getByRole("button", { name: "Sort by Amount" }));
    expect(screen.getByText("2 shown")).toBeInTheDocument();
    expect(donorNames(table)).toEqual(["Bea Baker", "Alma Archer"]);
  });

  it("preserves anonymous email privacy in desktop and card presentations", () => {
    const anonymousDonation = makeDonation({
      anonymous: true,
      buyerEmail: "private-donor@example.org",
      buyerName: "Private Donor",
      createdAt: "2026-06-01T12:00:00.000Z",
      id: DONATION_IDS.alma,
      paymentReference: "check 122",
    });
    renderHistory({ donations: [anonymousDonation] });

    const table = getDonationTable();
    const cards = document.querySelector(".data-table-cards");
    expect(within(table).getByText("Anonymous")).toBeInTheDocument();
    expect(within(table).queryByText("private-donor@example.org")).not.toBeInTheDocument();
    expect(within(table).getByText("check 122")).toBeInTheDocument();
    expect(cards).not.toBeNull();
    if (!(cards instanceof HTMLElement)) return;
    expect(within(cards).getByText("Anonymous")).toBeInTheDocument();
    expect(within(cards).queryByText("private-donor@example.org")).not.toBeInTheDocument();
    expect(within(cards).getByText("check 122")).toBeInTheDocument();
  });

  it("keeps thank-you and refund actions reachable, guarded, and tied to their donation IDs", async () => {
    const user = userEvent.setup();
    const thankYouUpdateGate = { finish: (): void => undefined };
    let thankYouUpdateCount = 0;
    const onUpdateThankYou = vi.fn(() => {
      thankYouUpdateCount += 1;
      if (thankYouUpdateCount === 1) {
        return new Promise<void>((resolve) => {
          thankYouUpdateGate.finish = resolve;
        });
      }
      return Promise.resolve();
    });
    const onRefund = vi.fn((): Promise<void> => Promise.resolve());
    const rows = [
      makeDonation({
        buyerName: "Zoe Zodiac",
        createdAt: "2026-05-03T12:00:00.000Z",
        id: DONATION_IDS.zoe,
      }),
      makeDonation({
        buyerName: "Bea Baker",
        createdAt: "2026-04-10T12:00:00.000Z",
        id: DONATION_IDS.bea,
        refundRequested: true,
        status: "paid",
        thankYouSentAt: "2026-04-15T12:00:00.000Z",
      }),
      makeDonation({
        buyerName: "Alma Archer",
        createdAt: "2026-04-01T12:00:00.000Z",
        id: DONATION_IDS.alma,
        status: "refunded",
      }),
    ];
    const view = renderHistory({ donations: rows, onRefund, onUpdateThankYou });
    const table = getDonationTable();
    const zoeRow = within(table)
      .getAllByRole("row")
      .find((row) => within(row).queryByText("Zoe Zodiac"));
    expect(zoeRow).toBeDefined();
    if (!zoeRow) return;

    const markSent = within(zoeRow).getByRole("button", { name: "Mark sent" });
    await user.click(markSent);
    expect(onUpdateThankYou).toHaveBeenCalledWith(DONATION_IDS.zoe, true);
    expect(markSent).toBeDisabled();
    thankYouUpdateGate.finish();
    await waitFor(() => expect(within(zoeRow).getByRole("button", { name: "Undo" })).toBeEnabled());
    await user.click(within(zoeRow).getByRole("button", { name: "Undo" }));
    expect(onUpdateThankYou).toHaveBeenLastCalledWith(DONATION_IDS.zoe, false);

    expect(within(table).getAllByRole("button", { name: "Refund" })).toHaveLength(1);
    await user.click(within(zoeRow).getByRole("button", { name: "Refund" }));
    expect(within(zoeRow).getByText("Refund this donation?")).toBeInTheDocument();
    expect(within(zoeRow).getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    view.rerender(<DonationHistoryHarness {...view.props} busy />);
    const busyTable = getDonationTable();
    const busyZoeRow = within(busyTable)
      .getAllByRole("row")
      .find((row) => within(row).queryByText("Zoe Zodiac"));
    expect(busyZoeRow).toBeDefined();
    if (!busyZoeRow) return;
    expect(within(busyZoeRow).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(within(busyZoeRow).getByRole("button", { name: "Refunding…" })).toBeDisabled();

    view.rerender(<DonationHistoryHarness {...view.props} />);
    const readyTable = getDonationTable();
    const readyZoeRow = within(readyTable)
      .getAllByRole("row")
      .find((row) => within(row).queryByText("Zoe Zodiac"));
    expect(readyZoeRow).toBeDefined();
    if (!readyZoeRow) return;
    await user.click(within(readyZoeRow).getByRole("button", { name: "Cancel" }));
    expect(within(readyZoeRow).getByRole("button", { name: "Refund" })).toBeInTheDocument();
    await user.click(within(readyZoeRow).getByRole("button", { name: "Refund" }));
    await user.click(within(readyZoeRow).getByRole("button", { name: "Confirm refund" }));
    expect(onRefund).toHaveBeenCalledWith(DONATION_IDS.zoe);
    await waitFor(() => {
      expect(within(getDonationTable()).queryAllByRole("button", { name: "Refund" })).toHaveLength(
        0,
      );
      expect(within(getDonationTable()).queryByText("Zoe Zodiac")).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole("checkbox", { name: "Show refunded" }));
    const refundedZoeRow = rowForDonor(getDonationTable(), "Zoe Zodiac");
    expect(within(refundedZoeRow).getByText("Refunded")).toBeInTheDocument();
    expect(
      within(refundedZoeRow).queryByRole("button", { name: "Refund" }),
    ).not.toBeInTheDocument();
  });

  it("keeps refunded thank-you state non-actionable across filters and mobile cards", async () => {
    const user = userEvent.setup();
    const onUpdateThankYou = vi.fn((): Promise<void> => Promise.resolve());
    const donations = [
      makeDonation({
        buyerName: "Paid Pending Donor",
        createdAt: "2026-05-04T12:00:00.000Z",
        id: DONATION_IDS.paidPending,
      }),
      makeDonation({
        buyerName: "Paid Sent Donor",
        createdAt: "2026-05-03T12:00:00.000Z",
        id: DONATION_IDS.paidSent,
        thankYouSentAt: "2026-04-15T12:00:00.000Z",
      }),
      makeDonation({
        buyerName: "Refunded Pending Donor",
        createdAt: "2026-05-02T12:00:00.000Z",
        id: DONATION_IDS.refundedPending,
        status: "refunded",
      }),
      makeDonation({
        buyerName: "Refunded Sent Donor",
        createdAt: "2026-05-01T12:00:00.000Z",
        id: DONATION_IDS.refundedSent,
        status: "refunded",
        thankYouSentAt: "2026-04-16T12:00:00.000Z",
      }),
    ];
    const { props } = renderHistory({ donations, onUpdateThankYou });
    const table = getDonationTable();
    expect(donorNames(table)).toEqual(["Paid Pending Donor", "Paid Sent Donor"]);
    await user.click(screen.getByRole("checkbox", { name: "Show refunded" }));

    expect(
      within(rowForDonor(table, "Paid Pending Donor")).getByText("Pending"),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Paid Pending Donor")).getByRole("button", { name: "Mark sent" }),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Paid Sent Donor")).getByText(/Sent .*2026/),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Paid Sent Donor")).getByRole("button", { name: "Undo" }),
    ).toBeInTheDocument();

    const refundedPendingRow = rowForDonor(table, "Refunded Pending Donor");
    expect(within(refundedPendingRow).getByText("Not applicable")).toBeInTheDocument();
    expect(
      within(refundedPendingRow).queryByRole("button", { name: "Mark sent", hidden: true }),
    ).not.toBeInTheDocument();

    const refundedSentRow = rowForDonor(table, "Refunded Sent Donor");
    expect(within(refundedSentRow).getByText(/Sent .*2026/)).toBeInTheDocument();
    expect(within(refundedSentRow).getByRole("button", { name: "Undo" })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "sent");
    expect(screen.getByText("2 shown")).toBeInTheDocument();
    expect(donorNames(table)).toEqual(["Paid Sent Donor", "Refunded Sent Donor"]);

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "pending");
    expect(screen.getByText("1 shown")).toBeInTheDocument();
    expect(donorNames(table)).toEqual(["Paid Pending Donor"]);

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "all");
    const cards = document.querySelector(".data-table-cards");
    expect(cards).not.toBeNull();
    if (!(cards instanceof HTMLElement)) return;

    const refundedPendingCard = cardForDonor(cards, "Refunded Pending Donor");
    expect(within(refundedPendingCard).getByText("Not applicable")).toBeInTheDocument();
    expect(
      within(refundedPendingCard).queryByRole("button", { name: "Mark sent", hidden: true }),
    ).not.toBeInTheDocument();
    const refundedSentCard = cardForDonor(cards, "Refunded Sent Donor");
    expect(within(refundedSentCard).getByText(/Sent .*2026/)).toBeInTheDocument();
    expect(
      within(refundedSentCard).getByRole("button", { name: "Undo", hidden: true }),
    ).toBeInTheDocument();

    await user.click(
      within(rowForDonor(getDonationTable(), "Refunded Sent Donor")).getByRole("button", {
        name: "Undo",
      }),
    );
    expect(onUpdateThankYou).toHaveBeenCalledWith(DONATION_IDS.refundedSent, false);
    await waitFor(() => {
      const updatedTable = getDonationTable();
      const updatedRow = rowForDonor(updatedTable, "Refunded Sent Donor");
      expect(within(updatedRow).getByText("Not applicable")).toBeInTheDocument();
      expect(
        within(updatedRow).queryByRole("button", { name: "Mark sent", hidden: true }),
      ).not.toBeInTheDocument();
    });

    const updatedCards = document.querySelector(".data-table-cards");
    expect(updatedCards).not.toBeNull();
    if (!(updatedCards instanceof HTMLElement)) return;
    const updatedRefundedSentCard = cardForDonor(updatedCards, "Refunded Sent Donor");
    expect(within(updatedRefundedSentCard).getByText("Not applicable")).toBeInTheDocument();
    expect(
      within(updatedRefundedSentCard).queryByRole("button", { name: "Mark sent", hidden: true }),
    ).not.toBeInTheDocument();
    expect(props.onUpdateThankYou).toHaveBeenCalledTimes(1);
  });

  it("uses distinct empty messages for a new register and a filtered result", async () => {
    const user = userEvent.setup();
    const emptyView = renderHistory({ donations: [] });
    expect(screen.getByText("No donations recorded yet.")).toBeInTheDocument();
    expect(screen.getByText("0 shown")).toBeInTheDocument();
    expect(document.querySelector("table.data-table")).not.toBeInTheDocument();

    emptyView.unmount();
    renderHistory();
    await user.type(screen.getByRole("searchbox", { name: "Search" }), "no matching donor");
    expect(screen.getByText("No donations match these filters.")).toBeInTheDocument();
    expect(screen.getByText("0 shown")).toBeInTheDocument();
    expect(document.querySelector("table.data-table")).not.toBeInTheDocument();
  });

  it("composes the refunded toggle with other filters while preserving totals and the full export", async () => {
    const user = userEvent.setup();
    renderHistory();

    const table = getDonationTable();
    const toggle = screen.getByRole("checkbox", { name: "Show refunded" });
    expect(toggle).not.toBeChecked();
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac"]);
    const exportLink = screen.getByRole("link", { name: "Export CSV" });
    exportLink.addEventListener("click", (event) => {
      event.preventDefault();
    });
    async function exportedRows() {
      await user.click(exportLink);
      const csv = decodeURIComponent(exportLink.getAttribute("href")?.split(",", 2)[1] ?? "");
      return csv.trimEnd().split("\r\n").slice(0, -1);
    }
    const originalRows = await exportedRows();
    const summary = Array.from(
      document.querySelectorAll(".donation-dashboard__metrics .summary-card"),
    ).map((card) => card.textContent);

    await user.click(toggle);
    expect(donorNames(table)).toEqual(["Alma Archer", "Zoe Zodiac", "Bea Baker"]);
    expect(await exportedRows()).toEqual(originalRows);
    expect(originalRows.join("\n")).toContain("Bea Baker");

    await user.selectOptions(screen.getByLabelText("Payment source"), "manual");
    expect(donorNames(table)).toEqual(["Alma Archer", "Bea Baker"]);
    await user.type(screen.getByRole("searchbox", { name: "Search" }), "Bea");
    expect(donorNames(table)).toEqual(["Bea Baker"]);
    await user.click(toggle);
    expect(
      screen.getByText("All donations matching these filters are refunded."),
    ).toBeInTheDocument();
    expect(screen.getByText("0 shown")).toBeInTheDocument();
    expect(await exportedRows()).toEqual(originalRows);
    expect(
      Array.from(document.querySelectorAll(".donation-dashboard__metrics .summary-card")).map(
        (card) => card.textContent,
      ),
    ).toEqual(summary);
  });

  it("surfaces emailed thank-you delivery states, filters emailed vs manual, and runs bulk send", async () => {
    const user = userEvent.setup();
    const onSendBulk = vi.fn(() => Promise.resolve());
    const onSendEmail = vi.fn(() => Promise.resolve());

    const donations: readonly DonationRecord[] = [
      makeDonation({
        buyerEmail: "pending@example.org",
        buyerName: "Pending With Email",
        createdAt: "2026-05-05T12:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000011",
        status: "paid",
        thankYouSentAt: null,
      }),
      makeDonation({
        buyerEmail: "",
        buyerName: "Pending No Email",
        createdAt: "2026-05-04T12:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000012",
        paymentMethod: "cash",
        status: "paid",
        thankYouSentAt: null,
      }),
      makeDonation({
        buyerEmail: "delivered@example.org",
        buyerName: "Delivered Donor",
        createdAt: "2026-05-03T12:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000013",
        status: "paid",
        thankYouEmailProviderStatus: "delivered",
        thankYouEmailStatus: "sent",
        thankYouMethod: "email",
        thankYouSentAt: "2026-05-03T15:00:00.000Z",
      }),
      makeDonation({
        buyerEmail: "bounced@example.org",
        buyerName: "Bounced Donor",
        createdAt: "2026-05-02T12:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000014",
        status: "paid",
        thankYouEmailFailureDetail: "Mailbox does not exist",
        thankYouEmailProviderStatus: "bounced",
        thankYouEmailStatus: "sent",
        thankYouMethod: "email",
        thankYouSentAt: "2026-05-02T15:00:00.000Z",
      }),
      makeDonation({
        buyerEmail: "manual@example.org",
        buyerName: "Manual Card Donor",
        createdAt: "2026-05-01T12:00:00.000Z",
        id: "00000000-0000-4000-8000-000000000015",
        status: "paid",
        thankYouMethod: "manual",
        thankYouSentAt: "2026-05-01T15:00:00.000Z",
      }),
    ];

    render(
      <DonationHistoryTab
        busy={false}
        donationState={{ donations, status: "ready" }}
        onOpenManualModal={vi.fn()}
        onRefresh={vi.fn(() => Promise.resolve())}
        onSendBulkThankYouEmails={onSendBulk}
        onSendThankYouEmail={onSendEmail}
        refreshing={false}
        refund={vi.fn(() => Promise.resolve())}
        refundId={null}
        setRefundId={vi.fn()}
        timezone="UTC"
        exportTimezone="America/New_York"
        updateThankYou={vi.fn(() => Promise.resolve())}
      />,
    );

    const table = getDonationTable();
    expect(
      within(rowForDonor(table, "Pending With Email")).getByRole("button", { name: "Send email" }),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Pending No Email")).getByText("No email"),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Delivered Donor")).getByText(/^Delivered .*2026/),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Bounced Donor")).getByText("Email bounced"),
    ).toBeInTheDocument();
    expect(
      within(rowForDonor(table, "Bounced Donor")).getByRole("button", { name: "Retry email" }),
    ).toBeInTheDocument();

    // Filter emailed vs manual
    await user.selectOptions(screen.getByLabelText("Thank-you status"), "emailed");
    expect(donorNames(table)).toEqual(["Delivered Donor", "Bounced Donor"]);

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "manual");
    expect(donorNames(table)).toEqual(["Manual Card Donor"]);

    await user.selectOptions(screen.getByLabelText("Thank-you status"), "all");

    // Bulk email pending button shows only the 1 eligible donor with email
    await user.click(screen.getByRole("button", { name: "Email pending (1)" }));
    const dialog = await screen.findByRole("dialog", { name: "Email pending donation thank-yous" });
    expect(within(dialog).getByText(/1 pending donation has no email address/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Send 1 thank-you email" }));
    expect(onSendBulk).toHaveBeenCalledWith(["00000000-0000-4000-8000-000000000011"]);
  });

  it("renders afterSummary below donation summary KPIs and keeps it visible while loading or errored", () => {
    const baseProps = {
      afterSummary: <section aria-label="Publication review">Publication review body</section>,
      busy: false,
      onOpenManualModal: vi.fn(),
      onRefresh: vi.fn(() => Promise.resolve()),
      refreshing: false,
      refund: vi.fn(() => Promise.resolve()),
      refundId: null,
      setRefundId: vi.fn(),
      timezone: "UTC",
      exportTimezone: "America/New_York",
      updateThankYou: vi.fn(() => Promise.resolve()),
    };

    const { rerender } = render(
      <DonationHistoryTab {...baseProps} donationState={{ status: "loading" }} />,
    );
    expect(screen.getByRole("region", { name: "Publication review" })).toBeInTheDocument();
    expect(screen.getByText("Loading donations…")).toBeInTheDocument();

    rerender(<DonationHistoryTab {...baseProps} donationState={{ status: "error" }} />);
    expect(screen.getByRole("region", { name: "Publication review" })).toBeInTheDocument();
    expect(screen.getByText("Donations could not be loaded.")).toBeInTheDocument();

    rerender(
      <DonationHistoryTab {...baseProps} donationState={{ donations: [], status: "ready" }} />,
    );
    const summary = screen.getByRole("group", { name: "Donation summary" });
    const review = screen.getByRole("region", { name: "Publication review" });
    const register = screen.getByRole("group", { name: "Donations register" });
    expect(summary.compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      review.compareDocumentPosition(register) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
