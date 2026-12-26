import type { OrganizationEvent } from "@choir/contracts";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { DiscountCodeForm } from "./DiscountCodeForm";
import { EMPTY_DISCOUNT_DRAFT, type DiscountDraft } from "./shared";

const sampleEvents: readonly OrganizationEvent[] = [
  {
    advancePriceCents: 2000,
    callTime: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    dayOfPriceCents: 2500,
    details: "",
    doorsOpenTime: "",
    durationMinutes: 90,
    exemptFromDonationsProcessing: false,
    exemptFromRsvpProcessing: false,
    id: "11111111-1111-4111-8111-111111111111",
    isCanceled: false,
    isTicketingEnabled: true,
    location: "Main Hall",
    parentPerformanceId: null,
    publicDetails: "",
    publicGraphicFileId: null,
    publishOnWebsite: false,
    rsvpDeadlineAt: null,
    rsvpDeadlineDate: null,
    rsvpDeadlinePassed: false,
    rsvpFollowUpLeadHours: null,
    rsvpFollowUpMode: "inherit",
    rsvpSelfServiceOpen: true,
    setList: [],
    setListApproved: false,
    setListDefaultTransitionSeconds: 0,
    startsAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
    ticketCapacity: 200,
    title: "Spring Concert",
    type: "Performance",
    updatedAt: "2026-01-01T00:00:00.000Z",
    venueId: null,
  },
];

function Harness({
  initialDraft,
  onSave = vi.fn(),
}: {
  readonly initialDraft?: DiscountDraft;
  readonly onSave?: (draft: DiscountDraft) => void;
}) {
  const [draft, setDraft] = useState<DiscountDraft>(
    initialDraft ?? {
      ...EMPTY_DISCOUNT_DRAFT,
      discountType: "fixed",
      discountValue: "0",
    },
  );
  return (
    <DiscountCodeForm
      bundles={[]}
      busy={false}
      closeDiscountDialog={vi.fn()}
      discountDialogOpen
      discountDraft={draft}
      editingDiscountCodeId={null}
      saveDiscountCode={(event) => {
        event.preventDefault();
        onSave(draft);
        return Promise.resolve();
      }}
      setDiscountDraft={setDraft}
      ticketEvents={sampleEvents}
    />
  );
}

it("allows clearing a fixed discount and entering a decimal replacement", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const input = screen.getByLabelText("Amount per unit (USD)");
  await user.clear(input);
  expect(input).toHaveValue(null);
  await user.click(screen.getByLabelText("Code"));
  expect(input).toHaveValue(null);
  expect(input).toBeInvalid();
  await user.type(input, "1.25");
  await user.click(screen.getByLabelText("Code"));
  expect(input).toHaveValue(1.25);
  expect(input).toBeValid();
});

it("preserves fixed decimal entry like 12.50 without rewriting mid-keystroke and clears on type switch", async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  render(
    <Harness
      initialDraft={{
        ...EMPTY_DISCOUNT_DRAFT,
        code: "SPRING12",
        discountType: "percentage",
        discountValue: "20",
        eventId: sampleEvents[0]?.id ?? null,
      }}
      onSave={onSave}
    />,
  );

  // Switch from percentage (20) to fixed: both display and draft value clear
  await user.selectOptions(screen.getByLabelText("Discount type"), "fixed");
  const fixedInput = screen.getByLabelText("Amount per unit (USD)");
  expect(fixedInput).toHaveValue(null);
  expect(screen.getByRole("button", { name: "Save discount code" })).toBeDisabled();

  // Typing 12.50 keeps display intact and submits 1250 cents
  await user.type(fixedInput, "12.50");
  expect(fixedInput).toHaveValue(12.5);
  const saveButton = screen.getByRole("button", { name: "Save discount code" });
  expect(saveButton).toBeEnabled();

  await user.click(saveButton);
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({
      discountType: "fixed",
      discountValue: "1250",
    }),
  );

  // Invalid / non-finite input disables submit
  fireEvent.change(fixedInput, { target: { value: "12." } });
  expect(screen.getByRole("button", { name: "Save discount code" })).toBeDisabled();
});
