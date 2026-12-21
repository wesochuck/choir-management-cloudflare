import type {
  PublicWebsitePage,
  PublicWebsiteSettingsRequest,
  WebsiteButton,
  WebsiteImageCrop,
  WebsiteSection,
} from "@choir/contracts";
import type { ReactNode } from "react";

import { resolveWebsiteButtonHref, type PublicPerformanceItem } from "../publicWebsiteHelpers";

export function cropImageStyle(crop?: WebsiteImageCrop) {
  const x = crop?.x ?? 50;
  const y = crop?.y ?? 50;
  const zoom = crop?.zoom ?? 1;
  const focal = `${String(x)}% ${String(y)}%`;
  return {
    objectPosition: focal,
    ...(zoom > 1 ? { transform: `scale(${String(zoom)})`, transformOrigin: focal } : {}),
  };
}

export interface SectionEditCallbacks {
  readonly renderInlineText: (options: {
    readonly sectionId: string;
    readonly field: string;
    readonly value: string;
    readonly tag: "h1" | "h2" | "h3" | "p";
    readonly placeholder: string;
    readonly multiline?: boolean;
    readonly className?: string;
    readonly textAlign?: "left" | "center" | "right" | undefined;
    readonly onChangeTextAlign?: ((align: "left" | "center" | "right") => void) | undefined;
    readonly onChange: (next: string) => void;
  }) => ReactNode;
  readonly renderRichText: (options: {
    readonly sectionId: string;
    readonly field: string;
    readonly value: string;
    readonly placeholder: string;
    readonly compact?: boolean;
    readonly textAlign?: "left" | "center" | "right" | undefined;
    readonly onChangeTextAlign?: ((align: "left" | "center" | "right") => void) | undefined;
    readonly onChange: (next: string) => void;
  }) => ReactNode;
  readonly renderEditablePhoto: (options: {
    readonly sectionId: string;
    readonly fileId: string | null;
    readonly imageUrl: string | null;
    readonly alt: string;
    readonly crop?: WebsiteImageCrop | undefined;
    readonly label: string;
    readonly aspectClass?: string;
    readonly defaultContent: ReactNode;
  }) => ReactNode;
  readonly renderEditableButton: (options: {
    readonly sectionId: string;
    readonly button: WebsiteButton;
  }) => ReactNode;
  readonly renderAddButton?: ((sectionId: string) => ReactNode) | undefined;
  readonly renderGalleryItemControls?:
    | ((options: {
        readonly sectionId: string;
        readonly itemId: string;
        readonly index: number;
        readonly total: number;
        readonly imageUrl: string | null;
        readonly crop?: WebsiteImageCrop | undefined;
        readonly onMove: (toIndex: number) => void;
        readonly onRemove: () => void;
      }) => ReactNode)
    | undefined;
  readonly onEditSection?: ((section: WebsiteSection) => void) | undefined;
  readonly onUpdateSection: (
    sectionId: string,
    updater: (section: WebsiteSection) => WebsiteSection,
  ) => void;
}

export interface PublicWebsiteSectionRendererProps {
  readonly section: WebsiteSection;
  readonly settings: PublicWebsiteSettingsRequest;
  readonly organizationName: string;
  readonly performances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly onNavigateInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly editMode?: boolean;
  readonly edit?: SectionEditCallbacks | undefined;
}

export interface SharedSectionContext {
  readonly settings: PublicWebsiteSettingsRequest;
  readonly pages: readonly PublicWebsitePage[];
  readonly organizationName: string;
  readonly performances: readonly PublicPerformanceItem[];
  readonly upcoming: readonly PublicPerformanceItem[];
  readonly past: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly resolveMediaUrl: (fileId: string) => string | null;
  readonly onNavigateInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly editMode: boolean;
  readonly edit?: SectionEditCallbacks | undefined;
}

export function PublicActionLink({
  button,
  pages,
  performances,
  onNavigateInternal,
  editMode,
  onEditButton,
}: {
  readonly button: WebsiteButton;
  readonly pages: readonly PublicWebsitePage[];
  readonly performances: readonly PublicPerformanceItem[];
  readonly onNavigateInternal?: ((href: string, pageId?: string) => void) | undefined;
  readonly editMode?: boolean;
  readonly onEditButton?: (() => void) | undefined;
}) {
  const variantClass =
    button.style === "secondary"
      ? "button button--secondary public-site-btn--secondary"
      : "button button--primary public-site-btn--primary";
  if (editMode && onEditButton) {
    return (
      <button
        className={`${variantClass} public-site-btn--editable`}
        onClick={(event) => {
          event.stopPropagation();
          onEditButton();
        }}
        type="button"
      >
        {button.label}
      </button>
    );
  }
  const resolved = resolveWebsiteButtonHref(button.destination, pages, performances);
  if (!resolved) return <span className={variantClass}>{button.label}</span>;
  return (
    <a
      className={variantClass}
      href={resolved.href}
      rel={resolved.newTab ? "noopener noreferrer" : undefined}
      target={resolved.newTab ? "_blank" : undefined}
      onClick={
        !resolved.external && !resolved.newTab && onNavigateInternal
          ? (event) => {
              event.preventDefault();
              onNavigateInternal(resolved.href, resolved.internalPageId);
            }
          : undefined
      }
    >
      {button.label}
    </a>
  );
}

export function renderSectionButton(
  sectionId: string,
  button: WebsiteButton,
  ctx: SharedSectionContext,
) {
  if (ctx.editMode && ctx.edit) {
    return ctx.edit.renderEditableButton({ sectionId, button });
  }
  return (
    <PublicActionLink
      button={button}
      onNavigateInternal={ctx.onNavigateInternal}
      pages={ctx.pages}
      performances={ctx.performances}
    />
  );
}
