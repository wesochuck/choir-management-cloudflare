import type { PublicWebsiteSettingsRequest } from "@choir/contracts";
import { useEffect, useState } from "react";
import { getPublishedOrganizationProjection } from "../../api";
import type { HomeSchedule } from "../../public/WebsiteFeature";

export function useHomepageSchedule(draft: PublicWebsiteSettingsRequest | null) {
  const [revision, setRevision] = useState(0);
  const [payload, setPayload] = useState<HomeSchedule>();
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const requested = Boolean(draft?.homepage?.featuredId) || revision > 0;
  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    void getPublishedOrganizationProjection(controller.signal, { bypassCache: true })
      .then((result) => {
        if (controller.signal.aborted) return;
        setPayload(result?.payload);
        setStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      });
    return () => {
      controller.abort();
    };
  }, [requested, revision]);
  return {
    payload,
    status,
    load: () => {
      setStatus("loading");
      setRevision((n) => n + 1);
    },
  };
}
export type HomepageSchedule = ReturnType<typeof useHomepageSchedule>;
