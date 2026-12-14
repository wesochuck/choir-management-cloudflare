import { useHomepageSchedule } from "./components/HomepageOptions";
import "../styles/components/website-editor.css";
import { websiteContentImageIds } from "@choir/domain";
import { PublicWebsitePagesEditor } from "./components/PublicWebsitePagesEditor";
import {
  publicWebsiteSettingsRequestSchema,
  normalizedPublicWebsitePages,
  type PublicWebsiteSettings,
  type PublicWebsiteSettingsRequest,
} from "@choir/contracts";
import { Tabs, TabsContent, TabsList, TabsTrigger, useConfirmation } from "@choir/ui";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";

import {
  AuthApiError,
  deletePrivateOrganizationFile,
  getOrganizationPublicWebsiteSettings,
  getPublishedOrganizationProjection,
  publishOrganizationPublicWebsite,
  updateOrganizationPublicWebsiteSettings,
  uploadPrivateOrganizationFile,
} from "../api";
import { useOptionalSaveCoordinator, useSaveRegistration } from "../persistence";
import {
  AppearanceTabContent,
  HomeTabContent,
  NavigationTabContent,
} from "./components/PublicWebsiteEditorTabs";
import { FooterTabContent } from "./components/PublicWebsiteFooterEditor";
import { PublicWebsitePreview } from "./components/PublicWebsitePreview";
import { PublicWebsiteDocumentsEditor } from "./components/PublicWebsiteDocumentsEditor";

type LoadState =
  | { readonly status: "error" }
  | { readonly status: "loading" }
  | { readonly settings: PublicWebsiteSettings; readonly status: "ready" };

type EditorTab = "appearance" | "pages" | "navigation" | "footer" | "documents" | "tracking";
type PublicationVerificationStatus =
  "confirmed" | "idle" | "publishing" | "uncertain" | "verifying";

function requestFrom(settings: PublicWebsiteSettings): PublicWebsiteSettingsRequest {
  return {
    pages: normalizedPublicWebsitePages(settings),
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
    homepage: settings.homepage,
    heroFileId: settings.heroFileId,
    heroPosition: settings.heroPosition ?? { x: 50, y: 50 },
    heroHeadline: settings.heroHeadline,
    heroSubtitle: settings.heroSubtitle,
    historyText: settings.historyText,
    logoFileId: settings.logoFileId,
    showBrandingHeaderFooter: settings.showBrandingHeaderFooter,
  };
}

function customWebsiteSettingsChanged(
  draft: PublicWebsiteSettingsRequest,
  saved: PublicWebsiteSettingsRequest,
): boolean {
  return (
    JSON.stringify(draft.pages) !== JSON.stringify(saved.pages) ||
    heroSettingsChanged(draft, saved) ||
    JSON.stringify(draft.pageLabels) !== JSON.stringify(saved.pageLabels) ||
    draft.googleAdsConversionLabel !== saved.googleAdsConversionLabel ||
    draft.googleAdsTagId !== saved.googleAdsTagId ||
    draft.footerText !== saved.footerText ||
    JSON.stringify(draft.footerEmbeds) !== JSON.stringify(saved.footerEmbeds)
  );
}

function heroSettingsChanged(
  draft: PublicWebsiteSettingsRequest,
  saved: PublicWebsiteSettingsRequest,
): boolean {
  return (
    JSON.stringify(draft.homepage) !== JSON.stringify(saved.homepage) ||
    draft.heroFileId !== saved.heroFileId ||
    JSON.stringify(draft.heroPosition) !== JSON.stringify(saved.heroPosition)
  );
}

function settingsValidationError(
  draft: PublicWebsiteSettingsRequest,
  heroFile: File | null,
  logoFile: File | null,
): string | null {
  const result = publicWebsiteSettingsRequestSchema.safeParse(draft);
  if (!result.success) return result.error.issues[0]?.message ?? "Check the website settings.";
  return validateImage(heroFile) ?? validateImage(logoFile);
}

