import "../styles/components/website-editor.css";
import { websiteContentImageIds } from "@choir/domain";
import {
  normalizedHomeSections,
  normalizedPageSections,
  normalizedPublicWebsitePages,
  publicWebsiteSettingsRequestSchema,
  type PublicWebsiteDocument,
  type PublicWebsitePage,
  type PublicWebsiteSettings,
  type PublicWebsiteSettingsRequest,
  type WebsiteButton,
  type WebsiteImageCrop,
  type WebsiteSection,
} from "@choir/contracts";
import { useConfirmation } from "@choir/ui";
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  Menu,
  Monitor,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  type ChangeEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";

import { AuthApiError } from "../api/client";
import { deletePrivateOrganizationFile, uploadPrivateOrganizationFile } from "../api/files";
import {
  getOrganizationPublicWebsitePerformances,
  getOrganizationPublicWebsiteSettings,
  getPublishedOrganizationProjection,
  publishOrganizationPublicWebsite,
  updateOrganizationPublicWebsiteSettings,
} from "../api/public";
import { listOrganizationPublicDocuments } from "../api/publicDocuments";
import { useSaveRegistration } from "../persistence";
import { publicPageHeading, publicPageNavigationLabel } from "../public/publicPageLabels";
import { PublicPerformancesContent, PublicSiteHeader } from "../public/PublicOrganizationSite";
import { safeExternalWebsiteInfo } from "../public/publicWebsiteNavigation";
import { PublicWebsiteFooter } from "../public/PublicWebsiteFooter";
import {
  publicSiteStyle,
  publicSiteSurfaceAttributes,
  type PublicPerformanceItem,
} from "../public/publicWebsiteHelpers";
import {
  PublicWebsiteSectionView,
  type SectionEditCallbacks,
} from "../public/PublicWebsiteSections";
import { ButtonEditorDialog } from "./components/WebsiteVisualEditor/ButtonEditorDialog";
import { EditablePhotoFrame } from "./components/WebsiteVisualEditor/EditablePhotoFrame";
import { EditableSectionWrapper } from "./components/WebsiteVisualEditor/EditableSectionWrapper";
import {
  InlinePlainText,
  InlineRichTextEditor,
} from "./components/WebsiteVisualEditor/InlineRichTextEditor";
import {
  AddPageDialog,
  AltTextDialog,
  PublishConfirmDialog,
  RelabelBuiltInPageDialog,
  RenamePageDialog,
} from "./components/WebsiteVisualEditor/PageModals";
import { PhotoCropDialog } from "./components/WebsiteVisualEditor/PhotoCropDialog";
import {
  createDefaultSection,
  type SectionCatalogId,
} from "./components/WebsiteVisualEditor/sectionCatalog";
import { SectionGalleryDialog } from "./components/WebsiteVisualEditor/SectionGalleryDialog";
import { SectionInspectorDialog } from "./components/WebsiteVisualEditor/SectionInspectorDialog";
import {
  WebsiteEditorSidebar,
  WebsiteEditorTopbar,
  type AutosaveState,
  type PublicationVerificationStatus,
} from "./components/WebsiteVisualEditor/WebsiteEditorChrome";
import {
  WebsiteSettingsDialog,
  type WebsiteSettingsTab,
} from "./components/WebsiteVisualEditor/WebsiteSettingsDialog";

type LoadState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly settings: PublicWebsiteSettings; readonly status: "ready" };

const MAX_UNDO_STEPS = 60;
const AUTOSAVE_DELAY_MS = 1400;

interface DraftHistoryState {
  readonly draft: PublicWebsiteSettingsRequest | null;
  readonly undoStack: readonly PublicWebsiteSettingsRequest[];
  readonly redoStack: readonly PublicWebsiteSettingsRequest[];
  readonly lastPushAt: number;
  readonly revision: number;
}

type DraftHistoryAction =
  | { readonly type: "init"; readonly draft: PublicWebsiteSettingsRequest }
  | {
      readonly type: "reset";
      readonly draft: PublicWebsiteSettingsRequest;
      readonly bumpRevision?: boolean;
    }
  | {
      readonly type: "patchAfterSave";
      readonly updater: (current: PublicWebsiteSettingsRequest) => PublicWebsiteSettingsRequest;
    }
  | {
      readonly type: "update";
      readonly updater: (current: PublicWebsiteSettingsRequest) => PublicWebsiteSettingsRequest;
      readonly coalesce: boolean;
      readonly now: number;
    }
  | { readonly type: "undo" }
  | { readonly type: "redo" };

const initialDraftHistory: DraftHistoryState = {
  draft: null,
  undoStack: [],
  redoStack: [],
  lastPushAt: 0,
  revision: 0,
};

function applyHistoryUpdate(
  state: DraftHistoryState,
  action: Extract<DraftHistoryAction, { type: "update" }>,
): DraftHistoryState {
  if (!state.draft) return state;
  const next = action.updater(state.draft);
  if (next === state.draft) return state;
  const shouldCoalesce = action.coalesce && action.now - state.lastPushAt < 650;
  return {
    draft: next,
    undoStack: shouldCoalesce
      ? state.undoStack
      : [...state.undoStack.slice(-(MAX_UNDO_STEPS - 1)), state.draft],
    redoStack: [],
    lastPushAt: action.now,
    revision: state.revision + 1,
  };
}

function stepHistory(state: DraftHistoryState, direction: "undo" | "redo"): DraftHistoryState {
  const source = direction === "undo" ? state.undoStack : state.redoStack;
  const target = direction === "undo" ? state.redoStack : state.undoStack;
  const candidate = source.at(-1);
  if (!candidate || !state.draft) return state;
  const nextSource = source.slice(0, -1);
  const nextTarget = [...target.slice(-(MAX_UNDO_STEPS - 1)), state.draft];
  return {
    draft: { ...candidate, expectedDraftRevision: state.draft.expectedDraftRevision },
    undoStack: direction === "undo" ? nextSource : nextTarget,
    redoStack: direction === "undo" ? nextTarget : nextSource,
    lastPushAt: state.lastPushAt,
    revision: state.revision + 1,
  };
}

function draftHistoryReducer(
  state: DraftHistoryState,
  action: DraftHistoryAction,
): DraftHistoryState {
  switch (action.type) {
    case "init":
      return state.draft ? state : { ...state, draft: action.draft };
    case "reset":
      return {
        draft: action.draft,
        undoStack: [],
        redoStack: [],
        lastPushAt: 0,
        revision: action.bumpRevision ? state.revision + 1 : state.revision,
      };
    case "patchAfterSave":
      return state.draft ? { ...state, draft: action.updater(state.draft) } : state;
    case "update":
      return applyHistoryUpdate(state, action);
    case "undo":
    case "redo":
      return stepHistory(state, action.type);
  }
}

function requestFrom(
  settings: PublicWebsiteSettingsRequest & { readonly draftRevision?: number | undefined },
): PublicWebsiteSettingsRequest {
  return {
    pages: normalizedPublicWebsitePages(settings),
    ...(settings.homeSections !== undefined ? { homeSections: settings.homeSections } : {}),
    ...(settings.theme !== undefined ? { theme: settings.theme } : {}),
    ...(settings.externalNavigationLinks !== undefined
      ? { externalNavigationLinks: settings.externalNavigationLinks }
      : {}),
    ...(settings.socialLinks !== undefined ? { socialLinks: settings.socialLinks } : {}),
    expectedDraftRevision: settings.draftRevision ?? 0,
    pageLabels: settings.pageLabels ?? {},
    googleAdsConversionLabel: settings.googleAdsConversionLabel ?? "",
    googleAdsTagId: settings.googleAdsTagId ?? "",
    footerText: settings.footerText ?? "",
    footerEmbeds: settings.footerEmbeds ?? [],
    aboutUsText: settings.aboutUsText,
    bodyFont: settings.bodyFont,
    contactEmail: settings.contactEmail,
    enabledNavigation: settings.enabledNavigation,
    headerFont: settings.headerFont,
    heroFileId: settings.heroFileId,
    heroPosition: settings.heroPosition ?? { x: 50, y: 50 },
    heroHeadline: settings.heroHeadline,
    heroSubtitle: settings.heroSubtitle,
    historyText: settings.historyText,
    logoFileId: settings.logoFileId,
    showBrandingHeaderFooter: settings.showBrandingHeaderFooter,
  };
}

