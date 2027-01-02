import {
  isPublicContentPath,
  type CurrentAuthSession,
  type PlatformMfaStatusResponse,
  type PublishedOrganizationProjection,
} from "@choir/contracts";
import { isDoorAccessPath } from "@choir/domain/doorAccessLinks";
import { isPracticePlayerPath } from "@choir/domain/practiceLinks";
import { Suspense, type ReactNode } from "react";

import type { OAuthCompletionState } from "./auth/googleAuth";
import {
  isAuthenticatedRoute,
  type PostSignInBootstrap,
  type PostSignInLanding,
} from "./auth/postSignIn";
import {
  AccountLoading,
  AlreadySignedIn,
  LegacyRedirect,
  SessionCheckError,
  type AlreadySignedInProps,
} from "./auth/SessionBoundaryViews";
import { hasSessionHint } from "./auth/sessionHint";
import { lazyWithRetry } from "./offline/chunkRecovery";

const loadAuthenticatedShell = () =>
  import("./account/components/AuthenticatedShell/shell").then((m) => ({
    default: m.AuthenticatedShell,
  }));

const loadSignInView = () =>
  import("./auth/SignInView").then((m) => ({
    default: m.SignInView,
  }));

export function preloadAuthenticatedShell(): void {
  void loadAuthenticatedShell().catch(() => undefined);
}

export function preloadSignInView(): void {
  void loadSignInView().catch(() => undefined);
}

const AuthenticatedShell = lazyWithRetry(loadAuthenticatedShell);
const SignInView = lazyWithRetry(loadSignInView);

const AcceptInvitationView = lazyWithRetry(() =>
  import("./auth/AcceptInvitationView").then((m) => ({ default: m.AcceptInvitationView })),
);
const EmailChangeConfirmationView = lazyWithRetry(() =>
  import("./auth/EmailChangeConfirmationView").then((m) => ({
    default: m.EmailChangeConfirmationView,
  })),
);
const ForgotPasswordView = lazyWithRetry(() =>
  import("./auth/ForgotPasswordView").then((m) => ({ default: m.ForgotPasswordView })),
);
const JoinRosterView = lazyWithRetry(() =>
  import("./auth/JoinRosterView").then((m) => ({ default: m.JoinRosterView })),
);
const ResetPasswordView = lazyWithRetry(() =>
  import("./auth/ResetPasswordView").then((m) => ({ default: m.ResetPasswordView })),
);
const SetupView = lazyWithRetry(() =>
  import("./setup/SetupView").then((m) => ({ default: m.SetupView })),
);
const PlatformHomeView = lazyWithRetry(() =>
  import("./public/PlatformHomeView").then((m) => ({ default: m.PlatformHomeView })),
);
const PublicAuditionView = lazyWithRetry(() =>
  import("./public/PublicAuditionView").then((m) => ({ default: m.PublicAuditionView })),
);
const PublicDonations = lazyWithRetry(() =>
  import("./public/PublicDonations").then((m) => ({ default: m.PublicDonations })),
);
const OrganizationLayout = lazyWithRetry(() =>
  import("./public/PublicOrganizationSite").then((m) => ({ default: m.OrganizationLayout })),
);
const PublicOrganizationSite = lazyWithRetry(() =>
  import("./public/PublicOrganizationSite").then((m) => ({ default: m.PublicOrganizationSite })),
);
const PublicPollView = lazyWithRetry(() =>
  import("./public/PublicPollView").then((m) => ({ default: m.PublicPollView })),
);
const PublicPrivacyPolicyView = lazyWithRetry(() =>
  import("./public/PublicPrivacyPolicyView").then((m) => ({
    default: m.PublicPrivacyPolicyView,
  })),
);
const PublicRsvpView = lazyWithRetry(() =>
  import("./public/PublicRsvpView").then((m) => ({ default: m.PublicRsvpView })),
);
const PublicTermsView = lazyWithRetry(() =>
  import("./public/PublicTermsView").then((m) => ({ default: m.PublicTermsView })),
);
const PublicTickets = lazyWithRetry(() =>
  import("./public/PublicTickets").then((m) => ({ default: m.PublicTickets })),
);
const PublicDoorAccessView = lazyWithRetry(() =>
  import("./public/PublicDoorAccessView").then((m) => ({ default: m.PublicDoorAccessView })),
);
const PublicUnsubscribeView = lazyWithRetry(() =>
  import("./public/PublicUnsubscribeView").then((m) => ({ default: m.PublicUnsubscribeView })),
);
const PublicContactSignupView = lazyWithRetry(() =>
  import("./public/PublicContactSignupView").then((m) => ({
    default: m.PublicContactSignupView,
  })),
);
const PublicCheckoutReminderView = lazyWithRetry(() =>
  import("./public/PublicCheckoutReminderView").then((m) => ({
    default: m.PublicCheckoutReminderView,
  })),
);
const PublicPlayerView = lazyWithRetry(() =>
  Promise.all([import("./styles/components/player.css"), import("./public/PublicPlayerView")]).then(
    ([, m]) => ({ default: m.PublicPlayerView }),
  ),
);

