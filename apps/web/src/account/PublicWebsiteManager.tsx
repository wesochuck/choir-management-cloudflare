import "../styles/components/website-editor.css";
import { websiteContentImageIds } from "@choir/domain";
import {
  normalizedHomeSections,
  normalizedPageSections,
  normalizedPublicWebsitePages,
  publicWebsiteSettingsRequestSchema,
  type PublicWebsiteDocument,
  type PublicWebsitePage,
  type PublicWebsiteSettingsRequest,
  type WebsiteButton,
  type WebsiteImageCrop,
  type WebsiteSection,
} from "@choir/contracts";
import { useConfirmation } from "@choir/ui";
import type { DragEndEvent } from "@dnd-kit/core";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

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
import type { PublicPerformanceItem } from "../public/publicWebsiteHelpers";
import {
  AUTOSAVE_DELAY_MS,
  cloneSectionWithFreshIds,
  computeStatusText,
  draftHistoryReducer,
  errorMessage,
  formatValidationIssue,
  hasUnpublishedChanges,
  initialDraftHistory,
  isBuiltInEditorPageId,
  isWebsiteDraftDirty,
  requestFrom,
  resolveActivePageMeta,
  syncHomeShadowFields,
  syncPageShadowFields,
  uniqueCopySlug,
  useEditorKeyboardShortcuts,
  validateImage,
  type BuiltInEditorPageId,
  type LoadState,
} from "./components/WebsiteVisualEditor/draftState";
import {
  createDefaultSection,
  type SectionCatalogId,
} from "./components/WebsiteVisualEditor/sectionCatalog";
import { createSectionEditCallbacks } from "./components/WebsiteVisualEditor/sectionEditCallbacks";
import { WebsiteEditorCanvas } from "./components/WebsiteVisualEditor/WebsiteEditorCanvas";
import {
  WebsiteEditorSidebar,
  WebsiteEditorTopbar,
  type AutosaveState,
  type PublicationVerificationStatus,
} from "./components/WebsiteVisualEditor/WebsiteEditorChrome";
import {
  WebsiteEditorModals,
  WebsiteStudioAlerts,
} from "./components/WebsiteVisualEditor/WebsiteEditorModals";
import type { WebsiteSettingsTab } from "./components/WebsiteVisualEditor/WebsiteSettingsDialog";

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

function resolveEditorCurrentSections(
  draft: PublicWebsiteSettingsRequest | null,
  selectedPageId: string,
  activeCustomPage: PublicWebsitePage | null,
  performancesTopSections: readonly WebsiteSection[],
  performancesBottomSections: readonly WebsiteSection[],
): readonly WebsiteSection[] {
  if (!draft) return [];
  if (selectedPageId === "performances") {
    return [...performancesTopSections, ...performancesBottomSections];
  }
  if (isBuiltInEditorPageId(selectedPageId)) return [];
  if (selectedPageId === "home") return normalizedHomeSections(draft);
  return activeCustomPage ? normalizedPageSections(activeCustomPage) : [];
}

