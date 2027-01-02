import type {
  CurrentAuthSession,
  ModuleState,
  OrganizationAuthStatusResponse,
  OrganizationImpersonationStatusResponse,
  PlatformMfaStatusResponse,
} from "@choir/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { AuthApiError } from "../../../api/client";
import {
  getOrganizationAuthStatus,
  getOrganizationBranding,
  getOrganizationRosterConfiguration,
} from "../../../api/organization";
import { getPlatformMfaStatus, getPlatformOrganizationContext } from "../../../api/platform";
import {
  getOrganizationImpersonationStatus,
  stopOrganizationImpersonation,
} from "../../../api/profiles";
import { appQueryClient } from "../../../api/queryClient";
import { isOrganizationHost, type PostSignInBootstrap } from "../../../auth/postSignIn";
import { purgeCachedPlayerMetadata, purgeOfflineAudioForSource } from "../../../offline/mediaStore";
import {
  clearAuthenticatedLayoutMetadata,
  readAuthenticatedLayoutMetadata,
  updateAuthenticatedLayoutMetadata,
} from "../../layoutMetadataCache";
import { getOrganizationSidebarGroups } from "../../organizationFeatures/selectors";
import { useOrganizationModuleState } from "../../organizationFeatures/useOrganizationModuleState";
import { normalizeOrganizationTerminology } from "../../organizationTerminologyUtils";
import { seedShellBootstrapQueries } from "../../seedShellBootstrapQueries";
import type { NavigateFn } from "./hooks";
import type { AccessState, Workspace } from "./types";
import { visibleMemberNavigationGroups } from "./utils";
import { availableWorkspaces, organizationDisplayName } from "./workspacesUtils";

type CachedLayoutMetadata = ReturnType<typeof readAuthenticatedLayoutMetadata>;

function isExpectedAccessFailure(error: unknown): boolean {
  return error instanceof AuthApiError && [401, 403, 404].includes(error.status);
}

function isScopedPlatformOverview(access: AccessState): boolean {
  if (access.status === "platform-scoped") return true;
  return (
    access.status === "ready" && access.context.role === "member" && Boolean(access.platformContext)
  );
}

function canManageOrganization(access: AccessState, scopedPlatformOverview: boolean): boolean {
  return (access.status === "ready" && access.context.role !== "member") || scopedPlatformOverview;
}

function isOrganizationAccessEnabled(access: AccessState): boolean {
  if (access.status !== "ready") return false;
  return (
    !access.context.mfaRequired ||
    access.context.mfaSatisfied ||
    Boolean(access.context.mfaVerifiedUntil)
  );
}

function canOpenCommandPalette(selectedWorkspace: Workspace, access: AccessState): boolean {
  return (
    selectedWorkspace !== "member" &&
    (access.status === "ready" || access.status === "platform-scoped")
  );
}

function extractRoleFlags(access: AccessState) {
  if (access.status !== "ready") {
    return {
      boxOffice: false,
      delegatedAccess: false,
      scopedOnly: false,
      treasurer: false,
      websiteEditor: false,
    };
  }
  const { context } = access;
  const scopedOnly =
    context.websiteOnly === true ||
    context.boxOfficeOnly === true ||
    context.treasurerOnly === true;
  const websiteEditor = context.websiteEditor === true;
  const boxOffice = context.boxOffice === true;
  const treasurer = context.treasurer === true;
  return {
    boxOffice,
    delegatedAccess: websiteEditor || boxOffice || treasurer,
    scopedOnly,
    treasurer,
    websiteEditor,
  };
}

function resolveWorkspacePermissions(
  access: AccessState,
  canManage: boolean,
  platformAvailable: boolean,
  selectedWorkspace: Workspace,
) {
  const { boxOffice, delegatedAccess, scopedOnly, treasurer, websiteEditor } =
    extractRoleFlags(access);
  const scopedNavigationOnly = delegatedAccess && !canManage;
  const workspaces = availableWorkspaces(canManage || delegatedAccess, platformAvailable);
  return {
    boxOffice,
    scopedNavigationOnly,
    treasurer,
    websiteEditor,
    memberEnabled: !scopedOnly && isOrganizationAccessEnabled(access),
    workspaceOptions: scopedOnly
      ? workspaces.filter((workspace) => workspace !== "member")
      : workspaces,
    canAccessPalette:
      !scopedOnly &&
      !(scopedNavigationOnly && selectedWorkspace === "organization") &&
      canOpenCommandPalette(selectedWorkspace, access),
  };
}

