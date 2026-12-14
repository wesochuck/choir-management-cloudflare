import type {
  PublicWebsiteExternalNavLink,
  PublicWebsiteSettings,
  PublicWebsiteSettingsRequest,
  PublicWebsiteSocialLink,
} from "@choir/contracts";
import { Dialog, DialogClose, Tabs, TabsContent, TabsList, TabsTrigger } from "@choir/ui";
import { Plus, Trash2 } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { AppearanceTabContent, NavigationTabContent } from "../PublicWebsiteEditorTabs";
import { FooterTabContent } from "../PublicWebsiteFooterEditor";
import { PublicWebsiteDocumentsEditor } from "../PublicWebsiteDocumentsEditor";
import { HeroLayoutPicker } from "./HeroLayoutPicker";

export type WebsiteSettingsTab = "appearance" | "navigation" | "footer" | "documents" | "advanced";

const accentSwatches = [
  { label: "Default", value: "" },
  { label: "Blue", value: "#76b7ff" },
  { label: "Royal", value: "#2563eb" },
  { label: "Mint", value: "#82dec8" },
  { label: "Gold", value: "#ffd68e" },
  { label: "Lavender", value: "#c8b5ff" },
  { label: "Coral", value: "#fb923c" },
] as const;

const socialPlatforms: readonly PublicWebsiteSocialLink["platform"][] = [
  "facebook",
  "instagram",
  "youtube",
  "x",
  "tiktok",
  "linkedin",
  "website",
];

function isSocialPlatform(value: string): value is PublicWebsiteSocialLink["platform"] {
  return socialPlatforms.some((item) => item === value);
}

