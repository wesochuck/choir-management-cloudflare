import { getLastName } from "./name";

export interface TicketPriceInput {
  readonly advancePriceCents: number;
  readonly dayOfPriceCents: number;
  readonly now: Date;
  readonly startsAt: string;
  readonly timezone: string;
}

export interface TransactionFeeSettings {
  readonly fixedCents: number;
  readonly passFeeToDonor?: boolean;
  readonly percentage: number;
}

export type TicketDiscountType = "fixed" | "percentage";

export interface TicketDiscountInput {
  readonly discountType: TicketDiscountType;
  readonly discountValue: number;
  readonly donationAmountCents?: number;
  readonly quantity: number;
  readonly unitPriceCents: number;
}

export interface TicketOrderQuote extends TicketDiscountInput {
  readonly discountAmountCents: number;
  readonly discountedSubtotalCents: number;
  readonly donationAmountCents: number;
  readonly donationFeeCents: number;
  readonly feeCents: number;
  readonly originalSubtotalCents: number;
  readonly ticketFeeCents: number;
  readonly totalCents: number;
}

export const defaultTransactionFeeSettings = {
  fixedCents: 30,
  percentage: 2.9,
} as const;

export function normalizeDiscountCode(value: string): string {
  return value.trim().toLocaleUpperCase("en-US");
}

export function isValidTicketDiscountValue(
  discountType: TicketDiscountType,
  discountValue: number,
): boolean {
  if (!Number.isInteger(discountValue) || discountValue < 0) return false;
  return discountType === "percentage"
    ? discountValue >= 1 && discountValue <= 100
    : discountValue >= 0;
}

export function ticketOrderQuote(
  input: TicketDiscountInput,
  settings: TransactionFeeSettings = defaultTransactionFeeSettings,
): TicketOrderQuote {
  const originalSubtotalCents = input.unitPriceCents * input.quantity;
  const unitDiscountCents =
    input.discountType === "percentage"
      ? Math.floor((input.unitPriceCents * input.discountValue) / 100)
      : Math.min(input.unitPriceCents, input.discountValue);
  const rawDiscountCents = unitDiscountCents * input.quantity;
  const discountAmountCents = Math.min(originalSubtotalCents, Math.max(0, rawDiscountCents));
  const discountedSubtotalCents = Math.max(0, originalSubtotalCents - discountAmountCents);
  const donationAmountCents = Math.max(0, Math.trunc(input.donationAmountCents ?? 0));
  const ticketFeeCents = transactionProcessingFeeCents(discountedSubtotalCents, settings);
  const feeCents =
    donationAmountCents > 0 && settings.passFeeToDonor
      ? transactionProcessingFeeCents(discountedSubtotalCents + donationAmountCents, settings)
      : ticketFeeCents;
  const donationFeeCents = Math.max(0, feeCents - ticketFeeCents);
  return {
    ...input,
    discountAmountCents,
    discountedSubtotalCents,
    donationAmountCents,
    donationFeeCents,
    feeCents,
    originalSubtotalCents,
    ticketFeeCents,
    totalCents: discountedSubtotalCents + donationAmountCents + feeCents,
  };
}

function calendarDate(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: timezone,
    year: "numeric",
  }).format(value);
}

export function ticketUnitPriceCents(input: TicketPriceInput): number {
  const eventDate = new Date(input.startsAt);
  const isShowDay =
    calendarDate(input.now, input.timezone) === calendarDate(eventDate, input.timezone);
  return isShowDay ? input.dayOfPriceCents : input.advancePriceCents;
}

function providerProcessingFeeCents(
  chargeAmountCents: number,
  settings: TransactionFeeSettings,
): number {
  if (chargeAmountCents <= 0) return 0;
  // Convert the configured decimal percentage, including scientific notation, to an exact ratio.
  const [mantissa = "", exponent = "0"] = String(settings.percentage).split("e");
  const [whole = "", fraction = ""] = mantissa.split(".");
  const denominator = 100n * 10n ** BigInt(fraction.length - Number(exponent));
  const numerator = BigInt(whole + fraction) * BigInt(chargeAmountCents);
  return Number((numerator + denominator / 2n) / denominator) + settings.fixedCents;
}