function normalizedSignature(req: PublicWebsiteSettingsRequest): string {
  return JSON.stringify(
    Object.fromEntries(Object.entries(req).filter(([key]) => key !== "expectedDraftRevision")),
  );
}

function isWebsiteDraftDirty(
  loadState: LoadState,
  draft: PublicWebsiteSettingsRequest | null,
  logoFile: File | null,
): boolean {
  if (loadState.status !== "ready" || !draft) return false;
  if (logoFile !== null) return true;
  return normalizedSignature(draft) !== normalizedSignature(requestFrom(loadState.settings));
}

function validateImage(file: File | null): string | null {
  if (!file) return null;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "Choose a JPEG, PNG, or WebP photo.";
  }
  return file.size <= 5 * 1024 * 1024 ? null : "Photos must be 5 MB or smaller.";
}

function formatValidationIssue(
  issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[],
): string {
  const first = issues[0];
  if (!first) return "Check your website settings.";
  const path = first.path.map(String).join(" → ");
  return path ? `${path}: ${first.message}` : first.message;
}

function errorMessage(error: unknown): string {
  return error instanceof AuthApiError
    ? error.message
    : "Your changes could not be saved. Please try again.";
}

function syncHomeShadowFields(
  draft: PublicWebsiteSettingsRequest,
  nextHomeSections: readonly WebsiteSection[],
): PublicWebsiteSettingsRequest {
  const hero = nextHomeSections.find(
    (section): section is Extract<WebsiteSection, { type: "hero" }> => section.type === "hero",
  );
  const firstRichText = nextHomeSections.find(
    (section): section is Extract<WebsiteSection, { type: "rich_text" }> =>
      section.type === "rich_text",
  );
  return {
    ...draft,
    homeSections: [...nextHomeSections],
    ...(hero
      ? {
          heroHeadline: hero.headline,
          heroSubtitle: hero.subtitle,
          heroFileId: hero.imageFileId,
          heroPosition: hero.imageCrop,
        }
      : {}),
    ...(firstRichText ? { aboutUsText: firstRichText.body } : {}),
  };
}

function syncPageShadowFields(
  page: PublicWebsitePage,
  nextSections: readonly WebsiteSection[],
): PublicWebsitePage {
  const combinedBody = nextSections
    .filter(
      (section): section is Extract<WebsiteSection, { type: "rich_text" }> =>
        section.type === "rich_text" && !section.hidden,
    )
    .map((section) =>
      section.heading.trim() ? `## ${section.heading.trim()}\n\n${section.body}` : section.body,
    )
    .filter((text) => text.trim().length > 0)
    .join("\n\n")
    .slice(0, 100_000);
  return {
    ...page,
    sections: [...nextSections],
    body: combinedBody,
  };
}

function uniqueCopySlug(baseSlug: string, existingSlugs: ReadonlySet<string>): string {
  const base = `${baseSlug}-copy`.slice(0, 110);
  if (!existingSlugs.has(base)) return base;
  for (let counter = 2; counter <= 99; counter += 1) {
    const candidate = `${baseSlug}-copy-${String(counter)}`.slice(0, 120);
    if (!existingSlugs.has(candidate)) return candidate;
  }
  return `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`.slice(0, 120);
}

function cloneSectionWithFreshIds(section: WebsiteSection): WebsiteSection {
  const copy = structuredClone(section);
  return { ...copy, id: crypto.randomUUID() };
}

function hasUnpublishedChanges(options: {
  readonly verificationStatus: PublicationVerificationStatus;
  readonly verifiedVersion: number | null;
  readonly autosaveState: AutosaveState;
  readonly dirty: boolean;
  readonly settings: PublicWebsiteSettings;
  readonly revertedVersion: number | null;
}): boolean {
  const { verificationStatus, verifiedVersion, autosaveState, dirty, settings, revertedVersion } =
    options;
  if (settings.publicationVersion <= 0) return false;
  if (dirty) return true;
  if (verificationStatus === "confirmed" && verifiedVersion === settings.publicationVersion) {
    return false;
  }
  if (revertedVersion !== null && revertedVersion === settings.draftRevision) {
    return false;
  }
  if (autosaveState === "saved") return true;
  return (
    settings.publishedAt !== null &&
    Date.parse(settings.updatedAt) > Date.parse(settings.publishedAt)
  );
}

function computeStatusText(options: {
  readonly verificationStatus: PublicationVerificationStatus;
  readonly verifiedVersion: number | null;
  readonly autosaveState: AutosaveState;
  readonly dirty: boolean;
  readonly settings: PublicWebsiteSettings;
  readonly revertedVersion: number | null;
}): string {
  const { verificationStatus, verifiedVersion, autosaveState, dirty, settings, revertedVersion } =
    options;
  if (verificationStatus === "publishing") return "Publishing…";
  if (verificationStatus === "verifying") return "Checking your website…";
  if (autosaveState === "saving") return "Saving…";
  if (autosaveState === "error" || autosaveState === "conflict") return "Unable to save";
  if (dirty) return "Unsaved changes";
  if (
    (verificationStatus === "confirmed" && verifiedVersion === settings.publicationVersion) ||
    (revertedVersion !== null && revertedVersion === settings.draftRevision)
  ) {
    return "Published";
  }
  if (autosaveState === "saved") return "Draft saved";
  if (settings.publicationVersion === 0) {
    return "Not published yet";
  }
  if (hasUnpublishedChanges(options)) {
    return "Unpublished changes";
  }
  return "Published";
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}

function useEditorKeyboardShortcuts(options: {
  readonly previewMode: boolean;
  readonly mobilePagesOpen: boolean;
  readonly onCloseMobilePages: () => void;
  readonly onExitPreview: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
}) {
  const { previewMode, mobilePagesOpen, onCloseMobilePages, onExitPreview, onUndo, onRedo } =
    options;
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (mobilePagesOpen) {
          event.preventDefault();
          onCloseMobilePages();
          return;
        }
        if (previewMode) {
          event.preventDefault();
          onExitPreview();
          return;
        }
      }
      if (previewMode || isEditableElement(event.target)) return;
      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        onUndo();
      } else if ((key === "z" && event.shiftKey) || (key === "y" && !event.metaKey)) {
        event.preventDefault();
        onRedo();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobilePagesOpen, onCloseMobilePages, onExitPreview, onRedo, onUndo, previewMode]);
}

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

type BuiltInEditorPageId = "performances" | "tickets" | "donations" | "auditions";

const BUILT_IN_PAGE_INFO: Record<
  BuiltInEditorPageId,
  {
    readonly pathname: string;
    readonly adminPath: string;
    readonly adminLabel: string;
    readonly bannerText: string;
    readonly previewSummary: string;
    readonly defaultHeading: string;
    readonly defaultLabel: string;
  }
> = {
  performances: {
    pathname: "/performances",
    adminPath: "/admin/events",
    adminLabel: "Manage Events",
    bannerText:
      "Built-in page — populated automatically from Events. Save a Performance with Publish on public website checked (or ticket sales enabled) to update this schedule.",
    previewSummary: "",
    defaultHeading: "Performances",
    defaultLabel: "Performances",
  },
  tickets: {
    pathname: "/tickets",
    adminPath: "/admin/tickets",
    adminLabel: "Manage Tickets",
    bannerText:
      "Built-in page — visitors browse ticketed performances, passes, and complete checkout here.",
    previewSummary:
      "This page is generated automatically from your ticketed Performances and active ticket bundles in Ticketing.",
    defaultHeading: "Tickets",
    defaultLabel: "Tickets",
  },
  donations: {
    pathname: "/donate",
    adminPath: "/admin/donations",
    adminLabel: "Manage Donations",
    bannerText:
      "Built-in page — visitors choose an amount and submit donations using your donation settings.",
    previewSummary: "This page is generated automatically from your settings in Donations.",
    defaultHeading: "Donate",
    defaultLabel: "Donate",
  },
  auditions: {
    pathname: "/auditions",
    adminPath: "/admin/auditions",
    adminLabel: "Manage Auditions",
    bannerText: "Built-in page — prospective members submit audition inquiries here.",
    previewSummary:
      "This page is generated automatically from your form and schedule settings in Auditions.",
    defaultHeading: "Audition Inquiry",
    defaultLabel: "Auditions",
  },
};

