import "./main.css";
import "./styles/theme.css";

import type {
  CurrentAuthSession,
  OrganizationAuthStatusResponse,
  PlatformMfaStatusResponse,
  PublishedOrganizationProjection,
} from "@choir/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  clearAuthenticatedLayoutMetadata,
  updateAuthenticatedLayoutMetadata,
} from "./account/layoutMetadataCache";
import { seedShellBootstrapQueries } from "./account/seedShellBootstrapQueries";
import { getCurrentSession } from "./api/account";
import { getHealth } from "./api/health";
import { getOrganizationAuthStatus } from "./api/organization";
import { getPublishedOrganizationProjection } from "./api/public";
import { clearPublishedOrganizationProjectionCache } from "./api/public";
import { appQueryClient } from "./api/queryClient";
import {
  handleSignInLanding,
  initialServiceState,
  initialSessionState,
  preloadAuthenticatedShell,
  preloadSignInView,
  readAppLocation,
  readPasswordResetLocation,
  renderAppContent,
  resolveDisplayName,
  resolveRouteRequirements,
  selectContent,
  type AppLocation,
  type ServiceState,
  type SessionState,
} from "./appRouting";
import { readOAuthCompletionState } from "./auth/googleAuth";
import {
  isAuthenticatedRoute,
  isOrganizationHost,
  resolveCanonicalOrganizationSlug,
  resolvePostSignInResolution,
  type PostSignInBootstrap,
} from "./auth/postSignIn";
import { hasSessionHint } from "./auth/sessionHint";
import { purgeCachedPlayerMetadata, purgeOfflineAudioForSource } from "./offline/mediaStore";

