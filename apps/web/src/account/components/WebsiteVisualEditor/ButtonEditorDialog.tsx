import type {
  PublicWebsiteDocument,
  PublicWebsitePage,
  WebsiteButton,
  WebsiteButtonDestination,
} from "@choir/contracts";
import { websiteButtonSchema } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useState } from "react";
import {
  displayPerformanceDate,
  type PublicPerformanceItem,
} from "../../../public/publicWebsiteHelpers";

type DestinationKind = WebsiteButtonDestination["kind"];

const destinationOptions: readonly { readonly value: DestinationKind; readonly label: string }[] = [
  { value: "page", label: "Another website page" },
  { value: "performances", label: "Upcoming performances" },
  { value: "performance", label: "Specific performance" },
  { value: "tickets", label: "Ticket purchases" },
  { value: "donations", label: "Donations" },
  { value: "auditions", label: "Audition or membership inquiries" },
  { value: "email_signup", label: "Email list signup" },
  { value: "document", label: "Uploaded document" },
  { value: "external", label: "External website" },
  { value: "email", label: "Email address" },
];

function isDestinationKind(value: string): value is DestinationKind {
  return destinationOptions.some((option) => option.value === value);
}

interface DestinationFieldsProps {
  readonly kind: DestinationKind;
  readonly pageId: string;
  readonly performanceId: string;
  readonly documentPath: string;
  readonly externalUrl: string;
  readonly newTab: boolean;
  readonly email: string;
  readonly pages: readonly PublicWebsitePage[];
  readonly performances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly onPageIdChange: (value: string) => void;
  readonly onPerformanceIdChange: (value: string) => void;
  readonly onDocumentPathChange: (value: string) => void;
  readonly onExternalUrlChange: (value: string) => void;
  readonly onNewTabChange: (value: boolean) => void;
  readonly onEmailChange: (value: string) => void;
}