function resolveEffectiveAccess(access: AccessState, modules: readonly ModuleState[]): AccessState {
  return access.status === "ready" || access.status === "platform-scoped"
    ? { ...access, modules }
    : access;
}

function resolveBootstrap(
  shellBootstrap: PostSignInBootstrap | null,
  host: string,
  userId: string,
): PostSignInBootstrap | null {
  return shellBootstrap?.host === host && shellBootstrap.userId === userId ? shellBootstrap : null;
}

function resolveInitialModules(
  bootstrap: PostSignInBootstrap | null,
  cachedLayout: CachedLayoutMetadata,
): readonly ModuleState[] | undefined {
  return (
    bootstrap?.organizationAuthStatus.bootstrap?.modules ??
    bootstrap?.modules ??
    cachedLayout?.modules ??
    undefined
  );
}

function resolveInitialAccess(
  bootstrap: PostSignInBootstrap | null,
  cachedLayout: CachedLayoutMetadata,
  initialOrganizationName: string | null,
): AccessState {
  if (!bootstrap) return { status: "loading" };
  const embedded = bootstrap.organizationAuthStatus.bootstrap;
  return {
    context: bootstrap.organizationAuthStatus,
    modules: embedded?.modules ?? bootstrap.modules ?? cachedLayout?.modules ?? [],
    organizationName:
      embedded?.branding?.organizationName ??
      initialOrganizationName ??
      cachedLayout?.organizationName ??
      null,
    status: "ready",
  };
}

function resolveBranding(
  loadedBranding: { readonly logoFileId: string | null; readonly organizationName: string } | null,
  initialOrganizationName: string | null,
  initialLogoFileId: string | null,
  cachedLayout: CachedLayoutMetadata,
): { readonly logoFileId: string | null; readonly organizationName: string } | null {
  if (loadedBranding) return loadedBranding;
  const organizationName = initialOrganizationName ?? cachedLayout?.organizationName ?? null;
  const logoFileId = initialLogoFileId ?? cachedLayout?.logoFileId ?? null;
  return organizationName || logoFileId
    ? { logoFileId, organizationName: organizationName ?? "" }
    : null;
}

function resolveActiveOrgName(
  branding: { readonly organizationName: string } | null,
  access: AccessState,
): string | null {
  if (branding?.organizationName) return branding.organizationName;
  return access.status === "ready" || access.status === "platform-scoped"
    ? access.organizationName
    : null;
}

interface ShellHydrationTargets {
  readonly applyModuleSnapshot: (modules: readonly ModuleState[]) => void;
  readonly host: string;
  readonly setImpersonation: Dispatch<
    SetStateAction<OrganizationImpersonationStatusResponse | null>
  >;
  readonly setLoadedBranding: Dispatch<
    SetStateAction<{
      readonly logoFileId: string | null;
      readonly organizationName: string;
    } | null>
  >;
  readonly setOrganizationPerformerLabel: Dispatch<SetStateAction<string>>;
  readonly setRosterStructure: Dispatch<SetStateAction<"sections_only" | "sections_with_parts">>;
  readonly userId: string;
}

