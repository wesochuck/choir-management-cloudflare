import {
  normalizedPublicWebsitePages,
  type PublicWebsiteExternalNavLink,
  type PublicWebsitePage,
  type PublicWebsiteSettingsRequest,
} from "@choir/contracts";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";

import {
  externalNavKey,
  pageNavKey,
  sortNavigationByOrder,
  type BuiltInNavKey,
} from "../../../public/publicWebsiteNavigation";

interface BuiltInMeta {
  readonly key: BuiltInNavKey;
  readonly defaultLabel: string;
  readonly defaultHeading: string;
  readonly path: string;
  readonly adminPath: string;
  readonly actionLabel: string;
  readonly auto: boolean;
}

const PERFORMANCES_META: BuiltInMeta = {
  key: "performances",
  defaultLabel: "Performances",
  defaultHeading: "Performances",
  path: "/performances",
  adminPath: "/admin/events",
  actionLabel: "Manage",
  auto: true,
};

const TICKETS_META: BuiltInMeta = {
  key: "tickets",
  defaultLabel: "Tickets",
  defaultHeading: "Tickets",
  path: "/tickets",
  adminPath: "/admin/tickets",
  actionLabel: "Set up",
  auto: false,
};

const DONATIONS_META: BuiltInMeta = {
  key: "donations",
  defaultLabel: "Donate",
  defaultHeading: "Donate",
  path: "/donate",
  adminPath: "/admin/donations",
  actionLabel: "Manage",
  auto: false,
};

const AUDITIONS_META: BuiltInMeta = {
  key: "auditions",
  defaultLabel: "Auditions",
  defaultHeading: "Audition Inquiry",
  path: "/auditions",
  adminPath: "/admin/auditions",
  actionLabel: "Manage",
  auto: false,
};

const BUILT_IN_PAGES: readonly BuiltInMeta[] = [
  PERFORMANCES_META,
  TICKETS_META,
  DONATIONS_META,
  AUDITIONS_META,
];

function isToggleableBuiltInKey(key: BuiltInNavKey): key is "tickets" | "donations" | "auditions" {
  return key === "tickets" || key === "donations" || key === "auditions";
}

type UnifiedMenuRow =
  | { readonly navKey: BuiltInNavKey; readonly kind: "builtin"; readonly meta: BuiltInMeta }
  | { readonly navKey: string; readonly kind: "page"; readonly page: PublicWebsitePage }
  | {
      readonly navKey: string;
      readonly kind: "external";
      readonly link: PublicWebsiteExternalNavLink;
    };

export interface NavigationReadiness {
  readonly publishedPerformanceCount: number;
  readonly ticketedPerformanceCount: number;
}

interface NavigationSettingsTabProps {
  readonly busy: boolean;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly readiness?: NavigationReadiness | undefined;
  readonly onChange: <K extends keyof PublicWebsiteSettingsRequest>(
    key: K,
    value: PublicWebsiteSettingsRequest[K],
  ) => void;
}

function builtInStatus(
  key: BuiltInNavKey,
  readiness: NavigationReadiness | undefined,
): { readonly ready: boolean | null; readonly label: string; readonly note: string } {
  if (!readiness) {
    return { ready: null, label: "", note: "" };
  }
  switch (key) {
    case "performances": {
      const count = readiness.publishedPerformanceCount;
      return count > 0
        ? {
            ready: true,
            label: "Ready",
            note: `${String(count)} published performance${count === 1 ? "" : "s"}`,
          }
        : { ready: false, label: "Needs setup", note: "No published performances yet" };
    }
    case "tickets": {
      const count = readiness.ticketedPerformanceCount;
      return count > 0
        ? {
            ready: true,
            label: "Ready",
            note: `${String(count)} ticketed event${count === 1 ? "" : "s"} open`,
          }
        : { ready: false, label: "Needs setup", note: "No ticketed events open" };
    }
    case "donations":
    case "auditions":
      return { ready: null, label: "", note: "" };
  }
}

