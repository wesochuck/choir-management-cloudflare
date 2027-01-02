import type { RecognitionListing, RecognitionListingStatus } from "@choir/contracts";
import {
  withCsvExportTimestamp,
  recognitionExportFilename,
  renderRecognitionCsv,
} from "@choir/domain";
import { DataTable, Dialog, DialogClose, useConfirmation, type DataTableColumn } from "@choir/ui";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type SyntheticEvent } from "react";
import { queryKeys } from "../../../api/queryKeys";
import {
  combineRecognitionListings,
  listRecognitionListings,
  markRecognitionListingsIncluded,
  splitRecognitionListing,
  updateRecognitionListing,
} from "../../../api/donations";
import { money } from "./types";

function downloadCsv(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function statusLabel(listing: RecognitionListing): string {
  if (listing.status === "awaiting_next_program") return "Awaiting next program";
  if (listing.status === "in_review") {
    return listing.publicationName ? `In review (${listing.publicationName})` : "In review";
  }
  return listing.publicationName ? `Included in ${listing.publicationName}` : "Included";
}

function resolveInclusionTarget(
  listings: readonly RecognitionListing[],
  ids: readonly string[],
  publicationId: string,
  activePublicationId: string,
): { readonly error: string } | { readonly targetPubId: string } {
  const selectedListings = listings.filter((listing) => ids.includes(listing.id));
  const singleListingPublicationId =
    selectedListings.length === 1 ? selectedListings[0]?.publicationId : undefined;
  const distinctPubIds = new Set(
    selectedListings.map((l) => l.publicationId).filter((id): id is string => Boolean(id)),
  );
  if (!publicationId && distinctPubIds.size > 1) {
    return { error: "Select a specific program before marking listings from multiple programs." };
  }
  const targetPubId = publicationId || (singleListingPublicationId ?? activePublicationId);
  if (!targetPubId) {
    return { error: "Open or select a program before marking names as included." };
  }
  return { targetPubId };
}

// eslint-disable-next-line complexity -- Coordinates recognition queue tabs, display-name edits, combine/split, CSV export, and inclusion finalization.
export function ProgramRecognitionPanel({ timezone }: { readonly timezone: string | undefined }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RecognitionListingStatus>("awaiting_next_program");
  const [publicationId, setPublicationId] = useState("");
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [editingListing, setEditingListing] = useState<RecognitionListing | null>(null);
  const [editName, setEditName] = useState("");
  const [splittingListing, setSplittingListing] = useState<RecognitionListing | null>(null);
  const [exportNoticeOpen, setExportNoticeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();

  const query = useQuery({
    placeholderData: keepPreviousData,
    queryKey: queryKeys.organization.donationRecognition(status, publicationId || undefined),
    queryFn: () =>
      listRecognitionListings({
        status,
        ...(status !== "awaiting_next_program" && publicationId ? { publicationId } : {}),
      }),
  });

  const data = query.data;
  const listings = data?.listings ?? [];
  const publications = data?.publications ?? [];
  const activePublicationId =
    publicationId !== ""
      ? publicationId
      : (data?.currentPublication?.id ?? publications[0]?.id ?? "");
  const activePublication = publications.find((p) => p.id === activePublicationId) ?? null;

  async function refresh(): Promise<void> {
    setSelectedIds([]);
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["organization", "donations", "recognition"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["organization", "donations", "publication-review"],
      }),
    ]);
  }

  function toggleSelected(id: string): void {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSaveName(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!editingListing || !editName.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateRecognitionListing({
        displayName: editName.trim(),
        expectedRevision: editingListing.revision,
        listingId: editingListing.id,
        requestId: crypto.randomUUID(),
      });
      setEditingListing(null);
      setNotice("Display name updated.");
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Display name could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCombine(): Promise<void> {
    if (selectedIds.length < 2) return;
    const ok = await confirm({
      confirmLabel: "Combine listings",
      description:
        "Combine the selected listings into one program listing? Individual donation records remain unchanged and the combined total determines the giving level.",
      title: `Combine ${String(selectedIds.length)} listings?`,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await combineRecognitionListings({
        listingIds: [...selectedIds],
        requestId: crypto.randomUUID(),
      });
      setNotice("Listings combined.");
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Listings could not be combined.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSplit(listing: RecognitionListing, donationId: string): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await splitRecognitionListing({
        donationId,
        expectedRevision: listing.revision,
        listingId: listing.id,
        requestId: crypto.randomUUID(),
      });
      setSplittingListing(null);
      setNotice("Gift separated into its own listing.");
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gift could not be separated.");
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkIncluded(ids: readonly string[]): Promise<void> {
    const resolved = resolveInclusionTarget(listings, ids, publicationId, activePublicationId);
    if ("error" in resolved) {
      setError(resolved.error);
      return;
    }
    const { targetPubId } = resolved;
    const targetName =
      publications.find((p) => p.id === targetPubId)?.name ??
      activePublication?.name ??
      "the selected program";
    const ok = await confirm({
      confirmLabel: "Mark as included",
      description: `Mark ${String(ids.length)} ${ids.length === 1 ? "listing" : "listings"} as included in ${targetName}? Included names will not roll into the next program.`,
      title: "Finalize program inclusion?",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await markRecognitionListingsIncluded({
        listingIds: [...ids],
        publicationId: targetPubId,
        requestId: crypto.randomUUID(),
      });
      setNotice(
        `Marked ${String(ids.length)} ${ids.length === 1 ? "listing" : "listings"} as included in ${targetName}.`,
      );
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Inclusion could not be recorded.");
    } finally {
      setBusy(false);
    }
  }

  function handleExport(): void {
    if (!timezone) {
      setError("The Organization timezone is unavailable. Reload and try again.");
      return;
    }
    const createdAt = new Date();
    const csv = withCsvExportTimestamp(renderRecognitionCsv(listings), createdAt, timezone);
    const filename = recognitionExportFilename(
      status === "awaiting_next_program" ? null : (activePublication?.name ?? null),
      createdAt,
      timezone,
    );
    downloadCsv(filename, csv);
    setError(null);
    setNotice(null);
    setExportNoticeOpen(true);
  }

  const columns: DataTableColumn<RecognitionListing>[] = [
    {
      id: "select",
      header: "Select",
      render: (listing) =>
        listing.status !== "included" ? (
          <input
            aria-label={`Select ${listing.displayName}`}
            checked={selectedIds.includes(listing.id)}
            disabled={busy}
            onChange={() => {
              toggleSelected(listing.id);
            }}
            type="checkbox"
          />
        ) : null,
    },
    {
      id: "displayName",
      header: "Display name",
      sortValue: (listing) => listing.displayName.toLowerCase(),
      render: (listing) => (
        <div>
          <strong>{listing.displayName}</strong>
          {listing.givingLevelName ? (
            <div className="field-help">{listing.givingLevelName}</div>
          ) : null}
        </div>
      ),
    },
    {
      id: "gifts",
      header: "Gifts",
      sortValue: (listing) => listing.totalAmountCents,
      render: (listing) => (
        <div>
          <span>
            {listing.giftCount} {listing.giftCount === 1 ? "paid gift" : "paid gifts"}
          </span>
          <div className="field-help">{money(listing.totalAmountCents)}</div>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (listing) => statusLabel(listing),
      render: (listing) => (
        <span
          className={
            listing.status === "included"
              ? "status-pill status-pill--success"
              : listing.status === "in_review"
                ? "status-pill status-pill--info"
                : "status-pill status-pill--neutral"
          }
        >
          {statusLabel(listing)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      render: (listing) => (
        <div className="table-actions">
          <button
            className="button button--secondary button--small"
            disabled={busy}
            onClick={() => {
              setEditingListing(listing);
              setEditName(listing.displayName);
            }}
            type="button"
          >
            Edit name
          </button>
          {listing.status !== "included" && listing.giftCount > 1 ? (
            <button
              className="button button--subtle button--small"
              disabled={busy}
              onClick={() => {
                setSplittingListing(listing);
              }}
              type="button"
            >
              Split gifts
            </button>
          ) : null}
          {listing.status === "in_review" ? (
            <button
              className="button button--primary button--small"
              disabled={busy || !activePublicationId}
              onClick={() => void handleMarkIncluded([listing.id])}
              type="button"
            >
              Mark included
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const markableIds =
    selectedIds.length > 0 ? selectedIds : status === "in_review" ? listings.map((l) => l.id) : [];

  return (
    <section className="donation-section-card" aria-label="Program recognition">
      <header className="donation-section-card__header">
        <div>
          <h2>Program recognition</h2>
          <p>Paid or received gifts from donors who opted in.</p>
        </div>
        <div className="donation-section-card__actions">
          {selectedIds.length >= 2 && status !== "included" ? (
            <button
              className="button button--secondary button--sm"
              disabled={busy}
              onClick={() => void handleCombine()}
              type="button"
            >
              Combine selected ({selectedIds.length})
            </button>
          ) : null}
          <button
            className="button button--secondary button--sm"
            disabled={busy || listings.length === 0}
            onClick={handleExport}
            type="button"
          >
            Export names
          </button>
          {status === "in_review" ? (
            <button
              className="button button--primary button--sm"
              disabled={busy || markableIds.length === 0 || !activePublicationId}
              onClick={() => void handleMarkIncluded(markableIds)}
              type="button"
            >
              Mark as included
            </button>
          ) : null}
        </div>
      </header>

      <div className="table-actions" role="tablist" aria-label="Recognition status">
        <button
          aria-selected={status === "awaiting_next_program"}
          className={`button button--small ${status === "awaiting_next_program" ? "button--primary" : "button--secondary"}`}
          onClick={() => {
            setStatus("awaiting_next_program");
            setSelectedIds([]);
          }}
          role="tab"
          type="button"
        >
          Awaiting next program ({data?.awaitingCount ?? 0})
        </button>
        <button
          aria-selected={status === "in_review"}
          className={`button button--small ${status === "in_review" ? "button--primary" : "button--secondary"}`}
          onClick={() => {
            setStatus("in_review");
            setSelectedIds([]);
          }}
          role="tab"
          type="button"
        >
          In review ({data?.inReviewCount ?? 0})
        </button>
        <button
          aria-selected={status === "included"}
          className={`button button--small ${status === "included" ? "button--primary" : "button--secondary"}`}
          onClick={() => {
            setStatus("included");
            setSelectedIds([]);
          }}
          role="tab"
          type="button"
        >
          Included ({data?.includedCount ?? 0})
        </button>
      </div>

      {status !== "awaiting_next_program" ? (
        <div className="form-grid">
          <label className="field">
            Program
            <select
              onChange={(e) => {
                setPublicationId(e.target.value);
                setSelectedIds([]);
              }}
              value={publicationId}
            >
              <option value="">All programs</option>
              {publications.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="notice notice--info" role="status">
          {notice}
        </p>
      ) : null}

      {query.isPending ? (
        <p>Loading program recognition…</p>
      ) : query.isError ? (
        <p className="notice notice--error" role="alert">
          Program recognition could not be loaded.
        </p>
      ) : (
        <DataTable
          columns={columns}
          emptyMessage={
            status === "awaiting_next_program"
              ? "No donors are awaiting the next program."
              : status === "in_review"
                ? "No donors are currently in review."
                : "No donors have been marked included yet."
          }
          keySelector={(listing) => listing.id}
          rows={listings}
        />
      )}

      <Dialog
        description="Confirm or adjust how this donor's name will appear in the printed program."
        dirty={Boolean(editingListing && editName.trim() !== editingListing.displayName)}
        onClose={() => {
          setEditingListing(null);
        }}
        open={Boolean(editingListing)}
        title="Edit display name"
      >
        <form className="form-stack" onSubmit={(e) => void handleSaveName(e)}>
          <label className="field">
            Program display name
            <input
              maxLength={200}
              onChange={(e) => {
                setEditName(e.target.value);
              }}
              required
              value={editName}
            />
          </label>
          <div className="dialog__actions">
            <DialogClose asChild>
              <button className="button button--secondary" disabled={busy} type="button">
                Cancel
              </button>
            </DialogClose>
            <button
              className="button button--primary"
              disabled={busy || !editName.trim()}
              type="submit"
            >
              Save display name
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        description="Separate a gift into its own program recognition listing without changing the underlying donation."
        onClose={() => {
          setSplittingListing(null);
        }}
        open={Boolean(splittingListing)}
        title="Split combined gifts"
      >
        {splittingListing ? (
          <div className="form-stack">
            {splittingListing.gifts.map((gift) => (
              <div className="table-actions" key={gift.donationId}>
                <span>
                  {gift.buyerName} — {money(gift.amountCents)}
                </span>
                <button
                  className="button button--secondary button--small"
                  disabled={busy}
                  onClick={() => void handleSplit(splittingListing, gift.donationId)}
                  type="button"
                >
                  Separate
                </button>
              </div>
            ))}
            <div className="dialog__actions">
              <DialogClose asChild>
                <button className="button button--secondary" type="button">
                  Close
                </button>
              </DialogClose>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        footer={
          <DialogClose asChild>
            <button className="button button--primary" type="button">
              Got it
            </button>
          </DialogClose>
        }
        onClose={() => {
          setExportNoticeOpen(false);
        }}
        open={exportNoticeOpen}
        title="Recognition names exported"
      >
        <p>
          Your CSV download has started. Exporting doesn’t mark anyone included — mark names once
          the program is finalized.
        </p>
      </Dialog>

      {confirmationDialog}
    </section>
  );
}
