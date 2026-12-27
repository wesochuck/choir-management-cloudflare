import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as donationsApi from "../../../api/donations";
import { renderWithQueryClient } from "../../../shared/queryTestUtils";
import { ProgramRecognitionPanel } from "./ProgramRecognitionPanel";

vi.mock("../../../api/donations", () => ({
  listRecognitionListings: vi.fn(),
  updateRecognitionListing: vi.fn(),
  combineRecognitionListings: vi.fn(),
  splitRecognitionListing: vi.fn(),
  markRecognitionListingsIncluded: vi.fn(),
}));

const SPRING_ID = "11111111-1111-4111-8111-111111111111";
const LISTING_ID = "22222222-2222-4222-8222-222222222222";
const GIFT_1_ID = "33333333-3333-4333-8333-333333333333";
const GIFT_2_ID = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("ProgramRecognitionPanel", () => {
  it("renders awaiting next program listings, switches to in review, and marks included", async () => {
    vi.mocked(donationsApi.listRecognitionListings).mockImplementation(
      (params: { status?: string; publicationId?: string }) => {
        if (params.status === "in_review") {
          return Promise.resolve({
            awaitingCount: 0,
            currentPublication: {
              id: SPRING_ID,
              name: "Spring Program",
              recognitionDate: "2027-04-01",
              artworkDate: null,
              timezone: "America/New_York",
              revision: 1,
              closedAt: null,
            },
            includedCount: 0,
            inReviewCount: 1,
            listings: [
              {
                id: LISTING_ID,
                displayName: "Jamie Rivera",
                givingLevelName: "Supporter",
                giftCount: 2,
                totalAmountCents: 5_000,
                status: "in_review",
                publicationId: SPRING_ID,
                publicationName: "Spring Program",
                revision: 2,
                createdAt: "2026-12-01T12:00:00Z",
                updatedAt: "2026-12-01T12:00:00Z",
                includedAt: null,
                gifts: [
                  {
                    donationId: GIFT_1_ID,
                    amountCents: 2_500,
                    buyerName: "Jamie Rivera",
                    buyerEmail: "jamie@example.test",
                    createdAt: "2026-12-01T12:00:00Z",
                    paymentMethod: "stripe",
                    selectedLevelName: "Friend",
                    tributeType: "none",
                    tributeName: "",
                  },
                  {
                    donationId: GIFT_2_ID,
                    amountCents: 2_500,
                    buyerName: "Jamie Rivera",
                    buyerEmail: "jamie@example.test",
                    createdAt: "2026-12-02T12:00:00Z",
                    paymentMethod: "stripe",
                    selectedLevelName: "Friend",
                    tributeType: "none",
                    tributeName: "",
                  },
                ],
              },
            ],
            publications: [
              {
                id: SPRING_ID,
                name: "Spring Program",
                recognitionDate: "2027-04-01",
                artworkDate: null,
                timezone: "America/New_York",
                revision: 1,
                closedAt: null,
              },
            ],
          });
        }
        return Promise.resolve({
          awaitingCount: 1,
          currentPublication: null,
          includedCount: 0,
          inReviewCount: 1,
          listings: [
            {
              id: LISTING_ID,
              displayName: "Jamie Rivera",
              givingLevelName: "Supporter",
              giftCount: 2,
              totalAmountCents: 5_000,
              status: "awaiting_next_program",
              publicationId: null,
              publicationName: null,
              revision: 1,
              createdAt: "2026-12-01T12:00:00Z",
              updatedAt: "2026-12-01T12:00:00Z",
              includedAt: null,
              gifts: [
                {
                  donationId: GIFT_1_ID,
                  amountCents: 2_500,
                  buyerName: "Jamie Rivera",
                  buyerEmail: "jamie@example.test",
                  createdAt: "2026-12-01T12:00:00Z",
                  paymentMethod: "stripe",
                  selectedLevelName: "Friend",
                  tributeType: "none",
                  tributeName: "",
                },
                {
                  donationId: GIFT_2_ID,
                  amountCents: 2_500,
                  buyerName: "Jamie Rivera",
                  buyerEmail: "jamie@example.test",
                  createdAt: "2026-12-02T12:00:00Z",
                  paymentMethod: "stripe",
                  selectedLevelName: "Friend",
                  tributeType: "none",
                  tributeName: "",
                },
              ],
            },
          ],
          publications: [],
        });
      },
    );
    vi.mocked(donationsApi.markRecognitionListingsIncluded).mockResolvedValue({
      success: true,
      includedCount: 1,
    });

    renderWithQueryClient(<ProgramRecognitionPanel timezone="America/New_York" />);

    expect((await screen.findAllByText("Jamie Rivera")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Supporter").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2 paid gifts").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: /In review/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Mark as included" })).not.toBeDisabled();
    });

    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:recognition");
    const revokeObjectUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Export names" }));
      const exportDialog = await screen.findByRole("dialog", {
        name: "Recognition names exported",
      });
      expect(exportDialog).toHaveTextContent(
        "Exporting doesn’t mark anyone included — mark names once the program is finalized.",
      );
      fireEvent.click(within(exportDialog).getByRole("button", { name: "Got it" }));
    } finally {
      createObjectUrl.mockRestore();
      revokeObjectUrl.mockRestore();
      anchorClick.mockRestore();
    }

    fireEvent.click(screen.getByRole("button", { name: "Mark as included" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark as included" }));

    await waitFor(() => {
      expect(donationsApi.markRecognitionListingsIncluded).toHaveBeenCalledWith(
        expect.objectContaining({
          listingIds: [LISTING_ID],
          publicationId: SPRING_ID,
        }),
      );
    });
  });
});
