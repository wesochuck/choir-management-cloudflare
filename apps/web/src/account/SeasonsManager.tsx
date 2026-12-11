import type { DuesRecord, Season } from "@choir/contracts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@choir/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { CashDuesDialog } from "./components/SeasonsManager/CashDuesDialog";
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
  initialCashEntry,
}: {
  readonly enabled: boolean;
  readonly initialCashEntry?: boolean;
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
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tab, setTab] = useState<"settings" | "dues">("dues");
  const [selectedDuesSeasonId, setSelectedDuesSeasonId] = useState<string | null>(null);

  const saveSeasonMutation = useMutation({
    mutationFn: ({
      editing,
      payload,
    }: {
      readonly editing: Season | null;
      readonly payload: ReturnType<typeof seasonPayload>;
    }) =>
      editing ? updateOrganizationSeason(editing.id, payload) : createOrganizationSeason(payload),
    onError: (saveError: unknown) => {
      setError(apiError(saveError, "The season could not be saved."));
    },
    onMutate: () => {
      setError(null);
    },
    onSuccess: (saved, { editing }) => {
      setSeasonState((current) => {
        if (current.status !== "ready") return current;
        const seasons = editing
          ? current.seasons.map((season) => (season.id === saved.id ? saved : season))
          : [saved, ...current.seasons];
        return { seasons, status: "ready" };
      });
      setSeasonDialogOpen(false);
      setMessage(editing ? "Season updated." : "Season created.");
    },
  });

  const activateSeasonMutation = useMutation({
    mutationFn: (season: Season) => activateOrganizationSeason(season.id),
    onError: (activateError: unknown) => {
      setError(apiError(activateError, "The season could not be activated."));
    },
    onMutate: () => {
      setError(null);
    },
    onSuccess: (activated, season) => {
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
    },
  });

  const removeSeasonMutation = useMutation({
    mutationFn: (season: Season) => deleteOrganizationSeason(season.id),
    onError: (deleteError: unknown) => {
      setError(apiError(deleteError, "The season could not be deleted."));
    },
    onMutate: () => {
      setError(null);
    },
    onSuccess: (_result, season) => {
      setSeasonState((current) =>
        current.status === "ready"
          ? {
              seasons: current.seasons.filter((candidate) => candidate.id !== season.id),
              status: "ready",
            }
          : current,
      );
      setSelectedDuesSeasonId((selectedId) => (selectedId === season.id ? null : selectedId));
      setConfirmSeason(null);
      setMessage("Season deleted.");
    },
  });

  const refundMutation = useMutation({
    mutationFn: (duesId: string) => refundOrganizationDues(duesId),
    onError: (refundError: unknown) => {
      setError(apiError(refundError, "The dues could not be refunded."));
    },
    onMutate: () => {
      setError(null);
    },
    onSuccess: (refunded) => {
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
    },
  });

  const seasonBusy =
    saveSeasonMutation.isPending ||
    activateSeasonMutation.isPending ||
    removeSeasonMutation.isPending;
  const refundBusy = refundMutation.isPending;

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

  function saveSeason(): Promise<void> {
    const amount = Number(seasonForm.duesAmount);
    if (!seasonForm.name.trim()) {
      setError("Enter a season name.");
      return Promise.resolve();
    }
    if (!seasonForm.startsAt || !seasonForm.endsAt || seasonForm.endsAt < seasonForm.startsAt) {
      setError("The end date must be on or after the start date.");
      return Promise.resolve();
    }
    if (!seasonForm.duesAmount.trim() || !Number.isFinite(amount) || amount < 0) {
      setError("Enter a valid dues amount.");
      return Promise.resolve();
    }
    saveSeasonMutation.mutate({
      editing: editingSeason,
      payload: seasonPayload(seasonForm, timezone),
    });
    return Promise.resolve();
  }

  function activateSeason(season: Season): void {
    activateSeasonMutation.mutate(season);
  }

  function removeSeason(): Promise<void> {
    if (!confirmSeason) return Promise.resolve();
    removeSeasonMutation.mutate(confirmSeason);
    return Promise.resolve();
  }

  function refund(duesId: string): Promise<void> {
    refundMutation.mutate(duesId);
    return Promise.resolve();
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
            ) : (
              <CashDuesLauncher
                profilesState={profilesState}
                seasonState={seasonState}
                selectedSeason={selectedDuesSeasonId}
                initialOpen={initialCashEntry}
                onOpenProfile={onOpenProfile}
                retry={() => {
                  void profilesQuery.refetch();
                  void seasonsQuery.refetch();
                }}
              />
            )}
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
              onActivate={(season) => {
                activateSeason(season);
              }}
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

function CashDuesLauncher({
  profilesState,
  seasonState,
  selectedSeason,
  initialOpen,
  onOpenProfile,
  retry,
}: {
  profilesState: ProfilesState;
  seasonState: SeasonState;
  selectedSeason: string | null;
  initialOpen: boolean | undefined;
  onOpenProfile: (id: string) => void;
  retry: () => void;
}) {
  const [open, setOpen] = useState(initialOpen ?? false);
  if (profilesState.status === "error" || seasonState.status === "error")
    return (
      <p role="alert">
        Could not load the roster or seasons.{" "}
        <button className="text-button" onClick={retry}>
          Retry
        </button>
      </p>
    );
  if (profilesState.status !== "ready" || seasonState.status !== "ready")
    return (
      <button className="button button--primary" disabled>
        Record cash dues
      </button>
    );
  const activeSeason = seasonState.seasons.find((s) => s.isActive)?.id ?? "";
  return (
    <>
      <button
        className="button button--primary"
        disabled={!seasonState.seasons.length}
        onClick={() => {
          setOpen(true);
        }}
      >
        Record cash dues
      </button>
      {open && (
        <CashDuesDialog
          profiles={profilesState.profiles}
          seasons={seasonState.seasons}
          initialSeasonId={selectedSeason === "" ? activeSeason : (selectedSeason ?? activeSeason)}
          onClose={() => {
            setOpen(false);
          }}
          onOpenProfile={onOpenProfile}
        />
      )}
    </>
  );
}