export function transactionProcessingFeeCents(
  baseAmountCents: number,
  settings: TransactionFeeSettings = defaultTransactionFeeSettings,
): number {
  if (baseAmountCents <= 0) return 0;

  const rate = settings.percentage / 100;
  if (rate >= 1) {
    throw new RangeError("Processing-fee percentage must be less than 100% for fee pass-through.");
  }

  // Gross up the charge so the configured provider fee is paid by the payer
  // and the Organization still nets the full base amount. Start from the
  // algebraic estimate, then adjust in whole cents to match provider rounding.
  let chargeAmountCents = Math.max(
    baseAmountCents,
    Math.floor((baseAmountCents + settings.fixedCents) / (1 - rate)),
  );

  while (
    chargeAmountCents - providerProcessingFeeCents(chargeAmountCents, settings) <
    baseAmountCents
  ) {
    chargeAmountCents += 1;
  }

  while (chargeAmountCents > baseAmountCents) {
    const previousChargeCents = chargeAmountCents - 1;
    if (
      previousChargeCents - providerProcessingFeeCents(previousChargeCents, settings) <
      baseAmountCents
    ) {
      break;
    }
    chargeAmountCents = previousChargeCents;
  }

  return chargeAmountCents - baseAmountCents;
}

export function ticketProcessingFeeCents(
  unitPriceCents: number,
  quantity: number,
  settings: TransactionFeeSettings = defaultTransactionFeeSettings,
): number {
  return transactionProcessingFeeCents(unitPriceCents * quantity, settings);
}

export function remainingTicketCapacity(
  capacity: number | null,
  committedQuantity: number,
): number | null {
  return capacity === null ? null : Math.max(0, capacity - committedQuantity);
}

export function canTransitionTicketPurchase(
  current: "expired" | "paid" | "pending" | "refunded",
  next: "expired" | "paid" | "pending" | "refunded",
): boolean {
  return (
    current === next ||
    (current === "pending" && (next === "paid" || next === "expired")) ||
    (current === "expired" && next === "paid") ||
    (current === "paid" && next === "refunded")
  );
}

export interface TicketWillCallRow {
  readonly recipientName?: string | undefined;
  readonly amountPaidCents: number;
  readonly bundleId?: string | null;
  readonly buyerEmail: string;
  readonly buyerName: string;
  readonly createdAt: string;
  readonly id: string;
  readonly quantity: number;
  readonly status: "expired" | "paid" | "pending" | "refunded";
  readonly type?: "Bundle" | "Single" | "Standard";
}

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function renderTicketWillCallCsv(rows: readonly TicketWillCallRow[]): string {
  const header = [
    "Name",
    "Last Name",
    "Quantity",
    "Status",
    "Order #",
    "Paid",
    "Buyer Email",
    "Created",
    "Type",
    "ID",
  ];
  const prefixes = new Set<string>();
  const collisions = new Set<string>();
  for (const { id } of rows) {
    const prefix = id.slice(0, 8).toUpperCase();
    if (prefixes.has(prefix)) collisions.add(prefix);
    prefixes.add(prefix);
  }

  const entries = rows.flatMap((row) => {
    const prefix = row.id.slice(0, 8).toUpperCase();
    const orderNumber = "#" + (collisions.has(prefix) ? row.id : prefix);
    const recipient = row.recipientName?.trim();
    function entry(name: string, status: string, referenceOnly = false) {
      const lastName = getLastName(name);
      return {
        surname: lastName.toLowerCase(),
        name: name.trim().toLowerCase(),
        id: row.id,
        cells: [
          name,
          lastName,
          referenceOnly ? "" : row.quantity,
          status,
          orderNumber,
          referenceOnly ? "" : (row.amountPaidCents / 100).toFixed(2),
          row.buyerEmail,
          row.createdAt,
          row.type ?? (row.bundleId ? "Bundle" : "Single"),
          row.id,
        ],
      };
    }
    if (!recipient) return [entry(row.buyerName, row.status === "paid" ? "Paid" : row.status)];
    return [
      entry(row.buyerName, `Gift for ${recipient}`, true),
      entry(recipient, `Gift from ${row.buyerName}`),
    ];
  });
  entries.sort(
    (left, right) =>
      left.surname.localeCompare(right.surname) ||
      left.name.localeCompare(right.name) ||
      left.id.localeCompare(right.id),
  );
  return [header, ...entries.map(({ cells }) => cells)]
    .map((cells) => cells.map(csvCell).join(",") + "\r\n")
    .join("");
}

