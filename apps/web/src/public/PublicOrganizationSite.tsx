import { GoogleAdsTag } from "./GoogleAdsTag";
import {
  normalizedHomeSections,
  normalizedPageSections,
  normalizedPublicWebsitePages,
  websitePageHasContent,
  type PublicWebsiteSettingsRequest,
  type PublishedOrganizationProjection,
  type WebsiteSection,
} from "@choir/contracts";
import { publicPageHeading, publicPageNavigationLabel } from "./publicPageLabels";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { getPublishedOrganizationProjection } from "../api/public";
import { PublicOrganizationBrand } from "./PublicOrganizationBrand";
import { mediaUrl } from "./publicMedia";
import { PublicWebsiteFooter } from "./PublicWebsiteFooter";
import {
  publicSiteStyle,
  publicSiteSurfaceAttributes,
  usePublicPerformanceSchedule,
  type PublicPerformanceItem,
} from "./publicWebsiteHelpers";
import {
  externalNavKey,
  pageNavKey,
  safeExternalWebsiteInfo,
  sortNavigationByOrder,
} from "./publicWebsiteNavigation";
import { PublicPerformanceCards, PublicWebsiteSectionView } from "./PublicWebsiteSections";

type ProjectionState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly projection: PublishedOrganizationProjection | null; readonly status: "ready" };

function SiteHeaderBrand({
  organizationName,
  logoUrl,
  onEditBrand,
  onSelectInternal,
}: {
  readonly organizationName: string;
  readonly logoUrl: string | null;
  readonly onEditBrand?: (() => void) | undefined;
  readonly onSelectInternal?: ((href: string, pageId?: string) => void) | undefined;
}) {
  if (onEditBrand) {
    return (
      <button
        aria-label={`${organizationName} — edit logo and header branding`}
        className="public-site-brand public-brand preview-nav-link website-brand-editable"
        onClick={(event) => {
          event.stopPropagation();
          onEditBrand();
        }}
        title="Edit logo and header branding"
        type="button"
      >
        {logoUrl ? <img alt="" className="public-brand__logo" src={logoUrl} /> : null}
        <span className="public-brand__name">{organizationName}</span>
      </button>
    );
  }
  if (onSelectInternal) {
    return (
      <button
        className="public-site-brand public-brand preview-nav-link"
        onClick={() => {
          onSelectInternal("/", "home");
        }}
        type="button"
      >
        {logoUrl ? <img alt="" className="public-brand__logo" src={logoUrl} /> : null}
        <span className="public-brand__name">{organizationName}</span>
      </button>
    );
  }
  return <PublicOrganizationBrand organizationName={organizationName} publishedLogoUrl={logoUrl} />;
}

interface HeaderNavItem {
  readonly href: string;
  readonly label: string;
  readonly pageId?: string;
  readonly external?: boolean;
  readonly newTab?: boolean;
}

