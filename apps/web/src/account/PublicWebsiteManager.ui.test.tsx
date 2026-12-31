import type { PublicWebsiteSettings } from "@choir/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../api";
import { requestFrom } from "./components/WebsiteVisualEditor/draftState";
import { SaveBar, SaveCoordinatorProvider } from "../persistence";
import { PublicWebsiteManager } from "./PublicWebsiteManager";

vi.mock("../api/files", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    deletePrivateOrganizationFile: vi.fn(),
    uploadPrivateOrganizationFile: vi.fn(),
  };
});

vi.mock("../api/public", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getOrganizationPublicWebsitePerformances: vi.fn(),
    getOrganizationPublicWebsiteSettings: vi.fn(),
    getPublishedOrganizationProjection: vi.fn(),
    publishOrganizationPublicWebsite: vi.fn(),
    updateOrganizationPublicWebsiteSettings: vi.fn(),
  };
});

vi.mock("../api/publicDocuments", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createOrganizationPublicDocument: vi.fn(),
    deleteOrganizationPublicDocument: vi.fn(),
    listOrganizationPublicDocuments: vi.fn(),
    updateOrganizationPublicDocument: vi.fn(),
  };
});

const samplePerformanceId = "55555555-5555-4555-8555-555555555555";

const defaultSettings: PublicWebsiteSettings = {
  aboutUsText: "We are an all-volunteer community choir.",
  bodyFont: "system",
  contactEmail: "contact@example.test",
  draftRevision: 1,
  enabledNavigation: ["tickets"],
  headerFont: "system",
  heroFileId: null,
  heroHeadline: "Welcome to Our Choir",
  heroSubtitle: "Voices in harmony",
  historyText: "",
  logoFileId: null,
  organizationName: "Test Chorus",
  publicationVersion: 0,
  publishedAt: null,
  showBrandingHeaderFooter: false,
  updatedAt: "2026-10-14T12:00:00.000Z",
};

