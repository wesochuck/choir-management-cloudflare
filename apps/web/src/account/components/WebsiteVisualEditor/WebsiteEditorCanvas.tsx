import type { PublicWebsiteSettingsRequest, WebsiteSection } from "@choir/contracts";
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Menu, Monitor, Palette, Pencil, Plus, Smartphone } from "lucide-react";
import type { ReactNode } from "react";

import { publicPageHeading } from "../../../public/publicPageLabels";
import {
  PublicPerformancesContent,
  PublicSiteHeader,
} from "../../../public/PublicOrganizationSite";
import { PublicWebsiteFooter } from "../../../public/PublicWebsiteFooter";
import {
  publicSiteStyle,
  publicSiteSurfaceAttributes,
  usePublicPerformanceSchedule,
  type PublicPerformanceItem,
} from "../../../public/publicWebsiteHelpers";
import { safeExternalWebsiteInfo } from "../../../public/publicWebsiteNavigation";
import {
  PublicWebsiteSectionView,
  type SectionEditCallbacks,
} from "../../../public/PublicWebsiteSections";
import {
  BUILT_IN_PAGE_INFO,
  builtInPageIdFromHref,
  isBuiltInEditorPageId,
  type BuiltInEditorPageId,
} from "./draftState";
import { EditableSectionWrapper } from "./EditableSectionWrapper";
import type { WebsiteSettingsTab } from "./WebsiteSettingsDialog";

function EditableChromeRegion({
  kind,
  previewMode,
  busy,
  onOpenSettingsTab,
  children,
}: {
  readonly kind: "header" | "footer";
  readonly previewMode: boolean;
  readonly busy: boolean;
  readonly onOpenSettingsTab: (tab: WebsiteSettingsTab) => void;
  readonly children: ReactNode;
}) {
  if (previewMode) return <>{children}</>;
  if (kind === "header") {
    return (
      <div className="website-chrome-region website-chrome-region--header">
        {children}
        <div
          aria-label="Website header controls"
          className="website-chrome-region__bar"
          role="toolbar"
        >
          <span className="website-chrome-region__label">Header</span>
          <button
            className="website-chrome-region__btn"
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              onOpenSettingsTab("appearance");
            }}
            type="button"
          >
            <Palette aria-hidden="true" size={13} />
            <span>Edit logo &amp; theme</span>
          </button>
          <button
            className="website-chrome-region__btn"
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              onOpenSettingsTab("navigation");
            }}
            type="button"
          >
            <Menu aria-hidden="true" size={13} />
            <span>Edit menu</span>
          </button>
        </div>
      </div>
    );
  }
  return (
    <div
      className="website-chrome-region website-chrome-region--footer"
      onClick={(event) => {
        event.stopPropagation();
        onOpenSettingsTab("footer");
      }}
    >
      <div
        aria-label="Website footer controls"
        className="website-chrome-region__bar"
        role="toolbar"
      >
        <span className="website-chrome-region__label">Footer</span>
        <button
          className="website-chrome-region__btn"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            onOpenSettingsTab("footer");
          }}
          type="button"
        >
          <Pencil aria-hidden="true" size={13} />
          <span>Edit footer</span>
        </button>
      </div>
      {children}
    </div>
  );
}

function BuiltInPageBanner({
  builtInPageId,
  onlyWhenNoUpcoming,
  onOpenSettingsTab,
  onToggleOnlyWhenNoUpcoming,
}: {
  readonly builtInPageId: BuiltInEditorPageId | null;
  readonly onlyWhenNoUpcoming: boolean;
  readonly onOpenSettingsTab: (tab: WebsiteSettingsTab) => void;
  readonly onToggleOnlyWhenNoUpcoming: (checked: boolean) => void;
}) {
  if (!builtInPageId) return null;
  const info = BUILT_IN_PAGE_INFO[builtInPageId];
  return (
    <div className="website-studio__standalone-banner" role="status">
      <div className="website-studio__standalone-banner-copy">
        <span>{info.bannerText}</span>
        {builtInPageId === "performances" ? (
          <label
            className="checkbox-label"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.45rem",
              marginTop: "0.4rem",
            }}
          >
            <input
              checked={onlyWhenNoUpcoming}
              onChange={(event) => {
                onToggleOnlyWhenNoUpcoming(event.target.checked);
              }}
              type="checkbox"
            />
            <span>Only show custom sections when no upcoming performances are published</span>
          </label>
        ) : null}
      </div>
      <div className="website-studio__standalone-banner-actions">
        <a className="website-nav-text-btn" href={info.adminPath}>
          {info.adminLabel}
        </a>
        <button
          className="website-nav-text-btn"
          onClick={() => {
            onOpenSettingsTab("navigation");
          }}
          type="button"
        >
          Edit menu &amp; labels
        </button>
      </div>
    </div>
  );
}