function headingPlaceholder(meta: BuiltInMeta): string {
  return meta.key === "donations" || meta.key === "auditions"
    ? "Use existing page heading"
    : meta.defaultHeading;
}

function rowDisplayLabel(row: UnifiedMenuRow, draft: PublicWebsiteSettingsRequest): string {
  if (row.kind === "external") {
    return row.link.label.trim() || "External link";
  }
  if (row.kind === "page") {
    return row.page.navigationLabel ?? row.page.title;
  }
  const labels = draft.pageLabels?.[row.meta.key];
  return labels?.navigationLabel ?? labels?.heading ?? row.meta.defaultLabel;
}

function rowIsShown(row: UnifiedMenuRow, draft: PublicWebsiteSettingsRequest): boolean {
  if (row.kind === "external") return true;
  if (row.kind === "page") return row.page.showInNavigation;
  if (row.meta.auto) return true;
  return isToggleableBuiltInKey(row.meta.key)
    ? draft.enabledNavigation.includes(row.meta.key)
    : true;
}

function rowIsCustomized(row: UnifiedMenuRow, draft: PublicWebsiteSettingsRequest): boolean {
  if (row.kind !== "builtin") return false;
  const labels = draft.pageLabels?.[row.meta.key];
  return Boolean(labels?.heading?.trim() ?? labels?.navigationLabel?.trim());
}

function expandButtonLabel(
  isExpanded: boolean,
  kind: UnifiedMenuRow["kind"],
  customized: boolean,
): string {
  if (isExpanded) return "Done";
  if (kind === "external") return "Edit";
  return customized ? "Edit labels" : "Customize labels";
}