function isWebsiteDraftDirty(
  loadState: LoadState,
  draft: PublicWebsiteSettingsRequest | null,
  heroFile: File | null,
  logoFile: File | null,
): boolean {
  if (loadState.status !== "ready" || !draft) return false;
  if (heroFile !== null || logoFile !== null) return true;
  const saved = requestFrom(loadState.settings);
  return (
    customWebsiteSettingsChanged(draft, saved) ||
    draft.aboutUsText !== saved.aboutUsText ||
    draft.bodyFont !== saved.bodyFont ||
    draft.contactEmail !== saved.contactEmail ||
    draft.headerFont !== saved.headerFont ||
    draft.heroHeadline !== saved.heroHeadline ||
    draft.heroSubtitle !== saved.heroSubtitle ||
    draft.historyText !== saved.historyText ||
    draft.showBrandingHeaderFooter !== saved.showBrandingHeaderFooter ||
    draft.enabledNavigation.length !== saved.enabledNavigation.length ||
    draft.enabledNavigation.some((item) => !saved.enabledNavigation.includes(item))
  );
}

function draftImageUrl(fileId: string | null | undefined, blobUrl: string | null) {
  return blobUrl ?? (fileId ? `/api/organization/files/${fileId}` : null);
}

function draftPages(draft: PublicWebsiteSettingsRequest) {
  return draft.pages ?? [];
}

function savedPageIds(settings: PublicWebsiteSettings) {
  return new Set(normalizedPublicWebsitePages(settings).map((page) => page.id));
}

function errorMessage(error: unknown): string {
  return error instanceof AuthApiError
    ? error.message
    : "The public website could not be updated. Please try again.";
}

function validateImage(file: File | null): string | null {
  if (!file) return null;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "Choose a JPEG, PNG, or WebP image.";
  }
  return file.size <= 5 * 1024 * 1024 ? null : "Public images must be 5 MB or smaller.";
}

function WebsitePublicationState({
  settings,
  verificationStatus,
  verifiedVersion,
}: {
  readonly settings: PublicWebsiteSettings;
  readonly verificationStatus: PublicationVerificationStatus;
  readonly verifiedVersion: number | null;
}) {
  const confirmed =
    verificationStatus === "confirmed" && verifiedVersion === settings.publicationVersion;
  return (
    <p className="field-help" aria-label="Publication state" role="status">
      {verificationStatus === "publishing"
        ? "Publishing…"
        : verificationStatus === "verifying"
          ? "Verifying publication…"
          : confirmed
            ? `Live · Published ${settings.publishedAt ? new Date(settings.publishedAt).toLocaleDateString() : ""}`
            : settings.publicationVersion === 0
              ? "Not published"
              : "Publication verification pending"}
    </p>
  );
}

function PublicWebsiteActions({
  busy,
  dirty,
  onPublish,
  onRetryVerification,
  onSave,
  publicationVersion,
  verificationStatus,
}: {
  readonly busy: boolean;
  readonly dirty: boolean;
  readonly onPublish: () => void;
  readonly onRetryVerification: () => void;
  readonly onSave?: (() => void) | undefined;
  readonly publicationVersion: number;
  readonly verificationStatus: PublicationVerificationStatus;
}) {
  return (
    <div className="form-actions">
      {onSave ? (
        <button className="button button--secondary" disabled={busy} onClick={onSave} type="button">
          Save draft
        </button>
      ) : null}
      <button
        aria-describedby={dirty ? "publish-dirty-hint" : undefined}
        className="button button--primary"
        disabled={busy || dirty}
        onClick={onPublish}
        title={dirty ? "Save your draft before publishing" : undefined}
        type="button"
      >
        {verificationStatus === "publishing"
          ? "Publishing…"
          : verificationStatus === "verifying"
            ? "Verifying…"
            : "Publish saved draft"}
      </button>
      {verificationStatus === "uncertain" ||
      (verificationStatus === "idle" && publicationVersion > 0) ? (
        <button
          className="button button--secondary"
          disabled={busy}
          onClick={onRetryVerification}
          type="button"
        >
          Retry verification
        </button>
      ) : null}
      {publicationVersion > 0 ? (
        <a className="button button--secondary" href="/" rel="noopener noreferrer" target="_blank">
          View live website
        </a>
      ) : null}
      {dirty ? (
        <span className="field-help" id="publish-dirty-hint">
          Save your draft before publishing.
        </span>
      ) : null}
    </div>
  );
}

