import { isPublicWebsiteSlug, type PublicWebsitePage } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120);
}

export function AddPageDialog({
  open,
  existingSlugs,
  onCreate,
  onClose,
}: {
  readonly open: boolean;
  readonly existingSlugs: ReadonlySet<string>;
  readonly onCreate: (title: string, slug: string, showInNavigation: boolean) => void;
  readonly onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [manualSlug, setManualSlug] = useState(false);
  const [showInNavigation, setShowInNavigation] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit() {
    const cleanTitle = title.trim();
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanTitle) {
      setError("Enter a page name.");
      return;
    }
    if (!isPublicWebsiteSlug(cleanSlug)) {
      setError("Choose a lowercase URL using words separated by hyphens (for example, about-us).");
      return;
    }
    if (existingSlugs.has(cleanSlug)) {
      setError("Another page already uses that web address.");
      return;
    }
    onCreate(cleanTitle, cleanSlug, showInNavigation);
    onClose();
  }

  return (
    <Dialog
      dirty={Boolean(title.trim() || slug.trim())}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button className="button button--primary" onClick={handleSubmit} type="button">
            Add page
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title="Add a page"
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          <span>Page name</span>
          <input
            autoFocus
            maxLength={120}
            onChange={(event) => {
              const next = event.target.value;
              setTitle(next);
              if (!manualSlug) setSlug(slugifyTitle(next));
              setError(null);
            }}
            placeholder="About Our Choir"
            value={title}
          />
        </label>
        <label className="field">
          <span>Web address</span>
          <div className="website-page-url">
            <span>/</span>
            <input
              aria-label="Page URL"
              maxLength={120}
              onChange={(event) => {
                setManualSlug(true);
                setSlug(event.target.value);
                setError(null);
              }}
              placeholder="about-our-choir"
              value={slug}
            />
          </div>
          <p className="field-help">
            Keep it short and descriptive. The web address stays fixed after saving so shared links
            keep working.
          </p>
        </label>
        <label className="checkbox-row">
          <input
            checked={showInNavigation}
            onChange={(event) => {
              setShowInNavigation(event.target.checked);
            }}
            type="checkbox"
          />
          Show in navigation menu
        </label>
      </div>
    </Dialog>
  );
}

export function RenamePageDialog({
  open,
  page,
  onRename,
  onClose,
}: {
  readonly open: boolean;
  readonly page: PublicWebsitePage | null;
  readonly onRename: (title: string, navigationLabel?: string) => void;
  readonly onClose: () => void;
}) {
  const [title, setTitle] = useState(page?.title ?? "");
  const [navLabel, setNavLabel] = useState(page?.navigationLabel ?? "");
  const [error, setError] = useState<string | null>(null);

  if (!page) return null;

  return (
    <Dialog
      dirty={title !== page.title || navLabel !== (page.navigationLabel ?? "")}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            onClick={() => {
              const cleanTitle = title.trim();
              if (!cleanTitle) {
                setError("Enter a page name.");
                return;
              }
              const cleanNav = navLabel.trim();
              onRename(cleanTitle, cleanNav || undefined);
              onClose();
            }}
            type="button"
          >
            Save name
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title="Rename page"
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          <span>Page name</span>
          <input
            autoFocus
            maxLength={120}
            onChange={(event) => {
              setTitle(event.target.value);
              setError(null);
            }}
            value={title}
          />
        </label>
        <label className="field">
          <span>Menu label (optional)</span>
          <input
            maxLength={60}
            onChange={(event) => {
              setNavLabel(event.target.value);
            }}
            placeholder={title.slice(0, 60) || "Uses page name"}
            value={navLabel}
          />
        </label>
        <p className="field-help">Web address: /{page.slug}</p>
      </div>
    </Dialog>
  );
}

export function RelabelBuiltInPageDialog({
  open,
  defaultHeading,
  defaultLabel,
  pathname,
  initialHeading,
  initialNavigationLabel,
  onSave,
  onClose,
}: {
  readonly open: boolean;
  readonly defaultHeading: string;
  readonly defaultLabel: string;
  readonly pathname: string;
  readonly initialHeading: string;
  readonly initialNavigationLabel: string;
  readonly onSave: (heading?: string, navigationLabel?: string) => void;
  readonly onClose: () => void;
}) {
  const [heading, setHeading] = useState(initialHeading);
  const [navLabel, setNavLabel] = useState(initialNavigationLabel);

  return (
    <Dialog
      dirty={heading !== initialHeading || navLabel !== initialNavigationLabel}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            onClick={() => {
              const cleanHeading = heading.trim();
              const cleanNav = navLabel.trim();
              onSave(cleanHeading || undefined, cleanNav || undefined);
              onClose();
            }}
            type="button"
          >
            Save labels
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title={`Rename ${defaultLabel}`}
    >
      <div className="form-stack">
        <label className="field">
          <span>Page heading (optional)</span>
          <input
            autoFocus
            maxLength={120}
            onChange={(event) => {
              setHeading(event.target.value);
            }}
            placeholder={defaultHeading}
            value={heading}
          />
        </label>
        <label className="field">
          <span>Menu label (optional)</span>
          <input
            maxLength={60}
            onChange={(event) => {
              setNavLabel(event.target.value);
            }}
            placeholder={heading.trim().slice(0, 60) || defaultLabel}
            value={navLabel}
          />
        </label>
        <p className="field-help">Leave blank to use the defaults. Web address stays {pathname}.</p>
      </div>
    </Dialog>
  );
}

export function AltTextDialog({
  open,
  initialAlt,
  onSave,
  onClose,
}: {
  readonly open: boolean;
  readonly initialAlt: string;
  readonly onSave: (alt: string) => void;
  readonly onClose: () => void;
}) {
  const [alt, setAlt] = useState(initialAlt);

  return (
    <Dialog
      dirty={alt !== initialAlt}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            onClick={() => {
              onSave(alt.trim());
              onClose();
            }}
            type="button"
          >
            Save description
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title="Edit alternative text"
    >
      <div className="form-stack">
        <label className="field">
          <span>Photo description for screen readers</span>
          <textarea
            autoFocus
            maxLength={500}
            onChange={(event) => {
              setAlt(event.target.value);
            }}
            placeholder="Describe what is shown in the photo (for example, Choir performing on stage at Symphony Hall)."
            rows={3}
            value={alt}
          />
        </label>
        <p className="field-help">
          Alternative text helps visitors using screen readers understand your photos.
        </p>
      </div>
    </Dialog>
  );
}

export function PublishConfirmDialog({
  open,
  busy,
  onPreviewFirst,
  onPublish,
  onClose,
}: {
  readonly open: boolean;
  readonly busy: boolean;
  readonly onPreviewFirst: () => void;
  readonly onPublish: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      footer={
        <>
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={() => {
              onClose();
              onPreviewFirst();
            }}
            type="button"
          >
            Preview first
          </button>
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Cancel
            </button>
          </DialogClose>
          <button
            className="button button--primary"
            disabled={busy}
            onClick={onPublish}
            type="button"
          >
            {busy ? "Publishing…" : "Publish changes"}
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title="Publish changes to your website?"
    >
      <p>
        Your draft changes will become visible to everyone visiting your organization&apos;s public
        website. Any saved changes will be published together.
      </p>
    </Dialog>
  );
}
