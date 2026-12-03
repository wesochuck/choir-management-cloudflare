import type { MemberDashboardResponse } from "@choir/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AuthApiError, getMemberDashboard, getMemberPracticeLink, setMyEventRsvp } from "../api";
import { MemberConcertHero } from "./components/MemberConcertHero";
import {
  DashboardInitialState,
  MemberDashboardAccessState,
  type MemberWorkspaceAccessStatus,
} from "./components/MemberDashboard/DashboardAccess";
import { DashboardDialogs } from "./components/MemberDashboard/DashboardDialogs";
import { DashboardSchedule } from "./components/MemberDashboard/DashboardSchedule";
import { DashboardWidgets } from "./components/MemberDashboard/DashboardWidgets";

type DashboardEvent = MemberDashboardResponse["events"][number];

export function DashboardView({
  accessStatus,
  enabled,
  navigate,
}: {
  readonly accessStatus: MemberWorkspaceAccessStatus;
  readonly enabled: boolean;
  readonly navigate: (href: string) => void;
}) {
  const [dashboard, setDashboard] = useState<MemberDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [declineEvent, setDeclineEvent] = useState<DashboardEvent | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [selectedBulletinId, setSelectedBulletinId] = useState<string | null>(null);
  const practiceTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (practiceTimeoutRef.current !== null) {
        window.clearTimeout(practiceTimeoutRef.current);
      }
    };
  }, []);

  const loadDashboard = useCallback(
    async (showLoading = false): Promise<void> => {
      if (!enabled) return;
      if (showLoading) setLoading(true);
      try {
        const result = await getMemberDashboard();
        setDashboard(result);
        setError(null);
      } catch {
        setError("Your member dashboard could not be loaded. Try again.");
      } finally {
        setLoading(false);
      }
    },
    [enabled],
  );

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    getMemberDashboard().then(
      (result) => {
        if (!active) return;
        setDashboard(result);
        setError(null);
        setLoading(false);
      },
      () => {
        if (!active) return;
        setError("Your member dashboard could not be loaded. Try again.");
        setLoading(false);
      },
    );
    function resetBusy(): void {
      if (practiceTimeoutRef.current !== null) {
        window.clearTimeout(practiceTimeoutRef.current);
        practiceTimeoutRef.current = null;
      }
      setBusyEventId(null);
    }
    function refreshOnFocus(): void {
      resetBusy();
      void loadDashboard();
    }
    function handlePageShow(event: PageTransitionEvent): void {
      resetBusy();
      if (event.persisted) {
        void loadDashboard();
      }
    }
    function handlePageHide(): void {
      resetBusy();
    }
    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [enabled, loadDashboard]);

  async function updateRsvp(
    event: DashboardEvent,
    rsvp: "No" | "Yes",
    rsvpNote = "",
    emergencyCancel = false,
  ): Promise<boolean> {
    setBusyEventId(event.id);
    setActionError(null);
    setActionMessage(null);
    try {
      if (emergencyCancel) {
        await setMyEventRsvp(event.id, rsvp, rsvpNote, true);
      } else {
        await setMyEventRsvp(event.id, rsvp, rsvpNote);
      }
      await loadDashboard();
      setActionMessage("Your RSVP was updated.");
      return true;
    } catch (error: unknown) {
      setActionError(
        error instanceof AuthApiError
          ? error.message
          : "Your RSVP could not be updated. Please try again.",
      );
      return false;
    } finally {
      setBusyEventId(null);
    }
  }

  async function openPractice(event: DashboardEvent): Promise<void> {
    if (!event.practice.sourceEventId) return;
    if (practiceTimeoutRef.current !== null) {
      window.clearTimeout(practiceTimeoutRef.current);
      practiceTimeoutRef.current = null;
    }
    setBusyEventId(event.id);
    setActionError(null);
    setActionMessage(null);
    try {
      const href = await getMemberPracticeLink(event.practice.sourceEventId);
      window.location.assign(href);
      practiceTimeoutRef.current = window.setTimeout(() => {
        setBusyEventId((current) => (current === event.id ? null : current));
        practiceTimeoutRef.current = null;
      }, 3000);
    } catch {
      setActionError("The practice player could not be opened.");
      setBusyEventId(null);
    }
  }

  const selectedBulletin = dashboard?.bulletins.find(({ id }) => id === selectedBulletinId) ?? null;
  const activeSeasonLabel = useMemo(() => {
    const status = dashboard?.activeSeason?.duesStatus;
    if (!status) return "Not paid";
    if (status === "paid") return "Paid";
    if (status === "pending") return "Payment pending";
    if (status === "refunded") return "Refunded";
    return "Payment expired";
  }, [dashboard?.activeSeason?.duesStatus]);

  const events = dashboard?.events;
  const nextConcert = useMemo(
    () => events?.find((event) => event.type === "Performance") ?? null,
    [events],
  );

  const rehearsalsRemainingCount = useMemo(() => {
    if (!nextConcert || !events) return 0;
    const concertTime = new Date(nextConcert.startsAt).getTime();
    return events.filter(
      (event) => event.type === "Rehearsal" && new Date(event.startsAt).getTime() < concertTime,
    ).length;
  }, [events, nextConcert]);

  if (!enabled) {
    return <MemberDashboardAccessState accessStatus={accessStatus} navigate={navigate} />;
  }
  if (!dashboard) {
    return (
      <DashboardInitialState
        error={error}
        loading={loading}
        onRetry={() => {
          void loadDashboard(true);
        }}
      />
    );
  }
  return (
    <main className="account-layout member-dashboard">
      {error ? (
        <p className="notice notice--warning" role="status">
          {error}
        </p>
      ) : null}
      {dashboard.profileLinkRequired ? (
        <section className="notice notice--info" aria-labelledby="member-dashboard-profile-title">
          <strong id="member-dashboard-profile-title">
            Your member profile is not linked yet.
          </strong>
          <p>
            Ask an Organization Owner or Administrator to link your membership so your events,
            RSVPs, dues, and updates can appear here.
          </p>
        </section>
      ) : null}
      {actionError ? (
        <p className="notice notice--error" role="alert" hidden={declineEvent !== null}>
          {actionError}
        </p>
      ) : null}
      {actionMessage ? (
        <p className="notice notice--success" role="status">
          {actionMessage}
        </p>
      ) : null}
      {nextConcert ? (
        <MemberConcertHero
          busyEventId={busyEventId}
          concert={nextConcert}
          onOpenPractice={(event) => {
            void openPractice(event);
          }}
          rehearsalsRemainingCount={rehearsalsRemainingCount}
          timezone={dashboard.timezone}
        />
      ) : null}
      <div className="member-dashboard__layout">
        <DashboardSchedule
          busyEventId={busyEventId}
          dashboard={dashboard}
          navigate={navigate}
          onDeclineRehearsal={(event) => {
            setDeclineEvent(event);
            setDeclineNote(event.rsvpNote || "");
            setActionError(null);
            setActionMessage(null);
          }}
          onOpenPractice={(event) => {
            void openPractice(event);
          }}
          onRsvp={(event, rsvp) => {
            void updateRsvp(event, rsvp);
          }}
        />
        <DashboardWidgets
          activeSeasonLabel={activeSeasonLabel}
          dashboard={dashboard}
          navigate={navigate}
          onSelectBulletin={setSelectedBulletinId}
        />
      </div>
      <DashboardDialogs
        actionError={actionError}
        busyEventId={busyEventId}
        declineEvent={declineEvent}
        declineNote={declineNote}
        onChangeDeclineNote={setDeclineNote}
        onCloseBulletin={() => {
          setSelectedBulletinId(null);
        }}
        onCloseDecline={() => {
          if (busyEventId === null) {
            setDeclineEvent(null);
            setDeclineNote("");
            setActionError(null);
          }
        }}
        onDecline={() => {
          if (!declineEvent) return;
          const emergencyCancel = Boolean(
            !declineEvent.rsvpSelfServiceOpen && declineEvent.rsvpEmergencyCancelOpen,
          );
          void updateRsvp(declineEvent, "No", declineNote.trim(), emergencyCancel).then(
            (succeeded) => {
              if (!succeeded) return;
              setDeclineEvent(null);
              setDeclineNote("");
            },
          );
        }}
        selectedBulletin={selectedBulletin}
      />
    </main>
  );
}
