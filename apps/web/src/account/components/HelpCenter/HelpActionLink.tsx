import { resolveHelpLink } from "../../help/linkResolver";
import type { HelpActionItem, HelpViewerContext } from "../../help/types";
import { AppLink } from "../AuthenticatedShell/navigation";

export interface HelpActionLinkProps {
  readonly item: HelpActionItem;
  readonly onNavigate: (href: string) => void;
  readonly variant?: "chip" | "inline";
  readonly viewer: HelpViewerContext;
}

export function HelpActionLink({
  item,
  onNavigate,
  variant = "chip",
  viewer,
}: HelpActionLinkProps) {
  const resolved = resolveHelpLink(item.label, item.target, viewer);

  if (resolved.status === "available") {
    return (
      <AppLink
        className={variant === "chip" ? "help-action-chip" : "help-inline-link"}
        href={resolved.href}
        onNavigate={onNavigate}
      >
        <span>{resolved.label}</span>
        <span aria-hidden="true" className="help-action-chip__arrow">
          →
        </span>
      </AppLink>
    );
  }

  if (resolved.status === "module-disabled") {
    return (
      <span className="help-action-chip help-action-chip--disabled">
        <span>{resolved.label}</span>
        <span className="help-status-pill">Module disabled</span>
        {resolved.canEnableModules ? (
          <AppLink
            className="help-inline-link"
            href="/admin/settings/modules"
            onNavigate={onNavigate}
          >
            Enable module
          </AppLink>
        ) : null}
      </span>
    );
  }

  if (resolved.status === "read-only-platform") {
    return (
      <span className="help-action-chip help-action-chip--disabled">
        <span>{resolved.label}</span>
        <AppLink className="help-inline-link" href={resolved.elevationHref} onNavigate={onNavigate}>
          Elevate access
        </AppLink>
      </span>
    );
  }

  return (
    <span className="help-action-chip help-action-chip--restricted">
      <span>{resolved.label}</span>
      <span className="help-status-pill">{resolved.requiredRoleLabel}</span>
    </span>
  );
}