export type ServiceState = "checking" | "offline" | "ready";
export type SessionState =
  | { readonly status: "anonymous" }
  | { readonly status: "checking" }
  | { readonly status: "error"; readonly reason: "unavailable" | "unconfirmed" }
  | { readonly session: NonNullable<CurrentAuthSession>; readonly status: "authenticated" };

export interface AppLocation {
  readonly pathname: string;
  readonly search: string;
}

export function readAppLocation(): AppLocation {
  return {
    pathname: window.location.pathname.replace(/\/+$/, "") || "/",
    search: window.location.search,
  };
}

export interface PasswordResetLocation {
  readonly error: string | null;
  readonly token: string | null;
}

export function readPasswordResetLocation(pathname: string): PasswordResetLocation {
  if (pathname !== "/reset-password") {
    return { error: null, token: null };
  }
  const search = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const result = {
    error: search.get("error"),
    token: fragment.get("token") ?? search.get("token"),
  };
  return result;
}

function passwordRecoveryRoute(pathname: string, resetLocation: PasswordResetLocation) {
  if (pathname === "/forgot-password") {
    return <ForgotPasswordView />;
  }
  if (pathname === "/reset-password") {
    return <ResetPasswordView error={resetLocation.error} token={resetLocation.token} />;
  }
  return null;
}

function sessionBoundary(
  pathname: string,
  sessionState: SessionState,
  oauthCompletion: OAuthCompletionState,
): ReactNode {
  if (pathname !== "/login" && !isAuthenticatedRoute(pathname)) return null;
  if (sessionState.status === "error") return <SessionCheckError reason={sessionState.reason} />;
  if (sessionState.status === "checking") return <AccountLoading />;
  if (sessionState.status === "anonymous" && oauthCompletion.isOAuthComplete) {
    return <SessionCheckError reason="unconfirmed" />;
  }
  return null;
}

function organizationFallbackContent(
  sessionState: SessionState,
  oauthCompletion: OAuthCompletionState,
  finishSignIn: () => void,
  organizationName: string | null,
  onWorkspaceResolved: AlreadySignedInProps["onWorkspaceResolved"],
  baseHostname: string | null,
  baseHostnameResolved: boolean,
): ReactNode {
  if (sessionState.status === "checking") return <AccountLoading />;
  if (sessionState.status === "error") return <SessionCheckError reason={sessionState.reason} />;
  if (sessionState.status === "authenticated") {
    return (
      <AlreadySignedIn
        baseHostname={baseHostname}
        baseHostnameResolved={baseHostnameResolved}
        isOAuthComplete={oauthCompletion.isOAuthComplete}
        onWorkspaceResolved={onWorkspaceResolved}
        search={oauthCompletion.search}
        session={sessionState.session}
      />
    );
  }
  return <SignInView onSignedIn={finishSignIn} organizationName={organizationName} />;
}

