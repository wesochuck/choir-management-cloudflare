import type {
  OrganizationMembershipsResponse,
  OrganizationProfile,
  OrganizationProfileArchiveRequest,
  OrganizationProfileDeleteRequest,
  OrganizationProfileFolderNumber,
  OrganizationProfileRequest,
  OrganizationRosterConfiguration,
} from "@choir/contracts";
import { organizationInvitationRequestSchema } from "@choir/contracts";
import { rosterAssignmentConversion } from "@choir/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { requestPasswordReset } from "../../../api/account";
import { AuthApiError } from "../../../api/client";
import { getOrganizationProfileDeliveries } from "../../../api/communications";
import {
  archiveOrganizationProfile,
  createOrganizationProfile,
  deleteOrganizationProfile,
  getOrganizationProfileActivity,
  getOrganizationProfileFolderNumbers,
  getOrganizationProfilePerformanceHistory,
  getOrganizationProfileStatusHistory,
  updateOrganizationProfile,
  updateOrganizationProfileFolderNumber,
} from "../../../api/profiles";
import { queryKeys } from "../../../api/queryKeys";
import { listOrganizationDues, listOrganizationSeasons } from "../../../api/seasons";
import {
  organizationInvitationsQueryOptions,
  organizationMembershipsQueryOptions,
  organizationProfilesQueryOptions,
  organizationRosterConfigurationQueryOptions,
} from "../../hooks/organizationQueries";
import { useOrganizationTerminology } from "../../organizationTerminologyContext";
import type {
  PerformanceHistoryState,
  ProfileActivityState,
  ProfileDeliveriesState,
  ProfileDuesState,
  ProfileFolderNumbersState,
  ProfileStatusHistoryState,
  ProfileTab,
  RosterAccessFilter,
  RosterEmailNotificationFilterId,
  RosterEmailNotificationFilterMode,
  RosterState,
  RosterStatusFilter,
} from "./types";
import {
  computeEmailNotificationCounts,
  isProfileEmailDeliverable,
  profileMatchesEmailNotificationFilters,
} from "./emailNotificationFilters";
import { useRosterCsvImport } from "./useRosterCsvImport";
import {
  emptyProfile,
  getModifiedFolderNumbers,
  profileMatchesVoiceFilters,
  profileEditorRequestFrom,
  profileRequestFrom,
} from "./utils";

function matchesRosterAccessFilter(
  accessFilter: RosterAccessFilter,
  linked: OrganizationMembershipsResponse["memberships"][number] | undefined,
  hasPendingInvite: boolean,
): boolean {
  switch (accessFilter) {
    case "all":
      return true;
    case "linked":
      return Boolean(linked);
    case "invited":
      return hasPendingInvite;
    case "unlinked":
      return !linked && !hasPendingInvite;
    case "admins":
      return linked?.role === "administrator" || linked?.role === "owner";
    case "websiteEditors":
      return Boolean(linked?.websiteEditor);
    case "boxOffice":
      return Boolean(linked?.boxOffice);
  }
}

export type RosterBulkAction =
  | { readonly kind: "directory"; readonly value: boolean }
  | { readonly kind: "hidden"; readonly value: boolean }
  | { readonly kind: "status"; readonly value: OrganizationProfile["globalStatus"] };

