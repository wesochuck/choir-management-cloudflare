import type { AccessState } from "../AuthenticatedShell/types";

export type MemberWorkspaceAccessStatus = AccessState["status"];

export function DashboardInitialState({
  error,
  loading,
  onRetry,
}: {
  readonly error: string | null;
  readonly loading: boolean;
  readonly onRetry: () => void;
}) {
  if (loading) {
    return (
      <p className="notice notice--info" role="status">
        Loading your member workspace…
      </p>
    );
  }
  if (!error) return null;
  return (
    <section className="account-layout member-dashboard">
      <p className="notice notice--error" role="alert">
        {error}
      </p>
      <button className="button button--primary" onClick={onRetry} type="button">
        Try again
      </button>
    </section>
  );
}

export function MemberDashboardAccessState({
  accessStatus,
  navigate,
}: {
  readonly accessStatus: MemberWorkspaceAccessStatus;
  readonly navigate: (href: string) => void;
}) {
  if (accessStatus === "loading") {
    return (
      <p className="notice notice--info" role="status">
        Loading your member workspace…
      </p>
    );
  }

  const content =
    accessStatus === "none"
      ? {
          heading: "Choose an Organization to get started",
          message:
            "Your member workspace shows schedules, RSVPs, practice tracks, and Organization updates after you open an active Organization Membership.",
        }
      : accessStatus === "error"
        ? {
            heading: "We couldn’t verify your Organization access",
            message:
              "Open your account to choose an active Organization Membership, then return here to see your member workspace.",
          }
        : {
            heading: "Your member workspace is not ready yet",
            message:
              "Your Organization access needs to be verified before your schedule and updates can appear here. Ask an Organization Administrator for help.",
          };

  return (
    <section
      aria-labelledby="member-dashboard-access-title"
      className="surface-card empty-page member-dashboard__access-state"
    >
      <h2 id="member-dashboard-access-title">{content.heading}</h2>
      <p>{content.message}</p>
      <button
        className="button button--primary"
        onClick={() => {
          navigate("/account/organizations");
        }}
        type="button"
      >
        View your Organizations
      </button>
    </section>
  );
}
