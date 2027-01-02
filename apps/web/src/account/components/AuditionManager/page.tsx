import { useOrganizationTimezone } from "../../useOrganizationTimezone";
import { OrganizationTimezoneStatus } from "../OrganizationTimezoneStatus";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type {
  AuditionStatus,
  OrganizationAudition,
  OrganizationAuditionCreateRequest,
  OrganizationAuditionMessageRequest,
  OrganizationAuditionSettings,
  OrganizationEmailSettings,
  OrganizationProviderStatusResponse,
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
  sendOrganizationAuditionMessage,
  updateOrganizationAudition,
  updateOrganizationAuditionSettings,
} from "../../../api/auditions";
import { AuthApiError } from "../../../api/client";
import {
  getOrganizationEmailSettings,
  listOrganizationCommunicationTemplates,
} from "../../../api/communications";
import { getOrganizationProviderStatus } from "../../../api/platform";
import { queryKeys } from "../../../api/queryKeys";
import {
  organizationEventsQueryOptions,
  organizationRosterConfigurationQueryOptions,
  organizationVenuesQueryOptions,
} from "../../hooks/organizationQueries";
import { QRCodeShareCard } from "../../QRCodeShareCard";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";

import {
  buildDefaultInquiryMessage,
  localScheduleInputValue,
  slotUtcValue,
  STATUS_OPTIONS,
  fallbackSettings,
} from "./utils";

import { ManagerStatusPanel } from "./shared";

import type { Props, ManagerState, AuditionTab } from "./types";

import { SettingsForm } from "./settings";

import { AuditionTable, AuditionDialogs } from "./tableAndDialogs";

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
  const timezoneQuery = useOrganizationTimezone(enabled);

  const state: ManagerState = useMemo(() => {
    if (auditionsQuery.isError) return { status: "error" };
    if (auditionsQuery.data !== undefined) {
      return { auditions: auditionsQuery.data, status: "ready" };
    }
    return { status: "loading" };
  }, [auditionsQuery.data, auditionsQuery.isError]);

  return {
    performances: useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]),
    rosterConfigError: rosterConfigQuery.isError,
    rosterConfigPending: rosterConfigQuery.isPending,
    rosterConfigRefetch: () => {
      void rosterConfigQuery.refetch();
    },
    rosterConfiguration: rosterConfigQuery.data ?? null,
    settings: settingsQuery.data ?? fallbackSettings,
    settingsLoaded: settingsQuery.isSuccess || settingsQuery.isError,
    state,
    timezone: timezoneQuery.timezone,
    timezoneQuery,
    venues: useMemo(() => venuesQuery.data ?? [], [venuesQuery.data]),
  };
}

function resolveAuditionReplyToEmail(
  emailSettings: OrganizationEmailSettings | undefined,
  providerStatus: OrganizationProviderStatusResponse | undefined,
): string | null {
  if (!emailSettings) return null;
  const configuredReplyTo = emailSettings.replyToEmail?.trim();
  if (configuredReplyTo) return configuredReplyTo;
  if (emailSettings.customDomainStatus === "active" && emailSettings.customDomain) {
    return `announcements@${emailSettings.customDomain}`;
  }
  const platformFromEmail = providerStatus?.emailSender.fromEmail?.trim();
  if (platformFromEmail) return platformFromEmail;
  return null;
}

function signupShareDescription(
  settings: OrganizationAuditionSettings,
  performerLabelPlural: string,
): string {
  if (settings.mode === "open_inquiry") {
    return settings.enabled
      ? `Share this link or download the QR code so prospective ${performerLabelPlural.toLowerCase()} can submit an inquiry and view your regular rehearsal schedule.`
      : "This is the public signup link. Enable inquiries in Settings before sharing it.";
  }
  const ready = settings.enabled && Boolean(settings.venueId) && settings.slots.length > 0;
  return ready
    ? `Share this link or download the QR code so prospective ${performerLabelPlural.toLowerCase()} can submit an audition request.`
    : "This is the public audition signup link. Configure a venue and time slots, then enable requests before sharing it.";
}

function inquiriesPanelLegend(isOpenInquiry: boolean): string {
  return isOpenInquiry ? "Inquiries" : "Audition inquiries";
}

