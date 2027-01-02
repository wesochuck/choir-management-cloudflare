import type { CommunicationAudienceRequest, OrganizationProfile } from "@choir/contracts";
import { pastIsoDate } from "@choir/testkit";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../api/profiles", () => ({
  listOrganizationProfiles: vi.fn(),
}));
vi.mock("../../../api/contacts", () => ({
  listAllOrganizationContacts: vi.fn(),
}));

import { listAllOrganizationContacts } from "../../../api/contacts";
import { listOrganizationProfiles } from "../../../api/profiles";
import { RecipientContextPanel } from "./RecipientContextPanel";
import { defaultAudience } from "./utils";

function makeProfile(
  overrides: Partial<OrganizationProfile> & { readonly displayName: string; readonly id: string },
): OrganizationProfile {
  return {
    bounceReason: "",
    createdAt: pastIsoDate({ days: 20 }),
    doNotEmail: false,
    email: "",
    globalStatus: "Active",
    hidden: false,
    isSectionLeader: false,
    lastBounceAt: "",
    notes: "",
    onBreakInactiveAt: null,
    phone: "",
    photoFileId: null,
    providerEmailSuppressed: false,
    receiveAdminNotifications: false,
    receiveAllCommunications: false,
    receiveAttendanceReports: true,
    receiveAuditionNotifications: false,
    receiveFinancialAlerts: false,
    receiveOtherEventReminders: true,
    receivePerformanceReminders: true,
    receiveRehearsalReminders: true,
    receiveRsvpDeclineNotices: false,
    showEmailInDirectory: true,
    showInDirectory: true,
    showPhoneInDirectory: true,
    statusChangeReason: "Initial",
    statusChangedAt: pastIsoDate({ days: 20 }),
    statusIsManual: false,
    updatedAt: pastIsoDate({ days: 1 }),
    voicePart: "Tenor",
    ...overrides,
  };
}

const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const CONTACT_ID = "22222222-2222-4222-8222-222222222222";
const LIST_ID = "33333333-3333-4333-8333-333333333333";

function PanelHarness({
  initialAudience = defaultAudience,
  initialExpanded = true,
}: {
  readonly initialAudience?: CommunicationAudienceRequest;
  readonly initialExpanded?: boolean;
}) {
  const [audience, setAudience] = useState<CommunicationAudienceRequest>(initialAudience);
  const [expanded, setExpanded] = useState(initialExpanded);

  return (
    <RecipientContextPanel
      audience={audience}
      audienceOptions={["Members", "Contacts", "Ticket Buyers", "Donors"]}
      channel="Email"
      contactLists={[
        {
          createdAt: pastIsoDate({ days: 10 }),
          description: "",
          eventId: null,
          eventStartsAt: null,
          id: LIST_ID,
          name: "Newsletter",
          publicationClosedAt: null,
          systemKeyKind: null,
          systemManaged: false,
          updatedAt: pastIsoDate({ days: 1 }),
        },
      ]}
      events={[]}
      expanded={expanded}
      onChannelChange={vi.fn()}
      onToggleExpanded={setExpanded}
      onUpdateAudience={(updater) => {
        setAudience((current) => updater(current));
      }}
      reachState={{
        data: {
          audienceOverLimit: false,
          both: 0,
          email: 1,
          sms: 0,
          ticketBuyerPurchasesOverLimit: 0,
          total: 1,
          undeliverableTicketBuyerPurchases: 0,
          unreachable: 0,
        },
        error: null,
        loading: false,
      }}
      rosterConfiguration={null}
      selectedEvent={null}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Specific people targeting in RecipientContextPanel", () => {
  it("selects a specific member and updates the collapsed summary", async () => {
    const user = userEvent.setup();
    vi.mocked(listOrganizationProfiles).mockResolvedValue([
      makeProfile({
        displayName: "Alex Rivera",
        email: "alex@example.test",
        globalStatus: "Inactive",
        id: MEMBER_ID,
        voicePart: "",
      }),
    ]);

    render(<PanelHarness />);

    await user.click(screen.getByRole("radio", { name: "Specific members" }));

    const memberCheckbox = await screen.findByRole("checkbox", { name: /Alex Rivera/ });
    await user.click(memberCheckbox);

    expect(screen.getByText(/skip 'Receive all communications' copies/i)).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("Selected members")).getByText("Alex Rivera"),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Done editing" }));
    expect(screen.getByText(/1 selected member/)).toBeInTheDocument();
  });

  it("switches contacts to Specific contacts, clears contactListIds, and selects a contact", async () => {
    const user = userEvent.setup();
    vi.mocked(listAllOrganizationContacts).mockResolvedValue({
      contacts: [
        {
          createdAt: pastIsoDate({ days: 5 }),
          displayName: "Jordan Patron",
          email: "jordan@example.test",
          firstName: "Jordan",
          id: CONTACT_ID,
          lastName: "Patron",
          phone: "",
          profileId: null,
          source: "manual",
          updatedAt: pastIsoDate({ days: 1 }),
        },
      ],
      memberships: [],
      preferences: [],
      truncated: false,
    });

    render(
      <PanelHarness
        initialAudience={{
          ...defaultAudience,
          contactListIds: [LIST_ID],
          targetAudiences: ["Contacts"],
        }}
      />,
    );

    await user.click(screen.getByRole("radio", { name: "Specific contacts" }));

    const contactCheckbox = await screen.findByRole("checkbox", { name: /Jordan Patron/ });
    await user.click(contactCheckbox);

    expect(
      within(screen.getByLabelText("Selected contacts")).getByText("Jordan Patron"),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Done editing" }));
    expect(screen.getByText(/1 selected contact/)).toBeInTheDocument();
    expect(screen.queryByText(/Newsletter/)).toBeNull();
  });
});