describe("PublicWebsiteManager visual WYSIWYG editor", () => {
  beforeEach(() => {
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockReset();
    vi.mocked(api.getOrganizationPublicWebsitePerformances).mockReset();
    vi.mocked(api.getPublishedOrganizationProjection).mockReset();
    vi.mocked(api.publishOrganizationPublicWebsite).mockReset();
    vi.mocked(api.updateOrganizationPublicWebsiteSettings).mockReset();
    vi.mocked(api.listOrganizationPublicDocuments).mockReset();
    vi.mocked(api.listOrganizationPublicDocuments).mockResolvedValue([]);
    vi.mocked(api.getOrganizationPublicWebsitePerformances).mockResolvedValue({
      performances: [
        {
          id: samplePerformanceId,
          title: "Spring Gala Concert",
          startsAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
          location: "Symphony Hall",
          venueName: "Symphony Hall",
          venueAddress: "100 Main St",
          publicDetails: "An evening of choral favorites.",
          graphicFileId: null,
          isTicketingEnabled: true,
          advancePriceCents: 2000,
          dayOfPriceCents: 2500,
          doorsOpenTime: "18:30",
          ticketCapacity: 300,
          ticketSlug: "spring-gala",
        },
      ],
      timezone: "America/New_York",
    });
  });

  it("renders the full-screen visual workspace without altering an untouched existing website", async () => {
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);
    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled onBackToDashboard={vi.fn()} />
        <SaveBar />
      </SaveCoordinatorProvider>,
    );

    expect(await screen.findByTestId("website-visual-editor")).toBeInTheDocument();
    expect(screen.getByText("Website editor")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to dashboard" })).toBeInTheDocument();
    expect(screen.getByText("Welcome to Our Choir")).toBeInTheDocument();
    expect(screen.getByText("We are an all-volunteer community choir.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add cover photo" })).toBeInTheDocument();
    expect(screen.getByText("Spring Gala Concert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(api.updateOrganizationPublicWebsiteSettings).not.toHaveBeenCalled();
  });

  it("adds a custom page via dialog, adds a section, supports undo/redo, and toggles preview mode", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);
    vi.mocked(api.updateOrganizationPublicWebsiteSettings).mockImplementation((req) =>
      Promise.resolve({
        ...defaultSettings,
        ...req,
        draftRevision: (req.expectedDraftRevision ?? 0) + 1,
      }),
    );

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );

    await screen.findByTestId("website-visual-editor");

    // Add a new page through the Add page modal
    await user.click(screen.getByRole("button", { name: "Add page" }));
    const dialog = screen.getByRole("dialog", { name: "Add a page" });
    await user.type(within(dialog).getByLabelText("Page name"), "Meet Our Director");
    expect(within(dialog).getByLabelText("Page URL")).toHaveValue("meet-our-director");
    await user.click(within(dialog).getByRole("button", { name: "Add page" }));

    const sidebarNav = screen.getByRole("navigation", { name: "Website pages" });
    expect(
      within(sidebarNav).getByRole("button", { name: "Meet Our Director" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();

    // Add an Announcement section from the visual gallery
    const addSectionButtons = screen.getAllByRole("button", { name: "Add section" });
    const firstAdd = addSectionButtons[0];
    if (!firstAdd) throw new Error("Expected an Add section button");
    await user.click(firstAdd);
    const gallery = screen.getByRole("dialog", { name: "Add a section" });
    await user.click(within(gallery).getByRole("button", { name: /Announcement/i }));
    expect(screen.getByRole("toolbar", { name: "Announcement controls" })).toBeInTheDocument();

    // Undo removes the Announcement section; Redo restores it
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("toolbar", { name: "Announcement controls" }),
      ).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByRole("toolbar", { name: "Announcement controls" })).toBeInTheDocument();

    // Preview mode hides the Pages sidebar and shows Back to editing
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.queryByRole("complementary", { name: "Website pages and settings" })).toBeNull();
    expect(screen.getByRole("button", { name: "Back to editing" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mobile preview" }));
    expect(screen.getByRole("button", { name: "Mobile preview" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Back to editing" }));
    expect(
      screen.getByRole("complementary", { name: "Website pages and settings" }),
    ).toBeInTheDocument();
  });

  it("changes cover layout via visual selector and configures a featured performance", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    // Open hero layout selector
    await user.click(screen.getByRole("button", { name: "Change layout" }));
    const heroDialog = screen.getByRole("dialog", { name: /Main heading & cover photo options/i });
    await user.click(within(heroDialog).getByRole("radio", { name: "Photo beside text" }));
    await user.click(within(heroDialog).getByRole("button", { name: "Done" }));

    // Add Featured performance section and verify performances are automatically available
    const addBtns = screen.getAllByRole("button", { name: "Add section" });
    const lastAdd = addBtns.at(-1);
    if (!lastAdd) throw new Error("Expected an Add section button");
    await user.click(lastAdd);
    const gallery = screen.getByRole("dialog", { name: "Add a section" });
    await user.click(within(gallery).getByRole("button", { name: /Featured performance/i }));

    const featDialog = screen.getByRole("dialog", { name: /Featured performance options/i });
    await user.click(within(featDialog).getByLabelText("Choose a specific performance"));
    const select = within(featDialog).getByLabelText("Choose a performance");
    expect(select).toHaveTextContent("Spring Gala Concert");
    await user.click(within(featDialog).getByRole("button", { name: "Done" }));
  });

  it("opens Website settings and restricts Analytics when canManageTracking is false", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager canManageTracking={false} enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    await user.click(screen.getByRole("button", { name: "Website settings" }));
    const dialog = screen.getByRole("dialog", { name: "Website settings" });
    expect(within(dialog).getByRole("tab", { name: "Appearance" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Navigation" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Footer" })).toBeInTheDocument();
    expect(within(dialog).getByRole("tab", { name: "Files & documents" })).toBeInTheDocument();

    await user.click(within(dialog).getByRole("tab", { name: "Advanced" }));
    expect(within(dialog).queryByLabelText("Google Ads tag ID")).toBeNull();
  });

  it("publishes through confirmation dialog and verifies live publication", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);
    vi.mocked(api.publishOrganizationPublicWebsite).mockResolvedValue({
      version: 2,
      publishedAt: "2026-12-14T15:00:00.000Z",
    });
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue({
      generatedAt: "2026-12-14T15:00:00.000Z",
      organizationId: "org-1",
      version: 2,
      payload: {
        mediaFileIds: [],
        organizationName: "Test Chorus",
        performances: [],
        settings: {
          ...defaultSettings,
        },
        ticketBundles: [],
        timezone: "America/New_York",
      },
    });

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    await user.click(screen.getByRole("button", { name: "Publish changes" }));
    const confirmDialog = screen.getByRole("dialog", {
      name: "Publish changes to your website?",
    });
    expect(
      within(confirmDialog).getByRole("button", { name: "Preview first" }),
    ).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole("button", { name: "Publish changes" }));

    await waitFor(() => {
      expect(api.publishOrganizationPublicWebsite).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => expect(screen.getByText("Published")).toBeInTheDocument());
  });

  it("gives full section controls over a custom page header so it can be styled or deleted", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    await user.click(screen.getByRole("button", { name: "Add page" }));
    const addDialog = screen.getByRole("dialog", { name: "Add a page" });
    await user.type(within(addDialog).getByLabelText("Page name"), "Our Story");
    await user.click(within(addDialog).getByRole("button", { name: "Add page" }));

    // The page heading is a regular Main heading & cover photo section with full controls
    const headerToolbar = screen.getByRole("toolbar", {
      name: "Main heading & cover photo controls",
    });
    expect(within(headerToolbar).getByRole("button", { name: "Change layout" })).toBeVisible();
    await user.click(
      within(headerToolbar).getByRole("button", { name: "Delete Main heading & cover photo" }),
    );
    const deleteDialog = screen.getByRole("dialog", { name: "Delete this section?" });
    await user.click(within(deleteDialog).getByRole("button", { name: "Delete section" }));

    // Deleting the hero section removes the visible page banner completely (no forced header remains)
    expect(
      screen.queryByRole("toolbar", { name: "Main heading & cover photo controls" }),
    ).toBeNull();
    expect(screen.queryByLabelText("Add main heading…")).toBeNull();
  });

  it("opens Appearance, Navigation, and Footer settings directly from header and footer controls", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(defaultSettings);

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    // Clicking the site header brand opens Appearance settings with logo and header-name guidance
    await user.click(
      screen.getByRole("button", { name: "Test Chorus — edit logo and header branding" }),
    );
    let dialog = screen.getByRole("dialog", { name: "Website settings" });
    expect(within(dialog).getByText("Header name: Test Chorus")).toBeVisible();
    expect(within(dialog).getByRole("tab", { name: "Appearance" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    // Clicking Edit menu opens Navigation tab directly
    await user.click(screen.getByRole("button", { name: "Edit menu" }));
    dialog = screen.getByRole("dialog", { name: "Website settings" });
    expect(within(dialog).getByRole("tab", { name: "Navigation" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    // Clicking Edit footer opens Footer tab directly
    await user.click(screen.getByRole("button", { name: "Edit footer" }));
    dialog = screen.getByRole("dialog", { name: "Website settings" });
    expect(within(dialog).getByRole("tab", { name: "Footer" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(within(dialog).getByRole("button", { name: "Done" }));

    // Preview mode hides header and footer editor bars
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.queryByRole("toolbar", { name: "Website header controls" })).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "Website footer controls" })).toBeNull();
  });

  it("reverts unpublished draft changes back to the published website after returning to the editor", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue({
      ...defaultSettings,
      heroHeadline: "Draft Experiment Headline",
      draftRevision: 3,
      publicationVersion: 2,
      publishedAt: "2026-12-14T10:00:00.000Z",
      updatedAt: "2026-12-14T12:00:00.000Z",
    });
    vi.mocked(api.getPublishedOrganizationProjection).mockResolvedValue({
      generatedAt: "2026-12-14T10:00:00.000Z",
      organizationId: "org-1",
      version: 2,
      payload: {
        mediaFileIds: [],
        organizationName: "Test Chorus",
        performances: [],
        settings: {
          ...defaultSettings,
          heroHeadline: "Live Published Headline",
        },
        ticketBundles: [],
        timezone: "America/New_York",
      },
    });
    vi.mocked(api.updateOrganizationPublicWebsiteSettings).mockImplementation((payload) =>
      Promise.resolve({
        ...defaultSettings,
        ...payload,
        draftRevision: 4,
        publicationVersion: 2,
        publishedAt: "2026-12-14T10:00:00.000Z",
        updatedAt: "2026-12-14T12:05:00.000Z",
      }),
    );

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");
    expect(screen.getByText("Unpublished changes")).toBeVisible();
    expect(screen.getByText("Draft Experiment Headline")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Revert to published" }));
    const dialog = screen.getByRole("dialog", { name: "Revert draft to published website?" });
    await user.click(within(dialog).getByRole("button", { name: "Revert to published" }));

    await waitFor(() => {
      expect(screen.getByText("Live Published Headline")).toBeVisible();
    });
    expect(screen.getByText("Published")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Revert to published" })).toBeNull();
  });

  it("shows Not published yet without a revert action before the first publish", async () => {
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue({
      ...defaultSettings,
      publicationVersion: 0,
      publishedAt: null,
    });

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");
    expect(screen.getByText("Not published yet")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Revert to published" })).toBeNull();
  });

  it("shows built-in pages in the sidebar with a read-only preview of Performances", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue({
      ...defaultSettings,
      showBrandingHeaderFooter: true,
    });

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    const builtInNav = screen.getByRole("navigation", { name: "Built-in website pages" });
    expect(within(builtInNav).getByRole("button", { name: /^Performances\b/ })).toBeVisible();
    expect(within(builtInNav).getByRole("button", { name: /^Tickets\b/ })).toBeVisible();

    await user.click(within(builtInNav).getByRole("button", { name: /^Performances\b/ }));

    expect(screen.getByText("Automatic schedule · optional custom sections")).toBeVisible();
    expect(screen.getByRole("link", { name: "Manage Events" })).toHaveAttribute(
      "href",
      "/admin/events",
    );
    expect(screen.getByRole("heading", { name: "Upcoming performances" })).toBeVisible();
    expect(screen.getByText("Spring Gala Concert")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add section" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add section above schedule" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add section below schedule" })).toBeVisible();

    // Rename Performances via its dropdown menu.
    await user.click(
      within(builtInNav).getByRole("button", { name: "More options for Performances" }),
    );
    expect(screen.queryByRole("menuitem", { name: "Hide from navigation" })).toBeNull();
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    const renameDialog = screen.getByRole("dialog", { name: "Rename Performances" });
    await user.type(
      within(renameDialog).getByLabelText("Page heading (optional)"),
      "Concert Schedule",
    );
    await user.type(within(renameDialog).getByLabelText("Menu label (optional)"), "Concerts");
    await user.click(within(renameDialog).getByRole("button", { name: "Save labels" }));
    expect(within(builtInNav).getByRole("button", { name: /^Concerts\b/ })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Concert Schedule" })).toBeVisible();

    // Clicking Tickets built-in page shows its read-only summary card.
    await user.click(within(builtInNav).getByRole("button", { name: /^Tickets\b/ }));
    expect(screen.getAllByRole("link", { name: "Manage Tickets" })[0]).toHaveAttribute(
      "href",
      "/admin/tickets",
    );
    expect(screen.getByText("/tickets")).toBeVisible();

    // Hide Tickets from navigation via its dropdown menu.
    await user.click(within(builtInNav).getByRole("button", { name: "More options for Tickets" }));
    await user.click(screen.getByRole("menuitem", { name: "Hide from navigation" }));
    expect(within(builtInNav).queryByRole("button", { name: /^Tickets\b/ })).toBeNull();
  });

  it("preserves navigationOrder and externalWebsiteUrl across requestFrom and saves", async () => {
    const user = userEvent.setup();
    const settingsWithNavigationOrder: PublicWebsiteSettings = {
      ...defaultSettings,
      externalWebsiteUrl: "https://choir.example.org",
      navigationOrder: ["tickets", "performances"],
    };
    expect(requestFrom(settingsWithNavigationOrder)).toMatchObject({
      externalWebsiteUrl: "https://choir.example.org",
      navigationOrder: ["tickets", "performances"],
    });

    vi.mocked(api.getOrganizationPublicWebsiteSettings).mockResolvedValue(
      settingsWithNavigationOrder,
    );
    vi.mocked(api.updateOrganizationPublicWebsiteSettings).mockImplementation((req) =>
      Promise.resolve({
        ...settingsWithNavigationOrder,
        ...req,
        draftRevision: 2,
      }),
    );

    render(
      <SaveCoordinatorProvider>
        <PublicWebsiteManager enabled />
      </SaveCoordinatorProvider>,
    );
    await screen.findByTestId("website-visual-editor");

    await user.click(screen.getByRole("button", { name: "Add page" }));
    const addDialog = screen.getByRole("dialog", { name: "Add a page" });
    await user.type(within(addDialog).getByLabelText("Page name"), "About Us");
    await user.click(within(addDialog).getByRole("button", { name: "Add page" }));

    await waitFor(
      () => {
        expect(api.updateOrganizationPublicWebsiteSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            externalWebsiteUrl: "https://choir.example.org",
            navigationOrder: ["tickets", "performances"],
          }),
        );
      },
      { timeout: 3_000 },
    );
  });
});