export function ticketWillCallFilename(eventTitle: string, eventId: string): string {
  const safeTitle = eventTitle
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 80);
  return `will-call-${safeTitle || eventId}.csv`;
}

export interface DoorWillCallRow {
  readonly bundleId?: string | null;
  readonly buyerName: string;
  readonly id: string;
  readonly quantity: number;
  readonly recipientName?: string | undefined;
  readonly status: "expired" | "paid" | "pending" | "refunded";
  readonly type?: "Bundle" | "Single";
}

export function renderDoorWillCallCsv(rows: readonly DoorWillCallRow[]): string {
  const header = ["Name", "Last Name", "Quantity", "Status", "Type"];
  const entries = rows.flatMap((row) => {
    const recipient = row.recipientName?.trim();
    const rowType = row.type ?? (row.bundleId ? "Bundle" : "Single");
    function entry(name: string, status: string, referenceOnly = false) {
      const lastName = getLastName(name);
      return {
        surname: lastName.toLowerCase(),
        name: name.trim().toLowerCase(),
        id: row.id,
        cells: [name, lastName, referenceOnly ? "" : row.quantity, status, rowType],
      };
    }
    if (!recipient) return [entry(row.buyerName, row.status === "paid" ? "Paid" : row.status)];
    return [
      entry(row.buyerName, `Gift for ${recipient}`, true),
      entry(recipient, `Gift from ${row.buyerName}`),
    ];
  });
  entries.sort(
    (left, right) =>
      left.surname.localeCompare(right.surname) ||
      left.name.localeCompare(right.name) ||
      left.id.localeCompare(right.id),
  );
  return [header, ...entries.map(({ cells }) => cells)]
    .map((cells) => cells.map(csvCell).join(",") + "\r\n")
    .join("");
}

export function doorWillCallFilename(eventTitle: string, eventId: string): string {
  const safeTitle = eventTitle
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 80);
  return `door-will-call-${safeTitle || eventId}.csv`;
}

export interface TicketCheckoutLineItemsInput {
  readonly discountedSubtotalCents: number;
  readonly donationAmountCents?: number;
  readonly donationProductName?: string;
  readonly feeCents: number;
  readonly productName: string;
  readonly quantity?: number;
}

export function ticketCheckoutLineItems({
  discountedSubtotalCents,
  donationAmountCents = 0,
  donationProductName,
  feeCents,
  productName,
  quantity = 1,
}: TicketCheckoutLineItemsInput): readonly {
  readonly productName: string;
  readonly productDescription?: string;
  readonly quantity: number;
  readonly unitAmountCents: number;
}[] {
  const resolvedQuantity = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  const lineItems = [];
  if (discountedSubtotalCents > 0) {
    if (discountedSubtotalCents % resolvedQuantity === 0) {
      lineItems.push({
        productName,
        quantity: resolvedQuantity,
        unitAmountCents: discountedSubtotalCents / resolvedQuantity,
      });
    } else {
      lineItems.push({
        productName: `${productName} (${String(resolvedQuantity)} tickets)`,
        quantity: 1,
        unitAmountCents: discountedSubtotalCents,
      });
    }
  } else if (donationAmountCents > 0) {
    lineItems.push({
      productName: `${productName} (Free)`,
      quantity: resolvedQuantity,
      unitAmountCents: 0,
    });
  }
  if (donationAmountCents > 0) {
    lineItems.push({
      productName: donationProductName ?? "Donation",
      productDescription: "Optional charitable contribution",
      quantity: 1,
      unitAmountCents: donationAmountCents,
    });
  }
  if (feeCents > 0) {
    lineItems.push({
      productName: "Processing fee",
      productDescription: "Covers payment processing costs",
      quantity: 1,
      unitAmountCents: feeCents,
    });
  }
  return lineItems;
}

