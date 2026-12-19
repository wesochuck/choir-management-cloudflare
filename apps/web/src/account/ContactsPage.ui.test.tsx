import { contactSchema, type Contact } from "@choir/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as api_contacts from "../api/contacts";
import * as api_profiles from "../api/profiles";
import { ContactsPage } from "./ContactsPage";

const contact1 = contactSchema.parse({
  createdAt: "2026-08-01T00:00:00.000Z",
  displayName: "Alice Allison",
  email: "alice@example.com",
  firstName: "Alice",
  id: "11111111-1111-4111-8111-111111111111",
  lastName: "Allison",
  normalizedEmail: "alice@example.com",
  normalizedPhone: null,
  phone: null,
  profileId: null,
  source: "Web",
  updatedAt: "2026-08-01T00:00:00.000Z",
});

describe("ContactsPage list synchronization (#168)", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.restoreAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: Infinity,
        },
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("updates list count and rows immediately after creating a contact without manual reload", async () => {
    let contactsList: Contact[] = [];

    vi.spyOn(api_contacts, "listAllOrganizationContacts").mockImplementation(() =>
      Promise.resolve({
        contacts: contactsList,
        memberships: [],
        preferences: [],
      }),
    );
    vi.spyOn(api_contacts, "listOrganizationContactLists").mockResolvedValue([]);
    vi.spyOn(api_profiles, "listOrganizationProfiles").mockResolvedValue([]);
    vi.spyOn(api_contacts, "createOrganizationContact").mockImplementation((input) => {
      const created = contactSchema.parse({
        createdAt: "2026-08-01T00:00:00.000Z",
        displayName: input.displayName ?? null,
        email: input.email ?? null,
        firstName: input.firstName ?? null,
        id: "22222222-2222-4222-8222-222222222222",
        lastName: input.lastName ?? null,
        normalizedEmail: input.email?.toLowerCase() ?? null,
        normalizedPhone: null,
        phone: input.phone ?? null,
        profileId: null,
        source: input.source ?? null,
        updatedAt: "2026-08-01T00:00:00.000Z",
      });
      contactsList = [created];
      return Promise.resolve(created);
    });

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ContactsPage enabled />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("0 shown")).toBeInTheDocument();
    expect(screen.getByText("No contacts yet")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add contact" }));
    expect(await screen.findByRole("dialog", { name: "Add contact" })).toBeInTheDocument();

    const firstNameInput = screen.getByLabelText("First name");
    await user.type(firstNameInput, "Alice");
    const lastNameInput = screen.getByLabelText("Last name");
    await user.type(lastNameInput, "Allison");
    const emailInput = screen.getByLabelText("Email");
    await user.type(emailInput, "alice@example.com");

    await user.click(screen.getByRole("button", { name: "Create contact" }));

    // Verify contact dialog closes and row + count appear immediately
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(screen.getByText("Contact created.")).toBeInTheDocument();
    expect(screen.getByText("1 shown")).toBeInTheDocument();
    expect(screen.getAllByText("Alice Allison").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("No contacts yet")).not.toBeInTheDocument();
  });

  it("updates list count and removes row immediately after deleting a contact without manual reload", async () => {
    let contactsList: Contact[] = [contact1];

    vi.spyOn(api_contacts, "listAllOrganizationContacts").mockImplementation(() =>
      Promise.resolve({
        contacts: contactsList,
        memberships: [],
        preferences: [],
      }),
    );
    vi.spyOn(api_contacts, "listOrganizationContactLists").mockResolvedValue([]);
    vi.spyOn(api_profiles, "listOrganizationProfiles").mockResolvedValue([]);
    vi.spyOn(api_contacts, "deleteOrganizationContact").mockImplementation(() => {
      contactsList = [];
      return Promise.resolve();
    });

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ContactsPage enabled />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("1 shown")).toBeInTheDocument();
    expect(screen.getAllByText("Alice Allison").length).toBeGreaterThanOrEqual(1);

    const [deleteBtn] = screen.getAllByRole("button", { name: "Delete Alice Allison" });
    expect(deleteBtn).toBeDefined();
    if (deleteBtn) {
      await user.click(deleteBtn);
    }

    const confirmDialog = await screen.findByRole("dialog", { name: "Delete contact?" });
    expect(confirmDialog).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete contact" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(screen.getByText("Contact deleted.")).toBeInTheDocument();
    expect(screen.getByText("0 shown")).toBeInTheDocument();
    expect(screen.queryByText("Alice Allison")).not.toBeInTheDocument();
  });

  it("leaves row visible and displays error message when deletion fails", async () => {
    vi.spyOn(api_contacts, "listAllOrganizationContacts").mockResolvedValue({
      contacts: [contact1],
      memberships: [],
      preferences: [],
    });
    vi.spyOn(api_contacts, "listOrganizationContactLists").mockResolvedValue([]);
    vi.spyOn(api_profiles, "listOrganizationProfiles").mockResolvedValue([]);
    vi.spyOn(api_contacts, "deleteOrganizationContact").mockRejectedValue(
      new Error("Network failure deleting contact"),
    );

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ContactsPage enabled />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("1 shown")).toBeInTheDocument();
    expect(screen.getAllByText("Alice Allison").length).toBeGreaterThanOrEqual(1);

    const [deleteBtn] = screen.getAllByRole("button", { name: "Delete Alice Allison" });
    expect(deleteBtn).toBeDefined();
    if (deleteBtn) {
      await user.click(deleteBtn);
    }

    const confirmDialog = await screen.findByRole("dialog", { name: "Delete contact?" });
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete contact" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(screen.getByText("The contact could not be deleted.")).toBeInTheDocument();
    expect(screen.getAllByText("Alice Allison").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("1 shown")).toBeInTheDocument();
  });

  it("opens contact details on row click and renders Delete to the left of Edit without a chevron", async () => {
    vi.spyOn(api_contacts, "listAllOrganizationContacts").mockResolvedValue({
      contacts: [contact1],
      memberships: [],
      preferences: [],
    });
    vi.spyOn(api_contacts, "listOrganizationContactLists").mockResolvedValue([]);
    vi.spyOn(api_profiles, "listOrganizationProfiles").mockResolvedValue([]);
    const detailSpy = vi.spyOn(api_contacts, "getOrganizationContactDetail").mockResolvedValue({
      activity: { donationCount: 0, ticketPurchaseCount: 0, ticketPurchases: [] },
      contact: contact1,
      lastEmailAt: null,
      linkedProfile: null,
      listIds: [],
      lists: [],
      preferences: [],
    });

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ContactsPage enabled />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("1 shown")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Show details for Alice Allison" }),
    ).not.toBeInTheDocument();

    const table = screen.getByRole("table");
    const row = within(table).getByRole("row", { name: "View details for Alice Allison" });
    const rowButtons = within(row).getAllByRole("button");
    expect(rowButtons.map((btn) => btn.getAttribute("aria-label"))).toEqual([
      "Delete Alice Allison",
      "Edit Alice Allison",
    ]);

    await user.click(within(row).getByText("Alice Allison"));
    expect(detailSpy).toHaveBeenCalledWith(contact1.id, expect.any(AbortSignal));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("keeps the search input focused and previous rows visible while a search query is in flight", async () => {
    const contact2 = contactSchema.parse({
      createdAt: "2026-08-01T00:00:00.000Z",
      displayName: "Crystal Harford",
      email: "crystal@example.com",
      firstName: "Crystal",
      id: "33333333-3333-4333-8333-333333333333",
      lastName: "Harford",
      normalizedEmail: "crystal@example.com",
      normalizedPhone: null,
      phone: null,
      profileId: null,
      source: "Web",
      updatedAt: "2026-08-01T00:00:00.000Z",
    });

    let resolveSearch: ((value: api_contacts.ContactsListResult) => void) | undefined;
    let firstSearchSignal: AbortSignal | undefined;

    vi.spyOn(api_contacts, "listAllOrganizationContacts").mockImplementation((filters, signal) => {
      if (filters.query === "cry") {
        firstSearchSignal = signal;
        return new Promise<api_contacts.ContactsListResult>((resolve) => {
          resolveSearch = resolve;
        });
      }
      if (filters.query === "crys") {
        return Promise.resolve({
          contacts: [contact2],
          memberships: [],
          preferences: [],
        });
      }
      return Promise.resolve({
        contacts: [contact1, contact2],
        memberships: [],
        preferences: [],
      });
    });
    vi.spyOn(api_contacts, "listOrganizationContactLists").mockResolvedValue([]);
    vi.spyOn(api_profiles, "listOrganizationProfiles").mockResolvedValue([]);

    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <ContactsPage enabled />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("2 shown")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Search by name, email, or phone");
    await user.type(searchInput, "cry");

    // Wait for the debounced request for "cry" to be dispatched.
    await waitFor(() => {
      expect(resolveSearch).toBeDefined();
    });

    // While the search request is in flight, the search input stays mounted & focused,
    // the loading banner does not replace the screen, and previous rows remain visible.
    expect(searchInput).toBeInTheDocument();
    expect(searchInput).toHaveFocus();
    expect(searchInput).toHaveValue("cry");
    expect(screen.queryByText("Loading contacts…")).not.toBeInTheDocument();
    expect(screen.getByText("2 shown")).toBeInTheDocument();

    // Typing another character cancels the stale request and resolves with filtered results.
    await user.type(searchInput, "s");

    await waitFor(() => {
      expect(screen.getByText("1 shown")).toBeInTheDocument();
    });
    expect(firstSearchSignal?.aborted).toBe(true);
    expect(screen.getAllByText("Crystal Harford").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Alice Allison")).not.toBeInTheDocument();
    expect(searchInput).toHaveFocus();
  });
});
