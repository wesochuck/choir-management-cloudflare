import { practiceShareCodePattern, practiceSharePathSlug } from "@choir/domain";
import { useEffect, useMemo, useRef, useState } from "react";

import { InstallAppCard } from "../account/components/MemberDashboard/InstallAppCard";

import {
  PlayerBrand,
  PlayerHeader,
  PlayerRosterInviteBanner,
  PlayerRosterInviteModal,
  PublicPracticePlayer,
  createTokenTrackSource,
  fetchPlayerDetails,
  fetchPublicPlayerPlaylist,
  readRosterInviteBannerDismissed,
  shouldShowRosterInviteBanner,
  writeRosterInviteBannerDismissed,
  type PageStatus,
} from "./player";
import { fetchSharedPracticePlayer } from "./player/api";
import { useRosterPartStatus } from "./player/useRosterPart";

export type { PlayerDetails, PlayerPlaylistItem } from "./player";

function classifyOffline(error: unknown): boolean {
  return (
    (typeof navigator !== "undefined" && !navigator.onLine) ||
    (error instanceof Error && error.message === "offline")
  );
}

export function PublicPlayerView() {
  const shareSlug = practiceSharePathSlug(
    typeof window === "undefined" ? "" : window.location.pathname,
  );
  const [code, setCode] = useState(() => (shareSlug ? window.location.hash.slice(1) : ""));
  useEffect(() => {
    if (!shareSlug) return;
    const updateCode = () => {
      setCode(window.location.hash.slice(1));
    };
    updateCode();
    window.addEventListener("hashchange", updateCode);
    return () => {
      window.removeEventListener("hashchange", updateCode);
    };
  }, [shareSlug]);
  const location = useMemo(
    () => new URLSearchParams(typeof window !== "undefined" ? window.location.search : ""),
    [],
  );
  const token = shareSlug
    ? practiceShareCodePattern.test(code)
      ? code
      : null
    : location.get("token");

  return (
    <PlayerPage
      isSetListPlayer={location.get("mode") === "set-list"}
      key={shareSlug ? `${shareSlug}#${code}` : "player"}
      shareSlug={shareSlug}
      currentToken={token}
    />
  );
}

function PlayerInstallCard({ rosterStatus }: { readonly rosterStatus: string }) {
  if (rosterStatus !== "assigned" && rosterStatus !== "unassigned") return null;
  return <InstallAppCard context="practice" />;
}

function useSyncPlayerDocumentMeta(pageStatus: PageStatus): void {
  useEffect(() => {
    if (pageStatus.type !== "ready" || typeof document === "undefined") return;
    const previousTitle = document.title;
    const parts = [pageStatus.details.eventTitle, pageStatus.details.organizationName].filter(
      Boolean,
    );
    if (parts.length > 0) {
      document.title = parts.join(" · ");
    }
    const appleTitleMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-title"]',
    );
    const previousAppleTitle = appleTitleMeta?.content ?? null;
    const orgName = pageStatus.details.organizationName?.trim();
    if (
      appleTitleMeta &&
      orgName &&
      (!previousAppleTitle || previousAppleTitle === "Choir Portal")
    ) {
      appleTitleMeta.content = orgName;
    }
    return () => {
      document.title = previousTitle;
      if (appleTitleMeta && previousAppleTitle !== null) {
        appleTitleMeta.content = previousAppleTitle;
      }
    };
  }, [pageStatus]);
}