function applyEmbeddedShellBootstrap(
  context: OrganizationAuthStatusResponse,
  targets: ShellHydrationTargets,
): boolean {
  const embedded = context.bootstrap;
  if (!embedded) return false;
  seedShellBootstrapQueries(context, targets.userId);
  targets.applyModuleSnapshot(embedded.modules);
  targets.setImpersonation(embedded.impersonation.active ? embedded.impersonation : null);
  if (embedded.branding) {
    targets.setLoadedBranding(embedded.branding);
  }
  const rosterConfig = embedded.rosterConfiguration;
  if (rosterConfig) {
    const structure = rosterConfig.rosterStructure ?? "sections_with_parts";
    targets.setOrganizationPerformerLabel(rosterConfig.performerLabel);
    targets.setRosterStructure(structure);
  }
  updateAuthenticatedLayoutMetadata(targets.host, targets.userId, {
    ...(embedded.branding
      ? {
          logoFileId: embedded.branding.logoFileId,
          organizationName: embedded.branding.organizationName,
        }
      : {}),
    modules: [...embedded.modules],
    ...(rosterConfig
      ? {
          performerLabel: rosterConfig.performerLabel,
          rosterStructure: rosterConfig.rosterStructure ?? "sections_with_parts",
        }
      : {}),
  });
  return true;
}

function loadFallbackOrganizationChrome(
  signal: AbortSignal,
  targets: Omit<ShellHydrationTargets, "applyModuleSnapshot">,
): void {
  getOrganizationRosterConfiguration(signal)
    .then((configuration) => {
      if (signal.aborted) return;
      const structure = configuration.rosterStructure ?? "sections_with_parts";
      targets.setOrganizationPerformerLabel(configuration.performerLabel);
      targets.setRosterStructure(structure);
      updateAuthenticatedLayoutMetadata(targets.host, targets.userId, {
        performerLabel: configuration.performerLabel,
        rosterStructure: structure,
      });
    })
    .catch(() => {
      // Account and Platform workspaces do not have an Organization roster to load.
    });
  getOrganizationBranding(signal)
    .then((data) => {
      if (signal.aborted) return;
      targets.setLoadedBranding(data);
      updateAuthenticatedLayoutMetadata(targets.host, targets.userId, {
        logoFileId: data.logoFileId,
        organizationName: data.organizationName,
      });
    })
    .catch(() => {
      // Branding is optional / unavailable on Account or Platform workspaces.
    });
  getOrganizationImpersonationStatus(signal)
    .then((status) => {
      if (!signal.aborted) {
        targets.setImpersonation(status.active ? status : null);
      }
    })
    .catch(() => {
      if (!signal.aborted) {
        targets.setImpersonation(null);
      }
    });
}

