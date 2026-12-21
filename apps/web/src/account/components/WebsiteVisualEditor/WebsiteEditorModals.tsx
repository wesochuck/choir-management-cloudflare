import type {
  PublicWebsiteDocument,
  PublicWebsitePage,
  PublicWebsiteSettings,
  PublicWebsiteSettingsRequest,
  WebsiteButton,
  WebsiteImageCrop,
  WebsiteSection,
} from "@choir/contracts";
import { RefreshCw } from "lucide-react";
import { type ChangeEvent, useState } from "react";

import type { PublicPerformanceItem } from "../../../public/publicWebsiteHelpers";
import { ButtonEditorDialog } from "./ButtonEditorDialog";
import { BUILT_IN_PAGE_INFO, type BuiltInEditorPageId } from "./draftState";
import {
  AddPageDialog,
  AltTextDialog,
  PublishConfirmDialog,
  RelabelBuiltInPageDialog,
  RenamePageDialog,
} from "./PageModals";
import { PhotoCropDialog } from "./PhotoCropDialog";
import type { SectionCatalogId } from "./sectionCatalog";
import { SectionGalleryDialog } from "./SectionGalleryDialog";
import { SectionInspectorDialog } from "./SectionInspectorDialog";
import type { PublicationVerificationStatus } from "./WebsiteEditorChrome";
import { WebsiteSettingsDialog, type WebsiteSettingsTab } from "./WebsiteSettingsDialog";

export interface EditorModalsProps {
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

export function WebsiteEditorModals(props: EditorModalsProps) {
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

export function WebsiteStudioAlerts({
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
