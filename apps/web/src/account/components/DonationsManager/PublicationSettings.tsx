import type { DonationPublication } from "@choir/contracts";
import { formatTimezoneName } from "@choir/domain";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useConfirmation } from "@choir/ui";
import {
  closeDonationPublication,
  listDonationPublications,
  saveDonationPublication,
} from "../../../api/donations";
import { queryKeys } from "../../../api/queryKeys";
import { usePersistedDraft } from "../../../persistence";

export function PublicationSettings() {
  const client = useQueryClient();
  const [publicationCursor, setPublicationCursor] = useState<string>();
  const { query, allPublications } = useAccumulatedPublications(publicationCursor);
  const [editingId, setEditingId] = useState("");

  const [starting, setStarting] = useState(false);
  const [newId, setNewId] = useState(() => crypto.randomUUID());
  const { confirm, confirmationDialog } = useConfirmation();
  const initialValue = useMemo(
    () => publicationDraft(query.data, allPublications, editingId, starting, newId),
    [query.data, allPublications, editingId, starting, newId],
  );
  const { draft, updateField, save, saving, error, dirty } = usePersistedDraft({
    initialValue,
    resourceKey: "donation-publication-settings",
    save: async (value) => {
      await saveDonationPublication({
        id: value.id,
        name: value.name,
        recognitionDate: value.recognitionDate || null,
        artworkDate: value.artworkDate || null,
        expectedRevision: value.revision,
        requestId: crypto.randomUUID(),
      });
      await client.invalidateQueries({ queryKey: queryKeys.organization.donationSettings });
      await client.invalidateQueries({
        queryKey: ["organization", "donations", "recognition"],
      });
      await client.invalidateQueries({
        queryKey: ["organization", "donation-settings", "publications"],
      });
      await client.invalidateQueries({
        queryKey: ["organization", "donations", "publication-review"],
      });
      setStarting(false);
      return { ...value, revision: value.revision + 1 };
    },
  });
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  async function handleCloseCurrentWindow(): Promise<void> {
    const current = query.data?.current;
    if (!current || current.closedAt) return;
    const ok = await confirm({
      title: `Close ${current.name} recognition window?`,
      description:
        "New opted-in gifts will wait in Awaiting next program until you open the next program. Program ad levels will be hidden on the Donate page.",
      confirmLabel: "Close recognition window",
    });
    if (!ok) return;
    setClosing(true);
    setCloseError(null);
    try {
      await closeDonationPublication({
        id: current.id,
        expectedRevision: current.revision,
        requestId: crypto.randomUUID(),
      });
      await client.invalidateQueries({ queryKey: queryKeys.organization.donationSettings });
      await client.invalidateQueries({
        queryKey: ["organization", "donation-settings", "publications"],
      });
      await client.invalidateQueries({
        queryKey: ["organization", "donations", "recognition"],
      });
      await client.invalidateQueries({
        queryKey: ["organization", "donations", "publication-review"],
      });
    } catch (err: unknown) {
      setCloseError(
        err instanceof Error ? err.message : "The recognition window could not be closed.",
      );
    } finally {
      setClosing(false);
    }
  }
  if (query.isPending) return <p>Loading publication settings…</p>;
  if (query.isError)
    return <p className="notice notice--error">Publication settings could not be loaded.</p>;
  if (!draft) return null;
  const cannotSwitch = dirty || saving || starting;
  const actionsDisabled = saving || closing || dirty;
  return (
    <section className="donation-section-card" aria-label="Publication recognition settings">
      <header className="donation-section-card__header">
        <div>
          <h3>Publication recognition</h3>
          <p>
            One named publication at a time. These optional dates apply to every donation level.
            Donations and artwork remain welcome after the dates; inclusion is no longer guaranteed.
          </p>
        </div>
      </header>
      <label className="field">
        Publication to edit
        <select
          disabled={cannotSwitch}
          value={editingId}
          onChange={(e) => {
            setEditingId(e.target.value);
          }}
        >
          <option value="">Current publication</option>
          {allPublications.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <PublicationPaginationControls
        disabled={cannotSwitch}
        hasCursor={Boolean(publicationCursor)}
        hasNext={Boolean(query.data.nextCursor)}
        onMore={() => {
          setPublicationCursor(query.data.nextCursor ?? undefined);
        }}
        onReset={() => {
          setPublicationCursor(undefined);
        }}
      />
      {query.data.current && !starting ? (
        <CurrentPublicationActions
          closed={Boolean(query.data.current.closedAt)}
          closing={closing}
          disabled={actionsDisabled}
          onCloseWindow={() => void handleCloseCurrentWindow()}
          onStartNext={() =>
            void confirm({
              title: "Start next publication?",
              description:
                "Existing donations and artwork links keep their original publication. Waiting opted-in donors will move into the new program's review list once saved.",
              confirmLabel: "Start next publication",
            }).then((ok) => {
              if (ok) {
                setNewId(crypto.randomUUID());
                setEditingId("");
                setStarting(true);
              }
            })
          }
        />
      ) : null}
      {closeError ? (
        <p role="alert" className="notice notice--error">
          {closeError}
        </p>
      ) : null}
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="field">
          Publication name
          <input
            required
            maxLength={120}
            value={draft.name}
            onChange={(e) => {
              updateField("name", e.target.value);
            }}
          />
        </label>
        <label className="field">
          Name-recognition cutoff (optional)
          <input
            type="date"
            value={draft.recognitionDate}
            onChange={(e) => {
              updateField("recognitionDate", e.target.value);
            }}
          />
        </label>
        <label className="field">
          Artwork deadline (optional)
          <input
            type="date"
            value={draft.artworkDate}
            onChange={(e) => {
              updateField("artworkDate", e.target.value);
            }}
          />
        </label>
        <p className="field-help">
          Dates remain open through 11:59 p.m. in{" "}
          {publicationTimezoneLabel(
            query.data.current?.timezone,
            draft.recognitionDate,
            draft.artworkDate,
          )}
          . Extending a date reevaluates late flags. Moving it earlier preserves submissions that
          were already on time.
        </p>
        {error ? (
          <p role="alert" className="notice notice--error">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <button
            className="button button--primary"
            disabled={saving || !draft.name.trim()}
            type="submit"
          >
            Save publication
          </button>
          {starting ? (
            <button
              className="button button--secondary"
              disabled={saving}
              onClick={() => {
                setStarting(false);
                setEditingId("");
              }}
              type="button"
            >
              Cancel
            </button>
          ) : null}
        </div>
      </form>
      {confirmationDialog}
    </section>
  );
}

function CurrentPublicationActions({
  closed,
  closing,
  disabled,
  onCloseWindow,
  onStartNext,
}: {
  readonly closed: boolean;
  readonly closing: boolean;
  readonly disabled: boolean;
  readonly onCloseWindow: () => void;
  readonly onStartNext: () => void;
}) {
  return (
    <div className="table-actions">
      <button
        className="button button--secondary"
        disabled={disabled}
        onClick={onStartNext}
        type="button"
      >
        Start next publication
      </button>
      {closed ? (
        <span className="status-pill status-pill--neutral">Recognition window closed</span>
      ) : (
        <button
          className="button button--subtle"
          disabled={disabled}
          onClick={onCloseWindow}
          type="button"
        >
          {closing ? "Closing…" : "Close recognition window"}
        </button>
      )}
    </div>
  );
}

function publicationTimezoneLabel(
  timezone: string | undefined,
  recognitionDate: string,
  artworkDate: string,
): string {
  return timezone
    ? formatTimezoneName(timezone, recognitionDate || artworkDate)
    : "the Organization timezone";
}

function useAccumulatedPublications(publicationCursor: string | undefined) {
  const query = useQuery({
    placeholderData: keepPreviousData,
    queryKey: queryKeys.organization.donationPublications(publicationCursor),
    queryFn: () => listDonationPublications(publicationCursor),
  });
  const [loadedPublications, setLoadedPublications] = useState<readonly DonationPublication[]>(
    () => query.data?.publications ?? [],
  );
  const [lastPublicationsData, setLastPublicationsData] = useState(query.data);
  if (query.data && query.data !== lastPublicationsData) {
    const nextData = query.data;
    setLastPublicationsData(nextData);
    setLoadedPublications((prev) => mergePublications(prev, nextData.publications));
  }
  const allPublications = useMemo(
    () =>
      query.data
        ? mergePublications(loadedPublications, query.data.publications)
        : loadedPublications,
    [loadedPublications, query.data],
  );
  return { query, allPublications };
}

function PublicationPaginationControls({
  disabled,
  hasCursor,
  hasNext,
  onMore,
  onReset,
}: {
  readonly disabled: boolean;
  readonly hasCursor: boolean;
  readonly hasNext: boolean;
  readonly onMore: () => void;
  readonly onReset: () => void;
}) {
  if (!hasCursor && !hasNext) return null;
  return (
    <div className="table-actions">
      {hasCursor ? (
        <button
          className="button button--secondary"
          disabled={disabled}
          type="button"
          onClick={onReset}
        >
          Reset to first page
        </button>
      ) : null}
      {hasNext ? (
        <button
          className="button button--secondary"
          disabled={disabled}
          type="button"
          onClick={onMore}
        >
          More publications
        </button>
      ) : null}
    </div>
  );
}

function mergePublications(
  existing: readonly DonationPublication[],
  incoming: readonly DonationPublication[],
): readonly DonationPublication[] {
  const byId = new Map<string, DonationPublication>();
  for (const publication of existing) {
    byId.set(publication.id, publication);
  }
  for (const publication of incoming) {
    byId.set(publication.id, publication);
  }
  return Array.from(byId.values());
}

function publicationDraft(
  data: { current: DonationPublication | null; publications: DonationPublication[] } | undefined,
  allPublications: readonly DonationPublication[],
  editingId: string,
  starting: boolean,
  newId: string,
) {
  if (!data) return null;
  const selected = allPublications.find((p) => p.id === editingId) ?? data.current;
  if (starting || !selected)
    return { id: newId, name: "", recognitionDate: "", artworkDate: "", revision: 0 };
  return {
    ...selected,
    recognitionDate: selected.recognitionDate ?? "",
    artworkDate: selected.artworkDate ?? "",
  };
}