function DestinationFields({
  kind,
  pageId,
  performanceId,
  documentPath,
  externalUrl,
  newTab,
  email,
  pages,
  performances,
  timezone,
  documents,
  onPageIdChange,
  onPerformanceIdChange,
  onDocumentPathChange,
  onExternalUrlChange,
  onNewTabChange,
  onEmailChange,
}: DestinationFieldsProps) {
  if (kind === "page") {
    return (
      <label className="field">
        <span>Website page</span>
        <select
          onChange={(event) => {
            onPageIdChange(event.target.value);
          }}
          value={pageId}
        >
          <option value="home">Home</option>
          {pages.map((page) => (
            <option key={page.id} value={page.id}>
              {page.title || "Untitled page"}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (kind === "performance") {
    return (
      <label className="field">
        <span>Choose a performance</span>
        {performances.length > 0 ? (
          <select
            onChange={(event) => {
              onPerformanceIdChange(event.target.value);
            }}
            value={performanceId}
          >
            {performances.map((perf) => (
              <option key={perf.id} value={perf.id}>
                {perf.title} — {displayPerformanceDate(perf.startsAt, timezone)}
              </option>
            ))}
          </select>
        ) : (
          <p className="field-help">
            No published performances are available yet. Publish a performance in Events first.
          </p>
        )}
      </label>
    );
  }
  if (kind === "document") {
    return (
      <label className="field">
        <span>Uploaded document</span>
        {documents.length > 0 ? (
          <select
            onChange={(event) => {
              onDocumentPathChange(event.target.value);
            }}
            value={documentPath}
          >
            {documents.map((doc) => (
              <option key={doc.id} value={doc.downloadPath}>
                {doc.title}
              </option>
            ))}
          </select>
        ) : (
          <p className="field-help">
            No documents uploaded yet. Upload files under Website settings → Files &amp; documents.
          </p>
        )}
      </label>
    );
  }
  if (kind === "external") {
    return (
      <>
        <label className="field">
          <span>Web address</span>
          <input
            onChange={(event) => {
              onExternalUrlChange(event.target.value);
            }}
            placeholder="https://example.org"
            type="url"
            value={externalUrl}
          />
        </label>
        <label className="checkbox-row">
          <input
            checked={newTab}
            onChange={(event) => {
              onNewTabChange(event.target.checked);
            }}
            type="checkbox"
          />
          Open in a new tab
        </label>
      </>
    );
  }
  if (kind === "email") {
    return (
      <label className="field">
        <span>Email address</span>
        <input
          onChange={(event) => {
            onEmailChange(event.target.value);
          }}
          placeholder="info@yourchoir.org"
          type="email"
          value={email}
        />
      </label>
    );
  }
  return null;
}

interface ButtonEditorDialogProps {
  readonly open: boolean;
  readonly button: WebsiteButton | null;
  readonly pages: readonly PublicWebsitePage[];
  readonly performances: readonly PublicPerformanceItem[];
  readonly timezone: string;
  readonly documents: readonly PublicWebsiteDocument[];
  readonly onSave: (button: WebsiteButton) => void;
  readonly onRemove?: (() => void) | undefined;
  readonly onClose: () => void;
}

function initialDestinationExtras(
  dest: WebsiteButtonDestination,
  performances: readonly PublicPerformanceItem[],
  documents: readonly PublicWebsiteDocument[],
) {
  return {
    pageId: dest.kind === "page" ? dest.pageId : "home",
    performanceId: dest.kind === "performance" ? dest.performanceId : (performances[0]?.id ?? ""),
    documentPath: dest.kind === "document" ? dest.downloadPath : (documents[0]?.downloadPath ?? ""),
    externalUrl: dest.kind === "external" ? dest.url : "https://",
    newTab: dest.kind === "external" ? dest.newTab : true,
    email: dest.kind === "email" ? dest.email : "",
  };
}

function initialButtonValues(
  button: WebsiteButton | null,
  performances: readonly PublicPerformanceItem[],
  documents: readonly PublicWebsiteDocument[],
) {
  const dest = button?.destination ?? { kind: "tickets" as const };
  return {
    label: button?.label ?? "Learn more",
    style: button?.style ?? ("primary" as const),
    kind: dest.kind,
    ...initialDestinationExtras(dest, performances, documents),
  };
}

export function ButtonEditorDialog({
  open,
  button,
  pages,
  performances,
  timezone,
  documents,
  onSave,
  onRemove,
  onClose,
}: ButtonEditorDialogProps) {
  const initial = initialButtonValues(button, performances, documents);
  const [label, setLabel] = useState(initial.label);
  const [style, setStyle] = useState<"primary" | "secondary">(initial.style);
  const [kind, setKind] = useState<DestinationKind>(initial.kind);
  const [pageId, setPageId] = useState(initial.pageId);
  const [performanceId, setPerformanceId] = useState(initial.performanceId);
  const [documentPath, setDocumentPath] = useState(initial.documentPath);
  const [externalUrl, setExternalUrl] = useState(initial.externalUrl);
  const [newTab, setNewTab] = useState(initial.newTab);
  const [email, setEmail] = useState(initial.email);
  const [error, setError] = useState<string | null>(null);

  function buildDestination(): WebsiteButtonDestination | null {
    switch (kind) {
      case "page":
        return { kind: "page", pageId: pageId || "home" };
      case "performances":
      case "tickets":
      case "donations":
      case "auditions":
      case "email_signup":
        return { kind };
      case "performance":
        if (!performanceId) {
          setError("Choose a published performance.");
          return null;
        }
        return { kind: "performance", performanceId };
      case "document": {
        if (!documentPath) {
          setError("Choose an uploaded document.");
          return null;
        }
        const doc = documents.find((item) => item.downloadPath === documentPath);
        return {
          kind: "document",
          downloadPath: documentPath,
          ...(doc ? { title: doc.title } : {}),
        };
      }
      case "external":
        return { kind: "external", url: externalUrl.trim(), newTab };
      case "email":
        return { kind: "email", email: email.trim() };
    }
  }

  function handleApply() {
    setError(null);
    const destination = buildDestination();
    if (!destination) return;
    const parsed = websiteButtonSchema.safeParse({
      id: button?.id ?? crypto.randomUUID(),
      label: label.trim(),
      style,
      destination,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the button settings.");
      return;
    }
    onSave(parsed.data);
    onClose();
  }

  const dirty =
    label !== initial.label ||
    style !== initial.style ||
    kind !== initial.kind ||
    pageId !== initial.pageId ||
    performanceId !== initial.performanceId ||
    documentPath !== initial.documentPath ||
    externalUrl !== initial.externalUrl ||
    newTab !== initial.newTab ||
    email !== initial.email;

  return (
    <Dialog
      dirty={dirty}
      footer={
        <>
          {onRemove && button ? (
            <button
              className="button button--danger"
              onClick={() => {
                onRemove();
                onClose();
              }}
              type="button"
            >
              Remove button
            </button>
          ) : null}
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          <button className="button button--primary" onClick={handleApply} type="button">
            Apply
          </button>
        </>
      }
      onClose={onClose}
      open={open}
      title={button ? "Edit button" : "Add button"}
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          <span>Button text</span>
          <input
            maxLength={80}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
            placeholder="Buy tickets"
            value={label}
          />
        </label>
        <label className="field">
          <span>Button style</span>
          <select
            onChange={(event) => {
              setStyle(event.target.value === "secondary" ? "secondary" : "primary");
            }}
            value={style}
          >
            <option value="primary">Primary (filled)</option>
            <option value="secondary">Secondary (outlined)</option>
          </select>
        </label>
        <label className="field">
          <span>Where should this button go?</span>
          <select
            onChange={(event) => {
              if (isDestinationKind(event.target.value)) {
                setKind(event.target.value);
                setError(null);
              }
            }}
            value={kind}
          >
            {destinationOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <DestinationFields
          documentPath={documentPath}
          documents={documents}
          email={email}
          externalUrl={externalUrl}
          kind={kind}
          newTab={newTab}
          onDocumentPathChange={setDocumentPath}
          onEmailChange={setEmail}
          onExternalUrlChange={setExternalUrl}
          onNewTabChange={setNewTab}
          onPageIdChange={setPageId}
          onPerformanceIdChange={setPerformanceId}
          pageId={pageId}
          pages={pages}
          performanceId={performanceId}
          performances={performances}
          timezone={timezone}
        />
      </div>
    </Dialog>
  );
}