function emptyInquiriesMessage(totalCount: number, isOpenInquiry: boolean): string {
  if (totalCount === 0) {
    return isOpenInquiry
      ? "No inquiries yet. Share the signup link or create an inquiry to begin."
      : "No audition inquiries yet. Configure settings or create an audition to begin.";
  }
  return isOpenInquiry
    ? "No inquiries match the current filters."
    : "No auditions match the current filters.";
}

export function AuditionManager({ enabled }: Props) {
  const queryClient = useQueryClient();
  const { partLabel, performerLabelPlural } = useOrganizationTerminology();
  const {
    performances,
    rosterConfigError,
    rosterConfigPending,
    rosterConfigRefetch,
    rosterConfiguration,
    settings,
    settingsLoaded,
    state,
    timezone,
    timezoneQuery,
    venues,
  } = useAuditionResourceQueries(enabled);

  const [activeTab, setActiveTab] = useState<AuditionTab>(() => {
    if (typeof window === "undefined") return "inquiries";
    return new URLSearchParams(window.location.search).get("tab") === "settings"
      ? "settings"
      : "inquiries";
  });
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OrganizationAudition | null>(null);
  const [messageTarget, setMessageTarget] = useState<OrganizationAudition | null>(null);
  const templatesQuery = useQuery({
    enabled: enabled && messageTarget !== null,
    queryFn: ({ signal }) => listOrganizationCommunicationTemplates(signal),
    queryKey: queryKeys.organization.communicationTemplates,
  });
  const emailTemplates = useMemo(
    () => (templatesQuery.data ?? []).filter((template) => template.channel !== "SMS"),
    [templatesQuery.data],
  );
  const emailSettingsQuery = useQuery({
    enabled: messageTarget !== null,
    queryFn: ({ signal }) => getOrganizationEmailSettings(signal),
    queryKey: queryKeys.organization.emailSettings,
  });
  const providerStatusQuery = useQuery({
    enabled: messageTarget !== null,
    queryFn: ({ signal }) => getOrganizationProviderStatus(signal),
    queryKey: queryKeys.organization.providerStatus,
  });
  const replyToEmail = resolveAuditionReplyToEmail(
    emailSettingsQuery.data,
    providerStatusQuery.data,
  );
  const [schedule, setSchedule] = useState<OrganizationAudition | null>(null);
  const [scheduleTime, setScheduleTime] = useState("");
  const [customScheduleTime, setCustomScheduleTime] = useState("");
  const [confirm, setConfirm] = useState<{
    readonly action: "delete";
    readonly audition: OrganizationAudition;
  } | null>(null);
  const [convertTarget, setConvertTarget] = useState<OrganizationAudition | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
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
      saved,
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

  async function convertAudition(audition: OrganizationAudition, voicePart: string) {
    setActionError(null);
    await convertOrganizationAudition(audition.id, voicePart);
    replaceAudition({
      ...audition,
      status: "completed",
      updatedAt: new Date().toISOString(),
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles });
    setConvertTarget(null);
    setNotice("Audition converted to an Organization Profile.");
  }

  async function executeConfirm() {
    if (!confirm || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    setDialogError(null);
    try {
      await deleteOrganizationAudition(confirm.audition.id);
      queryClient.setQueryData<OrganizationAudition[]>(
        queryKeys.organization.auditions,
        (current) => (current ?? []).filter(({ id }) => id !== confirm.audition.id),
      );
      setNotice("Audition deleted.");
      setConfirm(null);
    } catch (error: unknown) {
      const msg =
        error instanceof AuthApiError && error.message.trim().length > 0
          ? error.message
          : "That audition action could not be completed. Try again.";
      setActionError(msg);
      setDialogError(msg);
    } finally {
      setActionBusy(false);
    }
  }

  const messageDefaults = useMemo(
    () => (messageTarget ? buildDefaultInquiryMessage(messageTarget, settings, venues) : null),
    [messageTarget, settings, venues],
  );

  async function sendMessage(payload: OrganizationAuditionMessageRequest) {
    if (!messageTarget) return;
    const response = await sendOrganizationAuditionMessage(messageTarget.id, payload);
    replaceAudition(response.audition);
    setMessageTarget(null);
    setNotice("Message queued for delivery.");
  }

  async function scheduleAudition() {
    if (!schedule || !scheduleTime || !timezone || actionBusy) return;
    setActionError(null);
    setDialogError(null);
    const scheduledTimeSlot = slotUtcValue(
      scheduleTime.slice(0, 10),
      scheduleTime.slice(11, 16),
      timezone,
    );
    if (!scheduledTimeSlot) {
      const msg = "The audition time is not valid in the Organization timezone.";
      setActionError(msg);
      setDialogError(msg);
      return;
    }
    setActionBusy(true);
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
      const msg = "The audition could not be scheduled. Choose a valid time and try again.";
      setActionError(msg);
      setDialogError(msg);
    } finally {
      setActionBusy(false);
    }
  }

  const isOpenInquiry = settings.mode === "open_inquiry";

  const heading = (
    <div className="page-heading page-heading--actions">
      <div>
        <h1>Auditions &amp; Inquiries</h1>
        <p className="page-heading__description">
          {isOpenInquiry
            ? "Review prospective singer inquiries, send rehearsal details, and convert members to profiles."
            : "Review candidate submissions, manage audition slots, and track singer inquiries."}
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
          {isOpenInquiry ? "New inquiry" : "New audition"}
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
          <TabsList aria-label="Audition sections" className="audition-tabs">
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
              description={signupShareDescription(settings, performerLabelPlural)}
              headingInside
              path="/auditions"
              title={isOpenInquiry ? "Public signup page" : "Public audition signup page"}
            />
            <fieldset className="ticket-dashboard__will-call audition-inquiries__panel">
              <legend className="sr-only">{inquiriesPanelLegend(isOpenInquiry)}</legend>
              <header className="panel-card-header panel-card-header--flush">
                <h3>{inquiriesPanelLegend(isOpenInquiry)}</h3>
              </header>
              <div className="ticket-dashboard__filters">
                <label className="field">
                  Search
                  <input
                    placeholder={`Name, email, ${partLabel.toLowerCase()}`}
                    type="search"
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
              {filteredAuditions.length === 0 ? (
                <div className="empty-state">
                  <p>{emptyInquiriesMessage(state.auditions.length, isOpenInquiry)}</p>
                </div>
              ) : (
                <AuditionTable
                  auditions={filteredAuditions}
                  mode={settings.mode}
                  onConvert={(audition) => {
                    setConvertTarget(audition);
                  }}
                  onDelete={(audition) => {
                    setConfirm({ action: "delete", audition });
                  }}
                  onEdit={setEditing}
                  onMessage={setMessageTarget}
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
            </fieldset>
          </TabsContent>
        </Tabs>

        <AuditionDialogs
          actionBusy={actionBusy}
          confirm={confirm}
          convertAudition={convertAudition}
          convertTarget={convertTarget}
          createAudition={createAudition}
          createOpen={createOpen}
          dialogError={dialogError}
          editing={editing}
          executeConfirm={executeConfirm}
          message={messageTarget}
          messageDefaults={messageDefaults}
          mode={settings.mode}
          onCancelConfirm={() => {
            setConfirm(null);
            setDialogError(null);
          }}
          onCancelConvert={() => {
            setConvertTarget(null);
          }}
          onCancelCreate={() => {
            setCreateOpen(false);
          }}
          onCancelEdit={() => {
            setEditing(null);
          }}
          onCancelMessage={() => {
            setMessageTarget(null);
          }}
          onCancelSchedule={() => {
            setSchedule(null);
            setScheduleTime("");
            setCustomScheduleTime("");
            setDialogError(null);
          }}
          onCustomScheduleTimeChange={(value) => {
            setCustomScheduleTime(value);
            setScheduleTime(value);
          }}
          onRetryRosterConfig={rosterConfigRefetch}
          onScheduleTimeChange={(value) => {
            setCustomScheduleTime("");
            setScheduleTime(value);
          }}
          replyToEmail={replyToEmail}
          rosterConfigError={rosterConfigError}
          rosterConfigPending={rosterConfigPending}
          rosterConfiguration={rosterConfiguration}
          saveEdit={saveEdit}
          schedule={schedule}
          scheduleAudition={scheduleAudition}
          scheduleOpen={schedule !== null}
          scheduleTime={scheduleTime}
          customScheduleTime={customScheduleTime}
          sendMessage={sendMessage}
          templates={emailTemplates}
          timezone={timezone}
        />
      </section>
    </>
  );
}
