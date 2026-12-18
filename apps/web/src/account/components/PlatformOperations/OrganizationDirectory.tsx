import type { PlatformOrganizationSummary } from "@choir/contracts";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AuthApiError } from "../../../api/client";
import { listPlatformOrganizations, provisionOrganization } from "../../../api/platform";
import { queryKeys } from "../../../api/queryKeys";
import { FleetSchemaPreparation } from "./FleetSchemaPreparation";
import { PlatformOrganizationDomains } from "./OrganizationDomains";
import { StripeConnectRecovery } from "./StripeConnectRecovery";
import {
  organizationAccessHref,
  organizationHref,
  organizationStatus,
  type DirectoryState,
} from "./shared";

type OrganizationsPage = Awaited<ReturnType<typeof listPlatformOrganizations>>;

export function OrganizationDirectory() {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [recoveryOrganizationId, setRecoveryOrganizationId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const directoryQuery = useInfiniteQuery<
    OrganizationsPage,
    Error,
    InfiniteData<OrganizationsPage, string | null>,
    typeof queryKeys.platform.organizations,
    string | null
  >({
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) => listPlatformOrganizations(pageParam, signal),
    queryKey: queryKeys.platform.organizations,
  });

  const directory: DirectoryState = useMemo(() => {
    if (directoryQuery.isError && !directoryQuery.data) return { status: "error" };
    if (directoryQuery.data !== undefined) {
      const pages = directoryQuery.data.pages;
      const lastPage = pages[pages.length - 1];
      return {
        nextCursor: lastPage?.nextCursor ?? null,
        organizations: pages.flatMap((page) => page.organizations),
        status: "ready",
      };
    }
    return { status: "loading" };
  }, [directoryQuery.data, directoryQuery.isError]);

  const createOrganizationMutation = useMutation({
    mutationFn: (input: { readonly name: string; readonly slug: string }) =>
      provisionOrganization(input),
    onError: (error: unknown) => {
      setActionError(
        error instanceof AuthApiError
          ? error.message
          : "Organization provisioning could not be started. Try again.",
      );
    },
    onMutate: () => {
      setActionError(null);
      setSuccessMessage(null);
    },
    onSuccess: (result, variables) => {
      const pendingOrganization: PlatformOrganizationSummary = {
        canonicalHostname: result.canonicalHostname,
        canonicalStatus: result.canonicalStatus,
        lifecycleState: result.lifecycleState,
        name: variables.name,
        operationalSchemaVersion: 0,
        organizationId: result.organizationId,
        provisionedAt: null,
        slug: variables.slug,
      };
      queryClient.setQueryData<InfiniteData<OrganizationsPage, string | null>>(
        queryKeys.platform.organizations,
        (current) => {
          if (!current || current.pages.length === 0) return current;
          const [firstPage, ...restPages] = current.pages;
          if (!firstPage) return current;
          return {
            ...current,
            pages: [
              {
                ...firstPage,
                organizations: [
                  pendingOrganization,
                  ...firstPage.organizations.filter(
                    (organization) => organization.organizationId !== result.organizationId,
                  ),
                ],
              },
              ...restPages.map((page) => ({
                ...page,
                organizations: page.organizations.filter(
                  (organization) => organization.organizationId !== result.organizationId,
                ),
              })),
            ],
          };
        },
      );
      setName("");
      setSlug("");
      setSuccessMessage(
        result.canonicalStatus === "active"
          ? `${variables.name} provisioning started.`
          : `${variables.name} provisioning started. Its canonical hostname remains pending until a managed Cloudflare domain is configured.`,
      );
    },
  });

  const busy = createOrganizationMutation.isPending || directoryQuery.isFetchingNextPage;

  async function loadMore() {
    if (!directoryQuery.hasNextPage || directoryQuery.isFetchingNextPage) {
      return;
    }
    setActionError(null);
    const result = await directoryQuery.fetchNextPage();
    if (result.isError) {
      setActionError("More Organizations could not be loaded. Try again.");
    }
  }

  function createOrganization() {
    const normalizedName = name.trim();
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedName || normalizedName.length > 120) {
      setActionError("Enter an Organization name of at most 120 characters.");
      return;
    }
    if (
      normalizedSlug.length < 2 ||
      normalizedSlug.length > 63 ||
      !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(normalizedSlug)
    ) {
      setActionError(
        "Use 2–63 lowercase letters, numbers, or interior hyphens for the hostname slug.",
      );
      return;
    }

    createOrganizationMutation.mutate({ name: normalizedName, slug: normalizedSlug });
  }

  return (
    <div className="platform-operations" aria-labelledby="platform-provisioning-title">
      <div className="section-heading section-heading--nested platform-operation__heading">
        <h3 id="platform-provisioning-title">Organization provisioning</h3>
        <p>
          Create one audited Organization registry and Durable Object at a time. Canonical hostname
          activation stays pending on workers.dev until a managed Cloudflare domain is available.
          Select an Organization below to open it or manage temporary scoped Platform access.
        </p>
      </div>
      {actionError ? (
        <p className="notice notice--error" role="alert">
          {actionError}
        </p>
      ) : null}
      {successMessage ? (
        <p className="notice notice--success" role="status">
          {successMessage}
        </p>
      ) : null}
      <form
        className="form-stack platform-provisioning-form"
        onSubmit={(event) => {
          event.preventDefault();
          createOrganization();
        }}
      >
        <div className="field">
          <label htmlFor="platform-organization-name">Organization name</label>
          <input
            autoComplete="organization"
            id="platform-organization-name"
            maxLength={120}
            onChange={(event) => {
              setName(event.target.value);
            }}
            required
            value={name}
          />
        </div>
        <div className="field">
          <label htmlFor="platform-organization-slug">Hostname slug</label>
          <input
            autoCapitalize="none"
            autoComplete="off"
            id="platform-organization-slug"
            maxLength={63}
            minLength={2}
            onChange={(event) => {
              setSlug(event.target.value.toLowerCase());
            }}
            pattern="[a-z0-9](?:[a-z0-9-]*[a-z0-9])?"
            required
            value={slug}
          />
        </div>
        <button className="button button--primary" disabled={busy} type="submit">
          {busy ? "Starting provisioning…" : "Create Organization"}
        </button>
      </form>

      <div className="platform-directory platform-directory--organizations" aria-live="polite">
        <h4>Platform Organizations</h4>
        {directory.status === "loading" ? <p>Loading Organizations…</p> : null}
        {directory.status === "error" ? (
          <p className="notice notice--error" role="alert">
            The Platform Organization directory could not be loaded. Refresh and try again.
          </p>
        ) : null}
        {directory.status === "ready" && directory.organizations.length === 0 ? (
          <p className="empty-state">No Organizations have been provisioned yet.</p>
        ) : null}
        {directory.status === "ready" && directory.organizations.length > 0 ? (
          <ul className="account-list platform-organization-list platform-organization-list--directory">
            {directory.organizations.map((organization) => {
              const ready = organizationStatus(organization) === "Ready";
              return (
                <li key={organization.organizationId}>
                  <div className="platform-organization-card__identity">
                    <h5>{organization.name}</h5>
                    <p>{organization.canonicalHostname}</p>
                    <span className="status-pill">{organizationStatus(organization)}</span>
                  </div>
                  <PlatformOrganizationDomains organizationId={organization.organizationId} />
                  {ready ? (
                    <div className="platform-organization-actions">
                      <a
                        className="button button--secondary"
                        href={organizationHref(organization.canonicalHostname)}
                      >
                        Open {organization.name}
                      </a>
                      <a
                        className="button button--secondary"
                        href={organizationAccessHref(organization.canonicalHostname)}
                      >
                        Manage access
                      </a>
                      <button
                        aria-expanded={recoveryOrganizationId === organization.organizationId}
                        className="button button--secondary"
                        onClick={() => {
                          setRecoveryOrganizationId((current) =>
                            current === organization.organizationId
                              ? null
                              : organization.organizationId,
                          );
                        }}
                        type="button"
                      >
                        Stripe Connect recovery
                      </button>
                    </div>
                  ) : null}
                  {ready && recoveryOrganizationId === organization.organizationId ? (
                    <StripeConnectRecovery
                      key={organization.organizationId}
                      organizationId={organization.organizationId}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {directory.status === "ready" && directory.nextCursor ? (
          <button
            className="button button--secondary platform-load-more"
            disabled={busy}
            onClick={() => {
              void loadMore();
            }}
            type="button"
          >
            {busy ? "Loading…" : "Load more Organizations"}
          </button>
        ) : null}
      </div>

      <FleetSchemaPreparation />
    </div>
  );
}
