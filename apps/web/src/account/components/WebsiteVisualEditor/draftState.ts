import {
  normalizedPublicWebsitePages,
  type PublicWebsitePage,
  type PublicWebsiteSettings,
  type PublicWebsiteSettingsRequest,
  type WebsiteSection,
} from "@choir/contracts";
import { useEffect } from "react";

import { AuthApiError } from "../../../api/client";
import { publicPageNavigationLabel } from "../../../public/publicPageLabels";
import type { AutosaveState, PublicationVerificationStatus } from "./WebsiteEditorChrome";

export type LoadState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly settings: PublicWebsiteSettings; readonly status: "ready" };

const MAX_UNDO_STEPS = 60;
export const AUTOSAVE_DELAY_MS = 1400;

export interface DraftHistoryState {
  readonly draft: PublicWebsiteSettingsRequest | null;
  readonly undoStack: readonly PublicWebsiteSettingsRequest[];
  readonly redoStack: readonly PublicWebsiteSettingsRequest[];
  readonly lastPushAt: number;
  readonly revision: number;
}

export type DraftHistoryAction =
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

export const initialDraftHistory: DraftHistoryState = {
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

export function draftHistoryReducer(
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

function optionalSectionsAndLinksFrom(
  settings: PublicWebsiteSettingsRequest,
): Partial<PublicWebsiteSettingsRequest> {
  return {
    ...(settings.homeSections !== undefined ? { homeSections: settings.homeSections } : {}),
    ...(settings.performancesTopSections !== undefined
      ? { performancesTopSections: settings.performancesTopSections }
      : {}),
    ...(settings.performancesBottomSections !== undefined
      ? { performancesBottomSections: settings.performancesBottomSections }
      : {}),
    ...(settings.performancesSectionsOnlyWhenNoUpcoming !== undefined
      ? {
          performancesSectionsOnlyWhenNoUpcoming: settings.performancesSectionsOnlyWhenNoUpcoming,
        }
      : {}),
    ...(settings.theme !== undefined ? { theme: settings.theme } : {}),
    ...(settings.externalNavigationLinks !== undefined
      ? { externalNavigationLinks: settings.externalNavigationLinks }
      : {}),
    ...(settings.externalWebsiteUrl !== undefined
      ? { externalWebsiteUrl: settings.externalWebsiteUrl }
      : {}),
    ...(settings.navigationOrder !== undefined
      ? { navigationOrder: settings.navigationOrder }
      : {}),
    ...(settings.socialLinks !== undefined ? { socialLinks: settings.socialLinks } : {}),
  };
}

export function requestFrom(
  settings: PublicWebsiteSettingsRequest & { readonly draftRevision?: number | undefined },
): PublicWebsiteSettingsRequest {
  return {
    pages: normalizedPublicWebsitePages(settings),
    ...optionalSectionsAndLinksFrom(settings),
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

export function isWebsiteDraftDirty(
  loadState: LoadState,
  draft: PublicWebsiteSettingsRequest | null,
  logoFile: File | null,
): boolean {
  if (loadState.status !== "ready" || !draft) return false;
  if (logoFile !== null) return true;
  return normalizedSignature(draft) !== normalizedSignature(requestFrom(loadState.settings));
}

export function validateImage(file: File | null): string | null {
  if (!file) return null;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "Choose a JPEG, PNG, or WebP photo.";
  }
  return file.size <= 5 * 1024 * 1024 ? null : "Photos must be 5 MB or smaller.";
}

export function formatValidationIssue(
  issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[],
): string {
  const first = issues[0];
  if (!first) return "Check your website settings.";
  const path = first.path.map(String).join(" → ");
  return path ? `${path}: ${first.message}` : first.message;
}

export function errorMessage(error: unknown): string {
  return error instanceof AuthApiError
    ? error.message
    : "Your changes could not be saved. Please try again.";
}

export function syncHomeShadowFields(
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

export function syncPageShadowFields(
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

export function uniqueCopySlug(baseSlug: string, existingSlugs: ReadonlySet<string>): string {
  const base = `${baseSlug}-copy`.slice(0, 110);
  if (!existingSlugs.has(base)) return base;
  for (let counter = 2; counter <= 99; counter += 1) {
    const candidate = `${baseSlug}-copy-${String(counter)}`.slice(0, 120);
    if (!existingSlugs.has(candidate)) return candidate;
  }
  return `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`.slice(0, 120);
}

export function cloneSectionWithFreshIds(section: WebsiteSection): WebsiteSection {
  const copy = structuredClone(section);
  return { ...copy, id: crypto.randomUUID() };
}

export function hasUnpublishedChanges(options: {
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

export function computeStatusText(options: {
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

export function useEditorKeyboardShortcuts(options: {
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

export type BuiltInEditorPageId = "performances" | "tickets" | "donations" | "auditions";

export const BUILT_IN_PAGE_INFO: Record<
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
      "Schedule populated automatically from Events. Add optional sections above or below the schedule to promote upcoming seasons or email-list signups.",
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

export function isBuiltInEditorPageId(id: string): id is BuiltInEditorPageId {
  return Object.hasOwn(BUILT_IN_PAGE_INFO, id);
}

export function builtInPageIdFromHref(href: string): BuiltInEditorPageId | null {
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

export function resolveActivePageMeta(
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