interface WebsiteEditorNoticesProps {
  readonly error: string | null;
  readonly success: string | null;
  readonly verificationError: string | null;
}

function WebsiteEditorNotices({ error, success, verificationError }: WebsiteEditorNoticesProps) {
  return (
    <>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {verificationError ? (
        <div className="notice notice--warning" role="alert">
          <p>{verificationError}</p>
        </div>
      ) : null}
      {success ? (
        <p className="notice notice--success" role="status">
          {success}
        </p>
      ) : null}
    </>
  );
}

interface WebsiteEditorViewToggleProps {
  readonly previewVisible?: boolean;
  readonly mobileView: "edit" | "preview";
  readonly onToggle: (view: "edit" | "preview") => void;
}

function WebsiteEditorViewToggle({
  mobileView,
  onToggle,
  previewVisible = true,
}: WebsiteEditorViewToggleProps) {
  if (!previewVisible) return null;
  return (
    <div
      aria-label="Editor view mode"
      className="segmented-control website-editor-view-toggle"
      role="group"
    >
      <button
        aria-pressed={mobileView === "edit"}
        className={`button button--sm ${mobileView === "edit" ? "button--primary" : "button--secondary"}`}
        onClick={() => {
          onToggle("edit");
        }}
        type="button"
      >
        Edit
      </button>
      <button
        aria-pressed={mobileView === "preview"}
        className={`button button--sm ${mobileView === "preview" ? "button--primary" : "button--secondary"}`}
        onClick={() => {
          onToggle("preview");
        }}
        type="button"
      >
        Preview
      </button>
    </div>
  );
}

function editorLayoutClass(
  mobileView: "edit" | "preview",
  documents: boolean,
  previewVisible: boolean,
) {
  return `website-editor-layout website-editor-layout--${mobileView}${documents || !previewVisible ? " website-editor-layout--full" : ""}`;
}
function RestoreWebsitePreview({
  visible,
  documents,
  onShow,
  buttonRef,
  previewId,
}: {
  readonly visible: boolean;
  readonly documents: boolean;
  readonly onShow: () => void;
  readonly buttonRef: React.RefObject<HTMLButtonElement | null>;
  readonly previewId: string;
}) {
  if (visible || documents) return null;
  return (
    <div className="website-preview-restore">
      <button
        type="button"
        className="button button--secondary button--sm"
        onClick={onShow}
        ref={buttonRef}
        aria-expanded={false}
        aria-controls={previewId}
      >
        Show preview
      </button>
    </div>
  );
}

function WebsiteEditorTabList({ canManageTracking }: { readonly canManageTracking: boolean }) {
  return (
    <TabsList aria-label="Public website sections" as="nav" className="ticketing-tabs">
      <TabsTrigger value="pages">Pages</TabsTrigger>
      <TabsTrigger value="appearance">Appearance</TabsTrigger>
      <TabsTrigger value="navigation">Labels &amp; navigation</TabsTrigger>
      {canManageTracking ? <TabsTrigger value="tracking">Tracking</TabsTrigger> : null}
      <TabsTrigger value="footer">Footer</TabsTrigger>
      <TabsTrigger value="documents">Documents</TabsTrigger>
    </TabsList>
  );
}

