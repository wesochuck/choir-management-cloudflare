import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import type { PublishedOrganizationProjection, TransactionFeeSettings } from "@choir/contracts";
import { futureIsoDate } from "@choir/testkit";
import { TicketsContent } from "./PublicTickets";

const feeSettings: TransactionFeeSettings = {
  fixedCents: 30,
  passFeeToDonor: false,
  percentage: 2.9,
};

const projection: PublishedOrganizationProjection = {
  generatedAt: "2026-09-20T00:00:00Z",
  organizationId: "org-ticket-cards",
  payload: {
    mediaFileIds: [],
    organizationName: "Ticket Card Choir",
    performances: [
      {
        advancePriceCents: 1500,
        dayOfPriceCents: 2000,
        doorsOpenTime: "18:30",
        graphicFileId: null,
        id: "event-ticket-card",
        isTicketingEnabled: true,
        location: "Concert Hall",
        publicDetails: "",
        startsAt: "2027-04-10T15:00:00Z",
        ticketCapacity: 100,
        title: "A Concert with a Deliberately Long Title for Card Layout Coverage",
        venueAddress: "456 Choir Blvd, Columbus, OH 43215",
        venueName: "Grace Chapel",
      },
    ],
    settings: {
      aboutUsText: "",
      bodyFont: "system",
      contactEmail: "",
      enabledNavigation: ["tickets"],
      headerFont: "system",
      heroFileId: null,
      heroHeadline: "Ticket Card Choir",
      heroSubtitle: "",
      historyText: "",
      logoFileId: null,
      showBrandingHeaderFooter: false,
    },
    ticketBundles: [
      {
        capacity: 50,
        eventIds: ["event-ticket-card"],
        graphicFileId: null,
        id: "bundle-ticket-card",
        priceCents: 3000,
        saleEndAt: "2027-06-13T15:00:00Z",
        title: "Season Pass",
      },
    ],
    timezone: "America/New_York",
  },
  version: 1,
};

