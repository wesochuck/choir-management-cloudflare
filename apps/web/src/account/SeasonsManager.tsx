import type { DuesRecord, Season } from "@choir/contracts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import {
  activateOrganizationSeason,
  createOrganizationSeason,
  deleteOrganizationSeason,
  listOrganizationDues,
  listOrganizationSeasons,
  queryKeys,
  refundOrganizationDues,
  updateOrganizationSeason,
} from "../api";
import {
  organizationCalendarSettingsQueryOptions,
  organizationProfilesQueryOptions,
} from "./hooks/organizationQueries";
import { DeleteSeasonDialog } from "./components/SeasonsManager/DeleteSeasonDialog";
import { DuesTab } from "./components/SeasonsManager/DuesTab";
import { SeasonDialog } from "./components/SeasonsManager/SeasonDialog";
import { SeasonsTab } from "./components/SeasonsManager/SeasonsTab";
import {
  apiError,
  defaultDuesSeasonId,
  emptySeasonForm,
  seasonFormFor,
  seasonPayload,
  type DuesState,
  type ProfilesState,
  type SeasonForm,
  type SeasonState,
} from "./components/SeasonsManager/types";

export function SeasonsManager({
  enabled,
  onOpenProfile,
}: {
  readonly enabled: boolean;
  readonly onOpenProfile: (profileId: string) => void;
}) {
  const queryClient = useQueryClient();
  const calendarQuery = useQuery({ ...organizationCalendarSettingsQueryOptions(), enabled });
  const seasonsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => listOrganizationSeasons(signal),
    queryKey: queryKeys.organization.seasons,
  });
  const duesQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => listOrganizationDues(signal),
    queryKey: queryKeys.organization.dues,
  });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });

  const timezone = calendarQuery.data?.timezone ?? "UTC";
  const seasonState: SeasonState = useMemo(
    () =>
      seasonsQuery.isError
        ? { status: "error" }
        : seasonsQuery.data !== undefined
          ? { seasons: seasonsQuery.data, status: "ready" }
          : { status: "loading" },
    [seasonsQuery.data, seasonsQuery.isError],
  );
  const duesState: DuesState = useMemo(
    () =>
      duesQuery.isError
        ? { status: "error" }
        : duesQuery.data !== undefined
          ? { dues: duesQuery.data, status: "ready" }
          : { status: "loading" },
    [duesQuery.data, duesQuery.isError],
  );
  const profilesState: ProfilesState = useMemo(
    () =>
      profilesQuery.isError
        ? { status: "error" }
        : profilesQuery.data !== undefined
          ? { profiles: profilesQuery.data, status: "ready" }
          : { status: "loading" },
    [profilesQuery.data, profilesQuery.isError],
  );

  const setSeasonState = useCallback(
    (updater: (current: SeasonState) => SeasonState) => {
      const next = updater(seasonState);
      if (next.status === "ready") {
        queryClient.setQueryData<Season[]>(queryKeys.organization.seasons, [...next.seasons]);
        void queryClient.invalidateQueries({ queryKey: queryKeys.organization.myDues });
      }
    },
    [queryClient, seasonState],
  );
  const setDuesState = useCallback(
    (updater: (current: DuesState) => DuesState) => {
      const next = updater(duesState);
      if (next.status === "ready") {
        queryClient.setQueryData<DuesRecord[]>(queryKeys.organization.dues, [...next.dues]);
        void queryClient.invalidateQueries({ queryKey: queryKeys.organization.myDues });
      }
    },
    [duesState, queryClient],
  );

  const [confirmSeason, setConfirmSeason] = useState<Season | null>(null);
  const [editingSeason, setEditingSeason] = useState<Season | null>(null);
  const [seasonDialogOpen, setSeasonDialogOpen] = useState(false);
  const [seasonForm, setSeasonForm] = useState<SeasonForm>(() => emptySeasonForm("UTC"));
  const [refundId, setRefundId] = useState<string | null>(null);
  const [seasonBusy, setSeasonBusy] = useState(false);
  const [refundBusy, setRefundBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tab, setTab] = useState<"settings" | "dues">("dues");
  const [selectedDuesSeasonId, setSelectedDuesSeasonId] = useState<string | null>(null);

  const profilesById = useMemo(
    () =>
      new Map(
        profilesState.status === "ready"
          ? profilesState.profiles.map((profile) => [profile.id, profile] as const)
          : [],
      ),
    [profilesState],
  );

  function openSeasonDialog(season: Season | null = null) {
    setError(null);
    setMessage(null);
    setEditingSeason(season);
    setSeasonForm(seasonFormFor(season, timezone));
    setSeasonDialogOpen(true);
  }

  async function saveSeason() {
    const amount = Number(seasonForm.duesAmount);
    if (!seasonForm.name.trim()) {
      setError("Enter a season name.");
      return;
    }
    if (!seasonForm.startsAt || !seasonForm.endsAt || seasonForm.endsAt < seasonForm.startsAt) {
      setError("The end date must be on or after the start date.");
      return;
    }
    if (!seasonForm.duesAmount.trim() || !Number.isFinite(amount) || amount < 0) {
      setError("Enter a valid dues amount.");
      return;
    }
    setSeasonBusy(true);
    setError(null);
    try {
      const payload = seasonPayload(seasonForm, timezone);
      const saved = editingSeason
        ? await updateOrganizationSeason(editingSeason.id, payload)
        : await createOrganizationSeason(payload);
      setSeasonState((current) => {
        if (current.status !== "ready") return current;
        const seasons = editingSeason
          ? current.seasons.map((season) => (season.id === saved.id ? saved : season))
          : [saved, ...current.seasons];
        return { seasons, status: "ready" };
      });
      setSeasonDialogOpen(false);
      setMessage(editingSeason ? "Season updated." : "Season created.");
    } catch (saveError: unknown) {
      setError(apiError(saveError, "The season could not be saved."));
    } finally {
      setSeasonBusy(false);
    }
  }

  async function activateSeason(season: Season) {
    setSeasonBusy(true);
    setError(null);
    try {
      const activated = await activateOrganizationSeason(season.id);
      setSeasonState((current) =>
        current.status === "ready"
          ? {
              seasons: current.seasons.map((candidate) =>
                candidate.id === activated.id ? activated : { ...candidate, isActive: false },
              ),
              status: "ready",
            }
          : current,
      );
      setSelectedDuesSeasonId(activated.id);
      setMessage(`${season.name} is now active.`);
    } catch (activateError: unknown) {
      setError(apiError(activateError, "The season could not be activated."));
    } finally {
      setSeasonBusy(false);
    }
  }

  async function removeSeason() {
    if (!confirmSeason) return;
    setSeasonBusy(true);
    setError(null);
    try {
      await deleteOrganizationSeason(confirmSeason.id);
      setSeasonState((current) =>
        current.status === "ready"
          ? {
              seasons: current.seasons.filter((season) => season.id !== confirmSeason.id),
              status: "ready",
            }
          : current,
      );
      setSelectedDuesSeasonId((selectedId) =>
        selectedId === confirmSeason.id ? null : selectedId,
      );
      setConfirmSeason(null);
      setMessage("Season deleted.");
    } catch (deleteError: unknown) {
      setError(apiError(deleteError, "The season could not be deleted."));
    } finally {
      setSeasonBusy(false);
    }
  }

  async function refund(duesId: string) {
    setRefundBusy(true);
    setError(null);
    try {
      const refunded = await refundOrganizationDues(duesId);
      setDuesState((current) =>
        current.status === "ready"
          ? {
              dues: current.dues.map((dues) => (dues.id === refunded.id ? refunded : dues)),
              status: "ready",
            }
          : current,
      );
      setRefundId(null);
      setMessage("Dues refunded.");
    } catch (refundError: unknown) {
      setError(apiError(refundError, "The dues could not be refunded."));
    } finally {
      setRefundBusy(false);
    }
  }

  if (!enabled) return null;
  const duesSeasonId =
    selectedDuesSeasonId ??
    (seasonState.status === "ready" ? defaultDuesSeasonId(seasonState.seasons) : null);

  return (
    <>
      <section className="panel" aria-label="Season and dues management">
        {error && !seasonDialogOpen && !confirmSeason ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        {message && !seasonDialogOpen && !confirmSeason ? (
          <p className="notice notice--success" role="status">
            {message}
          </p>
        ) : null}
        <Tabs onValueChange={setTab} value={tab}>
          <div className="seasons-manager-controls">
            <TabsList
              aria-label="Seasons and dues views"
              as="nav"
              className="ticketing-tabs seasons-manager-tabs"
            >
              <TabsTrigger aria-controls="dues-records-panel" id="dues-records-tab" value="dues">
                Dues records
              </TabsTrigger>
              <TabsTrigger
                aria-controls="season-settings-panel"
                id="season-settings-tab"
                value="settings"
              >
                Seasons
              </TabsTrigger>
            </TabsList>
            {tab === "settings" ? (
              <button
                className="button button--primary"
                onClick={() => {
                  openSeasonDialog();
                }}
                type="button"
              >
                Add season
              </button>
            ) : null}
          </div>
          <TabsContent
            aria-labelledby="season-settings-tab"
            id="season-settings-panel"
            value="settings"
          >
            <p className="seasons-manager-description seasons-manager-description--settings">
              Create seasons, set dues amounts, and choose which season is active.
            </p>
            <SeasonsTab
              busy={seasonBusy}
              onActivate={(season) => void activateSeason(season)}
              onAddSeason={() => {
                openSeasonDialog();
              }}
              onDelete={(season) => {
                setError(null);
                setMessage(null);
                setConfirmSeason(season);
              }}
              onEdit={openSeasonDialog}
              seasonState={seasonState}
              timezone={timezone}
            />
          </TabsContent>
          <TabsContent aria-labelledby="dues-records-tab" id="dues-records-panel" value="dues">
            <DuesTab
              busy={refundBusy}
              duesState={duesState}
              onOpenProfile={onOpenProfile}
              onSeasonFilterChange={setSelectedDuesSeasonId}
              profilesById={profilesById}
              refund={refund}
              refundId={refundId}
              seasonFilterId={duesSeasonId}
              seasonState={seasonState}
              setRefundId={setRefundId}
            />
          </TabsContent>
        </Tabs>
      </section>

      <SeasonDialog
        editingSeason={editingSeason}
        error={error}
        onClose={() => {
          if (!seasonBusy) {
            setError(null);
            setSeasonDialogOpen(false);
          }
        }}
        open={seasonDialogOpen}
        saveSeason={saveSeason}
        seasonBusy={seasonBusy}
        seasonForm={seasonForm}
        setSeasonForm={setSeasonForm}
      />

      <DeleteSeasonDialog
        confirmSeason={confirmSeason}
        error={error}
        onClose={() => {
          if (!seasonBusy) {
            setError(null);
            setConfirmSeason(null);
          }
        }}
        open={confirmSeason !== null}
        removeSeason={removeSeason}
        seasonBusy={seasonBusy}
      />
    </>
  );
}