function BuiltInPageReadOnlyContent({
  builtInPageId,
  draft,
  organizationName,
  performances,
  renderBottomSections,
  renderTopSections,
  resolveMediaUrl,
  timezone,
}: {
  readonly builtInPageId: BuiltInEditorPageId;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly organizationName: string;
  readonly performances: readonly PublicPerformanceItem[];
  readonly renderBottomSections?: ReactNode | undefined;
  readonly renderTopSections?: ReactNode | undefined;
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly timezone: string;
}) {
  if (builtInPageId === "performances") {
    return (
      <PublicPerformancesContent
        contactEmail={draft.contactEmail}
        disableNavigation
        enabledNavigation={draft.enabledNavigation}
        organizationName={organizationName}
        performances={performances}
        renderBottomSections={renderBottomSections}
        renderTopSections={renderTopSections}
        resolveMediaUrl={resolveMediaUrl}
        settings={draft}
        timezone={timezone}
      />
    );
  }
  const info = BUILT_IN_PAGE_INFO[builtInPageId];
  return (
    <section className="public-section public-section--narrow">
      <h1>{publicPageHeading(draft, builtInPageId, info.defaultHeading)}</h1>
      <div className="empty-state">
        <p>{info.previewSummary}</p>
        <p>
          Visitors see this page at <code>{info.pathname}</code>.
        </p>
        <div className="button-row">
          <a className="button button--primary" href={info.adminPath}>
            {info.adminLabel}
          </a>
        </div>
      </div>
    </section>
  );
}

function canvasHint(
  isPerformancesPage: boolean,
  builtInPageId: BuiltInEditorPageId | null,
): string {
  if (isPerformancesPage) return "Automatic schedule · optional custom sections";
  if (builtInPageId) return "Read-only preview · managed automatically";
  return "Click text, a photo, or a button to edit it.";
}

function slotBannerLabel(count: number, label: string): string | undefined {
  return count > 0 ? label : undefined;
}

