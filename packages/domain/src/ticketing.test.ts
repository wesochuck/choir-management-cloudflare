import { describe, expect, it } from "vitest";

import {
  calculatePaymentFinancialSummary,
  canTransitionTicketPurchase,
  doorWillCallFilename,
  isValidTicketDiscountValue,
  normalizeDiscountCode,
  remainingTicketCapacity,
  renderDoorWillCallCsv,
  renderTicketWillCallCsv,
  ticketWillCallFilename,
  ticketCheckoutLineItems,
  ticketProcessingFeeCents,
  ticketOrderQuote,
  transactionProcessingFeeCents,
  ticketUnitPriceCents,
} from "./ticketing";

describe("ticketing rules", () => {
  it("describes customer-paid ticket and bundle processing fees and omits zero-fee rows", () => {
    const ticket = ticketCheckoutLineItems({
      discountedSubtotalCents: 2_500,
      feeCents: 106,
      productName: "Spring Concert ticket",
    });
    expect(ticket).toEqual([
      { productName: "Spring Concert ticket", quantity: 1, unitAmountCents: 2_500 },
      {
        productName: "Processing fee",
        productDescription: "Covers payment processing costs",
        quantity: 1,
        unitAmountCents: 106,
      },
    ]);
    expect(
      ticketCheckoutLineItems({
        discountedSubtotalCents: 6_000,
        feeCents: 204,
        productName: "Season bundle",
      }),
    ).toEqual([
      { productName: "Season bundle", quantity: 1, unitAmountCents: 6_000 },
      {
        productName: "Processing fee",
        productDescription: "Covers payment processing costs",
        quantity: 1,
        unitAmountCents: 204,
      },
    ]);
    expect(
      ticketCheckoutLineItems({
        discountedSubtotalCents: 2_500,
        feeCents: 0,
        productName: "Spring Concert ticket",
      }),
    ).toEqual([{ productName: "Spring Concert ticket", quantity: 1, unitAmountCents: 2_500 }]);
  });

  it("normalizes discount codes and validates whole percentage values", () => {
    expect(normalizeDiscountCode("  spring-25 ")).toBe("SPRING-25");
    expect(isValidTicketDiscountValue("percentage", 1)).toBe(true);
    expect(isValidTicketDiscountValue("percentage", 100)).toBe(true);
    expect(isValidTicketDiscountValue("percentage", 0)).toBe(false);
    expect(isValidTicketDiscountValue("percentage", 25.5)).toBe(false);
    expect(isValidTicketDiscountValue("fixed", 0)).toBe(true);
    expect(isValidTicketDiscountValue("fixed", -1)).toBe(false);
  });

  it("calculates fixed per-unit and percentage discounts with fees after discount", () => {
    expect(
      ticketOrderQuote({
        discountType: "fixed",
        discountValue: 200,
        quantity: 3,
        unitPriceCents: 1_000,
      }),
    ).toMatchObject({
      discountAmountCents: 600,
      discountedSubtotalCents: 2_400,
      feeCents: 103,
      originalSubtotalCents: 3_000,
      totalCents: 2_503,
    });
    expect(
      ticketOrderQuote({
        discountType: "percentage",
        discountValue: 100,
        quantity: 2,
        unitPriceCents: 1_000,
      }),
    ).toMatchObject({
      discountAmountCents: 2_000,
      discountedSubtotalCents: 0,
      feeCents: 0,
      totalCents: 0,
    });
  });

  it("rounds half-cent fees up before minimizing the gross charge", () => {
    for (const base of [455, 456, 457, 1427]) {
      const gross = base + transactionProcessingFeeCents(base);
      const net = (amount: number) => amount - Math.floor((amount * 29 + 500) / 1000) - 30;
      expect(net(gross)).toBe(base);
      expect(net(gross - 1)).toBeLessThan(base);
    }
  });
  it("uses the Organization-local show date for day-of pricing", () => {
    const common = {
      advancePriceCents: 2_000,
      dayOfPriceCents: 2_500,
      startsAt: "2026-12-20T23:00:00.000Z",
      timezone: "America/New_York",
    };
    expect(ticketUnitPriceCents({ ...common, now: new Date("2026-12-20T04:30:00.000Z") })).toBe(
      2_000,
    );
    expect(ticketUnitPriceCents({ ...common, now: new Date("2026-12-20T15:00:00.000Z") })).toBe(
      2_500,
    );
  });

  it("calculates the displayed processing fee and bounded remaining capacity", () => {
    expect(ticketProcessingFeeCents(2_000, 2)).toBe(150);
    expect(transactionProcessingFeeCents(2_000, { fixedCents: 25, percentage: 5 })).toBe(132);
    expect(transactionProcessingFeeCents(100)).toBe(34);
    expect(transactionProcessingFeeCents(2_500)).toBe(106);
    expect(transactionProcessingFeeCents(5_000)).toBe(180);
    expect(ticketProcessingFeeCents(0, 2)).toBe(0);
    for (const baseAmountCents of [1, 100, 999, 2_500, 5_000, 10_000]) {
      const feeCents = transactionProcessingFeeCents(baseAmountCents);
      const chargeCents = baseAmountCents + feeCents;
      const providerFeeCents = Math.round(chargeCents * 0.029) + 30;
      expect(chargeCents - providerFeeCents).toBeGreaterThanOrEqual(baseAmountCents);
      if (feeCents > 0) {
        const previousChargeCents = chargeCents - 1;
        const previousProviderFeeCents = Math.round(previousChargeCents * 0.029) + 30;
        expect(previousChargeCents - previousProviderFeeCents).toBeLessThan(baseAmountCents);
      }
    }
    expect(remainingTicketCapacity(100, 37)).toBe(63);
    expect(remainingTicketCapacity(10, 12)).toBe(0);
    expect(remainingTicketCapacity(null, 12)).toBeNull();
  });

  it("permits only forward checkout transitions", () => {
    expect(canTransitionTicketPurchase("pending", "paid")).toBe(true);
    expect(canTransitionTicketPurchase("pending", "expired")).toBe(true);
    expect(canTransitionTicketPurchase("expired", "paid")).toBe(true);
    expect(canTransitionTicketPurchase("paid", "refunded")).toBe(true);
    expect(canTransitionTicketPurchase("refunded", "paid")).toBe(false);
  });

  it("renders stable last-name-sorted will-call CSV with Last Name column without spreadsheet formulas", () => {
    const csv = renderTicketWillCallCsv([
      {
        amountPaidCents: 5000,
        buyerEmail: "=IMPORTXML(example.test)",
        buyerName: "=Danger Adams",
        createdAt: "2026-07-22T00:00:00.000Z",
        id: "order-b",
        recipientName: '=Guest "Alex" Clark',
        quantity: 2,
        status: "paid",
      },
      {
        amountPaidCents: 2500,
        buyerEmail: "zoe@example.test",
        buyerName: "Zoe Baker",
        createdAt: "2026-07-21T00:00:00.000Z",
        id: "order-a",
        recipientName: undefined,
        quantity: 1,
        status: "paid",
      },
      {
        amountPaidCents: 3000,
        bundleId: "bundle-season-pass",
        buyerEmail: "sarah@example.test",
        buyerName: "Sarah Van Dyke",
        createdAt: "2026-07-23T00:00:00.000Z",
        id: "order-c",
        quantity: 1,
        status: "paid",
      },
    ]);
    expect(csv.split("\r\n")).toEqual([
      '"Name","Last Name","Quantity","Status","Order #","Paid","Buyer Email","Created","Type","ID"',
      `"'=Danger Adams","Adams","","Gift for =Guest ""Alex"" Clark","#ORDER-B","","'=IMPORTXML(example.test)","2026-07-22T00:00:00.000Z","Single","order-b"`,
      '"Zoe Baker","Baker","1","Paid","#ORDER-A","25.00","zoe@example.test","2026-07-21T00:00:00.000Z","Single","order-a"',
      `"'=Guest ""Alex"" Clark","Clark","2","Gift from =Danger Adams","#ORDER-B","50.00","'=IMPORTXML(example.test)","2026-07-22T00:00:00.000Z","Single","order-b"`,
      '"Sarah Van Dyke","Van Dyke","1","Paid","#ORDER-C","30.00","sarah@example.test","2026-07-23T00:00:00.000Z","Bundle","order-c"',
      "",
    ]);
    expect(ticketWillCallFilename("Winter Concert!", "event-id")).toBe(
      "will-call-winter-concert.csv",
    );
  });

  it("distinguishes matching order prefixes and skips blank recipient references", () => {
    const order = {
      amountPaidCents: 2500,
      buyerEmail: "lee@example.test",
      buyerName: "Pat Lee",
      createdAt: "2026-07-21T00:00:00.000Z",
      quantity: 1,
      status: "paid" as const,
    };
    const csv = renderTicketWillCallCsv([
      { ...order, id: "12345678-a", recipientName: "   " },
      { ...order, id: "12345678-b", recipientName: "Jo Van Dyke", bundleId: "season" },
    ]);
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(4);
    expect(csv).toContain('"Pat Lee","Lee","1","Paid","#12345678-a","25.00"');
    expect(csv).toContain('"Pat Lee","Lee","","Gift for Jo Van Dyke","#12345678-b",""');
    expect(csv).toContain('"Jo Van Dyke","Van Dyke","1","Gift from Pat Lee","#12345678-b","25.00"');
  });

  it("renders redacted door will-call CSV with names and quantities only", () => {
    const csv = renderDoorWillCallCsv([
      {
        buyerName: "Zoe Baker",
        id: "order-a",
        quantity: 1,
        status: "paid",
      },
      {
        buyerName: "=Danger Adams",
        id: "order-b",
        quantity: 2,
        recipientName: '=Guest "Alex" Clark',
        status: "paid",
      },
      {
        bundleId: "season-pass",
        buyerName: "Sarah Van Dyke",
        id: "order-c",
        quantity: 3,
        status: "paid",
      },
    ]);
    expect(csv.split("\r\n")).toEqual([
      '"Name","Last Name","Quantity","Status","Type"',
      `"'=Danger Adams","Adams","","Gift for =Guest ""Alex"" Clark","Single"`,
      '"Zoe Baker","Baker","1","Paid","Single"',
      `"'=Guest ""Alex"" Clark","Clark","2","Gift from =Danger Adams","Single"`,
      '"Sarah Van Dyke","Van Dyke","3","Paid","Bundle"',
      "",
    ]);
    expect(csv).not.toContain("@");
    expect(csv).not.toContain("order-a");
    expect(doorWillCallFilename("Winter Concert!", "event-id")).toBe(
      "door-will-call-winter-concert.csv",
    );
  });

  describe("calculatePaymentFinancialSummary", () => {
    it("summarizes a paid Stripe order with reconciled processor fee", () => {
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 10_300,
          checkoutMode: "stripe",
          feeCents: 300,
          processorFeeCents: 320,
          status: "paid",
        },
      ]);
      expect(summary).toEqual({
        customerFeeCents: 300,
        grossChargedCents: 10_300,
        netProceedsCents: 9_980,
        processorFeeCents: 320,
        refundCents: 0,
        unreconciledProcessorFeeCount: 0,
      });
    });

    it("summarizes a fully refunded Stripe order showing negative net equal to retained Stripe fee", () => {
      // Amount charged: $103.00, customer fee: $3.00, Stripe fee: $3.20, refunded: $103.00
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 10_300,
          checkoutMode: "stripe",
          feeCents: 300,
          processorFeeCents: 320,
          status: "refunded",
        },
      ]);
      expect(summary).toEqual({
        customerFeeCents: 300,
        grossChargedCents: 10_300,
        netProceedsCents: -320,
        processorFeeCents: 320,
        refundCents: 10_300,
        unreconciledProcessorFeeCount: 0,
      });
    });

    it("summarizes a mixture of paid and refunded Stripe orders", () => {
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 10_300,
          checkoutMode: "stripe",
          feeCents: 300,
          processorFeeCents: 320,
          status: "paid",
        },
        {
          amountPaidCents: 5_150,
          checkoutMode: "stripe",
          feeCents: 150,
          processorFeeCents: 180,
          status: "refunded",
        },
      ]);
      expect(summary).toEqual({
        customerFeeCents: 450,
        grossChargedCents: 15_450,
        netProceedsCents: 10_300 - 0 - 320 + (5_150 - 5_150 - 180), // 9980 - 180 = 9800
        processorFeeCents: 500,
        refundCents: 5_150,
        unreconciledProcessorFeeCount: 0,
      });
    });

    it("withholds net proceeds when unreconciled Stripe fee is pending", () => {
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 10_300,
          checkoutMode: "stripe",
          feeCents: 300,
          processorFeeCents: null,
          status: "paid",
        },
      ]);
      expect(summary.unreconciledProcessorFeeCount).toBe(1);
      expect(summary.netProceedsCents).toBeNull();
      expect(summary.grossChargedCents).toBe(10_300);
      expect(summary.customerFeeCents).toBe(300);
    });

    it("does not add artificial Stripe fee or mark unreconciled for fake and free checkouts", () => {
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 2_500,
          checkoutMode: "fake",
          feeCents: 100,
          processorFeeCents: null,
          status: "paid",
        },
        {
          amountPaidCents: 0,
          checkoutMode: "free",
          feeCents: 0,
          processorFeeCents: null,
          status: "paid",
        },
      ]);
      expect(summary).toEqual({
        customerFeeCents: 100,
        grossChargedCents: 2_500,
        netProceedsCents: 2_500,
        processorFeeCents: 0,
        refundCents: 0,
        unreconciledProcessorFeeCount: 0,
      });
    });

    it("ignores pending and expired orders in financial totals", () => {
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 5_000,
          checkoutMode: "stripe",
          feeCents: 150,
          processorFeeCents: null,
          status: "pending",
        },
        {
          amountPaidCents: 5_000,
          checkoutMode: "stripe",
          feeCents: 150,
          processorFeeCents: null,
          status: "expired",
        },
        {
          amountPaidCents: 5_000,
          checkoutMode: "stripe",
          feeCents: 150,
          processorFeeCents: 175,
          status: "paid",
        },
      ]);
      expect(summary).toEqual({
        customerFeeCents: 150,
        grossChargedCents: 5_000,
        netProceedsCents: 4_825,
        processorFeeCents: 175,
        refundCents: 0,
        unreconciledProcessorFeeCount: 0,
      });
    });

    it("excludes ticket-linked donations from unreconciled processor fee tracking", () => {
      const summary = calculatePaymentFinancialSummary([
        {
          amountPaidCents: 1_000,
          checkoutMode: "stripe",
          excludeProcessorFeeTracking: true,
          feeCents: 0,
          processorFeeCents: null,
          status: "paid",
        },
      ]);
      expect(summary).toEqual({
        customerFeeCents: 0,
        grossChargedCents: 1_000,
        netProceedsCents: 1_000,
        processorFeeCents: 0,
        refundCents: 0,
        unreconciledProcessorFeeCount: 0,
      });
    });
  });

  describe("checkout add-on donations", () => {
    it("absorbs donation processing fee when passFeeToDonor is false", () => {
      const quote = ticketOrderQuote(
        {
          discountType: "fixed",
          discountValue: 0,
          donationAmountCents: 1_000,
          quantity: 2,
          unitPriceCents: 2_000,
        },
        { fixedCents: 30, passFeeToDonor: false, percentage: 2.9 },
      );
      expect(quote.discountedSubtotalCents).toBe(4_000);
      expect(quote.donationAmountCents).toBe(1_000);
      expect(quote.donationFeeCents).toBe(0);
      expect(quote.feeCents).toBe(quote.ticketFeeCents);
      expect(quote.totalCents).toBe(4_000 + 1_000 + quote.ticketFeeCents);
    });

    it("grosses up combined ticket + donation once when passFeeToDonor is true", () => {
      const settings = { fixedCents: 30, passFeeToDonor: true, percentage: 2.9 };
      const quote = ticketOrderQuote(
        {
          discountType: "fixed",
          discountValue: 0,
          donationAmountCents: 1_000,
          quantity: 2,
          unitPriceCents: 2_000,
        },
        settings,
      );
      expect(quote.donationFeeCents).toBeGreaterThan(0);
      expect(quote.feeCents).toBe(quote.ticketFeeCents + quote.donationFeeCents);
      // Combined fee should be strictly less than paying two separate $0.30 fixed fees.
      expect(quote.donationFeeCents).toBeLessThan(60);
      expect(quote.totalCents).toBe(4_000 + 1_000 + quote.feeCents);
    });

    it("supports free tickets paired with a donation", () => {
      const absorbed = ticketOrderQuote(
        {
          discountType: "percentage",
          discountValue: 100,
          donationAmountCents: 1_500,
          quantity: 2,
          unitPriceCents: 2_000,
        },
        { fixedCents: 30, passFeeToDonor: false, percentage: 2.9 },
      );
      expect(absorbed.discountedSubtotalCents).toBe(0);
      expect(absorbed.ticketFeeCents).toBe(0);
      expect(absorbed.donationFeeCents).toBe(0);
      expect(absorbed.totalCents).toBe(1_500);

      const passed = ticketOrderQuote(
        {
          discountType: "percentage",
          discountValue: 100,
          donationAmountCents: 1_500,
          quantity: 2,
          unitPriceCents: 2_000,
        },
        { fixedCents: 30, passFeeToDonor: true, percentage: 2.9 },
      );
      expect(passed.ticketFeeCents).toBe(0);
      expect(passed.donationFeeCents).toBeGreaterThan(0);
      expect(passed.feeCents).toBe(passed.donationFeeCents);
      expect(passed.totalCents).toBe(1_500 + passed.donationFeeCents);
    });

    it("builds Stripe line items for free and paid tickets with an add-on donation", () => {
      const freeWithDonation = ticketCheckoutLineItems({
        discountedSubtotalCents: 0,
        donationAmountCents: 1_000,
        donationProductName: "Donation to Seattle Chorus",
        feeCents: 0,
        productName: "Spring Concert ticket",
      });
      expect(freeWithDonation).toEqual([
        { productName: "Spring Concert ticket (Free)", quantity: 1, unitAmountCents: 0 },
        {
          productDescription: "Optional charitable contribution",
          productName: "Donation to Seattle Chorus",
          quantity: 1,
          unitAmountCents: 1_000,
        },
      ]);
    });

    it("rounds percentage discounts per ticket so discounted subtotals always divide evenly by quantity for Stripe line items", () => {
      // 15% of 1050 cents = 157.5 cents -> 157 cents off per ticket -> 893 cents/ticket * 3 = 2679 cents
      const quote = ticketOrderQuote({
        discountType: "percentage",
        discountValue: 15,
        quantity: 3,
        unitPriceCents: 1_050,
      });
      expect(quote.discountAmountCents).toBe(471);
      expect(quote.discountedSubtotalCents).toBe(2_679);
      expect(quote.discountedSubtotalCents % quote.quantity).toBe(0);

      const lineItems = ticketCheckoutLineItems({
        discountedSubtotalCents: quote.discountedSubtotalCents,
        feeCents: quote.feeCents,
        productName: "Spring Concert ticket",
        quantity: quote.quantity,
      });
      expect(lineItems[0]).toEqual({
        productName: "Spring Concert ticket",
        quantity: 3,
        unitAmountCents: 893,
      });

      // Free multi-ticket order with donation preserves ticket quantity
      const freeMulti = ticketCheckoutLineItems({
        discountedSubtotalCents: 0,
        donationAmountCents: 1_000,
        feeCents: 0,
        productName: "Spring Concert ticket",
        quantity: 4,
      });
      expect(freeMulti[0]).toEqual({
        productName: "Spring Concert ticket (Free)",
        quantity: 4,
        unitAmountCents: 0,
      });

      // Defensive fallback when a caller passes a non-divisible subtotal directly
      const unevenFallback = ticketCheckoutLineItems({
        discountedSubtotalCents: 2_500,
        feeCents: 0,
        productName: "Spring Concert ticket",
        quantity: 3,
      });
      expect(unevenFallback).toEqual([
        {
          productName: "Spring Concert ticket (3 tickets)",
          quantity: 1,
          unitAmountCents: 2_500,
        },
      ]);
    });
  });
});
