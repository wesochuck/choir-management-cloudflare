import type { PublicWebsiteDocument } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useEffect, useId, useState } from "react";

import { listOrganizationPublicDocuments } from "../../api/publicDocuments";
import {
  normalizeCommunicationLinkUrl,
  normalizeEditorLinkUrl,
  type markdownLinkSelection,
} from "../../shared/markdownLinks";

type LinkSelection = ReturnType<typeof markdownLinkSelection>;

const websiteOptions = {
  normalize: normalizeEditorLinkUrl,
  description: "Choose the text, destination, and how the link opens.",
  error: "Enter link text and a valid website address, email link, page path, or page anchor.",
  placeholder: "https://example.org or /history",
};
const communicationOptions = {
  normalize: normalizeCommunicationLinkUrl,
  description: "Enter the text and website address for the link.",
  error: "Enter link text and a valid website address.",
  placeholder: "https://example.org",
};

function linkFieldFeedback(id: string, error: string | null, valid: boolean) {
  return {
    "aria-describedby": error ? `${id}-error` : undefined,
    "aria-invalid": Boolean(error) && !valid,
  };
}

function useHostedDocuments(
  enabled: boolean,
  initial: readonly PublicWebsiteDocument[] | undefined,
) {
  const [fetched, setFetched] = useState<readonly PublicWebsiteDocument[]>([]);
  useEffect(() => {
    if (!enabled || initial) return;
    const controller = new AbortController();
    void listOrganizationPublicDocuments(controller.signal)
      .then((docs) => {
        if (!controller.signal.aborted) setFetched(docs);
      })
      .catch(() => {
        // Hosted documents are optional in this dialog.
      });
    return () => {
      controller.abort();
    };
  }, [enabled, initial]);
  return initial ?? fetched;
}

export function MarkdownLinkEditor({
  selection,
  hostedDocuments: initialHostedDocuments,
  forCommunication = false,
  onApply,
  onRemove,
  onClose,
}: {
  readonly selection: LinkSelection;
  readonly hostedDocuments?: readonly PublicWebsiteDocument[] | undefined;
  readonly forCommunication?: boolean;
  readonly onApply: (text: string, url: string, newTab: boolean) => void;
  readonly onRemove: (text: string) => void;
  readonly onClose: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(selection.text);
  const [url, setUrl] = useState(selection.url);
  const [newTab, setNewTab] = useState(selection.newTab);
  const [error, setError] = useState<string | null>(null);
  const hostedDocuments = useHostedDocuments(!forCommunication, initialHostedDocuments);
  const options = forCommunication ? communicationOptions : websiteOptions;
  const destination = options.normalize(url);

  function apply() {
    if (!text.trim() || !destination) {
      setError(options.error);
      return;
    }
    onApply(text.trim(), destination, newTab);
  }

  const selectedDocumentId = hostedDocuments.find((doc) => doc.downloadPath === url)?.id ?? "";

  return (
    <Dialog
      className="markdown-link-dialog"
      description={options.description}
      dirty={text !== selection.text || url !== selection.url || newTab !== selection.newTab}
      footer={
        <>
          <DialogClose asChild>
            <button className="button button--secondary" type="button">
              Cancel
            </button>
          </DialogClose>
          {selection.existing ? (
            <button
              className="button button--secondary"
              onClick={() => {
                onRemove(text || selection.text);
              }}
              type="button"
            >
              Remove link
            </button>
          ) : null}
          <button className="button button--primary" onClick={apply} type="button">
            Apply link
          </button>
        </>
      }
      onClose={onClose}
      open
      title={selection.existing ? "Edit link" : "Insert link"}
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" id={`${id}-error`} role="alert">
            {error}
          </p>
        ) : null}

        {hostedDocuments.length > 0 ? (
          <label className="field" htmlFor={`${id}-hosted-doc`}>
            Hosted document (optional)
            <select
              id={`${id}-hosted-doc`}
              onChange={(event) => {
                const docId = event.target.value;
                const found = hostedDocuments.find((d) => d.id === docId);
                if (found) {
                  setUrl(found.downloadPath);
                  if (!text.trim()) {
                    setText(found.title);
                  }
                  setNewTab(true);
                  setError(null);
                }
              }}
              value={selectedDocumentId}
            >
              <option value="">Choose a hosted document or enter address below…</option>
              {hostedDocuments.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title} ({doc.contentType === "application/pdf" ? "PDF" : "DOCX"})
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="field" htmlFor={`${id}-text`}>
          Link text
          <input
            {...linkFieldFeedback(id, error, Boolean(text.trim()))}
            id={`${id}-text`}
            maxLength={1000}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            value={text}
          />
        </label>

        <label className="field" htmlFor={`${id}-url`}>
          Link address
          <input
            {...linkFieldFeedback(id, error, destination !== null)}
            autoFocus={forCommunication && Boolean(selection.text)}
            id={`${id}-url`}
            maxLength={2048}
            onChange={(event) => {
              setUrl(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                apply();
              }
            }}
            placeholder={options.placeholder}
            value={url}
          />
        </label>

        {!forCommunication ? (
          <label className="checkbox-row">
            <input
              checked={newTab}
              onChange={(event) => {
                setNewTab(event.target.checked);
              }}
              type="checkbox"
            />
            Open in new tab
          </label>
        ) : null}

        {destination ? (
          <p className="field-help">
            Destination:{" "}
            <a href={destination} rel="noopener noreferrer" target="_blank">
              {destination}
            </a>
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