export function App() {
  const [appLocation, setAppLocation] = useState<AppLocation>(readAppLocation);
  const pathname = appLocation.pathname;

  const initialReqs = resolveRouteRequirements(pathname);

  const [serviceState, setServiceState] = useState<ServiceState>(() =>
    initialServiceState(initialReqs.isPublic),
  );
  const [healthResolved, setHealthResolved] = useState<boolean>(false);
  const [sessionState, setSessionState] = useState<SessionState>(() =>
    initialSessionState(initialReqs.isPublic),
  );
  const [sessionChecked, setSessionChecked] = useState<boolean>(false);
  const [shellBootstrap, setShellBootstrap] = useState<PostSignInBootstrap | null>(null);
  const [shellPlatformMfaStatus, setShellPlatformMfaStatus] =
    useState<PlatformMfaStatusResponse | null>(null);
  const [baseHostname, setBaseHostname] = useState<string | null>(null);
  const [publishedProjection, setPublishedProjection] =
    useState<PublishedOrganizationProjection | null>();
  const [auditionHeading, setAuditionHeading] = useState<string | undefined>();
  const [organizationName, setOrganizationName] = useState<string | null>(null);
  const [logoFileId, setLogoFileId] = useState<string | null>(null);
  const [projectionVersion, setProjectionVersion] = useState<number>(1);
  const [resetLocation] = useState(() => readPasswordResetLocation(pathname));
  const [oauthCompletion] = useState(() =>
    readOAuthCompletionState(typeof window !== "undefined" ? window.location.search : ""),
  );
  const serviceReadyRef = useRef<boolean>(false);
  const baseHostnameRef = useRef<string | null>(null);
  const sessionConfirmedRef = useRef<boolean>(false);

  useEffect(() => {
    serviceReadyRef.current = healthResolved;
    baseHostnameRef.current = baseHostname;
    sessionConfirmedRef.current = sessionState.status === "authenticated";
  }, [baseHostname, healthResolved, sessionState.status]);

  const checkService = useCallback((signal?: AbortSignal) => {
    return getHealth(signal)
      .then((health) => {
        const resolvedHost = health.baseHostname ?? null;
        setHealthResolved(true);
        setServiceState("ready");
        setBaseHostname(resolvedHost);
        return { baseHostname: resolvedHost, ready: true };
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return { baseHostname: null, ready: false };
        }
        setServiceState("offline");
        return { baseHostname: null, ready: false };
      });
  }, []);

  const applyConfirmedSession = useCallback(
    (
      session: CurrentAuthSession,
      prefetchedAuthStatus: OrganizationAuthStatusResponse | null = null,
    ) => {
      if (session) {
        if (prefetchedAuthStatus) {
          seedShellBootstrapQueries(prefetchedAuthStatus, session.user.id);
          const embedded = prefetchedAuthStatus.bootstrap;
          if (embedded) {
            updateAuthenticatedLayoutMetadata(window.location.host, session.user.id, {
              ...(embedded.branding
                ? {
                    logoFileId: embedded.branding.logoFileId,
                    organizationName: embedded.branding.organizationName,
                  }
                : {}),
              modules: [...embedded.modules],
              ...(embedded.rosterConfiguration
                ? {
                    performerLabel: embedded.rosterConfiguration.performerLabel,
                    rosterStructure:
                      embedded.rosterConfiguration.rosterStructure ?? "sections_with_parts",
                  }
                : {}),
            });
          }
          setShellBootstrap({
            host: window.location.host,
            modules: prefetchedAuthStatus.bootstrap?.modules ?? null,
            organizationAuthStatus: prefetchedAuthStatus,
            userId: session.user.id,
          });
          if (prefetchedAuthStatus.platformMfaStatus) {
            setShellPlatformMfaStatus(prefetchedAuthStatus.platformMfaStatus);
          }
        }
        setSessionState({ session, status: "authenticated" });
      } else {
        setSessionState({ status: "anonymous" });
      }
      setSessionChecked(true);
    },
    [],
  );

  const checkSession = useCallback(
    (signal?: AbortSignal, prefetchPathname?: string, resolvedBaseHostname?: string | null) => {
      const shouldPrefetchOrgBootstrap =
        Boolean(prefetchPathname) &&
        prefetchPathname !== undefined &&
        isAuthenticatedRoute(prefetchPathname) &&
        !prefetchPathname.startsWith("/platform") &&
        hasSessionHint() &&
        typeof window !== "undefined" &&
        isOrganizationHost(window.location.hostname, resolvedBaseHostname ?? null);

      const authStatusPromise = shouldPrefetchOrgBootstrap
        ? getOrganizationAuthStatus(signal, {
            bootstrap: prefetchPathname === "/admin" ? "admin-overview" : "shell",
          }).catch(() => null)
        : Promise.resolve(null);

      return Promise.all([getCurrentSession(signal), authStatusPromise])
        .then(([session, prefetchedAuthStatus]) => {
          applyConfirmedSession(session, prefetchedAuthStatus);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") {
            return;
          }
          setSessionState({ reason: "unavailable", status: "error" });
          setSessionChecked(true);
        });
    },
    [applyConfirmedSession],
  );

  const applyProjection = useCallback((projection: PublishedOrganizationProjection | null) => {
    setPublishedProjection(projection);
    if (projection?.payload.organizationName) {
      setOrganizationName(projection.payload.organizationName);
      setAuditionHeading(projection.payload.settings.pageLabels?.auditions?.heading);
      setLogoFileId(projection.payload.settings.logoFileId ?? null);
      setProjectionVersion(projection.version);
    }
  }, []);

  const checkProjection = useCallback(
    (signal?: AbortSignal) => {
      return getPublishedOrganizationProjection(signal)
        .then((projection) => {
          applyProjection(projection);
          return projection;
        })
        .catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === "AbortError")) {
            setPublishedProjection(null);
          }
          return null;
        });
    },
    [applyProjection],
  );

  const navigateWithinApp = useCallback((destination: string, replace = false) => {
    const target = new URL(destination, window.location.origin);
    if (target.origin !== window.location.origin) {
      window.location.assign(target.href);
      return;
    }
    const url = `${target.pathname}${target.search}${target.hash}`;
    if (replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
    setAppLocation({
      pathname: target.pathname.replace(/\/+$/, "") || "/",
      search: target.search,
    });
  }, []);

  const onWorkspaceResolved = useCallback(
    (
      path: string,
      bootstrap: PostSignInBootstrap | null,
      platformMfaStatus: PlatformMfaStatusResponse | null,
    ) => {
      if (bootstrap) {
        seedShellBootstrapQueries(bootstrap.organizationAuthStatus, bootstrap.userId);
      }
      setShellBootstrap(bootstrap);
      setShellPlatformMfaStatus(platformMfaStatus);
      navigateWithinApp(path, true);
    },
    [navigateWithinApp],
  );

  useEffect(() => {
    const onPopState = () => {
      const location = readAppLocation();
      const isShellRoute = (value: string) =>
        isAuthenticatedRoute(value) &&
        value !== "/setup" &&
        value !== "/account/dashboard" &&
        value !== "/accept-invitation" &&
        value !== "/join-roster";
      if (
        sessionState.status === "authenticated" &&
        isShellRoute(pathname) &&
        isShellRoute(location.pathname)
      ) {
        return;
      }
      setAppLocation(location);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [pathname, sessionState.status]);

  useEffect(() => {
    const abortController = new AbortController();
    const reqs = resolveRouteRequirements(pathname);

    if (pathname === "/login") {
      preloadSignInView();
    } else if (isAuthenticatedRoute(pathname) && hasSessionHint()) {
      preloadAuthenticatedShell();
    }

    if (reqs.needsService && !serviceReadyRef.current) {
      void checkService(abortController.signal);
    }
    if (reqs.needsSession && !sessionConfirmedRef.current) {
      void checkSession(abortController.signal, pathname, baseHostnameRef.current);
    }
    if (reqs.needsProjection) {
      void checkProjection(abortController.signal).then((projection) => {
        if (abortController.signal.aborted) return;
        if (pathname === "/" && projection === null) {
          if (!serviceReadyRef.current) {
            void checkService(abortController.signal);
          }
          if (!sessionConfirmedRef.current) {
            void checkSession(abortController.signal);
          }
        }
      });
    }

    return () => {
      abortController.abort();
    };
  }, [checkProjection, checkService, checkSession, pathname]);

  useEffect(() => {
    if (pathname === "/reset-password" && (window.location.search || window.location.hash)) {
      window.history.replaceState(null, "", "/reset-password");
    }
  }, [pathname]);

  function finishSignIn(destination?: string) {
    const alreadyReady = healthResolved;
    const knownBaseHostname = baseHostname;
    setSessionState({ status: "checking" });
    setShellBootstrap(null);
    setShellPlatformMfaStatus(null);
    void (async () => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => {
        controller.abort();
      }, 8000);
      try {
        const [healthResult, session] = await Promise.all([
          alreadyReady
            ? Promise.resolve({ baseHostname: knownBaseHostname, ready: true })
            : checkService(controller.signal),
          getCurrentSession(controller.signal),
        ]);
        setSessionChecked(true);
        if (!session) {
          setSessionState({ reason: "unconfirmed", status: "error" });
          return;
        }
        if (destination) {
          setSessionState({ session, status: "authenticated" });
          setShellPlatformMfaStatus(null);
          navigateWithinApp(destination, true);
          return;
        }
        const resolution = await resolvePostSignInResolution({
          baseHostname: healthResult.baseHostname,
          baseHostnameResolved: healthResult.ready,
          currentPathname: pathname,
          layoutCacheHost: window.location.host,
          layoutCacheUserId: session.user.id,
          search: window.location.search,
          signal: controller.signal,
        });
        if (resolution.bootstrap) {
          seedShellBootstrapQueries(resolution.bootstrap.organizationAuthStatus, session.user.id);
        }
        handleSignInLanding(
          resolution.landing,
          resolution.bootstrap,
          resolution.platformMfaStatus,
          session,
          navigateWithinApp,
          onWorkspaceResolved,
          setSessionState,
        );
      } catch {
        setSessionState({ reason: "unavailable", status: "error" });
      } finally {
        window.clearTimeout(timeoutId);
      }
    })();
  }

  function finishSignOut() {
    if (sessionState.status === "authenticated") {
      clearAuthenticatedLayoutMetadata(window.location.host, sessionState.session.user.id);
    }
    setShellBootstrap(null);
    setShellPlatformMfaStatus(null);
    setSessionState({ status: "anonymous" });
    setSessionChecked(false);
    appQueryClient.clear();
    clearPublishedOrganizationProjectionCache();
    // Purge session Offline Copies and cached player metadata before leaving: navigation
    // would otherwise cut cleanup short on shared devices. Sign-out proceeds even if cleanup fails.
    void Promise.allSettled([
      purgeOfflineAudioForSource(window.location.host, "session"),
      purgeCachedPlayerMetadata(window.location.host),
    ]).finally(() => {
      window.location.assign("/");
    });
  }

  function finishInvitationSignIn() {
    finishSignIn(`/accept-invitation${window.location.search}`);
  }

  useEffect(() => {
    if (organizationName) {
      document.title = organizationName;
      const appleTitleMeta = document.querySelector<HTMLMetaElement>(
        'meta[name="apple-mobile-web-app-title"]',
      );
      if (appleTitleMeta) {
        const canonicalSlug = resolveCanonicalOrganizationSlug(
          window.location.hostname,
          baseHostname,
        );
        appleTitleMeta.content = canonicalSlug ?? organizationName;
      }
    }
  }, [baseHostname, organizationName]);

  const publishedAccentColor = publishedProjection?.payload.settings.theme?.accentColor;
  useEffect(() => {
    if (!publishedAccentColor || !/^#[0-9a-fA-F]{6}$/.test(publishedAccentColor)) return;
    const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.content = publishedAccentColor;
    }
  }, [publishedAccentColor]);

  const isOrganization = isOrganizationHost(
    typeof window !== "undefined" ? window.location.hostname : "",
    baseHostname,
  );

  const content = selectContent(
    pathname,
    resetLocation,
    sessionState,
    oauthCompletion,
    finishSignIn,
    finishSignOut,
    finishInvitationSignIn,
    isOrganization,
    auditionHeading,
    organizationName,
    baseHostname,
    serviceState !== "checking",
    logoFileId,
    shellBootstrap,
    shellPlatformMfaStatus,
    onWorkspaceResolved,
  );

  const displayName = resolveDisplayName(isOrganization, pathname, organizationName);
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const productShell = (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="/" aria-label={`${displayName} home`}>
          {logoFileId ? (
            <img
              src={`/api/public/media/${String(projectionVersion)}/${encodeURIComponent(logoFileId)}`}
              alt=""
              className="brand-logo"
            />
          ) : (
            <span className="brand-mark" aria-hidden="true">
              {initials}
            </span>
          )}
          <span>{displayName}</span>
        </a>
        <div className="header-actions">
          {serviceState === "offline" ? (
            <span className="service-status service-status--offline" role="status">
              <span aria-hidden="true" className="service-status__dot" />
              Service unavailable
            </span>
          ) : null}
          <nav aria-label="Account">
            <a
              href={
                isOrganization
                  ? "/login"
                  : sessionState.status === "authenticated"
                    ? "/account"
                    : "/login"
              }
            >
              {sessionState.status === "authenticated"
                ? isOrganization
                  ? "Workspace"
                  : "Account"
                : "Sign in"}
            </a>
          </nav>
        </div>
      </header>

      {content}

      <footer>
        <p>
          © {new Date().getFullYear()} {displayName}. All rights reserved.
        </p>
      </footer>
    </div>
  );

  const allowAccountFallback =
    sessionChecked &&
    (sessionState.status === "anonymous" || sessionState.status === "authenticated");

  const rendered = renderAppContent(
    pathname,
    sessionState,
    sessionChecked,
    publishedProjection,
    content,
    productShell,
    allowAccountFallback,
    applyProjection,
  );

  return <QueryClientProvider client={appQueryClient}>{rendered}</QueryClientProvider>;
}
