import "../styles/components/ticket-credentials.css";
import "../styles/components/public-ticket-receipts.css";
import type { PublishedOrganizationProjection } from "@choir/contracts";
import { useEffect, useState } from "react";

import { getPublicCommerceProjection, getPublishedOrganizationProjection } from "../api/public";
import { PublicDonationSuccessView } from "./PublicDonationSuccessView";
import { PublicDonationView } from "./PublicDonationView";
import { PublicSponsorArtworkView } from "./PublicSponsorArtworkView";
import { OrganizationLayout, PublicTransactionLayout } from "./PublicOrganizationSite";

type LoadState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly projection: PublishedOrganizationProjection; readonly status: "ready" };

export function PublicDonations({ pathname }: { readonly pathname: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void getPublishedOrganizationProjection(controller.signal)
      .then((projection) => projection ?? getPublicCommerceProjection(controller.signal))
      .then((projection) => {
        setState({ projection, status: "ready" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (state.status !== "ready") return;
    const orgName = state.projection.payload.organizationName;
    if (!orgName) return;
    const previousTitle = document.title;
    document.title = `Donations · ${orgName}`;
    return () => {
      document.title = previousTitle;
    };
  }, [state]);

  if (state.status === "loading") {
    return (
      <main className="auth-layout">
        <p className="notice notice--info">Loading donations…</p>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="auth-layout">
        <p className="notice notice--error">Donations are unavailable.</p>
      </main>
    );
  }

  const settings = state.projection.payload.settings;
  const content =
    pathname === "/donate/success" ? (
      <PublicDonationSuccessView />
    ) : pathname === "/donate/sponsor" ? (
      <PublicSponsorArtworkView />
    ) : (
      <PublicDonationView heading={settings.pageLabels?.donations?.heading} />
    );

  return settings.showBrandingHeaderFooter ? (
    <OrganizationLayout pathname={pathname} projection={state.projection}>
      {content}
    </OrganizationLayout>
  ) : (
    <PublicTransactionLayout projection={state.projection}>{content}</PublicTransactionLayout>
  );
}