function isBuiltInEditorPageId(id: string): id is BuiltInEditorPageId {
  return Object.hasOwn(BUILT_IN_PAGE_INFO, id);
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

function builtInPageIdFromHref(href: string): BuiltInEditorPageId | null {
  switch (href) {
    case "/performances":
      return "performances";
    case "/tickets":
      return "tickets";
    case "/donate":
      return "donations";
    case "/auditions":
      return "auditions";
    default:
      return null;
  }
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

function WebsiteEditorCanvas({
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

interface EditorModalsProps {
  readonly busy: boolean;
  readonly canManageTracking: boolean;
  readonly settings: PublicWebsiteSettings;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly pages: readonly PublicWebsitePage[];
  readonly performances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly logoPreviewUrl: string | null;
  readonly verificationStatus: PublicationVerificationStatus;
  readonly addPageOpen: boolean;
  readonly renamingPage: PublicWebsitePage | null;
  readonly relabelingBuiltInPage: BuiltInEditorPageId | null;
  readonly sectionGalleryInsertAt: number | null;
  readonly inspectingSection: WebsiteSection | null;
  readonly sections: readonly WebsiteSection[];
  readonly cropDialog: {
    sectionId: string;
    itemId?: string;
    imageUrl: string;
    crop: WebsiteImageCrop;
  } | null;
  readonly altDialog: { sectionId: string; alt: string } | null;
  readonly buttonDialog: { sectionId: string; button: WebsiteButton | null } | null;
  readonly settingsDialog: { open: boolean; tab: WebsiteSettingsTab };
  readonly publishDialogOpen: boolean;
  readonly onCloseAddPage: () => void;
  readonly onCreatePage: (title: string, slug: string, showInNavigation: boolean) => void;
  readonly onCloseRenamePage: () => void;
  readonly onRenamePage: (pageId: string, title: string, navLabel?: string) => void;
  readonly onCloseRelabelBuiltInPage: () => void;
  readonly onRelabelBuiltInPage: (
    pageId: BuiltInEditorPageId,
    heading?: string,
    navLabel?: string,
  ) => void;
  readonly onCloseSectionGallery: () => void;
  readonly onInsertSection: (kind: SectionCatalogId) => void;
  readonly onCloseInspector: () => void;
  readonly onUpdateSection: (
    sectionId: string,
    updater: (section: WebsiteSection) => WebsiteSection,
  ) => void;
  readonly onOpenDocumentsSettings: () => void;
  readonly onOpenCrop: (payload: {
    sectionId: string;
    itemId?: string;
    imageUrl: string;
    crop: WebsiteImageCrop;
  }) => void;
  readonly onUploadSectionImage: (file: File) => Promise<string | null>;
  readonly onCloseCrop: () => void;
  readonly onCloseAlt: () => void;
  readonly onCloseButton: () => void;
  readonly onSaveButton: (sectionId: string, button: WebsiteButton) => void;
  readonly onRemoveButton: (sectionId: string, buttonId: string) => void;
  readonly onChangeField: <K extends keyof PublicWebsiteSettingsRequest>(
    key: K,
    value: PublicWebsiteSettingsRequest[K],
  ) => void;
  readonly onCloseSettings: () => void;
  readonly onLogoFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly onRemoveLogo: () => void;
  readonly onRetryVerification: () => void;
  readonly onClosePublish: () => void;
  readonly onPreviewFirst: () => void;
  readonly onConfirmPublish: () => void;
}

function findSectionById(
  sections: readonly WebsiteSection[],
  id: string | null | undefined,
): WebsiteSection | null {
  if (!id) return null;
  return sections.find((item) => item.id === id) ?? null;
}

function resolveCropStageShape(section: WebsiteSection | null): {
  desktopAspectRatio: string;
  mobileAspectRatio: string;
  stageMaxWidth?: string;
  naturalAspect?: boolean;
} {
  if (!section) return { desktopAspectRatio: "1152 / 416", mobileAspectRatio: "16 / 10" };
  if (section.type === "photo_gallery" || section.type === "image_text") {
    return { desktopAspectRatio: "4 / 3", mobileAspectRatio: "4 / 3", stageMaxWidth: "24rem" };
  }
  if (section.type === "image") {
    if (section.aspect === "square") {
      return { desktopAspectRatio: "1 / 1", mobileAspectRatio: "1 / 1", stageMaxWidth: "20rem" };
    }
    if (section.aspect === "standard") {
      return { desktopAspectRatio: "4 / 3", mobileAspectRatio: "4 / 3", stageMaxWidth: "24rem" };
    }
    return { desktopAspectRatio: "16 / 7", mobileAspectRatio: "16 / 7" };
  }
  if (section.type === "hero") {
    if (section.layout === "photo_beside_text") {
      return { desktopAspectRatio: "16 / 9", mobileAspectRatio: "16 / 9" };
    }
    if (
      section.layout === "photo_above_text" ||
      section.layout === "photo_below_text" ||
      section.layout === "photo_only"
    ) {
      return {
        desktopAspectRatio: "16 / 9",
        mobileAspectRatio: "16 / 9",
        naturalAspect: true,
      };
    }
  }
  return { desktopAspectRatio: "1152 / 416", mobileAspectRatio: "16 / 10" };
}

function RelabelBuiltInPageModal({
  pageId,
  pageLabels,
  onClose,
  onSave,
}: {
  readonly pageId: BuiltInEditorPageId | null;
  readonly pageLabels: PublicWebsiteSettingsRequest["pageLabels"];
  readonly onClose: () => void;
  readonly onSave: (pageId: BuiltInEditorPageId, heading?: string, navLabel?: string) => void;
}) {
  if (!pageId) return null;
  const info = BUILT_IN_PAGE_INFO[pageId];
  return (
    <RelabelBuiltInPageDialog
      defaultHeading={info.defaultHeading}
      defaultLabel={info.defaultLabel}
      initialHeading={pageLabels?.[pageId]?.heading ?? ""}
      initialNavigationLabel={pageLabels?.[pageId]?.navigationLabel ?? ""}
      onClose={onClose}
      onSave={(heading, navigationLabel) => {
        onSave(pageId, heading, navigationLabel);
      }}
      open
      pathname={info.pathname}
    />
  );
}

function WebsiteEditorModals(props: EditorModalsProps) {
  const { buttonDialog, cropDialog, sections, altDialog, renamingPage } = props;
  const [renderedAtMs] = useState(() => Date.now());
  const activeButton = buttonDialog?.button ?? null;
  const cropShape = resolveCropStageShape(findSectionById(sections, cropDialog?.sectionId));
  return (
    <>
      {props.addPageOpen ? (
        <AddPageDialog
          existingSlugs={new Set(props.pages.map((item) => item.slug))}
          onClose={props.onCloseAddPage}
          onCreate={props.onCreatePage}
          open
        />
      ) : null}

      {renamingPage ? (
        <RenamePageDialog
          onClose={props.onCloseRenamePage}
          onRename={(title, navigationLabel) => {
            props.onRenamePage(renamingPage.id, title, navigationLabel);
          }}
          open
          page={renamingPage}
        />
      ) : null}

      <RelabelBuiltInPageModal
        onClose={props.onCloseRelabelBuiltInPage}
        onSave={props.onRelabelBuiltInPage}
        pageId={props.relabelingBuiltInPage}
        pageLabels={props.draft.pageLabels}
      />

      {props.sectionGalleryInsertAt !== null ? (
        <SectionGalleryDialog
          onClose={props.onCloseSectionGallery}
          onSelect={props.onInsertSection}
          open
        />
      ) : null}

      {props.inspectingSection ? (
        <SectionInspectorDialog
          documents={props.documents}
          onChange={(next) => {
            props.onUpdateSection(next.id, () => next);
          }}
          onClose={props.onCloseInspector}
          onCropGalleryItem={(sectionId, itemId, imageUrl, crop) => {
            props.onOpenCrop({ sectionId, itemId, imageUrl, crop });
          }}
          onOpenDocumentsManager={props.onOpenDocumentsSettings}
          onUploadImage={props.onUploadSectionImage}
          open
          performances={props.performances}
          section={props.inspectingSection}
          timezone={props.timezone}
        />
      ) : null}

      {cropDialog ? (
        <PhotoCropDialog
          crop={cropDialog.crop}
          desktopAspectRatio={cropShape.desktopAspectRatio}
          imageUrl={cropDialog.imageUrl}
          mobileAspectRatio={cropShape.mobileAspectRatio}
          naturalAspect={Boolean(cropShape.naturalAspect)}
          onApply={(nextCrop) => {
            props.onUpdateSection(cropDialog.sectionId, (section) => {
              if (section.type === "hero") return { ...section, imageCrop: nextCrop };
              if (section.type === "image" || section.type === "image_text") {
                return { ...section, crop: nextCrop };
              }
              if (section.type === "photo_gallery" && cropDialog.itemId) {
                return {
                  ...section,
                  items: section.items.map((item) =>
                    item.id === cropDialog.itemId ? { ...item, crop: nextCrop } : item,
                  ),
                };
              }
              return section;
            });
          }}
          onClose={props.onCloseCrop}
          open
          stageMaxWidth={cropShape.stageMaxWidth}
        />
      ) : null}

      {altDialog ? (
        <AltTextDialog
          initialAlt={altDialog.alt}
          onClose={props.onCloseAlt}
          onSave={(nextAlt) => {
            props.onUpdateSection(altDialog.sectionId, (section) => {
              if (section.type === "hero") return { ...section, imageAlt: nextAlt };
              if (section.type === "image" || section.type === "image_text") {
                return { ...section, alt: nextAlt };
              }
              return section;
            });
          }}
          open
        />
      ) : null}

      {buttonDialog ? (
        <ButtonEditorDialog
          button={activeButton}
          documents={props.documents}
          onClose={props.onCloseButton}
          onRemove={
            activeButton
              ? () => {
                  props.onRemoveButton(buttonDialog.sectionId, activeButton.id);
                }
              : undefined
          }
          onSave={(nextButton) => {
            props.onSaveButton(buttonDialog.sectionId, nextButton);
          }}
          open
          pages={props.pages}
          performances={props.performances}
          timezone={props.timezone}
        />
      ) : null}

      {props.settingsDialog.open ? (
        <WebsiteSettingsDialog
          busy={props.busy}
          canManageTracking={props.canManageTracking}
          draft={props.draft}
          initialTab={props.settingsDialog.tab}
          logoImageUrl={props.logoPreviewUrl}
          navigationReadiness={{
            publishedPerformanceCount: props.performances.length,
            ticketedPerformanceCount: props.performances.filter(
              (p) => p.isTicketingEnabled && new Date(p.startsAt).getTime() > renderedAtMs,
            ).length,
          }}
          onChange={props.onChangeField}
          onClose={props.onCloseSettings}
          onLogoFileChange={props.onLogoFileChange}
          onRemoveLogo={props.onRemoveLogo}
          onRetryVerification={props.onRetryVerification}
          open
          settings={props.settings}
          verificationStatus={props.verificationStatus}
        />
      ) : null}

      {props.publishDialogOpen ? (
        <PublishConfirmDialog
          busy={props.busy}
          onClose={props.onClosePublish}
          onPreviewFirst={props.onPreviewFirst}
          onPublish={props.onConfirmPublish}
          open
        />
      ) : null}
    </>
  );
}

function WebsiteStudioAlerts({
  error,
  verificationError,
  busy,
  onRetryVerification,
}: {
  readonly error: string | null;
  readonly verificationError: string | null;
  readonly busy: boolean;
  readonly onRetryVerification: () => void;
}) {
  if (!error && !verificationError) return null;
  return (
    <div className="website-studio__alerts">
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {verificationError ? (
        <div className="notice notice--warning website-studio__verify-banner" role="alert">
          <span>{verificationError}</span>
          <button
            className="button button--secondary button--sm"
            disabled={busy}
            onClick={onRetryVerification}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={14} />
            <span>Check again</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

function createSectionEditCallbacks(options: {
  readonly busy: boolean;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly uploadSectionImage: (file: File) => Promise<string | null>;
  readonly updateSectionById: (
    sectionId: string,
    updater: (section: WebsiteSection) => WebsiteSection,
    opts?: { readonly coalesce?: boolean },
  ) => void;
  readonly onOpenAlt: (payload: { sectionId: string; alt: string }) => void;
  readonly onOpenCrop: (payload: {
    sectionId: string;
    itemId?: string;
    imageUrl: string;
    crop: WebsiteImageCrop;
  }) => void;
  readonly onOpenButton: (payload: { sectionId: string; button: WebsiteButton | null }) => void;
  readonly onInspectSection: (sectionId: string) => void;
}): SectionEditCallbacks {
  const {
    busy,
    documents,
    uploadSectionImage,
    updateSectionById,
    onOpenAlt,
    onOpenCrop,
    onOpenButton,
    onInspectSection,
  } = options;
  return {
    renderInlineText: ({
      sectionId,
      field,
      value,
      tag,
      placeholder,
      multiline,
      className,
      textAlign,
      onChangeTextAlign,
      onChange,
    }) => (
      <InlinePlainText
        ariaLabel={placeholder}
        className={className ?? ""}
        disabled={busy}
        key={`${sectionId}-${field}`}
        multiline={Boolean(multiline)}
        onChange={onChange}
        onChangeTextAlign={onChangeTextAlign}
        placeholder={placeholder}
        tag={tag}
        textAlign={textAlign}
        value={value}
      />
    ),
    renderRichText: ({
      sectionId,
      field,
      value,
      placeholder,
      compact,
      textAlign,
      onChangeTextAlign,
      onChange,
    }) => (
      <InlineRichTextEditor
        ariaLabel={placeholder}
        compact={Boolean(compact)}
        disabled={busy}
        hostedDocuments={documents}
        key={`${sectionId}-${field}`}
        onChange={onChange}
        onChangeTextAlign={onChangeTextAlign}
        placeholder={placeholder}
        textAlign={textAlign}
        value={value}
      />
    ),
    renderEditablePhoto: ({
      sectionId,
      fileId,
      imageUrl,
      alt,
      crop,
      label,
      aspectClass,
      defaultContent,
    }) => (
      <EditablePhotoFrame
        alt={alt}
        aspectClass={aspectClass}
        crop={crop}
        defaultContent={defaultContent}
        disabled={busy}
        imageUrl={imageUrl}
        key={`${sectionId}-${fileId ?? "empty"}`}
        label={label}
        onOpenAltText={() => {
          onOpenAlt({ sectionId, alt });
        }}
        onOpenCrop={() => {
          if (imageUrl) onOpenCrop({ sectionId, imageUrl, crop: crop ?? { x: 50, y: 50 } });
        }}
        onRemove={() => {
          updateSectionById(sectionId, (section) => {
            if (section.type === "hero") return { ...section, imageFileId: null, imageAlt: "" };
            if (section.type === "image" || section.type === "image_text") {
              return { ...section, fileId: null, alt: "" };
            }
            return section;
          });
        }}
        onUploadFile={(file) => {
          void uploadSectionImage(file).then((uploadedId) => {
            if (!uploadedId) return;
            const defaultAlt =
              file.name
                .replace(/\.[^.]+$/, "")
                .replace(/[-_]+/g, " ")
                .trim() || label;
            updateSectionById(sectionId, (section) => {
              if (section.type === "hero") {
                return {
                  ...section,
                  imageFileId: uploadedId,
                  imageAlt: section.imageAlt || defaultAlt,
                  imageCrop: { x: 50, y: 50 },
                };
              }
              if (section.type === "image" || section.type === "image_text") {
                return {
                  ...section,
                  fileId: uploadedId,
                  alt: section.alt || defaultAlt,
                  crop: { x: 50, y: 50 },
                };
              }
              return section;
            });
            onOpenCrop({
              sectionId,
              imageUrl: `/api/organization/files/${uploadedId}`,
              crop: { x: 50, y: 50 },
            });
          });
        }}
      />
    ),
    renderEditableButton: ({ sectionId, button }) => (
      <button
        className={`button ${button.style === "secondary" ? "button--secondary public-site-btn--secondary" : "button--primary public-site-btn--primary"} public-site-btn--editable`}
        onClick={(event) => {
          event.stopPropagation();
          onOpenButton({ sectionId, button });
        }}
        type="button"
      >
        {button.label}
      </button>
    ),
    renderAddButton: (sectionId) => (
      <button
        className="website-add-inline-btn"
        onClick={(event) => {
          event.stopPropagation();
          onOpenButton({ sectionId, button: null });
        }}
        type="button"
      >
        <Plus aria-hidden="true" size={14} />
        <span>Add button</span>
      </button>
    ),
    renderGalleryItemControls: ({
      sectionId,
      itemId,
      index,
      total,
      imageUrl,
      crop,
      onMove,
      onRemove,
    }) => (
      <div
        aria-label="Photo controls"
        className="public-gallery-card__controls"
        onClick={(event) => {
          event.stopPropagation();
        }}
        role="toolbar"
      >
        {total > 1 ? (
          <>
            <button
              aria-label="Move photo earlier"
              className="public-gallery-card__ctrl-btn"
              disabled={busy || index === 0}
              onClick={() => {
                onMove(index - 1);
              }}
              title="Move earlier"
              type="button"
            >
              <ChevronLeft aria-hidden="true" size={14} />
            </button>
            <button
              aria-label="Move photo later"
              className="public-gallery-card__ctrl-btn"
              disabled={busy || index === total - 1}
              onClick={() => {
                onMove(index + 1);
              }}
              title="Move later"
              type="button"
            >
              <ChevronRight aria-hidden="true" size={14} />
            </button>
          </>
        ) : null}
        {imageUrl ? (
          <button
            aria-label="Crop and reposition photo"
            className="public-gallery-card__ctrl-btn"
            disabled={busy}
            onClick={() => {
              onOpenCrop({
                sectionId,
                itemId,
                imageUrl,
                crop: crop ?? { x: 50, y: 50 },
              });
            }}
            title="Crop & reposition"
            type="button"
          >
            <Crop aria-hidden="true" size={14} />
          </button>
        ) : null}
        <button
          aria-label="Remove photo"
          className="public-gallery-card__ctrl-btn public-gallery-card__ctrl-btn--danger"
          disabled={busy}
          onClick={onRemove}
          title="Remove photo"
          type="button"
        >
          <Trash2 aria-hidden="true" size={14} />
        </button>
      </div>
    ),
    onEditSection: (section) => {
      onInspectSection(section.id);
    },
    onUpdateSection: (sectionId, updater) => {
      updateSectionById(sectionId, updater, { coalesce: true });
    },
  };
}

function resolveActivePageMeta(
  selectedPageId: string,
  activeCustomPage: PublicWebsitePage | null,
  draft: PublicWebsiteSettingsRequest,
) {
  if (selectedPageId === "home") return { title: "Home", pathname: "/" };
  if (isBuiltInEditorPageId(selectedPageId)) {
    return {
      title: publicPageNavigationLabel(draft, selectedPageId),
      pathname: BUILT_IN_PAGE_INFO[selectedPageId].pathname,
    };
  }
  return {
    title: activeCustomPage?.title ?? "Untitled page",
    pathname: activeCustomPage ? `/${activeCustomPage.slug}` : "/",
  };
}

function WebsiteLoadingPlaceholder({ loadState }: { readonly loadState: LoadState }) {
  if (loadState.status === "loading") {
    return (
      <div className="website-studio-loading">
        <p className="notice notice--info">Loading website editor…</p>
      </div>
    );
  }
  return (
    <div className="website-studio-loading">
      <p className="notice notice--error" role="alert">
        The website editor could not be loaded. Refresh and try again.
      </p>
    </div>
  );
}

export function PublicWebsiteManager({
  enabled,
  canManageTracking = true,
  onBackToDashboard,
}: {
  readonly enabled: boolean;
  readonly canManageTracking?: boolean;
  readonly onBackToDashboard?: (() => void) | undefined;
}) {
  const { confirm, confirmationDialog } = useConfirmation();
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [history, dispatchHistory] = useReducer(draftHistoryReducer, initialDraftHistory);
  const { draft, undoStack, redoStack, revision: draftRevision } = history;
  const [performances, setPerformances] = useState<readonly PublicPerformanceItem[]>([]);
  const [timezone, setTimezone] = useState("UTC");
  const [documents, setDocuments] = useState<readonly PublicWebsiteDocument[]>([]);

  const [selectedPageId, setSelectedPageId] = useState<string>("home");
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [previewMode, setPreviewMode] = useState(false);
  const [mobilePagesOpen, setMobilePagesOpen] = useState(false);

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoBlobUrl, setLogoBlobUrl] = useState<string | null>(null);

  const [autosaveState, setAutosaveState] = useState<AutosaveState>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationStatus, setVerificationStatus] =
    useState<PublicationVerificationStatus>("idle");
  const [verifiedVersion, setVerifiedVersion] = useState<number | null>(null);
  const [revertedVersion, setRevertedVersion] = useState<number | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const [addPageOpen, setAddPageOpen] = useState(false);
  const [renamingPage, setRenamingPage] = useState<PublicWebsitePage | null>(null);
  const [relabelingBuiltInPage, setRelabelingBuiltInPage] = useState<BuiltInEditorPageId | null>(
    null,
  );
  const [settingsDialog, setSettingsDialog] = useState<{ open: boolean; tab: WebsiteSettingsTab }>({
    open: false,
    tab: "appearance",
  });
  const [sectionGalleryInsertAt, setSectionGalleryInsertAt] = useState<number | null>(null);
  const [inspectingSectionId, setInspectingSectionId] = useState<string | null>(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [cropDialog, setCropDialog] = useState<{
    sectionId: string;
    itemId?: string;
    imageUrl: string;
    crop: WebsiteImageCrop;
  } | null>(null);
  const [altDialog, setAltDialog] = useState<{ sectionId: string; alt: string } | null>(null);
  const [buttonDialog, setButtonDialog] = useState<{
    sectionId: string;
    button: WebsiteButton | null;
  } | null>(null);

  const savingPromiseRef = useRef<Promise<boolean> | null>(null);
  const latestDraftRef = useRef<PublicWebsiteSettingsRequest | null>(null);
  const historyRef = useRef(history);

  useEffect(() => {
    latestDraftRef.current = draft;
    historyRef.current = history;
  }, [draft, history]);

  const logoPreviewUrl =
    logoBlobUrl ?? (draft?.logoFileId ? `/api/organization/files/${draft.logoFileId}` : null);

  useEffect(() => {
    return () => {
      if (logoBlobUrl) URL.revokeObjectURL(logoBlobUrl);
    };
  }, [logoBlobUrl]);

  function handleLogoFileSelect(file: File | null) {
    if (file) {
      const validationErr = validateImage(file);
      if (validationErr) {
        setError(validationErr);
        return;
      }
      setError(null);
    }
    setLogoFile(file);
    setLogoBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getOrganizationPublicWebsiteSettings(controller.signal)
      .then((settings) => {
        setLoadState({ settings, status: "ready" });
        dispatchHistory({ type: "init", draft: requestFrom(settings) });
      })
      .catch((failure: unknown) => {
        if (!(failure instanceof DOMException && failure.name === "AbortError")) {
          setLoadState({ status: "error" });
        }
      });
    getOrganizationPublicWebsitePerformances(controller.signal)
      .then((result) => {
        setPerformances(result.performances);
        setTimezone(result.timezone);
      })
      .catch(() => undefined);
    listOrganizationPublicDocuments(controller.signal)
      .then((docs) => {
        setDocuments(docs);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, [enabled]);

  const dirty = isWebsiteDraftDirty(loadState, draft, logoFile);

  const applyDraftChange = useCallback(
    (
      updater: (current: PublicWebsiteSettingsRequest) => PublicWebsiteSettingsRequest,
      options?: { readonly coalesce?: boolean },
    ) => {
      dispatchHistory({
        type: "update",
        updater,
        coalesce: Boolean(options?.coalesce),
        now: Date.now(),
      });
      setError(null);
      setRevertedVersion(null);
      setVerificationError(null);
    },
    [],
  );

  const changeField = useCallback(
    <K extends keyof PublicWebsiteSettingsRequest>(
      key: K,
      value: PublicWebsiteSettingsRequest[K],
    ) => {
      applyDraftChange((current) => ({ ...current, [key]: value }), { coalesce: true });
    },
    [applyDraftChange],
  );

  const handleUndo = useCallback(() => {
    dispatchHistory({ type: "undo" });
  }, []);

  const handleRedo = useCallback(() => {
    dispatchHistory({ type: "redo" });
  }, []);

  useEditorKeyboardShortcuts({
    previewMode,
    mobilePagesOpen,
    onCloseMobilePages: () => {
      setMobilePagesOpen(false);
    },
    onExitPreview: () => {
      setPreviewMode(false);
    },
    onUndo: handleUndo,
    onRedo: handleRedo,
  });

  const saveDraft = useCallback(async (): Promise<boolean> => {
    if (savingPromiseRef.current) return savingPromiseRef.current;
    const snapshot = latestDraftRef.current;
    if (!snapshot || loadState.status !== "ready") return false;
    const validation = publicWebsiteSettingsRequestSchema.safeParse(snapshot);
    const logoErr = validateImage(logoFile);
    if (!validation.success || logoErr) {
      setError(
        logoErr ??
          (validation.success
            ? "Check your website settings."
            : formatValidationIssue(validation.error.issues)),
      );
      setAutosaveState("error");
      return false;
    }

    const promise = (async () => {
      setAutosaveState("saving");
      setError(null);
      const uploadedIds: string[] = [];
      const saveRevision = draftRevision;
      try {
        const logoUpload = logoFile
          ? await uploadPrivateOrganizationFile(logoFile, logoFile.name, "website")
          : null;
        if (logoUpload) uploadedIds.push(logoUpload.id);
        const saved = await updateOrganizationPublicWebsiteSettings({
          ...snapshot,
          logoFileId: logoUpload?.id ?? snapshot.logoFileId,
        });
        const retainedIds = new Set(websiteContentImageIds(saved));
        const previousLogo = loadState.settings.logoFileId;
        const logoInHistory =
          previousLogo !== null &&
          (historyRef.current.undoStack.some((entry) => entry.logoFileId === previousLogo) ||
            historyRef.current.redoStack.some((entry) => entry.logoFileId === previousLogo));
        if (
          previousLogo &&
          previousLogo !== saved.logoFileId &&
          !retainedIds.has(previousLogo) &&
          !logoInHistory
        ) {
          await deletePrivateOrganizationFile(previousLogo, "website").catch(() => undefined);
        }
        setLoadState({ settings: saved, status: "ready" });
        if (historyRef.current.revision === saveRevision) {
          dispatchHistory({ type: "reset", draft: requestFrom(saved) });
          handleLogoFileSelect(null);
          setAutosaveState("saved");
        } else {
          dispatchHistory({
            type: "patchAfterSave",
            updater: (current) => ({
              ...current,
              expectedDraftRevision: saved.draftRevision ?? 0,
              logoFileId:
                current.logoFileId === snapshot.logoFileId ? saved.logoFileId : current.logoFileId,
            }),
          });
          setAutosaveState("idle");
        }
        return true;
      } catch (failure: unknown) {
        await Promise.all(
          uploadedIds.map((fileId) => deletePrivateOrganizationFile(fileId, "website")),
        ).catch(() => undefined);
        if (failure instanceof AuthApiError && failure.code === "website_draft_conflict") {
          setAutosaveState("conflict");
          setError(
            "Someone else saved newer changes to this website. Your edits are still on screen — reload to review the latest draft.",
          );
        } else {
          setAutosaveState("error");
          setError(errorMessage(failure));
        }
        return false;
      } finally {
        savingPromiseRef.current = null;
      }
    })();

    savingPromiseRef.current = promise;
    return promise;
  }, [draftRevision, loadState, logoFile]);

  useEffect(() => {
    if (!dirty || busy || autosaveState === "conflict" || autosaveState === "error") return;
    const timer = window.setTimeout(() => {
      void saveDraft();
    }, AUTOSAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [autosaveState, busy, dirty, draft, saveDraft]);

  useEffect(() => {
    if (!dirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [dirty]);

  useSaveRegistration({
    busy: busy || autosaveState === "saving",
    dirty,
    discard: () => {
      if (loadState.status === "ready") {
        dispatchHistory({ type: "reset", draft: requestFrom(loadState.settings) });
        handleLogoFileSelect(null);
        setAutosaveState("idle");
        setError(null);
      }
    },
    id: "organization-public-website-settings",
    resourceKey: "organization-public-website-settings",
    saveLabel: "Save draft",
    save: saveDraft,
  });

  async function uploadSectionImage(file: File): Promise<string | null> {
    const validationErr = validateImage(file);
    if (validationErr) {
      setError(validationErr);
      return null;
    }
    setError(null);
    try {
      const uploaded = await uploadPrivateOrganizationFile(file, file.name, "website");
      return uploaded.id;
    } catch (failure: unknown) {
      setError(errorMessage(failure));
      return null;
    }
  }

  async function verifyPublication(targetVersion: number) {
    setVerificationStatus("verifying");
    setVerificationError(null);
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const projection = await getPublishedOrganizationProjection(undefined, {
          bypassCache: true,
        });
        if (projection?.version === targetVersion) {
          setVerificationStatus("confirmed");
          setVerifiedVersion(targetVersion);
          return;
        }
      } catch {
        // Retry transiently.
      }
      if (attempt < 3) {
        await new Promise((resolve) => window.setTimeout(resolve, 600 * attempt));
      }
    }
    setVerificationStatus("uncertain");
    setVerificationError(
      "Your changes were published, but live confirmation is still propagating. Visitors should see updates shortly.",
    );
  }

  async function handleConfirmPublish() {
    setPublishDialogOpen(false);
    setBusy(true);
    setError(null);
    setVerificationError(null);
    try {
      if (dirty || autosaveState === "saving") {
        const savedOk = await saveDraft();
        if (!savedOk) return;
      }
      setVerificationStatus("publishing");
      const result = await publishOrganizationPublicWebsite();
      setLoadState((current) =>
        current.status === "ready"
          ? {
              settings: {
                ...current.settings,
                publicationVersion: result.version,
                publishedAt: result.publishedAt,
              },
              status: "ready",
            }
          : current,
      );
      await verifyPublication(result.version);
    } catch (failure: unknown) {
      setVerificationStatus("idle");
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function retryVerification() {
    if (loadState.status !== "ready" || loadState.settings.publicationVersion === 0) return;
    setBusy(true);
    try {
      await verifyPublication(loadState.settings.publicationVersion);
    } finally {
      setBusy(false);
    }
  }

  async function reloadLatestDraft() {
    setBusy(true);
    try {
      const fresh = await getOrganizationPublicWebsiteSettings();
      setLoadState({ settings: fresh, status: "ready" });
      dispatchHistory({ type: "reset", draft: requestFrom(fresh) });
      setAutosaveState("idle");
      setError(null);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const pages = useMemo(() => (draft ? normalizedPublicWebsitePages(draft) : []), [draft]);
  const activeCustomPage = useMemo(
    () =>
      selectedPageId === "home" || isBuiltInEditorPageId(selectedPageId)
        ? null
        : (pages.find((item) => item.id === selectedPageId) ?? null),
    [pages, selectedPageId],
  );
  const currentSections = useMemo(() => {
    if (!draft || isBuiltInEditorPageId(selectedPageId)) return [];
    if (selectedPageId === "home") return normalizedHomeSections(draft);
    return activeCustomPage ? normalizedPageSections(activeCustomPage) : [];
  }, [activeCustomPage, draft, selectedPageId]);

  const inspectingSection = useMemo(
    () => currentSections.find((item) => item.id === inspectingSectionId) ?? null,
    [currentSections, inspectingSectionId],
  );

  const updateActiveSections = useCallback(
    (
      updater: (sections: readonly WebsiteSection[]) => WebsiteSection[],
      options?: { readonly coalesce?: boolean },
    ) => {
      applyDraftChange((current) => {
        if (selectedPageId === "home") {
          return syncHomeShadowFields(current, updater(normalizedHomeSections(current)));
        }
        const nextPages = normalizedPublicWebsitePages(current).map((page) =>
          page.id === selectedPageId
            ? syncPageShadowFields(page, updater(normalizedPageSections(page)))
            : page,
        );
        return { ...current, pages: nextPages };
      }, options);
    },
    [applyDraftChange, selectedPageId],
  );

  const updateSectionById = useCallback(
    (
      sectionId: string,
      updater: (section: WebsiteSection) => WebsiteSection,
      options?: { readonly coalesce?: boolean },
    ) => {
      updateActiveSections(
        (sections) => sections.map((item) => (item.id === sectionId ? updater(item) : item)),
        options,
      );
    },
    [updateActiveSections],
  );

  function handleInsertSection(kind: SectionCatalogId) {
    const insertIndex = sectionGalleryInsertAt ?? currentSections.length;
    const created = createDefaultSection(
      kind,
      draft?.theme?.defaultHeroLayout ?? "text_over_photo",
    );
    updateActiveSections((sections) => [
      ...sections.slice(0, insertIndex),
      created,
      ...sections.slice(insertIndex),
    ]);
    setSelectedSectionId(created.id);
    if (
      kind === "featured_performance" ||
      kind === "photo_gallery" ||
      kind === "sponsors" ||
      kind === "documents"
    ) {
      setInspectingSectionId(created.id);
    }
  }

  function handleMoveSection(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= currentSections.length || fromIndex === toIndex) return;
    updateActiveSections((sections) => {
      const next = [...sections];
      const [moved] = next.splice(fromIndex, 1);
      if (moved) next.splice(toIndex, 0, moved);
      return next;
    });
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = currentSections.findIndex((item) => item.id === active.id);
    const toIndex = currentSections.findIndex((item) => item.id === over.id);
    if (fromIndex !== -1 && toIndex !== -1) handleMoveSection(fromIndex, toIndex);
  }

  function handleCreatePage(title: string, slug: string, showInNavigation: boolean) {
    const id = crypto.randomUUID();
    const headerSection: WebsiteSection = {
      id: crypto.randomUUID(),
      type: "hero",
      hidden: false,
      layout: "text_only",
      headline: title,
      subtitle: "",
      imageFileId: null,
      imageAlt: "",
      imageCrop: { x: 50, y: 50 },
      buttons: [],
    };
    const newPage: PublicWebsitePage = {
      id,
      title,
      slug,
      body: "Click here to write your text.",
      sections: [headerSection, createDefaultSection("rich_text")],
      showInNavigation,
    };
    applyDraftChange((current) => ({
      ...current,
      pages: [...normalizedPublicWebsitePages(current), newPage],
    }));
    setSelectedPageId(id);
    setMobilePagesOpen(false);
  }

  function handleDuplicatePage(page: PublicWebsitePage) {
    const copy: PublicWebsitePage = {
      id: crypto.randomUUID(),
      title: `${page.title} (Copy)`.slice(0, 120),
      slug: uniqueCopySlug(page.slug, new Set(pages.map((item) => item.slug))),
      body: page.body,
      sections: normalizedPageSections(page).map(cloneSectionWithFreshIds),
      showInNavigation: page.showInNavigation,
    };
    applyDraftChange((current) => {
      const list = normalizedPublicWebsitePages(current);
      const idx = list.findIndex((item) => item.id === page.id);
      const next = [...list];
      next.splice(idx + 1, 0, copy);
      return { ...current, pages: next };
    });
    setSelectedPageId(copy.id);
  }

  function handleMovePage(pageId: string, delta: -1 | 1) {
    applyDraftChange((current) => {
      const list = [...normalizedPublicWebsitePages(current)];
      const idx = list.findIndex((item) => item.id === pageId);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= list.length) return current;
      const [moved] = list.splice(idx, 1);
      if (moved) list.splice(target, 0, moved);
      return { ...current, pages: list };
    });
  }

  async function handleDeletePage(page: PublicWebsitePage) {
    const accepted = await confirm({
      title: `Delete "${page.title}"?`,
      description:
        "This removes the page from your draft. Visitors will stop seeing it after you publish changes.",
      destructive: true,
      confirmLabel: "Delete page",
    });
    if (!accepted) return;
    applyDraftChange((current) => ({
      ...current,
      pages: normalizedPublicWebsitePages(current).filter((item) => item.id !== page.id),
    }));
    if (selectedPageId === page.id) setSelectedPageId("home");
  }

  function handleSaveButton(sectionId: string, button: WebsiteButton) {
    updateSectionById(sectionId, (section) => {
      if (section.type === "hero") {
        const exists = section.buttons.some((item) => item.id === button.id);
        const buttons = exists
          ? section.buttons.map((item) => (item.id === button.id ? button : item))
          : [...section.buttons, button].slice(0, 2);
        return { ...section, buttons };
      }
      if (section.type === "image_text" || section.type === "announcement") {
        return { ...section, button };
      }
      return section;
    });
  }

  function handleRemoveButton(sectionId: string, buttonId: string) {
    updateSectionById(sectionId, (section) => {
      if (section.type === "hero") {
        return { ...section, buttons: section.buttons.filter((item) => item.id !== buttonId) };
      }
      if (section.type === "image_text" || section.type === "announcement") {
        return { ...section, button: null };
      }
      return section;
    });
  }

  async function handleRevertToPublished() {
    if (loadState.status !== "ready" || loadState.settings.publicationVersion <= 0) return;
    const accepted = await confirm({
      title: "Revert draft to published website?",
      description:
        "This discards all unpublished draft changes and restores the version currently live on your public website. Your live website will not be affected.",
      destructive: true,
      confirmLabel: "Revert to published",
    });
    if (!accepted) return;
    setBusy(true);
    setError(null);
    try {
      if (savingPromiseRef.current) await savingPromiseRef.current;
      const projection = await getPublishedOrganizationProjection(undefined, { bypassCache: true });
      if (!projection) {
        setError("Could not load your published website. Please try again.");
        return;
      }
      const restoredRequest = requestFrom(projection.payload.settings);
      const updated = await updateOrganizationPublicWebsiteSettings({
        ...restoredRequest,
        ...(loadState.settings.draftRevision !== undefined
          ? { expectedDraftRevision: loadState.settings.draftRevision }
          : {}),
      });
      setLoadState({ status: "ready", settings: updated });
      dispatchHistory({ type: "reset", draft: requestFrom(updated) });
      handleLogoFileSelect(null);
      setAutosaveState("idle");
      setRevertedVersion(updated.draftRevision ?? null);
      setSelectedSectionId(null);
      const restoredPages = normalizedPublicWebsitePages(updated);
      if (
        selectedPageId !== "home" &&
        !isBuiltInEditorPageId(selectedPageId) &&
        !restoredPages.some((page) => page.id === selectedPageId)
      ) {
        setSelectedPageId("home");
      }
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleBackClick() {
    if (!onBackToDashboard) return;
    if (dirty && !(await saveDraft())) {
      const leaveAnyway = await confirm({
        title: "Leave with unsaved changes?",
        description: "Your latest edits could not be saved. Leaving now will discard them.",
        destructive: true,
        confirmLabel: "Leave without saving",
      });
      if (!leaveAnyway) return;
    }
    onBackToDashboard();
  }

  if (!enabled) return null;
  if (loadState.status !== "ready" || !draft) {
    return <WebsiteLoadingPlaceholder loadState={loadState} />;
  }

  const editCallbacks = createSectionEditCallbacks({
    busy,
    documents,
    uploadSectionImage,
    updateSectionById,
    onOpenAlt: setAltDialog,
    onOpenCrop: setCropDialog,
    onOpenButton: setButtonDialog,
    onInspectSection: setInspectingSectionId,
  });

  const statusText = computeStatusText({
    verificationStatus,
    verifiedVersion,
    autosaveState,
    dirty,
    settings: loadState.settings,
    revertedVersion,
  });
  const canRevertToPublished =
    !busy &&
    autosaveState !== "saving" &&
    verificationStatus !== "publishing" &&
    verificationStatus !== "verifying" &&
    hasUnpublishedChanges({
      verificationStatus,
      verifiedVersion,
      autosaveState,
      dirty,
      settings: loadState.settings,
      revertedVersion,
    });

  return (
    <div
      className={`website-studio${previewMode ? " website-studio--preview" : ""}`}
      data-testid="website-visual-editor"
    >
      {confirmationDialog}

      <WebsiteEditorTopbar
        autosaveState={autosaveState}
        busy={busy}
        canBackToDashboard={Boolean(onBackToDashboard)}
        canRedo={redoStack.length > 0}
        canRevertToPublished={canRevertToPublished}
        canUndo={undoStack.length > 0}
        hostedHere={draft.showBrandingHeaderFooter}
        mobilePagesOpen={mobilePagesOpen}
        onBackClick={() => {
          void handleBackClick();
        }}
        onOpenNavigationSettings={() => {
          setSettingsDialog({ open: true, tab: "navigation" });
        }}
        onOpenPublish={() => {
          setPublishDialogOpen(true);
        }}
        onRedo={handleRedo}
        onReloadDraft={() => {
          void reloadLatestDraft();
        }}
        onRetrySave={() => {
          void saveDraft();
        }}
        onRevertToPublished={() => {
          void handleRevertToPublished();
        }}
        onToggleMobilePages={() => {
          setMobilePagesOpen((open) => !open);
        }}
        onTogglePreview={() => {
          setPreviewMode((current) => !current);
          setSelectedSectionId(null);
        }}
        onUndo={handleUndo}
        onViewportChange={setViewport}
        previewMode={previewMode}
        statusText={statusText}
        verificationStatus={verificationStatus}
        viewport={viewport}
      />

      <WebsiteStudioAlerts
        busy={busy}
        error={error}
        onRetryVerification={() => {
          void retryVerification();
        }}
        verificationError={verificationError}
      />

      <div className="website-studio__body">
        {!previewMode ? (
          <WebsiteEditorSidebar
            busy={busy}
            hasPerformances={performances.length > 0}
            mobilePagesOpen={mobilePagesOpen}
            onAddPage={() => {
              setAddPageOpen(true);
            }}
            onCloseMobilePages={() => {
              setMobilePagesOpen(false);
            }}
            onDeletePage={(page) => {
              void handleDeletePage(page);
            }}
            onDuplicatePage={handleDuplicatePage}
            onMovePage={handleMovePage}
            onHideBuiltInPage={(pageId) => {
              applyDraftChange((current) => ({
                ...current,
                enabledNavigation: current.enabledNavigation.filter((item) => item !== pageId),
              }));
              if (selectedPageId === pageId) {
                setSelectedPageId("home");
                setSelectedSectionId(null);
              }
            }}
            onOpenNavigationSettings={() => {
              setSettingsDialog({ open: true, tab: "navigation" });
              setMobilePagesOpen(false);
            }}
            onOpenSettings={() => {
              setSettingsDialog({ open: true, tab: "appearance" });
              setMobilePagesOpen(false);
            }}
            onRelabelBuiltInPage={setRelabelingBuiltInPage}
            onRenamePage={setRenamingPage}
            onSelectPage={(id) => {
              setSelectedPageId(id);
              setSelectedSectionId(null);
              setMobilePagesOpen(false);
            }}
            onTogglePageVisibility={(page) => {
              applyDraftChange((current) => ({
                ...current,
                pages: normalizedPublicWebsitePages(current).map((item) =>
                  item.id === page.id
                    ? { ...item, showInNavigation: !item.showInNavigation }
                    : item,
                ),
              }));
            }}
            pages={pages}
            selectedPageId={selectedPageId}
            settings={draft}
          />
        ) : null}

        <WebsiteEditorCanvas
          activePageTitle={resolveActivePageMeta(selectedPageId, activeCustomPage, draft).title}
          activePathname={resolveActivePageMeta(selectedPageId, activeCustomPage, draft).pathname}
          busy={busy}
          currentSections={currentSections}
          draft={draft}
          editCallbacks={editCallbacks}
          logoPreviewUrl={logoPreviewUrl}
          onDeleteSection={(sectionId) => {
            void confirm({
              title: "Delete this section?",
              description: "You can undo this action before leaving the editor.",
              destructive: true,
              confirmLabel: "Delete section",
            }).then((accepted) => {
              if (accepted) {
                updateActiveSections((list) => list.filter((item) => item.id !== sectionId));
                setSelectedSectionId(null);
              }
            });
          }}
          onDragEnd={handleDragEnd}
          onDuplicateSection={(section, index) => {
            if (currentSections.length >= 40) return;
            const copy = cloneSectionWithFreshIds(section);
            updateActiveSections((list) => [
              ...list.slice(0, index + 1),
              copy,
              ...list.slice(index + 1),
            ]);
            setSelectedSectionId(copy.id);
          }}
          onInspectSection={setInspectingSectionId}
          onMoveSection={handleMoveSection}
          onOpenSectionGallery={setSectionGalleryInsertAt}
          onOpenSettingsTab={(tab) => {
            setSettingsDialog({ open: true, tab });
          }}
          onSelectPage={setSelectedPageId}
          onSelectSection={setSelectedSectionId}
          onToggleSectionHidden={(sectionId) => {
            updateSectionById(sectionId, (current) => ({ ...current, hidden: !current.hidden }));
          }}
          onViewportChange={setViewport}
          organizationName={loadState.settings.organizationName}
          performances={performances}
          previewMode={previewMode}
          selectedPageId={selectedPageId}
          selectedSectionId={selectedSectionId}
          timezone={timezone}
          viewport={viewport}
        />
      </div>

      <WebsiteEditorModals
        addPageOpen={addPageOpen}
        altDialog={altDialog}
        busy={busy}
        buttonDialog={buttonDialog}
        canManageTracking={canManageTracking}
        cropDialog={cropDialog}
        documents={documents}
        draft={draft}
        inspectingSection={inspectingSection}
        sections={currentSections}
        logoPreviewUrl={logoPreviewUrl}
        onChangeField={changeField}
        onCloseAddPage={() => {
          setAddPageOpen(false);
        }}
        onCloseAlt={() => {
          setAltDialog(null);
        }}
        onCloseButton={() => {
          setButtonDialog(null);
        }}
        onCloseCrop={() => {
          setCropDialog(null);
        }}
        onCloseInspector={() => {
          setInspectingSectionId(null);
        }}
        onClosePublish={() => {
          setPublishDialogOpen(false);
        }}
        onCloseRenamePage={() => {
          setRenamingPage(null);
        }}
        onCloseRelabelBuiltInPage={() => {
          setRelabelingBuiltInPage(null);
        }}
        onRelabelBuiltInPage={(pageId, heading, navigationLabel) => {
          applyDraftChange((current) => ({
            ...current,
            pageLabels: {
              ...current.pageLabels,
              [pageId]: {
                ...current.pageLabels?.[pageId],
                heading,
                navigationLabel,
              },
            },
          }));
        }}
        onCloseSectionGallery={() => {
          setSectionGalleryInsertAt(null);
        }}
        onCloseSettings={() => {
          setSettingsDialog((current) => ({ ...current, open: false }));
          void listOrganizationPublicDocuments()
            .then((docs) => {
              setDocuments(docs);
            })
            .catch(() => undefined);
        }}
        onConfirmPublish={() => {
          void handleConfirmPublish();
        }}
        onCreatePage={handleCreatePage}
        onInsertSection={handleInsertSection}
        onLogoFileChange={(event) => {
          handleLogoFileSelect(event.target.files?.[0] ?? null);
          event.target.value = "";
        }}
        onOpenCrop={setCropDialog}
        onOpenDocumentsSettings={() => {
          setSettingsDialog({ open: true, tab: "documents" });
        }}
        onPreviewFirst={() => {
          setPreviewMode(true);
        }}
        onRemoveButton={handleRemoveButton}
        onRemoveLogo={() => {
          handleLogoFileSelect(null);
          changeField("logoFileId", null);
        }}
        onRenamePage={(pageId, title, navigationLabel) => {
          applyDraftChange((current) => ({
            ...current,
            pages: normalizedPublicWebsitePages(current).map((item) => {
              if (item.id !== pageId) return item;
              const updatedSections =
                item.sections?.map((section, idx) =>
                  idx === 0 && section.type === "hero" && section.headline === item.title
                    ? { ...section, headline: title }
                    : section,
                ) ?? undefined;
              return {
                ...item,
                title,
                ...(navigationLabel !== undefined ? { navigationLabel } : {}),
                ...(updatedSections !== undefined ? { sections: updatedSections } : {}),
              };
            }),
          }));
        }}
        onRetryVerification={() => {
          void retryVerification();
        }}
        onSaveButton={handleSaveButton}
        onUpdateSection={updateSectionById}
        onUploadSectionImage={uploadSectionImage}
        pages={pages}
        performances={performances}
        publishDialogOpen={publishDialogOpen}
        renamingPage={renamingPage}
        relabelingBuiltInPage={relabelingBuiltInPage}
        sectionGalleryInsertAt={sectionGalleryInsertAt}
        settings={loadState.settings}
        settingsDialog={settingsDialog}
        timezone={timezone}
        verificationStatus={verificationStatus}
      />
    </div>
  );
}