export function selectContent(
  pathname: string,
  resetLocation: PasswordResetLocation,
  sessionState: SessionState,
  oauthCompletion: OAuthCompletionState,
  finishSignIn: () => void,
  finishSignOut: () => void,
  finishInvitationSignIn: () => void,
  isOrganization: boolean,
  auditionHeading: string | undefined,
  organizationName: string | null,
  baseHostname: string | null,
  baseHostnameResolved: boolean,
  logoFileId: string | null,
  shellBootstrap: PostSignInBootstrap | null,
  shellPlatformMfaStatus: PlatformMfaStatusResponse | null,
  onWorkspaceResolved: AlreadySignedInProps["onWorkspaceResolved"],
): ReactNode {
  const utilityRoute = publicUtilityRoute(pathname, resetLocation, auditionHeading);
  if (utilityRoute) return utilityRoute;
  const sessionNotice = sessionBoundary(pathname, sessionState, oauthCompletion);
  if (sessionNotice) return sessionNotice;
  if (pathname === "/accept-invitation") {
    if (sessionState.status === "checking") return <AccountLoading />;
    if (sessionState.status === "authenticated") {
      return (
        <AcceptInvitationView
          invitationId={new URLSearchParams(window.location.search).get("id")}
        />
      );
    }
    return <SignInView onSignedIn={finishInvitationSignIn} organizationName={organizationName} />;
  }
  if (pathname === "/login") {
    if (sessionState.status === "authenticated") {
      return (
        <AlreadySignedIn
          baseHostname={baseHostname}
          baseHostnameResolved={baseHostnameResolved}
          isOAuthComplete={oauthCompletion.isOAuthComplete}
          onWorkspaceResolved={onWorkspaceResolved}
          search={oauthCompletion.search}
          session={sessionState.session}
        />
      );
    }
    return <SignInView onSignedIn={finishSignIn} organizationName={organizationName} />;
  }
  if (isAuthenticatedRoute(pathname)) {
    if (sessionState.status === "checking") return <AccountLoading />;
    if (sessionState.status === "authenticated") {
      if (pathname === "/setup") return <SetupView />;
      if (pathname === "/account/dashboard") return <LegacyRedirect href="/dashboard" />;
      return (
        <AuthenticatedShell
          baseHostname={baseHostname}
          baseHostnameResolved={baseHostnameResolved}
          currentSession={sessionState.session}
          initialPlatformMfaStatus={shellPlatformMfaStatus}
          initialLogoFileId={logoFileId}
          initialOrganizationName={organizationName}
          onSignedOut={finishSignOut}
          shellBootstrap={shellBootstrap}
        />
      );
    }
    return <SignInView onSignedIn={finishSignIn} organizationName={organizationName} />;
  }
  if (isOrganization) {
    return organizationFallbackContent(
      sessionState,
      oauthCompletion,
      finishSignIn,
      organizationName,
      onWorkspaceResolved,
      baseHostname,
      baseHostnameResolved,
    );
  }
  return <PlatformHomeView signedIn={sessionState.status === "authenticated"} />;
}

function isPublicOrganizationRoute(pathname: string): boolean {
  return pathname === "/" || isPublicContentPath(pathname) || pathname === "/performances";
}

function isPublicWebsiteRoute(pathname: string): boolean {
  return (
    pathname === "/" ||
    isPublicContentPath(pathname) ||
    pathname === "/performances" ||
    pathname === "/auditions" ||
    pathname === "/join"
  );
}

const STANDALONE_PUBLIC_EXACT_PATHS = new Set([
  "/tickets",
  "/donate",
  "/rsvp",
  "/poll",
  "/unsubscribe",
  "/contacts/signup",
  "/checkout/return",
  "/checkout/reminders/stop",
  "/forgot-password",
  "/reset-password",
  "/confirm-email-change",
  "/join-roster",
]);