export function PublicWebsiteManager({
  enabled,
  canManageTracking = true,
}: {
  readonly enabled: boolean;
  readonly canManageTracking?: boolean;
}) {
  const { confirm, confirmationDialog } = useConfirmation();
  const coordinator = useOptionalSaveCoordinator();
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [draft, setDraft] = useState<PublicWebsiteSettingsRequest | null>(null);
  const schedule = useHomepageSchedule(draft?.homepage?.featuredId);
  const [previewVisible, setPreviewVisible] = useState(true);
  const previewId = useId();
  const previewRef = useRef<HTMLElement | null>(null);
  const restorePreviewRef = useRef<HTMLButtonElement | null>(null);
  const [activeTab, setActiveTab] = useState<EditorTab>("pages");
  const [previewPage, setPreviewPage] = useState<string>("home");
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [heroFile, setHeroFile] = useState<File | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [heroBlobUrl, setHeroBlobUrl] = useState<string | null>(null);
  const [logoBlobUrl, setLogoBlobUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [verificationStatus, setVerificationStatus] =
    useState<PublicationVerificationStatus>("idle");
  const [verifiedVersion, setVerifiedVersion] = useState<number | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const [manualSlugs, setManualSlugs] = useState<ReadonlySet<string>>(new Set());
  const draftRevisionRef = useRef(0);
  const aboutUsRef = useRef<HTMLTextAreaElement | null>(null);

  const heroPreviewUrl = draftImageUrl(draft?.heroFileId, heroBlobUrl);
  const logoPreviewUrl = draftImageUrl(draft?.logoFileId, logoBlobUrl);

  useEffect(() => {
    return () => {
      if (heroBlobUrl) URL.revokeObjectURL(heroBlobUrl);
      if (logoBlobUrl) URL.revokeObjectURL(logoBlobUrl);
    };
  }, [heroBlobUrl, logoBlobUrl]);

  function handleHeroFileSelect(file: File | null) {
    setHeroFile(file);
    setHeroBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  function handleLogoFileSelect(file: File | null) {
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
        setDraft((current) => current ?? requestFrom(settings));
      })
      .catch((failure: unknown) => {
        if (!(failure instanceof DOMException && failure.name === "AbortError")) {
          setLoadState({ status: "error" });
        }
      });
    return () => {
      controller.abort();
    };
  }, [enabled]);

  function change<K extends keyof PublicWebsiteSettingsRequest>(
    key: K,
    value: PublicWebsiteSettingsRequest[K],
  ) {
    draftRevisionRef.current += 1;
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setSuccess(null);
    setVerificationError(null);
  }

  function hidePreview() {
    setPreviewVisible(false);
    setMobileView("edit");
    requestAnimationFrame(() => {
      restorePreviewRef.current?.focus();
    });
  }
  function showPreview() {
    setPreviewVisible(true);
    setMobileView("preview");
    requestAnimationFrame(() => {
      previewRef.current?.focus();
    });
  }

  function handleTabChange(tab: EditorTab) {
    setActiveTab(tab);
  }

  async function save() {
    if (!draft || loadState.status !== "ready") return false;
    const imageError = settingsValidationError(draft, heroFile, logoFile);
    if (imageError) {
      setError(imageError);
      return false;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    const uploadedIds: string[] = [];
    const saveRevision = draftRevisionRef.current;
    const draftSnapshot = draft;
    const heroFileSnapshot = heroFile;
    const logoFileSnapshot = logoFile;
    try {
      const [heroUpload, logoUpload] = await Promise.all([
        heroFileSnapshot
          ? uploadPrivateOrganizationFile(heroFileSnapshot, heroFileSnapshot.name, "website")
          : null,
        logoFileSnapshot
          ? uploadPrivateOrganizationFile(logoFileSnapshot, logoFileSnapshot.name, "website")
          : null,
      ]);
      if (heroUpload) uploadedIds.push(heroUpload.id);
      if (logoUpload) uploadedIds.push(logoUpload.id);
      const next = {
        ...draftSnapshot,
        heroFileId: heroUpload?.id ?? draftSnapshot.heroFileId,
        logoFileId: logoUpload?.id ?? draftSnapshot.logoFileId,
      };
      const saved = await updateOrganizationPublicWebsiteSettings(next);
      const retainedImageIds = new Set(websiteContentImageIds(saved));
      const oldIds = [loadState.settings.heroFileId, loadState.settings.logoFileId].filter(
        (fileId): fileId is string =>
          fileId !== null &&
          fileId !== saved.heroFileId &&
          fileId !== saved.logoFileId &&
          !retainedImageIds.has(fileId),
      );
      await Promise.all(
        oldIds.map((fileId) => deletePrivateOrganizationFile(fileId, "website")),
      ).catch(() => undefined);
      setLoadState({ settings: saved, status: "ready" });
      if (draftRevisionRef.current === saveRevision) {
        setDraft(requestFrom(saved));
        handleHeroFileSelect(null);
        handleLogoFileSelect(null);
        setSuccess("Public website draft saved. Publish when it is ready for visitors.");
      } else {
        setDraft((current) =>
          current
            ? {
                ...current,
                expectedDraftRevision: saved.draftRevision ?? 0,
                heroFileId:
                  current.heroFileId === draftSnapshot.heroFileId
                    ? saved.heroFileId
                    : current.heroFileId,
                logoFileId:
                  current.logoFileId === draftSnapshot.logoFileId
                    ? saved.logoFileId
                    : current.logoFileId,
              }
            : current,
        );
        setSuccess("Draft saved; newer edits remain unsaved.");
      }
    } catch (failure: unknown) {
      await Promise.all(
        uploadedIds.map((fileId) => deletePrivateOrganizationFile(fileId, "website")),
      ).catch(() => undefined);
      setError(errorMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
    return true;
  }

  async function verifyPublication(targetVersion: number) {
    setVerificationStatus("verifying");
    setVerificationError(null);
    try {
      const projection = await getPublishedOrganizationProjection(undefined, {
        bypassCache: true,
      });
      if (projection?.version === targetVersion) {
        setVerificationStatus("confirmed");
        setVerifiedVersion(targetVersion);
        setSuccess(`Version ${String(targetVersion)} is live.`);
      } else {
        setVerificationStatus("uncertain");
        setVerificationError(
          `Publication completed, but public verification timed out or returned version ${String(projection?.version ?? "unknown")}. Visitors may see updates shortly.`,
        );
      }
    } catch {
      setVerificationStatus("uncertain");
      setVerificationError(
        "Publication completed, but public verification could not be confirmed. Check your connection or retry verification.",
      );
    }
  }

  async function publish() {
    if (dirty) {
      setError("Please save your draft edits before publishing.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    setVerificationStatus("publishing");
    setVerificationError(null);
    try {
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
    setError(null);
    try {
      await verifyPublication(loadState.settings.publicationVersion);
    } finally {
      setBusy(false);
    }
  }

  const dirty = isWebsiteDraftDirty(loadState, draft, heroFile, logoFile);
  async function openDocuments(): Promise<boolean> {
    if (
      dirty &&
      !(await confirm({
        title: "Open website documents?",
        description:
          "Your unsaved page text will be kept in this draft. Document changes take effect immediately and are independent of website publication.",
        confirmLabel: "Open Documents",
      }))
    )
      return false;
    handleTabChange("documents");
    return true;
  }
  const isDocumentsTab = activeTab === "documents";
  const fallbackSave = coordinator
    ? undefined
    : () => {
        void save();
      };

  useSaveRegistration({
    busy,
    dirty,
    discard: () => {
      if (loadState.status === "ready") {
        setDraft(requestFrom(loadState.settings));
        handleHeroFileSelect(null);
        handleLogoFileSelect(null);
        setError(null);
      }
    },
    id: "organization-public-website-settings",
    resourceKey: "organization-public-website-settings",
    saveLabel: "Save draft",
    save,
  });

  if (!enabled) return null;
  if (loadState.status === "loading") {
    return <p className="notice notice--info">Loading public website settings…</p>;
  }
  if (loadState.status === "error" || !draft) {
    return (
      <p className="notice notice--error" role="alert">
        Public website settings could not be loaded.
      </p>
    );
  }

  return (
    <div className="settings-stack">
      {confirmationDialog}
      <WebsitePublicationState
        settings={loadState.settings}
        verificationStatus={verificationStatus}
        verifiedVersion={verifiedVersion}
      />

      <Tabs onValueChange={handleTabChange} value={activeTab}>
        <WebsiteEditorTabList canManageTracking={canManageTracking} />

        {!isDocumentsTab ? (
          <WebsiteEditorViewToggle
            mobileView={mobileView}
            onToggle={setMobileView}
            previewVisible={previewVisible}
          />
        ) : null}

        <RestoreWebsitePreview
          visible={previewVisible}
          documents={isDocumentsTab}
          onShow={showPreview}
          buttonRef={restorePreviewRef}
          previewId={previewId}
        />
        <div className={editorLayoutClass(mobileView, isDocumentsTab, previewVisible)}>
          <section aria-label="Website editor" className="website-editor-controls">
            <WebsiteEditorNotices
              error={error}
              success={success}
              verificationError={verificationError}
            />

            <TabsContent value="pages">
              <PublicWebsitePagesEditor
                manualSlugs={manualSlugs}
                onManualSlugEdit={(id) => {
                  setManualSlugs((current) => new Set([...current, id]));
                }}
                pages={draftPages(draft)}
                savedIds={savedPageIds(loadState.settings)}
                selectedId={previewPage}
                onSelect={setPreviewPage}
                onChange={(pages) => {
                  change("pages", pages);
                }}
                onManageDocuments={openDocuments}
                busy={busy}
                home={
                  <HomeTabContent
                    schedule={schedule}
                    onManageDocuments={openDocuments}
                    aboutUsRef={aboutUsRef}
                    busy={busy}
                    draft={draft}
                    heroImageUrl={heroPreviewUrl}
                    onChange={change}
                    onHeroFileChange={(event: ChangeEvent<HTMLInputElement>) => {
                      const file = event.target.files?.[0] ?? null;
                      handleHeroFileSelect(file);
                      change("heroPosition", { x: 50, y: 50 });
                    }}
                    onRemoveHeroImage={() => {
                      handleHeroFileSelect(null);
                      change("heroFileId", null);
                    }}
                  />
                }
              />
            </TabsContent>

            <TabsContent value="appearance">
              <AppearanceTabContent
                busy={busy}
                draft={draft}
                logoImageUrl={logoPreviewUrl}
                onChange={change}
                onLogoFileChange={(event: ChangeEvent<HTMLInputElement>) => {
                  const file = event.target.files?.[0] ?? null;
                  handleLogoFileSelect(file);
                }}
                onRemoveLogo={() => {
                  handleLogoFileSelect(null);
                  change("logoFileId", null);
                }}
              />
            </TabsContent>

            {canManageTracking ? (
              <TabsContent value="tracking">
                <section className="surface-card">
                  <h2>Google Ads tracking</h2>
                  <label className="field">
                    <span>Google Ads tag ID</span>
                    <input
                      disabled={busy}
                      value={draft.googleAdsTagId ?? ""}
                      placeholder="AW-123456789"
                      maxLength={32}
                      onChange={(event) => {
                        change("googleAdsTagId", event.target.value);
                      }}
                      aria-describedby="google-ads-help"
                    />
                  </label>
                  <label className="field">
                    <span>Ticket purchase conversion label (optional)</span>
                    <input
                      disabled={busy}
                      value={draft.googleAdsConversionLabel ?? ""}
                      maxLength={100}
                      onChange={(event) => {
                        change("googleAdsConversionLabel", event.target.value);
                      }}
                    />
                  </label>
                  <p id="google-ads-help">
                    Enter your AW- ID, then save and publish to enable Google Ads on public website
                    pages and ticket pages. Leave blank and publish to disable. Add a conversion
                    label to report confirmed ticket purchases, including bundles. Preview, account,
                    and recovery pages are excluded.
                  </p>
                </section>
              </TabsContent>
            ) : null}
            <TabsContent value="footer">
              <FooterTabContent busy={busy} draft={draft} onChange={change} />
            </TabsContent>

            <TabsContent value="navigation">
              <NavigationTabContent busy={busy} draft={draft} onChange={change} />
            </TabsContent>

            <TabsContent value="documents">
              <PublicWebsiteDocumentsEditor />
            </TabsContent>

            {!isDocumentsTab ? (
              <PublicWebsiteActions
                busy={busy}
                dirty={dirty}
                onPublish={() => {
                  void publish();
                }}
                onRetryVerification={() => {
                  void retryVerification();
                }}
                onSave={fallbackSave}
                publicationVersion={loadState.settings.publicationVersion}
                verificationStatus={verificationStatus}
              />
            ) : null}
          </section>

          {!isDocumentsTab ? (
            <PublicWebsitePreview
              schedule={schedule.payload}
              visible={previewVisible}
              id={previewId}
              previewRef={previewRef}
              onHidePreview={hidePreview}
              draft={draft}
              heroImageUrl={heroPreviewUrl}
              logoImageUrl={logoPreviewUrl}
              onPageChange={setPreviewPage}
              onViewportChange={setPreviewViewport}
              organizationName={loadState.settings.organizationName}
              page={previewPage}
              viewport={previewViewport}
            />
          ) : null}
        </div>
      </Tabs>
    </div>
  );
}