function updatePerformancesSectionById(
  current: PublicWebsiteSettingsRequest,
  sectionId: string,
  updater: (section: WebsiteSection) => WebsiteSection,
): PublicWebsiteSettingsRequest {
  const top = current.performancesTopSections ?? [];
  if (top.some((item) => item.id === sectionId)) {
    return {
      ...current,
      performancesTopSections: top.map((item) => (item.id === sectionId ? updater(item) : item)),
    };
  }
  const bottom = current.performancesBottomSections ?? [];
  if (bottom.some((item) => item.id === sectionId)) {
    return {
      ...current,
      performancesBottomSections: bottom.map((item) =>
        item.id === sectionId ? updater(item) : item,
      ),
    };
  }
  return current;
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
  const [sectionGallerySlot, setSectionGallerySlot] = useState<"top" | "bottom" | null>(null);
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
          dispatchHistory({
            type: "patchAfterSave",
            updater: () => requestFrom(saved),
          });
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
  const performancesTopSections = useMemo(() => draft?.performancesTopSections ?? [], [draft]);
  const performancesBottomSections = useMemo(
    () => draft?.performancesBottomSections ?? [],
    [draft],
  );
  const currentSections = useMemo(
    () =>
      resolveEditorCurrentSections(
        draft,
        selectedPageId,
        activeCustomPage,
        performancesTopSections,
        performancesBottomSections,
      ),
    [activeCustomPage, draft, performancesBottomSections, performancesTopSections, selectedPageId],
  );

  const inspectingSection = useMemo(
    () => currentSections.find((item) => item.id === inspectingSectionId) ?? null,
    [currentSections, inspectingSectionId],
  );

  const updatePerformancesSlot = useCallback(
    (
      slot: "top" | "bottom",
      updater: (sections: readonly WebsiteSection[]) => WebsiteSection[],
      options?: { readonly coalesce?: boolean },
    ) => {
      applyDraftChange((current) => {
        if (slot === "top") {
          return {
            ...current,
            performancesTopSections: updater(current.performancesTopSections ?? []),
          };
        }
        return {
          ...current,
          performancesBottomSections: updater(current.performancesBottomSections ?? []),
        };
      }, options);
    },
    [applyDraftChange],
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
        if (selectedPageId === "performances") {
          return {
            ...current,
            performancesTopSections: updater(current.performancesTopSections ?? []),
            performancesBottomSections: updater(current.performancesBottomSections ?? []),
          };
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
      if (selectedPageId === "performances") {
        applyDraftChange(
          (current) => updatePerformancesSectionById(current, sectionId, updater),
          options,
        );
        return;
      }
      updateActiveSections(
        (sections) => sections.map((item) => (item.id === sectionId ? updater(item) : item)),
        options,
      );
    },
    [applyDraftChange, selectedPageId, updateActiveSections],
  );

  function handleInsertSection(kind: SectionCatalogId) {
    const created = createDefaultSection(
      kind,
      draft?.theme?.defaultHeroLayout ?? "text_over_photo",
    );
    if (selectedPageId === "performances") {
      const slot = sectionGallerySlot ?? "bottom";
      const slotSections = slot === "top" ? performancesTopSections : performancesBottomSections;
      const insertIndex = sectionGalleryInsertAt ?? slotSections.length;
      updatePerformancesSlot(slot, (sections) => [
        ...sections.slice(0, insertIndex),
        created,
        ...sections.slice(insertIndex),
      ]);
      setSectionGallerySlot(null);
    } else {
      const insertIndex = sectionGalleryInsertAt ?? currentSections.length;
      updateActiveSections((sections) => [
        ...sections.slice(0, insertIndex),
        created,
        ...sections.slice(insertIndex),
      ]);
    }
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

  function handleMovePerformancesSection(
    slot: "top" | "bottom",
    fromIndex: number,
    toIndex: number,
  ) {
    const slotSections = slot === "top" ? performancesTopSections : performancesBottomSections;
    if (toIndex < 0 || toIndex >= slotSections.length || fromIndex === toIndex) return;
    updatePerformancesSlot(slot, (sections) => {
      const next = [...sections];
      const [moved] = next.splice(fromIndex, 1);
      if (moved) next.splice(toIndex, 0, moved);
      return next;
    });
  }

  function handleDuplicateSection(section: WebsiteSection, index: number) {
    if (selectedPageId === "performances") {
      const slot: "top" | "bottom" = performancesTopSections.some((item) => item.id === section.id)
        ? "top"
        : "bottom";
      const slotSections = slot === "top" ? performancesTopSections : performancesBottomSections;
      if (slotSections.length >= 40) return;
      const copy = cloneSectionWithFreshIds(section);
      updatePerformancesSlot(slot, (list) => [
        ...list.slice(0, index + 1),
        copy,
        ...list.slice(index + 1),
      ]);
      setSelectedSectionId(copy.id);
      return;
    }
    if (currentSections.length >= 40) return;
    const copy = cloneSectionWithFreshIds(section);
    updateActiveSections((list) => [...list.slice(0, index + 1), copy, ...list.slice(index + 1)]);
    setSelectedSectionId(copy.id);
  }

  function handleDragEndPerformances(slot: "top" | "bottom", event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const slotSections = slot === "top" ? performancesTopSections : performancesBottomSections;
    const fromIndex = slotSections.findIndex((item) => item.id === active.id);
    const toIndex = slotSections.findIndex((item) => item.id === over.id);
    if (fromIndex !== -1 && toIndex !== -1) {
      handleMovePerformancesSection(slot, fromIndex, toIndex);
    }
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
          onDragEndPerformances={handleDragEndPerformances}
          onDuplicateSection={handleDuplicateSection}
          onInspectSection={setInspectingSectionId}
          onMovePerformancesSection={handleMovePerformancesSection}
          onMoveSection={handleMoveSection}
          onOpenPerformancesSectionGallery={(slot, index) => {
            setSectionGallerySlot(slot);
            setSectionGalleryInsertAt(index);
          }}
          onOpenSectionGallery={(index) => {
            setSectionGallerySlot(null);
            setSectionGalleryInsertAt(index);
          }}
          onTogglePerformancesOnlyWhenNoUpcoming={(checked) => {
            applyDraftChange((current) => ({
              ...current,
              performancesSectionsOnlyWhenNoUpcoming: checked,
            }));
          }}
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
          performancesBottomSections={performancesBottomSections}
          performancesTopSections={performancesTopSections}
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