function PlayerPage({
  currentToken,
  isSetListPlayer,
  shareSlug,
}: {
  readonly currentToken: string | null;
  readonly isSetListPlayer: boolean;
  readonly shareSlug: string | null;
}) {
  const [pageStatus, setPageStatus] = useState<PageStatus>({
    type: currentToken ? "loading" : "no_token",
  });
  const pageStatusRef = useRef<PageStatus>(pageStatus);
  useEffect(() => {
    pageStatusRef.current = pageStatus;
  }, [pageStatus]);
  const [rosterReloadTrigger, setRosterReloadTrigger] = useState(0);
  const rosterResolution = useRosterPartStatus(rosterReloadTrigger);
  const rosterPart = rosterResolution.status === "assigned" ? rosterResolution.voicePart : null;

  const [retryCount, setRetryCount] = useState(0);
  const [selectedPartKey, setSelectedPartKey] = useState<string | null>(null);
  const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
  const scope = typeof window === "undefined" ? "" : window.location.host;
  const [isBannerDismissed, setIsBannerDismissed] = useState(() =>
    readRosterInviteBannerDismissed(scope),
  );

  useEffect(() => {
    if (!currentToken) return;
    let cancelled = false;

    const runFetch = () => {
      const fetchPromise = shareSlug
        ? fetchSharedPracticePlayer(shareSlug, currentToken)
        : (isSetListPlayer
            ? fetchPublicPlayerPlaylist(currentToken)
            : fetchPlayerDetails(currentToken)
          ).then((details) => ({ details, mediaToken: currentToken }));

      fetchPromise
        .then(({ details, mediaToken }) => {
          if (!cancelled) {
            setPageStatus({ details, mediaToken, type: "ready" });
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setPageStatus({
              type: classifyOffline(error) ? "offline" : "not_found",
            });
          }
        });
    };

    runFetch();

    const handleOnline = () => {
      const current = pageStatusRef.current;
      if (current.type === "offline" || current.type === "not_found") {
        setPageStatus({ type: "loading" });
        runFetch();
      } else if (current.type === "ready" && shareSlug && current.mediaToken === "") {
        fetchSharedPracticePlayer(shareSlug, currentToken)
          .then(({ details, mediaToken }) => {
            if (!cancelled && mediaToken) {
              setPageStatus({ details, mediaToken, type: "ready" });
            }
          })
          .catch(() => undefined);
      }
    };

    // We only listen for "online" here so when connection is restored, we auto-retry.
    // If the browser transitions offline while already "ready", we intentionally do not tear down
    // the UI so playback of already-cached audio can continue uninterrupted without network.
    window.addEventListener("online", handleOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnline);
    };
  }, [currentToken, isSetListPlayer, retryCount, shareSlug]);

  useSyncPlayerDocumentMeta(pageStatus);

  const mediaToken = pageStatus.type === "ready" ? pageStatus.mediaToken : "";
  const source = useMemo(() => createTokenTrackSource(mediaToken), [mediaToken]);

  if (pageStatus.type === "no_token") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="player-title" className="auth-card">
          <h1 id="player-title">Player Link Required</h1>
          <p className="notice notice--info" role="status">
            Please use the practice-player link from your Organization.
          </p>
          <a className="button button--secondary" href="/">
            Return to the Organization site
          </a>
        </section>
      </main>
    );
  }

  if (pageStatus.type === "loading") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="player-title" className="auth-card">
          <h1 id="player-title">Loading practice player…</h1>
          <p className="notice notice--info" role="status">
            Loading player playlist…
          </p>
        </section>
      </main>
    );
  }

  if (pageStatus.type === "offline") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="player-title" className="auth-card">
          <h1 id="player-title">You Are Offline</h1>
          <p className="notice notice--info" role="status">
            This practice player has not been cached on this device yet. Connect to the internet to
            download it for offline rehearsal.
          </p>
          <button
            type="button"
            className="button button--primary"
            onClick={() => {
              setPageStatus({ type: "loading" });
              setRetryCount((count) => count + 1);
            }}
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  if (pageStatus.type === "not_found") {
    return (
      <main className="auth-layout">
        <section aria-labelledby="player-title" className="auth-card">
          <h1 id="player-title">Link Not Found</h1>
          <p className="notice notice--error" role="alert">
            This practice-player link is invalid or expired. Ask an Organization manager for a new
            link.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              className="button button--primary"
              onClick={() => {
                setPageStatus({ type: "loading" });
                setRetryCount((count) => count + 1);
              }}
              type="button"
            >
              Try again
            </button>
            <a className="button button--secondary" href="/">
              Return to the Organization site
            </a>
          </div>
        </section>
      </main>
    );
  }

  if (pageStatus.type !== "ready") return null;
  const details = pageStatus.details;
  const hasActiveInvite = Boolean(details.activeRosterInvite?.token);
  const isAnonymous = rosterResolution.status === "unavailable";
  const showBanner = shouldShowRosterInviteBanner({
    hasActiveInvite,
    isAnonymous,
    isDismissed: isBannerDismissed,
  });

  const handleDismissBanner = () => {
    writeRosterInviteBannerDismissed(scope);
    setIsBannerDismissed(true);
  };

  const handleJoinComplete = () => {
    setIsJoinModalOpen(false);
    setRosterReloadTrigger((prev) => prev + 1);
  };

  return (
    <main className="public-player-layout">
      <PlayerBrand organizationName={details.organizationName} />
      <section aria-labelledby="player-title" className="public-player">
        <PlayerHeader details={details} />
        {showBanner ? (
          <PlayerRosterInviteBanner
            onDismiss={handleDismissBanner}
            onSignUp={() => {
              setIsJoinModalOpen(true);
            }}
            organizationName={details.organizationName}
          />
        ) : null}
        <PublicPracticePlayer
          details={details}
          initialTrackKey={rosterPart ?? undefined}
          onTrackKeyChange={(key) => {
            setSelectedPartKey(key);
          }}
          rosterProfile={rosterResolution}
          source={source}
        />
        <PlayerInstallCard rosterStatus={rosterResolution.status} />
      </section>
      {details.activeRosterInvite ? (
        <PlayerRosterInviteModal
          initialVoicePart={selectedPartKey ?? rosterPart}
          onClose={() => {
            setIsJoinModalOpen(false);
          }}
          onComplete={handleJoinComplete}
          open={isJoinModalOpen}
          organizationName={details.organizationName}
          token={details.activeRosterInvite.token}
        />
      ) : null}
    </main>
  );
}
