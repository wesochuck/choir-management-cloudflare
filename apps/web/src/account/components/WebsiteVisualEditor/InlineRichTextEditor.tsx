import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { baseKeymap, setBlockType, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { liftListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, Selection, TextSelection, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Eraser,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pilcrow,
  Plus,
  Trash2,
  Underline,
} from "lucide-react";
import type { PublicWebsiteDocument } from "@choir/contracts";
import { MarkdownLinkEditor } from "../MarkdownLinkEditor";
import {
  createWebsiteDocument,
  websiteDocumentMarkdown,
  websiteRichTextSchema,
} from "./websiteRichTextMarkdown";

const { marks, nodes } = websiteRichTextSchema;

function createState(markdown: string) {
  return EditorState.create({
    doc: createWebsiteDocument(markdown),
    plugins: [
      history(),
      keymap({
        "Mod-b": toggleMark(marks.strong),
        "Mod-i": toggleMark(marks.em),
        "Mod-u": toggleMark(marks.underline),
        "Mod-z": undo,
        "Mod-Shift-z": redo,
        "Mod-y": redo,
        Enter: splitListItem(nodes.list_item),
      }),
      keymap(baseKeymap),
    ],
  });
}

function activeFormatting(state: EditorState) {
  const { $from, from, to, empty } = state.selection;
  const activeMarks = state.storedMarks ?? $from.marks();
  const parent = $from.parent;
  const inList = $from.depth > 1 && $from.node($from.depth - 1).type === nodes.list_item;
  const listNode = inList && $from.depth > 2 ? $from.node($from.depth - 2) : null;
  return {
    bold: empty
      ? Boolean(marks.strong.isInSet(activeMarks))
      : state.doc.rangeHasMark(from, to, marks.strong),
    italic: empty
      ? Boolean(marks.em.isInSet(activeMarks))
      : state.doc.rangeHasMark(from, to, marks.em),
    underline: empty
      ? Boolean(marks.underline.isInSet(activeMarks))
      : state.doc.rangeHasMark(from, to, marks.underline),
    headingLevel: parent.type === nodes.heading ? Number(parent.attrs.level) : 0,
    bulletList: listNode?.type === nodes.bullet_list,
    orderedList: listNode?.type === nodes.ordered_list,
  };
}

function linkSelectionFromView(state: EditorState) {
  const { $from, $to } = state.selection;
  const first = $from.parent.inlineContent ? $from : Selection.findFrom($from, 1, true)?.$from;
  const last = $to.parent.inlineContent ? $to : Selection.findFrom($to, -1, true)?.$to;
  if (!first || !last) return null;
  const anchor = first.sameParent(last) ? first.parent : null;
  if (anchor) {
    const base = first.start();
    let match: { start: number; end: number; url: string; newTab: boolean } | undefined;
    anchor.forEach((child, offset) => {
      const start = base + offset;
      const end = start + child.nodeSize;
      const linkMark = marks.link.isInSet(child.marks);
      const href: unknown = linkMark?.attrs.href;
      if (typeof href !== "string") return;
      const newTab = linkMark?.attrs.newTab !== false;
      if (match?.end === start && match.url === href) {
        match.end = end;
      } else if (start <= first.pos && end >= first.pos) {
        match = { start, end, url: href, newTab };
      }
    });
    if (match && match.end >= last.pos) {
      return {
        ...match,
        text: state.doc.textBetween(match.start, match.end),
        existing: true,
      };
    }
  }
  const start = anchor ? first.pos : last.pos;
  return {
    start,
    end: last.pos,
    text: state.doc.textBetween(start, last.pos),
    url: "",
    existing: false,
    newTab: true,
  };
}

type TextAlign = "left" | "center" | "right";

function AlignmentButtons({
  textAlign,
  onChangeTextAlign,
}: {
  readonly textAlign?: TextAlign | undefined;
  readonly onChangeTextAlign?: ((align: TextAlign) => void) | undefined;
}) {
  if (!onChangeTextAlign) return null;
  return (
    <>
      <span aria-hidden="true" className="website-float-sep" />
      <button
        aria-label="Align left"
        aria-pressed={textAlign === "left"}
        className="website-float-btn"
        onClick={() => {
          onChangeTextAlign("left");
        }}
        title="Align left"
        type="button"
      >
        <AlignLeft aria-hidden="true" size={15} />
      </button>
      <button
        aria-label="Align center"
        aria-pressed={textAlign === "center"}
        className="website-float-btn"
        onClick={() => {
          onChangeTextAlign("center");
        }}
        title="Align center"
        type="button"
      >
        <AlignCenter aria-hidden="true" size={15} />
      </button>
      <button
        aria-label="Align right"
        aria-pressed={textAlign === "right"}
        className="website-float-btn"
        onClick={() => {
          onChangeTextAlign("right");
        }}
        title="Align right"
        type="button"
      >
        <AlignRight aria-hidden="true" size={15} />
      </button>
    </>
  );
}

function CompactRemoveButton({
  compact,
  compactLabel,
  onClick,
}: {
  readonly compact: boolean;
  readonly compactLabel: string;
  readonly onClick: () => void;
}) {
  if (!compact) return null;
  return (
    <button
      aria-label={`Remove ${compactLabel}`}
      className="website-float-btn website-float-btn--danger"
      onClick={onClick}
      title={`Remove ${compactLabel}`}
      type="button"
    >
      <Trash2 aria-hidden="true" size={15} />
    </button>
  );
}

function richTextContainerClass(focused: boolean, isEmpty: boolean, collapsed: boolean): string {
  return [
    "website-inline-richtext",
    focused ? "website-inline-richtext--focused" : "",
    isEmpty ? "website-inline-richtext--empty" : "",
    collapsed ? "website-inline-richtext--collapsed" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function InlineRichTextEditor({
  value,
  placeholder,
  disabled = false,
  compact = false,
  compactLabel = "subtitle",
  textAlign,
  onChangeTextAlign,
  hostedDocuments,
  onChange,
  onFocusChange,
  ariaLabel = "Page content",
}: {
  readonly value: string;
  readonly placeholder: string;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly compactLabel?: string;
  readonly textAlign?: TextAlign | undefined;
  readonly onChangeTextAlign?: ((align: TextAlign) => void) | undefined;
  readonly hostedDocuments?: readonly PublicWebsiteDocument[] | undefined;
  readonly onChange: (next: string) => void;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly ariaLabel?: string;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastMarkdownRef = useRef(value);
  const disabledRef = useRef(disabled);
  const [focused, setFocused] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const [format, setFormat] = useState({
    bold: false,
    italic: false,
    underline: false,
    headingLevel: 0,
    bulletList: false,
    orderedList: false,
  });
  const [linkDialog, setLinkDialog] = useState<ReturnType<typeof linkSelectionFromView>>(null);

  const readLatestValue = useEffectEvent(() => value);
  const emitChange = useEffectEvent((next: string) => {
    onChange(next);
  });
  const emitFocus = useEffectEvent((nextFocused: boolean) => {
    setFocused(nextFocused);
    onFocusChange?.(nextFocused);
  });

  useLayoutEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    lastMarkdownRef.current = readLatestValue();
    const view = new EditorView(mount, {
      state: createState(lastMarkdownRef.current),
      editable: () => !disabledRef.current,
      attributes: {
        class: "public-copy website-inline-richtext__editor",
        role: "textbox",
        "aria-label": ariaLabel,
        "aria-multiline": "true",
        "data-placeholder": placeholder,
      },
      handleDOMEvents: {
        focus: () => {
          emitFocus(true);
          return false;
        },
        blur: (_view, event) => {
          const nextTarget = event.relatedTarget;
          if (
            nextTarget instanceof Element &&
            nextTarget.closest(".website-inline-richtext__toolbar")
          ) {
            return false;
          }
          emitFocus(false);
          return false;
        },
        click: (_view, event) => {
          if (event.target instanceof Element && event.target.closest("a")) {
            event.preventDefault();
            return true;
          }
          return false;
        },
      },
      dispatchTransaction(this: EditorView, transaction) {
        const nextState = this.state.apply(transaction);
        if (transaction.docChanged) {
          const markdown = websiteDocumentMarkdown(nextState.doc);
          if (markdown.length <= 100_000) {
            lastMarkdownRef.current = markdown;
            setLimitReached(false);
            emitChange(markdown);
          } else {
            setLimitReached(true);
            this.updateState(this.state);
            return;
          }
        }
        this.updateState(nextState);
        setFormat(activeFormatting(nextState));
      },
    });
    viewRef.current = view;
    setFormat(activeFormatting(view.state));
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [ariaLabel, placeholder]);

  useLayoutEffect(() => {
    disabledRef.current = disabled;
    const view = viewRef.current;
    if (view) {
      view.setProps({ editable: () => !disabled });
    }
  }, [disabled]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view || lastMarkdownRef.current === value) return;
    lastMarkdownRef.current = value;
    const nextState = createState(value);
    view.updateState(nextState);
    setFormat(activeFormatting(nextState));
  }, [value]);

  function runCommand(command: Command) {
    const view = viewRef.current;
    if (!view || disabled) return;
    command(view.state, view.dispatch, view);
    view.focus();
  }

  function clearFormatting() {
    const view = viewRef.current;
    if (!view || disabled) return;
    const { from, to, empty } = view.state.selection;
    let tr = view.state.tr;
    if (!empty) {
      tr = tr
        .removeMark(from, to, marks.strong)
        .removeMark(from, to, marks.em)
        .removeMark(from, to, marks.underline)
        .removeMark(from, to, marks.link);
    } else {
      tr = tr.setStoredMarks([]);
    }
    view.dispatch(tr);
    setBlockType(nodes.paragraph)(view.state, view.dispatch, view);
    view.focus();
  }

  function removeCompactContent() {
    const view = viewRef.current;
    if (view && !disabled) {
      view.dispatch(
        view.state.tr.replaceWith(0, view.state.doc.content.size, nodes.paragraph.create()),
      );
      view.dom.blur();
    }
    lastMarkdownRef.current = "";
    onChange("");
    setFocused(false);
    onFocusChange?.(false);
  }

  function applyLink(text: string, url?: string, newTab = true) {
    const view = viewRef.current;
    if (!view || !linkDialog) {
      setLinkDialog(null);
      return;
    }
    const selection = TextSelection.create(view.state.doc, linkDialog.start, linkDialog.end);
    const tr = view.state.tr.setSelection(selection);
    if (linkDialog.start < linkDialog.end && text === linkDialog.text) {
      tr.removeMark(linkDialog.start, linkDialog.end, marks.link);
      if (url)
        tr.addMark(linkDialog.start, linkDialog.end, marks.link.create({ href: url, newTab }));
      view.dispatch(tr);
    } else {
      const node = websiteRichTextSchema.text(
        text.replace(/\r?\n/g, " "),
        url ? [marks.link.create({ href: url, newTab })] : [],
      );
      view.dispatch(tr.replaceSelectionWith(node, false));
    }
    setLinkDialog(null);
    requestAnimationFrame(() => {
      view.focus();
    });
  }

  const isEmpty = value.trim().length === 0;
  const collapsedEmpty = compact && isEmpty && !focused && !disabled;

  return (
    <div className={richTextContainerClass(focused, isEmpty, collapsedEmpty)}>
      {focused && !disabled ? (
        <div
          aria-label="Text formatting toolbar"
          className="website-inline-richtext__toolbar"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          role="toolbar"
        >
          {!compact ? (
            <>
              <button
                aria-label="Normal paragraph"
                aria-pressed={format.headingLevel === 0}
                className="website-float-btn"
                onClick={() => {
                  runCommand(setBlockType(nodes.paragraph));
                }}
                title="Paragraph"
                type="button"
              >
                <Pilcrow aria-hidden="true" size={15} />
              </button>
              <button
                aria-label="Heading"
                aria-pressed={format.headingLevel === 2}
                className="website-float-btn"
                onClick={() => {
                  runCommand(
                    format.headingLevel === 2
                      ? setBlockType(nodes.paragraph)
                      : setBlockType(nodes.heading, { level: 2 }),
                  );
                }}
                title="Heading"
                type="button"
              >
                <Heading2 aria-hidden="true" size={15} />
              </button>
              <button
                aria-label="Subheading"
                aria-pressed={format.headingLevel === 3}
                className="website-float-btn"
                onClick={() => {
                  runCommand(
                    format.headingLevel === 3
                      ? setBlockType(nodes.paragraph)
                      : setBlockType(nodes.heading, { level: 3 }),
                  );
                }}
                title="Subheading"
                type="button"
              >
                <Heading3 aria-hidden="true" size={15} />
              </button>
              <span aria-hidden="true" className="website-float-sep" />
            </>
          ) : null}
          <button
            aria-label="Bold"
            aria-pressed={format.bold}
            className="website-float-btn"
            onClick={() => {
              runCommand(toggleMark(marks.strong));
            }}
            title="Bold"
            type="button"
          >
            <Bold aria-hidden="true" size={15} />
          </button>
          <button
            aria-label="Italic"
            aria-pressed={format.italic}
            className="website-float-btn"
            onClick={() => {
              runCommand(toggleMark(marks.em));
            }}
            title="Italic"
            type="button"
          >
            <Italic aria-hidden="true" size={15} />
          </button>
          <button
            aria-label="Underline"
            aria-pressed={format.underline}
            className="website-float-btn"
            onClick={() => {
              runCommand(toggleMark(marks.underline));
            }}
            title="Underline"
            type="button"
          >
            <Underline aria-hidden="true" size={15} />
          </button>
          <button
            aria-label="Insert or edit link"
            className="website-float-btn"
            onClick={() => {
              const view = viewRef.current;
              if (!view) return;
              const sel = linkSelectionFromView(view.state);
              if (sel) setLinkDialog(sel);
            }}
            title="Link"
            type="button"
          >
            <Link2 aria-hidden="true" size={15} />
          </button>
          {!compact ? (
            <>
              <span aria-hidden="true" className="website-float-sep" />
              <button
                aria-label="Bulleted list"
                aria-pressed={format.bulletList}
                className="website-float-btn"
                onClick={() => {
                  runCommand(
                    format.bulletList
                      ? liftListItem(nodes.list_item)
                      : wrapInList(nodes.bullet_list),
                  );
                }}
                title="Bulleted list"
                type="button"
              >
                <List aria-hidden="true" size={15} />
              </button>
              <button
                aria-label="Numbered list"
                aria-pressed={format.orderedList}
                className="website-float-btn"
                onClick={() => {
                  runCommand(
                    format.orderedList
                      ? liftListItem(nodes.list_item)
                      : wrapInList(nodes.ordered_list),
                  );
                }}
                title="Numbered list"
                type="button"
              >
                <ListOrdered aria-hidden="true" size={15} />
              </button>
            </>
          ) : null}
          <AlignmentButtons onChangeTextAlign={onChangeTextAlign} textAlign={textAlign} />
          <span aria-hidden="true" className="website-float-sep" />
          <button
            aria-label="Clear formatting"
            className="website-float-btn"
            onClick={clearFormatting}
            title="Clear formatting"
            type="button"
          >
            <Eraser aria-hidden="true" size={15} />
          </button>
          <CompactRemoveButton
            compact={compact}
            compactLabel={compactLabel}
            onClick={removeCompactContent}
          />
          <span aria-hidden="true" className="website-float-sep" />
          <button
            className="website-float-btn website-float-btn--done"
            onClick={() => {
              viewRef.current?.dom.blur();
              setFocused(false);
              onFocusChange?.(false);
            }}
            type="button"
          >
            <Check aria-hidden="true" size={14} />
            <span>Done</span>
          </button>
        </div>
      ) : null}
      {collapsedEmpty ? (
        <div className="website-inline-richtext__collapsed">
          <button
            className="website-add-inline-btn"
            onClick={(event) => {
              event.stopPropagation();
              setFocused(true);
              onFocusChange?.(true);
              requestAnimationFrame(() => {
                viewRef.current?.focus();
              });
            }}
            type="button"
          >
            <Plus aria-hidden="true" size={14} />
            <span>Add {compactLabel}</span>
          </button>
        </div>
      ) : null}
      <div className="website-inline-richtext__mount" hidden={collapsedEmpty} ref={mountRef} />
      {limitReached ? (
        <p className="field-help" role="alert">
          Maximum text length reached (100,000 characters). Shorten this section before adding more
          text.
        </p>
      ) : null}
      {linkDialog ? (
        <MarkdownLinkEditor
          hostedDocuments={hostedDocuments}
          onApply={(text, url, newTab) => {
            applyLink(text, url, newTab);
          }}
          onClose={() => {
            setLinkDialog(null);
            requestAnimationFrame(() => viewRef.current?.focus());
          }}
          onRemove={(text) => {
            applyLink(text);
          }}
          selection={linkDialog}
        />
      ) : null}
    </div>
  );
}

export function InlinePlainText({
  value,
  tag,
  placeholder,
  multiline = false,
  className = "",
  disabled = false,
  ariaLabel,
  textAlign,
  onChangeTextAlign,
  onChange,
}: {
  readonly value: string;
  readonly tag: "h1" | "h2" | "h3" | "p";
  readonly placeholder: string;
  readonly multiline?: boolean;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly ariaLabel: string;
  readonly textAlign?: TextAlign | undefined;
  readonly onChangeTextAlign?: ((align: TextAlign) => void) | undefined;
  readonly onChange: (next: string) => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [focused, setFocused] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement !== el && el.textContent !== value) {
      el.textContent = value;
    }
  }, [value]);

  const commonProps = {
    "aria-label": ariaLabel,
    "data-placeholder": placeholder,
    className: `website-inline-plain${!value.trim() ? " website-inline-plain--empty" : ""}${focused ? " website-inline-plain--focused" : ""}${className ? ` ${className}` : ""}`,
    contentEditable: !disabled,
    suppressContentEditableWarning: true,
    onFocus: () => {
      setFocused(true);
    },
    onBlur: () => {
      setFocused(false);
    },
    onInput: (event: React.SyntheticEvent<HTMLElement>) => {
      const next = event.currentTarget.textContent.replace(/\r\n?/g, "\n");
      onChange(multiline ? next : next.replace(/\n+/g, " "));
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (!multiline && event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.currentTarget.blur();
      }
    },
    onPaste: (event: React.ClipboardEvent<HTMLElement>) => {
      event.preventDefault();
      const plain = event.clipboardData.getData("text/plain");
      const cleaned = multiline ? plain : plain.replace(/\r?\n+/g, " ");
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(cleaned);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      const next = event.currentTarget.textContent.replace(/\r\n?/g, "\n");
      onChange(multiline ? next : next.replace(/\n+/g, " "));
    },
  };

  let element: ReactNode;
  if (tag === "h1") {
    element = (
      <h1
        {...commonProps}
        ref={(node) => {
          ref.current = node;
        }}
      />
    );
  } else if (tag === "h2") {
    element = (
      <h2
        {...commonProps}
        ref={(node) => {
          ref.current = node;
        }}
      />
    );
  } else if (tag === "h3") {
    element = (
      <h3
        {...commonProps}
        ref={(node) => {
          ref.current = node;
        }}
      />
    );
  } else {
    element = (
      <p
        {...commonProps}
        ref={(node) => {
          ref.current = node;
        }}
        role="textbox"
      />
    );
  }

  return (
    <div className="website-inline-plain-wrap">
      {element}
      {focused && !disabled ? (
        <div
          aria-label="Text alignment and done"
          className="website-inline-plain__done"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          role="toolbar"
        >
          <AlignmentButtons onChangeTextAlign={onChangeTextAlign} textAlign={textAlign} />
          <button
            className="website-float-btn website-float-btn--done"
            onClick={() => ref.current?.blur()}
            type="button"
          >
            <Check aria-hidden="true" size={14} />
            <span>Done</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