export function WebsiteEditorCanvas({
  previewMode,
  selectedPageId,
  activePageTitle,
  activePathname,
  viewport,
  onViewportChange,
  draft,
  logoPreviewUrl,
  organizationName,
  performances,
  performancesTopSections,
  performancesBottomSections,
  timezone,
  currentSections,
  selectedSectionId,
  busy,
  editCallbacks,
  onSelectPage,
  onSelectSection,
  onOpenSectionGallery,
  onOpenPerformancesSectionGallery,
  onTogglePerformancesOnlyWhenNoUpcoming,
  onOpenSettingsTab,
  onDragEnd,
  onDragEndPerformances,
  onDeleteSection,
  onDuplicateSection,
  onInspectSection,
  onMoveSection,
  onMovePerformancesSection,
  onToggleSectionHidden,
}: {
  readonly previewMode: boolean;
  readonly selectedPageId: string;
  readonly activePageTitle: string;
  readonly activePathname: string;
  readonly viewport: "desktop" | "mobile";
  readonly onViewportChange: (viewport: "desktop" | "mobile") => void;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly logoPreviewUrl: string | null;
  readonly organizationName: string;
  readonly performances: readonly PublicPerformanceItem[];
  readonly performancesTopSections: readonly WebsiteSection[];
  readonly performancesBottomSections: readonly WebsiteSection[];
  readonly timezone: string;
  readonly currentSections: readonly WebsiteSection[];
  readonly selectedSectionId: string | null;
  readonly busy: boolean;
  readonly editCallbacks: SectionEditCallbacks;
  readonly onSelectPage: (pageId: string) => void;
  readonly onSelectSection: (sectionId: string | null) => void;
  readonly onOpenSectionGallery: (index: number) => void;
  readonly onOpenPerformancesSectionGallery: (slot: "top" | "bottom", index: number) => void;
  readonly onTogglePerformancesOnlyWhenNoUpcoming: (checked: boolean) => void;
  readonly onOpenSettingsTab: (tab: WebsiteSettingsTab) => void;
  readonly onDragEnd: (event: DragEndEvent) => void;
  readonly onDragEndPerformances: (slot: "top" | "bottom", event: DragEndEvent) => void;
  readonly onDeleteSection: (sectionId: string) => void;
  readonly onDuplicateSection: (section: WebsiteSection, index: number) => void;
  readonly onInspectSection: (sectionId: string) => void;
  readonly onMoveSection: (from: number, to: number) => void;
  readonly onMovePerformancesSection: (slot: "top" | "bottom", from: number, to: number) => void;
  readonly onToggleSectionHidden: (sectionId: string) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const resolveMediaUrl = (fileId: string) => `/api/organization/files/${fileId}`;
  const builtInPageId = isBuiltInEditorPageId(selectedPageId) ? selectedPageId : null;
  const isPerformancesPage = builtInPageId === "performances";
  const onlyWhenNoUpcoming = draft.performancesSectionsOnlyWhenNoUpcoming === true;
  const hasUpcomingPerformances = usePublicPerformanceSchedule(performances).upcoming.length > 0;
  const navigateToCanvasTarget = (href: string, pageId?: string) => {
    const target = pageId ?? builtInPageIdFromHref(href);
    if (!target) return;
    onSelectPage(target);
    onSelectSection(null);
  };

  function renderEditableSlot(
    slotSections: readonly WebsiteSection[],
    options: {
      readonly addLabel: string;
      readonly slotLabel?: string | undefined;
      readonly onOpenGallery: (index: number) => void;
      readonly onDrag: (event: DragEndEvent) => void;
      readonly onMove: (from: number, to: number) => void;
      readonly totalCount: number;
    },
  ) {
    return (
      <>
        {options.slotLabel && onlyWhenNoUpcoming && hasUpcomingPerformances ? (
          <div
            className="public-section public-section--narrow"
            style={{ paddingTop: "0.5rem", paddingBottom: "0.25rem" }}
          >
            <p className="notice notice--info" role="status">
              {options.slotLabel} are hidden on the live page while upcoming performances are
              published.
            </p>
          </div>
        ) : null}
        <div className="website-add-section-divider website-add-section-divider--top">
          <button
            className="website-add-section-btn"
            disabled={busy || options.totalCount >= 40}
            onClick={(event) => {
              event.stopPropagation();
              options.onOpenGallery(0);
            }}
            type="button"
          >
            <Plus aria-hidden="true" size={14} />
            <span>{options.addLabel}</span>
          </button>
        </div>
        {slotSections.length > 0 ? (
          <DndContext onDragEnd={options.onDrag} sensors={sensors}>
            {slotSections.map((section, index) => (
              <EditableSectionWrapper
                disabled={busy}
                index={index}
                key={section.id}
                onAddAfter={() => {
                  options.onOpenGallery(index + 1);
                }}
                onDelete={() => {
                  onDeleteSection(section.id);
                }}
                onDuplicate={() => {
                  onDuplicateSection(section, index);
                }}
                onEdit={() => {
                  onInspectSection(section.id);
                }}
                onMoveDown={() => {
                  options.onMove(index, index + 1);
                }}
                onMoveUp={() => {
                  options.onMove(index, index - 1);
                }}
                onSelect={() => {
                  onSelectSection(section.id);
                }}
                onToggleHidden={() => {
                  onToggleSectionHidden(section.id);
                }}
                section={section}
                selected={selectedSectionId === section.id}
                total={slotSections.length}
              >
                <PublicWebsiteSectionView
                  edit={editCallbacks}
                  editMode
                  organizationName={organizationName}
                  performances={performances}
                  resolveMediaUrl={resolveMediaUrl}
                  section={section}
                  settings={draft}
                  timezone={timezone}
                />
              </EditableSectionWrapper>
            ))}
          </DndContext>
        ) : null}
      </>
    );
  }

  function renderPerformancesSlot(
    slot: "top" | "bottom",
    slotSections: readonly WebsiteSection[],
    addLabel: string,
    label: string,
  ): ReactNode | undefined {
    if (!isPerformancesPage || previewMode) return undefined;
    return renderEditableSlot(slotSections, {
      addLabel,
      slotLabel: slotBannerLabel(slotSections.length, label),
      onOpenGallery: (index) => {
        onOpenPerformancesSectionGallery(slot, index);
      },
      onDrag: (event) => {
        onDragEndPerformances(slot, event);
      },
      onMove: (from, to) => {
        onMovePerformancesSection(slot, from, to);
      },
      totalCount: slotSections.length,
    });
  }

  return (
    <section
      aria-label={previewMode ? "Website draft preview" : "Website editing canvas"}
      className="website-studio__canvas-area"
      onClick={() => {
        onSelectSection(null);
      }}
    >
      {!previewMode ? (
        <div className="website-studio__canvas-bar">
          <div className="website-studio__canvas-meta">
            <h2>{activePageTitle}</h2>
            <span className="website-studio__canvas-hint">
              {canvasHint(isPerformancesPage, builtInPageId)}
            </span>
          </div>
          <div
            aria-label="Canvas screen size"
            className="website-studio__viewport-group"
            role="group"
          >
            <button
              aria-label="Desktop view"
              aria-pressed={viewport === "desktop"}
              className={`website-studio__icon-btn${viewport === "desktop" ? " is-active" : ""}`}
              onClick={() => {
                onViewportChange("desktop");
              }}
              title="Desktop view"
              type="button"
            >
              <Monitor aria-hidden="true" size={17} />
            </button>
            <button
              aria-label="Mobile view"
              aria-pressed={viewport === "mobile"}
              className={`website-studio__icon-btn${viewport === "mobile" ? " is-active" : ""}`}
              onClick={() => {
                onViewportChange("mobile");
              }}
              title="Mobile view"
              type="button"
            >
              <Smartphone aria-hidden="true" size={17} />
            </button>
          </div>
        </div>
      ) : null}

      {!draft.showBrandingHeaderFooter ? (
        <div className="website-studio__standalone-banner" role="status">
          <span>
            {(() => {
              const external = safeExternalWebsiteInfo(draft.externalWebsiteUrl);
              return external
                ? `Your main website is hosted elsewhere. Standalone pages keep your logo and name in the header, with a link back to ${external.hostname} instead of navigation links.`
                : "Your main website is hosted elsewhere. Standalone pages keep your logo and name in the header, without navigation links.";
            })()}
          </span>
          <div className="website-studio__standalone-banner-actions">
            <button
              className="website-nav-text-btn"
              onClick={() => {
                onOpenSettingsTab("navigation");
              }}
              type="button"
            >
              Copy page links
            </button>
            <button
              className="website-nav-text-btn"
              onClick={() => {
                onOpenSettingsTab("navigation");
              }}
              type="button"
            >
              Switch mode
            </button>
          </div>
        </div>
      ) : null}

      <BuiltInPageBanner
        builtInPageId={builtInPageId}
        onOpenSettingsTab={onOpenSettingsTab}
        onToggleOnlyWhenNoUpcoming={onTogglePerformancesOnlyWhenNoUpcoming}
        onlyWhenNoUpcoming={onlyWhenNoUpcoming}
      />

      <div className={`website-studio__canvas-frame website-studio__canvas-frame--${viewport}`}>
        <div
          className="public-site website-studio__site-root"
          style={publicSiteStyle(draft)}
          {...publicSiteSurfaceAttributes(draft)}
        >
          <EditableChromeRegion
            busy={busy}
            kind="header"
            onOpenSettingsTab={onOpenSettingsTab}
            previewMode={previewMode}
          >
            <PublicSiteHeader
              hasPerformances={performances.length > 0}
              logoUrl={logoPreviewUrl}
              onEditBrand={
                previewMode
                  ? undefined
                  : () => {
                      onOpenSettingsTab("appearance");
                    }
              }
              onSelectInternal={navigateToCanvasTarget}
              organizationName={organizationName}
              pathname={activePathname}
              settings={draft}
              showAccountLink={previewMode}
              standaloneMode={!draft.showBrandingHeaderFooter}
            />
          </EditableChromeRegion>

          <div className="website-studio__site-main">
            {builtInPageId ? (
              <BuiltInPageReadOnlyContent
                builtInPageId={builtInPageId}
                draft={draft}
                organizationName={organizationName}
                performances={performances}
                renderBottomSections={renderPerformancesSlot(
                  "bottom",
                  performancesBottomSections,
                  "Add section below schedule",
                  "Sections below the schedule",
                )}
                renderTopSections={renderPerformancesSlot(
                  "top",
                  performancesTopSections,
                  "Add section above schedule",
                  "Sections above the schedule",
                )}
                resolveMediaUrl={resolveMediaUrl}
                timezone={timezone}
              />
            ) : (
              <>
                {!previewMode ? (
                  <div className="website-add-section-divider website-add-section-divider--top">
                    <button
                      className="website-add-section-btn"
                      disabled={busy || currentSections.length >= 40}
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenSectionGallery(0);
                      }}
                      type="button"
                    >
                      <Plus aria-hidden="true" size={14} />
                      <span>Add section</span>
                    </button>
                  </div>
                ) : null}

                {currentSections.length === 0 ? (
                  <section className="public-section public-section--narrow">
                    <div className="empty-state">
                      <p>This page has no sections yet.</p>
                      {!previewMode ? (
                        <div className="button-row">
                          <button
                            className="button button--primary"
                            onClick={() => {
                              onOpenSectionGallery(0);
                            }}
                            type="button"
                          >
                            <Plus aria-hidden="true" size={16} />
                            <span>Add your first section</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </section>
                ) : previewMode ? (
                  currentSections.map((section) => (
                    <PublicWebsiteSectionView
                      key={section.id}
                      onNavigateInternal={navigateToCanvasTarget}
                      organizationName={organizationName}
                      performances={performances}
                      resolveMediaUrl={resolveMediaUrl}
                      section={section}
                      settings={draft}
                      timezone={timezone}
                    />
                  ))
                ) : (
                  <DndContext onDragEnd={onDragEnd} sensors={sensors}>
                    {currentSections.map((section, index) => (
                      <EditableSectionWrapper
                        disabled={busy}
                        index={index}
                        key={section.id}
                        onAddAfter={() => {
                          onOpenSectionGallery(index + 1);
                        }}
                        onDelete={() => {
                          onDeleteSection(section.id);
                        }}
                        onDuplicate={() => {
                          onDuplicateSection(section, index);
                        }}
                        onEdit={() => {
                          onInspectSection(section.id);
                        }}
                        onMoveDown={() => {
                          onMoveSection(index, index + 1);
                        }}
                        onMoveUp={() => {
                          onMoveSection(index, index - 1);
                        }}
                        onSelect={() => {
                          onSelectSection(section.id);
                        }}
                        onToggleHidden={() => {
                          onToggleSectionHidden(section.id);
                        }}
                        section={section}
                        selected={selectedSectionId === section.id}
                        total={currentSections.length}
                      >
                        <PublicWebsiteSectionView
                          edit={editCallbacks}
                          editMode
                          organizationName={organizationName}
                          performances={performances}
                          resolveMediaUrl={resolveMediaUrl}
                          section={section}
                          settings={draft}
                          timezone={timezone}
                        />
                      </EditableSectionWrapper>
                    ))}
                  </DndContext>
                )}
              </>
            )}
          </div>

          <EditableChromeRegion
            busy={busy}
            kind="footer"
            onOpenSettingsTab={onOpenSettingsTab}
            previewMode={previewMode}
          >
            <PublicWebsiteFooter
              organizationName={organizationName}
              settings={draft}
              year={String(new Date().getUTCFullYear())}
            />
          </EditableChromeRegion>
        </div>
      </div>
    </section>
  );
}