function UnifiedRowDetails({
  row,
  draft,
  onUpdatePageLabel,
  onUpdatePage,
  onUpdateExternalLink,
}: {
  readonly row: UnifiedMenuRow;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly onUpdatePageLabel: (
    key: BuiltInNavKey,
    field: "heading" | "navigationLabel",
    value: string,
  ) => void;
  readonly onUpdatePage: (pageId: string, patch: Partial<PublicWebsitePage>) => void;
  readonly onUpdateExternalLink: (
    linkId: string,
    patch: Partial<PublicWebsiteExternalNavLink>,
  ) => void;
}) {
  if (row.kind === "builtin") {
    const labels = draft.pageLabels?.[row.meta.key];
    return (
      <div className="form-grid">
        <label className="field">
          <span>Page heading</span>
          <input
            maxLength={120}
            onChange={(event) => {
              onUpdatePageLabel(row.meta.key, "heading", event.target.value);
            }}
            placeholder={headingPlaceholder(row.meta)}
            value={labels?.heading ?? ""}
          />
          <span className="field-help">
            Shown at the top of the page. Also used in the menu if Menu label is blank.
          </span>
        </label>
        <label className="field">
          <span>Menu label (optional)</span>
          <input
            maxLength={60}
            onChange={(event) => {
              onUpdatePageLabel(row.meta.key, "navigationLabel", event.target.value);
            }}
            placeholder={labels?.heading ?? row.meta.defaultLabel}
            value={labels?.navigationLabel ?? ""}
          />
          <span className="field-help">
            Shorter text for the header menu. Page URL stays the same.
          </span>
        </label>
      </div>
    );
  }
  if (row.kind === "page") {
    return (
      <div className="form-grid">
        <label className="field">
          <span>Page title</span>
          <input
            maxLength={120}
            onChange={(event) => {
              onUpdatePage(row.page.id, { title: event.target.value });
            }}
            value={row.page.title}
          />
        </label>
        <label className="field">
          <span>Menu label (optional)</span>
          <input
            maxLength={60}
            onChange={(event) => {
              onUpdatePage(row.page.id, {
                navigationLabel: event.target.value.trim() ? event.target.value : undefined,
              });
            }}
            placeholder={row.page.title}
            value={row.page.navigationLabel ?? ""}
          />
        </label>
      </div>
    );
  }
  return (
    <div className="form-grid">
      <label className="field">
        <span>Menu label</span>
        <input
          maxLength={60}
          onChange={(event) => {
            onUpdateExternalLink(row.link.id, { label: event.target.value });
          }}
          placeholder="Merch store"
          value={row.link.label}
        />
      </label>
      <label className="field">
        <span>Web address (https://)</span>
        <input
          onChange={(event) => {
            onUpdateExternalLink(row.link.id, { url: event.target.value });
          }}
          placeholder="https://example.org"
          type="url"
          value={row.link.url}
        />
      </label>
      <label className="checkbox-row">
        <input
          checked={row.link.newTab}
          onChange={(event) => {
            onUpdateExternalLink(row.link.id, { newTab: event.target.checked });
          }}
          type="checkbox"
        />
        Open in a new tab
      </label>
    </div>
  );
}

function StandalonePagesSection({
  busy,
  draft,
  readiness,
  copiedId,
  onCopyLink,
  onUpdatePageLabel,
}: {
  readonly busy: boolean;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly readiness: NavigationReadiness | undefined;
  readonly copiedId: string | null;
  readonly onCopyLink: (id: string, path: string) => void;
  readonly onUpdatePageLabel: (
    key: BuiltInNavKey,
    field: "heading" | "navigationLabel",
    value: string,
  ) => void;
}) {
  return (
    <fieldset className="website-nav-list-group" disabled={busy}>
      <legend>Standalone pages</legend>
      <p className="field-help">
        Check whether each page is ready, customize its heading, or copy its link to paste into your
        main website’s menu. Existing page URLs never change.
      </p>
      <div className="website-nav-list">
        {BUILT_IN_PAGES.map((meta) => {
          const status = builtInStatus(meta.key, readiness);
          return (
            <div className="website-nav-row" key={meta.key}>
              <div className="website-nav-row__top">
                <div className="website-nav-row__identity">
                  <strong>{meta.defaultLabel}</strong>
                  {status.ready === true ? (
                    <span className="website-nav-status website-nav-status--ready">
                      {status.label}
                    </span>
                  ) : status.ready === false ? (
                    <span className="website-nav-status website-nav-status--pending">
                      {status.label}
                    </span>
                  ) : null}
                  {status.note ? (
                    <span className="website-nav-row__note">{status.note}</span>
                  ) : null}
                </div>
                <div className="website-nav-row__links">
                  <a
                    className="website-nav-text-btn"
                    href={meta.path}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    View page
                    <ExternalLink aria-hidden="true" size={12} />
                  </a>
                  <span aria-hidden="true" className="website-nav-row__links-sep">
                    ·
                  </span>
                  <a className="website-nav-text-btn" href={meta.adminPath}>
                    {meta.actionLabel} →
                  </a>
                </div>
              </div>

              <div className="website-nav-standalone-fields">
                <div className="website-nav-path-group">
                  <code className="website-nav-path">{meta.path}</code>
                  <button
                    aria-label={
                      copiedId === meta.key
                        ? `Copied ${meta.defaultLabel} link`
                        : `Copy ${meta.defaultLabel} link`
                    }
                    className={`website-nav-copy-btn${copiedId === meta.key ? " is-copied" : ""}`}
                    onClick={() => {
                      onCopyLink(meta.key, meta.path);
                    }}
                    title={copiedId === meta.key ? "Copied!" : "Copy link"}
                    type="button"
                  >
                    {copiedId === meta.key ? (
                      <Check aria-hidden="true" size={14} />
                    ) : (
                      <Copy aria-hidden="true" size={14} />
                    )}
                  </button>
                </div>
                <label className="field website-nav-standalone-heading">
                  <span>Page heading</span>
                  <input
                    maxLength={120}
                    onChange={(event) => {
                      onUpdatePageLabel(meta.key, "heading", event.target.value);
                    }}
                    placeholder={headingPlaceholder(meta)}
                    value={draft.pageLabels?.[meta.key]?.heading ?? ""}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function VisibilityCell({
  row,
  displayLabel,
  isShown,
  onTogglePage,
  onToggleBuiltIn,
}: {
  readonly row: UnifiedMenuRow;
  readonly displayLabel: string;
  readonly isShown: boolean;
  readonly onTogglePage: (pageId: string, checked: boolean) => void;
  readonly onToggleBuiltIn: (key: "tickets" | "donations" | "auditions", checked: boolean) => void;
}) {
  if (row.kind === "builtin" && row.meta.auto) {
    return (
      <span
        className="website-nav-auto-badge"
        title="Shown automatically once at least one performance is published"
      >
        Auto
      </span>
    );
  }
  if (row.kind === "external") {
    return <span className="website-nav-auto-badge">Always</span>;
  }
  return (
    <label className="website-nav-visibility-toggle">
      <input
        aria-label={`Show ${displayLabel} in header menu`}
        checked={isShown}
        onChange={(event) => {
          if (row.kind === "page") {
            onTogglePage(row.page.id, event.target.checked);
          } else if (isToggleableBuiltInKey(row.meta.key)) {
            onToggleBuiltIn(row.meta.key, event.target.checked);
          }
        }}
        type="checkbox"
      />
      <span>{isShown ? "Shown" : "Hidden"}</span>
    </label>
  );
}

function RowLabelBlock({
  row,
  displayLabel,
  isShown,
  customized,
  status,
}: {
  readonly row: UnifiedMenuRow;
  readonly displayLabel: string;
  readonly isShown: boolean;
  readonly customized: boolean;
  readonly status: {
    readonly ready: boolean | null;
    readonly label: string;
    readonly note: string;
  } | null;
}) {
  return (
    <div className="website-nav-col-item website-nav-row__label-block">
      <div className="website-nav-row__title-line">
        <span className={`website-nav-row__title${isShown ? "" : " is-muted"}`}>
          {displayLabel}
        </span>
        {row.kind === "page" ? (
          <span className="website-nav-kind-badge">Custom page</span>
        ) : row.kind === "external" ? (
          <span className="website-nav-kind-badge">External</span>
        ) : null}
        {customized && row.kind === "builtin" ? (
          <span className="website-nav-row__note">({row.meta.defaultLabel})</span>
        ) : null}
        {status?.ready === false ? (
          <span className="website-nav-status website-nav-status--pending">{status.label}</span>
        ) : null}
      </div>
      {row.kind === "builtin" && status?.ready === false ? (
        <span className="website-nav-row__note">
          {status.note} ·{" "}
          <a className="website-nav-text-btn" href={row.meta.adminPath}>
            {row.meta.actionLabel} →
          </a>
        </span>
      ) : row.kind === "external" ? (
        <span className="website-nav-row__note">{row.link.url}</span>
      ) : null}
    </div>
  );
}

function UnifiedMenuItemRow({
  row,
  index,
  total,
  busy,
  draft,
  readiness,
  isExpanded,
  isDragTarget,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDragEnd,
  onDrop,
  onReorder,
  onToggleExpand,
  onToggleBuiltIn,
  onUpdatePage,
  onUpdatePageLabel,
  onUpdateExternalLink,
  onRemoveExternalLink,
}: {
  readonly row: UnifiedMenuRow;
  readonly index: number;
  readonly total: number;
  readonly busy: boolean;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly readiness: NavigationReadiness | undefined;
  readonly isExpanded: boolean;
  readonly isDragTarget: boolean;
  readonly onDragStart: () => void;
  readonly onDragOver: () => void;
  readonly onDragLeave: () => void;
  readonly onDragEnd: () => void;
  readonly onDrop: () => void;
  readonly onReorder: (from: number, to: number) => void;
  readonly onToggleExpand: () => void;
  readonly onToggleBuiltIn: (key: "tickets" | "donations" | "auditions", checked: boolean) => void;
  readonly onUpdatePage: (pageId: string, patch: Partial<PublicWebsitePage>) => void;
  readonly onUpdatePageLabel: (
    key: BuiltInNavKey,
    field: "heading" | "navigationLabel",
    value: string,
  ) => void;
  readonly onUpdateExternalLink: (
    linkId: string,
    patch: Partial<PublicWebsiteExternalNavLink>,
  ) => void;
  readonly onRemoveExternalLink: (linkId: string) => void;
}) {
  const displayLabel = rowDisplayLabel(row, draft);
  const isShown = rowIsShown(row, draft);
  const customized = rowIsCustomized(row, draft);
  const status = row.kind === "builtin" ? builtInStatus(row.meta.key, readiness) : null;

  return (
    <div
      className={`website-nav-row${isDragTarget ? " is-drag-target" : ""}`}
      draggable={!busy}
      onDragEnd={onDragEnd}
      onDragLeave={onDragLeave}
      onDragOver={(event) => {
        event.preventDefault();
        onDragOver();
      }}
      onDragStart={onDragStart}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
    >
      <div className="website-nav-row__main">
        <div className="website-nav-col-order website-nav-order-controls">
          <span aria-hidden="true" className="website-nav-grip" title="Drag to reorder">
            <GripVertical size={14} />
          </span>
          <button
            aria-label={`Move ${displayLabel} up`}
            className="website-nav-move-btn"
            disabled={busy || index === 0}
            onClick={() => {
              onReorder(index, index - 1);
            }}
            title="Move up"
            type="button"
          >
            <ArrowUp aria-hidden="true" size={12} />
          </button>
          <button
            aria-label={`Move ${displayLabel} down`}
            className="website-nav-move-btn"
            disabled={busy || index === total - 1}
            onClick={() => {
              onReorder(index, index + 1);
            }}
            title="Move down"
            type="button"
          >
            <ArrowDown aria-hidden="true" size={12} />
          </button>
        </div>

        <div className="website-nav-col-visibility">
          <VisibilityCell
            displayLabel={displayLabel}
            isShown={isShown}
            onToggleBuiltIn={onToggleBuiltIn}
            onTogglePage={(pageId, checked) => {
              onUpdatePage(pageId, { showInNavigation: checked });
            }}
            row={row}
          />
        </div>

        <RowLabelBlock
          customized={customized}
          displayLabel={displayLabel}
          isShown={isShown}
          row={row}
          status={status}
        />

        <div className="website-nav-row__actions">
          <button
            className="button button--secondary button--sm"
            onClick={onToggleExpand}
            type="button"
          >
            {expandButtonLabel(isExpanded, row.kind, customized)}
          </button>
          {row.kind === "external" ? (
            <button
              aria-label={`Remove ${displayLabel}`}
              className="button button--secondary button--sm"
              onClick={() => {
                onRemoveExternalLink(row.link.id);
              }}
              type="button"
            >
              <Trash2 aria-hidden="true" size={14} />
            </button>
          ) : null}
        </div>
      </div>

      {isExpanded ? (
        <div className="website-nav-row__details">
          <UnifiedRowDetails
            draft={draft}
            onUpdateExternalLink={onUpdateExternalLink}
            onUpdatePage={onUpdatePage}
            onUpdatePageLabel={onUpdatePageLabel}
            row={row}
          />
        </div>
      ) : null}
    </div>
  );
}

export function NavigationSettingsTab({
  busy,
  draft,
  readiness,
  onChange,
}: NavigationSettingsTabProps) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const hostedHere = draft.showBrandingHeaderFooter;
  const pages = useMemo(() => normalizedPublicWebsitePages(draft), [draft]);
  const externalLinks = useMemo(
    () => draft.externalNavigationLinks ?? [],
    [draft.externalNavigationLinks],
  );

  const rows = useMemo<UnifiedMenuRow[]>(() => {
    const unordered: UnifiedMenuRow[] = [
      { navKey: "performances", kind: "builtin", meta: PERFORMANCES_META },
      ...pages.map((page): UnifiedMenuRow => ({
        navKey: pageNavKey(page.id),
        kind: "page",
        page,
      })),
      { navKey: "tickets", kind: "builtin", meta: TICKETS_META },
      { navKey: "donations", kind: "builtin", meta: DONATIONS_META },
      { navKey: "auditions", kind: "builtin", meta: AUDITIONS_META },
      ...externalLinks.map((link): UnifiedMenuRow => ({
        navKey: externalNavKey(link.id),
        kind: "external",
        link,
      })),
    ];
    return sortNavigationByOrder(unordered, draft.navigationOrder);
  }, [draft.navigationOrder, externalLinks, pages]);

  function toggleBuiltIn(key: "tickets" | "donations" | "auditions", checked: boolean) {
    const next = checked
      ? [...draft.enabledNavigation.filter((item) => item !== key), key]
      : draft.enabledNavigation.filter((item) => item !== key);
    onChange("enabledNavigation", next);
  }

  function updatePage(pageId: string, patch: Partial<PublicWebsitePage>) {
    const basePages = draft.pages ?? pages;
    onChange(
      "pages",
      basePages.map((page) => (page.id === pageId ? { ...page, ...patch } : page)),
    );
  }

  function updatePageLabel(
    key: BuiltInNavKey,
    field: "heading" | "navigationLabel",
    value: string,
  ) {
    onChange("pageLabels", {
      ...draft.pageLabels,
      [key]: {
        ...draft.pageLabels?.[key],
        [field]: value.trim() ? value : undefined,
      },
    });
  }

  function updateExternalLink(linkId: string, patch: Partial<PublicWebsiteExternalNavLink>) {
    onChange(
      "externalNavigationLinks",
      externalLinks.map((link) => (link.id === linkId ? { ...link, ...patch } : link)),
    );
  }

  function removeExternalLink(linkId: string) {
    onChange(
      "externalNavigationLinks",
      externalLinks.filter((link) => link.id !== linkId),
    );
    if (draft.navigationOrder) {
      const removedKey = externalNavKey(linkId);
      onChange(
        "navigationOrder",
        draft.navigationOrder.filter((key) => key !== removedKey),
      );
    }
  }

  function addExternalLink() {
    const id = crypto.randomUUID();
    onChange("externalNavigationLinks", [
      ...externalLinks,
      { id, label: "External link", url: "https://", newTab: true },
    ]);
    const key = externalNavKey(id);
    setExpandedKey(key);
    if (draft.navigationOrder) {
      onChange("navigationOrder", [...draft.navigationOrder, key]);
    }
  }

  function reorderRows(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    if (fromIndex >= rows.length || toIndex >= rows.length) return;
    const next = [...rows];
    const [moved] = next.splice(fromIndex, 1);
    if (!moved) return;
    next.splice(toIndex, 0, moved);
    onChange(
      "navigationOrder",
      next.map((row) => row.navKey),
    );
  }

  function copyPageLink(id: string, path: string) {
    const fullUrl = window.location.origin ? `${window.location.origin}${path}` : path;
    void navigator.clipboard.writeText(fullUrl).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((current) => (current === id ? null : current));
    }, 1600);
  }

  return (
    <div className="form-stack">
      <fieldset className="website-nav-mode" disabled={busy}>
        <legend>Where is your main website hosted?</legend>
        <p className="field-help">
          Choose whether visitors browse your full website here or only visit standalone pages
          linked from another site.
        </p>
        <div className="website-nav-mode__grid">
          <button
            aria-pressed={hostedHere}
            className={`website-nav-mode__card${hostedHere ? " is-selected" : ""}`}
            onClick={() => {
              onChange("showBrandingHeaderFooter", true);
            }}
            type="button"
          >
            <span className="website-nav-mode__title">
              <span aria-hidden="true" className="website-nav-mode__dot" />
              Hosted here
            </span>
            <span className="website-nav-mode__desc">
              Show your header menu on your website and on ticket, donation, and audition pages.
            </span>
          </button>

          <button
            aria-pressed={!hostedHere}
            className={`website-nav-mode__card${!hostedHere ? " is-selected" : ""}`}
            onClick={() => {
              onChange("showBrandingHeaderFooter", false);
            }}
            type="button"
          >
            <span className="website-nav-mode__title">
              <span aria-hidden="true" className="website-nav-mode__dot" />
              Hosted elsewhere
            </span>
            <span className="website-nav-mode__desc">
              Use performances, tickets, donations, and auditions as standalone pages with a
              simplified header (logo, name, and an optional link back to your main site).
            </span>
          </button>
        </div>
      </fieldset>

      {!hostedHere ? (
        <>
          <section className="website-settings-callout">
            <label className="field">
              <span>Your main website address (optional)</span>
              <input
                disabled={busy}
                onChange={(event) => {
                  onChange("externalWebsiteUrl", event.target.value);
                }}
                placeholder="https://yourchoir.org"
                type="url"
                value={draft.externalWebsiteUrl ?? ""}
              />
            </label>
            <p className="field-help">
              Clicking your logo or the “← Back to …” link on standalone pages sends visitors back
              to this address.
            </p>
          </section>

          <StandalonePagesSection
            busy={busy}
            copiedId={copiedId}
            draft={draft}
            onCopyLink={copyPageLink}
            onUpdatePageLabel={updatePageLabel}
            readiness={readiness}
          />
        </>
      ) : (
        <fieldset className="website-nav-list-group" disabled={busy}>
          <div className="website-nav-list-group__header">
            <div>
              <legend>Header menu</legend>
              <p className="field-help">
                The order below is the exact order visitors see in your website header. Drag the
                handle or use ↑ / ↓ to reorder.
              </p>
            </div>
            <button
              className="button button--secondary button--sm"
              disabled={busy || externalLinks.length >= 10}
              onClick={addExternalLink}
              type="button"
            >
              <Plus aria-hidden="true" size={14} />
              <span>Add external link</span>
            </button>
          </div>

          <div className="website-nav-list">
            <div aria-hidden="true" className="website-nav-list__header">
              <span className="website-nav-col-order">Order</span>
              <span className="website-nav-col-visibility">In menu</span>
              <span className="website-nav-col-item">Page or link</span>
            </div>

            {rows.map((row, index) => (
              <UnifiedMenuItemRow
                busy={busy}
                draft={draft}
                index={index}
                isDragTarget={dragOverIndex === index && dragIndex !== index}
                isExpanded={expandedKey === row.navKey}
                key={row.navKey}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onDragLeave={() => {
                  setDragOverIndex((current) => (current === index ? null : current));
                }}
                onDragOver={() => {
                  if (dragOverIndex !== index) setDragOverIndex(index);
                }}
                onDragStart={() => {
                  setDragIndex(index);
                }}
                onDrop={() => {
                  if (dragIndex !== null) reorderRows(dragIndex, index);
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                onRemoveExternalLink={removeExternalLink}
                onReorder={reorderRows}
                onToggleBuiltIn={toggleBuiltIn}
                onToggleExpand={() => {
                  setExpandedKey(expandedKey === row.navKey ? null : row.navKey);
                }}
                onUpdateExternalLink={updateExternalLink}
                onUpdatePage={updatePage}
                onUpdatePageLabel={updatePageLabel}
                readiness={readiness}
                row={row}
                total={rows.length}
              />
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
