import "../../styles/components/markdown-editor-controls.css";
import { MarkdownImageAction } from "./MarkdownImageAction";
import { MarkdownDocumentPicker } from "./MarkdownDocumentPicker";
import type { PublicWebsiteDocument } from "@choir/contracts";
import { useRef, useState, type RefObject } from "react";
import {
  formatMarkdownLink,
  markdownLinkSelection,
  safePublicLinkUrl,
} from "../../shared/markdownLinks";
import { MarkdownLinkEditor } from "./MarkdownLinkEditor";

interface MarkdownToolbarProps {
  readonly allowImages?: boolean;
  readonly disabled?: boolean;
  readonly onManageDocuments?: (() => Promise<boolean>) | undefined;
  readonly hostedDocuments?: readonly PublicWebsiteDocument[] | undefined;
  readonly onChange: (nextValue: string) => void;
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
  readonly value: string;
}

export function MarkdownToolbar({
  allowImages = false,
  disabled = false,
  hostedDocuments,
  onManageDocuments,
  onChange,
  textareaRef,
  value,
}: MarkdownToolbarProps) {
  const documentCursor = useRef<number | null>(null);
  const documentTrigger = useRef<HTMLButtonElement | null>(null);
  const [documentSelection, setDocumentSelection] = useState<{
    value: string;
    start: number;
    end: number;
    text: string;
    newTab: boolean;
  } | null>(null);
  const [insertionError, setInsertionError] = useState<string | null>(null);
  const [link, setLink] = useState<ReturnType<typeof markdownLinkSelection> | null>(null);
  function restoreFocus(cursor: number) {
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(cursor, cursor);
    });
  }
  function applyLink(replacement: string) {
    if (!link) return;
    onChange(value.slice(0, link.start) + replacement + value.slice(link.end));
    setLink(null);
    restoreFocus(link.start + replacement.length);
  }
  function applyFormat(prefix: string, suffix = "", defaultText = "") {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = value.slice(start, end) || defaultText;
    const replacement = `${prefix}${selectedText}${suffix}`;
    const nextValue = value.slice(0, start) + replacement + value.slice(end);

    onChange(nextValue);

    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const cursorStart = start + prefix.length;
        const cursorEnd = cursorStart + selectedText.length;
        textareaRef.current.setSelectionRange(cursorStart, cursorEnd);
      }
    });
  }

  function applyHeading(prefix: string) {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    const lastNewline = value.lastIndexOf("\n", start - 1);
    const lineStart = lastNewline === -1 ? 0 : lastNewline + 1;

    const currentLine = value.slice(lineStart);
    let nextValue: string;
    let newCursorPos: number;

    if (currentLine.startsWith(prefix)) {
      nextValue = value.slice(0, lineStart) + currentLine.slice(prefix.length);
      newCursorPos = Math.max(lineStart, start - prefix.length);
    } else {
      const strippedLine = currentLine.replace(/^#{1,3}\s+/, "");
      const strippedLength = currentLine.length - strippedLine.length;
      nextValue = value.slice(0, lineStart) + prefix + strippedLine;
      newCursorPos = start - strippedLength + prefix.length;
    }

    onChange(nextValue);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(newCursorPos, newCursorPos + (end - start));
      }
    });
  }

  return (
    <>
      <div aria-label="Text formatting" className="markdown-toolbar" role="toolbar">
        <button
          aria-label="Heading 2"
          className="markdown-toolbar__button"
          onClick={() => {
            applyHeading("## ");
          }}
          title="Heading 2"
          type="button"
        >
          H2
        </button>
        <button
          aria-label="Heading 3"
          className="markdown-toolbar__button"
          onClick={() => {
            applyHeading("### ");
          }}
          title="Heading 3"
          type="button"
        >
          H3
        </button>
        <button
          aria-label="Bold text"
          className="markdown-toolbar__button markdown-toolbar__button--bold"
          onClick={() => {
            applyFormat("**", "**", "bold text");
          }}
          type="button"
        >
          B
        </button>
        <button
          aria-label="Italic text"
          className="markdown-toolbar__button markdown-toolbar__button--italic"
          onClick={() => {
            applyFormat("*", "*", "italic text");
          }}
          type="button"
        >
          I
        </button>
        <button
          aria-label="Insert link"
          className="markdown-toolbar__button"
          onClick={() => {
            const textarea = textareaRef.current;
            if (textarea)
              setLink(markdownLinkSelection(value, textarea.selectionStart, textarea.selectionEnd));
          }}
          type="button"
        >
          Link
        </button>
        <button
          className="markdown-toolbar__button"
          type="button"
          ref={documentTrigger}
          onClick={() => {
            const textarea = textareaRef.current;
            if (!textarea) return;
            setInsertionError(null);
            documentCursor.current = null;
            setDocumentSelection({
              ...markdownLinkSelection(value, textarea.selectionStart, textarea.selectionEnd),
              value,
            });
          }}
        >
          Insert document
        </button>
        {allowImages ? (
          <MarkdownImageAction
            value={value}
            textareaRef={textareaRef}
            onChange={onChange}
            disabled={disabled}
          />
        ) : null}
      </div>
      {insertionError ? <p role="alert">{insertionError}</p> : null}
      {documentSelection ? (
        <MarkdownDocumentPicker
          anchorRef={documentTrigger}
          onReturnFocus={() => {
            if (documentCursor.current !== null) restoreFocus(documentCursor.current);
            else documentTrigger.current?.focus();
          }}
          documents={hostedDocuments}
          onClose={() => {
            setDocumentSelection(null);
            documentTrigger.current?.focus();
          }}
          onManage={
            onManageDocuments
              ? async () => {
                  setInsertionError(null);
                  try {
                    if (await onManageDocuments()) setDocumentSelection(null);
                  } catch {
                    setInsertionError("Could not open document management. Please try again.");
                    setDocumentSelection(null);
                  }
                }
              : undefined
          }
          onSelect={(document) => {
            if (
              !document.downloadPath.startsWith("/") ||
              !safePublicLinkUrl(document.downloadPath)
            ) {
              setInsertionError(
                "This document link is unavailable. Refresh Documents and try again.",
              );
              setDocumentSelection(null);
              return;
            }
            if (value !== documentSelection.value) {
              setInsertionError(
                "The text changed while choosing a document. Place your cursor and try again.",
              );
              setDocumentSelection(null);
              documentTrigger.current?.focus();
              return;
            }
            const replacement = formatMarkdownLink(
              documentSelection.text || document.title,
              document.downloadPath,
              documentSelection.newTab,
            );
            onChange(
              value.slice(0, documentSelection.start) +
                replacement +
                value.slice(documentSelection.end),
            );
            setDocumentSelection(null);
            documentCursor.current = documentSelection.start + replacement.length;
          }}
        />
      ) : null}
      {link ? (
        <MarkdownLinkEditor
          hostedDocuments={hostedDocuments}
          onApply={(text, url, newTab) => {
            applyLink(formatMarkdownLink(text, url, newTab));
          }}
          onClose={() => {
            setLink(null);
            restoreFocus(link.start);
          }}
          onRemove={applyLink}
          selection={link}
        />
      ) : null}
    </>
  );
}
