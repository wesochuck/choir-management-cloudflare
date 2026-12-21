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
  onOpenSettingsTab,
}: {
  readonly builtInPageId: BuiltInEditorPageId | null;
  readonly onOpenSettingsTab: (tab: WebsiteSettingsTab) => void;
}) {
  if (!builtInPageId) return null;
  const info = BUILT_IN_PAGE_INFO[builtInPageId];
  return (
    <div className="website-studio__standalone-banner" role="status">
      <span>{info.bannerText}</span>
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
  performances,
  resolveMediaUrl,
  timezone,
}: {
  readonly builtInPageId: BuiltInEditorPageId;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly performances: readonly PublicPerformanceItem[];
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly timezone: string;
}) {
  if (builtInPageId === "performances") {
    return (
      <PublicPerformancesContent
        contactEmail={draft.contactEmail}
        disableNavigation
        enabledNavigation={draft.enabledNavigation}
        performances={performances}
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
  timezone,
  currentSections,
  selectedSectionId,
  busy,
  editCallbacks,
  onSelectPage,
  onSelectSection,
  onOpenSectionGallery,
  onOpenSettingsTab,
  onDragEnd,
  onDeleteSection,
  onDuplicateSection,
  onInspectSection,
  onMoveSection,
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
  readonly timezone: string;
  readonly currentSections: readonly WebsiteSection[];
  readonly selectedSectionId: string | null;
  readonly busy: boolean;
  readonly editCallbacks: SectionEditCallbacks;
  readonly onSelectPage: (pageId: string) => void;
  readonly onSelectSection: (sectionId: string | null) => void;
  readonly onOpenSectionGallery: (index: number) => void;
  readonly onOpenSettingsTab: (tab: WebsiteSettingsTab) => void;
  readonly onDragEnd: (event: DragEndEvent) => void;
  readonly onDeleteSection: (sectionId: string) => void;
  readonly onDuplicateSection: (section: WebsiteSection, index: number) => void;
  readonly onInspectSection: (sectionId: string) => void;
  readonly onMoveSection: (from: number, to: number) => void;
  readonly onToggleSectionHidden: (sectionId: string) => void;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const resolveMediaUrl = (fileId: string) => `/api/organization/files/${fileId}`;
  const builtInPageId = isBuiltInEditorPageId(selectedPageId) ? selectedPageId : null;
  const navigateToCanvasTarget = (href: string, pageId?: string) => {
    const target = pageId ?? builtInPageIdFromHref(href);
    if (!target) return;
    onSelectPage(target);
    onSelectSection(null);
  };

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
              {builtInPageId
                ? "Read-only preview · managed automatically"
                : "Click text, a photo, or a button to edit it."}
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

      <BuiltInPageBanner builtInPageId={builtInPageId} onOpenSettingsTab={onOpenSettingsTab} />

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
                performances={performances}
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