describe("TicketsContent ticket card purchase areas", () => {
  it("keeps bundle and performance prices with their semantic purchase links", () => {
    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname="/tickets"
        projection={projection}
      />,
    );

    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(2);

    const [bundleCard, performanceCard] = cards;
    if (!bundleCard || !performanceCard) throw new Error("Expected both ticket cards");

    expect(bundleCard).toHaveClass("public-performance-card--ticket");
    expect(performanceCard).toHaveClass("public-performance-card--ticket");

    const bundlePurchase = bundleCard.querySelector<HTMLElement>(
      ".public-performance-card__purchase",
    );
    const performancePurchase = performanceCard.querySelector<HTMLElement>(
      ".public-performance-card__purchase",
    );
    if (!bundlePurchase || !performancePurchase) {
      throw new Error("Expected each ticket card to contain a purchase area");
    }

    expect(within(bundlePurchase).getByText("$30.00 per pass")).toBeInTheDocument();
    expect(within(bundlePurchase).getByRole("link", { name: "Buy pass" })).toHaveAttribute(
      "href",
      "/tickets/bundles/bundle-ticket-card",
    );
    expect(within(performancePurchase).getByText("From $15.00")).toBeInTheDocument();
    expect(within(performancePurchase).getByRole("link", { name: "Buy tickets" })).toHaveAttribute(
      "href",
      "/tickets/event-ticket-card",
    );

    expect(within(bundleCard).getByText("Multi-performance pass")).toBeInTheDocument();
    expect(within(performanceCard).getByText("Grace Chapel")).toBeInTheDocument();
    expect(
      within(performanceCard).getByRole("link", { name: "View on Google Maps" }),
    ).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=456%20Choir%20Blvd%2C%20Columbus%2C%20OH%2043215",
    );
  });

  it("shows the day-of price on a performance's local show date", () => {
    const event = projection.payload.performances[0];
    if (!event) throw new Error("Expected a ticketed performance");
    const showDate = new Date(futureIsoDate({ days: 30 }));
    showDate.setUTCHours(18, 0, 0, 0);
    const startsAt = showDate.toISOString();
    const showDateProjection: PublishedOrganizationProjection = {
      ...projection,
      payload: {
        ...projection.payload,
        performances: [{ ...event, startsAt }],
      },
    };

    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={Date.UTC(
          showDate.getUTCFullYear(),
          showDate.getUTCMonth(),
          showDate.getUTCDate(),
          14,
        )}
        pathname="/tickets"
        projection={showDateProjection}
      />,
    );

    expect(screen.getByText("From $20.00")).toBeInTheDocument();
  });

  it("renders performance graphic on ticket cards when graphicFileId is present", () => {
    const basePerformance = projection.payload.performances[0];
    if (!basePerformance) throw new Error("Expected base performance");

    const projectionWithGraphic: PublishedOrganizationProjection = {
      ...projection,
      payload: {
        ...projection.payload,
        performances: [
          {
            ...basePerformance,
            graphicFileId: "graphic-file-xyz",
          },
        ],
      },
      version: 3,
    };

    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname="/tickets"
        projection={projectionWithGraphic}
      />,
    );

    const graphic = screen.getByAltText(basePerformance.title);
    expect(graphic).toHaveAttribute("src", "/api/public/media/3/graphic-file-xyz");
    expect(graphic.closest(".public-performance-card__artwork")).toBeInTheDocument();
  });

  it("renders hero graphic on single performance ticket purchase page", () => {
    const basePerformance = projection.payload.performances[0];
    if (!basePerformance) throw new Error("Expected base performance");

    const eventId = "74e47064-75b9-47e9-97e6-c28f5430bee0";
    const projectionWithGraphic: PublishedOrganizationProjection = {
      ...projection,
      payload: {
        ...projection.payload,
        performances: [
          {
            ...basePerformance,
            graphicFileId: "graphic-file-xyz",
            id: eventId,
          },
        ],
      },
      version: 3,
    };

    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname={`/tickets/${eventId}`}
        projection={projectionWithGraphic}
      />,
    );

    const graphic = screen.getByAltText(basePerformance.title);
    expect(graphic).toHaveAttribute("src", "/api/public/media/3/graphic-file-xyz");
    expect(graphic).toHaveClass("ticket-purchase-hero__image");
  });

  it("renders bundle graphic on ticket cards when graphicFileId is present", () => {
    const baseBundle = projection.payload.ticketBundles[0];
    if (!baseBundle) throw new Error("Expected base bundle");

    const projectionWithGraphic: PublishedOrganizationProjection = {
      ...projection,
      payload: {
        ...projection.payload,
        ticketBundles: [
          {
            ...baseBundle,
            graphicFileId: "bundle-graphic-xyz",
          },
        ],
      },
      version: 4,
    };

    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname="/tickets"
        projection={projectionWithGraphic}
      />,
    );

    const graphic = screen.getByAltText(baseBundle.title);
    expect(graphic).toHaveAttribute("src", "/api/public/media/4/bundle-graphic-xyz");
    expect(graphic.closest(".public-performance-card__artwork")).toBeInTheDocument();
  });

  it("renders hero graphic on ticket bundle purchase page", () => {
    const baseBundle = projection.payload.ticketBundles[0];
    if (!baseBundle) throw new Error("Expected base bundle");

    const bundleId = "33333333-3333-4333-8333-333333333333";
    const projectionWithGraphic: PublishedOrganizationProjection = {
      ...projection,
      payload: {
        ...projection.payload,
        ticketBundles: [
          {
            ...baseBundle,
            graphicFileId: "bundle-graphic-xyz",
            id: bundleId,
          },
        ],
      },
      version: 4,
    };

    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname={`/tickets/bundles/${bundleId}`}
        projection={projectionWithGraphic}
      />,
    );

    const graphic = screen.getByAltText(baseBundle.title);
    expect(graphic).toHaveAttribute("src", "/api/public/media/4/bundle-graphic-xyz");
    expect(graphic).toHaveClass("ticket-purchase-hero__image");
  });
});

