import type { OrganizationAuthStatusResponse } from "@choir/contracts";
import { RosterPageView } from "./view";
import { useRosterPageController } from "./hooks";
import type { ProfileTab, RosterSection } from "./types";

export function RosterPage({
  actorRole = "administrator",
  enabled,
  initialSection = "roster",
  initialProfileId,
  initialProfileTab = "info",
}: {
  readonly actorRole?: OrganizationAuthStatusResponse["role"];
  readonly enabled: boolean;
  readonly initialSection?: RosterSection;
  readonly initialProfileId?: string | null;
  readonly initialProfileTab?: ProfileTab;
}) {
  return (
    <RosterPageView
      actorRole={actorRole}
      initialSection={initialSection}
      model={useRosterPageController({
        enabled,
        ...(initialProfileId === undefined ? {} : { initialProfileId }),
        initialProfileTab,
      })}
    />
  );
}
