import type { OrganizationVenue } from "@choir/contracts";
import { DataTable, Dialog, DialogClose, DropdownMenu } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AuthApiError } from "../api/client";
import {
  createOrganizationVenue,
  deleteOrganizationVenue,
  updateOrganizationVenue,
} from "../api/events";
import { queryKeys } from "../api/queryKeys";
import { organizationVenuesQueryOptions } from "./hooks/organizationQueries";
import { OrganizationMfaPrompt } from "./OrganizationMfaPrompt";

type VenueState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly venues: readonly OrganizationVenue[] };

function venueReturnLabel(returnTo: string): string {
  return returnTo.startsWith("/admin/events") ? "Back to event" : "Back";
}

// eslint-disable-next-line complexity -- this page coordinates loading, editing, and deletion dialogs.
export function VenuesPage({
  enabled,
  initialAction = null,
  navigate,
  returnTo = null,
}: {
  readonly enabled: boolean;
  readonly initialAction?: "create" | null | undefined;
  readonly navigate?: ((href: string) => void) | undefined;
  readonly returnTo?: string | null | undefined;
}) {
  const queryClient = useQueryClient();
  const [address, setAddress] = useState("");
  const [confirmVenue, setConfirmVenue] = useState<OrganizationVenue | null>(null);
  const [createOpen, setCreateOpen] = useState(initialAction === "create");
  const [editingVenue, setEditingVenue] = useState<OrganizationVenue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [success, setSuccess] = useState<string | null>(null);

  function goBack(): void {
    if (!returnTo) return;
    if (navigate) {
      navigate(returnTo);
    } else {
      window.location.assign(returnTo);
    }
  }

  const venuesQuery = useQuery({
    ...organizationVenuesQueryOptions(),
    enabled,
  });

  const state: VenueState = useMemo(
    () =>
      venuesQuery.isError
        ? { status: "error" }
        : venuesQuery.data !== undefined
          ? { status: "ready", venues: venuesQuery.data }
          : { status: "loading" },
    [venuesQuery.data, venuesQuery.isError],
  );

  const filteredVenues = useMemo(() => {
    if (state.status !== "ready") return [];
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return state.venues;
    return state.venues.filter((venue) =>
      `${venue.name} ${venue.address}`.toLocaleLowerCase().includes(normalized),
    );
  }, [query, state]);

  const saveVenueMutation = useMutation({
    mutationFn: (input: {
      readonly address: string;
      readonly editingId: string | null;
      readonly name: string;
    }) =>
      input.editingId
        ? updateOrganizationVenue(input.editingId, input.name, input.address)
        : createOrganizationVenue(input.name, input.address),
    onSuccess: (venue) => {
      queryClient.setQueryData<OrganizationVenue[]>(queryKeys.organization.venues, (current) =>
        [...(current ?? []).filter(({ id }) => id !== venue.id), venue].toSorted((left, right) =>
          left.name.localeCompare(right.name),
        ),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.venues });
    },
  });

  const removeVenueMutation = useMutation({
    mutationFn: (venueId: string) => deleteOrganizationVenue(venueId),
    onSuccess: (_result, venueId) => {
      queryClient.setQueryData<OrganizationVenue[]>(queryKeys.organization.venues, (current) =>
        (current ?? []).filter((candidate) => candidate.id !== venueId),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.organization.venues });
    },
  });

  const busy = saveVenueMutation.isPending || removeVenueMutation.isPending;

  async function saveVenue() {
    setError(null);
    try {
      await saveVenueMutation.mutateAsync({
        address,
        editingId: editingVenue?.id ?? null,
        name,
      });
      setName("");
      setAddress("");
      setCreateOpen(false);
      setEditingVenue(null);
      setSuccess(editingVenue ? "Venue updated." : "Venue created.");
    } catch (createError: unknown) {
      setError(
        createError instanceof AuthApiError
          ? createError.message
          : editingVenue
            ? "The venue could not be updated."
            : "The venue could not be created.",
      );
    }
  }

  function openCreateDialog(): void {
    setError(null);
    setSuccess(null);
    setEditingVenue(null);
    setName("");
    setAddress("");
    setCreateOpen(true);
  }

  function openEditDialog(venue: OrganizationVenue): void {
    setError(null);
    setSuccess(null);
    setEditingVenue(venue);
    setName(venue.name);
    setAddress(venue.address);
    setCreateOpen(true);
  }

  async function removeVenue() {
    if (!confirmVenue) return;
    setError(null);
    try {
      await removeVenueMutation.mutateAsync(confirmVenue.id);
      setConfirmVenue(null);
      setSuccess("Venue deleted.");
    } catch (deleteError: unknown) {
      setError(
        deleteError instanceof AuthApiError
          ? deleteError.message
          : "The venue could not be deleted.",
      );
    }
  }

  const heading = (
    <div className="page-heading page-heading--actions">
      <div>
        <h1>Venues</h1>
        <p className="page-heading__description">
          Manage performance and rehearsal venues and locations.
        </p>
      </div>
      {enabled ? (
        <div className="page-heading__actions">
          {returnTo ? (
            <button className="button button--secondary" onClick={goBack} type="button">
              ← {venueReturnLabel(returnTo)}
            </button>
          ) : null}
          <button className="button button--primary" onClick={openCreateDialog} type="button">
            Add venue
          </button>
        </div>
      ) : null}
    </div>
  );

  if (!enabled) {
    return (
      <>
        {heading}
        <OrganizationMfaPrompt message="Verify Organization MFA to manage venues." />
      </>
    );
  }

  return (
    <>
      {heading}
      {error && !createOpen && !confirmVenue ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {success && !createOpen && !confirmVenue ? (
        <div
          className="notice notice--success flex flex-wrap items-center justify-between gap-2"
          role="status"
        >
          <span>{success}</span>
          {returnTo ? (
            <button className="text-button" onClick={goBack} type="button">
              {venueReturnLabel(returnTo)} →
            </button>
          ) : null}
        </div>
      ) : null}
      {state.status === "loading" ? <p role="status">Loading venues…</p> : null}
      {state.status === "error" ? (
        <p className="notice notice--error" role="alert">
          Venues could not be loaded.
        </p>
      ) : null}
      {state.status === "ready" ? (
        <>
          {state.venues.length > 0 ? (
            <div className="venues-toolbar">
              <label className="search-field venues-toolbar__search">
                <span className="sr-only">Filter venues</span>
                <input
                  onChange={(change) => {
                    setQuery(change.target.value);
                  }}
                  placeholder="Filter venues"
                  type="search"
                  value={query}
                />
              </label>
              <span aria-live="polite" className="venues-toolbar__count">
                {filteredVenues.length} {filteredVenues.length === 1 ? "venue" : "venues"}
              </span>
            </div>
          ) : null}
          <DataTable
            columns={[
              {
                header: "Venue",
                id: "name",
                render: (venue) => <strong>{venue.name}</strong>,
                sortValue: (venue) => venue.name,
              },
              {
                header: "Address",
                id: "address",
                render: (venue) => venue.address || "No address",
                sortValue: (venue) => venue.address,
              },
              {
                header: "Actions",
                id: "actions",
                mobileLabel: "Manage",
                render: (venue) => (
                  <div className="table-actions">
                    <button
                      className="button button--secondary button--small"
                      onClick={() => {
                        openEditDialog(venue);
                      }}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="button button--danger button--small"
                      onClick={() => {
                        setError(null);
                        setSuccess(null);
                        setConfirmVenue(venue);
                      }}
                      type="button"
                    >
                      Delete
                    </button>
                  </div>
                ),
              },
            ]}
            emptyMessage={
              query.trim() ? "No venues match your filter." : "No venues have been created yet."
            }
            initialSort={{ columnId: "name", direction: "asc" }}
            keySelector={(venue) => venue.id}
            onRowClick={openEditDialog}
            renderMobileCard={(venue) => (
              <div className="venue-mobile-card">
                <div className="venue-mobile-card__body">
                  <strong className="venue-mobile-card__name">{venue.name}</strong>
                  <p className="venue-mobile-card__address">
                    <svg
                      aria-hidden="true"
                      className="venue-mobile-card__pin"
                      fill="none"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      viewBox="0 0 24 24"
                    >
                      <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
                      <circle cx="12" cy="11" r="2" />
                    </svg>
                    <span>{venue.address || "No address"}</span>
                  </p>
                </div>
                <DropdownMenu
                  accessibleLabel={`Actions for ${venue.name}`}
                  items={[
                    {
                      id: "edit",
                      label: "Edit venue",
                      onSelect: () => {
                        openEditDialog(venue);
                      },
                    },
                    {
                      id: "delete",
                      label: "Delete venue",
                      onSelect: () => {
                        setError(null);
                        setSuccess(null);
                        setConfirmVenue(venue);
                      },
                      tone: "danger",
                    },
                  ]}
                  trigger={
                    <button className="mobile-card__overflow" type="button">
                      <span aria-hidden="true">⋮</span>
                    </button>
                  }
                />
              </div>
            )}
            rowLabel={(venue) => `Edit ${venue.name}`}
            rows={filteredVenues}
          />
        </>
      ) : null}

      <Dialog
        description="Save an address once and reuse it when scheduling events."
        onClose={() => {
          if (!busy) {
            setCreateOpen(false);
            setEditingVenue(null);
          }
        }}
        open={createOpen}
        title={editingVenue ? "Edit venue" : "Add venue"}
      >
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void saveVenue();
          }}
        >
          {error ? (
            <p className="notice notice--error" id="venue-form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="field">
            <label htmlFor="venue-page-name">Name</label>
            <input
              aria-describedby={error ? "venue-form-error" : undefined}
              aria-invalid={Boolean(error)}
              id="venue-page-name"
              maxLength={500}
              onChange={(event) => {
                setName(event.target.value);
              }}
              required
              value={name}
            />
          </div>
          <div className="field">
            <label htmlFor="venue-page-address">Address</label>
            <textarea
              id="venue-page-address"
              maxLength={2000}
              onChange={(event) => {
                setAddress(event.target.value);
              }}
              rows={3}
              value={address}
            />
          </div>
          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" disabled={busy} type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              aria-busy={busy}
              className="button button--primary"
              disabled={busy}
              type="submit"
            >
              {busy ? "Saving…" : editingVenue ? "Save changes" : "Create venue"}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        description="Events using this venue may prevent deletion."
        onClose={() => {
          if (!busy) setConfirmVenue(null);
        }}
        open={confirmVenue !== null}
        title="Delete venue?"
      >
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <p>
          {confirmVenue
            ? `Delete ${confirmVenue.name}? This action cannot be undone.`
            : "Delete this venue?"}
        </p>
        <div className="dialog__actions">
          <button
            className="button button--secondary"
            onClick={() => {
              setConfirmVenue(null);
            }}
            type="button"
          >
            Cancel
          </button>
          <button
            className="button button--danger"
            disabled={busy}
            onClick={() => void removeVenue()}
            type="button"
          >
            {busy ? "Deleting…" : "Delete venue"}
          </button>
        </div>
      </Dialog>
    </>
  );
}