describe("TicketsContent whole-card purchase navigation", () => {
  function renderCards() {
    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname="/tickets"
        projection={projection}
      />,
    );
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(2);
    const [bundleCard, performanceCard] = cards;
    if (!bundleCard || !performanceCard) throw new Error("Expected both ticket cards");
    return { bundleCard, performanceCard };
  }

  it("anchors the stretched purchase link on each card without nesting interactives", () => {
    const { bundleCard, performanceCard } = renderCards();

    const bundleLink = within(bundleCard).getByRole("link", { name: "Buy pass" });
    expect(bundleLink).toHaveAttribute("href", "/tickets/bundles/bundle-ticket-card");
    expect(bundleLink).toHaveClass("ticket-card__link");

    const performanceLink = within(performanceCard).getByRole("link", {
      name: "Buy tickets",
    });
    expect(performanceLink).toHaveAttribute("href", "/tickets/event-ticket-card");
    expect(performanceLink).toHaveClass("ticket-card__link");

    for (const card of [bundleCard, performanceCard]) {
      const nested = card.querySelectorAll("a a, a button, button a");
      expect(nested).toHaveLength(0);
    }
  });

  it("keeps the map link independent with its own destination and stacking", () => {
    const { bundleCard, performanceCard } = renderCards();

    const mapLink = within(performanceCard).getByRole("link", {
      name: "View on Google Maps",
    });
    expect(mapLink).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=456%20Choir%20Blvd%2C%20Columbus%2C%20OH%2043215",
    );
    expect(mapLink).toHaveAttribute("target", "_blank");
    expect(mapLink).not.toHaveClass("ticket-card__link");
    expect(
      within(bundleCard).queryByRole("link", { name: "View on Google Maps" }),
    ).not.toBeInTheDocument();
  });
});

describe("readable ticket URLs", () => {
  const namedProjection: PublishedOrganizationProjection = {
    ...projection,
    payload: {
      ...projection.payload,
      performances: projection.payload.performances.map((event) => ({
        ...event,
        ticketSlug: "spring-concert",
      })),
      ticketBundles: projection.payload.ticketBundles.map((bundle) => ({
        ...bundle,
        ticketSlug: "season-pass",
      })),
    },
  };

  it("generates readable concert and bundle links", () => {
    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname="/tickets"
        projection={namedProjection}
      />,
    );
    expect(screen.getByRole("link", { name: "Buy tickets" })).toHaveAttribute(
      "href",
      "/tickets/spring-concert",
    );
    expect(screen.getByRole("link", { name: "Buy pass" })).toHaveAttribute(
      "href",
      "/tickets/bundles/season-pass",
    );
  });

  it.each(["/tickets/spring-concert", "/tickets/event-ticket-card"])(
    "opens the same performance using %s",
    (pathname) => {
      render(
        <TicketsContent
          feeSettings={feeSettings}
          nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
          pathname={pathname}
          projection={namedProjection}
        />,
      );
      expect(
        screen.getByRole("heading", { name: projection.payload.performances[0]?.title ?? "" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /All tickets/ })).toBeInTheDocument();
    },
  );

  it.each(["/tickets/bundles/season-pass", "/tickets/bundles/bundle-ticket-card"])(
    "opens the same bundle using %s",
    (pathname) => {
      render(
        <TicketsContent
          feeSettings={feeSettings}
          nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
          pathname={pathname}
          projection={namedProjection}
        />,
      );
      expect(screen.getByRole("heading", { name: "Season Pass" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /All tickets/ })).toBeInTheDocument();
    },
  );

  it("does not fall back to a different sale for unknown names", () => {
    render(
      <TicketsContent
        feeSettings={feeSettings}
        nowMs={new Date("2026-09-20T00:00:00Z").getTime()}
        pathname="/tickets/missing-concert"
        projection={namedProjection}
      />,
    );
    expect(screen.getByText("Ticket sales are closed for this performance.")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });
});
