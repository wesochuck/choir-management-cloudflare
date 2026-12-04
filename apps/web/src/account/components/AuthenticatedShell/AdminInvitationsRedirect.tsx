import { useEffect } from "react";

export function AdminInvitationsRedirect({
  navigate,
  rosterModuleEnabled,
}: {
  readonly navigate: (href: string, options?: { readonly replace?: boolean }) => void;
  readonly rosterModuleEnabled: boolean;
}) {
  useEffect(() => {
    const target = rosterModuleEnabled
      ? "/admin/roster?section=invitations"
      : "/admin/settings?tab=team";
    navigate(target, { replace: true });
  }, [navigate, rosterModuleEnabled]);

  return (
    <p className="notice notice--info" role="status">
      {rosterModuleEnabled ? "Redirecting to Roster invitations…" : "Redirecting to Team & access…"}
    </p>
  );
}
