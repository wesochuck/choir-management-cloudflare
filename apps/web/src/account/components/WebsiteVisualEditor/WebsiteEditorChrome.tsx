import type { PublicWebsitePage, PublicWebsiteSettingsRequest } from "@choir/contracts";
import { DropdownMenu } from "@choir/ui";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  EyeOff,
  FileText,
  Heart,
  Home,
  Lock,
  Menu,
  Mic,
  Monitor,
  MoreHorizontal,
  Plus,
  Redo2,
  Settings,
  Smartphone,
  Ticket,
  Undo2,
  X,
} from "lucide-react";

import { publicPageNavigationLabel } from "../../../public/publicPageLabels";

type BuiltInEditorPageId = "performances" | "tickets" | "donations" | "auditions";

export type AutosaveState = "idle" | "saving" | "saved" | "error" | "conflict";
export type PublicationVerificationStatus =
  "confirmed" | "idle" | "publishing" | "uncertain" | "verifying";

function TopbarStatus({
  statusText,
  autosaveState,
  busy,
  canRevertToPublished,
  onRevertToPublished,
  onRetrySave,
  onReloadDraft,
}: {
  readonly statusText: string;
  readonly autosaveState: AutosaveState;
  readonly busy: boolean;
  readonly canRevertToPublished: boolean;
  readonly onRevertToPublished: () => void;
  readonly onRetrySave: () => void;
  readonly onReloadDraft: () => void;
}) {
  return (
    <div aria-live="polite" className="website-studio__status" role="status">
      {statusText === "Published" ? (
        <CheckCircle2 aria-hidden="true" className="website-studio__status-ok" size={15} />
      ) : null}
      <span>{statusText}</span>
      {canRevertToPublished ? (
        <button
          className="website-studio__retry-link"
          disabled={busy}
          onClick={onRevertToPublished}
          type="button"
        >
          Revert to published
        </button>
      ) : null}
      {autosaveState === "error" ? (
        <button className="website-studio__retry-link" onClick={onRetrySave} type="button">
          Retry
        </button>
      ) : null}
      {autosaveState === "conflict" ? (
        <button className="website-studio__retry-link" onClick={onReloadDraft} type="button">
          Reload
        </button>
      ) : null}
    </div>
  );
}

function PreviewViewportSwitch({
  viewport,
  onViewportChange,
}: {
  readonly viewport: "desktop" | "mobile";
  readonly onViewportChange: (viewport: "desktop" | "mobile") => void;
}) {
  return (
    <div aria-label="Preview screen size" className="website-studio__viewport-group" role="group">
      <button
        aria-label="Desktop preview"
        aria-pressed={viewport === "desktop"}
        className={`website-studio__icon-btn${viewport === "desktop" ? " is-active" : ""}`}
        onClick={() => {
          onViewportChange("desktop");
        }}
        title="Desktop preview"
        type="button"
      >
        <Monitor aria-hidden="true" size={17} />
      </button>
      <button
        aria-label="Mobile preview"
        aria-pressed={viewport === "mobile"}
        className={`website-studio__icon-btn${viewport === "mobile" ? " is-active" : ""}`}
        onClick={() => {
          onViewportChange("mobile");
        }}
        title="Mobile preview"
        type="button"
      >
        <Smartphone aria-hidden="true" size={17} />
      </button>
    </div>
  );
}

function WebsiteModePill({
  hostedHere,
  onClick,
}: {
  readonly hostedHere: boolean | undefined;
  readonly onClick: (() => void) | undefined;
}) {
  if (!onClick || hostedHere === undefined) return null;
  return (
    <button
      className={`website-studio__mode-pill${hostedHere ? "" : " is-standalone"}`}
      onClick={onClick}
      title="Change website hosting mode or navigation settings"
      type="button"
    >
      {hostedHere ? "Full website" : "Standalone pages"}
    </button>
  );
}