function PublicSiteNavLinks({
  isMenuOpen,
  navigation,
  onCloseMenu,
  onSelectInternal,
  pathname,
}: {
  readonly isMenuOpen: boolean;
  readonly navigation: readonly HeaderNavItem[];
  readonly onCloseMenu: () => void;
  readonly onSelectInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly pathname: string;
}) {
  if (navigation.length === 0) return null;
  return (
    <div
      className="public-site-nav__links"
      data-open={isMenuOpen ? "true" : "false"}
      id="public-site-nav-links"
    >
      {navigation.map((item) => {
        const isCurrent =
          !item.external &&
          (pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`)));
        if (onSelectInternal && !item.external) {
          return (
            <button
              aria-current={isCurrent ? "page" : undefined}
              className={`preview-nav-link${isCurrent ? " is-active" : ""}`}
              key={item.href}
              onClick={() => {
                onCloseMenu();
                onSelectInternal(item.href, item.pageId);
              }}
              type="button"
            >
              {item.label}
            </button>
          );
        }
        return (
          <a
            aria-current={isCurrent ? "page" : undefined}
            className={isCurrent ? "is-active" : undefined}
            href={item.href}
            key={item.href}
            onClick={onCloseMenu}
            rel={item.newTab ? "noopener noreferrer" : undefined}
            target={item.newTab ? "_blank" : undefined}
          >
            {item.label}
          </a>
        );
      })}
    </div>
  );
}

function PublicSiteHeaderActions({
  hasNavigation,
  isMenuOpen,
  onToggleMenu,
  performerLabel,
  showAccountLink,
  signedIn,
}: {
  readonly hasNavigation: boolean;
  readonly isMenuOpen: boolean;
  readonly onToggleMenu: () => void;
  readonly performerLabel?: string | undefined;
  readonly showAccountLink: boolean;
  readonly signedIn: boolean;
}) {
  if (!showAccountLink && !hasNavigation) return null;
  return (
    <div className="public-site-nav__actions">
      {showAccountLink ? (
        <a className="public-site-account-link" href="/login">
          {signedIn ? (
            <svg
              aria-hidden="true"
              fill="none"
              height="18"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
              width="18"
            >
              <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
          ) : null}
          {signedIn ? "My dashboard" : `${performerLabel ?? "Performer"} login`}
        </a>
      ) : null}
      {hasNavigation ? (
        <button
          aria-controls="public-site-nav-links"
          aria-expanded={isMenuOpen}
          aria-label={isMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          className="public-site-menu-toggle"
          onClick={onToggleMenu}
          type="button"
        >
          <svg
            aria-hidden="true"
            fill="none"
            height="18"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.2"
            viewBox="0 0 24 24"
            width="18"
          >
            {isMenuOpen ? <path d="M18 6 6 18M6 6l12 12" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      ) : null}
    </div>
  );
}

export function PublicSiteHeader({
  settings,
  organizationName,
  logoUrl,
  hasPerformances,
  pathname = "/",
  performerLabel,
  signedIn = false,
  showAccountLink = true,
  standaloneMode = false,
  onSelectInternal,
  onEditBrand,
}: {
  readonly settings: PublicWebsiteSettingsRequest;
  readonly organizationName: string;
  readonly logoUrl: string | null;
  readonly hasPerformances: boolean;
  readonly pathname?: string | undefined;
  readonly performerLabel?: string | undefined;
  readonly signedIn?: boolean | undefined;
  readonly showAccountLink?: boolean;
  readonly standaloneMode?: boolean | undefined;
  readonly onSelectInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly onEditBrand?: (() => void) | undefined;
}) {
  const pages = normalizedPublicWebsitePages(settings).filter(
    (page) => websitePageHasContent(page) && page.showInNavigation,
  );
  const externalLinks = settings.externalNavigationLinks ?? [];

  const unorderedNavigation: {
    readonly navKey: string;
    readonly href: string;
    readonly label: string;
    readonly pageId?: string;
    readonly external?: boolean;
    readonly newTab?: boolean;
  }[] = [
    ...(hasPerformances
      ? [
          {
            navKey: "performances",
            href: "/performances",
            label: publicPageNavigationLabel(settings, "performances"),
          },
        ]
      : []),
    ...pages.map((page) => ({
      navKey: pageNavKey(page.id),
      href: `/${page.slug}`,
      label: page.navigationLabel ?? page.title,
      pageId: page.id,
    })),
    ...(settings.enabledNavigation.includes("tickets")
      ? [
          {
            navKey: "tickets",
            href: "/tickets",
            label: publicPageNavigationLabel(settings, "tickets"),
          },
        ]
      : []),
    ...(settings.enabledNavigation.includes("donations")
      ? [
          {
            navKey: "donations",
            href: "/donate",
            label: publicPageNavigationLabel(settings, "donations"),
          },
        ]
      : []),
    ...(settings.enabledNavigation.includes("auditions")
      ? [
          {
            navKey: "auditions",
            href: "/auditions",
            label: publicPageNavigationLabel(settings, "auditions"),
          },
        ]
      : []),
    ...externalLinks.map((link) => ({
      navKey: externalNavKey(link.id),
      href: link.url,
      label: link.label,
      external: true,
      newTab: link.newTab,
    })),
  ];

  const navigation = sortNavigationByOrder(unorderedNavigation, settings.navigationOrder);
  const externalSite = standaloneMode ? safeExternalWebsiteInfo(settings.externalWebsiteUrl) : null;

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPathname, setMenuPathname] = useState(pathname);
  const isMenuOpen = menuOpen && menuPathname === pathname;

  useEffect(() => {
    if (!isMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMenuOpen]);

  if (standaloneMode) {
    return (
      <header className="public-site-header public-site-header--brand-only">
        <SiteHeaderBrand
          logoUrl={logoUrl}
          onEditBrand={onEditBrand}
          onSelectInternal={onSelectInternal}
          organizationName={organizationName}
        />
        {externalSite ? (
          <a className="public-site-back-link" href={externalSite.href} rel="noopener noreferrer">
            ← Back to {externalSite.hostname}
          </a>
        ) : null}
      </header>
    );
  }

  return (
    <header className="public-site-header" data-menu-open={isMenuOpen ? "true" : "false"}>
      <SiteHeaderBrand
        logoUrl={logoUrl}
        onEditBrand={onEditBrand}
        onSelectInternal={onSelectInternal}
        organizationName={organizationName}
      />
      <nav aria-label="Public website" className="public-site-nav">
        <PublicSiteNavLinks
          isMenuOpen={isMenuOpen}
          navigation={navigation}
          onCloseMenu={() => {
            setMenuOpen(false);
          }}
          onSelectInternal={onSelectInternal}
          pathname={pathname}
        />
        <PublicSiteHeaderActions
          hasNavigation={navigation.length > 0}
          isMenuOpen={isMenuOpen}
          onToggleMenu={() => {
            setMenuPathname(pathname);
            setMenuOpen((current) => !(current && menuPathname === pathname));
          }}
          performerLabel={performerLabel}
          showAccountLink={showAccountLink}
          signedIn={signedIn}
        />
      </nav>
    </header>
  );
}

export function OrganizationLayout({
  children,
  pathname = "/",
  projection,
  signedIn = false,
  tracking = false,
}: {
  readonly children: ReactNode;
  readonly pathname?: string | undefined;
  readonly projection: PublishedOrganizationProjection;
  readonly tracking?: boolean;
  readonly signedIn?: boolean | undefined;
}) {
  const { performances, settings } = projection.payload;
  const hasPerformances = performances.length > 0;
  return (
    <div
      className="public-site"
      style={publicSiteStyle(settings)}
      {...publicSiteSurfaceAttributes(settings)}
    >
      <PublicSiteHeader
        hasPerformances={hasPerformances}
        logoUrl={settings.logoFileId ? mediaUrl(projection, settings.logoFileId) : null}
        organizationName={projection.payload.organizationName}
        pathname={pathname}
        performerLabel={projection.payload.performerLabel}
        settings={settings}
        signedIn={signedIn}
      />
      {tracking ? <GoogleAdsTag tagId={settings.googleAdsTagId} /> : null}
      <main>{children}</main>
      <PublicWebsiteFooter
        settings={settings}
        organizationName={projection.payload.organizationName}
        year={new Date(projection.generatedAt).getUTCFullYear()}
      />
    </div>
  );
}

export function PublicTransactionLayout({
  children,
  projection,
}: {
  readonly children: ReactNode;
  readonly projection: PublishedOrganizationProjection;
}) {
  const { settings } = projection.payload;
  const externalSite = safeExternalWebsiteInfo(settings.externalWebsiteUrl);
  return (
    <div
      className="public-site"
      style={publicSiteStyle(settings)}
      {...publicSiteSurfaceAttributes(settings)}
    >
      <header className="public-site-header public-site-header--brand-only">
        <PublicOrganizationBrand
          href={externalSite ? externalSite.href : "/"}
          organizationName={projection.payload.organizationName}
          publishedLogoUrl={settings.logoFileId ? mediaUrl(projection, settings.logoFileId) : null}
        />
        {externalSite ? (
          <a className="public-site-back-link" href={externalSite.href} rel="noopener noreferrer">
            ← Back to {externalSite.hostname}
          </a>
        ) : null}
      </header>
      <main>{children}</main>
      <PublicWebsiteFooter
        settings={settings}
        organizationName={projection.payload.organizationName}
        year={new Date(projection.generatedAt).getUTCFullYear()}
      />
    </div>
  );
}

function OrganizationHome({
  pathname,
  projection,
  signedIn,
}: {
  readonly pathname: string;
  readonly projection: PublishedOrganizationProjection;
  readonly signedIn?: boolean | undefined;
}) {
  const { performances, settings } = projection.payload;
  const { upcoming, past } = usePublicPerformanceSchedule(performances);
  const files = useMemo(
    () => new Set(projection.payload.mediaFileIds),
    [projection.payload.mediaFileIds],
  );
  const resolveMediaUrl = (fileId: string) =>
    files.has(fileId) ? mediaUrl(projection, fileId) : null;
  const sections = normalizedHomeSections(settings);
  const showLegacyEmptyState =
    settings.homeSections === undefined &&
    upcoming.length === 0 &&
    past.length === 0 &&
    !settings.aboutUsText.trim();

  return (
    <OrganizationLayout pathname={pathname} projection={projection} signedIn={signedIn} tracking>
      {sections.map((section) => (
        <PublicWebsiteSectionView
          key={section.id}
          organizationName={projection.payload.organizationName}
          performances={performances}
          resolveMediaUrl={resolveMediaUrl}
          section={section}
          settings={settings}
          timezone={projection.payload.timezone}
        />
      ))}
      {showLegacyEmptyState ? (
        <section className="public-section public-section--narrow">
          <div className="empty-state">
            <p>Welcome! Our public schedule and choir story are currently being updated.</p>
            {settings.contactEmail ? (
              <p>
                Interested in getting in touch?{" "}
                <a href={`mailto:${settings.contactEmail}`}>Contact us directly</a>.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
    </OrganizationLayout>
  );
}

function renderPerformanceSections(
  override: ReactNode | undefined,
  show: boolean,
  sections: readonly WebsiteSection[],
  props: {
    readonly organizationName: string;
    readonly performances: readonly PublicPerformanceItem[];
    readonly resolveMediaUrl: (fileId: string) => string | null;
    readonly settings: PublicWebsiteSettingsRequest;
    readonly timezone: string;
  },
): ReactNode {
  if (override !== undefined) return override;
  if (!show || sections.length === 0) return null;
  return sections.map((section) => (
    <PublicWebsiteSectionView
      key={section.id}
      organizationName={props.organizationName}
      performances={props.performances}
      resolveMediaUrl={props.resolveMediaUrl}
      section={section}
      settings={props.settings}
      timezone={props.timezone}
    />
  ));
}

export function PublicPerformancesContent({
  contactEmail,
  disableNavigation = false,
  enabledNavigation,
  organizationName = "",
  performances,
  renderBottomSections,
  renderTopSections,
  resolveMediaUrl,
  settings,
  timezone,
}: {
  readonly contactEmail: string;
  readonly disableNavigation?: boolean | undefined;
  readonly enabledNavigation: readonly string[];
  readonly organizationName?: string | undefined;
  readonly performances: readonly PublicPerformanceItem[];
  readonly renderBottomSections?: ReactNode | undefined;
  readonly renderTopSections?: ReactNode | undefined;
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly settings: PublicWebsiteSettingsRequest;
  readonly timezone: string;
}) {
  const hasPerformances = performances.length > 0;
  const { upcoming, past } = usePublicPerformanceSchedule(performances);
  const showCustomSections =
    settings.performancesSectionsOnlyWhenNoUpcoming !== true || upcoming.length === 0;
  const sectionProps = { organizationName, performances, resolveMediaUrl, settings, timezone };
  const resolvedTopSections = renderPerformanceSections(
    renderTopSections,
    showCustomSections,
    settings.performancesTopSections ?? [],
    sectionProps,
  );
  const resolvedBottomSections = renderPerformanceSections(
    renderBottomSections,
    showCustomSections,
    settings.performancesBottomSections ?? [],
    sectionProps,
  );

  return (
    <>
      <section className="public-section public-section--performances public-section--performances-header">
        <h1>{publicPageHeading(settings, "performances", "Performances")}</h1>
        <p className="public-performances-intro">
          Join us at an upcoming event, or explore performances from past seasons.
        </p>
      </section>
      {resolvedTopSections ? (
        <div className="public-performances-slot public-performances-slot--top">
          {resolvedTopSections}
        </div>
      ) : null}
      <section className="public-section public-section--performances">
        {hasPerformances ? (
          <>
            <section
              aria-labelledby="upcoming-performances-title"
              className="public-performance-schedule"
            >
              <h2 id="upcoming-performances-title">Upcoming performances</h2>
              {upcoming.length > 0 ? (
                <PublicPerformanceCards
                  disableNavigation={disableNavigation}
                  linkToTickets
                  performances={upcoming}
                  resolveMediaUrl={resolveMediaUrl}
                  timezone={timezone}
                />
              ) : (
                <p>
                  No upcoming performances are currently published. Explore our past performances
                  below.
                </p>
              )}
            </section>
            {past.length > 0 ? (
              <section
                aria-labelledby="past-performances-title"
                className="public-performance-schedule public-past-performances"
              >
                <h2 id="past-performances-title">Past performances</h2>
                <p>A look back at concerts and community appearances.</p>
                <PublicPerformanceCards
                  disableNavigation={disableNavigation}
                  performances={past}
                  resolveMediaUrl={resolveMediaUrl}
                  timezone={timezone}
                />
              </section>
            ) : null}
          </>
        ) : (
          <div className="empty-state" aria-label="No published performances notice">
            <p>No performances are currently published on our schedule.</p>
            <p>Check back soon for upcoming concerts, appearances, and season announcements.</p>
            {enabledNavigation.includes("tickets") ? (
              <p>
                Browse available tickets or passes on our <a href="/tickets">Tickets page</a>.
              </p>
            ) : null}
            {contactEmail ? (
              <p>
                For booking inquiries or performance questions,{" "}
                <a href={`mailto:${contactEmail}`}>reach out to our team</a>.
              </p>
            ) : null}
            <div className="button-row">
              <a className="button button--secondary" href="/">
                Return to home page
              </a>
            </div>
          </div>
        )}
      </section>
      {resolvedBottomSections ? (
        <div className="public-performances-slot public-performances-slot--bottom">
          {resolvedBottomSections}
        </div>
      ) : null}
    </>
  );
}

function OrganizationPerformances({
  pathname,
  projection,
  signedIn,
}: {
  readonly pathname: string;
  readonly projection: PublishedOrganizationProjection;
  readonly signedIn?: boolean | undefined;
}) {
  const { contactEmail, enabledNavigation } = projection.payload.settings;
  const resolveMediaUrl = (fileId: string) => mediaUrl(projection, fileId);

  return (
    <OrganizationLayout pathname={pathname} projection={projection} signedIn={signedIn} tracking>
      <PublicPerformancesContent
        contactEmail={contactEmail}
        enabledNavigation={enabledNavigation}
        organizationName={projection.payload.organizationName}
        performances={projection.payload.performances}
        resolveMediaUrl={resolveMediaUrl}
        settings={projection.payload.settings}
        timezone={projection.payload.timezone}
      />
    </OrganizationLayout>
  );
}

function OrganizationContentPage({
  pathname,
  projection,
  signedIn,
}: {
  readonly pathname: string;
  readonly projection: PublishedOrganizationProjection;
  readonly signedIn?: boolean | undefined;
}) {
  const contentPage = normalizedPublicWebsitePages(projection.payload.settings).find(
    (page) => pathname === `/${page.slug}` && websitePageHasContent(page),
  );
  const files = useMemo(
    () => new Set(projection.payload.mediaFileIds),
    [projection.payload.mediaFileIds],
  );
  const resolveMediaUrl = (fileId: string) =>
    files.has(fileId) ? mediaUrl(projection, fileId) : null;
  const sections = contentPage ? normalizedPageSections(contentPage) : [];
  const hasLeadingHero = sections.some((section) => !section.hidden && section.type === "hero");

  return (
    <OrganizationLayout pathname={pathname} projection={projection} signedIn={signedIn} tracking>
      {contentPage ? (
        <>
          {!hasLeadingHero ? <h1 className="sr-only">{contentPage.title}</h1> : null}
          {sections.map((section) => (
            <PublicWebsiteSectionView
              key={section.id}
              organizationName={projection.payload.organizationName}
              performances={projection.payload.performances}
              resolveMediaUrl={resolveMediaUrl}
              section={section}
              settings={projection.payload.settings}
              timezone={projection.payload.timezone}
            />
          ))}
        </>
      ) : (
        <section className="public-section public-section--narrow">
          <h1>Page not found</h1>
          <p>
            This page is not available. <a href="/">Return home</a>.
          </p>
        </section>
      )}
    </OrganizationLayout>
  );
}

export function PublicOrganizationSite({
  fallback,
  pathname,
  signedIn,
  initialProjection,
  onProjectionChange,
}: {
  readonly fallback: ReactNode;
  readonly pathname: string;
  readonly signedIn?: boolean | undefined;
  readonly initialProjection?: PublishedOrganizationProjection | null | undefined;
  readonly onProjectionChange?:
    ((projection: PublishedOrganizationProjection | null) => void) | undefined;
}) {
  const [retryState, setRetryState] = useState<ProjectionState | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [standaloneState, setStandaloneState] = useState<ProjectionState | null>(null);

  useEffect(() => {
    if (initialProjection !== undefined || onProjectionChange) return;
    const controller = new AbortController();
    getPublishedOrganizationProjection(controller.signal)
      .then((projection) => {
        setStandaloneState({ projection, status: "ready" });
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setStandaloneState({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [initialProjection, onProjectionChange]);

  useEffect(() => {
    if (retryCount === 0) return;
    const controller = new AbortController();
    getPublishedOrganizationProjection(controller.signal, { bypassCache: true })
      .then((projection) => {
        setRetryState({ projection, status: "ready" });
        onProjectionChange?.(projection);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setRetryState({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [onProjectionChange, retryCount]);

  const state: ProjectionState = useMemo(() => {
    if (retryState) return retryState;
    if (initialProjection !== undefined) return { projection: initialProjection, status: "ready" };
    return standaloneState ?? { status: "loading" };
  }, [initialProjection, retryState, standaloneState]);

  useEffect(() => {
    if (state.status !== "ready" || !state.projection) return;
    const orgName = state.projection.payload.organizationName;
    if (!orgName) return;
    const pageLabel =
      normalizedPublicWebsitePages(state.projection.payload.settings)
        .filter((page) => websitePageHasContent(page))
        .find((page) => pathname === `/${page.slug}`)?.title ??
      (pathname === "/performances"
        ? publicPageNavigationLabel(state.projection.payload.settings, "performances")
        : pathname === "/"
          ? null
          : "Page not found");
    const previousTitle = document.title;
    document.title = pageLabel ? `${pageLabel} · ${orgName}` : orgName;
    return () => {
      document.title = previousTitle;
    };
  }, [pathname, state]);

  if (state.status === "loading") {
    return (
      <main className="auth-layout">
        <p className="notice notice--info" role="status">
          Loading Organization website…
        </p>
      </main>
    );
  }
  if (
    state.status === "ready" &&
    state.projection === null &&
    pathname === "/" &&
    fallback != null
  ) {
    return fallback;
  }
  if (state.status === "error" || state.projection === null) {
    return (
      <main className="auth-layout">
        <section className="auth-card">
          <h1>Website unavailable</h1>
          <p role="status">
            {state.status === "error"
              ? "The public website could not be loaded. Please try again."
              : "This public website is not available on this address yet."}
          </p>
          <button
            className="button button--primary"
            onClick={() => {
              setRetryState({ status: "loading" });
              setRetryCount((current) => current + 1);
            }}
            type="button"
          >
            Retry website
          </button>
          <a className="button button--secondary" href="/">
            Return home
          </a>
        </section>
      </main>
    );
  }
  if (pathname !== "/" && pathname !== "/performances") {
    return (
      <OrganizationContentPage
        pathname={pathname}
        projection={state.projection}
        signedIn={signedIn}
      />
    );
  }
  if (pathname === "/performances") {
    return (
      <OrganizationPerformances
        pathname={pathname}
        projection={state.projection}
        signedIn={signedIn}
      />
    );
  }
  return <OrganizationHome pathname={pathname} projection={state.projection} signedIn={signedIn} />;
}
