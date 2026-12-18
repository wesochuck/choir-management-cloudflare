import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedOrganizationProjection } from "@choir/contracts";
import { PublicDonations } from "./PublicDonations";
import * as api from "../api";

vi.mock("../api/public", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getPublicCommerceProjection: vi.fn(),
    getPublishedOrganizationProjection: vi.fn(),
    checkoutPublicDonation: vi.fn(),
    getPublicDonationReceipt: vi.fn(),
    getPublicDonationSettings: vi.fn(),
    getPublicSponsorDonation: vi.fn(),
    getPublicTransactionFeeSettings: vi.fn(),
    submitPublicSponsorArtwork: vi.fn(),
  };
});

const mockProjection: PublishedOrganizationProjection = {
  generatedAt: "2026-09-22T12:00:00.000Z",
  organizationId: "org-123",
  payload: {
    mediaFileIds: [],
    organizationName: "City Chorus",
    performances: [],
    settings: {
      aboutUsText: "",
      bodyFont: "system",
      contactEmail: "info@example.com",
      enabledNavigation: ["donations"],
      headerFont: "system",
      heroFileId: null,
      heroHeadline: "Welcome",
      heroSubtitle: "Support us",
      historyText: "",
      logoFileId: "logo-file-123",
      showBrandingHeaderFooter: false,
    },
    ticketBundles: [],
    timezone: "America/New_York",
  },
  version: 1,
};

describe("PublicDonations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue(null);
    vi.mocked(api.getPublicCommerceProjection).mockResolvedValue(mockProjection);
    vi.mocked(api.getPublicDonationSettings).mockResolvedValue({
      buttonText: "Donate Now",
      description: "Support our choir.",
      levels: [{ amountCents: 2500, benefit: "Friend", id: "lvl-1", label: "Friend" }],
    });
    vi.mocked(api.getPublicTransactionFeeSettings).mockResolvedValue({
      fixedCents: 30,
      passFeeToDonor: false,
      percentage: 2.9,
    });
  });

  it("renders /donate inside PublicTransactionLayout with organization brand", async () => {
    render(<PublicDonations pathname="/donate" />);

    await waitFor(() => {
      expect(screen.getByText("City Chorus")).toBeInTheDocument();
    });

    const brandLink = screen.getByRole("link", { name: "City Chorus" });
    expect(brandLink).toBeInTheDocument();

    const logoImg = brandLink.querySelector("img");
    expect(logoImg).toBeInTheDocument();
    expect(logoImg).toHaveAttribute("src", "/api/public/media/1/logo-file-123");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Donate Now" })).toBeInTheDocument();
    });
  });

  it("handles image load failure gracefully by falling back to /api/public/logo then removing img on second failure", async () => {
    render(<PublicDonations pathname="/donate" />);

    await waitFor(() => {
      expect(screen.getByText("City Chorus")).toBeInTheDocument();
    });

    const brandLink = screen.getByRole("link", { name: "City Chorus" });
    const logoImg = brandLink.querySelector("img");
    expect(logoImg).not.toBeNull();
    if (!logoImg) return;

    // First error: falls back to /api/public/logo
    fireEvent.error(logoImg);
    expect(logoImg).toHaveAttribute("src", "/api/public/logo");

    // Second error (e.g. 404): removes img cleanly without broken image
    fireEvent.error(logoImg);
    expect(brandLink.querySelector("img")).toBeNull();
    expect(screen.getByText("City Chorus")).toBeInTheDocument();
  });

  it("renders with OrganizationLayout when showBrandingHeaderFooter is enabled", async () => {
    const brandedProjection: PublishedOrganizationProjection = {
      ...mockProjection,
      payload: {
        ...mockProjection.payload,
        settings: {
          ...mockProjection.payload.settings,
          showBrandingHeaderFooter: true,
        },
      },
    };
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue(brandedProjection);

    render(<PublicDonations pathname="/donate" />);

    await waitFor(() => {
      expect(screen.getByText("City Chorus")).toBeInTheDocument();
    });

    // Navigation should be rendered in OrganizationLayout
    expect(screen.getByRole("navigation", { name: "Public website" })).toBeInTheDocument();
  });

  it("renders /donate/sponsor routing correctly", async () => {
    window.history.replaceState({}, "", "/donate/sponsor?token=test_token");
    vi.mocked(api.getPublicSponsorDonation).mockResolvedValue({
      amountCents: 25000,
      artworkFileId: null,
      artworkFileName: null,
      artworkInstructions: "",
      artworkStatus: "not_received",
      artworkUploadedAt: null,
      buyerName: "Alex Donor",
      donationId: "d-123",
      requestId: "r-123",
      selectedLevelName: "Patron",
      sponsorName: "Test Sponsor",
      status: "paid",
    });

    render(<PublicDonations pathname="/donate/sponsor" />);

    await waitFor(() => {
      expect(screen.getByText("City Chorus")).toBeInTheDocument();
    });

    expect(await screen.findByRole("heading", { name: "Program ad artwork" })).toBeInTheDocument();
    expect(await screen.findByText("Test Sponsor")).toBeInTheDocument();
  });
});
