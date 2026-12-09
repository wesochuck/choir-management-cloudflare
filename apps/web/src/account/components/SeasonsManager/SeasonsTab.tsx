import type { Season } from "@choir/contracts";
import { DataTable, DropdownMenu } from "@choir/ui";

import { money, seasonDateLabel, type SeasonState } from "./types";

export function SeasonsTab({
  busy,
  onActivate,
  onAddSeason,
  onDelete,
  onEdit,
  seasonState,
  timezone,
}: {
  readonly busy: boolean;
  readonly onActivate: (season: Season) => void;
  readonly onAddSeason?: () => void;
  readonly onDelete: (season: Season) => void;
  readonly onEdit: (season: Season) => void;
  readonly seasonState: SeasonState;
  readonly timezone: string;
}) {
  if (seasonState.status === "loading") return <p>Loading seasons…</p>;
  if (seasonState.status === "error")
    return <p className="notice notice--error">Seasons could not be loaded.</p>;
  if (seasonState.seasons.length === 0) {
    return (
      <div className="empty-state">
        <p>No seasons created yet.</p>
        {onAddSeason ? (
          <button className="button button--primary" onClick={onAddSeason} type="button">
            Create your first season
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <DataTable
      columns={[
        {
          header: "Name",
          id: "name",
          render: (season) => <strong>{season.name}</strong>,
          sortValue: (season) => season.name,
        },
        {
          header: "Starts",
          id: "startsAt",
          render: (season) => seasonDateLabel(season.startsAt, timezone),
          sortValue: (season) => season.startsAt,
        },
        {
          header: "Ends",
          id: "endsAt",
          render: (season) => seasonDateLabel(season.endsAt, timezone),
          sortValue: (season) => season.endsAt,
        },
        {
          header: "Dues amount",
          id: "duesAmount",
          render: (season) => money(season.duesAmountCents),
          sortValue: (season) => season.duesAmountCents,
        },
        {
          header: "Status",
          id: "status",
          render: (season) =>
            season.isActive ? <span className="badge">Active</span> : "Inactive",
          sortValue: (season) => season.isActive,
        },
        {
          header: "Actions",
          id: "actions",
          mobileLabel: "Manage",
          render: (season) => (
            <div className="table-actions">
              {!season.isActive ? (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    onActivate(season);
                  }}
                  type="button"
                >
                  Make active
                </button>
              ) : null}
              <button
                className="text-button"
                disabled={busy}
                onClick={() => {
                  onEdit(season);
                }}
                type="button"
              >
                Edit
              </button>
              <button
                className="text-button text-button--danger"
                disabled={busy}
                onClick={() => {
                  onDelete(season);
                }}
                type="button"
              >
                Delete
              </button>
            </div>
          ),
        },
      ]}
      emptyMessage="No seasons yet. Add one to get started."
      initialSort={{ columnId: "startsAt", direction: "desc" }}
      keySelector={(season) => season.id}
      onRowClick={onEdit}
      renderMobileCard={(season) => (
        <div className="season-mobile-card">
          <div className="season-mobile-card__body">
            <div className="season-mobile-card__title-row">
              <strong className="season-mobile-card__name">{season.name}</strong>
              {season.isActive ? (
                <span className="status-pill season-mobile-card__status--active">Active</span>
              ) : (
                <span className="status-pill season-mobile-card__status--inactive">Inactive</span>
              )}
            </div>
            <p className="season-mobile-card__dates">
              {seasonDateLabel(season.startsAt, timezone)} –{" "}
              {seasonDateLabel(season.endsAt, timezone)}
            </p>
          </div>
          <div className="season-mobile-card__right">
            <span className="season-mobile-card__amount">{money(season.duesAmountCents)}</span>
            <DropdownMenu
              accessibleLabel={`Actions for ${season.name}`}
              items={[
                ...(!season.isActive
                  ? [
                      {
                        disabled: busy,
                        id: "activate",
                        label: "Make active",
                        onSelect: () => {
                          onActivate(season);
                        },
                      },
                    ]
                  : []),
                {
                  disabled: busy,
                  id: "edit",
                  label: "Edit season",
                  onSelect: () => {
                    onEdit(season);
                  },
                },
                {
                  disabled: busy,
                  id: "delete",
                  label: "Delete season",
                  onSelect: () => {
                    onDelete(season);
                  },
                  tone: "danger" as const,
                },
              ]}
              trigger={
                <button className="mobile-card__overflow" type="button">
                  <span aria-hidden="true">⋮</span>
                </button>
              }
            />
          </div>
        </div>
      )}
      rowLabel={(season) => `Edit season ${season.name}`}
      rows={seasonState.seasons}
    />
  );
}
