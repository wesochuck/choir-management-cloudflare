import { useOrganizationTimezone } from "../../useOrganizationTimezone";
import { OrganizationTimezoneStatus } from "../OrganizationTimezoneStatus";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type {
  AuditionStatus,
  OrganizationAudition,
  OrganizationAuditionCreateRequest,
  OrganizationAuditionSettings,
  OrganizationMembershipSummary,
  OrganizationProfile,
  OrganizationVenue,
} from "@choir/contracts";
import { auditionStatusSchema } from "@choir/contracts";
import { Tabs, TabsContent, TabsList, TabsTrigger, useConfirmation } from "@choir/ui";
import {
  convertOrganizationAudition,
  createOrganizationAudition,
  deleteOrganizationAudition,
  getOrganizationAuditionSettings,
  listOrganizationAuditions,
  queryKeys,
  updateOrganizationAudition,
  updateOrganizationAuditionSettings,
} from "../../../api";
import {
  organizationEventsQueryOptions,
  organizationMembershipsQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
  organizationVenuesQueryOptions,
} from "../../hooks/organizationQueries";
import { QRCodeShareCard } from "../../QRCodeShareCard";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";

import { localScheduleInputValue, slotUtcValue, STATUS_OPTIONS, fallbackSettings } from "./utils";

import { ManagerStatusPanel } from "./shared";

import type { Props, ManagerState, AuditionTab, AdministratorRecipient } from "./types";

import { SettingsForm } from "./settings";

import { AuditionTable, AuditionDialogs } from "./tableAndDialogs";

function deriveAdministratorRecipients(
  profiles: readonly OrganizationProfile[] | undefined,
  memberships: readonly OrganizationMembershipSummary[] | undefined,
): readonly AdministratorRecipient[] {
  if (!profiles || !memberships) return [];
  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
  const recipients: AdministratorRecipient[] = [];
  for (const membership of memberships) {
    if (
      (membership.role === "owner" || membership.role === "administrator") &&
      membership.profileId !== null
    ) {
      const profile = profilesById.get(membership.profileId);
      if (profile) {
        recipients.push({ email: membership.email, profile, role: membership.role });
      }
    }
  }
  return recipients;
}

function useAuditionResourceQueries(enabled: boolean) {
  const auditionsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => listOrganizationAuditions(signal),
    queryKey: queryKeys.organization.auditions,
  });
  const settingsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationAuditionSettings(signal),
    queryKey: queryKeys.organization.auditionSettings,
  });
  const eventsQuery = useQuery({ ...organizationEventsQueryOptions(), enabled });
  const venuesQuery = useQuery({ ...organizationVenuesQueryOptions(), enabled });
  const rosterConfigQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled,
  });
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });
  const membershipsQuery = useQuery({ ...organizationMembershipsQueryOptions(), enabled });
  const timezoneQuery = useOrganizationTimezone(enabled);

  const state: ManagerState = useMemo(() => {
    if (auditionsQuery.isError) return { status: "error" };
    if (auditionsQuery.data !== undefined) {
      return { auditions: auditionsQuery.data, status: "ready" };
    }
    return { status: "loading" };
  }, [auditionsQuery.data, auditionsQuery.isError]);

  const administratorRecipients = useMemo(
    () => deriveAdministratorRecipients(profilesQuery.data, membershipsQuery.data?.memberships),
    [membershipsQuery.data, profilesQuery.data],
  );

  return {
    administratorRecipients,
    performances: useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]),
    rosterConfiguration: rosterConfigQuery.data ?? null,
    settings: settingsQuery.data ?? fallbackSettings,
    settingsLoaded: settingsQuery.isSuccess || settingsQuery.isError,
    state,
    timezone: timezoneQuery.timezone,
    timezoneQuery,
    venues: useMemo(() => venuesQuery.data ?? [], [venuesQuery.data]),
  };
}