function ExternalLinksEditor({
  busy,
  links,
  onChange,
}: {
  readonly busy: boolean;
  readonly links: readonly PublicWebsiteExternalNavLink[];
  readonly onChange: (next: PublicWebsiteExternalNavLink[]) => void;
}) {
  function updateLink(index: number, patch: Partial<PublicWebsiteExternalNavLink>) {
    onChange(links.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  }
  return (
    <fieldset className="field">
      <legend>External menu links</legend>
      {links.map((link, index) => (
        <div className="website-inspector-card" key={link.id}>
          <label className="field">
            <span>Link label</span>
            <input
              maxLength={60}
              onChange={(event) => {
                updateLink(index, { label: event.target.value });
              }}
              placeholder="Merch store"
              value={link.label}
            />
          </label>
          <label className="field">
            <span>Web address (https://)</span>
            <input
              onChange={(event) => {
                updateLink(index, { url: event.target.value });
              }}
              placeholder="https://example.org"
              type="url"
              value={link.url}
            />
          </label>
          <div className="website-inspector-card__actions">
            <label className="checkbox-row">
              <input
                checked={link.newTab}
                onChange={(event) => {
                  updateLink(index, { newTab: event.target.checked });
                }}
                type="checkbox"
              />
              Open in a new tab
            </label>
            <button
              className="button button--secondary button--sm"
              onClick={() => {
                onChange(links.filter((_, idx) => idx !== index));
              }}
              type="button"
            >
              <Trash2 aria-hidden="true" size={14} />
              <span>Remove</span>
            </button>
          </div>
        </div>
      ))}
      <div>
        <button
          className="button button--secondary button--sm"
          disabled={busy || links.length >= 10}
          onClick={() => {
            onChange([
              ...links,
              { id: crypto.randomUUID(), label: "External link", url: "https://", newTab: true },
            ]);
          }}
          type="button"
        >
          <Plus aria-hidden="true" size={14} />
          <span>Add external link</span>
        </button>
      </div>
    </fieldset>
  );
}

function SocialLinksEditor({
  busy,
  links,
  onChange,
}: {
  readonly busy: boolean;
  readonly links: readonly PublicWebsiteSocialLink[];
  readonly onChange: (next: PublicWebsiteSocialLink[]) => void;
}) {
  function updateLink(index: number, patch: Partial<PublicWebsiteSocialLink>) {
    onChange(links.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  }
  return (
    <fieldset className="field">
      <legend>Social media links</legend>
      {links.map((link, index) => (
        <div className="website-inspector-card" key={link.id}>
          <div className="form-grid">
            <label className="field">
              <span>Platform</span>
              <select
                onChange={(event) => {
                  if (isSocialPlatform(event.target.value)) {
                    updateLink(index, { platform: event.target.value });
                  }
                }}
                value={link.platform}
              >
                <option value="facebook">Facebook</option>
                <option value="instagram">Instagram</option>
                <option value="youtube">YouTube</option>
                <option value="x">X</option>
                <option value="tiktok">TikTok</option>
                <option value="linkedin">LinkedIn</option>
                <option value="website">Website</option>
              </select>
            </label>
            <label className="field">
              <span>Custom label (optional)</span>
              <input
                maxLength={60}
                onChange={(event) => {
                  updateLink(index, { label: event.target.value });
                }}
                placeholder="YouTube"
                value={link.label}
              />
            </label>
          </div>
          <label className="field">
            <span>Web address (https://)</span>
            <input
              onChange={(event) => {
                updateLink(index, { url: event.target.value });
              }}
              placeholder="https://youtube.com/@yourchoir"
              type="url"
              value={link.url}
            />
          </label>
          <div className="website-inspector-card__actions">
            <button
              className="button button--secondary button--sm"
              onClick={() => {
                onChange(links.filter((_, idx) => idx !== index));
              }}
              type="button"
            >
              <Trash2 aria-hidden="true" size={14} />
              <span>Remove</span>
            </button>
          </div>
        </div>
      ))}
      <div>
        <button
          className="button button--secondary button--sm"
          disabled={busy || links.length >= 8}
          onClick={() => {
            onChange([
              ...links,
              { id: crypto.randomUUID(), platform: "youtube", label: "", url: "https://" },
            ]);
          }}
          type="button"
        >
          <Plus aria-hidden="true" size={14} />
          <span>Add social link</span>
        </button>
      </div>
    </fieldset>
  );
}

interface WebsiteSettingsDialogProps {
  readonly open: boolean;
  readonly initialTab?: WebsiteSettingsTab;
  readonly busy: boolean;
  readonly canManageTracking: boolean;
  readonly settings: PublicWebsiteSettings;
  readonly draft: PublicWebsiteSettingsRequest;
  readonly logoImageUrl: string | null;
  readonly verificationStatus: "confirmed" | "idle" | "publishing" | "uncertain" | "verifying";
  readonly onChange: <K extends keyof PublicWebsiteSettingsRequest>(
    key: K,
    value: PublicWebsiteSettingsRequest[K],
  ) => void;
  readonly onLogoFileChange: (event: ChangeEvent<HTMLInputElement>) => void;
  readonly onRemoveLogo: () => void;
  readonly onRetryVerification: () => void;
  readonly onClose: () => void;
}

function HeaderNameCallout({
  organizationName,
  canManageTracking,
}: {
  readonly organizationName: string;
  readonly canManageTracking: boolean;
}) {
  return (
    <div className="website-settings-callout">
      <strong>Header name: {organizationName}</strong>
      <p className="field-help">
        Shown in your website header alongside your logo.{" "}
        {canManageTracking ? (
          <>
            To change your organization&apos;s name, update it in{" "}
            <a href="/admin/settings">Organization settings</a>.
          </>
        ) : (
          "Ask an administrator to rename your organization in Organization settings."
        )}
      </p>
    </div>
  );
}

export function WebsiteSettingsDialog({
  open,
  initialTab = "appearance",
  busy,
  canManageTracking,
  settings,
  draft,
  logoImageUrl,
  verificationStatus,
  onChange,
  onLogoFileChange,
  onRemoveLogo,
  onRetryVerification,
  onClose,
}: WebsiteSettingsDialogProps) {
  const [activeTab, setActiveTab] = useState<WebsiteSettingsTab>(initialTab);
  const statusSummary =
    settings.publicationVersion === 0
      ? "Your website has not been published yet."
      : verificationStatus === "verifying"
        ? "Checking your website…"
        : settings.publishedAt
          ? `Published ${new Date(settings.publishedAt).toLocaleString()}.`
          : "Published.";

  return (
    <Dialog
      className="website-settings-dialog"
      dirty={false}
      footer={
        <DialogClose asChild>
          <button className="button button--primary" type="button">
            Done
          </button>
        </DialogClose>
      }
      onClose={onClose}
      open={open}
      title="Website settings"
    >
      <Tabs onValueChange={setActiveTab} value={activeTab}>
        <TabsList aria-label="Website settings categories" className="ticketing-tabs">
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="navigation">Navigation</TabsTrigger>
          <TabsTrigger value="footer">Footer</TabsTrigger>
          <TabsTrigger value="documents">Files &amp; documents</TabsTrigger>
          <TabsTrigger value="advanced">Advanced</TabsTrigger>
        </TabsList>

        <TabsContent value="appearance">
          <div className="form-stack">
            <HeaderNameCallout
              canManageTracking={canManageTracking}
              organizationName={settings.organizationName}
            />
            <AppearanceTabContent
              busy={busy}
              draft={draft}
              logoImageUrl={logoImageUrl}
              onChange={onChange}
              onLogoFileChange={onLogoFileChange}
              onRemoveLogo={onRemoveLogo}
            />
            <fieldset className="field">
              <legend>Website theme</legend>
              <select
                disabled={busy}
                onChange={(event) => {
                  const next = event.target.value;
                  onChange("theme", {
                    ...draft.theme,
                    surfaceTheme: next === "light" || next === "dark" ? next : "auto",
                  });
                }}
                value={draft.theme?.surfaceTheme ?? "auto"}
              >
                <option value="auto">Match visitor device theme</option>
                <option value="light">Light website</option>
                <option value="dark">Dark website</option>
              </select>
            </fieldset>
            <fieldset className="field">
              <legend>Button accent color</legend>
              <div className="website-color-swatches">
                {accentSwatches.map((swatch) => {
                  const selected = (draft.theme?.accentColor ?? "") === swatch.value;
                  return (
                    <button
                      aria-pressed={selected}
                      className={`website-color-swatch${selected ? " is-selected" : ""}`}
                      key={swatch.label}
                      onClick={() => {
                        const nextTheme = { ...draft.theme };
                        if (swatch.value) nextTheme.accentColor = swatch.value;
                        else delete nextTheme.accentColor;
                        onChange("theme", nextTheme);
                      }}
                      type="button"
                    >
                      <span
                        className="website-color-swatch__dot"
                        style={swatch.value ? { background: swatch.value } : undefined}
                      />
                      <span>{swatch.label}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="field">
              <legend>Default cover layout for new pages</legend>
              <HeroLayoutPicker
                onChange={(defaultHeroLayout) => {
                  onChange("theme", { ...draft.theme, defaultHeroLayout });
                }}
                value={draft.theme?.defaultHeroLayout ?? "text_over_photo"}
              />
            </fieldset>
          </div>
        </TabsContent>

        <TabsContent value="navigation">
          <div className="form-stack">
            <NavigationTabContent busy={busy} draft={draft} onChange={onChange} />
            <ExternalLinksEditor
              busy={busy}
              links={draft.externalNavigationLinks ?? []}
              onChange={(next) => {
                onChange("externalNavigationLinks", next);
              }}
            />
          </div>
        </TabsContent>

        <TabsContent value="footer">
          <div className="form-stack">
            <label className="field">
              <span>Public contact email</span>
              <input
                disabled={busy}
                maxLength={254}
                onChange={(event) => {
                  onChange("contactEmail", event.target.value);
                }}
                type="email"
                value={draft.contactEmail}
              />
            </label>
            <SocialLinksEditor
              busy={busy}
              links={draft.socialLinks ?? []}
              onChange={(next) => {
                onChange("socialLinks", next);
              }}
            />
            <FooterTabContent busy={busy} draft={draft} onChange={onChange} />
          </div>
        </TabsContent>

        <TabsContent value="documents">
          <div className="form-stack">
            <p className="field-help">
              Uploaded PDF and Word documents take effect immediately and can be linked from any
              button, text link, or Documents section.
            </p>
            <PublicWebsiteDocumentsEditor />
          </div>
        </TabsContent>

        <TabsContent value="advanced">
          <div className="form-stack">
            <section className="surface-card">
              <h3>Website status</h3>
              <p className="field-help">{statusSummary}</p>
              {settings.publicationVersion > 0 ? (
                <div className="button-row">
                  <a
                    className="button button--secondary button--sm"
                    href="/"
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    View live website
                  </a>
                  <button
                    className="button button--secondary button--sm"
                    disabled={busy}
                    onClick={onRetryVerification}
                    type="button"
                  >
                    Check again
                  </button>
                </div>
              ) : null}
            </section>
            {canManageTracking ? (
              <section className="surface-card">
                <h3>Analytics</h3>
                <label className="field">
                  <span>Google Ads tag ID</span>
                  <input
                    aria-describedby="google-ads-help"
                    disabled={busy}
                    maxLength={32}
                    onChange={(event) => {
                      onChange("googleAdsTagId", event.target.value);
                    }}
                    placeholder="AW-123456789"
                    value={draft.googleAdsTagId ?? ""}
                  />
                </label>
                <label className="field">
                  <span>Ticket purchase conversion label (optional)</span>
                  <input
                    disabled={busy}
                    maxLength={100}
                    onChange={(event) => {
                      onChange("googleAdsConversionLabel", event.target.value);
                    }}
                    value={draft.googleAdsConversionLabel ?? ""}
                  />
                </label>
                <p className="field-help" id="google-ads-help">
                  Enter your AW- ID, then publish changes to enable Google Ads analytics on public
                  website and ticket pages. Leave blank and publish to disable.
                </p>
              </section>
            ) : null}
          </div>
        </TabsContent>
      </Tabs>
    </Dialog>
  );
}