const STANDALONE_PUBLIC_PREFIXES = ["/tickets/", "/donate/", "/contacts/signup/"] as const;

function isStandalonePublicRoute(pathname: string): boolean {
  return (
    STANDALONE_PUBLIC_EXACT_PATHS.has(pathname) ||
    STANDALONE_PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    isDoorAccessPath(pathname) ||
    isPracticePlayerPath(pathname)
  );
}

function contactSignupRoute(pathname: string) {
  if (pathname === "/contacts/signup") {
    return <PublicContactSignupView token={null} />;
  }
  if (pathname.startsWith("/contacts/signup/")) {
    const rawSegment = pathname.slice("/contacts/signup/".length);
    let decodedToken: string | null = null;
    if (rawSegment) {
      try {
        decodedToken = decodeURIComponent(rawSegment);
      } catch {
        return <PublicContactSignupView token={null} />;
      }
    }
    return <PublicContactSignupView token={decodedToken} />;
  }
  return null;
}

function publicUtilityRoute(
  pathname: string,
  resetLocation: PasswordResetLocation,
  auditionHeading: string | undefined,
) {
  const recovery = passwordRecoveryRoute(pathname, resetLocation);
  if (recovery) return recovery;
  const signup = contactSignupRoute(pathname);
  if (signup) return signup;
  if (pathname === "/checkout/return" || pathname === "/checkout/reminders/stop") {
    return (
      <Suspense fallback={<p role="status">Loading checkout…</p>}>
        <PublicCheckoutReminderView stop={pathname.endsWith("/stop")} />
      </Suspense>
    );
  }
  if (pathname === "/unsubscribe") {
    return (
      <PublicUnsubscribeView token={new URLSearchParams(window.location.search).get("token")} />
    );
  }
  if (pathname === "/confirm-email-change") {
    return (
      <EmailChangeConfirmationView
        token={new URLSearchParams(window.location.search).get("token")}
      />
    );
  }
  if (pathname === "/rsvp") {
    return <PublicRsvpView />;
  }
  if (pathname === "/poll") {
    return <PublicPollView />;
  }
  if (pathname === "/auditions" || pathname === "/join") {
    return <PublicAuditionView heading={auditionHeading} />;
  }
  if (pathname === "/join-roster") {
    return <JoinRosterView />;
  }
  if (pathname === "/privacy") {
    return <PublicPrivacyPolicyView />;
  }
  if (pathname === "/terms") {
    return <PublicTermsView />;
  }
  return null;
}

function isAuditionRoute(pathname: string): boolean {
  return pathname === "/auditions" || pathname === "/join";
}

export function resolveRouteRequirements(pathname: string) {
  const isPublicWebsite = isPublicWebsiteRoute(pathname);
  const isStandalone = isStandalonePublicRoute(pathname);
  const isPublic = isPublicWebsite || isStandalone;
  return {
    isPublic,
    needsProjection:
      isPublicWebsite ||
      pathname === "/login" ||
      pathname === "/accept-invitation" ||
      pathname === "/privacy" ||
      pathname === "/terms",
    needsService: !isPublic,
    needsSession: (!isStandalone && hasSessionHint()) || !isPublic,
  };
}

export function initialServiceState(isPublic: boolean): ServiceState {
  return isPublic ? "ready" : "checking";
}

export function initialSessionState(isPublic: boolean): SessionState {
  return !hasSessionHint() && isPublic ? { status: "anonymous" } : { status: "checking" };
}