export function AuditionManager({ enabled }: Props) {
  const queryClient = useQueryClient();
  const { partLabel, performerLabelPlural } = useOrganizationTerminology();
  const {
    administratorRecipients,
    performances,
    rosterConfiguration,
    settings,
    settingsLoaded,
    state,
    timezone,
    timezoneQuery,
    venues,
  } = useAuditionResourceQueries(enabled);

  const [activeTab, setActiveTab] = useState<AuditionTab>("inquiries");
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OrganizationAudition | null>(null);
  const [schedule, setSchedule] = useState<OrganizationAudition | null>(null);
  const [scheduleTime, setScheduleTime] = useState("");
  const [customScheduleTime, setCustomScheduleTime] = useState("");
  const [confirm, setConfirm] = useState<{
    readonly action: "convert" | "delete";
    readonly audition: OrganizationAudition;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<AuditionStatus | "all">("all");
  const [search, setSearch] = useState("");
  const { confirm: requestConfirmation, confirmationDialog } = useConfirmation();

  const filteredAuditions = useMemo(() => {
    if (state.status !== "ready") return [];
    const query = search.trim().toLocaleLowerCase();
    return state.auditions.filter((audition) => {
      const matchesStatus = statusFilter === "all" || audition.status === statusFilter;
      const matchesSearch =
        !query ||
        `${audition.name} ${audition.email} ${audition.voicePart ?? ""}`
          .toLocaleLowerCase()
          .includes(query);
      return matchesStatus && matchesSearch;
    });
  }, [search, state, statusFilter]);

  function replaceAudition(updated: OrganizationAudition) {
    queryClient.setQueryData<OrganizationAudition[]>(queryKeys.organization.auditions, (current) =>
      (current ?? []).map((candidate) => (candidate.id === updated.id ? updated : candidate)),
    );
  }

  async function saveEdit(update: {
    readonly adminNotes: string;
    readonly availabilityNotes: string;
    readonly email: string;
    readonly experience: string;
    readonly name: string;
    readonly phone: string;
    readonly status: AuditionStatus;
    readonly voicePart: string;
  }) {
    if (!editing) return;
    const updated = await updateOrganizationAudition(editing.id, update);
    replaceAudition(updated);
    setEditing(null);
    setNotice("Audition updated.");
  }

  async function saveSettings(next: OrganizationAuditionSettings) {
    const saved = await updateOrganizationAuditionSettings(next);
    queryClient.setQueryData<OrganizationAuditionSettings>(
      queryKeys.organization.auditionSettings,
      (current) => ({
        ...saved,
        migrationReviews: current?.migrationReviews ?? saved.migrationReviews,
      }),
    );
    setNotice("Audition settings saved.");
  }

  async function requestSettingsTab(nextTab: AuditionTab): Promise<void> {
    if (activeTab === nextTab) return;
    if (nextTab === "settings" || !settingsDirty) {
      setActiveTab(nextTab);
      return;
    }
    const shouldDiscard = await requestConfirmation({
      confirmLabel: "Discard changes",
      description:
        "Your audition settings have unsaved changes. Save them from the floating save bar before leaving, or discard them to continue.",
      destructive: true,
      title: "Leave audition settings?",
    });
    if (!shouldDiscard) return;
    setSettingsDirty(false);
    setActiveTab(nextTab);
  }

  async function createAudition(next: OrganizationAuditionCreateRequest) {
    const created = await createOrganizationAudition(next);
    queryClient.setQueryData<OrganizationAudition[]>(
      queryKeys.organization.auditions,
      (current) => [created, ...(current ?? [])],
    );
    setCreateOpen(false);
    setNotice("Audition created.");
  }

  async function executeConfirm() {
    if (!confirm) return;
    setActionError(null);
    try {
      if (confirm.action === "delete") {
        await deleteOrganizationAudition(confirm.audition.id);
        queryClient.setQueryData<OrganizationAudition[]>(
          queryKeys.organization.auditions,
          (current) => (current ?? []).filter(({ id }) => id !== confirm.audition.id),
        );
        setNotice("Audition deleted.");
      } else {
        await convertOrganizationAudition(confirm.audition.id);
        replaceAudition({
          ...confirm.audition,
          status: "completed",
          updatedAt: new Date().toISOString(),
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles });
        setNotice("Audition converted to an Organization Profile.");
      }
      setConfirm(null);
    } catch {
      setActionError("That audition action could not be completed. Try again.");
    }
  }

  async function scheduleAudition() {
    if (!schedule || !scheduleTime || !timezone) return;
    setActionError(null);
    const scheduledTimeSlot = slotUtcValue(
      scheduleTime.slice(0, 10),
      scheduleTime.slice(11, 16),
      timezone,
    );
    if (!scheduledTimeSlot) {
      setActionError("The audition time is not valid in the Organization timezone.");
      return;
    }
    try {
      const updated = await updateOrganizationAudition(schedule.id, {
        scheduledTimeSlot,
        status: "scheduled",
      });
      replaceAudition(updated);
      setSchedule(null);
      setScheduleTime("");
      setCustomScheduleTime("");
      setNotice("Audition scheduled.");
    } catch {
      setActionError("The audition could not be scheduled. Choose a valid time and try again.");
    }
  }

  const heading = (
    <div className="page-heading page-heading--actions">
      <div>
        <h1>Auditions &amp; Inquiries</h1>
        <p className="page-heading__description">
          Review candidate submissions, manage audition slots, and track singer inquiries.
        </p>
      </div>
      {enabled && state.status === "ready" && timezone ? (
        <button
          className="button button--primary"
          onClick={() => {
            setCreateOpen(true);
          }}
          type="button"
        >
          New audition
        </button>
      ) : null}
    </div>
  );

  if (!enabled || state.status !== "ready") {
    return (
      <>
        {heading}
        <ManagerStatusPanel enabled={enabled} status={state.status} />
      </>
    );
  }

  if (!timezone) {
    return (
      <>
        {heading}
        <OrganizationTimezoneStatus
          failed={timezoneQuery.isError}
          onRetry={() => {
            void timezoneQuery.refetch();
          }}
        />
      </>
    );
  }

  return (
    <>
      {heading}
      <section className="panel" aria-label="Audition management">
        {notice ? (
          <p className="notice notice--success" role="status">
            {notice}
          </p>
        ) : null}
        {actionError ? (
          <p className="notice notice--error" role="alert">
            {actionError}
          </p>
        ) : null}
        <Tabs
          onValueChange={(val) => {
            void requestSettingsTab(val);
          }}
          value={activeTab}
        >
          <div className="audition-tabs">
            <TabsList aria-label="Audition sections">
              <TabsTrigger
                aria-controls="audition-inquiries-panel"
                id="audition-inquiries-tab"
                value="inquiries"
              >
                Inquiries
              </TabsTrigger>
              <TabsTrigger
                aria-controls="audition-settings-panel"
                id="audition-settings-tab"
                value="settings"
              >
                Settings
              </TabsTrigger>
            </TabsList>
          </div>
          {confirmationDialog}
          <TabsContent
            aria-labelledby="audition-settings-tab"
            className="audition-tab-panel"
            id="audition-settings-panel"
            value="settings"
          >
            <h2>Audition settings</h2>
            <p className="section-description">
              Configure the public audition form, available time slots, and administrator
              notifications.
            </p>
            {settingsLoaded ? (
              <SettingsForm
                administratorRecipients={administratorRecipients}
                initial={settings}
                onCancel={() => {
                  void requestSettingsTab("inquiries");
                }}
                onDirtyChange={setSettingsDirty}
                onSave={saveSettings}
                onVenueCreated={(venue) => {
                  queryClient.setQueryData<OrganizationVenue[]>(
                    queryKeys.organization.venues,
                    (current) =>
                      [...(current ?? []).filter(({ id }) => id !== venue.id), venue].toSorted(
                        (left, right) => left.name.localeCompare(right.name),
                      ),
                  );
                }}
                performances={performances}
                timezone={timezone}
                venues={venues}
              />
            ) : (
              <p className="notice" role="status">
                Loading audition settings…
              </p>
            )}
          </TabsContent>
          <TabsContent
            aria-labelledby="audition-inquiries-tab"
            id="audition-inquiries-panel"
            value="inquiries"
          >
            <QRCodeShareCard
              asFieldset
              description={
                settings.enabled && settings.defaultPerformanceId && settings.slots.length > 0
                  ? `Share this link or download the QR code so prospective ${performerLabelPlural.toLowerCase()} can submit an audition request.`
                  : "This is the public audition signup link. Configure a performance and time slots, then enable requests before sharing it."
              }
              path="/auditions"
              title="Public audition signup page"
            />
            <fieldset className="audition-inquiries__filters">
              <legend className="audition-inquiries__legend">Filter inquiries</legend>
              <div className="form-grid form-grid--compact">
                <label className="field">
                  Search
                  <input
                    placeholder={`Name, email, ${partLabel.toLowerCase()}`}
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                    }}
                  />
                </label>
                <label className="field">
                  Narrow results
                  <select
                    aria-label="Audition filter"
                    value={statusFilter}
                    onChange={(event) => {
                      const value = event.target.value;
                      setStatusFilter(value === "all" ? "all" : auditionStatusSchema.parse(value));
                    }}
                  >
                    <option value="all">All statuses</option>
                    {STATUS_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </fieldset>
            {filteredAuditions.length === 0 ? (
              <div className="notice">
                {state.auditions.length === 0
                  ? "No audition inquiries yet. Configure settings or create an audition to begin."
                  : "No auditions match the current filters."}
              </div>
            ) : (
              <AuditionTable
                auditions={filteredAuditions}
                onConvert={(audition) => {
                  setConfirm({ action: "convert", audition });
                }}
                onDelete={(audition) => {
                  setConfirm({ action: "delete", audition });
                }}
                onEdit={setEditing}
                onSchedule={(audition) => {
                  setSchedule(audition);
                  const initialScheduleTime = audition.scheduledTimeSlot
                    ? localScheduleInputValue(audition.scheduledTimeSlot, timezone)
                    : "";
                  setScheduleTime(initialScheduleTime);
                  setCustomScheduleTime(initialScheduleTime);
                }}
                timezone={timezone}
              />
            )}
          </TabsContent>
        </Tabs>

        <AuditionDialogs
          confirm={confirm}
          createAudition={createAudition}
          createOpen={createOpen}
          editing={editing}
          executeConfirm={executeConfirm}
          onCancelConfirm={() => {
            setConfirm(null);
          }}
          onCancelCreate={() => {
            setCreateOpen(false);
          }}
          onCancelEdit={() => {
            setEditing(null);
          }}
          onCancelSchedule={() => {
            setSchedule(null);
            setScheduleTime("");
            setCustomScheduleTime("");
          }}
          onCustomScheduleTimeChange={(value) => {
            setCustomScheduleTime(value);
            setScheduleTime(value);
          }}
          onScheduleTimeChange={(value) => {
            setCustomScheduleTime("");
            setScheduleTime(value);
          }}
          rosterConfiguration={rosterConfiguration}
          saveEdit={saveEdit}
          schedule={schedule}
          scheduleAudition={scheduleAudition}
          scheduleOpen={schedule !== null}
          scheduleTime={scheduleTime}
          customScheduleTime={customScheduleTime}
          timezone={timezone}
        />
      </section>
    </>
  );
}