function useShellAccessEffects({
  accessStatus,
  applyModuleSnapshot,
  baseHostname,
  baseHostnameResolved,
  bootstrap,
  cachedOrganizationName,
  hasPrewarmedModules,
  host,
  initialLogoFileId,
  initialModules,
  initialOrganizationName,
  initialPlatformMfaStatus,
  initialRoutePathname,
  isOrganization,
  moduleSnapshot,
  refreshModules,
  routePathname,
  selectedWorkspace,
  setAccess,
  setImpersonation,
  setLoadedBranding,
  setOrganizationPerformerLabel,
  setPlatformMfaStatus,
  setPlatformStatus,
  setRosterStructure,
  userId,
}: {
  readonly accessStatus: AccessState["status"];
  readonly applyModuleSnapshot: (modules: readonly ModuleState[]) => void;
  readonly baseHostname: string | null;
  readonly baseHostnameResolved: boolean;
  readonly bootstrap: PostSignInBootstrap | null;
  readonly cachedOrganizationName: string | null;
  readonly hasPrewarmedModules: boolean;
  readonly host: string;
  readonly initialLogoFileId: string | null;
  readonly initialModules: readonly ModuleState[] | undefined;
  readonly initialOrganizationName: string | null;
  readonly initialPlatformMfaStatus: PlatformMfaStatusResponse | null;
  readonly initialRoutePathname: string;
  readonly isOrganization: boolean;
  readonly moduleSnapshot: {
    readonly modules: readonly ModuleState[];
    readonly status: "loading" | "ready" | "error";
  };
  readonly refreshModules: () => Promise<void>;
  readonly routePathname: string;
  readonly selectedWorkspace: Workspace;
  readonly setAccess: Dispatch<SetStateAction<AccessState>>;
  readonly setImpersonation: Dispatch<
    SetStateAction<OrganizationImpersonationStatusResponse | null>
  >;
  readonly setLoadedBranding: Dispatch<
    SetStateAction<{
      readonly logoFileId: string | null;
      readonly organizationName: string;
    } | null>
  >;
  readonly setOrganizationPerformerLabel: Dispatch<SetStateAction<string>>;
  readonly setPlatformMfaStatus: Dispatch<SetStateAction<PlatformMfaStatusResponse | null>>;
  readonly setPlatformStatus: Dispatch<SetStateAction<"loading" | "ready" | "error">>;
  readonly setRosterStructure: Dispatch<SetStateAction<"sections_only" | "sections_with_parts">>;
  readonly userId: string;
}) {
  useEffect(() => {
    if (!baseHostnameResolved) return;
    const controller = new AbortController();
    const resolvePlatformStatus = (): Promise<PlatformMfaStatusResponse | null> =>
      (initialPlatformMfaStatus
        ? Promise.resolve(initialPlatformMfaStatus)
        : getPlatformMfaStatus(controller.signal)
      )
        .then((status) => {
          if (!controller.signal.aborted) {
            setPlatformMfaStatus(status);
            setPlatformStatus("ready");
          }
          return status;
        })
        .catch(() => {
          if (!controller.signal.aborted) setPlatformStatus("error");
          return null;
        });

    if (!isOrganization) {
      void resolvePlatformStatus().then((status) => {
        if (!controller.signal.aborted) {
          setAccess({ status: "none" });
          if (!status) setPlatformStatus("error");
        }
      });
      return () => {
        controller.abort();
      };
    }

    if (bootstrap?.organizationAuthStatus.bootstrap && initialPlatformMfaStatus) {
      seedShellBootstrapQueries(bootstrap.organizationAuthStatus, userId);
      return () => {
        controller.abort();
      };
    }

    const bootstrapMode = initialRoutePathname === "/admin" ? "admin-overview" : "shell";
    const organizationStatusPromise = bootstrap
      ? Promise.resolve(bootstrap.organizationAuthStatus)
      : getOrganizationAuthStatus(controller.signal, { bootstrap: bootstrapMode }).catch(
          (error: unknown) => {
            if (isExpectedAccessFailure(error)) return null;
            throw error;
          },
        );

    void organizationStatusPromise
      .then((context) => {
        if (controller.signal.aborted) return;
        if (context) {
          if (context.platformMfaStatus) {
            setPlatformMfaStatus(context.platformMfaStatus);
            setPlatformStatus("ready");
          } else {
            void resolvePlatformStatus();
          }
          const hydrated = applyEmbeddedShellBootstrap(context, {
            applyModuleSnapshot,
            host,
            setImpersonation,
            setLoadedBranding,
            setOrganizationPerformerLabel,
            setRosterStructure,
            userId,
          });
          setAccess({
            context,
            modules: context.bootstrap?.modules ?? initialModules ?? [],
            organizationName:
              context.bootstrap?.branding?.organizationName ??
              initialOrganizationName ??
              cachedOrganizationName,
            status: "ready",
          });
          if (!hydrated) {
            if (!hasPrewarmedModules) void refreshModules();
            loadFallbackOrganizationChrome(controller.signal, {
              host,
              setImpersonation,
              setLoadedBranding,
              setOrganizationPerformerLabel,
              setRosterStructure,
              userId,
            });
          }
          return;
        }
        void resolvePlatformStatus().then((status) => {
          if (controller.signal.aborted) return;
          if (!status) {
            setAccess({ status: "error" });
            return;
          }
          if (!status.activePlatformAdministrator) {
            setAccess({ status: "none" });
            return;
          }
          if (!hasPrewarmedModules) void refreshModules();
          void getPlatformOrganizationContext(controller.signal)
            .then((platformContext) => {
              if (controller.signal.aborted) return;
              setAccess({
                modules: initialModules ?? [],
                organizationName: initialOrganizationName ?? cachedOrganizationName,
                platformContext,
                status: "platform-scoped",
              });
            })
            .catch((error: unknown) => {
              if (controller.signal.aborted) return;
              setAccess({ status: isExpectedAccessFailure(error) ? "none" : "error" });
            });
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAccess({ status: "error" });
          void resolvePlatformStatus();
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    applyModuleSnapshot,
    baseHostnameResolved,
    bootstrap,
    cachedOrganizationName,
    hasPrewarmedModules,
    host,
    initialModules,
    initialOrganizationName,
    initialPlatformMfaStatus,
    initialRoutePathname,
    isOrganization,
    refreshModules,
    setAccess,
    setImpersonation,
    setLoadedBranding,
    setOrganizationPerformerLabel,
    setPlatformMfaStatus,
    setPlatformStatus,
    setRosterStructure,
    userId,
  ]);

  useEffect(() => {
    if (accessStatus !== "none" || !isOrganization) return;
    clearAuthenticatedLayoutMetadata(host, userId);
    void Promise.allSettled([
      purgeOfflineAudioForSource(host, "session"),
      purgeCachedPlayerMetadata(host),
    ]);
  }, [accessStatus, host, isOrganization, userId]);

  useEffect(() => {
    if (!isOrganization || moduleSnapshot.status !== "ready") return;
    updateAuthenticatedLayoutMetadata(host, userId, {
      modules: [...moduleSnapshot.modules],
    });
  }, [host, isOrganization, moduleSnapshot, userId]);

  useEffect(() => {
    if (!isOrganization || (!initialOrganizationName && !initialLogoFileId)) return;
    updateAuthenticatedLayoutMetadata(host, userId, {
      ...(initialLogoFileId ? { logoFileId: initialLogoFileId } : {}),
      ...(initialOrganizationName ? { organizationName: initialOrganizationName } : {}),
    });
  }, [host, initialLogoFileId, initialOrganizationName, isOrganization, userId]);

  useEffect(() => {
    if (
      selectedWorkspace !== "platform" ||
      routePathname === "/platform/access" ||
      baseHostname === null
    )
      return;
    if (window.location.hostname !== baseHostname) {
      window.location.replace(`https://${baseHostname}/platform`);
    }
  }, [baseHostname, routePathname, selectedWorkspace]);
}

function resolveInitialRosterDefaults(
  embedded: NonNullable<OrganizationAuthStatusResponse["bootstrap"]> | null,
  cachedLayout: CachedLayoutMetadata,
): {
  readonly performerLabel: string;
  readonly rosterStructure: "sections_only" | "sections_with_parts";
} {
  const roster = embedded?.rosterConfiguration;
  return {
    performerLabel: roster?.performerLabel ?? cachedLayout?.performerLabel ?? "Performer",
    rosterStructure:
      roster?.rosterStructure ?? cachedLayout?.rosterStructure ?? "sections_with_parts",
  };
}

function resolveInitialBootstrapState(input: {
  readonly bootstrap: PostSignInBootstrap | null;
  readonly cachedLayout: CachedLayoutMetadata;
  readonly initialOrganizationName: string | null;
  readonly initialPlatformMfaStatus: PlatformMfaStatusResponse | null;
}) {
  const authStatus = input.bootstrap?.organizationAuthStatus;
  const embedded = authStatus?.bootstrap ?? null;
  const platformMfaStatus = input.initialPlatformMfaStatus ?? authStatus?.platformMfaStatus ?? null;
  const roster = resolveInitialRosterDefaults(embedded, input.cachedLayout);
  return {
    access: resolveInitialAccess(
      input.bootstrap,
      input.cachedLayout,
      input.initialOrganizationName,
    ),
    hasPrewarmedModules:
      input.bootstrap !== null && (embedded !== null || input.bootstrap.modules !== null),
    impersonation: embedded?.impersonation.active ? embedded.impersonation : null,
    initialModules: resolveInitialModules(input.bootstrap, input.cachedLayout),
    loadedBranding: embedded?.branding ?? null,
    performerLabel: roster.performerLabel,
    platformMfaStatus,
    platformStatus: (platformMfaStatus ? "ready" : "loading") as "loading" | "ready" | "error",
    rosterStructure: roster.rosterStructure,
  };
}

export function useOrganizationShellBootstrap({
  baseHostname,
  baseHostnameResolved,
  currentSession,
  initialLogoFileId,
  initialOrganizationName,
  initialPlatformMfaStatus,
  navigate,
  routePathname,
  selectedWorkspace,
  shellBootstrap,
}: {
  readonly baseHostname: string | null;
  readonly baseHostnameResolved: boolean;
  readonly currentSession: NonNullable<CurrentAuthSession>;
  readonly initialLogoFileId: string | null;
  readonly initialOrganizationName: string | null;
  readonly initialPlatformMfaStatus: PlatformMfaStatusResponse | null;
  readonly navigate: NavigateFn;
  readonly routePathname: string;
  readonly selectedWorkspace: Workspace;
  readonly shellBootstrap: PostSignInBootstrap | null;
}) {
  const host = window.location.host;
  const userId = currentSession.user.id;
  const identity = `${host}:${userId}`;
  const [initialRoutePathname] = useState(routePathname);
  const isOrganization =
    baseHostnameResolved && isOrganizationHost(window.location.hostname, baseHostname);
  const bootstrap = resolveBootstrap(shellBootstrap, host, userId);
  const [cachedLayout] = useState(() => readAuthenticatedLayoutMetadata(host, userId));
  const initial = resolveInitialBootstrapState({
    bootstrap,
    cachedLayout,
    initialOrganizationName,
    initialPlatformMfaStatus,
  });
  const moduleController = useOrganizationModuleState(
    identity,
    initial.initialModules,
    isOrganization,
    false,
  );
  const [access, setAccess] = useState<AccessState>(() => initial.access);
  const [platformMfaStatus, setPlatformMfaStatus] = useState<PlatformMfaStatusResponse | null>(
    initial.platformMfaStatus,
  );
  const [platformStatus, setPlatformStatus] = useState<"loading" | "ready" | "error">(
    initial.platformStatus,
  );
  const platformAvailable = platformMfaStatus?.activePlatformAdministrator ?? false;
  const [rosterStructure, setRosterStructure] = useState<"sections_only" | "sections_with_parts">(
    initial.rosterStructure,
  );
  const [organizationPerformerLabel, setOrganizationPerformerLabel] = useState(
    initial.performerLabel,
  );
  const [loadedBranding, setLoadedBranding] = useState<{
    readonly logoFileId: string | null;
    readonly organizationName: string;
  } | null>(initial.loadedBranding);
  const branding = useMemo(
    () => resolveBranding(loadedBranding, initialOrganizationName, initialLogoFileId, cachedLayout),
    [cachedLayout, initialLogoFileId, initialOrganizationName, loadedBranding],
  );
  const [impersonation, setImpersonation] =
    useState<OrganizationImpersonationStatusResponse | null>(initial.impersonation);
  const [impersonationExitError, setImpersonationExitError] = useState<string | null>(null);

  const handleExitImpersonation = useCallback(async () => {
    setImpersonationExitError(null);
    try {
      await stopOrganizationImpersonation();
      appQueryClient.clear();
      setImpersonation(null);
      void navigate("/admin/roster");
    } catch (error: unknown) {
      setImpersonationExitError(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Could not exit impersonation. Try again.",
      );
    }
  }, [navigate]);

  useShellAccessEffects({
    accessStatus: access.status,
    applyModuleSnapshot: moduleController.applySnapshot,
    baseHostname,
    baseHostnameResolved,
    bootstrap,
    cachedOrganizationName: cachedLayout?.organizationName ?? null,
    hasPrewarmedModules: initial.hasPrewarmedModules,
    host,
    initialLogoFileId,
    initialModules: initial.initialModules,
    initialOrganizationName,
    initialPlatformMfaStatus: initial.platformMfaStatus,
    initialRoutePathname,
    isOrganization,
    moduleSnapshot: moduleController.snapshot,
    refreshModules: moduleController.refresh,
    routePathname,
    selectedWorkspace,
    setAccess,
    setImpersonation,
    setLoadedBranding,
    setOrganizationPerformerLabel,
    setPlatformMfaStatus,
    setPlatformStatus,
    setRosterStructure,
    userId,
  });

  const markProfileLinked = useCallback(() => {
    setAccess((current) =>
      current.status === "ready"
        ? { ...current, context: { ...current.context, profileLinked: true } }
        : current,
    );
  }, []);

  useEffect(() => {
    if (!isOrganization) return;
    return appQueryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "invalidate") {
        return;
      }
      const queryKey: unknown = event.query.queryKey;
      if (!Array.isArray(queryKey) || queryKey[0] !== "organization" || queryKey[1] !== "access") {
        return;
      }
      void getOrganizationAuthStatus(undefined, { bootstrap: "shell" })
        .then((context) => {
          setAccess((current) => (current.status === "ready" ? { ...current, context } : current));
        })
        .catch(() => {
          // Keep current shell access state if background refresh fails.
        });
    });
  }, [isOrganization]);

  const refreshPlatformStatus = useCallback(() => {
    const controller = new AbortController();
    setPlatformStatus("loading");
    void getPlatformMfaStatus(controller.signal)
      .then((status) => {
        setPlatformMfaStatus(status);
        setPlatformStatus("ready");
      })
      .catch(() => {
        setPlatformStatus("error");
      });
  }, []);

  const scopedPlatformOverview = useMemo(() => isScopedPlatformOverview(access), [access]);
  const canManage = canManageOrganization(access, scopedPlatformOverview);
  const {
    boxOffice,
    scopedNavigationOnly,
    treasurer,
    websiteEditor,
    memberEnabled,
    workspaceOptions,
    canAccessPalette,
  } = resolveWorkspacePermissions(access, canManage, platformAvailable, selectedWorkspace);
  const modules = moduleController.snapshot.modules;
  const terminology = useMemo(
    () => normalizeOrganizationTerminology(organizationPerformerLabel, rosterStructure),
    [organizationPerformerLabel, rosterStructure],
  );
  const featureContext = useMemo(
    () => ({
      ...terminology,
      modules,
      status: moduleController.snapshot.status,
      scopedReadOnly: scopedPlatformOverview,
    }),
    [terminology, modules, moduleController.snapshot.status, scopedPlatformOverview],
  );
  const visibleOrganizationGroups = useMemo(() => {
    const groups = getOrganizationSidebarGroups(featureContext);
    if (!scopedNavigationOnly) return groups;
    return groups.flatMap((group) => {
      const items = group.items.filter(
        (item) =>
          (websiteEditor && item.href === "/admin/website") ||
          (boxOffice && item.href === "/admin/tickets") ||
          (treasurer && item.href === "/admin/bookkeeping"),
      );
      return items.length ? [{ ...group, items }] : [];
    });
  }, [boxOffice, featureContext, scopedNavigationOnly, treasurer, websiteEditor]);
  const effectiveAccess = useMemo(() => resolveEffectiveAccess(access, modules), [access, modules]);
  const visibleMemberGroups = useMemo(
    () => visibleMemberNavigationGroups(moduleController.snapshot.status, modules),
    [moduleController.snapshot.status, modules],
  );

  const organizationName = organizationDisplayName(access, currentSession);
  const activeOrgName = resolveActiveOrgName(branding, access);

  return {
    access,
    activeOrgName,
    branding,
    canAccessPalette,
    canManage,
    effectiveAccess,
    featureContext,
    handleExitImpersonation,
    identity,
    impersonation,
    impersonationExitError,
    isOrganization,
    markProfileLinked,
    memberEnabled,
    moduleController,
    modules,
    organizationName,
    organizationPerformerLabel,
    platformAvailable,
    platformMfaStatus,
    platformStatus,
    refreshPlatformStatus,
    rosterStructure,
    setOrganizationPerformerLabel,
    setRosterStructure,
    visibleMemberGroups,
    visibleOrganizationGroups,
    workspaceOptions,
  };
}