export function WebsiteEditorTopbar({
  previewMode,
  mobilePagesOpen,
  onToggleMobilePages,
  canBackToDashboard,
  onBackClick,
  hostedHere,
  onOpenNavigationSettings,
  busy,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  statusText,
  autosaveState,
  canRevertToPublished,
  onRevertToPublished,
  onRetrySave,
  onReloadDraft,
  viewport,
  onViewportChange,
  onTogglePreview,
  verificationStatus,
  onOpenPublish,
}: {
  readonly previewMode: boolean;
  readonly mobilePagesOpen: boolean;
  readonly onToggleMobilePages: () => void;
  readonly canBackToDashboard: boolean;
  readonly onBackClick: () => void;
  readonly hostedHere?: boolean | undefined;
  readonly onOpenNavigationSettings?: (() => void) | undefined;
  readonly busy: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly statusText: string;
  readonly autosaveState: AutosaveState;
  readonly canRevertToPublished: boolean;
  readonly onRevertToPublished: () => void;
  readonly onRetrySave: () => void;
  readonly onReloadDraft: () => void;
  readonly viewport: "desktop" | "mobile";
  readonly onViewportChange: (viewport: "desktop" | "mobile") => void;
  readonly onTogglePreview: () => void;
  readonly verificationStatus: PublicationVerificationStatus;
  readonly onOpenPublish: () => void;
}) {
  const publishLabel =
    verificationStatus === "publishing"
      ? "Publishing…"
      : verificationStatus === "verifying"
        ? "Checking your website…"
        : "Publish changes";

  return (
    <header className="website-studio__topbar">
      <div className="website-studio__topbar-left">
        {!previewMode ? (
          <button
            aria-label="Toggle pages menu"
            className="website-studio__tool-btn website-studio__mobile-pages-btn"
            onClick={onToggleMobilePages}
            type="button"
          >
            {mobilePagesOpen ? (
              <X aria-hidden="true" size={18} />
            ) : (
              <Menu aria-hidden="true" size={18} />
            )}
            <span>Pages</span>
          </button>
        ) : null}

        {canBackToDashboard && !previewMode ? (
          <button className="website-studio__tool-btn" onClick={onBackClick} type="button">
            <ArrowLeft aria-hidden="true" size={16} />
            <span>Back to dashboard</span>
          </button>
        ) : null}

        <strong className="website-studio__brand">
          {previewMode ? "Website preview" : "Website editor"}
        </strong>

        <WebsiteModePill hostedHere={hostedHere} onClick={onOpenNavigationSettings} />

        {!previewMode ? (
          <div aria-label="Undo and redo" className="website-studio__history" role="group">
            <button
              aria-label="Undo"
              className="website-studio__icon-btn"
              disabled={busy || !canUndo}
              onClick={onUndo}
              title="Undo (Ctrl/Cmd+Z)"
              type="button"
            >
              <Undo2 aria-hidden="true" size={18} />
            </button>
            <button
              aria-label="Redo"
              className="website-studio__icon-btn"
              disabled={busy || !canRedo}
              onClick={onRedo}
              title="Redo (Ctrl/Cmd+Shift+Z)"
              type="button"
            >
              <Redo2 aria-hidden="true" size={18} />
            </button>
          </div>
        ) : null}
      </div>

      <div className="website-studio__topbar-right">
        {previewMode ? (
          <PreviewViewportSwitch onViewportChange={onViewportChange} viewport={viewport} />
        ) : (
          <TopbarStatus
            autosaveState={autosaveState}
            busy={busy}
            canRevertToPublished={canRevertToPublished}
            onReloadDraft={onReloadDraft}
            onRetrySave={onRetrySave}
            onRevertToPublished={onRevertToPublished}
            statusText={statusText}
          />
        )}

        <button className="website-studio__outline-btn" onClick={onTogglePreview} type="button">
          {previewMode ? "Back to editing" : "Preview"}
        </button>

        <button
          className="website-studio__primary-btn"
          disabled={busy || autosaveState === "conflict"}
          onClick={onOpenPublish}
          type="button"
        >
          {publishLabel}
        </button>
      </div>
    </header>
  );
}

