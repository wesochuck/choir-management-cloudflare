import { describe, expect, it } from "vitest";

import { bookkeepingSourceLink } from "./sourceLinks";

describe("bookkeepingSourceLink", () => {
  it("builds deep links for donations, tickets, bundles, and dues", () => {
    expect(bookkeepingSourceLink({ sourceId: "don 1", sourceType: "donation" })).toEqual({
      href: "/admin/donations?donationId=don%201",
      label: "Donations",
    });
    expect(bookkeepingSourceLink({ sourceId: "ord-1", sourceType: "ticket" })).toEqual({
      href: "/admin/ticketing?orderId=ord-1",
      label: "Ticketing",
    });
    expect(bookkeepingSourceLink({ sourceId: "bun-1", sourceType: "bundle" })).toEqual({
      href: "/admin/ticketing?tab=orders&orderId=bun-1",
      label: "Bundle orders",
    });
    expect(bookkeepingSourceLink({ sourceId: "due-1", sourceType: "dues" })).toEqual({
      href: "/admin/seasons?duesId=due-1",
      label: "Seasons & Dues",
    });
  });

  it("returns null when sourceId is missing or unsupported", () => {
    expect(bookkeepingSourceLink({ sourceId: null, sourceType: "donation" })).toBeNull();
    expect(bookkeepingSourceLink({ sourceId: "man-1", sourceType: "manual" })).toBeNull();
    expect(bookkeepingSourceLink({ sourceId: "disp-1", sourceType: "dispute" })).toBeNull();
  });
});