export function useRosterPageController({
  enabled,
  initialProfileId,
  initialProfileTab = "info",
}: {
  readonly enabled: boolean;
  readonly initialProfileId?: string | null;
  readonly initialProfileTab?: ProfileTab;
}) {
  const { performerLabel } = useOrganizationTerminology();
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<OrganizationProfileRequest>(emptyProfile);
  const [profileEmail, setProfileEmail] = useState("");
  const [profilePhotoFileId, setProfilePhotoFileId] = useState<string | null>(null);
  const [photoPending, setPhotoPending] = useState(false);
  const photoSaveFnRef = useRef<(() => Promise<boolean>) | null>(null);
  const [profileTab, setProfileTab] = useState<ProfileTab>("info");
  const [performanceHistory, setPerformanceHistory] = useState<PerformanceHistoryState>({
    status: "idle",
  });
  const [profileStatusHistory, setProfileStatusHistory] = useState<ProfileStatusHistoryState>({
    status: "idle",
  });
  const [profileDues, setProfileDues] = useState<ProfileDuesState>({ status: "idle" });
  const [profileFolderNumbers, setProfileFolderNumbers] = useState<ProfileFolderNumbersState>({
    status: "idle",
  });
  const [baselineFolderNumbers, setBaselineFolderNumbers] = useState<
    readonly OrganizationProfileFolderNumber[]
  >([]);
  const [profileActivity, setProfileActivity] = useState<ProfileActivityState>({
    status: "idle",
  });
  const [profileDeliveries, setProfileDeliveries] = useState<ProfileDeliveriesState>({
    status: "idle",
  });
  const [resetFeedback, setResetFeedback] = useState<string | null>(null);
  const [resettingProfileId, setResettingProfileId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const queryClient = useQueryClient();
  const profilesQuery = useQuery({ ...organizationProfilesQueryOptions(), enabled });
  const rosterConfigQuery = useQuery({
    ...organizationRosterConfigurationQueryOptions(),
    enabled,
  });
  const membershipsQuery = useQuery({ ...organizationMembershipsQueryOptions(), enabled });
  const invitationsQuery = useQuery({ ...organizationInvitationsQueryOptions(), enabled });
  const pendingInvitations = useMemo(
    () => invitationsQuery.data?.invitations ?? [],
    [invitationsQuery.data],
  );
  const pendingInvitationByEmail = useMemo(
    () =>
      new Map(
        pendingInvitations.map(
          (invitation) => [invitation.email.trim().toLowerCase(), invitation] as const,
        ),
      ),
    [pendingInvitations],
  );

  const roster: RosterState = useMemo(() => {
    if (profilesQuery.isError || rosterConfigQuery.isError || membershipsQuery.isError) {
      return { status: "error" };
    }
    if (
      profilesQuery.data !== undefined &&
      rosterConfigQuery.data !== undefined &&
      membershipsQuery.data !== undefined
    ) {
      return {
        configuration: rosterConfigQuery.data,
        memberships: membershipsQuery.data.memberships,
        profiles: profilesQuery.data,
        status: "ready",
      };
    }
    return { status: "loading" };
  }, [
    membershipsQuery.data,
    membershipsQuery.isError,
    profilesQuery.data,
    profilesQuery.isError,
    rosterConfigQuery.data,
    rosterConfigQuery.isError,
  ]);

  const rosterRef = useRef<RosterState>(roster);
  useEffect(() => {
    rosterRef.current = roster;
  }, [roster]);

  const setRoster: React.Dispatch<React.SetStateAction<RosterState>> = useCallback(
    (action) => {
      const next = typeof action === "function" ? action(rosterRef.current) : action;
      if (next.status === "ready") {
        queryClient.setQueryData<OrganizationProfile[]>(queryKeys.organization.profiles, [
          ...next.profiles,
        ]);
        queryClient.setQueryData<OrganizationRosterConfiguration>(
          queryKeys.organization.rosterConfiguration,
          next.configuration,
        );
        queryClient.setQueryData<OrganizationMembershipsResponse>(
          queryKeys.organization.memberships,
          (current) => ({
            memberships: [...next.memberships],
            requestId: current?.requestId ?? "",
            truncated: current?.truncated ?? false,
          }),
        );
      }
    },
    [queryClient],
  );
  const [selectedVoiceFilters, setSelectedVoiceFilters] = useState<readonly string[]>([]);
  const [selectedProfileIds, setSelectedProfileIds] = useState<readonly string[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [statusFilter, setStatusFilter] = useState<RosterStatusFilter>("all");
  const [accessFilter, setAccessFilter] = useState<RosterAccessFilter>("all");
  const [emailNotificationFilters, setEmailNotificationFilters] = useState<
    readonly RosterEmailNotificationFilterId[]
  >([]);
  const [emailNotificationMode, setEmailNotificationMode] =
    useState<RosterEmailNotificationFilterMode>("or");
  const [emailDeliverableOnly, setEmailDeliverableOnly] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const membershipByProfileId = useMemo(() => {
    if (roster.status !== "ready")
      return new Map<string, OrganizationMembershipsResponse["memberships"][number]>();
    return new Map(
      roster.memberships.flatMap((membership) =>
        membership.profileId ? [[membership.profileId, membership] as const] : [],
      ),
    );
  }, [roster]);
  const unlinkedMemberships = useMemo(() => {
    if (roster.status !== "ready") return [];
    return roster.memberships.filter(
      (membership) => !membership.websiteOnly && !membership.boxOfficeOnly && !membership.profileId,
    );
  }, [roster]);
  const emailByProfileId = useMemo(() => {
    if (roster.status !== "ready") return new Map<string, string>();
    return new Map(
      roster.memberships.map((membership) => [membership.profileId, membership.email]),
    );
  }, [roster]);
  const [success, setSuccess] = useState<string | null>(null);
  const openedProfileFromRoute = useRef<string | null>(null);

  const csvImport = useRosterCsvImport({
    busy,
    performerLabel,
    roster,
    setBusy,
    setError,
    setRoster,
    setSuccess,
  });

  useEffect(() => {
    if (!enabled || roster.status !== "ready" || !initialProfileId) return;
    const candidate = roster.profiles.find((profile) => profile.id === initialProfileId);
    if (!candidate) return;
    const routeKey = `${initialProfileId}:${initialProfileTab}`;
    if (openedProfileFromRoute.current === routeKey) return;
    openedProfileFromRoute.current = routeKey;
    setEditingId(candidate.id);
    setProfile(profileEditorRequestFrom(candidate));
    setProfilePhotoFileId(candidate.photoFileId);
    setProfileEmail(candidate.email);
    setProfileTab(initialProfileTab);
    setProfileActivity({ status: initialProfileTab === "activity" ? "loading" : "idle" });
    setPerformanceHistory({ status: initialProfileTab === "performance" ? "loading" : "idle" });
    setProfileStatusHistory({ status: "loading" });
    setProfileDues({ status: initialProfileTab === "dues" ? "loading" : "idle" });
    setProfileFolderNumbers({ status: initialProfileTab === "folders" ? "loading" : "idle" });
    setBaselineFolderNumbers([]);
    setProfileDeliveries({ status: initialProfileTab === "messages" ? "loading" : "idle" });
    setResetFeedback(null);
    setError(null);
    setSuccess(null);
    setDialogOpen(true);
  }, [emailByProfileId, enabled, initialProfileId, initialProfileTab, roster]);

  useEffect(() => {
    if (!dialogOpen || !editingId || profileTab !== "activity") return;
    const controller = new AbortController();
    getOrganizationProfileActivity(editingId, controller.signal)
      .then((data) => {
        setProfileActivity({ data, status: "ready" });
      })
      .catch((activityError: unknown) => {
        if (!(activityError instanceof DOMException && activityError.name === "AbortError")) {
          setProfileActivity({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [dialogOpen, editingId, profileTab]);

  useEffect(() => {
    if (!dialogOpen || !editingId || profileTab !== "performance") return;
    const controller = new AbortController();
    getOrganizationProfilePerformanceHistory(editingId, controller.signal)
      .then((data) => {
        setPerformanceHistory({ data, status: "ready" });
      })
      .catch((historyError: unknown) => {
        if (!(historyError instanceof DOMException && historyError.name === "AbortError")) {
          setPerformanceHistory({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [dialogOpen, editingId, profileTab]);

  useEffect(() => {
    if (!dialogOpen || !editingId) return;
    const controller = new AbortController();
    getOrganizationProfileStatusHistory(editingId, controller.signal)
      .then((data) => {
        setProfileStatusHistory({ data, status: "ready" });
      })
      .catch((historyError: unknown) => {
        if (!(historyError instanceof DOMException && historyError.name === "AbortError")) {
          setProfileStatusHistory({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [dialogOpen, editingId]);

  useEffect(() => {
    if (!dialogOpen || !editingId || profileTab !== "folders") return;
    if (profileFolderNumbers.status !== "idle" && profileFolderNumbers.status !== "loading") return;
    const controller = new AbortController();
    getOrganizationProfileFolderNumbers(editingId, controller.signal)
      .then((folderNumbers) => {
        setBaselineFolderNumbers(folderNumbers);
        setProfileFolderNumbers({ folderNumbers, status: "ready" });
      })
      .catch((folderError: unknown) => {
        if (!(folderError instanceof DOMException && folderError.name === "AbortError")) {
          setProfileFolderNumbers({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [dialogOpen, editingId, profileFolderNumbers.status, profileTab]);

  useEffect(() => {
    if (!dialogOpen || !editingId || profileTab !== "messages") return;
    const controller = new AbortController();
    getOrganizationProfileDeliveries(editingId, controller.signal)
      .then((data) => {
        setProfileDeliveries({ data, status: "ready" });
      })
      .catch((deliveriesError: unknown) => {
        if (!(deliveriesError instanceof DOMException && deliveriesError.name === "AbortError")) {
          setProfileDeliveries({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [dialogOpen, editingId, profileTab]);

  useEffect(() => {
    if (!dialogOpen || !editingId || profileTab !== "dues") return;
    const controller = new AbortController();
    Promise.all([
      listOrganizationSeasons(controller.signal),
      listOrganizationDues(controller.signal),
    ])
      .then(([seasons, dues]) => {
        setProfileDues({
          dues: dues.filter((record) => record.profileId === editingId),
          seasons,
          status: "ready",
        });
      })
      .catch((duesError: unknown) => {
        if (!(duesError instanceof DOMException && duesError.name === "AbortError")) {
          setProfileDues({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [dialogOpen, editingId, profileTab]);

  const baseFilteredProfiles = useMemo(() => {
    if (roster.status !== "ready") return [];
    const normalized = query.trim().toLocaleLowerCase();
    return roster.profiles.filter((candidate) => {
      if (!showHidden && candidate.hidden) return false;
      if (emailDeliverableOnly && !isProfileEmailDeliverable(candidate)) return false;
      const matchesQuery =
        !normalized ||
        [
          candidate.displayName,
          candidate.phone,
          candidate.voicePart,
          candidate.email || (emailByProfileId.get(candidate.id) ?? ""),
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(normalized);
      const matchesStatus = statusFilter === "all" || candidate.globalStatus === statusFilter;
      const linked = membershipByProfileId.get(candidate.id);
      const normalizedContactEmail = candidate.email.trim().toLowerCase();
      const hasPendingInvite =
        !linked &&
        Boolean(normalizedContactEmail) &&
        pendingInvitationByEmail.has(normalizedContactEmail);
      const matchesAccess = matchesRosterAccessFilter(accessFilter, linked, hasPendingInvite);
      return (
        matchesQuery &&
        matchesStatus &&
        matchesAccess &&
        profileMatchesVoiceFilters(candidate, roster.configuration, selectedVoiceFilters)
      );
    });
  }, [
    accessFilter,
    emailByProfileId,
    emailDeliverableOnly,
    membershipByProfileId,
    pendingInvitationByEmail,
    query,
    roster,
    selectedVoiceFilters,
    showHidden,
    statusFilter,
  ]);

  const emailNotificationCounts = useMemo(
    () => computeEmailNotificationCounts(baseFilteredProfiles),
    [baseFilteredProfiles],
  );

  const filteredProfiles = useMemo(() => {
    if (emailNotificationFilters.length === 0) return baseFilteredProfiles;
    return baseFilteredProfiles.filter((candidate) =>
      profileMatchesEmailNotificationFilters(
        candidate,
        emailNotificationFilters,
        emailNotificationMode,
      ),
    );
  }, [baseFilteredProfiles, emailNotificationFilters, emailNotificationMode]);

  const rosterTotalProfilesCount = useMemo(() => {
    if (roster.status !== "ready") return 0;
    return showHidden ? roster.profiles.length : roster.profiles.filter((p) => !p.hidden).length;
  }, [roster, showHidden]);

  function toggleEmailNotificationFilter(id: RosterEmailNotificationFilterId): void {
    setEmailNotificationFilters((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function clearEmailNotificationFilters(): void {
    setEmailNotificationFilters([]);
    setEmailDeliverableOnly(false);
  }

  function toggleVoiceFilter(filter: string): void {
    if (filter === "all") {
      setSelectedVoiceFilters([]);
      return;
    }
    setSelectedVoiceFilters((current) =>
      current.includes(filter)
        ? current.filter((candidate) => candidate !== filter)
        : [...current, filter],
    );
  }

  function clearRosterFilters(): void {
    setQuery("");
    setSelectedVoiceFilters([]);
    setShowHidden(false);
    setStatusFilter("all");
    setAccessFilter("all");
    setEmailNotificationFilters([]);
    setEmailDeliverableOnly(false);
  }

  function toggleProfileSelection(profileId: string, selected: boolean): void {
    setSelectedProfileIds((current) => {
      if (selected) return current.includes(profileId) ? current : [...current, profileId];
      return current.filter((candidate) => candidate !== profileId);
    });
  }

  function toggleVisibleProfileSelection(profileIds: readonly string[], selected: boolean): void {
    setSelectedProfileIds((current) => {
      const next = new Set(current);
      for (const profileId of profileIds) {
        if (selected) next.add(profileId);
        else next.delete(profileId);
      }
      return [...next];
    });
  }

  async function bulkUpdateProfiles(action: RosterBulkAction): Promise<void> {
    if (bulkBusy || roster.status !== "ready") return;
    const selected = filteredProfiles.filter((candidate) =>
      selectedProfileIds.includes(candidate.id),
    );
    if (selected.length === 0) return;
    setBulkBusy(true);
    setError(null);
    setSuccess(null);
    const results = await Promise.allSettled(
      selected.map((candidate) => {
        const nextProfile: OrganizationProfileRequest = {
          ...profileRequestFrom(candidate),
          ...(action.kind === "status"
            ? { globalStatus: action.value, statusIsManual: true }
            : action.kind === "hidden"
              ? { hidden: action.value }
              : { showInDirectory: action.value }),
        };
        return updateOrganizationProfile(candidate.id, nextProfile);
      }),
    );
    const updated = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    const failed = results.length - updated.length;
    if (updated.length > 0) {
      const updatedById = new Map(updated.map((candidate) => [candidate.id, candidate]));
      setRoster((current) =>
        current.status === "ready"
          ? {
              ...current,
              profiles: current.profiles.map(
                (candidate) => updatedById.get(candidate.id) ?? candidate,
              ),
            }
          : current,
      );
    }
    setSelectedProfileIds((current) =>
      current.filter((profileId) => !selected.some((candidate) => candidate.id === profileId)),
    );
    if (failed > 0) {
      setError(
        `${String(failed)} Profile${failed === 1 ? "" : "s"} could not be updated. ${String(updated.length)} updated successfully.`,
      );
    } else {
      setSuccess(`${String(updated.length)} Profile${updated.length === 1 ? "" : "s"} updated.`);
    }
    setBulkBusy(false);
  }

  function closeDialog() {
    if (busy) return;
    setDialogOpen(false);
    setEditingId(null);
    setProfile(emptyProfile);
    setProfileEmail("");
    setProfilePhotoFileId(null);
    setPhotoPending(false);
    photoSaveFnRef.current = null;
    setProfileTab("info");
    setProfileActivity({ status: "idle" });
    setPerformanceHistory({ status: "idle" });
    setProfileStatusHistory({ status: "idle" });
    setProfileDues({ status: "idle" });
    setProfileFolderNumbers({ status: "idle" });
    setBaselineFolderNumbers([]);
    setProfileDeliveries({ status: "idle" });
    setResetFeedback(null);
    setError(null);
  }

  function openCreate() {
    setEditingId(null);
    setProfileTab("info");
    setProfileActivity({ status: "idle" });
    setPerformanceHistory({ status: "idle" });
    setProfileStatusHistory({ status: "idle" });
    setProfileDues({ status: "idle" });
    setProfileFolderNumbers({ status: "idle" });
    setBaselineFolderNumbers([]);
    setProfileDeliveries({ status: "idle" });
    setProfile(emptyProfile);
    setProfileEmail("");
    setProfilePhotoFileId(null);
    setPhotoPending(false);
    photoSaveFnRef.current = null;
    setResetFeedback(null);
    setError(null);
    setSuccess(null);
    setDialogOpen(true);
  }

  function openEdit(candidate: OrganizationProfile) {
    setEditingId(candidate.id);
    setProfileTab("info");
    setProfileActivity({ status: "idle" });
    setPerformanceHistory({ status: "idle" });
    setProfileStatusHistory({ status: "loading" });
    setProfileDues({ status: "idle" });
    setProfileFolderNumbers({ status: "idle" });
    setBaselineFolderNumbers([]);
    setProfileDeliveries({ status: "idle" });
    setProfile(profileEditorRequestFrom(candidate));
    setProfilePhotoFileId(candidate.photoFileId);
    setPhotoPending(false);
    photoSaveFnRef.current = null;
    setProfileEmail(candidate.email);
    setResetFeedback(null);
    setError(null);
    setSuccess(null);
    setDialogOpen(true);
  }

  // eslint-disable-next-line complexity -- profile save coordinates linked membership and roster updates.
  async function saveProfile() {
    if (!profile.displayName.trim()) {
      setProfileTab("info");
      setError("Enter a display name.");
      setTimeout(() => {
        document.getElementById("roster-profile-name")?.focus();
      }, 0);
      return;
    }
    const normalizedEmail = profileEmail.trim().toLowerCase();
    const linkedEmail =
      editingId && roster.status === "ready" ? (emailByProfileId.get(editingId) ?? "") : "";
    if (normalizedEmail && normalizedEmail !== linkedEmail) {
      const parsedInvitation = organizationInvitationRequestSchema.safeParse({
        email: normalizedEmail,
        role: "member",
      });
      if (!parsedInvitation.success) {
        setProfileTab("info");
        setError("Enter a valid email address.");
        setTimeout(() => {
          document.getElementById("roster-profile-email")?.focus();
        }, 0);
        return;
      }
    }
    const modifiedFolders =
      editingId && profileFolderNumbers.status === "ready"
        ? getModifiedFolderNumbers(profileFolderNumbers.folderNumbers, baselineFolderNumbers)
        : [];
    setBusy(true);
    setError(null);
    try {
      const contactProfile = { ...profile, email: normalizedEmail };
      const saved = editingId
        ? await updateOrganizationProfile(editingId, contactProfile)
        : await createOrganizationProfile(contactProfile);
      if (editingId && modifiedFolders.length > 0) {
        const updatedFolders = await Promise.all(
          modifiedFolders.map((folder) =>
            updateOrganizationProfileFolderNumber(editingId, folder.eventId, {
              folderNumber: folder.folderNumber.trim(),
              folderReturned: folder.folderReturned,
            }),
          ),
        );
        setBaselineFolderNumbers((current) =>
          current.map((base) => {
            const updated = updatedFolders.find((u) => u.eventId === base.eventId);
            return updated ?? base;
          }),
        );
      }
      let photoSaveFailed = false;
      if (photoPending && photoSaveFnRef.current) {
        const photoOk = await photoSaveFnRef.current();
        if (!photoOk) {
          photoSaveFailed = true;
        }
      }
      setRoster((current) =>
        current.status === "ready"
          ? {
              ...current,
              profiles: editingId
                ? current.profiles.map((candidate) =>
                    candidate.id === saved.id ? saved : candidate,
                  )
                : [...current.profiles, saved].toSorted((left, right) =>
                    left.displayName.localeCompare(right.displayName),
                  ),
            }
          : current,
      );
      if (photoSaveFailed) {
        setError("Profile details saved, but photo upload failed. Retry photo upload.");
        return;
      }
      setSuccess(editingId ? "Profile updated." : "Profile created.");
      setDialogOpen(false);
      setEditingId(null);
      setProfile(emptyProfile);
      setProfileEmail("");
      setProfilePhotoFileId(null);
      setPhotoPending(false);
      photoSaveFnRef.current = null;
      setResetFeedback(null);
    } catch (saveError: unknown) {
      setError(
        saveError instanceof AuthApiError
          ? saveError.message
          : `The Profile could not be ${editingId ? "updated" : "created"}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const onPhotoPendingChange = useCallback((pending: boolean) => {
    setPhotoPending(pending);
  }, []);

  const onRegisterPhotoSave = useCallback((saveFn: (() => Promise<boolean>) | null) => {
    photoSaveFnRef.current = saveFn;
  }, []);

  async function sendPasswordReset() {
    const accountEmail = editingId ? emailByProfileId.get(editingId) : undefined;
    if (!editingId || !accountEmail) return;
    setResettingProfileId(editingId);
    setResetFeedback(null);
    try {
      await requestPasswordReset(accountEmail);
      setResetFeedback(`Password reset email sent to ${accountEmail}.`);
    } catch {
      setResetFeedback("The password reset email could not be sent. Try again.");
    } finally {
      setResettingProfileId(null);
    }
  }

  async function archiveProfile(
    profileId: string,
    contacts: OrganizationProfileArchiveRequest["contacts"] = "keep",
  ): Promise<string | null> {
    const candidate =
      roster.status === "ready" ? roster.profiles.find((p) => p.id === profileId) : undefined;
    if (!candidate) return null;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await archiveOrganizationProfile(profileId, { contacts });
      setRoster((current) =>
        current.status === "ready"
          ? {
              ...current,
              profiles: current.profiles.map((p) => (p.id === updated.id ? updated : p)),
            }
          : current,
      );
      setSuccess(`${updated.displayName} has been archived.`);
      if (editingId === profileId) {
        setDialogOpen(false);
        setEditingId(null);
      }
      return null;
    } catch (err: unknown) {
      const message =
        err instanceof AuthApiError ? err.message : "The Profile could not be archived.";
      setError(message);
      return message;
    } finally {
      setBusy(false);
    }
  }

  async function restoreProfile(profileId: string): Promise<void> {
    const candidate =
      roster.status === "ready" ? roster.profiles.find((p) => p.id === profileId) : undefined;
    if (!candidate) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateOrganizationProfile(profileId, {
        ...profileRequestFrom(candidate),
        globalStatus: "Active",
        hidden: false,
        statusIsManual: true,
      });
      setRoster((current) =>
        current.status === "ready"
          ? {
              ...current,
              profiles: current.profiles.map((p) => (p.id === updated.id ? updated : p)),
            }
          : current,
      );
      setSuccess(`${updated.displayName} has been restored.`);
      if (editingId === profileId) {
        setDialogOpen(false);
        setEditingId(null);
      }
    } catch (err: unknown) {
      setError(err instanceof AuthApiError ? err.message : "The Profile could not be restored.");
    } finally {
      setBusy(false);
    }
  }

  async function returnProfileToRoster(profileId: string): Promise<void> {
    const candidate =
      roster.status === "ready" ? roster.profiles.find((p) => p.id === profileId) : undefined;
    if (!candidate) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await updateOrganizationProfile(profileId, {
        ...profileRequestFrom(candidate),
        hidden: false,
      });
      setRoster((current) =>
        current.status === "ready"
          ? {
              ...current,
              profiles: current.profiles.map((p) => (p.id === updated.id ? updated : p)),
            }
          : current,
      );
      setSuccess(`${updated.displayName} has been returned to the roster.`);
      if (editingId === profileId) {
        setDialogOpen(false);
        setEditingId(null);
      }
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "The Profile could not be returned to the roster.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteProfilePermanently(
    profileId: string,
    contacts: OrganizationProfileDeleteRequest["contacts"],
  ): Promise<string | null> {
    const candidate =
      roster.status === "ready" ? roster.profiles.find((p) => p.id === profileId) : undefined;
    if (!candidate) return null;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await deleteOrganizationProfile(profileId, { contacts });
      setRoster((current) =>
        current.status === "ready"
          ? {
              ...current,
              profiles: current.profiles.filter((p) => p.id !== profileId),
            }
          : current,
      );
      setSelectedProfileIds((current) => current.filter((id) => id !== profileId));
      setSuccess(`${candidate.displayName} has been permanently deleted.`);
      if (editingId === profileId) {
        setDialogOpen(false);
        setEditingId(null);
      }
      return null;
    } catch (err: unknown) {
      const message =
        err instanceof AuthApiError ? err.message : "The Profile could not be deleted.";
      setError(message);
      return message;
    } finally {
      setBusy(false);
    }
  }

  const editingProfileRecord =
    editingId && roster.status === "ready"
      ? (roster.profiles.find((candidate) => candidate.id === editingId) ?? null)
      : null;

  function applyRosterConfiguration(configuration: OrganizationRosterConfiguration): void {
    setRoster((current) => {
      if (current.status !== "ready") return current;
      const assignments = rosterAssignmentConversion(current.configuration, configuration);
      return {
        ...current,
        configuration,
        profiles: current.profiles.map((candidate) => {
          const voicePart = assignments.get(candidate.voicePart) ?? candidate.voicePart;
          return voicePart === candidate.voicePart ? candidate : { ...candidate, voicePart };
        }),
      };
    });
    if (
      roster.status === "ready" &&
      (roster.configuration.rosterStructure ?? "sections_with_parts") !==
        (configuration.rosterStructure ?? "sections_with_parts")
    ) {
      setSelectedVoiceFilters([]);
    }
  }

  async function refreshRoster() {
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.profiles }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.memberships }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.invitations }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organization.rosterConfiguration }),
      ]);
    } catch {
      // Preserve current roster state if refetch fails
    }
  }

  return {
    accessFilter,
    applyRosterConfiguration,
    archiveProfile,
    baselineFolderNumbers,
    busy,
    bulkBusy,
    bulkUpdateProfiles,
    clearEmailNotificationFilters,
    clearRosterFilters,
    closeDialog,
    ...csvImport,
    deleteProfilePermanently,
    dialogOpen,
    editingId,
    editingProfileRecord,
    emailDeliverableOnly,
    emailNotificationCounts,
    emailNotificationFilters,
    emailNotificationMode,
    enabled,
    error,
    filteredProfiles,
    membershipByProfileId,
    onPhotoPendingChange,
    onRegisterPhotoSave,
    openCreate,
    openEdit,
    pendingInvitationByEmail,
    pendingInvitations,
    performanceHistory,
    performerLabel,
    profile,
    profileActivity,
    profileDeliveries,
    profileDues,
    profileEmail,
    profileFolderNumbers,
    profilePhotoFileId,
    profileStatusHistory,
    profileTab,
    query,
    refreshRoster,
    resetFeedback,
    resettingProfileId,
    restoreProfile,
    returnProfileToRoster,
    roster,
    rosterTotalProfilesCount,
    saveProfile,
    selectedProfileIds,
    selectedVoiceFilters,
    sendPasswordReset,
    setAccessFilter,
    setEmailDeliverableOnly,
    setEmailNotificationMode,
    setError,
    setPerformanceHistory,
    setProfile,
    setProfileActivity,
    setProfileDeliveries,
    setProfileDues,
    setProfileEmail,
    setProfileFolderNumbers,
    setProfilePhotoFileId,
    setProfileTab,
    setQuery,
    setRoster,
    setShowHidden,
    setStatusFilter,
    setSuccess,
    showHidden,
    statusFilter,
    success,
    toggleEmailNotificationFilter,
    toggleProfileSelection,
    toggleVisibleProfileSelection,
    toggleVoiceFilter,
    unlinkedMemberships,
  };
}

export type RosterPageModel = ReturnType<typeof useRosterPageController>;