export function WebsiteEditorSidebar({
  mobilePagesOpen,
  selectedPageId,
  pages,
  settings,
  hasPerformances,
  busy,
  onCloseMobilePages,
  onSelectPage,
  onAddPage,
  onOpenSettings,
  onRenamePage,
  onDuplicatePage,
  onTogglePageVisibility,
  onMovePage,
  onDeletePage,
  onRelabelBuiltInPage,
  onHideBuiltInPage,
  onOpenNavigationSettings,
}: {
  readonly mobilePagesOpen: boolean;
  readonly selectedPageId: string;
  readonly pages: readonly PublicWebsitePage[];
  readonly settings: PublicWebsiteSettingsRequest;
  readonly hasPerformances: boolean;
  readonly busy: boolean;
  readonly onCloseMobilePages: () => void;
  readonly onSelectPage: (id: string) => void;
  readonly onAddPage: () => void;
  readonly onOpenSettings: () => void;
  readonly onRenamePage: (page: PublicWebsitePage) => void;
  readonly onDuplicatePage: (page: PublicWebsitePage) => void;
  readonly onTogglePageVisibility: (page: PublicWebsitePage) => void;
  readonly onMovePage: (pageId: string, delta: -1 | 1) => void;
  readonly onDeletePage: (page: PublicWebsitePage) => void;
  readonly onRelabelBuiltInPage: (id: BuiltInEditorPageId) => void;
  readonly onHideBuiltInPage: (id: "tickets" | "donations" | "auditions") => void;
  readonly onOpenNavigationSettings: () => void;
}) {
  const builtInPages: readonly {
    readonly id: BuiltInEditorPageId;
    readonly label: string;
    readonly adminPath: string;
    readonly adminLabel: string;
    readonly icon: typeof CalendarDays;
  }[] = [
    ...(hasPerformances
      ? [
          {
            id: "performances" as const,
            label: publicPageNavigationLabel(settings, "performances"),
            adminPath: "/admin/events",
            adminLabel: "Manage Events",
            icon: CalendarDays,
          },
        ]
      : []),
    ...(settings.enabledNavigation.includes("tickets")
      ? [
          {
            id: "tickets" as const,
            label: publicPageNavigationLabel(settings, "tickets"),
            adminPath: "/admin/tickets",
            adminLabel: "Manage Tickets",
            icon: Ticket,
          },
        ]
      : []),
    ...(settings.enabledNavigation.includes("donations")
      ? [
          {
            id: "donations" as const,
            label: publicPageNavigationLabel(settings, "donations"),
            adminPath: "/admin/donations",
            adminLabel: "Manage Donations",
            icon: Heart,
          },
        ]
      : []),
    ...(settings.enabledNavigation.includes("auditions")
      ? [
          {
            id: "auditions" as const,
            label: publicPageNavigationLabel(settings, "auditions"),
            adminPath: "/admin/auditions",
            adminLabel: "Manage Auditions",
            icon: Mic,
          },
        ]
      : []),
  ];
  return (
    <>
      {mobilePagesOpen ? (
        <div
          aria-hidden="true"
          className="website-studio__sidebar-backdrop"
          onClick={onCloseMobilePages}
        />
      ) : null}
      <aside
        aria-label="Website pages and settings"
        className={`website-studio__sidebar${mobilePagesOpen ? " is-open" : ""}`}
      >
        <div className="website-studio__sidebar-header">
          <h2 className="website-studio__sidebar-title">Pages</h2>
          <button
            aria-label="Close pages menu"
            className="website-studio__icon-btn website-studio__sidebar-close-btn"
            onClick={onCloseMobilePages}
            type="button"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        <nav aria-label="Website pages" className="website-studio__page-list">
          <div
            className={`website-studio__page-row${selectedPageId === "home" ? " is-active" : ""}`}
          >
            <button
              aria-current={selectedPageId === "home" ? "page" : undefined}
              className="website-studio__page-btn"
              onClick={() => {
                onSelectPage("home");
              }}
              type="button"
            >
              <Home aria-hidden="true" size={17} />
              <span>Home</span>
            </button>
          </div>

          {pages.map((page, pageIndex) => {
            const isSelected = selectedPageId === page.id;
            return (
              <div
                className={`website-studio__page-row${isSelected ? " is-active" : ""}`}
                key={page.id}
              >
                <button
                  aria-current={isSelected ? "page" : undefined}
                  className="website-studio__page-btn"
                  onClick={() => {
                    onSelectPage(page.id);
                  }}
                  type="button"
                >
                  <FileText aria-hidden="true" size={17} />
                  <span className="website-studio__page-name">{page.title || "Untitled page"}</span>
                  {!page.showInNavigation ? (
                    <EyeOff
                      aria-label="Hidden from navigation"
                      className="website-studio__page-hidden-icon"
                      size={14}
                    />
                  ) : null}
                </button>
                <DropdownMenu
                  accessibleLabel={`Options for ${page.title || "Untitled page"}`}
                  items={[
                    {
                      id: "rename",
                      label: "Rename",
                      onSelect: () => {
                        onRenamePage(page);
                      },
                    },
                    {
                      id: "duplicate",
                      label: "Duplicate",
                      disabled: pages.length >= 50,
                      onSelect: () => {
                        onDuplicatePage(page);
                      },
                    },
                    {
                      id: "visibility",
                      label: page.showInNavigation ? "Hide from navigation" : "Show in navigation",
                      onSelect: () => {
                        onTogglePageVisibility(page);
                      },
                    },
                    {
                      id: "move-up",
                      label: "Move up",
                      disabled: pageIndex === 0,
                      onSelect: () => {
                        onMovePage(page.id, -1);
                      },
                    },
                    {
                      id: "move-down",
                      label: "Move down",
                      disabled: pageIndex === pages.length - 1,
                      onSelect: () => {
                        onMovePage(page.id, 1);
                      },
                    },
                    {
                      id: "delete",
                      label: "Delete",
                      tone: "danger",
                      onSelect: () => {
                        onDeletePage(page);
                      },
                    },
                  ]}
                  trigger={
                    <button
                      aria-label={`More options for ${page.title || "Untitled page"}`}
                      className="website-studio__page-menu-btn"
                      type="button"
                    >
                      <MoreHorizontal aria-hidden="true" size={16} />
                    </button>
                  }
                />
              </div>
            );
          })}
        </nav>

        <button
          className="website-studio__add-page-btn"
          disabled={busy || pages.length >= 50}
          onClick={onAddPage}
          type="button"
        >
          <Plus aria-hidden="true" size={17} />
          <span>Add page</span>
        </button>

        {builtInPages.length > 0 ? (
          <>
            <hr className="website-studio__sidebar-divider" />
            <h3 className="website-studio__sidebar-section-label">Built-in pages</h3>
            <nav aria-label="Built-in website pages" className="website-studio__page-list">
              {builtInPages.map((item) => {
                const isSelected = selectedPageId === item.id;
                const Icon = item.icon;
                const hideId = item.id !== "performances" ? item.id : null;
                return (
                  <div
                    className={`website-studio__page-row website-studio__page-row--builtin${isSelected ? " is-active" : ""}`}
                    key={item.id}
                  >
                    <button
                      aria-current={isSelected ? "page" : undefined}
                      aria-label={`${item.label} (read-only built-in page)`}
                      className="website-studio__page-btn"
                      onClick={() => {
                        onSelectPage(item.id);
                      }}
                      title="Built-in page (read-only preview)"
                      type="button"
                    >
                      <Icon aria-hidden="true" size={17} />
                      <span className="website-studio__page-name">{item.label}</span>
                      <Lock
                        aria-hidden="true"
                        className="website-studio__page-hidden-icon"
                        size={13}
                      />
                    </button>
                    <DropdownMenu
                      accessibleLabel={`Options for ${item.label}`}
                      items={[
                        {
                          id: "rename",
                          label: "Rename",
                          onSelect: () => {
                            onRelabelBuiltInPage(item.id);
                          },
                        },
                        ...(hideId
                          ? [
                              {
                                id: "hide",
                                label: "Hide from navigation",
                                onSelect: () => {
                                  onHideBuiltInPage(hideId);
                                },
                              },
                            ]
                          : []),
                        {
                          id: "menu-settings",
                          label: "Edit menu & order",
                          onSelect: onOpenNavigationSettings,
                        },
                        {
                          id: "manage",
                          label: item.adminLabel,
                          onSelect: () => {
                            window.location.assign(item.adminPath);
                          },
                        },
                      ]}
                      trigger={
                        <button
                          aria-label={`More options for ${item.label}`}
                          className="website-studio__page-menu-btn"
                          type="button"
                        >
                          <MoreHorizontal aria-hidden="true" size={16} />
                        </button>
                      }
                    />
                  </div>
                );
              })}
            </nav>
          </>
        ) : null}

        <hr className="website-studio__sidebar-divider" />

        <button className="website-studio__settings-btn" onClick={onOpenSettings} type="button">
          <Settings aria-hidden="true" size={17} />
          <span>Website settings</span>
        </button>
      </aside>
    </>
  );
}