export interface FinancialOrderInput {
  readonly amountPaidCents?: number;
  readonly checkoutMode?: "fake" | "free" | "stripe";
  readonly customerFeeCents?: number;
  readonly excludeProcessorFeeTracking?: boolean;
  readonly feeCents?: number;
  readonly processorFeeCents?: number | null;
  readonly status: "expired" | "paid" | "pending" | "refunded";
  readonly totalChargedCents?: number;
}

export interface PaymentFinancialSummary {
  readonly grossChargedCents: number;
  readonly refundCents: number;
  readonly customerFeeCents: number;
  readonly processorFeeCents: number;
  readonly netProceedsCents: number | null;
  readonly unreconciledProcessorFeeCount: number;
}

export function calculatePaymentFinancialSummary(
  orders: readonly FinancialOrderInput[],
): PaymentFinancialSummary {
  let grossChargedCents = 0;
  let refundCents = 0;
  let customerFeeCents = 0;
  let processorFeeCents = 0;
  let unreconciledProcessorFeeCount = 0;

  for (const order of orders) {
    if (order.status !== "paid" && order.status !== "refunded") {
      continue;
    }
    const chargeAmount = order.amountPaidCents ?? order.totalChargedCents ?? 0;
    const feeAmount = order.feeCents ?? order.customerFeeCents ?? 0;
    grossChargedCents += chargeAmount;
    customerFeeCents += feeAmount;

    if (order.status === "refunded") {
      refundCents += chargeAmount;
    }

    const isStripe =
      !order.excludeProcessorFeeTracking &&
      (order.checkoutMode === undefined || order.checkoutMode === "stripe");
    if (isStripe) {
      if (order.processorFeeCents !== null && order.processorFeeCents !== undefined) {
        processorFeeCents += order.processorFeeCents;
      } else {
        unreconciledProcessorFeeCount += 1;
      }
    }
  }

  const netProceedsCents =
    unreconciledProcessorFeeCount > 0 ? null : grossChargedCents - refundCents - processorFeeCents;

  return {
    customerFeeCents,
    grossChargedCents,
    netProceedsCents,
    processorFeeCents,
    refundCents,
    unreconciledProcessorFeeCount,
  };
}

export function ticketEventSaleEnd(event: {
  readonly type: string;
  readonly isArchived: boolean;
  readonly isCanceled: boolean;
  readonly isTicketingEnabled: boolean;
  readonly startsAt: string;
}): number | null {
  return event.type === "Performance" &&
    !event.isArchived &&
    !event.isCanceled &&
    event.isTicketingEnabled
    ? Date.parse(event.startsAt)
    : null;
}

export function ticketBundleSaleEnd(
  saleEndAt: string,
  eventSaleEnds: readonly (number | null)[],
): number | null {
  if (eventSaleEnds.length === 0) return null;
  let end = Date.parse(saleEndAt);
  for (const eventEnd of eventSaleEnds) {
    if (eventEnd === null) return null;
    end = Math.min(end, eventEnd);
  }
  return Number.isFinite(end) ? end : null;
}

/** Public bundle lists contain active bundles; exclude unrelated and ended sales. */
export function availableTicketBundlesForEvent<
  T extends { readonly eventIds: readonly string[]; readonly saleEndAt: string },
>(bundles: readonly T[], eventId: string, nowMs: number): T[] {
  return bundles.filter(
    (bundle) => bundle.eventIds.includes(eventId) && Date.parse(bundle.saleEndAt) > nowMs,
  );
}