export function handleSignInLanding(
  landing: PostSignInLanding,
  bootstrap: PostSignInBootstrap | null,
  platformMfaStatus: PlatformMfaStatusResponse | null,
  session: NonNullable<CurrentAuthSession>,
  navigateWithinApp: (destination: string, replace?: boolean) => void,
  onWorkspaceResolved: AlreadySignedInProps["onWorkspaceResolved"],
  setSessionState: (state: SessionState) => void,
): void {
  if (landing.kind === "navigate" || landing.kind === "verification") {
    setSessionState({ session, status: "authenticated" });
    onWorkspaceResolved(landing.path, bootstrap, platformMfaStatus);
  } else if (landing.kind === "no_access") {
    setSessionState({ session, status: "authenticated" });
    navigateWithinApp("/account/organizations", true);
  } else {
    setSessionState({ reason: "unavailable", status: "error" });
  }
}

export function renderAppContent(
  pathname: string,
  sessionState: SessionState,
  sessionChecked: boolean,
  publishedProjection: PublishedOrganizationProjection | null | undefined,
  content: ReactNode,
  productShell: ReactNode,
  allowAccountFallback: boolean,
  applyProjection: (projection: PublishedOrganizationProjection | null) => void,
): ReactNode {
  if (isAuthenticatedRoute(pathname) && sessionState.status === "authenticated") {
    return <Suspense fallback={<AccountLoading />}>{content}</Suspense>;
  }
  if (pathname === "/" && publishedProjection === null && !sessionChecked) {
    return (
      <main className="auth-layout">
        <p className="notice notice--info" role="status">
          Loading…
        </p>
      </main>
    );
  }
  return (
    <Suspense fallback={null}>
      {renderPublicOrProductRoute(
        pathname,
        productShell,
        sessionState.status === "authenticated",
        publishedProjection,
        allowAccountFallback,
        applyProjection,
      )}
    </Suspense>
  );
}

export function resolveDisplayName(
  isOrganization: boolean,
  pathname: string,
  organizationName: string | null,
): string {
  if (organizationName) return organizationName;
  if (!isOrganization && pathname === "/") return "Music Manager";
  return "Choir Management";
}

function renderStandalonePublicContent(pathname: string): ReactNode {
  if (pathname === "/donate" || pathname.startsWith("/donate/")) {
    return <PublicDonations pathname={pathname} />;
  }
  if (pathname === "/tickets" || pathname.startsWith("/tickets/")) {
    return <PublicTickets pathname={pathname} />;
  }
  if (isDoorAccessPath(pathname)) {
    return (
      <Suspense fallback={null}>
        <PublicDoorAccessView />
      </Suspense>
    );
  }
  if (isPracticePlayerPath(pathname)) {
    return (
      <Suspense fallback={null}>
        <PublicPlayerView />
      </Suspense>
    );
  }
  return null;
}

function renderPublicOrProductRoute(
  pathname: string,
  productShell: ReactNode,
  signedIn: boolean,
  projection: PublishedOrganizationProjection | null | undefined,
  allowAccountFallback: boolean,
  onProjectionChange: (projection: PublishedOrganizationProjection | null) => void,
) {
  if (isAuditionRoute(pathname) && projection === undefined) {
    return (
      <main className="auth-layout">
        <p className="notice notice--info" role="status">
          Loading Organization website…
        </p>
      </main>
    );
  }
  if (isAuditionRoute(pathname) && projection?.payload.settings.showBrandingHeaderFooter) {
    return (
      <OrganizationLayout pathname="/auditions" projection={projection} signedIn={signedIn}>
        <PublicAuditionView
          embedded
          heading={projection.payload.settings.pageLabels?.auditions?.heading}
        />
      </OrganizationLayout>
    );
  }
  const standaloneContent = renderStandalonePublicContent(pathname);
  if (standaloneContent) return standaloneContent;
  return isPublicOrganizationRoute(pathname) ? (
    <PublicOrganizationSite
      fallback={allowAccountFallback ? productShell : null}
      initialProjection={projection}
      onProjectionChange={onProjectionChange}
      pathname={pathname}
      signedIn={signedIn}
    />
  ) : (
    productShell
  );
}
