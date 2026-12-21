import type { WebsiteSection } from "@choir/contracts";
import { ticketSalesPath } from "@choir/domain";

import { PublicCopy } from "../PublicCopy";
import { PublicGraphicImage } from "../PublicGraphicImage";
import { displayPerformanceDate, type PublicPerformanceItem } from "../publicWebsiteHelpers";
import { getEventVenueDetails, type EventVenueInput } from "../venueDetails";
import type { SharedSectionContext } from "./shared";

function PerformanceVenue({ performance }: { readonly performance: EventVenueInput }) {
  const venue = getEventVenueDetails(performance);
  if (!venue.googleMapsUrl) return null;
  const label = venue.displayName || venue.venueAddress;
  return (
    <p className="public-performance-location">
      <a
        aria-label={`${label} on Google Maps (opens in a new tab)`}
        className="public-performance-map-link"
        href={venue.googleMapsUrl}
        rel="noopener noreferrer"
        target="_blank"
      >
        {label}
      </a>
    </p>
  );
}

export function PublicPerformanceCards({
  linkToTickets = false,
  performances,
  resolveMediaUrl,
  timezone,
  onNavigateInternal,
  disableNavigation = false,
}: {
  readonly linkToTickets?: boolean;
  readonly performances: readonly PublicPerformanceItem[];
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly timezone: string;
  readonly onNavigateInternal?: ((href: string) => void) | undefined;
  readonly disableNavigation?: boolean;
}) {
  return (
    <div className="public-performance-grid public-performance-grid--schedule">
      {performances.map((performance) => {
        const ticketHref = ticketSalesPath(performance);
        const imageSrc = performance.graphicFileId
          ? resolveMediaUrl(performance.graphicFileId)
          : null;
        return (
          <article
            className={`public-performance-card${linkToTickets && performance.isTicketingEnabled ? " public-performance-card--linked" : ""}`}
            id={`performance-${performance.id}`}
            key={performance.id}
          >
            {imageSrc ? (
              <PublicGraphicImage
                alt={performance.title}
                src={imageSrc}
                wrapperClassName="public-performance-card__artwork"
              />
            ) : null}
            <div className="public-performance-card__body">
              <p>{displayPerformanceDate(performance.startsAt, timezone)}</p>
              <h3>
                {linkToTickets && performance.isTicketingEnabled ? (
                  <a
                    className="performance-card__link"
                    href={ticketHref}
                    onClick={
                      disableNavigation || onNavigateInternal
                        ? (event) => {
                            event.preventDefault();
                            if (!disableNavigation) onNavigateInternal?.(ticketHref);
                          }
                        : undefined
                    }
                  >
                    {performance.title}
                  </a>
                ) : (
                  performance.title
                )}
              </h3>
              <PerformanceVenue performance={performance} />
              <PublicCopy text={performance.publicDetails} />
              {linkToTickets && performance.isTicketingEnabled ? (
                <p aria-hidden="true" className="public-performance-card__destination">
                  View tickets →
                </p>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function selectFeaturedPerformances(
  section: Extract<WebsiteSection, { type: "featured_performance" }>,
  upcoming: readonly PublicPerformanceItem[],
): readonly PublicPerformanceItem[] {
  if (section.mode === "all_upcoming") return upcoming;
  if (section.mode === "specific" && section.performanceId) {
    return upcoming.filter((item) => item.id === section.performanceId);
  }
  return upcoming.slice(0, 1);
}

export function FeaturedPerformanceSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "featured_performance" }>;
  readonly ctx: SharedSectionContext;
}) {
  const selectedList = selectFeaturedPerformances(section, ctx.upcoming);
  if (!ctx.editMode && selectedList.length === 0) return null;
  const specificMissing =
    section.mode === "specific" && section.performanceId !== null && selectedList.length === 0;
  const headingNode =
    ctx.editMode && ctx.edit ? (
      ctx.edit.renderInlineText({
        sectionId: section.id,
        field: "heading",
        value: section.heading,
        tag: "h2",
        placeholder: "Featured Performance",
        onChange: (next) => {
          ctx.edit?.onUpdateSection(section.id, (current) =>
            current.type === "featured_performance" ? { ...current, heading: next } : current,
          );
        },
      })
    ) : (
      <h2>{section.heading || "Featured Performance"}</h2>
    );
  return (
    <section className="public-section public-featured-performance">
      <div className="public-section-heading">
        {headingNode}
        <a
          href="/performances"
          onClick={
            ctx.editMode || ctx.onNavigateInternal
              ? (event) => {
                  event.preventDefault();
                  if (!ctx.editMode) ctx.onNavigateInternal?.("/performances");
                }
              : undefined
          }
        >
          View all performances <span aria-hidden="true">→</span>
        </a>
      </div>
      {selectedList.length > 0 ? (
        <PublicPerformanceCards
          disableNavigation={ctx.editMode}
          linkToTickets
          onNavigateInternal={ctx.onNavigateInternal}
          performances={selectedList}
          resolveMediaUrl={ctx.resolveMediaUrl}
          timezone={ctx.timezone}
        />
      ) : (
        <div className="public-editor-placeholder-box public-editor-placeholder-box--info">
          <p>
            {specificMissing
              ? "The chosen performance is no longer upcoming or published. Choose another performance or switch to automatic."
              : "No upcoming published performances yet. Publish a performance in Events and it will appear here automatically."}
          </p>
          <button
            className="button button--secondary button--sm"
            onClick={() => {
              ctx.edit?.onEditSection?.(section);
            }}
            type="button"
          >
            Choose a performance
          </button>
        </div>
      )}
    </section>
  );
}

function PastPerformancesBlock({
  section,
  visiblePast,
  ctx,
  linkHandler,
}: {
  readonly section: Extract<WebsiteSection, { type: "upcoming_performances" }>;
  readonly visiblePast: readonly PublicPerformanceItem[];
  readonly ctx: SharedSectionContext;
  readonly linkHandler: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}) {
  if (visiblePast.length > 0) {
    return (
      <>
        <div className="public-section-heading">
          <h2>
            {section.scope === "past"
              ? section.heading || "Past Performances"
              : "Past Performances"}
          </h2>
          <a href="/performances" onClick={linkHandler}>
            See all
          </a>
        </div>
        <PublicPerformanceCards
          disableNavigation={ctx.editMode}
          onNavigateInternal={ctx.onNavigateInternal}
          performances={visiblePast}
          resolveMediaUrl={ctx.resolveMediaUrl}
          timezone={ctx.timezone}
        />
      </>
    );
  }
  if (ctx.editMode && section.scope === "past") {
    return (
      <div className="public-editor-placeholder-box public-editor-placeholder-box--info">
        <p>Past published performances appear here automatically (hidden when empty).</p>
      </div>
    );
  }
  return null;
}

function UpcomingPerformancesBlock({
  section,
  visibleUpcoming,
  ctx,
  linkHandler,
}: {
  readonly section: Extract<WebsiteSection, { type: "upcoming_performances" }>;
  readonly visibleUpcoming: readonly PublicPerformanceItem[];
  readonly ctx: SharedSectionContext;
  readonly linkHandler: ((event: React.MouseEvent<HTMLAnchorElement>) => void) | undefined;
}) {
  return (
    <>
      <div className="public-section-heading">
        {ctx.editMode && ctx.edit ? (
          ctx.edit.renderInlineText({
            sectionId: section.id,
            field: "heading",
            value: section.heading,
            tag: "h2",
            placeholder: "Upcoming Performances",
            onChange: (next) => {
              ctx.edit?.onUpdateSection(section.id, (current) =>
                current.type === "upcoming_performances" ? { ...current, heading: next } : current,
              );
            },
          })
        ) : (
          <h2>{section.heading || "Upcoming Performances"}</h2>
        )}
        <a href="/performances" onClick={linkHandler}>
          View all performances <span aria-hidden="true">→</span>
        </a>
      </div>
      {visibleUpcoming.length > 0 ? (
        <PublicPerformanceCards
          disableNavigation={ctx.editMode}
          linkToTickets
          onNavigateInternal={ctx.onNavigateInternal}
          performances={visibleUpcoming}
          resolveMediaUrl={ctx.resolveMediaUrl}
          timezone={ctx.timezone}
        />
      ) : (
        <div className="public-editor-placeholder-box public-editor-placeholder-box--info">
          <p>
            Upcoming performances published in Events appear here automatically (hidden for visitors
            when empty).
          </p>
        </div>
      )}
    </>
  );
}

export function UpcomingPerformancesSectionView({
  section,
  ctx,
}: {
  readonly section: Extract<WebsiteSection, { type: "upcoming_performances" }>;
  readonly ctx: SharedSectionContext;
}) {
  const showUpcoming = section.scope !== "past";
  const showPast = section.scope !== "upcoming";
  const visibleUpcoming = showUpcoming ? ctx.upcoming.slice(0, section.maxItems) : [];
  const visiblePast = showPast ? ctx.past.slice(0, section.maxItems) : [];
  if (!ctx.editMode && visibleUpcoming.length === 0 && visiblePast.length === 0) return null;
  const linkHandler =
    ctx.editMode || ctx.onNavigateInternal
      ? (event: React.MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          if (!ctx.editMode) ctx.onNavigateInternal?.("/performances");
        }
      : undefined;
  const showUpcomingBlock =
    visibleUpcoming.length > 0 || (ctx.editMode && showUpcoming && visiblePast.length === 0);
  return (
    <section className="public-section">
      {showUpcomingBlock ? (
        <UpcomingPerformancesBlock
          ctx={ctx}
          linkHandler={linkHandler}
          section={section}
          visibleUpcoming={visibleUpcoming}
        />
      ) : null}
      <PastPerformancesBlock
        ctx={ctx}
        linkHandler={linkHandler}
        section={section}
        visiblePast={visiblePast}
      />
    </section>
  );
}
